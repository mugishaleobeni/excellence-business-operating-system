"""
Complete HTTP API Coverage Suite for All Remaining ExBOS Flask Endpoints.
Closes every remaining route gap across:
  - auth.py (verification-status, logout, subscription/requests, team invite/list/remove, delete-account)
  - storage.py (POST /api/storage/reset)
  - workspaces.py (GET /workspaces & /workspaces/, POST /<arch>/preset, POST /<arch>/purchases/assess)
  - branches.py (POST /verify-owner-switch)
  - integrations.py (POST /google-drive/connect)
  - shifts.py (GET /shifts & /shifts/, GET/PUT /shifts/digest/settings)
  - backups.py / trash (DELETE /trash/<id>, DELETE /trash/empty)
  - tax.py (POST /tax/send-to-accountant)
  - training.py (POST /progress, POST /admin/courses, DELETE /admin/courses/<id>)
  - whatsapp.py (GET /status, POST /connect, DELETE /recipients/<phone>, GET /unpaid,
                 POST /reminders/send, POST /reminders/verify, POST /simulate)
  - super_admin.py (audit-logs, businesses list/sub, error-reports status/clear,
                    plan-limits/reset, system-health & run-diagnostics, upgrade-requests,
                    users access/subscription/revoke-payment/delete)
"""

from __future__ import annotations

from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.utils.security import hash_password
from tests.conftest import FakeDB


