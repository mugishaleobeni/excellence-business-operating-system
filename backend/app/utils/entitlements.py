from datetime import datetime, timezone
import time
from flask import current_app

PLAN_ORDER = ("free", "bronze", "silver", "gold", "platinum")

DEFAULT_PLAN_LIMITS: dict[str, dict] = {
    "free": {
        "name": "Forever Free",
        "priceRWF": 0,
        "targetBusiness": "Solo trader getting off paper",
        "supportSla": "Community / Help Center",
        "maxArchitectures": 1,
        "maxBranches": 1,
        "maxStaff": 0,
        "maxProducts": 100,
        "maxMonthlySales": 150,
        "allowHybrid": False,
        "allowFullMoneyBuckets": False,
        "allowWhatsappAutomation": False,
        "allowGoogleDrive": False,
        "allowGmailReports": False,
        "allowMultiBranchTransfer": False,
        "allowBranchFreeze": False,
        "allowPublicDocLinks": False,
        "allowAdvancedReports": False,
        "allowRraTaxPack": False,
        "allowTwoFactorSecurity": True,
        "freeTrainingSessions": 0,
        "trainingDiscountPercent": 0,
        "introPromoEnabled": False,
        "introPromoMonths": 0,
        "introPromoDiscountPercent": 0,
        "introPromoPriceRWF": None,
    },
    "bronze": {
        "name": "Bronze Growth",
        "priceRWF": 10000,
        "targetBusiness": "Busy single-shop or workshop",
        "supportSla": "WhatsApp Business Support",
        "maxArchitectures": 1,
        "maxBranches": 1,
        "maxStaff": 2,
        "maxProducts": 1000,
        "maxMonthlySales": None,
        "allowHybrid": False,
        "allowFullMoneyBuckets": True,
        "allowWhatsappAutomation": True,
        "allowGoogleDrive": False,
        "allowGmailReports": True,
        "allowMultiBranchTransfer": False,
        "allowBranchFreeze": False,
        "allowPublicDocLinks": True,
        "allowAdvancedReports": True,
        "allowRraTaxPack": True,
        "allowTwoFactorSecurity": True,
        "freeTrainingSessions": 1,
        "trainingDiscountPercent": 10,
        "introPromoEnabled": True,
        "introPromoMonths": 3,
        "introPromoDiscountPercent": 50,
        "introPromoPriceRWF": None,
    },
    "silver": {
        "name": "Silver Enterprise",
        "priceRWF": 20000,
        "targetBusiness": "Growing multi-branch SME",
        "supportSla": "Priority Same-Day Support",
        "maxArchitectures": 3,
        "maxBranches": 5,
        "maxStaff": 10,
        "maxProducts": None,
        "maxMonthlySales": None,
        "allowHybrid": True,
        "allowFullMoneyBuckets": True,
        "allowWhatsappAutomation": True,
        "allowGoogleDrive": True,
        "allowGmailReports": True,
        "allowMultiBranchTransfer": True,
        "allowBranchFreeze": True,
        "allowPublicDocLinks": True,
        "allowAdvancedReports": True,
        "allowRraTaxPack": True,
        "allowTwoFactorSecurity": True,
        "freeTrainingSessions": 2,
        "trainingDiscountPercent": 20,
        "introPromoEnabled": True,
        "introPromoMonths": 3,
        "introPromoDiscountPercent": 50,
        "introPromoPriceRWF": None,
    },
    "gold": {
        "name": "Gold Corporate",
        "priceRWF": 35000,
        "targetBusiness": "Chains, farms, hospitality & large teams",
        "supportSla": "24/7 Dedicated Account Manager",
        "maxArchitectures": 6,
        "maxBranches": None,
        "maxStaff": None,
        "maxProducts": None,
        "maxMonthlySales": None,
        "allowHybrid": True,
        "allowFullMoneyBuckets": True,
        "allowWhatsappAutomation": True,
        "allowGoogleDrive": True,
        "allowGmailReports": True,
        "allowMultiBranchTransfer": True,
        "allowBranchFreeze": True,
        "allowPublicDocLinks": True,
        "allowAdvancedReports": True,
        "allowRraTaxPack": True,
        "allowTwoFactorSecurity": True,
        "freeTrainingSessions": 4,
        "trainingDiscountPercent": 30,
        "introPromoEnabled": True,
        "introPromoMonths": 3,
        "introPromoDiscountPercent": 50,
        "introPromoPriceRWF": None,
    },
    "platinum": {
        "name": "Platinum Partner",
        "priceRWF": 0,
        "targetBusiness": "Top ExBOS brand ambassadors",
        "supportSla": "VIP Partner Support",
        "maxArchitectures": 6,
        "maxBranches": None,
        "maxStaff": None,
        "maxProducts": None,
        "maxMonthlySales": None,
        "allowHybrid": True,
        "allowFullMoneyBuckets": True,
        "allowWhatsappAutomation": True,
        "allowGoogleDrive": True,
        "allowGmailReports": True,
        "allowMultiBranchTransfer": True,
        "allowBranchFreeze": True,
        "allowPublicDocLinks": True,
        "allowAdvancedReports": True,
        "allowRraTaxPack": True,
        "allowTwoFactorSecurity": True,
        "freeTrainingSessions": None,
        "trainingDiscountPercent": 50,
        "introPromoEnabled": False,
        "introPromoMonths": 0,
        "introPromoDiscountPercent": 0,
        "introPromoPriceRWF": None,
    },
}

