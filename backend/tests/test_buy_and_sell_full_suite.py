"""
Full End-to-End Unit & Integration Test Suite for ExBOS Buy & Sell + Multi-Branch + Financial Formulas.

Exercises real Flask API endpoints (`workspaces`, `branches`, `transactions`, `whatsapp_engine`)
against an isolated in-memory MongoDB mock to verify:
  1. Product CRUD, oversell guard (400), idempotent `quantityDelta` stock updates.
  2. Cash, MoMo, and Credit (Unpaid) sales, restock purchases, and operating expenses.
  3. Exact financial formulas (Revenue, Actual Cash Received, Receivables, COGS, Gross Profit,
     Net Profit, Liquid Cash, and Stock Valuation) down to the exact RWF.
  4. Multi-branch creation, atomic HQ -> Branch stock transfer (zero stock duplication),
     over-transfer protection, per-branch Sales/Expenses, Branch Analytics & Intelligence
     inspection, and consolidated company totals (`HQ + Sub-Branch == Company Total`).
  5. Branch Freeze/Unfreeze and WhatsApp Branch Management Hub end-to-end.
"""

from __future__ import annotations

import copy
import re
from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.services.whatsapp_engine import handle_incoming_whatsapp_message
from app.utils.entitlements import invalidate_plan_limits_cache


# ---------------------------------------------------------------------------
# Lightweight in-memory MongoDB mock supporting Mongo query & update operators
# ---------------------------------------------------------------------------
def _get_nested(doc, key):
    cur = doc
    for part in key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _set_nested(doc, key, val):
    parts = key.split(".")
    cur = doc
    for part in parts[:-1]:
        if part not in cur or not isinstance(cur[part], dict):
            cur[part] = {}
        cur = cur[part]
    cur[parts[-1]] = val


def _match(doc, query):
    for k, cond in (query or {}).items():
        if k == "$or" and isinstance(cond, list):
            if not any(_match(doc, sub) for sub in cond):
                return False
            continue
        if k == "$and" and isinstance(cond, list):
            if not all(_match(doc, sub) for sub in cond):
                return False
            continue
        val = _get_nested(doc, k)
        if isinstance(cond, dict):
            if "$in" in cond and val not in cond["$in"]:
                return False
            if "$ne" in cond and val == cond["$ne"]:
                return False
            if "$regex" in cond:
                flags = re.IGNORECASE if "i" in str(cond.get("$options") or "") else 0
                if not re.search(cond["$regex"], str(val or ""), flags):
                    return False
        elif val != cond:
            return False
    return True


class _FakeCursor(list):
    def sort(self, key, direction=1):
        if isinstance(key, list):
            for k, d in reversed(key):
                super().sort(key=lambda doc: str(_get_nested(doc, k) or ""), reverse=(d == -1))
        else:
            super().sort(key=lambda doc: str(_get_nested(doc, key) or ""), reverse=(direction == -1))
        return self

    def limit(self, n):
        return _FakeCursor(self[:n])


class _FakeResult:
    def __init__(self, matched=0, modified=0, upserted_id=None, deleted=0):
        self.matched_count = matched
        self.modified_count = modified
        self.upserted_id = upserted_id
        self.deleted_count = deleted


