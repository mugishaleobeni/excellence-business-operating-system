"""
Comprehensive Role-Based Access Control (RBAC) & Tenant Isolation Test Suite.

Verifies strict enforcement across all 5 security personas:
  1. Unauthenticated / Anonymous caller (401 on all private routes)
  2. Business Owner (full own-tenant access, 403 on Super Admin, zero cross-tenant IDOR)
  3. Branch Manager (strictly scoped to assigned branch, 403 on owner-only branches/transfers/
     commitments/super-admin, granular permissions: canAddInventory, canRecordExpenses,
     maxExpenseLimitRWF, canDeleteRecords, and frozen branch lock on both API & WhatsApp)
  4. Suspended / Deactivated Account (403 ACCOUNT_SUSPENDED on API + blocked on WhatsApp)
  5. Super Admin (200 on Super Admin Command Center routes + WhatsApp Menu 10)
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.services.whatsapp_engine import handle_incoming_whatsapp_message
from app.utils.entitlements import invalidate_plan_limits_cache
from tests.test_buy_and_sell_full_suite import _FakeDB


def _setup_rbac_env():
    invalidate_plan_limits_cache()
    db = _FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()

    owner_a = "owner_a@alpha.rw"
    owner_b = "owner_b@beta.rw"
    mgr_email = "manager@alpha.rw"
    suspended_email = "suspended@alpha.rw"
    sa_email = "mugishaleobeni0@gmail.com"

    db.users.insert_one(
        {
            "id": "USR-SA",
            "name": "Platform Super Admin",
            "email": sa_email,
            "phone": "+250792946680",
            "role": "SUPER_ADMIN",
            "isSuperAdmin": True,
            "businessName": "ExBOS HQ",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "id": "USR-A",
            "name": "Owner Alpha",
            "email": owner_a,
            "phone": "+250788101010",
            "role": "BUSINESS_OWNER",
            "businessId": "BIZ-A",
            "businessName": "Alpha Corp",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "id": "USR-B",
            "name": "Owner Beta",
            "email": owner_b,
            "phone": "+250788202020",
            "role": "BUSINESS_OWNER",
            "businessId": "BIZ-B",
            "businessName": "Beta Secret Corp",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "id": "USR-MGR",
            "name": "Branch Mgr Alpha",
            "email": mgr_email,
            "ownerScopeKey": owner_a,
            "phone": "+250788303030",
            "role": "Branch Manager",
            "assignedBranchId": "br-sub-1",
            "businessId": "BIZ-A",
            "businessName": "Alpha Corp",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "id": "USR-SUSP",
            "name": "Suspended User",
            "email": suspended_email,
            "ownerScopeKey": owner_a,
            "phone": "+250788404040",
            "role": "Branch Manager",
            "assignedBranchId": "br-sub-1",
            "businessName": "Alpha Corp",
            "architectureId": "buy-and-sell",
            "accountStatus": "Suspended",
            "suspensionReason": "Policy violation test",
            "created_at": now_iso,
        }
    )

    db.branches.insert_one(
        {
            "id": "main",
            "scopeKey": owner_a,
            "name": "Alpha Corp (Main HQ)",
            "isMain": True,
            "status": "Active",
            "architectureId": "buy-and-sell",
            "createdAt": now_iso,
        }
    )
    db.branches.insert_one(
        {
            "id": "br-sub-1",
            "scopeKey": owner_a,
            "name": "Alpha Remera Branch",
            "isMain": False,
            "status": "Active",
            "architectureId": "buy-and-sell",
            "permissions": {
                "canAddInventory": False,
                "canRecordExpenses": False,
                "canDeleteRecords": False,
                "canEditPrices": False,
                "canViewProfitReports": False,
                "maxExpenseLimitRWF": 15000,
            },
            "createdAt": now_iso,
        }
    )

    db.workspaces.insert_one(
        {
            "scopeKey": owner_a,
            "architectureId": "buy-and-sell",
            "businessName": "Alpha Corp",
            "records": {
                "Inventory": [
                    {
                        "id": "PRD-HQ-1",
                        "title": "HQ Secret Stock",
                        "sellingPriceRWF": 20000,
                        "purchasePriceRWF": 12000,
                        "quantity": 10,
                        "currentStock": 10,
                        "branchId": "main",
                    },
                    {
                        "id": "PRD-BR-1",
                        "title": "Branch Item",
                        "sellingPriceRWF": 10000,
                        "purchasePriceRWF": 6000,
                        "quantity": 10,
                        "currentStock": 10,
                        "branchId": "br-sub-1",
                    },
                ],
                "Sales": [],
                "Purchases": [],
                "Expenses": [],
            },
        }
    )
    db.workspaces.insert_one(
        {
            "scopeKey": owner_b,
            "architectureId": "buy-and-sell",
            "businessName": "Beta Secret Corp",
            "records": {
                "Inventory": [
                    {
                        "id": "PRD-BETA-SECRET",
                        "title": "Beta Confidential Product",
                        "sellingPriceRWF": 99000,
                        "quantity": 5,
                        "currentStock": 5,
                        "branchId": "main",
                    }
                ],
                "Sales": [],
                "Purchases": [],
                "Expenses": [],
            },
        }
    )

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tokens = {
            "owner_a": create_access_token(identity=owner_a),
            "owner_b": create_access_token(identity=owner_b),
            "manager": create_access_token(identity=mgr_email),
            "suspended": create_access_token(identity=suspended_email),
            "super_admin": create_access_token(identity=sa_email),
        }

    return app, db, tokens


def _patch_db(db):
    return (
        patch("app.get_db", return_value=db),
        patch("app.database.get_db", return_value=db),
        patch("app.routes.workspaces.get_db", return_value=db),
        patch("app.routes.branches.get_db", return_value=db),
        patch("app.routes.commitments.get_db", return_value=db),
        patch("app.routes.super_admin.get_db", return_value=db),
        patch("app.routes.transactions.get_db", return_value=db),
    )


def _auth(tok: str) -> dict:
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def test_01_unauthenticated_blocked_on_all_private_routes():
    app, db, _ = _setup_rbac_env()
    patches = _patch_db(db)
    with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
        client = app.test_client()
        for method, path in [
            ("GET", "/api/v1/workspaces/buy-and-sell"),
            ("GET", "/api/v1/branches"),
            ("POST", "/api/v1/branches"),
            ("GET", "/api/v1/commitments"),
            ("GET", "/api/v1/super-admin/analytics"),
            ("GET", "/api/v1/super-admin/users"),
            ("POST", "/api/v1/super-admin/broadcast"),
        ]:
            resp = client.open(path, method=method, json={})
            assert resp.status_code == 401, f"{method} {path} should require auth (got {resp.status_code})"

        # Public catalog endpoints remain readable
        assert client.get("/api/v1/super-admin/plan-limits").status_code == 200


def test_02_business_owner_blocked_from_super_admin_and_cross_tenant_idor():
    app, db, tokens = _setup_rbac_env()
    patches = _patch_db(db)
    with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
        client = app.test_client()
        hdr_a = _auth(tokens["owner_a"])

        # 1. Business Owner CANNOT access Super Admin endpoints (403)
        for method, path in [
            ("GET", "/api/v1/super-admin/analytics"),
            ("GET", "/api/v1/super-admin/users"),
            ("POST", "/api/v1/super-admin/broadcast"),
            ("PUT", "/api/v1/super-admin/plan-limits/bronze"),
        ]:
            r = client.open(path, method=method, json={"title": "Hack", "message": "Hack"}, headers=hdr_a)
            assert r.status_code == 403, f"Owner must get 403 on {method} {path} (got {r.status_code})"

        # 2. Cross-tenant IDOR guard: Owner A passing ?scopeKey=owner_b@beta.rw MUST NOT see Beta's workspace
        r_idor = client.get("/api/v1/workspaces/buy-and-sell?scopeKey=owner_b@beta.rw", headers=hdr_a)
        assert r_idor.status_code == 200
        ws_data = r_idor.get_json()["data"]
        assert ws_data.get("businessName") == "Alpha Corp"
        inv_ids = [p.get("id") for p in (ws_data.get("records") or {}).get("Inventory") or []]
        assert "PRD-BETA-SECRET" not in inv_ids

        # 3. Business Owner CAN access own Monthly Commitments (200)
        assert client.get("/api/v1/commitments", headers=hdr_a).status_code == 200


def test_03_branch_manager_strictly_blocked_from_owner_and_super_admin_controls():
    app, db, tokens = _setup_rbac_env()
    patches = _patch_db(db)
    with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
        client = app.test_client()
        hdr_mgr = _auth(tokens["manager"])

        # 1. Blocked on Owner-only Branch Management mutations (403)
        assert client.post("/api/v1/branches", json={"name": "Rogue Branch"}, headers=hdr_mgr).status_code == 403
        assert (
            client.post(
                "/api/v1/branches/br-sub-1/transfer-stock",
                json={"productId": "PRD-HQ-1", "quantity": 1},
                headers=hdr_mgr,
            ).status_code
            == 403
        )
        assert client.delete("/api/v1/branches/br-sub-1", headers=hdr_mgr).status_code == 403

        #    Owner notifications: GET intentionally returns 200 with empty [] for Branch Managers (zero leakage),
        #    while PATCH .../read returns 403.
        db.owner_notifications.insert_one({
            "id": "notif-owner-secret-1",
            "scopeKey": "owner_a@alpha.rw",
            "type": "branch_sale",
            "message": "Secret owner-only alert",
            "read": False,
            "createdAt": "2026-12-05T10:00:00+00:00",
        })
        r_notif_mgr = client.get("/api/v1/branches/notifications", headers=hdr_mgr)
        assert r_notif_mgr.status_code == 200
        assert (r_notif_mgr.get_json().get("data") or {}).get("notifications", r_notif_mgr.get_json().get("notifications")) == []
        assert client.patch("/api/v1/branches/notifications/notif-owner-secret-1/read", headers=hdr_mgr).status_code == 403

        r_notif_owner = client.get("/api/v1/branches/notifications", headers=_auth(tokens["owner_a"]))
        assert r_notif_owner.status_code == 200
        owner_notifs = (r_notif_owner.get_json().get("data") or {}).get("notifications", r_notif_owner.get_json().get("notifications") or [])
        assert any(n.get("id") == "notif-owner-secret-1" for n in owner_notifs)

        # 2. Blocked on Owner-only Monthly Salaries / Rent / Fixed Costs Commitments (403)
        assert client.get("/api/v1/commitments", headers=hdr_mgr).status_code == 403
        assert (
            client.post(
                "/api/v1/commitments",
                json={"title": "Fake Salary", "amountRWF": 50000, "category": "Staff Salaries"},
                headers=hdr_mgr,
            ).status_code
            == 403
        )

        # 3. Blocked on Super Admin (403)
        assert client.get("/api/v1/super-admin/analytics", headers=hdr_mgr).status_code == 403

        # 4. Granular Branch Manager Permissions on API:
        #    canAddInventory=False -> blocked on Purchases (403)
        r_pur = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Purchases",
            json={"title": "Unauthorized Restock", "quantity": 5, "amountRWF": 30000, "branchId": "br-sub-1"},
            headers=hdr_mgr,
        )
        assert r_pur.status_code == 403, f"Restricted manager purchase must return 403 (got {r_pur.status_code})"

        #    canRecordExpenses=False -> blocked on Expenses (403)
        r_exp = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Expenses",
            json={"title": "Unauthorized Expense", "amountRWF": 5000, "branchId": "br-sub-1"},
            headers=hdr_mgr,
        )
        assert r_exp.status_code == 403, f"Restricted manager expense must return 403 (got {r_exp.status_code})"

        #    canDeleteRecords=False -> blocked on DELETE Inventory (403)
        r_del = client.delete(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/PRD-BR-1",
            headers=hdr_mgr,
        )
        assert r_del.status_code == 403, f"Restricted manager delete must return 403 (got {r_del.status_code})"

        #    Cross-branch isolation: Manager only sees own branch stock (PRD-BR-1), never Main HQ stock (PRD-HQ-1)
        r_mgr_ws = client.get("/api/v1/workspaces/buy-and-sell", headers=hdr_mgr)
        assert r_mgr_ws.status_code == 200
        mgr_inv_ids = [p.get("id") for p in (r_mgr_ws.get_json()["data"].get("records") or {}).get("Inventory") or []]
        assert "PRD-BR-1" in mgr_inv_ids
        assert "PRD-HQ-1" not in mgr_inv_ids

        #    Expense cap enforcement: when canRecordExpenses=True & maxExpenseLimitRWF=15000,
        #    20,000 RWF expense -> 403, 10,000 RWF expense -> 201
        db.branches.update_one({"id": "br-sub-1"}, {"$set": {"permissions.canRecordExpenses": True}})
        r_exp_over = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Expenses",
            json={"title": "Over Limit Expense", "amountRWF": 20000, "branchId": "br-sub-1"},
            headers=hdr_mgr,
        )
        assert r_exp_over.status_code == 403
        r_exp_ok = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Expenses",
            json={"title": "Within Limit Expense", "amountRWF": 10000, "branchId": "br-sub-1"},
            headers=hdr_mgr,
        )
        assert r_exp_ok.status_code == 201
        db.branches.update_one({"id": "br-sub-1"}, {"$set": {"permissions.canRecordExpenses": False}})

        # 5. WhatsApp Branch Manager RBAC: Menus 3, 4, 8, 11 all blocked
        assert handle_incoming_whatsapp_message(db, "+250788303030", "3")["action"] == "permission_denied_purchase"
        assert handle_incoming_whatsapp_message(db, "+250788303030", "4")["action"] == "permission_denied_expense"
        assert handle_incoming_whatsapp_message(db, "+250788303030", "8")["action"] == "permission_denied_add_product"
        assert handle_incoming_whatsapp_message(db, "+250788303030", "11")["action"] == "branch_mgmt_restricted"

        # 6. Frozen Branch Lock: freezing branch blocks manager writes on WhatsApp & API
        db.branches.update_one({"id": "br-sub-1"}, {"$set": {"status": "Frozen"}})
        r_wa_frozen = handle_incoming_whatsapp_message(db, "+250788303030", "2")
        assert r_wa_frozen["action"] == "branch_frozen"
        r_api_frozen = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={"title": "Frozen Branch Sale", "quantity": 1, "amountRWF": 10000, "branchId": "br-sub-1"},
            headers=hdr_mgr,
        )
        assert r_api_frozen.status_code == 403, f"Frozen branch API write must return 403 (got {r_api_frozen.status_code})"


def test_04_suspended_account_blocked_on_api_and_whatsapp():
    app, db, tokens = _setup_rbac_env()
    patches = _patch_db(db)
    with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
        client = app.test_client()
        hdr_susp = _auth(tokens["suspended"])

        r_api = client.get("/api/v1/workspaces/buy-and-sell", headers=hdr_susp)
        assert r_api.status_code == 403
        assert r_api.get_json()["details"]["code"] == "ACCOUNT_SUSPENDED"

        r_wa = handle_incoming_whatsapp_message(db, "+250788404040", "Hi")
        assert r_wa["action"] == "account_deactivated"


def test_05_super_admin_allowed_on_platform_controls_and_whatsapp_menu_10():
    app, db, tokens = _setup_rbac_env()
    patches = _patch_db(db)
    with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
        client = app.test_client()
        hdr_sa = _auth(tokens["super_admin"])

        assert client.get("/api/v1/super-admin/analytics", headers=hdr_sa).status_code == 200
        assert client.get("/api/v1/super-admin/users", headers=hdr_sa).status_code == 200
        r_wa_sa = handle_incoming_whatsapp_message(db, "+250792946680", "10")
        assert r_wa_sa["action"] == "sa_menu"
