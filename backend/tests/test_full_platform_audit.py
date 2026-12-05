"""
Comprehensive Platform Audit Test Suite (All 5 Remaining Areas):
1. All 5 Remaining Business Types: Make & Sell, Service-Based, Agriculture & Livestock,
   Food & Hospitality, and Hybrid Business (CRUD + Financial Intelligence).
2. RRA Tax & EBM Center: VAT 18% inclusive Output/Input/Net Payable math, 3% Turnover Tax, CSV export.
3. Cashier Shifts & Daily Cash-Up: Open shift, Cash vs MoMo sales, Cash expense, Close shift,
   exact expected cash & shortage variance + automatic Owner shortage alert.
4. Public Document Links (/public-document/<id>) & QR Code generator (/qrcode) without auth.
5. Offline Sync Idempotency: duplicate X-Idempotency-Key & record ID never double-deduct stock
   or duplicate sales; quantityDelta reconciles stock cleanly.
"""

from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.utils.entitlements import invalidate_plan_limits_cache
from tests.test_buy_and_sell_full_suite import _FakeDB


def _setup_env():
    invalidate_plan_limits_cache()
    db = _FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()
    owner = "audit@kigali.rw"

    db.users.insert_one(
        {
            "email": owner,
            "fullName": "Audit Owner",
            "businessName": "Kigali Multi-Biz Ltd",
            "phone": "+250788555555",
            "role": "Owner",
            "plan": "Gold",
            "planTier": "Gold",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.branches.insert_one(
        {
            "id": "main",
            "scopeKey": owner,
            "name": "Kigali Multi-Biz HQ",
            "isMain": True,
            "status": "Active",
            "createdAt": now_iso,
        }
    )

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tok = create_access_token(identity=owner)

    return app, db, owner, {"Authorization": f"Bearer {tok}"}


def _patches(db):
    return (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.workspaces.get_db", return_value=db),
        patch("app.routes.tax.get_db", return_value=db),
        patch("app.routes.shifts.get_db", return_value=db),
        patch("app.routes.branches.get_db", return_value=db),
        patch("app.services.whatsapp_client.send_whatsapp_message"),
    )


def test_01_all_five_other_business_types_crud_and_financial_intelligence():
    app, db, owner, hdr = _setup_env()
    p = _patches(db)
    with p[0], p[1], p[2], p[3], p[4], p[5]:
        client = app.test_client()

        # 1. Make & Sell: Raw material -> Production Batch -> Product -> Sale -> Expense
        assert client.post(
            "/api/v1/workspaces/make-and-sell/records/RawMaterials",
            json={"title": "Wheat Flour 50kg", "quantity": 10, "unitCostRWF": 40000, "amountRWF": 400000},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/make-and-sell/records/Production",
            json={"id": "PROD-1", "title": "Morning Bread Batch", "quantity": 50, "amountRWF": 50000},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/make-and-sell/records/Products",
            json={"id": "FG-1", "title": "Whole Wheat Bread", "quantity": 50, "sellingPriceRWF": 2000, "purchasePriceRWF": 1000},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/make-and-sell/records/Sales",
            json={"productId": "FG-1", "title": "Whole Wheat Bread", "quantity": 20, "unitPriceRWF": 2000, "amountRWF": 40000, "paymentMethod": "Cash", "status": "Paid"},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/make-and-sell/records/Expenses",
            json={"title": "Oven Electricity", "amountRWF": 10000, "paymentMethod": "Cash"},
            headers=hdr,
        ).status_code == 201
        r_ms_fi = client.get("/api/v1/workspaces/make-and-sell/financial-intelligence", headers=hdr)
        assert r_ms_fi.status_code == 200
        ms_fi = r_ms_fi.get_json()["data"]
        assert ms_fi["totalSalesRevenueRWF"] >= 40000
        assert ms_fi["operatingExpensesRWF"] >= 10000

        # 2. Service-Based: Service -> Paid Job + Credit Job
        assert client.post(
            "/api/v1/workspaces/services/records/Services",
            json={"id": "SRV-1", "title": "Hair Styling", "sellingPriceRWF": 15000},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/services/records/Jobs",
            json={"title": "Hair Styling - Diane", "amountRWF": 15000, "paymentMethod": "MTN MoMo", "status": "Paid"},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/services/records/Jobs",
            json={"title": "Hair Styling - Grace", "amountRWF": 15000, "paymentMethod": "Credit", "status": "Pending", "customerName": "Grace"},
            headers=hdr,
        ).status_code == 201
        r_srv_fi = client.get("/api/v1/workspaces/services/financial-intelligence", headers=hdr)
        assert r_srv_fi.status_code == 200

        # 3. Agriculture & Livestock: Animal -> Feed Purchase -> Milk Sale
        assert client.post(
            "/api/v1/workspaces/agriculture/records/Animals",
            json={"id": "COW-1", "title": "Friesian Cow #1", "breed": "Friesian", "status": "Healthy"},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/agriculture/records/Sales",
            json={"title": "Fresh Milk 50L", "quantity": 50, "unitPriceRWF": 500, "amountRWF": 25000, "paymentMethod": "Cash", "status": "Paid"},
            headers=hdr,
        ).status_code == 201
        assert client.get("/api/v1/workspaces/agriculture/financial-intelligence", headers=hdr).status_code == 200

        # 4. Food & Hospitality: MenuItem -> KitchenOrder
        assert client.post(
            "/api/v1/workspaces/food-and-hospitality/records/MenuItems",
            json={"id": "MENU-1", "title": "Grilled Tilapia", "sellingPriceRWF": 12000, "purchasePriceRWF": 6000},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/food-and-hospitality/records/KitchenOrders",
            json={"title": "Table 4 - Grilled Tilapia", "quantity": 2, "amountRWF": 24000, "paymentMethod": "MTN MoMo", "status": "Paid"},
            headers=hdr,
        ).status_code == 201
        assert client.get("/api/v1/workspaces/food-and-hospitality/financial-intelligence", headers=hdr).status_code == 200

        # 5. Hybrid Business: HybridItem -> MixedSales -> Expense
        assert client.post(
            "/api/v1/workspaces/hybrid/records/HybridItems",
            json={"id": "HYB-1", "title": "Coffee & Wi-Fi Pass", "sellingPriceRWF": 5000, "purchasePriceRWF": 1500, "quantity": 30},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/hybrid/records/MixedSales",
            json={"title": "Coffee & Wi-Fi Pass", "quantity": 4, "amountRWF": 20000, "paymentMethod": "Cash", "status": "Paid"},
            headers=hdr,
        ).status_code == 201
        assert client.get("/api/v1/workspaces/hybrid/financial-intelligence", headers=hdr).status_code == 200


def test_02_rra_tax_vat_18_and_turnover_3_and_csv_export():
    app, db, owner, hdr = _setup_env()
    p = _patches(db)
    with p[0], p[1], p[2], p[3], p[4], p[5]:
        client = app.test_client()
        today_str = datetime.now(timezone.utc).date().isoformat()

        # Seed VAT-inclusive Sale (118,000 -> Output VAT = 18,000) & Purchase (59,000 -> Input VAT = 9,000)
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={"id": "SAL-TAX-1", "title": "Laptop", "amountRWF": 118000, "date": today_str, "status": "Paid", "taxCategory": "standard_18"},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Purchases",
            json={
                "id": "PUR-TAX-1",
                "title": "Laptop Stock",
                "amountRWF": 59000,
                "date": today_str,
                "status": "Paid",
                "taxCategory": "standard_18",
                "vatIncluded": True,
                "supplierTin": "987654321",
                "ebmNumber": "EBM-2026-001",
            },
            headers=hdr,
        ).status_code == 201

        # Configure RRA VAT 18% inclusive
        r_prof = client.put(
            "/api/v1/tax/profile",
            json={"rraEnabled": True, "tin": "123456789", "regime": "vat_18", "priceMode": "inclusive"},
            headers=hdr,
        )
        assert r_prof.status_code == 200

        r_sum = client.get(f"/api/v1/tax/summary?startDate={today_str}&endDate={today_str}", headers=hdr)
        assert r_sum.status_code == 200
        totals = r_sum.get_json()["data"]["totals"]
        assert abs(totals["outputVat"] - 18000) <= 1
        assert abs(totals["claimableInputVat"] - 9000) <= 1
        assert abs(totals["netVatPayable"] - 9000) <= 1

        # Switch to 3% Turnover Tax -> 3% of 118,000 = 3,540 RWF
        assert client.put(
            "/api/v1/tax/profile",
            json={"rraEnabled": True, "tin": "123456789", "regime": "turnover_3", "priceMode": "inclusive"},
            headers=hdr,
        ).status_code == 200
        r_sum_t3 = client.get(f"/api/v1/tax/summary?startDate={today_str}&endDate={today_str}", headers=hdr)
        assert r_sum_t3.status_code == 200
        t3_totals = r_sum_t3.get_json()["data"]["totals"]
        assert abs(t3_totals["turnoverTax3Percent"] - 3540) <= 1

        # Export Sales Annex CSV (RRA e-Tax format)
        r_csv = client.get(f"/api/v1/tax/export/sales-annex?startDate={today_str}&endDate={today_str}", headers=hdr)
        assert r_csv.status_code == 200
        assert "Laptop" in r_csv.get_data(as_text=True)


def test_03_cashier_shifts_open_sales_close_and_shortage_alert():
    app, db, owner, hdr = _setup_env()
    p = _patches(db)
    with p[0], p[1], p[2], p[3], p[4], p[5]:
        client = app.test_client()

        # 1. Open shift with 50,000 RWF opening float
        r_open = client.post(
            "/api/v1/shifts/open",
            json={"branchId": "main", "archId": "buy-and-sell", "openingFloatRWF": 50000, "cashierName": "Eric Cashier"},
            headers=hdr,
        )
        assert r_open.status_code == 201
        shift_id = r_open.get_json()["data"]["shift"]["id"]

        # Duplicate open shift on same branch blocked (409)
        assert client.post(
            "/api/v1/shifts/open",
            json={"branchId": "main", "openingFloatRWF": 10000},
            headers=hdr,
        ).status_code == 409

        # 2. Record Cash Sale (40,000), MoMo Sale (30,000), and Cash Expense (10,000)
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={"title": "Rice Bag", "amountRWF": 40000, "paymentMethod": "Cash", "status": "Paid", "branchId": "main"},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Sales",
            json={"title": "Cooking Oil", "amountRWF": 30000, "paymentMethod": "MTN MoMo", "status": "Paid", "branchId": "main"},
            headers=hdr,
        ).status_code == 201
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Expenses",
            json={"title": "Transport", "amountRWF": 10000, "paymentMethod": "Cash", "branchId": "main"},
            headers=hdr,
        ).status_code == 201

        # 3. Close shift with countedCashRWF = 75,000 (Expected = 50k + 40k - 10k = 80,000 -> Variance = -5,000)
        r_close = client.post(
            f"/api/v1/shifts/{shift_id}/close",
            json={"countedCashRWF": 75000, "closingNotes": "Evening close"},
            headers=hdr,
        )
        assert r_close.status_code == 200
        closed = r_close.get_json()["data"]["shift"]
        assert closed["expectedCashRWF"] == 80000
        assert closed["varianceRWF"] == -5000
        assert closed["momoSalesRWF"] == 30000

        # Shortage > 1,000 RWF must automatically create an owner shortage alert
        alerts = list(db.owner_notifications.find({"scopeKey": owner}))
        assert any("Shortage" in str(a.get("title") or "") for a in alerts)