# Backward-compatible alias
PLAN_LIMITS = DEFAULT_PLAN_LIMITS

REQUIRED_TIER_FOR_FEATURE: dict[str, str] = {
    "maxBranches": "Silver",
    "maxStaff": "Bronze",
    "maxProducts": "Bronze",
    "maxMonthlySales": "Bronze",
    "maxArchitectures": "Silver",
    "allowHybrid": "Silver",
    "allowFullMoneyBuckets": "Bronze",
    "allowWhatsappAutomation": "Bronze",
    "allowGoogleDrive": "Silver",
    "allowGmailReports": "Bronze",
    "allowMultiBranchTransfer": "Silver",
    "allowBranchFreeze": "Silver",
    "allowPublicDocLinks": "Bronze",
    "allowAdvancedReports": "Bronze",
    "allowRraTaxPack": "Bronze",
    "allowTwoFactorSecurity": "Free",
}

_LIMITS_CACHE: dict = {"data": None, "ts": 0.0}


def invalidate_plan_limits_cache() -> None:
    _LIMITS_CACHE["data"] = None
    _LIMITS_CACHE["ts"] = 0.0


def validate_monotonic_plan_prices(all_limits: dict[str, dict]) -> tuple[bool, str]:
    """Ensure paid plan monthly prices are strictly non-decreasing: 0 <= Bronze <= Silver <= Gold."""
    def _p(key: str) -> float:
        try:
            return float((all_limits.get(key) or {}).get("priceRWF") or 0)
        except (TypeError, ValueError):
            return 0.0

    bronze_p = _p("bronze")
    silver_p = _p("silver")
    gold_p = _p("gold")
    if bronze_p < 0 or silver_p < 0 or gold_p < 0:
        return False, "Plan prices cannot be negative."
    if bronze_p > silver_p:
        return False, f"Bronze price ({bronze_p:,.0f} RWF) cannot exceed Silver price ({silver_p:,.0f} RWF)."
    if silver_p > gold_p:
        return False, f"Silver price ({silver_p:,.0f} RWF) cannot exceed Gold price ({gold_p:,.0f} RWF)."
    return True, ""