class _FakeCollection:
    def __init__(self):
        self.docs: list[dict] = []

    def insert_one(self, doc):
        d = copy.deepcopy(doc)
        d.setdefault("_id", f"oid-{len(self.docs) + 1}")
        self.docs.append(d)
        return _FakeResult(upserted_id=d["_id"])

    def find(self, query=None, projection=None):
        out = []
        for d in self.docs:
            if _match(d, query):
                item = copy.deepcopy(d)
                if projection and projection.get("_id") == 0:
                    item.pop("_id", None)
                out.append(item)
        return _FakeCursor(out)

    def find_one(self, query=None, projection=None, sort=None):
        matches = self.find(query, projection)
        if sort:
            matches.sort(sort)
        return matches[0] if matches else None

    def count_documents(self, query=None):
        return len(self.find(query))

    def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if _match(d, query):
                for k, v in (update.get("$set") or {}).items():
                    _set_nested(d, k, copy.deepcopy(v))
                for k, v in (update.get("$inc") or {}).items():
                    cur = _get_nested(d, k) or 0
                    _set_nested(d, k, cur + v)
                for k, v in (update.get("$push") or {}).items():
                    cur = _get_nested(d, k)
                    if not isinstance(cur, list):
                        cur = []
                        _set_nested(d, k, cur)
                    cur.append(copy.deepcopy(v))
                return _FakeResult(matched=1, modified=1)
        if upsert:
            new_doc: dict = {"_id": f"oid-{len(self.docs) + 1}"}
            for k, v in (query or {}).items():
                if not k.startswith("$") and not isinstance(v, dict):
                    _set_nested(new_doc, k, copy.deepcopy(v))
            for k, v in (update.get("$setOnInsert") or {}).items():
                _set_nested(new_doc, k, copy.deepcopy(v))
            for k, v in (update.get("$set") or {}).items():
                _set_nested(new_doc, k, copy.deepcopy(v))
            self.docs.append(new_doc)
            return _FakeResult(upserted_id=new_doc["_id"])
        return _FakeResult()

    def update_many(self, query, update):
        count = 0
        for d in self.docs:
            if _match(d, query):
                for k, v in (update.get("$set") or {}).items():
                    _set_nested(d, k, copy.deepcopy(v))
                count += 1
        return _FakeResult(matched=count, modified=count)

    def delete_one(self, query):
        for idx, d in enumerate(self.docs):
            if _match(d, query):
                self.docs.pop(idx)
                return _FakeResult(deleted=1)
        return _FakeResult()

    def delete_many(self, query):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _match(d, query)]
        return _FakeResult(deleted=before - len(self.docs))


class _FakeDB:
    def __init__(self):
        self._cols: dict[str, _FakeCollection] = {}

    def __getattr__(self, name):
        if name not in self._cols:
            self._cols[name] = _FakeCollection()
        return self._cols[name]


def _setup_buy_and_sell_env():
    """Create a fresh Flask test client + isolated _FakeDB seeded with a Gold Buy & Sell business."""
    invalidate_plan_limits_cache()
    fake_db = _FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()
    owner_email = "owner@kigalimart.rw"

    fake_db.users.insert_one(
        {
            "id": "USR-KM-1",
            "name": "Kigali Owner",
            "email": owner_email,
            "phone": "+250788100200",
            "role": "BUSINESS_OWNER",
            "businessId": "BIZ-KM-1",
            "businessName": "Kigali Mart",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
            "accountStatus": "Active",
            "created_at": now_iso,
            "updated_at": now_iso,
        }
    )
    fake_db.branches.insert_one(
        {
            "id": "main",
            "scopeKey": owner_email,
            "name": "Kigali Mart (Main HQ)",
            "location": "Kigali",
            "architectureId": "buy-and-sell",
            "isMain": True,
            "status": "Active",
            "createdAt": now_iso,
        }
    )
    fake_db.workspaces.insert_one(
        {
            "scopeKey": owner_email,
            "architectureId": "buy-and-sell",
            "businessName": "Kigali Mart",
            "ownerName": "Kigali Owner",
            "email": owner_email,
            "spendableRWF": 0.0,
            "monthlyRevenueRWF": 0.0,
            "netProfitRWF": 0.0,
            "metrics": {"openingCashRWF": 0.0, "openingMomoRWF": 0.0, "openingBankRWF": 0.0},
            "records": {
                "Inventory": [],
                "Products": [],
                "Sales": [],
                "Purchases": [],
                "Expenses": [],
                "Customers": [],
                "Suppliers": [],
            },
            "updated_at": now_iso,
        }
    )

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        token = create_access_token(identity=owner_email)

    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    return app, fake_db, owner_email, headers


def _patch_all_get_db(fake_db):
    return (
        patch("app.get_db", return_value=fake_db),
        patch("app.database.get_db", return_value=fake_db),
        patch("app.routes.workspaces.get_db", return_value=fake_db),
        patch("app.routes.branches.get_db", return_value=fake_db),
        patch("app.routes.transactions.get_db", return_value=fake_db),
        patch("app.routes.auth.get_db", return_value=fake_db),
    )


