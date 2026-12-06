"""
Regression & entitlement tests for Multi-Architecture Management:
  - Free / Bronze: max 1 architecture (POST /api/v1/auth/architectures returns 403 PLAN_LIMIT_REACHED)
  - Free / Bronze Delete & Switch: POST /api/v1/auth/architectures/replace deletes old workspace and switches cleanly
  - Silver: up to 3 architectures, blocks 4th with 403
  - Gold / Platinum: all 6 architectures with isolated workspaces
  - DELETE /api/v1/auth/architectures/<arch_id>: removes extra architecture while preserving remaining ones
  - WhatsApp Menu 13: switches active architecture on WhatsApp for multi-architecture owners
"""

import unittest
from datetime import datetime, timezone

from flask_jwt_extended import create_access_token

from app import create_app
from app.database import get_db
from app.services.whatsapp_engine import handle_incoming_whatsapp_message
from app.utils.security import hash_password


class MultiArchitectureManagementTestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app()
        self.app.config["TESTING"] = True
        self.client = self.app.test_client()

    def _create_owner(self, email: str, plan: str, arch_id: str = "buy-and-sell", phone: str = "+250788111222"):
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.app.app_context():
            db = get_db()
            db.users.delete_many({"email": email})
            db.workspaces.delete_many({"scopeKey": email})
            db.users.insert_one(
                {
                    "id": f"USR-{email}",
                    "name": "Test Owner",
                    "email": email,
                    "phone": phone,
                    "password_hash": hash_password("Secret123!"),
                    "role": "BUSINESS_OWNER",
                    "businessId": f"BIZ-{email}",
                    "businessName": "Test Multi Biz",
                    "architectureId": arch_id,
                    "enabledArchitectures": [arch_id],
                    "plan": plan,
                    "planTier": plan,
                    "subscriptionStatus": "Active",
                    "accountStatus": "Active",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }
            )
            db.workspaces.insert_one(
                {
                    "scopeKey": email,
                    "architectureId": arch_id,
                    "businessName": "Test Multi Biz",
                    "records": {"Products": [{"id": "P1", "name": "Old Item"}]},
                    "metrics": {"totalSales": 10000},
                }
            )
            token = create_access_token(identity=email)
        return {"Authorization": f"Bearer {token}"}

    def test_free_and_bronze_blocked_from_adding_second_arch_but_can_delete_and_switch(self):
        headers = self._create_owner("free-multi@exbos.test", "Free", "buy-and-sell")

        # 1. Free plan blocked from adding a 2nd business type
        res_add = self.client.post(
            "/api/v1/auth/architectures",
            json={"architectureId": "services"},
            headers=headers,
        )
        self.assertEqual(res_add.status_code, 403)
        body = res_add.get_json()
        self.assertEqual(body.get("code"), "PLAN_LIMIT_REACHED")

        # 2. Replace without DELETE confirmation fails with 400
        res_bad = self.client.post(
            "/api/v1/auth/architectures/replace",
            json={
                "deleteArchitectureId": "buy-and-sell",
                "newArchitectureId": "services",
                "confirmText": "NOPE",
            },
            headers=headers,
        )
        self.assertEqual(res_bad.status_code, 400)

        # 3. Replace with confirmText='DELETE' wipes old workspace and switches to 'services'
        res_rep = self.client.post(
            "/api/v1/auth/architectures/replace",
            json={
                "deleteArchitectureId": "buy-and-sell",
                "newArchitectureId": "services",
                "confirmText": "DELETE",
            },
            headers=headers,
        )
        self.assertEqual(res_rep.status_code, 200)
        rep_data = res_rep.get_json()["data"]
        self.assertEqual(rep_data["activeArchitectureId"], "services")
        self.assertEqual(rep_data["user"]["architectureId"], "services")
        self.assertEqual(rep_data["user"]["enabledArchitectures"], ["services"])

        with self.app.app_context():
            db = get_db()
            self.assertIsNone(db.workspaces.find_one({"scopeKey": "free-multi@exbos.test", "architectureId": "buy-and-sell"}))
            self.assertIsNotNone(db.workspaces.find_one({"scopeKey": "free-multi@exbos.test", "architectureId": "services"}))

    def test_silver_allows_up_to_3_and_blocks_4th_and_delete_works(self):
        headers = self._create_owner("silver-multi@exbos.test", "Silver", "buy-and-sell")

        # Add 2nd and 3rd architectures
        r2 = self.client.post("/api/v1/auth/architectures", json={"architectureId": "services"}, headers=headers)
        self.assertEqual(r2.status_code, 201)
        r3 = self.client.post("/api/v1/auth/architectures", json={"architectureId": "make-and-sell"}, headers=headers)
        self.assertEqual(r3.status_code, 201)
        self.assertEqual(
            r3.get_json()["data"]["user"]["enabledArchitectures"],
            ["buy-and-sell", "services", "make-and-sell"],
        )

        # 4th architecture blocked on Silver (max 3)
        r4 = self.client.post("/api/v1/auth/architectures", json={"architectureId": "agriculture"}, headers=headers)
        self.assertEqual(r4.status_code, 403)
        self.assertEqual(r4.get_json().get("code"), "PLAN_LIMIT_REACHED")

        # Delete 2nd architecture ('services') -> frees a slot
        r_del = self.client.delete(
            "/api/v1/auth/architectures/services",
            json={"confirmText": "DELETE"},
            headers=headers,
        )
        self.assertEqual(r_del.status_code, 200)
        self.assertEqual(
            r_del.get_json()["data"]["user"]["enabledArchitectures"],
            ["buy-and-sell", "make-and-sell"],
        )

        # Now adding 'agriculture' succeeds!
        r5 = self.client.post("/api/v1/auth/architectures", json={"architectureId": "agriculture"}, headers=headers)
        self.assertEqual(r5.status_code, 201)

    def test_gold_allows_all_6_and_whatsapp_menu_13_switches_architecture(self):
        headers = self._create_owner(
            "gold-multi@exbos.test",
            "Gold",
            "buy-and-sell",
            phone="+250788999444",
        )
        for arch in ("make-and-sell", "services", "agriculture", "food-and-hospitality", "hybrid"):
            r = self.client.post("/api/v1/auth/architectures", json={"architectureId": arch}, headers=headers)
            self.assertEqual(r.status_code, 201)

        with self.app.app_context():
            db = get_db()
            # Main menu shows option 13 for multi-architecture owner
            menu_res = handle_incoming_whatsapp_message(db, "+250788999444", "hi")
            self.assertIn("*13.*", menu_res["reply"])

            # Reply 13 -> shows numbered list of enabled architectures
            pick_res = handle_incoming_whatsapp_message(db, "+250788999444", "13")
            self.assertEqual(pick_res["action"], "switch_architecture_pick")
            self.assertIn("Service-Based Business", pick_res["reply"])

            # Reply 3 (services) -> persists whatsappActiveArchitectureId='services'
            sw_res = handle_incoming_whatsapp_message(db, "+250788999444", "3")
            self.assertEqual(sw_res["action"], "architecture_switched")
            self.assertEqual(sw_res["architectureId"], "services")

            updated_u = db.users.find_one({"email": "gold-multi@exbos.test"})
            self.assertEqual(updated_u.get("whatsappActiveArchitectureId"), "services")

    def test_provisional_24h_paid_access_and_super_admin_whatsapp_quick_reject_and_approve(self):
        """
        Regression test:
        1) Submitting payment proof grants instant 24h provisional paid access (no 'scam' Free lock).
        2) Super Admin replying `REJECT <REQ_ID>` on WhatsApp immediately revokes provisional access to Free.
        3) Super Admin replying `APPROVE <REQ_ID>` on WhatsApp confirms full 30-day paid plan.
        4) An expired 24h provisional window automatically falls back to Free.
        """
        from datetime import timedelta
        from app.utils.entitlements import get_effective_plan

        # Seed Super Admin account matching production phone (+250781963981)
        self._create_owner("mugishaleobeni0@gmail.com", "Gold", "buy-and-sell", phone="+250781963981")
        with self.app.app_context():
            get_db().users.update_one(
                {"email": "mugishaleobeni0@gmail.com"},
                {"$set": {"isSuperAdmin": True, "role": "SUPER_ADMIN"}},
            )

        # 1. User starts on Free and submits Silver payment proof
        headers = self._create_owner("pay-user@exbos.test", "Free", "buy-and-sell", phone="+250788333444")
        res = self.client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={
                "plan": "Silver",
                "paymentMethod": "MTN MoMo Business",
                "paymentReference": "MOMO-FAKE-001",
                "payerPhone": "+250788333444",
            },
            headers=headers,
        )
        self.assertEqual(res.status_code, 201)
        body = res.get_json()["data"]
        req_id = body["id"]
        self.assertTrue(body["provisionalAccessActive"])
        self.assertEqual(body["user"]["effectivePlan"], "Silver")

        # Because 24h provisional Silver access is active, user can immediately add a 2nd architecture
        r_arch = self.client.post("/api/v1/auth/architectures", json={"architectureId": "services"}, headers=headers)
        self.assertEqual(r_arch.status_code, 201)

        # 2. Super Admin replies `REJECT <REQ_ID> Fake SMS` directly on WhatsApp (+250781963981)
        with self.app.app_context():
            db = get_db()
            rej_res = handle_incoming_whatsapp_message(db, "+250781963981", f"REJECT {req_id} Fake SMS")
            self.assertEqual(rej_res["action"], "sa_quick_payment_rejected")
            u_after_rej = db.users.find_one({"email": "pay-user@exbos.test"})
            eff_plan, _ = get_effective_plan(u_after_rej)
            self.assertEqual(eff_plan, "free")
            self.assertEqual(u_after_rej.get("provisionalPlanTier"), "")
            req_after_rej = db.subscription_requests.find_one({"id": req_id})
            self.assertEqual(req_after_rej.get("status"), "rejected")

        # 3. User submits valid payment proof -> Super Admin replies `APPROVE <REQ_ID>` on WhatsApp
        res2 = self.client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={
                "plan": "Silver",
                "paymentMethod": "MTN MoMo Business",
                "paymentReference": "MOMO-REAL-999",
                "payerPhone": "+250788333444",
            },
            headers=headers,
        )
        self.assertEqual(res2.status_code, 201)
        req_id_2 = res2.get_json()["data"]["id"]

        with self.app.app_context():
            db = get_db()
            app_res = handle_incoming_whatsapp_message(db, "+250781963981", f"APPROVE {req_id_2}")
            self.assertEqual(app_res["action"], "sa_quick_payment_approved")
            u_after_app = db.users.find_one({"email": "pay-user@exbos.test"})
            self.assertEqual(u_after_app.get("plan"), "Silver")
            self.assertEqual(u_after_app.get("subscriptionStatus"), "Active")
            self.assertEqual(u_after_app.get("provisionalPlanTier"), "")
            self.assertTrue(bool(u_after_app.get("subscriptionExpiry")))

            # 4. Expired 24h provisional window falls back to Free automatically
            expired_user = {
                "email": "expired-prov@exbos.test",
                "plan": "Free",
                "provisionalPlanTier": "Gold",
                "provisionalExpiry": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
            }
            eff_exp, _ = get_effective_plan(expired_user)
            self.assertEqual(eff_exp, "free")

    def test_login_with_registered_phone_number_formats(self):
        """Users can log in using their registered phone number in local, E.164, spaced, or bare formats."""
        self._create_owner("phone-login@exbos.test", "Free", "buy-and-sell", phone="+250 788 777 888")

        for variant in ("0788777888", "+250788777888", "+250 788 777 888", "250788777888", "phone-login@exbos.test"):
            res = self.client.post(
                "/api/v1/auth/login",
                json={"email": variant, "password": "Secret123!"},
            )
            self.assertEqual(res.status_code, 200, f"Failed login for variant {variant}: {res.get_json()}")
            data = res.get_json()["data"]
            self.assertEqual(data["user"]["email"], "phone-login@exbos.test")
            self.assertTrue(bool(data.get("access_token")))

        # Wrong password -> 401
        res_bad_pw = self.client.post(
            "/api/v1/auth/login",
            json={"email": "0788777888", "password": "WrongPassword!"},
        )
        self.assertEqual(res_bad_pw.status_code, 401)

        # Unregistered phone -> 401
        res_unknown = self.client.post(
            "/api/v1/auth/login",
            json={"email": "0788000999", "password": "Secret123!"},
        )
        self.assertEqual(res_unknown.status_code, 401)

    def test_whatsapp_revoke_and_suspend_immediately_sync_to_storage_export(self):
        """
        Regression test:
        Every WhatsApp Super Admin action (REJECT/REVOKE payment, suspend) immediately
        reflects in GET /api/v1/storage/export (`currentUser` + 403 on suspend) and
        propagates to linked staff/branch managers (`ownerScopeKey`).
        """
        self._create_owner("mugishaleobeni0@gmail.com", "Gold", "buy-and-sell", phone="+250781963981")
        with self.app.app_context():
            get_db().users.update_one(
                {"email": "mugishaleobeni0@gmail.com"},
                {"$set": {"isSuperAdmin": True, "role": "SUPER_ADMIN"}},
            )

        headers = self._create_owner("sync-user@exbos.test", "Free", "buy-and-sell", phone="+250788666555")
        # Create a linked branch manager under sync-user@exbos.test
        with self.app.app_context():
            db = get_db()
            db.users.delete_many({"email": "bm-sync@exbos.test"})
            db.users.insert_one(
                {
                    "id": "USR-BM-SYNC",
                    "name": "Branch Mgr",
                    "email": "bm-sync@exbos.test",
                    "ownerScopeKey": "sync-user@exbos.test",
                    "role": "Branch Manager",
                    "plan": "Silver",
                    "planTier": "Silver",
                    "accountStatus": "Active",
                }
            )

        # User submits upgrade -> 24h provisional Silver active in /api/v1/storage/export
        res_upg = self.client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={"plan": "Silver", "paymentReference": "MOMO-SYNC-1", "payerPhone": "+250788666555"},
            headers=headers,
        )
        self.assertEqual(res_upg.status_code, 201)
        req_id = res_upg.get_json()["data"]["id"]

        snap1 = self.client.get("/api/storage?scopeKey=sync-user@exbos.test", headers=headers)
        self.assertEqual(snap1.status_code, 200)
        cu1 = snap1.get_json()["currentUser"]
        self.assertEqual(cu1["effectivePlan"], "Silver")
        self.assertTrue(cu1["provisionalAccessActive"])

        # Super Admin revokes via WhatsApp REJECT -> /api/storage immediately shows Free + staff downgraded
        with self.app.app_context():
            rej = handle_incoming_whatsapp_message(get_db(), "+250781963981", f"REJECT {req_id} Unverified")
            self.assertEqual(rej["action"], "sa_quick_payment_rejected")

        snap2 = self.client.get("/api/storage?scopeKey=sync-user@exbos.test", headers=headers)
        self.assertEqual(snap2.status_code, 200)
        cu2 = snap2.get_json()["currentUser"]
        self.assertEqual(cu2["effectivePlan"], "Free")
        self.assertEqual(cu2["plan"], "Free")
        self.assertFalse(cu2["provisionalAccessActive"])

        with self.app.app_context():
            bm_doc = get_db().users.find_one({"email": "bm-sync@exbos.test"})
            self.assertEqual(bm_doc.get("plan"), "Free")

            # Suspending the user causes /api/storage to immediately return 403 ACCOUNT_SUSPENDED
            get_db().users.update_one(
                {"email": "sync-user@exbos.test"},
                {"$set": {"accountStatus": "Suspended", "suspensionReason": "Fraudulent proof"}},
            )
        snap3 = self.client.get("/api/storage?scopeKey=sync-user@exbos.test", headers=headers)
        self.assertEqual(snap3.status_code, 403)
        snap3_json = snap3.get_json() or {}
        self.assertEqual((snap3_json.get("details") or {}).get("code") or snap3_json.get("code"), "ACCOUNT_SUSPENDED")

    def test_enterprise_paginated_catalog_50_per_page_and_storage_cap(self):
        """
        Phase 2 Enterprise Scale test:
        - Bulk importing >500 products caps embedded db.workspaces at 500 (preventing 16MB BSON crash).
        - GET /api/storage reports catalogMeta.paginated=True and totalProducts=650.
        - GET /api/v1/workspaces/buy-and-sell/catalog serves 50 items/page + SKU search accurately.
        """
        headers = self._create_owner("scale-user@exbos.test", "Gold", "buy-and-sell", phone="+250788444555")
        items = [
            {
                "name": f"Enterprise Item {i:04d}",
                "sku": f"ENT-{i:04d}",
                "category": "Electronics" if i % 2 == 0 else "Hardware",
                "purchasePriceRWF": 1000,
                "sellingPriceRWF": 1500,
                "quantity": 10,
            }
            for i in range(1, 651)
        ]
        res_bulk = self.client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/bulk",
            json={"items": items, "branchId": "main"},
            headers=headers,
        )
        self.assertEqual(res_bulk.status_code, 201)
        self.assertEqual(res_bulk.get_json()["data"]["createdCount"], 650)

        # /api/storage caps embedded Inventory at 500 and marks paginated=True
        snap = self.client.get("/api/storage?scopeKey=scale-user@exbos.test", headers=headers)
        self.assertEqual(snap.status_code, 200)
        snap_data = snap.get_json()
        meta = snap_data["catalogMeta"]["buy-and-sell"]
        self.assertEqual(meta["totalProducts"], 650)
        self.assertEqual(meta["embeddedCount"], 500)
        self.assertTrue(meta["paginated"])

        # Paginated catalog API serves 50/page across 13 pages
        p1 = self.client.get("/api/v1/workspaces/buy-and-sell/catalog?page=1&limit=50", headers=headers)
        self.assertEqual(p1.status_code, 200)
        p1_data = p1.get_json()["data"]
        self.assertEqual(len(p1_data["items"]), 50)
        self.assertEqual(p1_data["totalCount"], 650)
        self.assertEqual(p1_data["totalPages"], 13)
        self.assertEqual(p1_data["totalStockValueRWF"], 650 * 10 * 1000)

        # Server-side SKU search finds item #649 (outside the 500 embedded cap!)
        q_res = self.client.get("/api/v1/workspaces/buy-and-sell/catalog?q=ENT-0649", headers=headers)
        self.assertEqual(q_res.status_code, 200)
        q_data = q_res.get_json()["data"]
        self.assertEqual(q_data["totalCount"], 1)
        self.assertEqual(q_data["items"][0]["sku"], "ENT-0649")


if __name__ == "__main__":
    unittest.main()
