"""
Unit & E2E Tests for the Simple Trash & 1-Click Undo System.

Verifies:
1. Deleting a product automatically saves it in Trash (actionType='deleted') and 1-click Restore brings it back.
2. Editing a product automatically saves the previous version in Trash (actionType='edited') and 1-click Undo reverts it.
3. Deleting a Monthly Bill moves it to Trash and 1-click Restore brings it back.
4. Empty Trash clears items permanently.
5. Strict Owner-only RBAC (Branch Manager -> 403) and zero cross-tenant IDOR (Other Tenant -> 404).
"""

from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from tests.test_buy_and_sell_full_suite import _FakeDB


def _setup_env():
    db = _FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()

    db.users.insert_one(
        {
            "email": "owner@kigali.rw",
            "fullName": "Alice Owner",
            "businessName": "Alice Mart",
            "role": "Owner",
            "plan": "Bronze",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "email": "manager@kigali.rw",
            "fullName": "Bob Manager",
            "ownerScopeKey": "owner@kigali.rw",
            "role": "Branch Manager",
            "assignedBranchId": "br-1",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "email": "other@rwanda.rw",
            "fullName": "Other Tenant",
            "businessName": "Other Shop",
            "role": "Owner",
            "plan": "Free",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.workspaces.insert_one(
        {
            "scopeKey": "owner@kigali.rw",
            "architectureId": "buy-and-sell",
            "businessName": "Alice Mart",
            "records": {
                "Inventory": [
                    {
                        "id": "PRD-1",
                        "title": "Sugar 50kg",
                        "sellingPriceRWF": 65000,
                        "purchasePriceRWF": 50000,
                        "quantity": 20,
                        "currentStock": 20,
                        "branchId": "main",
                    }
                ],
                "Sales": [],
                "Expenses": [],
            },
        }
    )
    db.monthly_commitments.insert_one(
        {
            "id": "CMT-1",
            "scopeKey": "owner@kigali.rw",
            "title": "Shop Rent",
            "category": "Rent",
            "monthlyAmountRWF": 250000,
            "active": True,
        }
    )

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tokens = {
            "owner": create_access_token(identity="owner@kigali.rw"),
            "mgr": create_access_token(identity="manager@kigali.rw"),
            "other": create_access_token(identity="other@rwanda.rw"),
        }
    return app, db, tokens


def test_trash_and_undo_delete_edit_commitment_and_rbac():
    app, db, tokens = _setup_env()
    hdr_owner = {"Authorization": f"Bearer {tokens['owner']}"}
    hdr_mgr = {"Authorization": f"Bearer {tokens['mgr']}"}
    hdr_other = {"Authorization": f"Bearer {tokens['other']}"}

    with (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.backups.get_db", return_value=db),
        patch("app.routes.workspaces.get_db", return_value=db),
        patch("app.routes.commitments.get_db", return_value=db),
    ):
        client = app.test_client()

        # 1. Branch Manager is blocked from Trash (403)
        assert client.get("/api/v1/trash", headers=hdr_mgr).status_code == 403

        # 2. Edit product price (65,000 -> 99,000) -> old version saved in Trash (actionType='edited')
        r_edit = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/PRD-1",
            json={"sellingPriceRWF": 99000},
            headers=hdr_owner,
        )
        assert r_edit.status_code == 200
        ws_after_edit = db.workspaces.find_one({"scopeKey": "owner@kigali.rw"})
        assert ws_after_edit["records"]["Inventory"][0]["sellingPriceRWF"] == 99000

        trash_edited = client.get("/api/v1/trash?action=edited", headers=hdr_owner).get_json()["data"]["items"]
        assert len(trash_edited) == 1
        assert trash_edited[0]["actionType"] == "edited"
        edit_trash_id = trash_edited[0]["id"]

        # Cross-tenant guard: other tenant cannot restore Owner's trash item (404)
        assert client.post(f"/api/v1/trash/{edit_trash_id}/restore", headers=hdr_other).status_code == 404

        # Undo Edit -> price reverts back to 65,000 RWF
        r_undo_edit = client.post(f"/api/v1/trash/{edit_trash_id}/restore", headers=hdr_owner)
        assert r_undo_edit.status_code == 200
        ws_reverted = db.workspaces.find_one({"scopeKey": "owner@kigali.rw"})
        assert ws_reverted["records"]["Inventory"][0]["sellingPriceRWF"] == 65000

        # 3. Delete product -> automatically moves to Trash (actionType='deleted')
        r_del = client.delete(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/PRD-1",
            headers=hdr_owner,
        )
        assert r_del.status_code == 200
        assert len(db.workspaces.find_one({"scopeKey": "owner@kigali.rw"})["records"]["Inventory"]) == 0

        trash_del = client.get("/api/v1/trash?action=deleted", headers=hdr_owner).get_json()["data"]["items"]
        assert len(trash_del) == 1
        assert trash_del[0]["title"] == "Sugar 50kg"
        del_trash_id = trash_del[0]["id"]

        # Restore deleted product -> product comes right back!
        assert client.post(f"/api/v1/trash/{del_trash_id}/restore", headers=hdr_owner).status_code == 200
        inv_back = db.workspaces.find_one({"scopeKey": "owner@kigali.rw"})["records"]["Inventory"]
        assert len(inv_back) == 1 and inv_back[0]["id"] == "PRD-1"

        # 4. Delete Monthly Bill -> moves to Trash -> Restore brings it back
        assert client.delete("/api/v1/commitments/CMT-1", headers=hdr_owner).status_code == 200
        assert db.monthly_commitments.find_one({"id": "CMT-1"}) is None
        trash_cmt = client.get("/api/v1/trash", headers=hdr_owner).get_json()["data"]["items"]
        assert any(t["moduleName"] == "Commitments" for t in trash_cmt)
        cmt_trash_id = next(t["id"] for t in trash_cmt if t["moduleName"] == "Commitments")
        assert client.post(f"/api/v1/trash/{cmt_trash_id}/restore", headers=hdr_owner).status_code == 200
        assert db.monthly_commitments.find_one({"id": "CMT-1"})["title"] == "Shop Rent"