def _setup_env():
    db = FakeDB()
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()

    owner_pw_hash = hash_password("OwnerPass!2026")
    pin_hash = hash_password("2468")

    db.users.insert_many([
        {
            "email": "admin@exbos.rw",
            "name": "Platform Super Admin",
            "businessName": "ExBOS HQ",
            "architectureId": "buy-and-sell",
            "role": "Super Admin",
            "isSuperAdmin": True,
            "plan": "Gold",
            "planTier": "Gold",
            "accountStatus": "Active",
            "subscriptionStatus": "Active",
            "phone": "+250788000001",
            "password_hash": owner_pw_hash,
            "created_at": now_iso,
        },
        {
            "email": "owner@fullcov.rw",
            "name": "Full Coverage Owner",
            "businessName": "Kigali Full Coverage Ltd",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Gold",
            "planTier": "Gold",
            "accountStatus": "Active",
            "subscriptionStatus": "Active",
            "phone": "+250788101010",
            "password_hash": owner_pw_hash,
            "created_at": now_iso,
        },
        {
            "email": "mgr@fullcov.rw",
            "name": "Branch Manager",
            "ownerScopeKey": "owner@fullcov.rw",
            "assignedBranchId": "br-nyabugogo",
            "role": "Branch Manager",
            "architectureId": "buy-and-sell",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
        {
            "email": "target@fullcov.rw",
            "name": "Target Merchant",
            "businessName": "Target Shop",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Silver",
            "planTier": "Silver",
            "billingType": "Paid",
            "monthlySpendRWF": 30000,
            "accountStatus": "Active",
            "subscriptionStatus": "Active",
            "phone": "+250788202020",
            "created_at": now_iso,
        },
        {
            "email": "doomed@fullcov.rw",
            "name": "Self Delete Merchant",
            "businessName": "Temp Shop",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Free",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
    ])

    db.businesses.insert_one({
        "id": "BIZ-COV-1",
        "email": "target@fullcov.rw",
        "businessName": "Target Shop",
        "architectureId": "buy-and-sell",
        "plan": "Silver",
        "billingType": "Paid",
        "mrrRWF": 30000,
        "monthlySpendRWF": 30000,
        "status": "Active",
        "created_at": now_iso,
    })

    db.branches.insert_many([
        {"id": "main", "scopeKey": "owner@fullcov.rw", "name": "HQ", "isMain": True, "status": "Active"},
        {
            "id": "br-nyabugogo",
            "scopeKey": "owner@fullcov.rw",
            "name": "Nyabugogo",
            "isMain": False,
            "status": "Active",
            "ownerSwitchPinHash": pin_hash,
        },
    ])

    db.workspaces.insert_one({
        "scopeKey": "owner@fullcov.rw",
        "architectureId": "buy-and-sell",
        "businessName": "Kigali Full Coverage Ltd",
        "spendableRWF": 500000.0,
        "monthlyRevenueRWF": 800000.0,
        "netProfitRWF": 200000.0,
        "records": {
            "Products": [
                {
                    "id": "PRD-COV-1",
                    "title": "Rice 25kg",
                    "branchId": "main",
                    "quantity": 15,
                    "currentStock": 15,
                    "purchasePriceRWF": 22000,
                    "sellingPriceRWF": 28000,
                    "status": "Active",
                }
            ],
            "Inventory": [
                {
                    "id": "PRD-COV-1",
                    "title": "Rice 25kg",
                    "branchId": "main",
                    "quantity": 15,
                    "currentStock": 15,
                    "purchasePriceRWF": 22000,
                    "sellingPriceRWF": 28000,
                    "status": "Active",
                }
            ],
            "Sales": [
                {
                    "id": "SAL-UNPAID-1",
                    "title": "Rice 25kg",
                    "customerName": "Jean Bosco",
                    "customerPhone": "+250788999888",
                    "branchId": "main",
                    "quantity": 2,
                    "amountRWF": 56000,
                    "paidAmountRWF": 16000,
                    "balanceRWF": 40000,
                    "paymentStatus": "Partially Paid",
                    "status": "Partially Paid",
                    "date": now_iso[:10],
                }
            ],
            "Customers": [
                {
                    "id": "CUS-COV-1",
                    "title": "Jean Bosco",
                    "name": "Jean Bosco",
                    "phone": "+250788999888",
                    "branchId": "main",
                }
            ],
            "Purchases": [],
            "Expenses": [],
            "Suppliers": [],
        },
    })

    db.password_resets.insert_one({
        "email": "verified.signup@fullcov.rw",
        "purpose": "email_verification",
        "verified": True,
        "expires_at": now_dt + timedelta(minutes=20),
        "created_at": now_dt,
    })

    db.subscription_requests.insert_one({
        "id": "REQ-COV-1",
        "email": "owner@fullcov.rw",
        "businessName": "Kigali Full Coverage Ltd",
        "requestedPlan": "Gold",
        "status": "pending",
        "amountRWF": 60000,
        "notes": "MoMo ref 123456",
        "createdAt": now_iso,
    })

    db.cashier_shifts.insert_one({
        "id": "SHF-COV-1",
        "scopeKey": "owner@fullcov.rw",
        "branchId": "main",
        "status": "open",
        "openingFloatRWF": 25000,
        "openedAt": now_iso,
    })

    db.trash_items.insert_many([
        {"id": "TRASH-1", "scopeKey": "owner@fullcov.rw", "moduleName": "Expenses", "record": {"id": "EXP-1"}},
        {"id": "TRASH-2", "scopeKey": "owner@fullcov.rw", "moduleName": "Expenses", "record": {"id": "EXP-2"}},
    ])

    db.system_error_reports.insert_many([
        {"id": "ERR-COV-1", "status": "open", "message": "Sample error 1", "createdAt": now_iso},
        {"id": "ERR-COV-2", "status": "resolved", "message": "Old resolved error", "createdAt": now_iso},
    ])

    db.super_admin_audit_logs.insert_one({
        "id": "AUD-COV-1",
        "actorEmail": "admin@exbos.rw",
        "targetEmail": "target@fullcov.rw",
        "action": "Initial Seed Audit",
        "createdAt": now_iso,
    })

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tokens = {
            "admin": create_access_token(identity="admin@exbos.rw"),
            "owner": create_access_token(identity="owner@fullcov.rw"),
            "mgr": create_access_token(identity="mgr@fullcov.rw"),
            "doomed": create_access_token(identity="doomed@fullcov.rw"),
        }

    return app, db, tokens


def _db_patches(db):
    targets = [
        "app.database.get_db",
        "app.routes.auth.get_db",
        "app.routes.storage.get_db",
        "app.routes.workspaces.get_db",
        "app.routes.branches.get_db",
        "app.routes.integrations.get_db",
        "app.routes.shifts.get_db",
        "app.routes.backups.get_db",
        "app.routes.tax.get_db",
        "app.routes.training.get_db",
        "app.routes.whatsapp.get_db",
        "app.routes.super_admin.get_db",
    ]
    stack = ExitStack()
    for t in targets:
        stack.enter_context(patch(t, return_value=db))
    return stack


# ---------------------------------------------------------------------------
# 1. Auth, Team Lifecycle, Verification Status, Logout & Delete Account (7 routes)
# ---------------------------------------------------------------------------
def test_auth_verification_status_logout_requests_team_and_delete_account():
    app, db, tokens = _setup_env()
    owner_h = {"Authorization": f"Bearer {tokens['owner']}"}
    mgr_h = {"Authorization": f"Bearer {tokens['mgr']}"}
    doomed_h = {"Authorization": f"Bearer {tokens['doomed']}"}

    with _db_patches(db), patch("app.routes.auth.send_gmail_email", return_value=True):
        c = app.test_client()

        # GET /api/v1/auth/verification-status
        r_bad = c.get("/api/v1/auth/verification-status?email=invalid")
        assert r_bad.status_code == 400
        r_ver = c.get("/api/v1/auth/verification-status?email=verified.signup@fullcov.rw")
        assert r_ver.status_code == 200 and r_ver.get_json()["data"]["verified"] is True
        r_unver = c.get("/api/v1/auth/verification-status?email=unknown@fullcov.rw")
        assert r_unver.status_code == 200 and r_unver.get_json()["data"]["verified"] is False

        # POST /api/v1/auth/logout
        r_out = c.post("/api/v1/auth/logout")
        assert r_out.status_code == 200 and r_out.get_json()["data"]["loggedOut"] is True

        # GET /api/v1/auth/subscription/requests
        r_reqs = c.get("/api/v1/auth/subscription/requests", headers=owner_h)
        assert r_reqs.status_code == 200
        assert len(r_reqs.get_json()["data"]["requests"]) == 1

        # POST /api/v1/auth/team/invite (manager blocked -> 403; owner succeeds -> 200/201)
        r_inv_403 = c.post("/api/v1/auth/team/invite", json={"email": "cashier@fullcov.rw"}, headers=mgr_h)
        assert r_inv_403.status_code == 403

        r_inv = c.post(
            "/api/v1/auth/team/invite",
            json={"email": "cashier@fullcov.rw", "fullName": "Alice Cashier", "role": "Cashier"},
            headers=owner_h,
        )
        assert r_inv.status_code in (200, 201)

        # GET /api/v1/auth/team
        r_team = c.get("/api/v1/auth/team", headers=owner_h)
        assert r_team.status_code == 200
        team_data = r_team.get_json()["data"]
        members = team_data.get("members") if isinstance(team_data, dict) else team_data
        assert any((m.get("email") or "").lower() == "cashier@fullcov.rw" for m in members)

        # DELETE /api/v1/auth/team/<member_email>
        r_del_self = c.delete("/api/v1/auth/team/owner@fullcov.rw", headers=owner_h)
        assert r_del_self.status_code == 400
        r_del_ok = c.delete("/api/v1/auth/team/cashier@fullcov.rw", headers=owner_h)
        assert r_del_ok.status_code == 200
        assert db.users.find_one({"email": "cashier@fullcov.rw"}) is None

        # DELETE & POST /api/v1/auth/delete-account (unauthenticated -> 401; authenticated -> 200)
        r_del_unauth = c.post("/api/v1/auth/delete-account", json={"email": "doomed@fullcov.rw"})
        assert r_del_unauth.status_code == 401
        r_del_acct = c.delete("/api/v1/auth/delete-account", headers=doomed_h)
        assert r_del_acct.status_code == 200
        assert db.users.find_one({"email": "doomed@fullcov.rw"}) is None


# ---------------------------------------------------------------------------
# 2. Storage Reset & Workspaces List / Preset / Purchase Assessment (5 routes)
# ---------------------------------------------------------------------------
def test_storage_reset_and_workspaces_list_preset_assess():
    app, db, tokens = _setup_env()
    owner_h = {"Authorization": f"Bearer {tokens['owner']}"}

    with _db_patches(db):
        c = app.test_client()

        # GET /api/v1/workspaces and /api/v1/workspaces/
        r_ws1 = c.get("/api/v1/workspaces", headers=owner_h)
        r_ws2 = c.get("/api/v1/workspaces/", headers=owner_h)
        assert r_ws1.status_code == 200 and r_ws2.status_code == 200
        assert "buy-and-sell" in r_ws1.get_json()["data"]
        assert "make-and-sell" in r_ws2.get_json()["data"]

        # POST /api/v1/workspaces/<arch_id>/preset
        r_bad_arch = c.post("/api/v1/workspaces/unknown-arch/preset", json={"presetId": "bakery"}, headers=owner_h)
        assert r_bad_arch.status_code == 404
        r_preset = c.post(
            "/api/v1/workspaces/make-and-sell/preset",
            json={"presetId": "bakery", "businessName": "Kigali Bakery", "primaryItem": "Bread"},
            headers=owner_h,
        )
        assert r_preset.status_code == 200
        ws_ms = db.workspaces.find_one({"scopeKey": "owner@fullcov.rw", "architectureId": "make-and-sell"})
        assert ws_ms["activeTradePresetId"] == "bakery"

        # POST /api/v1/workspaces/<arch_id>/purchases/assess
        r_assess = c.post(
            "/api/v1/workspaces/buy-and-sell/purchases/assess",
            json={
                "itemName": "Rice 25kg",
                "quantity": 10,
                "unitCostRWF": 22000,
                "amountRWF": 220000,
                "paidAmountRWF": 220000,
            },
            headers=owner_h,
        )
        assert r_assess.status_code == 200
        assert isinstance(r_assess.get_json()["data"], dict)

        # POST /api/storage/reset
        r_reset = c.post("/api/storage/reset", headers=owner_h)
        assert r_reset.status_code == 200 and r_reset.get_json()["reset"] is True
        ws_after = db.workspaces.find_one({"scopeKey": "owner@fullcov.rw", "architectureId": "buy-and-sell"})
        assert ws_after["spendableRWF"] == 0


# ---------------------------------------------------------------------------
# 3. Branches Owner Switch, Drive Connect, Shifts/Digest, Trash, Tax & Training (12 routes)
# ---------------------------------------------------------------------------
def test_branches_switch_drive_shifts_digest_trash_tax_and_training():
    app, db, tokens = _setup_env()
    owner_h = {"Authorization": f"Bearer {tokens['owner']}"}
    mgr_h = {"Authorization": f"Bearer {tokens['mgr']}"}
    admin_h = {"Authorization": f"Bearer {tokens['admin']}"}

    with _db_patches(db), patch("app.utils.mailer.send_gmail_email", return_value=True), patch(
        "app.routes.tax.send_gmail_email", return_value=True, create=True
    ):
        c = app.test_client()

        # POST /api/v1/branches/verify-owner-switch (manager 403, wrong secret 401/403, valid password & PIN 200)
        assert c.post("/api/v1/branches/verify-owner-switch", json={"secret": "OwnerPass!2026"}, headers=mgr_h).status_code == 403
        assert c.post("/api/v1/branches/verify-owner-switch", json={"secret": "WrongSecret"}, headers=owner_h).status_code in (401, 403)
        r_sw_pw = c.post("/api/v1/branches/verify-owner-switch", json={"secret": "OwnerPass!2026"}, headers=owner_h)
        assert r_sw_pw.status_code == 200
        r_sw_pin = c.post(
            "/api/v1/branches/verify-owner-switch",
            json={"secret": "2468", "fromBranchId": "br-nyabugogo"},
            headers=owner_h,
        )
        assert r_sw_pin.status_code == 200

        # POST /api/v1/integrations/google-drive/connect
        r_drv = c.post(
            "/api/v1/integrations/google-drive/connect",
            json={"folderName": "ExBOS Vault", "accountEmail": "owner@fullcov.rw"},
            headers=owner_h,
        )
        assert r_drv.status_code == 200 and r_drv.get_json()["data"]["connected"] is True

        # GET /api/v1/shifts & /api/v1/shifts/ + GET/PUT /api/v1/shifts/digest/settings
        r_sh1 = c.get("/api/v1/shifts", headers=owner_h)
        r_sh2 = c.get("/api/v1/shifts/", headers=owner_h)
        assert r_sh1.status_code == 200 and r_sh2.status_code == 200
        assert r_sh1.get_json()["data"]["activeShift"]["id"] == "SHF-COV-1"

        r_dig_get = c.get("/api/v1/shifts/digest/settings", headers=owner_h)
        assert r_dig_get.status_code == 200
        r_dig_put = c.put(
            "/api/v1/shifts/digest/settings",
            json={"enabled": True, "sendHour": "21:30", "phone": "+250788101010"},
            headers=owner_h,
        )
        assert r_dig_put.status_code == 200 and r_dig_put.get_json()["data"]["enabled"] is True

        # DELETE /api/v1/trash/<trash_id> & DELETE /api/v1/trash/empty (manager blocked -> 403)
        assert c.delete("/api/v1/trash/TRASH-1", headers=mgr_h).status_code == 403
        assert c.delete("/api/v1/trash/TRASH-1", headers=owner_h).status_code == 200
        assert c.delete("/api/v1/trash/MISSING-ID", headers=owner_h).status_code == 404
        r_empty = c.delete("/api/v1/trash/empty", headers=owner_h)
        assert r_empty.status_code == 200 and r_empty.get_json()["data"]["deletedCount"] == 1

        # POST /api/v1/tax/send-to-accountant
        assert c.post("/api/v1/tax/send-to-accountant", json={"recipientEmail": "not-an-email"}, headers=owner_h).status_code == 400
        r_tax = c.post(
            "/api/v1/tax/send-to-accountant",
            json={"recipientEmail": "cpa@kigali.rw", "startDate": "2026-01-01", "endDate": "2026-12-31"},
            headers=owner_h,
        )
        assert r_tax.status_code == 200

        # Training: POST /admin/courses (RBAC + create), POST /progress, DELETE /admin/courses/<id>
        assert c.post("/api/v1/training/admin/courses", json={"titleEn": "Blocked"}, headers=owner_h).status_code == 403
        r_crs = c.post(
            "/api/v1/training/admin/courses",
            json={"id": "CRS-COV-1", "titleEn": "Mastering ExBOS POS", "architectureId": "buy-and-sell"},
            headers=admin_h,
        )
        assert r_crs.status_code == 200 and r_crs.get_json()["data"]["course"]["id"] == "CRS-COV-1"

        r_prog = c.post(
            "/api/v1/training/progress",
            json={"lessonId": "CRS-COV-1", "completed": True, "archId": "buy-and-sell"},
            headers=owner_h,
        )
        assert r_prog.status_code == 200

        r_del_crs = c.delete("/api/v1/training/admin/courses/CRS-COV-1", headers=admin_h)
        assert r_del_crs.status_code == 200
        assert db.training_courses.find_one({"id": "CRS-COV-1"}) is None


# ---------------------------------------------------------------------------
# 4. WhatsApp REST API Endpoints (7 routes)
# ---------------------------------------------------------------------------
def test_whatsapp_rest_status_connect_recipients_unpaid_reminders_and_simulate():
    app, db, tokens = _setup_env()
    owner_h = {"Authorization": f"Bearer {tokens['owner']}"}
    admin_h = {"Authorization": f"Bearer {tokens['admin']}"}

    with _db_patches(db), patch("app.routes.whatsapp.send_whatsapp_message", return_value={"sent": True, "ok": True}), patch(
        "app.services.whatsapp_engine.send_whatsapp_message", return_value={"sent": True, "ok": True}
    ):
        c = app.test_client()

        # GET /api/v1/whatsapp/status
        r_st = c.get("/api/v1/whatsapp/status", headers=owner_h)
        assert r_st.status_code == 200 and "officialNumber" in r_st.get_json()["data"]

        # POST /api/v1/whatsapp/connect
        r_conn = c.post("/api/v1/whatsapp/connect", json={"phone": "+250788101010"}, headers=owner_h)
        assert r_conn.status_code == 200

        # DELETE /api/v1/whatsapp/recipients/<phone> (Super Admin)
        db.platform_config.update_one(
            {"key": "whatsapp_delivery_config"},
            {"$set": {"key": "whatsapp_delivery_config", "value": {"registeredRecipients": [{"phone": "+250788555444"}]}}},
            upsert=True,
        )
        assert c.delete("/api/v1/whatsapp/recipients/+250788555444", headers=owner_h).status_code == 403
        r_rem = c.delete("/api/v1/whatsapp/recipients/+250788555444", headers=admin_h)
        assert r_rem.status_code == 200

        # GET /api/v1/whatsapp/unpaid
        r_unp = c.get("/api/v1/whatsapp/unpaid", headers=owner_h)
        assert r_unp.status_code == 200
        assert r_unp.get_json()["data"]["count"] >= 1

        # POST /api/v1/whatsapp/reminders/send
        r_send = c.post("/api/v1/whatsapp/reminders/send", json={"targetId": "ALL"}, headers=owner_h)
        assert r_send.status_code == 200

        # POST /api/v1/whatsapp/reminders/verify
        assert c.post("/api/v1/whatsapp/reminders/verify", json={}, headers=owner_h).status_code == 400
        r_ver = c.post(
            "/api/v1/whatsapp/reminders/verify",
            json={"targetId": "SAL-UNPAID-1", "amount": 40000, "paymentMethod": "MTN MoMo"},
            headers=owner_h,
        )
        assert r_ver.status_code == 200

        # POST /api/v1/whatsapp/simulate (Super Admin only)
        assert c.post("/api/v1/whatsapp/simulate", json={"message": "MENU"}, headers=owner_h).status_code == 403
        r_sim = c.post(
            "/api/v1/whatsapp/simulate",
            json={"message": "MENU", "phone": "+250788101010"},
            headers=admin_h,
        )
        assert r_sim.status_code == 200


# ---------------------------------------------------------------------------
# 5. Super Admin Control Plane (13 routes + RBAC Guard)
# ---------------------------------------------------------------------------
def test_super_admin_control_plane_all_remaining_routes():
    app, db, tokens = _setup_env()
    owner_h = {"Authorization": f"Bearer {tokens['owner']}"}
    admin_h = {"Authorization": f"Bearer {tokens['admin']}"}

    with _db_patches(db), patch("app.utils.mailer.send_gmail_email", return_value=True), patch(
        "app.routes.super_admin.send_gmail_email", return_value=True, create=True
    ):
        c = app.test_client()

        # Non-admin blocked from Super Admin control plane
        assert c.get("/api/v1/super-admin/audit-logs", headers=owner_h).status_code == 403
        assert c.get("/api/v1/super-admin/system-health", headers=owner_h).status_code == 403

        # GET /api/v1/super-admin/audit-logs
        r_logs = c.get("/api/v1/super-admin/audit-logs?limit=10", headers=admin_h)
        assert r_logs.status_code == 200 and len(r_logs.get_json()["data"]) >= 1

        # GET /api/v1/super-admin/businesses & PATCH /businesses/<id>/subscription
        r_biz = c.get("/api/v1/super-admin/businesses", headers=admin_h)
        assert r_biz.status_code == 200
        r_biz_sub = c.patch(
            "/api/v1/super-admin/businesses/BIZ-COV-1/subscription",
            json={"plan": "Gold", "billingType": "Complimentary", "complimentaryReason": "Partner Pilot"},
            headers=admin_h,
        )
        assert r_biz_sub.status_code == 200
        assert db.businesses.find_one({"id": "BIZ-COV-1"})["mrrRWF"] == 0

        # PATCH /error-reports/<id> & DELETE /error-reports/clear-resolved
        assert c.patch("/api/v1/super-admin/error-reports/ERR-COV-1", json={"status": "bad"}, headers=admin_h).status_code == 400
        r_err_upd = c.patch("/api/v1/super-admin/error-reports/ERR-COV-1", json={"status": "resolved"}, headers=admin_h)
        assert r_err_upd.status_code == 200
        r_err_clr = c.delete("/api/v1/super-admin/error-reports/clear-resolved", headers=admin_h)
        assert r_err_clr.status_code == 200 and r_err_clr.get_json()["data"]["deleted"] == 2

        # POST /plan-limits/reset
        r_lim = c.post("/api/v1/super-admin/plan-limits/reset", headers=admin_h)
        assert r_lim.status_code == 200 and "free" in r_lim.get_json()["data"]

        # GET /system-health & POST /system-health/run-diagnostics
        r_hlth = c.get("/api/v1/super-admin/system-health", headers=admin_h)
        assert r_hlth.status_code == 200
        r_diag = c.post("/api/v1/super-admin/system-health/run-diagnostics", headers=admin_h)
        assert r_diag.status_code == 200

        # GET /upgrade-requests
        r_upg = c.get("/api/v1/super-admin/upgrade-requests?status=pending", headers=admin_h)
        assert r_upg.status_code == 200 and len(r_upg.get_json()["data"]) >= 1

        # PATCH /users/<email>/access (suspend + reactivate + self-suspend guard)
        assert c.patch("/api/v1/super-admin/users/admin@exbos.rw/access", json={"accountStatus": "Suspended"}, headers=admin_h).status_code == 400
        r_acc = c.patch(
            "/api/v1/super-admin/users/target@fullcov.rw/access",
            json={"accountStatus": "Suspended", "reason": "Audit review"},
            headers=admin_h,
        )
        assert r_acc.status_code == 200
        assert db.users.find_one({"email": "target@fullcov.rw"})["accountStatus"] == "Suspended"

        # PATCH /users/<email>/subscription
        r_usub = c.patch(
            "/api/v1/super-admin/users/target@fullcov.rw/subscription",
            json={"plan": "Gold", "billingType": "Complimentary", "reason": "VIP grant"},
            headers=admin_h,
        )
        assert r_usub.status_code == 200
        assert db.users.find_one({"email": "target@fullcov.rw"})["monthlySpendRWF"] == 0

        # POST /users/<email>/revoke-payment
        r_rev = c.post(
            "/api/v1/super-admin/users/target@fullcov.rw/revoke-payment",
            json={"reason": "Unverified MoMo screenshot"},
            headers=admin_h,
        )
        assert r_rev.status_code == 200
        assert db.users.find_one({"email": "target@fullcov.rw"})["plan"] == "Free"

        # DELETE /users/<email> (self-delete blocked -> 400; target delete succeeds -> 200)
        assert c.delete("/api/v1/super-admin/users/admin@exbos.rw", headers=admin_h).status_code == 400
        r_del_u = c.delete("/api/v1/super-admin/users/target@fullcov.rw", headers=admin_h)
        assert r_del_u.status_code == 200
        assert db.users.find_one({"email": "target@fullcov.rw"}) is None
