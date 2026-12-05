"""
Unit & Integration Tests for Configurable First-N-Months Introductory Subscription Discount.

Verifies:
1. Default 50% OFF for first 3 months on paid tiers (Bronze, Silver, Gold), then full price from Month 4+.
2. Super Admin live configuration via PUT /api/v1/super-admin/plan-limits/<tier>
   (e.g., Bronze = 5,000 RWF with 50% off for first 3 months -> 2,500 RWF for Months 1..3, 5,000 RWF for Month 4+).
3. Custom introPromoPriceRWF override and introPromoEnabled=False toggle.
4. End-to-end upgrade request & Super Admin approval incrementing paidMonthsCount so Month 4 bills full price.
5. WhatsApp onboarding plan prompt reflects discounted intro price.
"""

from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.services.whatsapp_onboarding import _build_plan_prompt, _load_plan_options
from app.utils.entitlements import (
    compute_effective_plan_price,
    get_plan_limits,
    invalidate_plan_limits_cache,
)
from tests.test_buy_and_sell_full_suite import _FakeDB


def _setup_env():
    invalidate_plan_limits_cache()
    db = _FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()

    db.users.insert_one(
        {
            "email": "mugishaleobeni0@gmail.com",
            "fullName": "Super Admin",
            "phone": "+250792946680",
            "role": "Owner",
            "isSuperAdmin": True,
            "plan": "Gold",
            "planTier": "Gold",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "email": "shop@kigali.rw",
            "fullName": "Kigali Shop Owner",
            "businessName": "Kigali Shop",
            "phone": "+250788123456",
            "role": "Owner",
            "plan": "Free",
            "planTier": "Free",
            "accountStatus": "Active",
            "paidMonthsCount": 0,
            "created_at": now_iso,
        }
    )

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        sa_tok = create_access_token(identity="mugishaleobeni0@gmail.com")
        user_tok = create_access_token(identity="shop@kigali.rw")

    return app, db, sa_tok, user_tok


def test_01_compute_effective_plan_price_first_3_months_then_full_price():
    cfg = {
        "priceRWF": 5000,
        "introPromoEnabled": True,
        "introPromoMonths": 3,
        "introPromoDiscountPercent": 50,
        "introPromoPriceRWF": None,
    }

    # Months 1, 2, 3 -> 2,500 RWF (50% OFF)
    for completed, expected_month in [(0, 1), (1, 2), (2, 3)]:
        res = compute_effective_plan_price(cfg, paid_months_completed=completed)
        assert res["promoApplied"] is True
        assert res["basePriceRWF"] == 5000.0
        assert res["effectivePriceRWF"] == 2500.0
        assert res["promoMonthNumber"] == expected_month
        assert res["promoMonthsRemaining"] == 3 - completed
        assert res["promoSavingsRWF"] == 2500.0

    # Month 4+ -> Full 5,000 RWF
    res_m4 = compute_effective_plan_price(cfg, paid_months_completed=3)
    assert res_m4["promoApplied"] is False
    assert res_m4["effectivePriceRWF"] == 5000.0
    assert res_m4["promoSavingsRWF"] == 0.0

    # Custom RWF override (e.g. 2,000 RWF instead of 50%)
    cfg_custom = {**cfg, "introPromoPriceRWF": 2000}
    res_custom = compute_effective_plan_price(cfg_custom, paid_months_completed=0)
    assert res_custom["promoApplied"] is True
    assert res_custom["effectivePriceRWF"] == 2000.0
    assert res_custom["promoDiscountPercent"] == 60.0

    # Disabled promo -> Full 5,000 RWF even on Month 1
    cfg_off = {**cfg, "introPromoEnabled": False}
    res_off = compute_effective_plan_price(cfg_off, paid_months_completed=0)
    assert res_off["promoApplied"] is False
    assert res_off["effectivePriceRWF"] == 5000.0


def test_02_super_admin_configures_discount_and_enforces_3_month_lifecycle_e2e():
    app, db, sa_tok, user_tok = _setup_env()
    sa_hdr = {"Authorization": f"Bearer {sa_tok}"}
    user_hdr = {"Authorization": f"Bearer {user_tok}"}

    with (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.super_admin.get_db", return_value=db),
        patch("app.routes.auth.get_db", return_value=db),
        patch("app.services.whatsapp_client.notify_registered_whatsapp_recipients"),
        patch("app.services.whatsapp_client.send_whatsapp_message"),
    ):
        client = app.test_client()

        # 1. Super Admin configures Bronze = 5,000 RWF, first 3 months 50% OFF (2,500 RWF)
        r_upd = client.put(
            "/api/v1/super-admin/plan-limits/bronze",
            json={
                "priceRWF": 5000,
                "introPromoEnabled": True,
                "introPromoMonths": 3,
                "introPromoDiscountPercent": 50,
                "introPromoPriceRWF": None,
            },
            headers=sa_hdr,
        )
        assert r_upd.status_code == 200
        saved = r_upd.get_json()["data"]
        assert saved["priceRWF"] == 5000.0
        assert saved["introPromoEnabled"] is True
        assert saved["introPromoMonths"] == 3
        assert saved["introPromoDiscountPercent"] == 50.0

        # 2. WhatsApp onboarding plan options & prompt reflect 2,500 RWF for Bronze
        wa_opts = _load_plan_options(db, paid_months_completed=0)
        assert wa_opts["2"]["priceRWF"] == 2500
        assert wa_opts["2"]["basePriceRWF"] == 5000
        assert wa_opts["2"]["promoApplied"] is True
        wa_prompt = _build_plan_prompt(db, "en")
        assert "2,500 RWF" in wa_prompt
        assert "First 3 months -50%" in wa_prompt

        # 3. User submits & Super Admin approves Months 1, 2, 3 -> each billed at 2,500 RWF
        for expected_month in (1, 2, 3):
            r_sub = client.post(
                "/api/v1/auth/subscription/request-upgrade",
                json={
                    "plan": "Bronze",
                    "paymentMethod": "MTN MoMo Business",
                    "paymentReference": f"MOMO-MONTH-{expected_month}",
                },
                headers=user_hdr,
            )
            assert r_sub.status_code == 201
            req_data = r_sub.get_json()["data"]
            assert req_data["amountRWF"] == 2500.0
            assert req_data["baseAmountRWF"] == 5000.0
            assert req_data["promoApplied"] is True
            assert req_data["promoMonthNumber"] == expected_month

            r_app = client.post(
                f"/api/v1/super-admin/upgrade-requests/{req_data['id']}/review",
                json={"action": "approve", "note": f"Approved month {expected_month}"},
                headers=sa_hdr,
            )
            assert r_app.status_code == 200

        # 4. Month 4 submission automatically charges full 5,000 RWF (promoApplied=False)
        r_m4 = client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={
                "plan": "Bronze",
                "paymentMethod": "MTN MoMo Business",
                "paymentReference": "MOMO-MONTH-4",
            },
            headers=user_hdr,
        )
        assert r_m4.status_code == 201
        req_m4 = r_m4.get_json()["data"]
        assert req_m4["amountRWF"] == 5000.0
        assert req_m4["promoApplied"] is False
        assert req_m4["promoMonthNumber"] == 0