def test_04_public_document_link_and_qr_code():
    app, db, owner, hdr = _setup_env()
    p = _patches(db)
    with p[0], p[1], p[2], p[3], p[4], p[5]:
        client = app.test_client()

        # Seed a shared invoice/receipt in Documents bucket
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Documents",
            json={"id": "INV-PUB-99", "title": "Receipt #99 - Solar Lamp", "quantity": 2, "amountRWF": 36000, "docType": "Receipt", "status": "Paid"},
            headers=hdr,
        ).status_code == 201

        # Public QR code endpoint works without auth
        r_qr = client.get("/api/v1/workspaces/qrcode?data=https://exbos.pages.dev/d/INV-PUB-99")
        assert r_qr.status_code == 200
        assert "<svg" in r_qr.get_data(as_text=True).lower()

        # Public document lookup works without auth and exposes no sensitive owner fields
        r_pub = client.get("/api/v1/workspaces/public-document/INV-PUB-99")
        assert r_pub.status_code == 200
        pub_data = r_pub.get_json()["data"]
        assert pub_data["document"]["id"] == "INV-PUB-99"
        assert pub_data["document"]["amountRWF"] == 36000
        assert pub_data["business"]["businessName"] == "Kigali Multi-Biz Ltd"
        assert "password_hash" not in str(pub_data)


