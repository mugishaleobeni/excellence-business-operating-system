"""
Comprehensive Unit Tests for Remaining ExBOS Backend Modules:
- app.routes.integrations (status, Gmail test & report + CSV + plan gate, Google Drive auth URL,
  OAuth callback, connect, export-report, disconnect)
- app.utils.mailer (MIME construction + attachment, Resend/Brevo HTTPS API, SMTP 465 -> 587 fallback,
  Render cloud bypass, MongoDB email_outbox enqueue & heartbeat relay)
- app.services.catalog_sync (product financial recomputation, multi-bucket sibling sync across
  Products/Inventory/db.products/db.module_records, deltaQty floor, branch isolation, cascade delete)
"""

from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.services.catalog_sync import (
    _recompute_product_financials,
    mirror_product_to_products_collection,
    mirror_record_to_module_records,
    sync_catalog_product_delete,
    sync_catalog_product_update,
)
from app.utils.mailer import (
    _build_raw_mime_message,
    _enqueue_and_wait_outbox,
    _send_direct_smtp,
    _send_via_https_api,
    send_gmail_email,
)
from tests.conftest import FakeDB


def _make_integrations_env():
    db = FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()
    db.users.insert_many([
        {
            "email": "free.int@kigali.rw",
            "name": "Free Merchant",
            "businessName": "Free Stall",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Free",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
        {
            "email": "silver.int@kigali.rw",
            "name": "Silver Merchant",
            "businessName": "Kigali Silver Depot",
            "architectureId": "buy-and-sell",
            "role": "Owner",
            "plan": "Silver",
            "accountStatus": "Active",
            "created_at": now_iso,
        },
    ])

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True
        app.config["GOOGLE_CLIENT_ID"] = "google-client-id-test"
        app.config["GOOGLE_CLIENT_SECRET"] = "google-client-secret-test"
        app.config["GMAIL_ADDRESS"] = "exbos.noreply@gmail.com"
        app.config["GMAIL_APP_PASSWORD"] = "app-pass-1234"

    with app.app_context():
        tokens = {
            "free": create_access_token(identity="free.int@kigali.rw"),
            "silver": create_access_token(identity="silver.int@kigali.rw"),
        }
    return app, db, tokens


# ---------------------------------------------------------------------------
# 1. Integrations Routes (Gmail & Google Drive OAuth + Entitlements)
# ---------------------------------------------------------------------------
def test_integrations_gmail_and_google_drive_lifecycle_and_entitlements():
    app, db, tokens = _make_integrations_env()
    hdr_free = {"Authorization": f"Bearer {tokens['free']}"}
    hdr_silver = {"Authorization": f"Bearer {tokens['silver']}"}

    with (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.integrations.get_db", return_value=db),
        patch("app.routes.integrations.send_gmail_email", return_value=True) as mock_mail,
    ):
        client = app.test_client()

        # 1. GET /status returns tenant-scoped Gmail, Drive, WhatsApp metadata
        r_st = client.get("/api/v1/integrations/status", headers=hdr_silver)
        assert r_st.status_code == 200
        st_data = r_st.get_json()["data"]
        assert st_data["userEmail"] == "silver.int@kigali.rw"
        assert st_data["gmail"]["connected"] is True

        # 2. POST /gmail/test sends verification email & increments sentCount
        r_test = client.post(
            "/api/v1/integrations/gmail/test",
            json={"targetEmail": "silver.int@kigali.rw"},
            headers=hdr_silver,
        )
        assert r_test.status_code == 200
        assert r_test.get_json()["data"]["sentCount"] == 1
        assert mock_mail.called

        # 3. POST /gmail/send-report blocks Free plan (402) and allows Silver (200) with CSV attachment
        r_free_rep = client.post(
            "/api/v1/integrations/gmail/send-report",
            json={"reportTitle": "Monthly Sales"},
            headers=hdr_free,
        )
        assert r_free_rep.status_code == 402

        r_sil_rep = client.post(
            "/api/v1/integrations/gmail/send-report",
            json={
                "reportTitle": "Q1 Profit Report",
                "recipientEmail": "silver.int@kigali.rw",
                "columns": [{"header": "Metric", "key": "metric"}, {"header": "Amount", "key": "amount"}],
                "rows": [{"metric": "Revenue", "amount": "500,000 RWF"}],
            },
            headers=hdr_silver,
        )
        assert r_sil_rep.status_code == 200
        assert mock_mail.call_args.kwargs.get("attachment_bytes") is not None

        # 4. GET /google-drive/auth-url blocks Free (402) and returns OAuth URL for Silver (200)
        assert client.get("/api/v1/integrations/google-drive/auth-url", headers=hdr_free).status_code == 402
        r_auth = client.get("/api/v1/integrations/google-drive/auth-url", headers=hdr_silver)
        assert r_auth.status_code == 200
        assert "accounts.google.com/o/oauth2/v2/auth" in r_auth.get_json()["data"]["authUrl"]

        # 5. POST /google-drive/oauth-callback exchanges code & stores tokens cleanly
        tok_resp = MagicMock(ok=True, status_code=200)
        tok_resp.json.return_value = {"access_token": "ya29.mock", "refresh_token": "1//mock", "expires_in": 3600}
        ui_resp = MagicMock(ok=True, status_code=200)
        ui_resp.json.return_value = {"email": "silver.drive@gmail.com"}

        with (
            patch("requests.post", return_value=tok_resp),
            patch("requests.get", return_value=ui_resp),
        ):
            r_cb = client.post(
                "/api/v1/integrations/google-drive/oauth-callback",
                json={"code": "4/0mock-auth-code"},
                headers=hdr_silver,
            )
            assert r_cb.status_code == 200
            assert r_cb.get_json()["data"]["account"] == "silver.drive@gmail.com"
            assert db.platform_config.find_one({"key": "google_drive_tokens_silver.drive@gmail.com"}) is not None

        # 6. POST /google-drive/export-report records export & returns Drive search link
        r_exp = client.post(
            "/api/v1/integrations/google-drive/export-report",
            json={"reportTitle": "RRA VAT Pack", "reportFormat": "CSV"},
            headers=hdr_silver,
        )
        assert r_exp.status_code == 200
        assert "drive.google.com" in r_exp.get_json()["data"]["driveLink"]

        # 7. Disconnect endpoints flip connected=False cleanly
        assert client.post("/api/v1/integrations/google-drive/disconnect", json={}, headers=hdr_silver).status_code == 200
        assert client.post("/api/v1/integrations/gmail/disconnect", json={}, headers=hdr_silver).status_code == 200


# ---------------------------------------------------------------------------
# 2. Mailer Utility (MIME, Resend/Brevo HTTPS, SMTP 465->587, Outbox Relay)
# ---------------------------------------------------------------------------
def test_mailer_mime_https_smtp_fallback_and_mongodb_outbox():
    app, db, _ = _make_integrations_env()

    # 1. MIME message builder with HTML, plain text, and binary CSV attachment
    raw = _build_raw_mime_message(
        gmail_address="exbos@gmail.com",
        to_email="owner@kigali.rw",
        subject="Daily Audit",
        html_body="<h1>Hello</h1>",
        text_body="Hello plain",
        attachment_bytes=b"col1,col2\n1,2\n",
        attachment_filename="audit.csv",
    )
    assert "Subject: Daily Audit" in raw
    assert 'filename="audit.csv"' in raw
    assert "SGVsbG8gcGxhaW4=" in raw  # base64("Hello plain")
    assert "PGgxPkhlbGxvPC9oMT4=" in raw  # base64("<h1>Hello</h1>")

    with app.app_context():
        # 2. HTTPS API (Resend) succeeds cleanly without touching SMTP
        mock_http_resp = MagicMock()
        mock_http_resp.status = 200
        mock_http_resp.__enter__.return_value = mock_http_resp
        mock_http_resp.__exit__.return_value = False
        with (
            patch.dict(os.environ, {"RESEND_API_KEY": "re_test_key", "BREVO_API_KEY": ""}),
            patch("urllib.request.urlopen", return_value=mock_http_resp),
        ):
            assert _send_via_https_api("a@b.rw", "Hi", "<p>Hi</p>", "Hi", "exbos@gmail.com") is True

        # 3. Direct SMTP skips immediately on Render cloud; locally falls back 465 -> 587
        with patch.dict(os.environ, {"RENDER": "true"}):
            assert _send_direct_smtp("exbos@gmail.com", "pass", "a@b.rw", "Sub", raw) is False

        mock_587 = MagicMock()
        mock_587.__enter__.return_value = mock_587
        with (
            patch.dict(os.environ, {"RENDER": "", "RENDER_SERVICE_ID": "", "RENDER_EXTERNAL_URL": ""}),
            patch("app.utils.mailer._IPv4SMTP_SSL", side_effect=OSError("port 465 blocked")),
            patch("app.utils.mailer._IPv4SMTP", return_value=mock_587),
        ):
            assert _send_direct_smtp("exbos@gmail.com", "pass", "a@b.rw", "Sub", raw) is True
            assert mock_587.starttls.called
            assert mock_587.sendmail.called

        # 4. MongoDB Outbox Relay succeeds when active relay heartbeat is present
        db.platform_config.insert_one({"key": "smtp_relay_heartbeat", "updated_ts": time.time()})
        with (
            patch("app.utils.mailer.get_db", return_value=db),
            patch("app.utils.mailer.time.sleep"),
            patch("app.utils.mailer.time.monotonic", side_effect=[0.0, 10.0]),
        ):
            ok_outbox = _enqueue_and_wait_outbox("owner@kigali.rw", "Queued Subject", "<p>Body</p>")
            assert ok_outbox is True
            assert db.email_outbox.count_documents({"to_email": "owner@kigali.rw", "subject": "Queued Subject"}) == 1

        # 5. send_gmail_email returns False cleanly when credentials are missing & no HTTPS key
        app.config["GMAIL_ADDRESS"] = ""
        app.config["GMAIL_APP_PASSWORD"] = ""
        with patch.dict(os.environ, {"RESEND_API_KEY": "", "BREVO_API_KEY": ""}):
            assert send_gmail_email("owner@kigali.rw", "No Creds", "<p>Body</p>") is False


# ---------------------------------------------------------------------------
# 3. Catalog Sync Service (Financials, Multi-Bucket Mirroring & Cascade Delete)
# ---------------------------------------------------------------------------
def test_catalog_sync_recompute_sibling_update_branch_isolation_and_delete():
    db = FakeDB()
    scope = "sync.owner@kigali.rw"

    # 1. Derived profit, margin, and Low Stock vs Active status
    p_low = _recompute_product_financials({"sellingPriceRWF": 10000, "purchasePriceRWF": 6000, "quantity": 3, "lowStockAlert": 5})
    assert p_low["expectedUnitProfitRWF"] == 4000.0
    assert p_low["expectedMarginPct"] == 40.0
    assert p_low["status"] == "Low Stock"
    assert p_low["amountRWF"] == 30000.0

    p_ok = _recompute_product_financials({"sellingPriceRWF": 10000, "unitCostRWF": 7500, "currentStock": 20, "lowStockAlert": 5})
    assert p_ok["expectedUnitProfitRWF"] == 2500.0
    assert p_ok["expectedMarginPct"] == 25.0
    assert p_ok["status"] == "Active"

    # 2. Seed workspace with sibling Products + Inventory entries across 2 branches
    db.workspaces.insert_one({
        "scopeKey": scope,
        "architectureId": "buy-and-sell",
        "records": {
            "Products": [
                {"id": "PRD-1", "title": "Cooking Oil 5L", "branchId": "main", "sellingPriceRWF": 14000, "purchasePriceRWF": 10000, "quantity": 10, "currentStock": 10},
                {"id": "PRD-BR", "title": "Cooking Oil 5L", "branchId": "br-2", "sellingPriceRWF": 15000, "purchasePriceRWF": 10000, "quantity": 5, "currentStock": 5},
            ],
            "Inventory": [
                {"id": "INV-SIB-1", "title": "Cooking Oil 5L", "branchId": "main", "sellingPriceRWF": 14000, "purchasePriceRWF": 10000, "quantity": 10, "currentStock": 10},
            ],
        },
    })

    mirror_record_to_module_records(db, scope, "buy-and-sell", "Products", {"id": "PRD-1", "title": "Cooking Oil 5L", "branchId": "main"})
    mirror_product_to_products_collection(db, scope, "buy-and-sell", {"id": "PRD-1", "title": "Cooking Oil 5L", "branchId": "main"})

    # 3. Update PRD-1 on 'main' with new price + deltaQty (-12 -> floored at 0)
    updated = sync_catalog_product_update(
        db, scope, "buy-and-sell", "PRD-1",
        {"sellingPriceRWF": 16000, "costPriceRWF": 11000, "deltaQty": -12},
        branch_id="main",
    )
    assert updated is not None
    assert updated["sellingPriceRWF"] == 16000.0
    assert updated["purchasePriceRWF"] == 11000.0
    assert updated["quantity"] == 0
    assert updated["status"] == "Low Stock"

    # Sibling Inventory entry on 'main' was synchronized, while br-2 entry remained untouched!
    ws = db.workspaces.find_one({"scopeKey": scope, "architectureId": "buy-and-sell"})
    sib_inv = ws["records"]["Inventory"][0]
    br2_prod = next(p for p in ws["records"]["Products"] if p["id"] == "PRD-BR")
    assert sib_inv["sellingPriceRWF"] == 16000.0 and sib_inv["quantity"] == 0
    assert br2_prod["sellingPriceRWF"] == 15000 and br2_prod["quantity"] == 5

    # Mirrored db.products and db.module_records updated too
    assert db.products.find_one({"scopeKey": scope, "id": "PRD-1"})["sellingPriceRWF"] == 16000.0
    assert db.module_records.find_one({"scopeKey": scope, "id": "PRD-1"})["sellingPriceRWF"] == 16000.0

    # 4. Cascade delete PRD-1 on 'main' removes main sibling + mirrored collections while preserving br-2
    assert sync_catalog_product_delete(db, scope, "buy-and-sell", "PRD-1", branch_id="main") is True
    ws_after = db.workspaces.find_one({"scopeKey": scope, "architectureId": "buy-and-sell"})
    assert [p["id"] for p in ws_after["records"]["Products"]] == ["PRD-BR"]
    assert ws_after["records"]["Inventory"] == []
    assert db.products.find_one({"scopeKey": scope, "id": "PRD-1"}) is None
    assert db.module_records.find_one({"scopeKey": scope, "id": "PRD-1"}) is None


def test_catalog_sync_isolates_variants_and_same_ms_whatsapp_ids_never_collide():
    from app.services.whatsapp_engine import _append_record_and_tx

    db = FakeDB()
    scope = "variants.owner@kigali.rw"

    # Freeze time.time() so two products created in the exact same millisecond MUST get distinct IDs
    with patch("app.services.whatsapp_engine.time.time", return_value=1733420000.123):
        p_red = _append_record_and_tx(
            db,
            scope,
            "buy-and-sell",
            "Products",
            {"title": "Nike Sneakers", "name": "Nike Sneakers", "color": "Red", "style": "Size 42", "sellingPriceRWF": 35000, "purchasePriceRWF": 25000, "quantity": 5, "currentStock": 5},
        )
        p_blk = _append_record_and_tx(
            db,
            scope,
            "buy-and-sell",
            "Products",
            {"title": "Nike Sneakers", "name": "Nike Sneakers", "color": "Black", "style": "Size 44", "sellingPriceRWF": 36000, "purchasePriceRWF": 25000, "quantity": 3, "currentStock": 3},
        )

    assert p_red["id"] != p_blk["id"]
    ws = db.workspaces.find_one({"scopeKey": scope, "architectureId": "buy-and-sell"})
    assert len(ws["records"]["Products"]) == 2
    assert len(ws["records"]["Inventory"]) == 2

    # Updating Red's stock MUST update Red in Products + Inventory without touching Black
    sync_catalog_product_update(db, scope, "buy-and-sell", p_red["id"], {"deltaQty": -2}, branch_id="main")
    ws_upd = db.workspaces.find_one({"scopeKey": scope, "architectureId": "buy-and-sell"})
    red_prod = next(p for p in ws_upd["records"]["Products"] if p["id"] == p_red["id"])
    blk_prod = next(p for p in ws_upd["records"]["Products"] if p["id"] == p_blk["id"])
    red_inv = next(p for p in ws_upd["records"]["Inventory"] if p["id"] == p_red["id"])
    blk_inv = next(p for p in ws_upd["records"]["Inventory"] if p["id"] == p_blk["id"])
    assert red_prod["quantity"] == 3 and red_inv["quantity"] == 3
    assert blk_prod["quantity"] == 3 and blk_inv["quantity"] == 3  # Black untouched (still 3, not 1!)

    # Deleting Red MUST preserve Black across Products + Inventory
    assert sync_catalog_product_delete(db, scope, "buy-and-sell", p_red["id"], branch_id="main") is True
    ws_del = db.workspaces.find_one({"scopeKey": scope, "architectureId": "buy-and-sell"})
    assert [p["id"] for p in ws_del["records"]["Products"]] == [p_blk["id"]]
    assert [p["id"] for p in ws_del["records"]["Inventory"]] == [p_blk["id"]]
