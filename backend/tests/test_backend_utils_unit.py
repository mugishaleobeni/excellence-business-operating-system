"""
Comprehensive Unit Tests for Core ExBOS Backend Utility Modules:
- app.utils.security (bcrypt hashing, verification, OTP code generation)
- app.utils.rate_limit (sliding-window limiter, key isolation, expiry, reset)
- app.utils.scope (JWT identity, staff ownerScopeKey delegation, anti-IDOR ?scopeKey ignore)
- app.utils.responses (success_response, error_response, validate_json Pydantic v2 decorator)
- app.utils.email_templates (Sapphire template, XSS escaping, CTAs, zero emojis)
- app.utils.entitlements (plan normalization, monotonic price validation, expiry fallback,
  intro promo calculation, boolean & numeric quota checks, Super Admin bypass)
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from flask import Flask
from flask_jwt_extended import JWTManager, create_access_token
from pydantic import BaseModel, Field

from app.utils.email_templates import EXBOS_LOGO_URL, render_exbos_email
from app.utils.entitlements import (
    check_entitlement,
    compute_effective_plan_price,
    get_all_plan_limits,
    get_effective_plan,
    get_user_paid_months_count,
    invalidate_plan_limits_cache,
    normalize_plan_name,
    validate_monotonic_plan_prices,
)
from app.utils.rate_limit import check_rate_limit, reset_rate_limits
from app.utils.responses import error_response, success_response, validate_json
from app.utils.scope import resolve_scope_key
from app.utils.security import generate_numeric_code, hash_password, verify_password
from tests.conftest import FakeDB


# ---------------------------------------------------------------------------
# 1. Security Utilities (bcrypt & OTP generation)
# ---------------------------------------------------------------------------
def test_security_password_hash_verify_and_otp_generation():
    hashed = hash_password("Kigali#2026Strong!")
    assert hashed != "Kigali#2026Strong!"
    assert hashed.startswith("$2b$")
    assert verify_password("Kigali#2026Strong!", hashed) is True
    assert verify_password("WrongPassword!", hashed) is False
    assert verify_password("", hashed) is False
    assert verify_password("Kigali#2026Strong!", "") is False
    assert verify_password("Kigali#2026Strong!", "not-a-valid-bcrypt-hash") is False

    # Two hashes of the same password must use distinct random salts
    hashed2 = hash_password("Kigali#2026Strong!")
    assert hashed != hashed2
    assert verify_password("Kigali#2026Strong!", hashed2) is True

    code6 = generate_numeric_code(6)
    code8 = generate_numeric_code(8)
    assert len(code6) == 6 and code6.isdigit()
    assert len(code8) == 8 and code8.isdigit()


# ---------------------------------------------------------------------------
# 2. Sliding-Window Rate Limiter
# ---------------------------------------------------------------------------
def test_rate_limit_allows_blocks_isolates_and_expires():
    reset_rate_limits()
    fake_now = [1000.0]

    with patch("app.utils.rate_limit.time.monotonic", side_effect=lambda: fake_now[0]):
        assert check_rate_limit("login:1.2.3.4", limit=3, window_seconds=60) == (True, 0)
        assert check_rate_limit("login:1.2.3.4", limit=3, window_seconds=60) == (True, 0)
        assert check_rate_limit("login:1.2.3.4", limit=3, window_seconds=60) == (True, 0)

        allowed, retry_after = check_rate_limit("login:1.2.3.4", limit=3, window_seconds=60)
        assert allowed is False
        assert 1 <= retry_after <= 60

        # Distinct IP key is completely unaffected
        assert check_rate_limit("login:5.6.7.8", limit=3, window_seconds=60) == (True, 0)

        # Advancing clock past window frees the bucket
        fake_now[0] += 61.0
        assert check_rate_limit("login:1.2.3.4", limit=3, window_seconds=60) == (True, 0)

    reset_rate_limits()


# ---------------------------------------------------------------------------
# 3. Tenant Scope Resolution (Anti-IDOR)
# ---------------------------------------------------------------------------
def test_resolve_scope_key_enforces_jwt_and_delegates_staff_to_owner():
    mini_app = Flask(__name__)
    mini_app.config["JWT_SECRET_KEY"] = "unit-test-scope-secret-key-2026-32chars"
    JWTManager(mini_app)

    db = FakeDB()
    db.users.insert_one({"email": "owner@shop.rw", "role": "Owner"})
    db.users.insert_one({"email": "staff@shop.rw", "role": "Branch Manager", "ownerScopeKey": "OWNER@SHOP.RW"})

    with mini_app.app_context():
        owner_tok = create_access_token(identity="owner@shop.rw")
        staff_tok = create_access_token(identity="staff@shop.rw")

    # 1. Forged ?scopeKey= query param without JWT must NEVER be trusted
    with mini_app.test_request_context("/api/v1/workspaces/buy-and-sell?scopeKey=victim@shop.rw"):
        assert resolve_scope_key(db) == "default"

    # 2. Owner JWT overrides forged ?scopeKey=
    with mini_app.test_request_context(
        "/api/v1/workspaces/buy-and-sell?scopeKey=victim@shop.rw",
        headers={"Authorization": f"Bearer {owner_tok}"},
    ):
        assert resolve_scope_key(db) == "owner@shop.rw"

    # 3. Staff JWT resolves cleanly to parent ownerScopeKey (lowercased)
    with mini_app.test_request_context(
        "/api/v1/workspaces/buy-and-sell?scopeKey=victim@shop.rw",
        headers={"Authorization": f"Bearer {staff_tok}"},
    ):
        assert resolve_scope_key(db) == "owner@shop.rw"

    # 4. Internal fallback_user works when no HTTP JWT is present
    with mini_app.test_request_context("/internal"):
        assert resolve_scope_key(db, fallback_user={"email": "direct@shop.rw"}) == "direct@shop.rw"
        assert (
            resolve_scope_key(db, fallback_user={"email": "s@shop.rw", "ownerScopeKey": "Boss@Shop.rw"})
            == "boss@shop.rw"
        )


# ---------------------------------------------------------------------------
# 4. Standardized JSON Responses & Pydantic v2 validate_json Decorator
# ---------------------------------------------------------------------------
def test_responses_envelopes_and_validate_json_decorator():
    mini_app = Flask(__name__)

    class SamplePayload(BaseModel):
        title: str = Field(..., min_length=2)
        amountRWF: float = Field(..., ge=0)

    @mini_app.route("/test-create", methods=["POST"])
    @validate_json(SamplePayload)
    def _create(validated_data: SamplePayload):
        return success_response(
            data={"title": validated_data.title, "amountRWF": validated_data.amountRWF, "ts": datetime(2026, 1, 1, tzinfo=timezone.utc)},
            message="Created cleanly.",
            status_code=201,
            extra={"meta": "ok"},
        )

    @mini_app.route("/test-err")
    def _err():
        return error_response("Something went wrong.", status_code=422, details=[{"field": "x", "message": "bad"}])

    client = mini_app.test_client()

    # Missing JSON body -> 400
    r_missing = client.post("/test-create", data="not json", content_type="text/plain")
    assert r_missing.status_code == 400
    assert r_missing.get_json()["success"] is False

    # Schema failure -> 400 with field details
    r_invalid = client.post("/test-create", json={"title": "A", "amountRWF": -50})
    assert r_invalid.status_code == 400
    body_inv = r_invalid.get_json()
    assert body_inv["success"] is False
    fields = {d["field"] for d in body_inv["details"]}
    assert "title" in fields and "amountRWF" in fields

    # Valid payload -> 201 with serialized datetime & extra keys
    r_ok = client.post("/test-create", json={"title": "Sugar 50kg", "amountRWF": 65000})
    assert r_ok.status_code == 201
    body_ok = r_ok.get_json()
    assert body_ok["success"] is True
    assert body_ok["meta"] == "ok"
    assert body_ok["data"]["title"] == "Sugar 50kg"
    assert isinstance(body_ok["data"]["ts"], str)

    # Error envelope
    r_err = client.get("/test-err")
    assert r_err.status_code == 422
    assert r_err.get_json()["error"] == "Something went wrong."
    assert r_err.get_json()["details"][0]["field"] == "x"


# ---------------------------------------------------------------------------
# 5. Branded Email Templates (XSS Escaping, Branding & Zero Emojis)
# ---------------------------------------------------------------------------
def test_email_template_renders_branding_escapes_html_and_has_no_emojis():
    html_out = render_exbos_email(
        category="<script>alert(1)</script> Billing",
        title='Receipt for "Kigali & Sons"',
        greeting="Hello <strong>Alice</strong>,",
        intro_html="Your payment was received cleanly.",
        code="482910",
        code_label="Security OTP",
        details=[("Plan <Tier>", "Silver"), ("Amount", "10,000 RWF")],
        primary_cta=("Open Dashboard", "https://exbos.pages.dev/dashboard?a=1&b=2"),
        secondary_cta=("View Receipt", "https://exbos.pages.dev/receipt/1"),
        footer_note="Automated notification from ExBOS.",
        fallback_link="https://exbos.pages.dev/login?next=/dashboard",
    )

    assert EXBOS_LOGO_URL in html_out
    assert "<script>alert(1)</script>" not in html_out
    assert "&lt;SCRIPT&gt;ALERT(1)&lt;/SCRIPT&gt;" in html_out
    assert "Receipt for &quot;Kigali &amp; Sons&quot;" in html_out
    assert "482910" in html_out
    assert "Plan &lt;Tier&gt;" in html_out
    assert "Open Dashboard" in html_out
    assert "View Receipt" in html_out
    assert "https://exbos.pages.dev/login?next=/dashboard" in html_out
    # Enforce zero emojis policy
    for ch in html_out:
        assert ord(ch) < 0x1F300, f"Unexpected emoji codepoint U+{ord(ch):X} in rendered email"


# ---------------------------------------------------------------------------
# 6. Plan Entitlements, Pricing Monotonicity, Intro Promo & Quotas
# ---------------------------------------------------------------------------
def test_entitlements_normalization_monotonic_prices_and_effective_plan():
    assert normalize_plan_name("Forever Free") == "free"
    assert normalize_plan_name("Bronze Growth") == "bronze"
    assert normalize_plan_name("SILVER Enterprise") == "silver"
    assert normalize_plan_name("Gold Corporate") == "gold"
    assert normalize_plan_name("Platinum Partner") == "platinum"
    assert normalize_plan_name(None) == "free"
    assert normalize_plan_name("unknown-tier") == "free"

    # Monotonic pricing guard
    ok, _ = validate_monotonic_plan_prices({"bronze": {"priceRWF": 10000}, "silver": {"priceRWF": 20000}, "gold": {"priceRWF": 35000}})
    assert ok is True
    ok_neg, msg_neg = validate_monotonic_plan_prices({"bronze": {"priceRWF": -1}, "silver": {"priceRWF": 20000}, "gold": {"priceRWF": 35000}})
    assert ok_neg is False and "negative" in msg_neg.lower()
    ok_inv, msg_inv = validate_monotonic_plan_prices({"bronze": {"priceRWF": 25000}, "silver": {"priceRWF": 20000}, "gold": {"priceRWF": 35000}})
    assert ok_inv is False and "Bronze" in msg_inv

    # DB auto-recovery if inverted prices exist in platform_config
    invalidate_plan_limits_cache()
    db = FakeDB()
    db.platform_config.insert_one({
        "key": "plan_limits",
        "value": {"bronze": {"priceRWF": 99000}, "silver": {"priceRWF": 10000}, "gold": {"priceRWF": 5000}},
    })
    recovered = get_all_plan_limits(db=db)
    assert recovered["bronze"]["priceRWF"] == 10000
    assert recovered["silver"]["priceRWF"] == 20000
    assert recovered["gold"]["priceRWF"] == 35000

    # Effective plan & expiry fallback
    future_iso = (datetime.now(timezone.utc) + timedelta(days=15)).isoformat()
    past_iso = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
    assert get_effective_plan({"plan": "Silver", "subscriptionExpiry": future_iso}) == ("silver", False)
    assert get_effective_plan({"plan": "Gold", "subscriptionExpiry": past_iso}) == ("free", True)
    assert get_effective_plan({"plan": "Free", "isSuperAdmin": True}) == ("gold", False)
    assert get_effective_plan(None) == ("free", False)


def test_entitlements_intro_promo_pricing_and_quota_enforcement():
    # Default 50% OFF for first 3 months
    bronze_cfg = {"priceRWF": 10000, "introPromoEnabled": True, "introPromoMonths": 3, "introPromoDiscountPercent": 50}
    m1 = compute_effective_plan_price(bronze_cfg, paid_months_completed=0)
    assert m1["effectivePriceRWF"] == 5000.0
    assert m1["promoApplied"] is True
    assert m1["promoMonthNumber"] == 1
    assert m1["promoMonthsRemaining"] == 3
    assert m1["promoSavingsRWF"] == 5000.0

    m3 = compute_effective_plan_price(bronze_cfg, paid_months_completed=2)
    assert m3["effectivePriceRWF"] == 5000.0
    assert m3["promoMonthNumber"] == 3
    assert m3["promoMonthsRemaining"] == 1

    # Month 4 automatically returns to full base price
    m4 = compute_effective_plan_price(bronze_cfg, paid_months_completed=3)
    assert m4["effectivePriceRWF"] == 10000.0
    assert m4["promoApplied"] is False
    assert m4["promoSavingsRWF"] == 0.0

    # Explicit custom promo price overrides percentage
    custom_cfg = {"priceRWF": 20000, "introPromoEnabled": True, "introPromoMonths": 2, "introPromoPriceRWF": 12000}
    mc = compute_effective_plan_price(custom_cfg, paid_months_completed=0)
    assert mc["effectivePriceRWF"] == 12000.0
    assert mc["promoDiscountPercent"] == 40.0

    # Quota & boolean entitlement checks
    invalidate_plan_limits_cache()
    db = FakeDB()
    db.users.insert_one({"email": "free@biz.rw", "plan": "Free", "paidMonthsCount": 0})
    db.users.insert_one({"email": "staff@biz.rw", "ownerScopeKey": "free@biz.rw", "role": "Branch Manager"})
    db.users.insert_one({"email": "silver@biz.rw", "plan": "Silver", "paidMonthsCount": 2})
    db.subscription_requests.insert_one({"email": "silver@biz.rw", "status": "approved"})
    assert get_user_paid_months_count(db, "silver@biz.rw") == 2

    # Free blocked from WhatsApp automation & branches > 1
    ok_wa, err_wa = check_entitlement(db, "free@biz.rw", "allowWhatsappAutomation")
    assert ok_wa is False and err_wa["requiredPlan"] == "Bronze"

    ok_br, err_br = check_entitlement(db, "free@biz.rw", "maxBranches")
    assert ok_br is False and err_br["requiredPlan"] == "Silver"

    # Staff inherits parent owner's plan limits
    ok_staff_wa, _ = check_entitlement(db, "staff@biz.rw", "allowWhatsappAutomation")
    assert ok_staff_wa is False

    # Silver allows WhatsApp, Hybrid, and up to 5 branches
    ok_s_wa, _ = check_entitlement(db, "silver@biz.rw", "allowWhatsappAutomation")
    ok_s_hyb, _ = check_entitlement(db, "silver@biz.rw", "allowHybrid")
    ok_s_br, _ = check_entitlement(db, "silver@biz.rw", "maxBranches")
    assert ok_s_wa is True and ok_s_hyb is True and ok_s_br is True