def test_01_full_buy_and_sell_lifecycle_and_exact_financial_formulas():
    """
    Full Buy & Sell flow:
      - Add 3 products (Rice, Oil, Red Nike Sneakers)
      - Oversell guard rejects qty > stock (400)
      - Cash sale + MoMo sale + Unpaid Credit sale + Restock purchase + 2 Operating expenses
      - Verify EVERY financial formula (Revenue, Cash Received, Receivables, COGS, Gross Profit,
        Net Profit, Liquid Cash, Stock Valuation) to the exact RWF.
    """
    app, db, owner_email, headers = _setup_buy_and_sell_env()
    p1, p2, p3, p4, p5, p6 = _patch_all_get_db(db)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with p1, p2, p3, p4, p5, p6:
        client = app.test_client()

        # 1. Add 3 Buy & Sell products to Main HQ Inventory
        r_rice = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory",
            json={
                "id": "PRD-RICE",
                "title": "Rice 25kg",
                "purchasePriceRWF": 25000,
                "unitCostRWF": 25000,
                "sellingPriceRWF": 35000,
                "quantity": 50,
                "currentStock": 50,
                "lowStockAlert": 10,
                "branchId": "main",
            },
            headers=headers,
        )
        assert r_rice.status_code in (200, 201), r_rice.get_json()

        r_oil = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory",
            json={
                "id": "PRD-OIL",
                "title": "Cooking Oil 5L",
                "purchasePriceRWF": 10000,
                "unitCostRWF": 10000,
                "sellingPriceRWF": 14000,
                "quantity": 30,
                "currentStock": 30,
                "lowStockAlert": 5,
                "branchId": "main",
            },
            headers=headers,
        )
        assert r_oil.status_code in (200, 201), r_oil.get_json()

        r_shoe = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory",
            json={
                "id": "PRD-NIKE",
                "title": "Nike Sneakers",
                "color": "Red",
                "style": "Size 42",
                "purchasePriceRWF": 20000,
                "unitCostRWF": 20000,
                "sellingPriceRWF": 30000,
                "quantity": 10,
                "currentStock": 10,
                "lowStockAlert": 3,
                "branchId": "main",
            },
            headers=headers,
        )
        assert r_shoe.status_code in (200, 201), r_shoe.get_json()

        # 2. Oversell guard: trying to sell 999 Rice when only 50 in stock -> 400
        r_over = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={
                "title": "Rice 25kg",
                "productId": "PRD-RICE",
                "quantity": 999,
                "unitPriceRWF": 35000,
                "amountRWF": 34965000,
                "paymentMethod": "Cash",
                "status": "Paid in Full",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )
        assert r_over.status_code == 400, f"Expected 400 oversell guard, got {r_over.status_code}"

        # 3. Record Cash Sale: 10x Rice @ 35,000 = 350,000 (COGS = 250,000, GP = 100,000)
        r_s1 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={
                "id": "SALE-1",
                "title": "Rice 25kg",
                "productId": "PRD-RICE",
                "quantity": 10,
                "unitPriceRWF": 35000,
                "unitCostRWF": 25000,
                "amountRWF": 350000,
                "paidAmountRWF": 350000,
                "remainingAmountRWF": 0,
                "paymentMethod": "Cash",
                "status": "Paid in Full",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )
        assert r_s1.status_code in (200, 201), r_s1.get_json()

        # 4. Record MoMo Sale: 5x Oil @ 14,000 = 70,000 (COGS = 50,000, GP = 20,000)
        r_s2 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={
                "id": "SALE-2",
                "title": "Cooking Oil 5L",
                "productId": "PRD-OIL",
                "quantity": 5,
                "unitPriceRWF": 14000,
                "unitCostRWF": 10000,
                "amountRWF": 70000,
                "paidAmountRWF": 70000,
                "remainingAmountRWF": 0,
                "paymentMethod": "MTN MoMo Business",
                "status": "Paid in Full",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )
        assert r_s2.status_code in (200, 201), r_s2.get_json()

        # 5. Record Credit (Unpaid) Sale: 2x Nike @ 30,000 = 60,000 (COGS = 40,000, GP = 20,000, Paid = 0)
        r_s3 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={
                "id": "SALE-3",
                "title": "Nike Sneakers",
                "productId": "PRD-NIKE",
                "quantity": 2,
                "unitPriceRWF": 30000,
                "unitCostRWF": 20000,
                "amountRWF": 60000,
                "paidAmountRWF": 0,
                "remainingAmountRWF": 60000,
                "paymentMethod": "Customer Credit",
                "customer": "Eric Mugabo",
                "status": "Unpaid",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )
        assert r_s3.status_code in (200, 201), r_s3.get_json()

        # 6. Record Restock Purchase: 10x Oil @ 10,000 = 100,000 (Paid Cash)
        r_p1 = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Purchases",
            json={
                "id": "PUR-1",
                "title": "Cooking Oil 5L",
                "productId": "PRD-OIL",
                "quantity": 10,
                "unitCostRWF": 10000,
                "amountRWF": 100000,
                "paidAmountRWF": 100000,
                "remainingAmountRWF": 0,
                "paymentMethod": "Cash",
                "paymentStatus": "Paid",
                "deliveryStatus": "Received",
                "status": "Paid",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )
        assert r_p1.status_code in (200, 201), r_p1.get_json()

        # 7. Record 2 Operating Expenses: Rent (50,000) + Electricity (15,000) = 65,000
        for exp_id, exp_title, exp_amt in [
            ("EXP-1", "Shop Rent", 50000),
            ("EXP-2", "Electricity Bill", 15000),
        ]:
            r_e = client.post(
                "/api/v1/workspaces/buy-and-sell/records/Expenses",
                json={
                    "id": exp_id,
                    "title": exp_title,
                    "category": "Operating Expense",
                    "amountRWF": exp_amt,
                    "paymentMethod": "Cash",
                    "status": "Paid",
                    "branchId": "main",
                    "date": today,
                },
                headers=headers,
            )
            assert r_e.status_code in (200, 201), r_e.get_json()

        # 8. Verify live inventory quantities in workspace
        ws = db.workspaces.find_one({"scopeKey": owner_email, "architectureId": "buy-and-sell"})
        inv_by_id = {p["id"]: p for p in ws["records"]["Inventory"]}
        assert inv_by_id["PRD-RICE"]["currentStock"] == 40
        assert inv_by_id["PRD-OIL"]["currentStock"] == 35
        assert inv_by_id["PRD-NIKE"]["currentStock"] == 8

        # 9. Verify Financial Intelligence API exact formulas
        r_fi = client.get("/api/v1/workspaces/buy-and-sell/financial-intelligence", headers=headers)
        assert r_fi.status_code == 200, r_fi.get_json()
        fi = r_fi.get_json()["data"]
        assert fi["totalSalesRevenueRWF"] == 480000
        assert fi["actualPaymentsReceivedRWF"] == 420000
        assert fi["outstandingCustomerDebtsRWF"] == 60000
        assert fi["costOfGoodsSoldRWF"] == 340000
        assert fi["grossProfitRWF"] == 140000
        assert fi["operatingExpensesRWF"] == 65000
        assert fi["netProfitRWF"] == 75000
        assert fi["availableBusinessCashRWF"] == 255000
        # Stock valuation: (40 * 25,000) + (35 * 10,000) + (8 * 20,000) = 1,510,000 RWF
        assert fi["stockValueRWF"] == 1510000


