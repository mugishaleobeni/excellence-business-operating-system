"""
Dedicated Backend Offline Sync, Multi-Device Conflict Resolution & Replay Unit Tests:
1. Multi-device concurrent quantityDelta stock reconciliation + exact-once X-Idempotency-Key replay.
2. Offline sale & product creation with duplicate X-Idempotency-Key and duplicate record.id protection.
3. Offline deletion tombstones preventing /api/storage resurrection + tombstone clear on category re-creation.
4. Offline DELETE RBAC safety: 403 Frozen branch does NOT poison X-Idempotency-Key; retry after unfreeze succeeds
   and records 'DELETE:...' endpoint; subsequent duplicate retry returns 200 idempotentReplay.
5. Offline transaction replay idempotency (zero cashflow double-counting).
6. Offline Cashier Shift open -> offline sale -> close reconciliation using client-generated SHF-... ID + retries.
7. Offline Monthly Commitment add -> update -> pay -> delete using client-generated CMT-... ID + exact-once pay retry.
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from tests.conftest import FakeDB


def _setup_offline_env():
    db = FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()
    owner = "offline.owner@kigali.rw"
    mgr = "offline.mgr@kigali.rw"

    db.users.insert_many([
        {
            "email": owner,
            "name": "Offline Owner",
            "businessName": "Kigali Offline Mart",
            "phone": "+250788444555",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Gold",
            "planTier": "Gold",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
        {
            "email": mgr,
            "name": "Offline Branch Mgr",
            "ownerScopeKey": owner,
            "assignedBranchId": "br-off-1",
            "architectureId": "buy-and-sell",
            "role": "Branch Manager",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
    ])
    db.branches.insert_many([
        {"id": "main", "scopeKey": owner, "name": "Main HQ", "isMain": True, "status": "Active"},
        {
            "id": "br-off-1",
            "scopeKey": owner,
            "name": "Kimironko Branch",
            "isMain": False,
            "status": "Frozen",
            "permissions": {"canDeleteProducts": True, "canDeleteRecords": True, "canAddInventory": True},
        },
    ])
    db.workspaces.insert_one({
        "scopeKey": owner,
        "architectureId": "buy-and-sell",
        "businessName": "Kigali Offline Mart",
        "spendableRWF": 100000.0,
        "monthlyRevenueRWF": 100000.0,
        "netProfitRWF": 25000.0,
        "records": {
            "Products": [
                {
                    "id": "PRD-SYNC-1",
                    "title": "Sugar 50kg",
                    "branchId": "main",
                    "quantity": 20,
                    "currentStock": 20,
                    "purchasePriceRWF": 50000,
                    "sellingPriceRWF": 65000,
                },
                {
                    "id": "PRD-BR-DEL",
                    "title": "Kimironko Oil 5L",
                    "branchId": "br-off-1",
                    "quantity": 10,
                    "currentStock": 10,
                    "purchasePriceRWF": 10000,
                    "sellingPriceRWF": 14000,
                },
            ],
            "Inventory": [
                {
                    "id": "PRD-SYNC-1",
                    "title": "Sugar 50kg",
                    "branchId": "main",
                    "quantity": 20,
                    "currentStock": 20,
                    "purchasePriceRWF": 50000,
                    "sellingPriceRWF": 65000,
                },
                {
                    "id": "PRD-BR-DEL",
                    "title": "Kimironko Oil 5L",
                    "branchId": "br-off-1",
                    "quantity": 10,
                    "currentStock": 10,
                    "purchasePriceRWF": 10000,
                    "sellingPriceRWF": 14000,
                },
            ],
            "Sales": [],
            "Expenses": [],
            "Categories": [{"id": "cat-groceries", "name": "Groceries", "status": "Active"}],
        },
    })

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tokens = {
            "owner": create_access_token(identity=owner),
            "mgr": create_access_token(identity=mgr),
        }
    return app, db, owner, tokens


def _patch_dbs(db):
    return (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.workspaces.get_db", return_value=db),
        patch("app.routes.transactions.get_db", return_value=db),
        patch("app.routes.storage.get_db", return_value=db),
        patch("app.routes.shifts.get_db", return_value=db),
        patch("app.routes.commitments.get_db", return_value=db),
        patch("app.services.whatsapp_client.send_whatsapp_message"),
    )


# ---------------------------------------------------------------------------
# 1. Multi-Device Concurrent Offline quantityDelta & Idempotency Replay
# ---------------------------------------------------------------------------
def test_01_multi_device_concurrent_offline_quantity_delta_and_idempotency():
    app, db, owner, tokens = _setup_offline_env()
    base_hdr = {"Authorization": f"Bearer {tokens['owner']}"}
    ps = _patch_dbs(db)
    with ps[0], ps[1], ps[6]:
        client = app.test_client()

        # Device A (offline) sells 3 units (stale abs=17, delta=-3)
        r_a = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-SYNC-1",
            json={"quantity": 17, "currentStock": 17, "quantityDelta": -3},
            headers={**base_hdr, "X-Idempotency-Key": "q_dev_a_1"},
        )
        assert r_a.status_code == 200

        # Device B (offline) sells 2 units (stale abs=18, delta=-2) -> authoritative 20 - 3 - 2 = 15
        r_b = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-SYNC-1",
            json={"quantity": 18, "currentStock": 18, "quantityDelta": -2},
            headers={**base_hdr, "X-Idempotency-Key": "q_dev_b_1"},
        )
        assert r_b.status_code == 200

        # Device C (offline) restocks +10 units (stale abs=30, delta=+10) -> authoritative 15 + 10 = 25
        r_c = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-SYNC-1",
            json={"quantity": 30, "currentStock": 30, "quantityDelta": 10},
            headers={**base_hdr, "X-Idempotency-Key": "q_dev_c_1"},
        )
        assert r_c.status_code == 200

        # Network drop retry of Device A with same X-Idempotency-Key MUST NOT deduct -3 again!
        r_a_retry = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-SYNC-1",
            json={"quantity": 17, "currentStock": 17, "quantityDelta": -3},
            headers={**base_hdr, "X-Idempotency-Key": "q_dev_a_1"},
        )
        assert r_a_retry.status_code == 200
        assert r_a_retry.get_json()["data"].get("idempotentReplay") is True

        ws = db.workspaces.find_one({"scopeKey": owner, "architectureId": "buy-and-sell"})
        prod = next(p for p in ws["records"]["Products"] if p["id"] == "PRD-SYNC-1")
        assert prod["currentStock"] == 25
        assert prod["quantity"] == 25


# ---------------------------------------------------------------------------
# 2. Offline Sale Create Replay & Transaction Replay (Zero Double-Deduction)
# ---------------------------------------------------------------------------
def test_02_offline_sale_and_transaction_replay_never_duplicate_or_double_count():
    app, db, owner, tokens = _setup_offline_env()
    base_hdr = {"Authorization": f"Bearer {tokens['owner']}"}
    ps = _patch_dbs(db)
    with ps[0], ps[1], ps[2], ps[6]:
        client = app.test_client()

        sale_body = {
            "id": "SALE-OFF-101",
            "productId": "PRD-SYNC-1",
            "title": "Sugar 50kg",
            "quantity": 4,
            "unitPriceRWF": 65000,
            "amountRWF": 260000,
            "paidAmountRWF": 260000,
            "paymentMethod": "Cash",
            "status": "Paid in Full",
        }

        # First sync succeeds (stock 20 -> 16)
        r1 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json=sale_body,
            headers={**base_hdr, "X-Idempotency-Key": "q_sale_101"},
        )
        assert r1.status_code == 201

        # Retry with same X-Idempotency-Key -> 200 idempotentReplay
        r2 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json=sale_body,
            headers={**base_hdr, "X-Idempotency-Key": "q_sale_101"},
        )
        assert r2.status_code == 200
        assert r2.get_json()["data"].get("idempotentReplay") is True

        # Retry with a NEW X-Idempotency-Key but same record ID -> STILL idempotent!
        r3 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json=sale_body,
            headers={**base_hdr, "X-Idempotency-Key": "q_sale_101_fresh_retry"},
        )
        assert r3.status_code == 200

        ws = db.workspaces.find_one({"scopeKey": owner, "architectureId": "buy-and-sell"})
        sales = [s for s in ws["records"]["Sales"] if s["id"] == "SALE-OFF-101"]
        assert len(sales) == 1
        prod = next(p for p in ws["records"]["Products"] if p["id"] == "PRD-SYNC-1")
        assert prod["currentStock"] == 16

        # Offline transaction replay -> spendableRWF increases ONCE:
        # 100,000 initial + 260,000 sale + 40,000 tx = 400,000 (NOT 440,000!)
        tx_body = {
            "id": "TX-OFF-55",
            "architectureId": "buy-and-sell",
            "type": "INFLOW",
            "title": "Offline Sale Cash",
            "amountRWF": 40000,
            "paymentMethod": "Cash",
        }
        t1 = client.post("/api/v1/transactions", json=tx_body, headers={**base_hdr, "X-Idempotency-Key": "q_tx_55"})
        assert t1.status_code == 201
        t2 = client.post("/api/v1/transactions", json=tx_body, headers={**base_hdr, "X-Idempotency-Key": "q_tx_55"})
        assert t2.status_code == 200
        assert t2.get_json()["data"].get("idempotent") is True
        assert db.workspaces.find_one({"scopeKey": owner})["spendableRWF"] == 400000.0


# ---------------------------------------------------------------------------
# 3. Offline DELETE RBAC Safety, Tombstones & Category Re-Creation
# ---------------------------------------------------------------------------
def test_03_offline_delete_rbac_does_not_poison_idempotency_and_tombstones_suppress_resurrection():
    app, db, owner, tokens = _setup_offline_env()
    hdr_own = {"Authorization": f"Bearer {tokens['owner']}"}
    hdr_mgr = {"Authorization": f"Bearer {tokens['mgr']}"}
    ps = _patch_dbs(db)
    with ps[0], ps[1], ps[3], ps[6]:
        client = app.test_client()

        # 1. Branch is Frozen -> Branch Manager's offline DELETE gets 403 and MUST NOT consume X-Idempotency-Key!
        r_frozen = client.delete(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-BR-DEL",
            headers={**hdr_mgr, "X-Idempotency-Key": "q_del_br_1"},
        )
        assert r_frozen.status_code == 403
        assert db.idempotency_keys.find_one({"scopeKey": owner, "key": "q_del_br_1"}) is None

        # 2. Owner unfreezes branch -> retrying with exact SAME X-Idempotency-Key deletes cleanly!
        db.branches.update_one({"scopeKey": owner, "id": "br-off-1"}, {"$set": {"status": "Active"}})
        r_del_ok = client.delete(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-BR-DEL",
            headers={**hdr_mgr, "X-Idempotency-Key": "q_del_br_1"},
        )
        assert r_del_ok.status_code == 200
        key_doc = db.idempotency_keys.find_one({"scopeKey": owner, "key": "q_del_br_1"})
        assert key_doc is not None
        assert key_doc["endpoint"].startswith("DELETE:")

        # 3. Second duplicate replay returns 200 idempotentReplay
        r_del_dup = client.delete(
            "/api/v1/workspaces/buy-and-sell/records/Products/PRD-BR-DEL",
            headers={**hdr_mgr, "X-Idempotency-Key": "q_del_br_1"},
        )
        assert r_del_dup.status_code == 200
        assert r_del_dup.get_json()["data"].get("idempotentReplay") is True

        # 4. Deleted Category is tombstoned in /api/storage, and re-creating it clears the tombstone cleanly
        r_cat_del = client.delete(
            "/api/v1/workspaces/buy-and-sell/records/Categories/cat-groceries",
            headers=hdr_own,
        )
        assert r_cat_del.status_code == 200
        snap1 = client.get("/api/storage", headers=hdr_own).get_json()
        cats1 = [c.get("name") if isinstance(c, dict) else c for c in snap1["workspaces"]["buy-and-sell"]["records"]["Categories"]]
        assert "Groceries" not in cats1

        r_cat_readd = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Categories",
            json={"id": "cat-groceries-v2", "name": "Groceries", "status": "Active"},
            headers=hdr_own,
        )
        assert r_cat_readd.status_code == 201
        snap2 = client.get("/api/storage", headers=hdr_own).get_json()
        cats2 = [c.get("name") if isinstance(c, dict) else c for c in snap2["workspaces"]["buy-and-sell"]["records"]["Categories"]]
        assert "Groceries" in cats2


# ---------------------------------------------------------------------------
# 4. Offline Cashier Shift Full Lifecycle (Client SHF-... ID + Idempotent Retries)
# ---------------------------------------------------------------------------
def test_04_offline_cashier_shift_open_sale_close_reconciles_with_client_id_and_retries():
    app, db, owner, tokens = _setup_offline_env()
    base_hdr = {"Authorization": f"Bearer {tokens['owner']}"}
    ps = _patch_dbs(db)
    with ps[0], ps[1], ps[4], ps[6]:
        client = app.test_client()
        client_shift_id = "SHF-173999000111"

        # 1. Offline queued shift_open replays with client-generated SHF-... ID
        r_open1 = client.post(
            "/api/v1/shifts/open",
            json={"id": client_shift_id, "branchId": "main", "archId": "buy-and-sell", "openingFloatRWF": 30000, "cashierName": "Alice"},
            headers={**base_hdr, "X-Idempotency-Key": "q_shf_open_1"},
        )
        assert r_open1.status_code == 201
        assert r_open1.get_json()["data"]["shift"]["id"] == client_shift_id

        # 2. Flaky network retry of shift_open returns 200 idempotentReplay (NEVER 409!)
        r_open_retry = client.post(
            "/api/v1/shifts/open",
            json={"id": client_shift_id, "branchId": "main", "archId": "buy-and-sell", "openingFloatRWF": 30000, "cashierName": "Alice"},
            headers={**base_hdr, "X-Idempotency-Key": "q_shf_open_1"},
        )
        assert r_open_retry.status_code == 200
        assert r_open_retry.get_json()["data"]["idempotentReplay"] is True

        # 3. Offline cash sale during the shift (50,000 RWF cash) -> Expected Cash = 30,000 + 50,000 = 80,000
        r_sale = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={"id": "SALE-SHF-1", "title": "Sugar", "quantity": 1, "amountRWF": 50000, "paidAmountRWF": 50000, "paymentMethod": "Cash", "status": "Paid in Full", "branchId": "main"},
            headers={**base_hdr, "X-Idempotency-Key": "q_shf_sale_1"},
        )
        assert r_sale.status_code == 201

        # 4. Offline queued shift_close references exact same client_shift_id -> succeeds (NO 404!)
        r_close1 = client.post(
            f"/api/v1/shifts/{client_shift_id}/close",
            json={"countedCashRWF": 78000, "closingNotes": "Closed offline"},
            headers={**base_hdr, "X-Idempotency-Key": "q_shf_close_1"},
        )
        assert r_close1.status_code == 200
        closed_shift = r_close1.get_json()["data"]["shift"]
        assert closed_shift["status"] == "closed"
        assert closed_shift["expectedCashRWF"] == 80000
        assert closed_shift["varianceRWF"] == -2000

        # 5. Flaky network retry of shift_close with same X-Idempotency-Key -> 200 idempotentReplay (NOT 400!)
        r_close_retry = client.post(
            f"/api/v1/shifts/{client_shift_id}/close",
            json={"countedCashRWF": 78000, "closingNotes": "Closed offline"},
            headers={**base_hdr, "X-Idempotency-Key": "q_shf_close_1"},
        )
        assert r_close_retry.status_code == 200
        assert r_close_retry.get_json()["data"]["idempotentReplay"] is True


# ---------------------------------------------------------------------------
# 5. Offline Monthly Commitment Lifecycle (Client CMT-... ID + Exact-Once Pay)
# ---------------------------------------------------------------------------
def test_05_offline_monthly_commitment_create_update_pay_delete_reconciles_without_double_pay():
    app, db, owner, tokens = _setup_offline_env()
    base_hdr = {"Authorization": f"Bearer {tokens['owner']}"}
    ps = _patch_dbs(db)
    with ps[0], ps[5], ps[6]:
        client = app.test_client()
        client_cid = "CMT-173999000222"

        # 1. Offline queued commitment_add preserves client CMT-... ID
        r_add = client.post(
            "/api/v1/commitments",
            json={
                "id": client_cid,
                "kind": "fixed_bill",
                "name": "Shop Rent",
                "roleOrCategory": "Shop Rent",
                "monthlyAmountRWF": 250000,
                "dueDay": 5,
                "archId": "buy-and-sell",
                "branchId": "main",
            },
            headers={**base_hdr, "X-Idempotency-Key": "q_cmt_add_1"},
        )
        assert r_add.status_code == 201
        assert r_add.get_json()["data"]["commitment"]["id"] == client_cid

        # 2. Retry of commitment_add returns 200 idempotentReplay without duplicating
        r_add_retry = client.post(
            "/api/v1/commitments",
            json={"id": client_cid, "kind": "fixed_bill", "name": "Shop Rent", "monthlyAmountRWF": 250000},
            headers={**base_hdr, "X-Idempotency-Key": "q_cmt_add_1"},
        )
        assert r_add_retry.status_code == 200
        assert r_add_retry.get_json()["data"]["idempotentReplay"] is True
        assert db.monthly_commitments.count_documents({"scopeKey": owner, "id": client_cid}) == 1

        # 3. Offline queued commitment_update targets same client_cid -> 200 (NO 404!)
        r_upd = client.put(
            f"/api/v1/commitments/{client_cid}",
            json={"monthlyAmountRWF": 280000},
            headers={**base_hdr, "X-Idempotency-Key": "q_cmt_upd_1"},
        )
        assert r_upd.status_code == 200
        assert r_upd.get_json()["data"]["commitment"]["monthlyAmountRWF"] == 280000

        # 4. Offline queued commitment_pay + flaky retry MUST record expense & transaction ONCE!
        r_pay1 = client.post(
            f"/api/v1/commitments/{client_cid}/pay",
            json={"amountRWF": 140000, "paymentMethod": "MTN MoMo", "archId": "buy-and-sell"},
            headers={**base_hdr, "X-Idempotency-Key": "q_cmt_pay_1"},
        )
        assert r_pay1.status_code == 201

        r_pay_retry = client.post(
            f"/api/v1/commitments/{client_cid}/pay",
            json={"amountRWF": 140000, "paymentMethod": "MTN MoMo", "archId": "buy-and-sell"},
            headers={**base_hdr, "X-Idempotency-Key": "q_cmt_pay_1"},
        )
        assert r_pay_retry.status_code == 200
        assert r_pay_retry.get_json()["data"]["idempotentReplay"] is True

        ws = db.workspaces.find_one({"scopeKey": owner, "architectureId": "buy-and-sell"})
        cmt_exps = [e for e in ws["records"]["Expenses"] if e.get("commitmentId") == client_cid]
        assert len(cmt_exps) == 1
        assert db.transactions.count_documents({"scopeKey": owner, "sourceModule": "Expenses"}) == 1

        # 5. Offline commitment_delete removes commitment cleanly
        r_del = client.delete(
            f"/api/v1/commitments/{client_cid}",
            headers={**base_hdr, "X-Idempotency-Key": "q_cmt_del_1"},
        )
        assert r_del.status_code == 200
        assert db.monthly_commitments.find_one({"scopeKey": owner, "id": client_cid}) is None