def get_all_plan_limits(db=None) -> dict[str, dict]:
    """
    Load live Super-Admin-configurable plan limits from MongoDB platform_config
    ('plan_limits'), merged cleanly over DEFAULT_PLAN_LIMITS.
    """
    now = time.monotonic()
    if _LIMITS_CACHE["data"] is not None and (now - _LIMITS_CACHE["ts"]) < 5.0:
        return {k: dict(v) for k, v in _LIMITS_CACHE["data"].items()}

    merged = {k: dict(v) for k, v in DEFAULT_PLAN_LIMITS.items()}
    try:
        if db is None:
            from app.database import get_db
            db = get_db()
        doc = db.platform_config.find_one({"key": "plan_limits"})
        stored = doc.get("value") if doc and isinstance(doc.get("value"), dict) else {}
        for tier_key, overrides in stored.items():
            norm = normalize_plan_name(tier_key)
            if norm in merged and isinstance(overrides, dict):
                merged[norm] = {**merged[norm], **overrides}
    except Exception:
        pass

    # Guard against inverted live pricing in platform_config (e.g. Silver > Gold)
    ok_prices, _ = validate_monotonic_plan_prices(merged)
    if not ok_prices:
        for tier_key in ("free", "bronze", "silver", "gold"):
            merged[tier_key]["priceRWF"] = DEFAULT_PLAN_LIMITS[tier_key]["priceRWF"]

    _LIMITS_CACHE["data"] = {k: dict(v) for k, v in merged.items()}
    _LIMITS_CACHE["ts"] = now
    return merged


def _is_super_admin(user_doc: dict | None) -> bool:
    if not user_doc:
        return False
    if bool(user_doc.get("isSuperAdmin")):
        return True
    email = (user_doc.get("email") or "").strip().lower()
    if not email:
        return False
    try:
        configured = current_app.config.get("SUPER_ADMIN_EMAILS") or [
            "mugishaleobeni0@gmail.com"
        ]
    except Exception:
        configured = ["mugishaleobeni0@gmail.com"]
    return email in {str(e).strip().lower() for e in configured}


def normalize_plan_name(raw: str | None) -> str:
    val = str(raw or "free").strip().lower()
    for key in PLAN_ORDER:
        if key in val:
            return key
    return "free"


def is_provisional_access_active(user_doc: dict | None) -> tuple[bool, str, str]:
    """
    Return (is_active, provisional_plan_key, expiry_iso) when a user has submitted payment proof
    and holds an active 24-hour provisional paid window awaiting Super Admin confirmation.
    """
    if not user_doc:
        return False, "free", ""
    prov_raw = str(user_doc.get("provisionalPlanTier") or "").strip()
    prov_exp = str(user_doc.get("provisionalExpiry") or "").strip()
    if not prov_raw or not prov_exp:
        return False, "free", ""
    prov_key = normalize_plan_name(prov_raw)
    if prov_key == "free":
        return False, "free", ""
    try:
        exp_dt = datetime.fromisoformat(prov_exp.replace("Z", "+00:00"))
        if exp_dt.tzinfo is None:
            exp_dt = exp_dt.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) <= exp_dt:
            return True, prov_key, prov_exp
    except Exception:
        pass
    return False, "free", ""


def get_effective_plan(user_doc: dict | None) -> tuple[str, bool]:
    """
    Returns (effective_plan_key, is_expired).
    - Super Admins always resolve to 'gold' (unlimited).
    - If an active 24-hour provisional paid window is present (payment proof submitted, awaiting
      Super Admin approval), temporarily grants that paid tier until provisionalExpiry (or rejection).
    - If subscriptionExpiry is in the past and plan != 'free', gracefully falls back to 'free'
      without deleting any user data, and sets is_expired=True.
    """
    if not user_doc:
        return "free", False
    if _is_super_admin(user_doc):
        return "gold", False

    raw_plan = user_doc.get("plan") or user_doc.get("planTier") or "Free"
    plan_key = normalize_plan_name(raw_plan)

    prov_active, prov_key, _ = is_provisional_access_active(user_doc)
    if prov_active:
        try:
            if PLAN_ORDER.index(prov_key) > PLAN_ORDER.index(plan_key):
                return prov_key, False
        except ValueError:
            return prov_key, False

    if plan_key == "free":
        return "free", False

    expiry_str = str(user_doc.get("subscriptionExpiry") or "").strip()
    if expiry_str:
        try:
            exp_date = datetime.fromisoformat(expiry_str.replace("Z", "+00:00"))
            if exp_date.tzinfo is None:
                exp_date = exp_date.replace(hour=23, minute=59, second=59, tzinfo=timezone.utc)
            if datetime.now(timezone.utc) > exp_date:
                return "free", True
        except Exception:
            pass

    return plan_key, False


