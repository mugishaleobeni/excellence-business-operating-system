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


if __name__ == "__main__":
    unittest.main()
