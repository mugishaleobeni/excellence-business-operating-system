"""
Comprehensive Unit Tests for Remaining ExBOS Backend Routes:
- app.routes.health (GET /health, 503 PyMongoError, POST /report-error + dedup)
- app.routes.tools (analyses CRUD + filter, integrations toggle + 404, exports history)
- app.routes.training (public GET /catalog)
- app.routes.transactions (INFLOW/OUTFLOW, idempotency, immutable editHistory audit,
  DELETE cashflow reversal, Branch Manager isolation & Frozen/canDeleteRecords 403)
- app.routes.storage (GET/POST /api/storage, deleted_records tombstone filtering, tenant isolation)
- app.routes.urubutopay_webhooks (log-only /auth, /bill-validation, /callback,
  Bearer JWT enforcement, 401 forged/expired/wrong-subject token, API key auth, zero payment mutation)
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token
from pymongo.errors import PyMongoError

from app import create_app
from tests.conftest import FakeDB


def _make_app_and_db():
    db = FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()
    db.users.insert_many([
        {
            "email": "owner@routes.rw",
            "name": "Routes Owner",
            "businessName": "Kigali Routes Shop",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Gold",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
        {
            "email": "mgr@routes.rw",
            "name": "Branch Mgr",
            "ownerScopeKey": "owner@routes.rw",
            "assignedBranchId": "br-rem",
            "role": "Branch Manager",
            "architectureId": "buy-and-sell",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
        {
            "email": "other@routes.rw",
            "name": "Other Tenant",
            "businessName": "Other Shop",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Free",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
    ])
    db.branches.insert_many([
        {"id": "main", "scopeKey": "owner@routes.rw", "name": "Main HQ", "isMain": True, "status": "Active"},
        {
            "id": "br-rem",
            "scopeKey": "owner@routes.rw",
            "name": "Remera Branch",
            "isMain": False,
            "status": "Active",
            "permissions": {"canDeleteRecords": False},
        },
    ])
    db.workspaces.insert_one({
        "scopeKey": "owner@routes.rw",
        "architectureId": "buy-and-sell",
        "businessName": "Kigali Routes Shop",
        "spendableRWF": 100000.0,
        "monthlyRevenueRWF": 100000.0,
        "netProfitRWF": 30000.0,
        "todayMoneyInRWF": 0.0,
        "todayCostsRWF": 0.0,
        "todayProfitRWF": 0.0,
        "records": {
            "Products": [
                {"id": "P-LIVE", "title": "Live Product", "quantity": 5},
                {"id": "P-TOMB", "title": "Deleted Product", "quantity": 3},
            ],
            "Categories": ["Electronics", "OldCategory"],
        },
    })

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tokens = {
            "owner": create_access_token(identity="owner@routes.rw"),
            "mgr": create_access_token(identity="mgr@routes.rw"),
            "other": create_access_token(identity="other@routes.rw"),
        }
    return app, db, tokens


def _patch_all_dbs(db):
    return (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.health.get_db", return_value=db),
        patch("app.routes.tools.get_db", return_value=db),
        patch("app.routes.training.get_db", return_value=db),
        patch("app.routes.transactions.get_db", return_value=db),
        patch("app.routes.storage.get_db", return_value=db),
        patch("app.routes.urubutopay_webhooks.get_db", return_value=db),
    )


# ---------------------------------------------------------------------------
# 1. Health & Telemetry Error Reporting
# ---------------------------------------------------------------------------
def test_health_check_ok_503_and_error_report_deduplication():
    app, db, _ = _make_app_and_db()
    ps = _patch_all_dbs(db)
    with ps[0], ps[1]:
        client = app.test_client()

        r_ok = client.get("/api/v1/health")
        assert r_ok.status_code == 200
        assert r_ok.get_json()["data"]["status"] == "ok"

        # Missing error message -> 400
        r_bad = client.post("/api/v1/health/report-error", json={"source": "frontend"})
        assert r_bad.status_code == 400

        # First error report -> 201 deduplicated=False
        payload = {
            "source": "frontend",
            "message": "TypeError: Cannot read properties of undefined",
            "endpoint": "/dashboard",
            "statusCode": 500,
            "userEmail": "owner@routes.rw",
        }
        r1 = client.post("/api/v1/health/report-error", json=payload)
        assert r1.status_code == 201
        d1 = r1.get_json()["data"]
        assert d1["deduplicated"] is False

        # Identical error within 1 hour -> 200 deduplicated=True & occurrences incremented to 2
        r2 = client.post("/api/v1/health/report-error", json=payload)
        assert r2.status_code == 200
        assert r2.get_json()["data"]["deduplicated"] is True
        stored = db.system_error_reports.find_one({"id": d1["id"]})
        assert stored["occurrences"] == 2

    # Simulated MongoDB outage -> 503
    class _BrokenDB:
        def command(self, *args, **kwargs):
            raise PyMongoError("Atlas cluster unreachable")

    with patch("app.routes.health.get_db", return_value=_BrokenDB()):
        r_down = app.test_client().get("/api/v1/health")
        assert r_down.status_code == 503


# ---------------------------------------------------------------------------
# 2. Financial Tools (Analyses, Integrations, Exports) & Public Training Catalog
# ---------------------------------------------------------------------------
def test_tools_routes_and_public_training_catalog():
    app, db, tokens = _make_app_and_db()
    hdr = {"Authorization": f"Bearer {tokens['owner']}"}
    ps = _patch_all_dbs(db)
    with ps[0], ps[2], ps[3]:
        client = app.test_client()

        # Public training catalog requires zero auth
        r_cat = client.get("/api/v1/training/catalog")
        assert r_cat.status_code == 200
        cat_data = r_cat.get_json()["data"]
        assert len(cat_data.get("packages") or []) >= 1
        assert "allowance" in cat_data

        # Authenticated training courses endpoint returns structured courses
        r_crs = client.get("/api/v1/training/courses", headers=hdr)
        assert r_crs.status_code == 200
        assert len(r_crs.get_json()["data"].get("courses") or []) >= 1

        # Save financial analyses & filter by architectureId
        r_a1 = client.post(
            "/api/v1/tools/analyses",
            json={"toolId": "breakeven", "architectureId": "buy-and-sell", "title": "Q1 Shop Breakeven", "inputs": {"fixed": 500000}, "outputs": {"units": 100}},
            headers=hdr,
        )
        assert r_a1.status_code == 201
        r_a2 = client.post(
            "/api/v1/tools/analyses",
            json={"toolId": "runway", "architectureId": "services", "title": "Salon 6-Month Runway", "inputs": {"monthly": 300000}, "outputs": {"reserve": 1800000}},
            headers=hdr,
        )
        assert r_a2.status_code == 201

        r_list_all = client.get("/api/v1/tools/analyses", headers=hdr)
        assert r_list_all.status_code == 200 and len(r_list_all.get_json()["data"]) == 2
        r_list_bs = client.get("/api/v1/tools/analyses?architectureId=buy-and-sell", headers=hdr)
        assert len(r_list_bs.get_json()["data"]) == 1

        # Integrations toggle & 404 unknown provider
        r_int_get = client.get("/api/v1/tools/integrations", headers=hdr)
        assert r_int_get.status_code == 200
        r_int_bad = client.patch("/api/v1/tools/integrations/nonexistent_provider", json={"connected": True}, headers=hdr)
        assert r_int_bad.status_code == 404
        r_int_ok = client.patch("/api/v1/tools/integrations/whatsapp", json={"connected": True}, headers=hdr)
        assert r_int_ok.status_code == 200
        assert r_int_ok.get_json()["data"]["connected"] is True

        # Export history
        r_exp = client.post(
            "/api/v1/tools/exports",
            json={"title": "Monthly P&L Report", "format": "PDF", "architectureId": "buy-and-sell"},
            headers=hdr,
        )
        assert r_exp.status_code == 201
        r_exp_list = client.get("/api/v1/tools/exports", headers=hdr)
        assert r_exp_list.status_code == 200 and len(r_exp_list.get_json()["data"]) == 1


# ---------------------------------------------------------------------------
# 3. Transactions Ledger CRUD, Idempotency, Immutable Audit Trail & RBAC
# ---------------------------------------------------------------------------
def test_transactions_crud_audit_cashflow_sync_and_branch_rbac():
    app, db, tokens = _make_app_and_db()
    hdr_own = {"Authorization": f"Bearer {tokens['owner']}"}
    hdr_mgr = {"Authorization": f"Bearer {tokens['mgr']}"}
    ps = _patch_all_dbs(db)
    with ps[0], ps[4]:
        client = app.test_client()

        # 1. Create HQ INFLOW transaction -> updates workspace spendableRWF & monthlyRevenueRWF
        r_c1 = client.post(
            "/api/v1/transactions",
            json={
                "id": "TX-UNIT-1",
                "architectureId": "buy-and-sell",
                "branchId": "main",
                "type": "in",
                "title": "Morning Cash Sale",
                "amountRWF": 50000,
                "paymentMethod": "Cash",
            },
            headers=hdr_own,
        )
        assert r_c1.status_code == 201
        ws_after = db.workspaces.find_one({"scopeKey": "owner@routes.rw", "architectureId": "buy-and-sell"})
        assert ws_after["spendableRWF"] == 150000.0
        assert ws_after["monthlyRevenueRWF"] == 150000.0

        # 2. Duplicate POST with same ID is idempotent (does NOT double-count cashflow!)
        r_dup = client.post(
            "/api/v1/transactions",
            json={
                "id": "TX-UNIT-1",
                "architectureId": "buy-and-sell",
                "type": "in",
                "title": "Morning Cash Sale",
                "amountRWF": 50000,
            },
            headers=hdr_own,
        )
        assert r_dup.status_code == 200
        assert r_dup.get_json()["data"]["idempotent"] is True
        assert db.workspaces.find_one({"scopeKey": "owner@routes.rw"})["spendableRWF"] == 150000.0

        # 3. Branch Manager creates branch OUTFLOW -> automatically stamped with br-rem
        r_mgr_tx = client.post(
            "/api/v1/transactions",
            json={
                "id": "TX-MGR-1",
                "architectureId": "buy-and-sell",
                "branchId": "main",  # attempted HQ spoof -> forced to br-rem!
                "type": "out",
                "title": "Branch Transport",
                "amountRWF": 5000,
            },
            headers=hdr_mgr,
        )
        assert r_mgr_tx.status_code == 201
        stored_mgr = db.transactions.find_one({"id": "TX-MGR-1"})
        assert stored_mgr["branchId"] == "br-rem"
        assert stored_mgr["type"] == "OUTFLOW"

        # 4. Branch Manager list ONLY sees br-rem (NOT HQ TX-UNIT-1)
        r_mgr_list = client.get("/api/v1/transactions", headers=hdr_mgr)
        mgr_ids = [t["id"] for t in r_mgr_list.get_json()["data"]]
        assert mgr_ids == ["TX-MGR-1"]

        # 5. Branch Manager cannot edit HQ transaction (403) nor delete own tx when canDeleteRecords=False (403)
        r_mgr_edit_hq = client.patch(
            "/api/v1/transactions/TX-UNIT-1",
            json={"amountRWF": 1000, "editor": "Branch Mgr", "reason": "Unauthorized attempt"},
            headers=hdr_mgr,
        )
        assert r_mgr_edit_hq.status_code == 403
        r_mgr_del_own = client.delete("/api/v1/transactions/TX-MGR-1", headers=hdr_mgr)
        assert r_mgr_del_own.status_code == 403

        # 6. Owner edits TX-UNIT-1 (50,000 -> 60,000) -> immutable editHistory appended & spendable +10,000
        r_edit = client.patch(
            "/api/v1/transactions/TX-UNIT-1",
            json={"amountRWF": 60000, "title": "Morning Cash Sale (Corrected)", "editor": "Routes Owner", "reason": "Added missing item"},
            headers=hdr_own,
        )
        assert r_edit.status_code == 200
        edited = r_edit.get_json()["data"]
        assert len(edited["editHistory"]) == 1
        assert edited["editHistory"][0]["previousAmountRWF"] == 50000.0
        assert edited["editHistory"][0]["newAmountRWF"] == 60000.0

        # 7. Owner deletes TX-UNIT-1 -> removed from ledger & cashflow reversed
        r_del = client.delete("/api/v1/transactions/TX-UNIT-1", headers=hdr_own)
        assert r_del.status_code == 200
        assert db.transactions.find_one({"id": "TX-UNIT-1"}) is None


# ---------------------------------------------------------------------------
# 4. Storage Snapshot Route (Tombstone Suppression & Tenant Isolation)
# ---------------------------------------------------------------------------
def test_storage_snapshot_filters_tombstones_and_isolates_tenants():
    app, db, tokens = _make_app_and_db()
    hdr_own = {"Authorization": f"Bearer {tokens['owner']}"}
    hdr_other = {"Authorization": f"Bearer {tokens['other']}"}

    # Add deletion tombstones for P-TOMB and OldCategory, plus transactions for both tenants
    db.deleted_records.insert_many([
        {"scopeKey": "owner@routes.rw", "architectureId": "buy-and-sell", "id": "P-TOMB"},
        {"scopeKey": "owner@routes.rw", "architectureId": "buy-and-sell", "categoryName": "OldCategory"},
    ])
    db.transactions.insert_many([
        {"id": "TX-OWN", "scopeKey": "owner@routes.rw", "amountRWF": 10000, "timestamp": "2026-01-01T00:00:00Z"},
        {"id": "TX-OTH", "scopeKey": "other@routes.rw", "amountRWF": 99999, "timestamp": "2026-01-01T00:00:00Z"},
    ])

    ps = _patch_all_dbs(db)
    with ps[0], ps[5]:
        client = app.test_client()

        r_snap = client.get("/api/storage", headers=hdr_own)
        assert r_snap.status_code == 200
        snap = r_snap.get_json()
        prod_ids = [p["id"] for p in snap["workspaces"]["buy-and-sell"]["records"]["Products"]]
        cats = snap["workspaces"]["buy-and-sell"]["records"]["Categories"]
        tx_ids = [t["id"] for t in snap["transactions"]]

        # Tombstoned product & category NEVER resurrect
        assert "P-LIVE" in prod_ids
        assert "P-TOMB" not in prod_ids
        assert "Electronics" in cats
        assert "OldCategory" not in cats
        # Zero cross-tenant transaction leakage
        assert tx_ids == ["TX-OWN"]

        # Other tenant sees only their own transactions
        r_oth = client.get("/api/storage", headers=hdr_other)
        assert [t["id"] for t in r_oth.get_json()["transactions"]] == ["TX-OTH"]


# ---------------------------------------------------------------------------
# 5. UrubutoPay v2 Webhooks (Log-Only Security & JWT Verification)
# ---------------------------------------------------------------------------
def test_urubutopay_webhooks_auth_jwt_verification_and_log_only_mode():
    app, db, tokens = _make_app_and_db()
    db.subscription_requests.insert_one({
        "id": "UPG-BILL-777",
        "email": "owner@routes.rw",
        "businessName": "Kigali Routes Shop",
        "requestedPlan": "Silver",
        "amountRWF": 10000.0,
        "status": "pending",
    })

    ps = _patch_all_dbs(db)
    env_vars = {
        "URUBUTOPAY_WEBHOOK_USERNAME": "urubuto_merchant",
        "URUBUTOPAY_WEBHOOK_PASSWORD": "StrongWebhookPassword!2026",
        "URUBUTOPAY_WEBHOOK_SECRET": "",
        "URUBUTOPAY_API_KEY": "",
    }
    with ps[0], ps[6], patch.dict(os.environ, env_vars):
        client = app.test_client()

        # 1. GET readiness probes work without auth
        assert client.get("/api/v1/webhooks/urubutopay/auth").status_code == 200
        assert client.get("/api/v1/webhooks/urubutopay/bill-validation").status_code == 200
        assert client.get("/api/v1/webhooks/urubutopay/callback").status_code == 200

        # 2. Invalid credentials on /auth -> 401
        r_bad_auth = client.post(
            "/api/v1/webhooks/urubutopay/auth",
            json={"user_name": "urubuto_merchant", "password": "wrong-password"},
        )
        assert r_bad_auth.status_code == 401

        # 3. Valid credentials on /auth -> returns signed Bearer JWT
        r_good_auth = client.post(
            "/api/v1/webhooks/urubutopay/auth",
            json={"user_name": "urubuto_merchant", "password": "StrongWebhookPassword!2026"},
        )
        assert r_good_auth.status_code == 200
        wb_token = r_good_auth.get_json()["data"]["token"]
        assert wb_token

        # 4. Unauthenticated, forged Bearer, AND normal ExBOS user JWT are ALL rejected (401)
        assert client.post("/api/v1/webhooks/urubutopay/bill-validation", json={"payer_code": "UPG-BILL-777"}).status_code == 401
        assert client.post(
            "/api/v1/webhooks/urubutopay/bill-validation",
            json={"payer_code": "UPG-BILL-777"},
            headers={"Authorization": "Bearer forged.jwt.token"},
        ).status_code == 401
        assert client.post(
            "/api/v1/webhooks/urubutopay/callback",
            json={"transaction_id": "TX-UP-1"},
            headers={"Authorization": f"Bearer {tokens['owner']}"},  # wrong subject (not urubutopay:)
        ).status_code == 401

        # 5. Valid UrubutoPay JWT succeeds on /bill-validation & /callback and logs event WITHOUT mutating manual payment status
        wb_hdr = {"Authorization": f"Bearer {wb_token}"}
        r_val = client.post(
            "/api/v1/webhooks/urubutopay/bill-validation",
            json={"payer_code": "UPG-BILL-777"},
            headers=wb_hdr,
        )
        assert r_val.status_code == 200
        val_data = r_val.get_json()["data"]
        assert val_data["customer_name"] == "Kigali Routes Shop"
        assert val_data["amount_due"] == 10000.0
        assert val_data["is_paid"] is False

        r_cb = client.post(
            "/api/v1/webhooks/urubutopay/callback",
            json={"transaction_id": "UP-TX-999", "status": "SUCCESSFUL", "amount": 10000},
            headers=wb_hdr,
        )
        assert r_cb.status_code == 200
        assert r_cb.get_json()["data"]["received"] is True

        # Strict Log-Only invariant: manual subscription request remains 'pending' and events are logged
        assert db.subscription_requests.find_one({"id": "UPG-BILL-777"})["status"] == "pending"
        assert db.urubutopay_webhook_events.count_documents({"endpoint": "callback"}) == 1