def test_02_add_branch_atomic_transfer_inspect_analytics_and_consolidation():
    """
    Full Multi-Branch Buy & Sell flow:
      - Add sub-branch 'Nyabugogo Branch'
      - Atomic HQ -> Branch stock transfer (15 Rice) -> HQ 25 + Branch 15 == 40 (zero duplication)
      - Over-transfer rejected (400)
      - Branch Sale (5 Rice = 175k, COGS 125k, GP 50k) + Branch Expense (10k) -> Branch Net Profit = 40k
      - Inspect both `/branches/analytics` and `/branches/intelligence` -> verify exact per-branch
        and consolidated company P&L & stock totals!
    """
    app, db, owner_email, headers = _setup_buy_and_sell_env()
    p1, p2, p3, p4, p5, p6 = _patch_all_get_db(db)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with p1, p2, p3, p4, p5, p6:
        client = app.test_client()

        # Seed Main HQ product + 1 HQ sale + 1 HQ expense
        client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory",
            json={
                "id": "PRD-RICE",
                "title": "Rice 25kg",
                "purchasePriceRWF": 25000,
                "unitCostRWF": 25000,
                "sellingPriceRWF": 35000,
                "quantity": 50,
                "currentStock": 50,
                "branchId": "main",
            },
            headers=headers,
        )
        client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={
                "id": "HQ-SALE-1",
                "title": "Rice 25kg",
                "productId": "PRD-RICE",
                "quantity": 10,
                "unitPriceRWF": 35000,
                "unitCostRWF": 25000,
                "amountRWF": 350000,
                "paidAmountRWF": 350000,
                "paymentMethod": "Cash",
                "status": "Paid in Full",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )
        client.post(
            "/api/v1/workspaces/buy-and-sell/records/Expenses",
            json={
                "id": "HQ-EXP-1",
                "title": "HQ Rent",
                "amountRWF": 40000,
                "paymentMethod": "Cash",
                "status": "Paid",
                "branchId": "main",
                "date": today,
            },
            headers=headers,
        )

        # 1. Add Sub-Branch
        r_br = client.post(
            "/api/v1/branches",
            json={"name": "Nyabugogo Branch", "location": "Nyabugogo, Kigali", "architectureId": "buy-and-sell"},
            headers=headers,
        )
        assert r_br.status_code in (200, 201), r_br.get_json()
        br_id = r_br.get_json()["data"]["branch"]["id"]
        assert br_id and br_id != "main"

        # 2. Over-transfer guard: HQ has 40 Rice; transferring 99 must fail with 400
        r_over_tr = client.post(
            f"/api/v1/branches/{br_id}/transfer-stock",
            json={"productId": "PRD-RICE", "quantity": 99, "architectureId": "buy-and-sell"},
            headers=headers,
        )
        assert r_over_tr.status_code == 400

        # 3. Atomic HQ -> Branch Transfer: 15 Rice from Main HQ (40 -> 25) to Nyabugogo (0 -> 15)
        r_tr = client.post(
            f"/api/v1/branches/{br_id}/transfer-stock",
            json={"productId": "PRD-RICE", "quantity": 15, "architectureId": "buy-and-sell", "notes": "Opening stock"},
            headers=headers,
        )
        assert r_tr.status_code in (200, 201), r_tr.get_json()

        ws_after_tr = db.workspaces.find_one({"scopeKey": owner_email, "architectureId": "buy-and-sell"})
        hq_items = [i for i in ws_after_tr["records"]["Inventory"] if i.get("branchId") == "main"]
        br_items = [i for i in ws_after_tr["records"]["Inventory"] if i.get("branchId") == br_id]
        assert len(hq_items) == 1 and hq_items[0]["currentStock"] == 25
        assert len(br_items) == 1 and br_items[0]["currentStock"] == 15
        # Stock conservation invariant: HQ + Branch == 40 (ZERO duplication)
        assert hq_items[0]["currentStock"] + br_items[0]["currentStock"] == 40

        # 4. Record Branch Sale (5x Rice = 175,000, COGS 125,000, GP 50,000) & Branch Expense (10,000)
        br_prod_id = br_items[0]["id"]
        r_bs = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={
                "id": "BR-SALE-1",
                "title": "Rice 25kg",
                "productId": br_prod_id,
                "quantity": 5,
                "unitPriceRWF": 35000,
                "unitCostRWF": 25000,
                "amountRWF": 175000,
                "paidAmountRWF": 175000,
                "paymentMethod": "MTN MoMo Business",
                "status": "Paid in Full",
                "branchId": br_id,
                "date": today,
            },
            headers=headers,
        )
        assert r_bs.status_code in (200, 201), r_bs.get_json()

        r_be = client.post(
            "/api/v1/workspaces/buy-and-sell/records/Expenses",
            json={
                "id": "BR-EXP-1",
                "title": "Branch Transport",
                "amountRWF": 10000,
                "paymentMethod": "Cash",
                "status": "Paid",
                "branchId": br_id,
                "date": today,
            },
            headers=headers,
        )
        assert r_be.status_code in (200, 201), r_be.get_json()

        # 5. Inspect Branch Analytics (true COGS-based P&L + consolidation)
        r_an = client.get("/api/v1/branches/analytics?archId=buy-and-sell", headers=headers)
        assert r_an.status_code == 200, r_an.get_json()
        an = r_an.get_json()["data"]
        by_id = {b["id"]: b for b in an["branches"]}

        # Main HQ: Rev 350k, COGS 250k, GP 100k, Exp 40k, Net 60k, Stock 25 * 25k = 625k
        assert by_id["main"]["revenueRWF"] == 350000
        assert by_id["main"]["cogsRWF"] == 250000
        assert by_id["main"]["grossProfitRWF"] == 100000
        assert by_id["main"]["expensesRWF"] == 40000
        assert by_id["main"]["netProfitRWF"] == 60000
        assert by_id["main"]["totalStockUnits"] == 25
        assert by_id["main"]["stockValueRWF"] == 625000

        # Nyabugogo Branch: Rev 175k, COGS 125k, GP 50k, Exp 10k, Net 40k, Stock 10 * 25k = 250k
        assert by_id[br_id]["revenueRWF"] == 175000
        assert by_id[br_id]["cogsRWF"] == 125000
        assert by_id[br_id]["grossProfitRWF"] == 50000
        assert by_id[br_id]["expensesRWF"] == 10000
        assert by_id[br_id]["netProfitRWF"] == 40000
        assert by_id[br_id]["totalStockUnits"] == 10
        assert by_id[br_id]["stockValueRWF"] == 250000

        # Consolidated Totals: HQ + Branch == Company Total
        assert an["totalRevenueRWF"] == 525000
        assert an["totalCogsRWF"] == 375000
        assert an["totalGrossProfitRWF"] == 150000
        assert an["totalExpensesRWF"] == 50000
        assert an["totalNetProfitRWF"] == 100000
        assert an["totalStockValueRWF"] == 875000

        # 6. Inspect Branch Intelligence endpoint as well
        r_intel = client.get("/api/v1/branches/intelligence?archId=buy-and-sell", headers=headers)
        assert r_intel.status_code == 200, r_intel.get_json()
        intel = r_intel.get_json()["data"]
        comp = intel["comparison"]
        assert comp["totalCompanyRevenueRWF"] == 525000
        assert comp["totalCompanyNetProfitRWF"] == 100000
        assert comp["totalCompanyStockCostRWF"] == 875000
        assert comp["totalCompanyStockRetailRWF"] == 1225000