def get_plan_limits(plan_key: str, db=None) -> dict:
    all_limits = get_all_plan_limits(db=db)
    return dict(all_limits.get(normalize_plan_name(plan_key), all_limits["free"]))


def get_user_paid_months_count(db, user_or_email) -> int:
    """
    Count how many paid subscription months this tenant has completed.
    Uses the maximum of user.paidMonthsCount and approved subscription_requests
    so month 1..N get the intro discount and month N+1 automatically reverts to full price.
    """
    if user_or_email is None:
        return 0
    if isinstance(user_or_email, dict):
        email = str(user_or_email.get("ownerScopeKey") or user_or_email.get("email") or "").strip().lower()
        stored_count = int(user_or_email.get("paidMonthsCount") or 0)
    else:
        email = str(user_or_email or "").strip().lower()
        stored_count = 0
        if db is not None and email:
            u = db.users.find_one({"email": email}, {"paidMonthsCount": 1})
            if isinstance(u, dict):
                stored_count = int(u.get("paidMonthsCount") or 0)

    approved_count = 0
    if db is not None and email:
        try:
            approved_count = int(
                db.subscription_requests.count_documents(
                    {"email": email, "status": "approved"}
                )
            )
        except Exception:
            approved_count = 0
    return max(0, stored_count, approved_count)


def compute_effective_plan_price(plan_limits: dict | None, paid_months_completed: int = 0) -> dict:
    """
    Compute the exact monthly amount a user pays for a plan given Super Admin's
    introductory discount configuration (default: first 3 months at 50% off, e.g. 5,000 -> 2,500 RWF).
    """
    cfg = plan_limits if isinstance(plan_limits, dict) else {}
    try:
        base_price = max(0.0, float(cfg.get("priceRWF") or 0.0))
    except (TypeError, ValueError):
        base_price = 0.0

    promo_enabled = bool(cfg.get("introPromoEnabled", False))
    try:
        promo_months = max(0, int(cfg.get("introPromoMonths") or 0))
    except (TypeError, ValueError):
        promo_months = 0
    try:
        discount_pct = min(95.0, max(0.0, float(cfg.get("introPromoDiscountPercent") or 0.0)))
    except (TypeError, ValueError):
        discount_pct = 0.0

    custom_raw = cfg.get("introPromoPriceRWF")
    custom_price = None
    if custom_raw is not None and str(custom_raw).strip() != "":
        try:
            cp = float(custom_raw)
            if 0.0 <= cp < base_price:
                custom_price = cp
        except (TypeError, ValueError):
            custom_price = None

    completed = max(0, int(paid_months_completed or 0))
    months_remaining = max(0, promo_months - completed) if promo_enabled else 0
    eligible = base_price > 0 and promo_enabled and promo_months > 0 and completed < promo_months

    if eligible:
        if custom_price is not None:
            effective = round(custom_price)
            effective_pct = round(((base_price - effective) / base_price) * 100.0, 1) if base_price > 0 else 0.0
        elif discount_pct > 0:
            effective = round(base_price * (1.0 - discount_pct / 100.0))
            effective_pct = discount_pct
        else:
            effective = round(base_price)
            effective_pct = 0.0
        promo_applied = effective < base_price
    else:
        effective = round(base_price)
        effective_pct = 0.0
        promo_applied = False

    return {
        "basePriceRWF": float(round(base_price)),
        "effectivePriceRWF": float(effective),
        "promoApplied": promo_applied,
        "promoEnabled": promo_enabled and promo_months > 0 and (custom_price is not None or discount_pct > 0),
        "promoMonths": promo_months,
        "promoMonthNumber": (completed + 1) if promo_applied else 0,
        "promoMonthsRemaining": months_remaining if promo_applied else 0,
        "promoDiscountPercent": float(effective_pct if promo_applied else discount_pct),
        "promoSavingsRWF": float(max(0.0, round(base_price) - effective)),
    }