def test_05_offline_sync_idempotency_and_delta_stock():
    app, db, owner, hdr = _setup_env()
    p = _patches(db)
    with p[0], p[1], p[2], p[3], p[4], p[5]:
        client = app.test_client()

        # Seed product with 10 units
        assert client.post(
            "/api/v1/workspaces/buy-and-sell/records/Inventory",
            json={"id": "PRD-OFF-1", "title": "Phone Charger", "quantity": 10, "currentStock": 10, "sellingPriceRWF": 5000, "purchasePriceRWF": 2500},
            headers=hdr,
        ).status_code == 201

        # Replay identical offline sale twice with same id + X-Idempotency-Key
        off_hdr = {**hdr, "X-Idempotency-Key": "offline-key-sale-001"}
        sale_body = {
            "id": "SAL-OFF-001",
            "productId": "PRD-OFF-1",
            "title": "Phone Charger",
            "quantity": 3,
            "unitPriceRWF": 5000,
            "amountRWF": 15000,
            "paymentMethod": "Cash",
            "status": "Paid",
        }
        r1 = client.post("/api/v1/workspaces/buy-and-sell/records/Sales", json=sale_body, headers=off_hdr)
        r2 = client.post("/api/v1/workspaces/buy-and-sell/records/Sales", json=sale_body, headers=off_hdr)
        assert r1.status_code == 201
        assert r2.status_code == 200
        assert r2.get_json()["data"].get("idempotentReplay") is True

        ws = db.workspaces.find_one({"scopeKey": owner, "architectureId": "buy-and-sell"})
        assert len(ws["records"]["Sales"]) == 1
        # Stock must be deducted ONLY ONCE (10 - 3 = 7, NOT 4!)
        assert ws["records"]["Inventory"][0]["currentStock"] == 7

        # Offline delta stock reconciliation (-2 -> 5)
        r_delta = client.patch(
            "/api/v1/workspaces/buy-and-sell/records/Inventory/PRD-OFF-1",
            json={"quantityDelta": -2},
            headers=hdr,
        )
        assert r_delta.status_code == 200
        ws2 = db.workspaces.find_one({"scopeKey": owner, "architectureId": "buy-and-sell"})
        assert ws2["records"]["Inventory"][0]["currentStock"] == 5