def test_03_idempotent_quantity_delta_and_whatsapp_branch_hub_freeze():
    """
    Verify:
      1. PATCH Inventory with `quantityDelta` + `X-Idempotency-Key` applies stock change EXACTLY ONCE.
      2. WhatsApp Menu 11 Branch Hub inspects branch & freezes branch via YES confirmation card.
    """
    app, db, owner_email, headers = _setup_buy_and_sell_env()
    p1, p2, p3, p4, p5, p6 = _patch_all_get_db(db)

    with p1, p2, p3, p4, p5, p6:
        client = app.test_client()

        client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory",
            json={
                "id": "PRD-SUGAR",
                "title": "Sugar 1kg",
                "purchasePriceRWF": 1500,
                "sellingPriceRWF": 2000,
                "quantity": 20,
                "currentStock": 20,
                "branchId": "main",
            },
            headers=headers,
        )

        # Replay identical quantityDelta PATCH twice with same X-Idempotency-Key -> stock must be 17, NOT 14!
        idem_headers = {**headers, "X-Idempotency-Key": "idem-test-sugar-001"}
        r_p1 = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/PRD-SUGAR",
            json={"quantityDelta": -3},
            headers=idem_headers,
        )
        assert r_p1.status_code == 200
        r_p2 = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/PRD-SUGAR",
            json={"quantityDelta": -3},
            headers=idem_headers,
        )
        assert r_p2.status_code == 200
        ws = db.workspaces.find_one({"scopeKey": owner_email, "architectureId": "buy-and-sell"})
        assert ws["records"]["Inventory"][0]["currentStock"] == 17

        # Add sub-branch and test WhatsApp Menu 11 Branch Hub (Overview -> Inspect -> Freeze with YES confirm)
        r_br = client.post(
            "/api/v1/branches",
            json={"name": "Remera Branch", "location": "Remera", "architectureId": "buy-and-sell"},
            headers=headers,
        )
        br_id = r_br.get_json()["data"]["branch"]["id"]

        r_hub = handle_incoming_whatsapp_message(db, "+250788100200", "11")
        assert r_hub["action"] == "branch_mgmt_menu"
        assert handle_incoming_whatsapp_message(db, "+250788100200", "1")["action"] == "branch_mgmt_overview"
        assert handle_incoming_whatsapp_message(db, "+250788100200", "4")["action"] == "branch_freeze_pick"
        r_cf = handle_incoming_whatsapp_message(db, "+250788100200", "1")
        assert r_cf["action"] == "branch_freeze_confirm"
        r_done = handle_incoming_whatsapp_message(db, "+250788100200", "YES")
        assert r_done["action"] == "branch_freeze_done"
        assert db.branches.find_one({"id": br_id})["status"] == "Frozen"