def get_tenant_usage(db, owner_scope: str) -> dict:
    """Compute live usage counts for a business tenant."""
    scope = (owner_scope or "").strip().lower()
    if not scope or scope == "default":
        return {
            "branchesUsed": 1,
            "staffUsed": 0,
            "productsUsed": 0,
            "monthlySalesUsed": 0,
        }

    branches_used = max(1, db.branches.count_documents({"scopeKey": scope}))
    staff_used = db.users.count_documents({"ownerScopeKey": scope})

    product_buckets = ["Products", "Inventory", "FinishedGoods", "MenuItems", "Services", "HybridItems"]
    products_used = db.module_records.count_documents(
        {"scopeKey": scope, "bucket": {"$in": product_buckets}}
    )

    month_prefix = datetime.now(timezone.utc).strftime("%Y-%m")
    sale_buckets = ["Sales", "Jobs", "KitchenOrders", "MixedSales"]
    monthly_sales_used = db.module_records.count_documents(
        {
            "scopeKey": scope,
            "bucket": {"$in": sale_buckets},
            "$or": [
                {"date": {"$regex": f"^{month_prefix}"}},
                {"created_at": {"$regex": f"^{month_prefix}"}},
            ],
        }
    )

    return {
        "branchesUsed": branches_used,
        "staffUsed": staff_used,
        "productsUsed": products_used,
        "monthlySalesUsed": monthly_sales_used,
    }


def check_entitlement(
    db,
    owner_scope: str,
    feature_key: str,
    user_doc: dict | None = None,
) -> tuple[bool, dict | None]:
    """
    Check whether a tenant can use a boolean feature or create another resource
    under the live Super-Admin-configured PLAN_LIMITS.
    """
    scope = (owner_scope or "").strip().lower()
    owner_doc = user_doc
    if not owner_doc and scope and "@" in scope:
        owner_doc = db.users.find_one({"email": scope})
    if owner_doc and owner_doc.get("ownerScopeKey"):
        parent = db.users.find_one({"email": str(owner_doc["ownerScopeKey"]).strip().lower()})
        if parent:
            owner_doc = parent
            scope = str(parent.get("email") or scope).strip().lower()

    if _is_super_admin(owner_doc):
        return True, None

    eff_plan, is_expired = get_effective_plan(owner_doc)
    limits = get_plan_limits(eff_plan, db=db)
    req_tier = REQUIRED_TIER_FOR_FEATURE.get(feature_key, "Silver")

    if feature_key.startswith("allow"):
        if limits.get(feature_key, False):
            return True, None
        return False, {
            "code": "PLAN_LIMIT_REACHED",
            "feature": feature_key,
            "currentPlan": eff_plan.title(),
            "requiredPlan": req_tier,
            "subscriptionExpired": is_expired,
            "message": f"Upgrade to {req_tier} to unlock this feature (current plan: {eff_plan.title()}).",
        }

    limit_val = limits.get(feature_key)
    if limit_val is None:
        return True, None

    usage = get_tenant_usage(db, scope)
    used_map = {
        "maxBranches": usage["branchesUsed"],
        "maxStaff": usage["staffUsed"],
        "maxProducts": usage["productsUsed"],
        "maxMonthlySales": usage["monthlySalesUsed"],
    }
    used = used_map.get(feature_key, 0)
    if used < int(limit_val):
        return True, None

    next_tier = req_tier
    if feature_key == "maxBranches" and eff_plan == "silver":
        next_tier = "Gold"
    elif feature_key == "maxStaff" and eff_plan == "bronze":
        next_tier = "Silver"
    elif feature_key == "maxStaff" and eff_plan == "silver":
        next_tier = "Gold"
    elif feature_key == "maxProducts" and eff_plan == "bronze":
        next_tier = "Silver"

    labels = {
        "maxBranches": "branches",
        "maxStaff": "staff logins",
        "maxProducts": "catalog items",
        "maxMonthlySales": "monthly sales",
    }
    label = labels.get(feature_key, "items")
    return False, {
        "code": "PLAN_LIMIT_REACHED",
        "feature": feature_key,
        "currentPlan": eff_plan.title(),
        "requiredPlan": next_tier,
        "limit": int(limit_val),
        "used": int(used),
        "subscriptionExpired": is_expired,
        "message": f"You reached your {eff_plan.title()} plan limit of {limit_val} {label}. Upgrade to {next_tier} to continue.",
    }
