"""
EXBOS — COMPLETE AUTOMATED QA & BUSINESS LOGIC VALIDATION SUITE
Deterministic, isolated in-memory MongoDB (zero production DB touch, zero real emails/WhatsApp/payments).

Validates:
  A. Authentication & Session Security (Register Make & Sell, Login, Invalid Credentials, Protected Routes, JWT Refresh)
  B. Products, Inventory & Bulk CSV Import (CRUD, Categories, Valuation, QR Logo PNG)
  C. Purchases & Supplier Balances (Full, Partial, Credit Purchases, Stock Increases)
  D. Sales & Customer Balances (Cash, Bank, MTN MoMo, Airtel Money, Partial, Unpaid, Stock Deduction, Refund/Restore)
  E. Expenses (Rent, Transport, Salaries, Electricity, Non-Double-Counting)
  F. Controlled Financial Verification Scenario (Opening 0 -> Buy 10@5,000 -> Sell 4@8,000 -> Exp 3,000+2,000)
     + Separate Credit Purchase / Unpaid Sale / Partial Payment Accounting Verification
  G. Security, Cross-Business Isolation, Branch Manager RBAC, X-Idempotency-Key, Delta Stock Sync & Webhook HMAC
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import sys
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.services.financial_intelligence import calculate_financial_intelligence
from app.utils.rate_limit import reset_rate_limits


def _get_nested(doc: dict, dotted_key: str):
    cur = doc
    for part in dotted_key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _set_nested(doc: dict, dotted_key: str, value):
    parts = dotted_key.split(".")
    cur = doc
    for part in parts[:-1]:
        if part not in cur or not isinstance(cur[part], dict):
            cur[part] = {}
        cur = cur[part]
    cur[parts[-1]] = value


def _matches_query(doc: dict, query: dict | None) -> bool:
    if not query:
        return True
    for k, v in query.items():
        if k == "$or":
            if not any(_matches_query(doc, sub) for sub in v):
                return False
            continue
        if k == "$and":
            if not all(_matches_query(doc, sub) for sub in v):
                return False
            continue
        val = _get_nested(doc, k) if "." in k else doc.get(k)
        if isinstance(v, dict):
            for op, target in v.items():
                if op == "$ne" and val == target:
                    return False
                elif op == "$in" and val not in target:
                    return False
                elif op == "$nin" and val in target:
                    return False
                elif op == "$gt" and not (val is not None and val > target):
                    return False
                elif op == "$gte" and not (val is not None and val >= target):
                    return False
                elif op == "$lt" and not (val is not None and val < target):
                    return False
                elif op == "$lte" and not (val is not None and val <= target):
                    return False
                elif op == "$regex":
                    flags = re.IGNORECASE if "i" in str(v.get("$options", "")) else 0
                    if not re.search(str(target), str(val or ""), flags):
                        return False
        else:
            if val != v:
                return False
    return True


class _FakeCursor(list):
    def sort(self, key_or_list, direction=1):
        if isinstance(key_or_list, list):
            for field, d in reversed(key_or_list):
                super().sort(key=lambda x: str(x.get(field) or ""), reverse=(d < 0))
        else:
            super().sort(key=lambda x: str(x.get(key_or_list) or ""), reverse=(direction < 0))
        return self

    def limit(self, n: int):
        return _FakeCursor(self[:n])


class _FakeResult:
    def __init__(self, count: int = 1, inserted_id=None, upserted_id=None):
        self.deleted_count = count
        self.modified_count = count
        self.matched_count = count
        self.inserted_id = inserted_id
        self.upserted_id = upserted_id


class _InMemoryCollection:
    def __init__(self, docs=None):
        self.docs: list[dict] = [dict(d) for d in (docs or [])]

    def _project(self, doc: dict, projection: dict | None) -> dict:
        out = dict(doc)
        if projection and projection.get("_id") == 0:
            out.pop("_id", None)
        return out

    def find(self, query=None, projection=None):
        return _FakeCursor(self._project(d, projection) for d in self.docs if _matches_query(d, query))

    def find_one(self, query=None, projection=None, sort=None):
        matches = [d for d in self.docs if _matches_query(d, query)]
        if sort and matches:
            field, direction = sort[0]
            matches.sort(
                key=lambda x: str(x.get(field) or ""),
                reverse=(direction < 0),
            )
        return self._project(matches[0], projection) if matches else None

    def count_documents(self, query=None) -> int:
        return sum(1 for d in self.docs if _matches_query(d, query))

    def insert_one(self, doc: dict):
        copy = dict(doc)
        copy.setdefault("_id", f"oid-{len(self.docs) + 1}")
        self.docs.append(copy)
        return _FakeResult(1, inserted_id=copy["_id"])

    def insert_many(self, docs):
        for d in docs:
            self.insert_one(d)
        return _FakeResult(len(docs))

    def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if _matches_query(d, query):
                if "$set" in update:
                    for k, v in update["$set"].items():
                        if "." in k:
                            _set_nested(d, k, v)
                        else:
                            d[k] = v
                if "$inc" in update:
                    for k, v in update["$inc"].items():
                        d[k] = (d.get(k) or 0) + v
                return _FakeResult(1, upserted_id=None)
        if upsert:
            nd = {}
            for k, v in (query or {}).items():
                if not k.startswith("$") and not isinstance(v, dict):
                    nd[k] = v
            if "$setOnInsert" in update:
                for k, v in update["$setOnInsert"].items():
                    if "." in k:
                        _set_nested(nd, k, v)
                    else:
                        nd[k] = v
            if "$set" in update:
                for k, v in update["$set"].items():
                    if "." in k:
                        _set_nested(nd, k, v)
                    else:
                        nd[k] = v
            ins = self.insert_one(nd)
            return _FakeResult(1, upserted_id=ins.inserted_id)
        return _FakeResult(0, upserted_id=None)

    def delete_one(self, query):
        for idx, d in enumerate(self.docs):
            if _matches_query(d, query):
                self.docs.pop(idx)
                return _FakeResult(1)
        return _FakeResult(0)

    def delete_many(self, query):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _matches_query(d, query)]
        return _FakeResult(before - len(self.docs))


class _InMemoryDB:
    def __init__(self):
        self._cols: dict[str, _InMemoryCollection] = {}

    def __getattr__(self, name: str) -> _InMemoryCollection:
        if name.startswith("_"):
            raise AttributeError(name)
        if name not in self._cols:
            self._cols[name] = _InMemoryCollection()
        return self._cols[name]

    def __getitem__(self, name: str) -> _InMemoryCollection:
        return getattr(self, name)


class TestExbosCompleteQAValidation(unittest.TestCase):
    def setUp(self):
        reset_rate_limits()
        self.db = _InMemoryDB()
        self.patches = [
            patch("app.init_db", return_value=None),
            patch("app.database.init_db", return_value=None),
            patch("app.get_db", return_value=self.db),
            patch("app.database.get_db", return_value=self.db),
            patch("app.routes.auth.get_db", return_value=self.db),
            patch("app.routes.workspaces.get_db", return_value=self.db),
            patch("app.routes.branches.get_db", return_value=self.db),
            patch("app.routes.transactions.get_db", return_value=self.db),
            patch("app.routes.storage.get_db", return_value=self.db),
            patch("app.routes.commitments.get_db", return_value=self.db),
            patch("app.routes.tax.get_db", return_value=self.db),
            patch("app.routes.whatsapp.get_db", return_value=self.db),
            patch("app.utils.mailer.send_gmail_email", return_value=True),
            patch("app.routes.auth.send_gmail_email", return_value=True),
            patch("app.services.whatsapp_client.send_whatsapp_message", return_value={"ok": True, "sent": True, "status": "mocked"}),
        ]
        for p in self.patches:
            p.start()
        self.app = create_app()
        self.app.config["TESTING"] = True
        self.client = self.app.test_client()

        # Register isolated Make & Sell test business
        self.owner_email = "qa.makesell@test-exbos.rw"
        self.owner_password = "StrongQaPassword!2026"
        reg_res = self.client.post(
            "/api/v1/auth/register",
            json={
                "fullName": "QA Bakery Owner",
                "email": self.owner_email,
                "phone": "+250788111222",
                "password": self.owner_password,
                "architectureId": "make-and-sell",
                "businessName": "QA Artisan Bakery Make & Sell",
                "businessCategory": "Bakery & Production",
                "country": "Rwanda",
                "location": "Kigali",
                "currency": "RWF",
                "planTier": "Free",
            },
        )
        self.assertIn(reg_res.status_code, (200, 201), reg_res.get_data(as_text=True))
        reg_data = reg_res.get_json()["data"]
        self.access_token = reg_data["access_token"]
        self.refresh_token = reg_data["refresh_token"]
        self.headers = {"Authorization": f"Bearer {self.access_token}"}

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    # --- A. AUTHENTICATION & SESSION SECURITY ---
    def test_a_auth_login_invalid_protected_refresh_and_no_password_leak(self):
        # 1. Invalid credentials rejected with 401
        bad = self.client.post(
            "/api/v1/auth/login",
            json={"email": self.owner_email, "password": "WrongPassword!"},
        )
        self.assertEqual(bad.status_code, 401)

        # 2. Valid login returns access_token + refresh_token and strips password_hash
        ok = self.client.post(
            "/api/v1/auth/login",
            json={"email": self.owner_email, "password": self.owner_password},
        )
        self.assertEqual(ok.status_code, 200)
        body = ok.get_json()["data"]
        self.assertIn("access_token", body)
        self.assertIn("refresh_token", body)
        self.assertNotIn("password_hash", body["user"])

        # 3. Protected route blocks unauthenticated requests (401)
        anon_client = self.app.test_client()
        unauth = anon_client.get("/api/storage")
        self.assertEqual(unauth.status_code, 401)
        unauth_ws = anon_client.get("/api/v1/workspaces/make-and-sell/records/Products")
        self.assertEqual(unauth_ws.status_code, 401)

        # 4. JWT Refresh returns fresh access_token
        ref = self.client.post(
            "/api/v1/auth/refresh",
            headers={"Authorization": f"Bearer {self.refresh_token}"},
        )
        self.assertEqual(ref.status_code, 200)
        self.assertTrue(ref.get_json()["data"]["access_token"])

        # 5. Registration Step 1 -> Step 2 uses WhatsApp verification directly
        sv_res = self.client.post(
            "/api/v1/auth/send-verification",
            json={
                "email": "new.whatsapp.user@test-exbos.rw",
                "fullName": "New WA Founder",
                "phone": "+250788555666",
            },
        )
        self.assertEqual(sv_res.status_code, 200)
        sv_data = sv_res.get_json()["data"]
        self.assertEqual(sv_data["deliveryChannel"], "whatsapp")
        self.assertTrue(sv_data["whatsappSent"])
        otp_doc = self.db.password_resets.find_one({"email": "new.whatsapp.user@test-exbos.rw"})
        self.assertIsNotNone(otp_doc)
        vf_res = self.client.post(
            "/api/v1/auth/verify-email",
            json={"email": "new.whatsapp.user@test-exbos.rw", "code": otp_doc["code"]},
        )
        self.assertEqual(vf_res.status_code, 200)

    # --- B. PRODUCTS, INVENTORY, CSV IMPORT & QR LOGO ---
    def test_b_products_crud_csv_bulk_import_and_qr(self):
        # Create product with 0 opening stock
        create_res = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Products",
            headers=self.headers,
            json={
                "id": "PROD-QA-BREAD",
                "title": "Artisan Sourdough Loaf",
                "category": "Bakery",
                "purchasePriceRWF": 5000,
                "sellingPriceRWF": 8000,
                "quantity": 0,
                "currentStock": 0,
                "lowStockAlert": 3,
                "unit": "loaf",
            },
        )
        self.assertIn(create_res.status_code, (200, 201), create_res.get_data(as_text=True))

        # Edit product details
        patch_res = self.client.patch(
            "/api/v1/workspaces/make-and-sell/records/Products/PROD-QA-BREAD",
            headers=self.headers,
            json={"category": "Artisan Bread", "quantity": 10, "currentStock": 10},
        )
        self.assertEqual(patch_res.status_code, 200)

        # Bulk CSV import
        bulk_res = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Inventory/bulk",
            headers=self.headers,
            json={
                "branchId": "main",
                "items": [
                    {"title": "Croissant Box", "sku": "CROI-01", "purchasePriceRWF": 2000, "sellingPriceRWF": 3500, "quantity": 15},
                    {"title": "Brioche Bun", "sku": "BRIO-02", "purchasePriceRWF": 1000, "sellingPriceRWF": 1800, "quantity": 25},
                ],
            },
        )
        self.assertIn(bulk_res.status_code, (200, 201), bulk_res.get_data(as_text=True))
        self.assertGreaterEqual(bulk_res.get_json()["data"]["createdCount"], 2)

        # QR Code generation (PNG) returns valid PNG bytes with ExBOS logo centered
        qr_res = self.client.get(
            "/api/v1/workspaces/qrcode?data=PROD-QA-BREAD&format=png",
            headers=self.headers,
        )
        self.assertEqual(qr_res.status_code, 200)
        self.assertTrue(qr_res.data.startswith(b"\x89PNG"))

        # DEF-001: Overselling beyond available stock (25 > 10) must be hard-blocked with 400
        oversell_res = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Sales",
            headers=self.headers,
            json={
                "id": "SALE-QA-OVERSELL",
                "productId": "PROD-QA-BREAD",
                "productTitle": "Artisan Sourdough Loaf",
                "quantity": 25,
                "unitPriceRWF": 8000,
                "amountRWF": 200000,
                "status": "Paid in Full",
                "paymentMethod": "Cash",
            },
        )
        self.assertEqual(oversell_res.status_code, 400)
        self.assertEqual((oversell_res.get_json().get("details") or {}).get("code"), "INSUFFICIENT_STOCK")

        # Sale stock deduction + delete/refund stock restoration
        sale_res = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Sales",
            headers=self.headers,
            json={
                "id": "SALE-QA-REFUND",
                "productId": "PROD-QA-BREAD",
                "productTitle": "Artisan Sourdough Loaf",
                "quantity": 4,
                "unitPriceRWF": 8000,
                "amountRWF": 32000,
                "status": "Paid in Full",
                "paymentMethod": "MTN MoMo Business",
            },
        )
        self.assertIn(sale_res.status_code, (200, 201))
        ws_after_sale = self.db.workspaces.find_one({"scopeKey": self.owner_email, "architectureId": "make-and-sell"})
        prod_after_sale = next(p for p in ws_after_sale["records"]["Products"] if p["id"] == "PROD-QA-BREAD")
        # Check whether backend deducted stock from 10 -> 6
        self.assertEqual(prod_after_sale.get("quantity"), 6)

        # Delete/refund sale -> stock restores from 6 -> 10
        del_sale = self.client.delete(
            "/api/v1/workspaces/make-and-sell/records/Sales/SALE-QA-REFUND",
            headers=self.headers,
        )
        self.assertEqual(del_sale.status_code, 200)
        ws_after_del = self.db.workspaces.find_one({"scopeKey": self.owner_email, "architectureId": "make-and-sell"})
        prod_after_del = next(p for p in ws_after_del["records"]["Products"] if p["id"] == "PROD-QA-BREAD")
        self.assertEqual(prod_after_del.get("quantity"), 10)

        # Delete product
        del_res = self.client.delete(
            "/api/v1/workspaces/make-and-sell/records/Products/PROD-QA-BREAD",
            headers=self.headers,
        )
        self.assertEqual(del_res.status_code, 200)

    # --- C, D, E, F. CONTROLLED FINANCIAL VERIFICATION SCENARIO ---
    def test_f_controlled_financial_verification_scenario(self):
        """
        Controlled accounting scenario:
          Opening stock: 0
          Purchase: 10 units @ 5,000 RWF = 50,000 RWF (Paid)
          Sale: 4 units @ 8,000 RWF = 32,000 RWF (Paid)
          Expenses: Rent 3,000 RWF + Transport 2,000 RWF = 5,000 RWF
        Expected:
          Remaining stock = 6 units
          Inventory cost = 30,000 RWF
          Total Sales = 32,000 RWF
          COGS = 20,000 RWF
          Gross Profit = 12,000 RWF
          Operating Expenses = 5,000 RWF
          Net Profit = 7,000 RWF
        """
        workspace = {
            "architectureId": "make-and-sell",
            "records": {
                "Products": [
                    {
                        "id": "PROD-CTRL-1",
                        "title": "QA Controlled Cake",
                        "quantity": 6,
                        "currentStock": 6,
                        "purchasePriceRWF": 5000,
                        "unitCostRWF": 5000,
                        "sellingPriceRWF": 8000,
                        "lowStockAlert": 2,
                    }
                ],
                "Purchases": [
                    {
                        "id": "PUR-CTRL-1",
                        "productId": "PROD-CTRL-1",
                        "productTitle": "QA Controlled Cake",
                        "quantity": 10,
                        "unitPriceRWF": 5000,
                        "amountRWF": 50000,
                        "paidAmountRWF": 50000,
                        "remainingAmountRWF": 0,
                        "status": "Paid in Full",
                        "deliveryStatus": "Received",
                        "paymentMethod": "Cash",
                    }
                ],
                "Sales": [
                    {
                        "id": "SALE-CTRL-1",
                        "productId": "PROD-CTRL-1",
                        "productTitle": "QA Controlled Cake",
                        "quantity": 4,
                        "unitPriceRWF": 8000,
                        "unitCostRWF": 5000,
                        "amountRWF": 32000,
                        "paidAmountRWF": 32000,
                        "remainingAmountRWF": 0,
                        "status": "Paid in Full",
                        "paymentMethod": "Cash",
                    }
                ],
                "Expenses": [
                    {
                        "id": "EXP-CTRL-RENT",
                        "title": "Monthly Shop Rent",
                        "category": "Rent & Premises",
                        "amountRWF": 3000,
                        "status": "Paid",
                        "paymentMethod": "Cash",
                    },
                    {
                        "id": "EXP-CTRL-TRANS",
                        "title": "Delivery Transport",
                        "category": "Transport & Delivery",
                        "amountRWF": 2000,
                        "status": "Paid",
                        "paymentMethod": "Cash",
                    },
                ],
            },
        }
        fin = calculate_financial_intelligence(workspace, transactions=[])
        self.assertEqual(fin["totalSalesRevenueRWF"], 32000)
        self.assertEqual(fin["actualPaymentsReceivedRWF"], 32000)
        self.assertEqual(fin["costOfGoodsSoldRWF"], 20000)
        self.assertEqual(fin["grossProfitRWF"], 12000)
        self.assertEqual(fin["operatingExpensesRWF"], 5000)
        self.assertEqual(fin["netProfitRWF"], 7000)
        self.assertEqual(fin["stockValueRWF"], 30000)
        self.assertEqual(fin["outstandingCustomerDebtsRWF"], 0)
        self.assertEqual(fin["outstandingSupplierDebtsRWF"], 0)

    def test_f2_credit_purchases_unpaid_sales_and_partial_payments(self):
        """
        Verify Sales Revenue != Cash Received, Customer Debt, Supplier Debt,
        and non-double-counting when transactions mirror module records.
        """
        workspace = {
            "architectureId": "make-and-sell",
            "records": {
                "Inventory": [
                    {
                        "id": "PROD-CR-1",
                        "title": "Flour 50kg",
                        "quantity": 5,
                        "currentStock": 5,
                        "purchasePriceRWF": 40000,
                        "sellingPriceRWF": 50000,
                    }
                ],
                "Purchases": [
                    # Partial purchase: 100,000 total, 40,000 paid via Bank, 60,000 owed to supplier
                    {
                        "id": "PUR-CR-1",
                        "productId": "PROD-CR-1",
                        "quantity": 2,
                        "amountRWF": 100000,
                        "paidAmountRWF": 40000,
                        "remainingAmountRWF": 60000,
                        "status": "Part-paid",
                        "deliveryStatus": "Received",
                        "paymentMethod": "Bank Transfer",
                    },
                ],
                "Sales": [
                    # Unpaid sale: 100,000 revenue, 0 cash received
                    {
                        "id": "SALE-UNPAID-1",
                        "productId": "PROD-CR-1",
                        "quantity": 2,
                        "amountRWF": 100000,
                        "paidAmountRWF": 0,
                        "remainingAmountRWF": 100000,
                        "status": "Unpaid (Credit Book / Debt)",
                        "paymentMethod": "Customer Credit",
                    },
                    # Part-paid sale via MTN MoMo: 50,000 revenue, 20,000 paid, 30,000 owed
                    {
                        "id": "SALE-PART-1",
                        "productId": "PROD-CR-1",
                        "quantity": 1,
                        "amountRWF": 50000,
                        "paidAmountRWF": 20000,
                        "remainingAmountRWF": 30000,
                        "status": "Part-paid",
                        "paymentMethod": "MTN MoMo Business",
                    },
                ],
                "Expenses": [
                    {
                        "id": "EXP-NO-DUP",
                        "title": "Electricity",
                        "category": "Electricity & Water",
                        "amountRWF": 10000,
                        "status": "Paid",
                        "paymentMethod": "Airtel Money",
                    }
                ],
            },
        }
        # Mirror the same expense in transactions to verify ZERO double-counting
        mirrored_txs = [
            {
                "id": "TX-EXP-NO-DUP",
                "recordId": "EXP-NO-DUP",
                "sourceModule": "Expenses",
                "type": "out",
                "amountRWF": 10000,
                "account": "Airtel Money",
            }
        ]
        fin = calculate_financial_intelligence(workspace, transactions=mirrored_txs)
        self.assertEqual(fin["totalSalesRevenueRWF"], 150000)
        self.assertEqual(fin["actualPaymentsReceivedRWF"], 20000)  # NOT 150,000!
        self.assertEqual(fin["outstandingCustomerDebtsRWF"], 130000)  # 100k + 30k
        self.assertEqual(fin["outstandingSupplierDebtsRWF"], 60000)
        self.assertEqual(fin["operatingExpensesRWF"], 10000)  # NOT 20,000!

    # --- G. SECURITY, IDEMPOTENCY, DELTA STOCK SYNC, RBAC & ISOLATION ---
    def test_g_idempotency_key_and_delta_stock_sync(self):
        # 1. Duplicate POST with same X-Idempotency-Key creates ONLY 1 sale
        idem = {"Authorization": f"Bearer {self.access_token}", "X-Idempotency-Key": "qa-offline-sale-001"}
        r1 = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Sales",
            headers=idem,
            json={"id": "SALE-IDEM-1", "title": "2 loaf x Bread", "quantity": 2, "amountRWF": 16000, "status": "Paid in Full"},
        )
        self.assertIn(r1.status_code, (200, 201))
        r2 = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Sales",
            headers=idem,
            json={"id": "SALE-IDEM-1", "title": "2 loaf x Bread", "quantity": 2, "amountRWF": 16000, "status": "Paid in Full"},
        )
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(r2.get_json()["data"].get("idempotentReplay"))
        ws = self.db.workspaces.find_one({"scopeKey": self.owner_email, "architectureId": "make-and-sell"})
        sales = [s for s in (ws.get("records") or {}).get("Sales", []) if s.get("id") == "SALE-IDEM-1"]
        self.assertEqual(len(sales), 1)

        # 2. Delta stock sync: product starts at 10; Device A sends delta -2 (stale abs 8) while DB is at 7 -> result 5!
        self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Products",
            headers=self.headers,
            json={"id": "PROD-DELTA-1", "title": "Delta Cake", "quantity": 7, "currentStock": 7, "purchasePriceRWF": 5000, "sellingPriceRWF": 8000},
        )
        delta_res = self.client.patch(
            "/api/v1/workspaces/make-and-sell/records/Products/PROD-DELTA-1",
            headers={"Authorization": f"Bearer {self.access_token}", "X-Idempotency-Key": "qa-delta-001"},
            json={"quantity": 8, "currentStock": 8, "quantityDelta": -2},
        )
        self.assertEqual(delta_res.status_code, 200)
        ws_after = self.db.workspaces.find_one({"scopeKey": self.owner_email, "architectureId": "make-and-sell"})
        prod = next(p for p in ws_after["records"]["Products"] if p["id"] == "PROD-DELTA-1")
        self.assertEqual(prod["currentStock"], 5)
        self.assertEqual(prod["quantity"], 5)

    def test_g2_cross_business_isolation_and_branch_manager_rbac(self):
        # Register Tenant B
        b_res = self.client.post(
            "/api/v1/auth/register",
            json={
                "fullName": "Tenant B Owner",
                "email": "tenantb@test-exbos.rw",
                "phone": "+250788333444",
                "password": "TenantBPassword!2026",
                "architectureId": "make-and-sell",
                "businessName": "Tenant B Shop",
                "planTier": "Free",
            },
        )
        self.assertIn(b_res.status_code, (200, 201))
        b_headers = {"Authorization": f"Bearer {b_res.get_json()['data']['access_token']}"}

        # Tenant A adds a secret product
        self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Products",
            headers=self.headers,
            json={"id": "PROD-SECRET-A", "title": "Secret Formula A", "quantity": 5, "sellingPriceRWF": 99000},
        )
        # Tenant B queries Products (even attempting scopeKey spoofing) -> must NOT see Tenant A's product
        b_prods = self.client.get(
            f"/api/v1/workspaces/make-and-sell/records/Products?scopeKey={self.owner_email}",
            headers=b_headers,
        )
        self.assertEqual(b_prods.status_code, 200)
        b_payload = b_prods.get_json() or {}
        b_records = b_payload.get("records") if isinstance(b_payload.get("records"), list) else (b_payload.get("data") if isinstance(b_payload.get("data"), list) else [])
        b_ids = [p.get("id") for p in b_records]
        self.assertNotIn("PROD-SECRET-A", b_ids)

        # Branch Manager RBAC on /api/v1/commitments (Monthly Salaries, Rent & Bills)
        self.db.branches.insert_one({
            "id": "br-qa-1",
            "scopeKey": self.owner_email,
            "name": "QA Sub Branch",
            "isMain": False,
            "status": "Active",
            "permissions": {"canAddInventory": False, "canManagePayrollAndFixedCosts": False},
        })
        self.db.users.insert_one({
            "email": "mgr.qa@test-exbos.rw",
            "ownerScopeKey": self.owner_email,
            "assignedBranchId": "br-qa-1",
            "role": "Branch Manager",
            "architectureId": "make-and-sell",
            "accountStatus": "Active",
        })
        with self.app.app_context():
            from flask_jwt_extended import create_access_token
            mgr_token = create_access_token(identity="mgr.qa@test-exbos.rw")
        mgr_headers = {"Authorization": f"Bearer {mgr_token}"}

        # Blocked from Monthly Salaries, Rent & Bills (403)
        cmt_res = self.client.get("/api/v1/commitments", headers=mgr_headers)
        self.assertEqual(cmt_res.status_code, 403)

        # Blocked from adding products in Sales-Only Mode (403)
        prod_add = self.client.post(
            "/api/v1/workspaces/make-and-sell/records/Products",
            headers=mgr_headers,
            json={"id": "PROD-MGR-TRY", "title": "Unauthorized Product", "quantity": 5, "sellingPriceRWF": 5000},
        )
        self.assertEqual(prod_add.status_code, 403)

    def test_g3_whatsapp_webhook_hmac_and_wamid_dedup(self):
        secret = "qa-test-meta-secret"
        payload = {
            "entry": [{
                "changes": [{
                    "value": {
                        "messages": [{
                            "id": "wamid.QA_DEDUP_TEST_1",
                            "from": "250788111222",
                            "type": "text",
                            "timestamp": str(int(datetime.now(timezone.utc).timestamp())),
                            "text": {"body": "0"},
                        }]
                    }
                }]
            }]
        }
        raw = json.dumps(payload).encode("utf-8")
        good_sig = "sha256=" + hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()

        with patch.dict(os.environ, {"META_APP_SECRET": secret}):
            # Bad signature rejected with 403
            bad = self.client.post("/api/v1/whatsapp/webhook", data=raw, content_type="application/json", headers={"X-Hub-Signature-256": "sha256=deadbeef"})
            self.assertEqual(bad.status_code, 403)

            # First valid webhook queues 1 message
            ok1 = self.client.post("/api/v1/whatsapp/webhook", data=raw, content_type="application/json", headers={"X-Hub-Signature-256": good_sig})
            self.assertEqual(ok1.status_code, 200)
            self.assertEqual(len(ok1.get_json()["data"]["queued"]), 1)

            # Second identical retry with same wamid is deduplicated (0 queued, 1 skipped)
            ok2 = self.client.post("/api/v1/whatsapp/webhook", data=raw, content_type="application/json", headers={"X-Hub-Signature-256": good_sig})
            self.assertEqual(ok2.status_code, 200)
            self.assertEqual(len(ok2.get_json()["data"]["queued"]), 0)
            self.assertEqual(ok2.get_json()["data"]["skippedDuplicates"], 1)

    def test_g4_whatsapp_branch_management_hub_full_flow(self):
        from app.services.whatsapp_engine import handle_incoming_whatsapp_message

        # Grant Gold plan so WhatsApp POS subscription gate allows testing the Branch Hub
        self.db.users.update_one({"email": self.owner_email}, {"$set": {"plan": "Gold", "planTier": "Gold"}})

        # Seed a sub-branch so the Owner sees Menu 11 (Branch Management Hub)
        self.db.branches.insert_one({
            "id": "br-kigali-ent",
            "scopeKey": self.owner_email,
            "name": "kigali enterprise",
            "location": "Kigali",
            "isMain": False,
            "status": "Active",
            "manager": {"name": "Roger", "phone": "0794800454"},
            "permissions": {"canAddInventory": True, "canRecordExpenses": True},
        })

        # 1. Main menu includes 11. Branch Management
        m0 = handle_incoming_whatsapp_message(self.db, "+250788111222", "0")
        self.assertIn("*11.*", m0["reply"])

        # 2. Open Branch Hub (11)
        m11 = handle_incoming_whatsapp_message(self.db, "+250788111222", "11")
        self.assertEqual(m11["action"], "branch_mgmt_menu")

        # 3. Option 1 (Overview), Option 5 (Managers), Option 2 -> Pick Branch 2 (Inspect)
        r1 = handle_incoming_whatsapp_message(self.db, "+250788111222", "1")
        self.assertEqual(r1["action"], "branch_mgmt_overview")
        r5 = handle_incoming_whatsapp_message(self.db, "+250788111222", "5")
        self.assertEqual(r5["action"], "branch_mgmt_managers")
        r2 = handle_incoming_whatsapp_message(self.db, "+250788111222", "2")
        self.assertEqual(r2["action"], "branch_inspect_pick")
        r2_pick = handle_incoming_whatsapp_message(self.db, "+250788111222", "2")
        self.assertEqual(r2_pick["action"], "branch_inspect_done")
        self.assertIn("kigali enterprise", r2_pick["reply"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
