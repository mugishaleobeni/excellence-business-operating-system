"""
ExBOS Platinum / Diamond Referral Program Engine.

Handles:
1. Per-user unique generated Referral OTP / Code (EXB-XXXXXX).
2. Referral code validation with anti-self-referral guard.
3. Pending referral tracking on signup/upgrade request.
4. Atomic, idempotent paid-conversion crediting when Super Admin approves a paid plan.
5. Automatic progress calculation & Platinum unlock + WhatsApp/Dashboard notifications.
6. Super Admin referral leaderboard & reward delivery tracking.
"""

from __future__ import annotations

from datetime import datetime, timezone
import logging
import secrets
from typing import Any

from app.seed_defaults import DEFAULT_PLATINUM_PROGRAM

logger = logging.getLogger(__name__)


def normalize_referral_code(raw: str | None) -> str:
    cleaned = str(raw or "").strip().upper().replace(" ", "")
    if not cleaned:
        return ""
    if cleaned.isdigit() and len(cleaned) == 6:
        return f"EXB-{cleaned}"
    return cleaned


def _generate_candidate_code() -> str:
    digits = "".join(str(secrets.randbelow(10)) for _ in range(6))
    return f"EXB-{digits}"


def get_platinum_program_config(db) -> dict[str, Any]:
    base = dict(DEFAULT_PLATINUM_PROGRAM)
    base.setdefault("active", True)
    base.setdefault("requiredReferrals", 5)
    base.setdefault("rewardTitle", "Free Platinum Enterprise Access + Exclusive Partner Perks")
    base.setdefault("autoUpgradeOnTarget", True)
    if db is None:
        return base
    try:
        doc = db.platform_config.find_one({"key": "platinum_program"})
        if doc and isinstance(doc.get("value"), dict):
            return {**base, **doc["value"]}
    except Exception:
        pass
    return base


def ensure_user_referral_code(db, user_doc: dict | None) -> str:
    """
    Return the user's unique Referral OTP/Code (EXB-XXXXXX), generating and persisting one
    in MongoDB if the user doesn't have one yet.
    """
    if not isinstance(user_doc, dict):
        return ""
    existing = normalize_referral_code(user_doc.get("referralCode"))
    if existing:
        return existing

    email = str(user_doc.get("email") or "").strip().lower()
    if not email or db is None:
        return _generate_candidate_code()

    # Branch managers inherit their organization owner's referral code
    owner_scope = str(user_doc.get("ownerScopeKey") or "").strip().lower()
    if owner_scope and owner_scope != email:
        owner_doc = db.users.find_one({"email": owner_scope})
        if isinstance(owner_doc, dict):
            return ensure_user_referral_code(db, owner_doc)

    code = ""
    for _ in range(25):
        candidate = _generate_candidate_code()
        clash = db.users.find_one({"referralCode": candidate}, {"email": 1})
        if not clash:
            code = candidate
            break
    if not code:
        code = f"EXB-{int(datetime.now(timezone.utc).timestamp() * 1000) % 1000000:06d}"

    try:
        db.users.update_one(
            {"email": email},
            {"$set": {"referralCode": code}},
        )
    except Exception as exc:
        logger.warning("Could not persist referralCode for %s: %s", email, exc)
    user_doc["referralCode"] = code
    return code


def validate_referral_code(db, raw_code: str | None, exclude_email: str | None = None) -> dict[str, Any]:
    """
    Validate a referral OTP/Code. Blocks self-referral (same email or same ownerScopeKey).
    """
    code = normalize_referral_code(raw_code)
    if not code:
        return {"valid": False, "error": "Referral code is empty."}
    if db is None:
        return {"valid": False, "error": "Database unavailable."}

    referrer = db.users.find_one({"referralCode": code})
    if not isinstance(referrer, dict):
        return {"valid": False, "error": "Invalid referral code. Please check with the business who invited you."}

    ref_email = str(referrer.get("email") or "").strip().lower()
    excl = str(exclude_email or "").strip().lower()
    if excl and (ref_email == excl or str(referrer.get("ownerScopeKey") or "").strip().lower() == excl):
        return {"valid": False, "error": "You cannot use your own referral code."}

    return {
        "valid": True,
        "code": code,
        "referrerEmail": ref_email,
        "referrerName": referrer.get("fullName") or referrer.get("name") or ref_email,
        "referrerBusinessName": referrer.get("businessName") or referrer.get("fullName") or "ExBOS Partner",
    }


def record_pending_referral(
    db,
    referrer_email: str,
    referrer_code: str,
    referred_email: str,
    referred_name: str = "",
    referred_business_name: str = "",
    requested_plan: str = "Free",
) -> dict[str, Any] | None:
    """
    Record a pending referral when a new user signs up or submits an upgrade using a Referral OTP.
    Does NOT increment verified progress until a paid plan is approved by Super Admin.
    """
    if db is None:
        return None
    ref_email = str(referrer_email or "").strip().lower()
    new_email = str(referred_email or "").strip().lower()
    code = normalize_referral_code(referrer_code)
    if not ref_email or not new_email or not code or ref_email == new_email:
        return None

    now_iso = datetime.now(timezone.utc).isoformat()
    existing = db.referrals.find_one({"referredEmail": new_email})
    if isinstance(existing, dict):
        # Never overwrite an already-verified referral
        if existing.get("status") == "verified_paid":
            return existing
        db.referrals.update_one(
            {"referredEmail": new_email},
            {
                "$set": {
                    "referrerEmail": ref_email,
                    "referralCode": code,
                    "referredName": referred_name or existing.get("referredName") or new_email,
                    "referredBusinessName": referred_business_name or existing.get("referredBusinessName") or "ExBOS Business",
                    "requestedPlan": requested_plan or existing.get("requestedPlan") or "Free",
                    "updatedAt": now_iso,
                }
            },
        )
        return db.referrals.find_one({"referredEmail": new_email})

    doc = {
        "id": f"REF-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "referrerEmail": ref_email,
        "referralCode": code,
        "referredEmail": new_email,
        "referredName": referred_name or new_email,
        "referredBusinessName": referred_business_name or "ExBOS Business",
        "requestedPlan": requested_plan or "Free",
        "status": "pending_payment",
        "paidPlan": "",
        "paidAmountRWF": 0.0,
        "subscriptionRequestId": "",
        "createdAt": now_iso,
        "creditedAt": "",
        "updatedAt": now_iso,
    }
    db.referrals.insert_one(dict(doc))
    db.users.update_one(
        {"email": new_email},
        {
            "$set": {
                "referredByCode": code,
                "referredByEmail": ref_email,
            }
        },
    )
    return doc


def credit_verified_referral(
    db,
    referred_email: str,
    paid_plan: str,
    amount_rwf: float,
    req_id: str = "",
) -> dict[str, Any]:
    """
    Idempotently credit the referrer when a referred business's paid subscription is approved.
    - Guarantees each referred business only counts ONCE (month 2+ renewals never double-count).
    - Updates referrer's verifiedReferralsCount and checks Super Admin's requiredReferrals target.
    - Unlocks Platinum status (and auto-upgrades if autoUpgradeOnTarget is True) + sends notifications.
    """
    if db is None:
        return {"credited": False}
    new_email = str(referred_email or "").strip().lower()
    if not new_email or float(amount_rwf or 0) <= 0:
        return {"credited": False}

    program = get_platinum_program_config(db)
    if not bool(program.get("active", True)):
        return {"credited": False, "reason": "program_inactive"}

    referred_user = db.users.find_one({"email": new_email}) or {}
    if bool(referred_user.get("referralCredited")):
        return {"credited": False, "reason": "already_credited"}

    ref_record = db.referrals.find_one({"referredEmail": new_email})
    referrer_email = ""
    referral_code = ""
    if isinstance(ref_record, dict):
        if ref_record.get("status") == "verified_paid":
            return {"credited": False, "reason": "already_credited"}
        referrer_email = str(ref_record.get("referrerEmail") or "").strip().lower()
        referral_code = normalize_referral_code(ref_record.get("referralCode"))
    else:
        referrer_email = str(referred_user.get("referredByEmail") or "").strip().lower()
        referral_code = normalize_referral_code(referred_user.get("referredByCode"))
        if not referrer_email and referral_code:
            val = validate_referral_code(db, referral_code, exclude_email=new_email)
            if val.get("valid"):
                referrer_email = val["referrerEmail"]

    if not referrer_email or referrer_email == new_email:
        return {"credited": False, "reason": "no_referrer"}

    referrer_doc = db.users.find_one({"email": referrer_email})
    if not isinstance(referrer_doc, dict):
        return {"credited": False, "reason": "referrer_not_found"}

    now_iso = datetime.now(timezone.utc).isoformat()
    if isinstance(ref_record, dict):
        db.referrals.update_one(
            {"referredEmail": new_email},
            {
                "$set": {
                    "status": "verified_paid",
                    "paidPlan": str(paid_plan or "").title(),
                    "paidAmountRWF": float(amount_rwf or 0),
                    "subscriptionRequestId": str(req_id or ""),
                    "creditedAt": now_iso,
                    "updatedAt": now_iso,
                }
            },
        )
    else:
        db.referrals.insert_one(
            {
                "id": f"REF-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
                "referrerEmail": referrer_email,
                "referralCode": referral_code or ensure_user_referral_code(db, referrer_doc),
                "referredEmail": new_email,
                "referredName": referred_user.get("fullName") or new_email,
                "referredBusinessName": referred_user.get("businessName") or "ExBOS Business",
                "requestedPlan": str(paid_plan or "").title(),
                "status": "verified_paid",
                "paidPlan": str(paid_plan or "").title(),
                "paidAmountRWF": float(amount_rwf or 0),
                "subscriptionRequestId": str(req_id or ""),
                "createdAt": now_iso,
                "creditedAt": now_iso,
                "updatedAt": now_iso,
            }
        )

    # Mark referred user as credited so renewals never double-count
    db.users.update_one(
        {"email": new_email},
        {"$set": {"referralCredited": True, "referralCreditedAt": now_iso}},
    )

    verified_count = int(
        db.referrals.count_documents({"referrerEmail": referrer_email, "status": "verified_paid"})
    )
    required = max(1, int(program.get("requiredReferrals") or 5))
    already_unlocked = bool(referrer_doc.get("platinumUnlocked"))
    newly_unlocked = verified_count >= required and not already_unlocked

    referrer_updates: dict[str, Any] = {
        "verifiedReferralsCount": verified_count,
        "updated_at": now_iso,
    }
    if newly_unlocked:
        referrer_updates["platinumUnlocked"] = True
        referrer_updates["platinumUnlockedAt"] = now_iso
        if bool(program.get("autoUpgradeOnTarget", True)):
            referrer_updates["plan"] = "Platinum"
            referrer_updates["planTier"] = "Platinum"
            referrer_updates["billingType"] = "Partner"
            referrer_updates["subscriptionStatus"] = "Active"

    db.users.update_one({"email": referrer_email}, {"$set": referrer_updates})

    if newly_unlocked and bool(program.get("autoUpgradeOnTarget", True)):
        db.businesses.update_one(
            {"email": referrer_email},
            {"$set": {"plan": "Platinum", "status": "Active", "updated_at": now_iso}},
        )

    # Dashboard owner notification for the referrer
    try:
        ref_biz_label = referred_user.get("businessName") or new_email
        notif_title = (
            "Platinum Partner Status Unlocked!"
            if newly_unlocked
            else f"Verified Referral Progress ({verified_count}/{required})"
        )
        notif_msg = (
            f"Congratulations! {ref_biz_label} completed a paid subscription using your Referral OTP. "
            f"You reached {verified_count}/{required} verified paid referrals and unlocked: {program.get('rewardTitle', 'Platinum Partner')}."
            if newly_unlocked
            else f"{ref_biz_label} paid for {str(paid_plan or '').title()} using your Referral OTP. "
            f"Your Platinum progress is now {verified_count}/{required}."
        )
        db.owner_notifications.insert_one(
            {
                "id": f"NOTIF-REF-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
                "scopeKey": referrer_email,
                "type": "platinum_unlocked" if newly_unlocked else "referral_verified",
                "title": notif_title,
                "message": notif_msg,
                "read": False,
                "createdAt": now_iso,
            }
        )
    except Exception:
        pass

    # WhatsApp notification to referrer (best-effort)
    try:
        ref_phone = str(referrer_doc.get("phone") or "").strip()
        if ref_phone:
            from app.services.whatsapp_client import send_whatsapp_message

            ref_biz_label = referred_user.get("businessName") or new_email
            if newly_unlocked:
                msg = (
                    "*EXCELLENCE BOS — PLATINUM PARTNER UNLOCKED*\n"
                    "--------------------------------\n"
                    f"Congratulations *{referrer_doc.get('businessName') or referrer_email}*!\n"
                    f"*{ref_biz_label}* completed their paid subscription using your Referral OTP.\n"
                    f"Progress: *{verified_count} / {required} Verified Paid Businesses*\n"
                    f"Reward: *{program.get('rewardTitle', 'Platinum Partner')}*\n"
                    "--------------------------------\n"
                    "Thank you for growing the ExBOS community."
                )
            else:
                remaining = max(0, required - verified_count)
                msg = (
                    "*EXCELLENCE BOS — REFERRAL PROGRESS UPDATED*\n"
                    "--------------------------------\n"
                    f"*{ref_biz_label}* completed a paid subscription using your Referral OTP.\n"
                    f"Verified Progress: *{verified_count} / {required}*\n"
                    f"Remaining to Platinum: *{remaining}* more paid business(es).\n"
                    "--------------------------------"
                )
            send_whatsapp_message(ref_phone, msg)
    except Exception:
        pass

    return {
        "credited": True,
        "referrerEmail": referrer_email,
        "verifiedCount": verified_count,
        "requiredReferrals": required,
        "newlyUnlocked": newly_unlocked,
        "platinumUnlocked": verified_count >= required or already_unlocked,
    }


def get_user_referral_summary(db, owner_scope: str) -> dict[str, Any]:
    email = str(owner_scope or "").strip().lower()
    program = get_platinum_program_config(db)
    required = max(1, int(program.get("requiredReferrals") or 5))

    user_doc = db.users.find_one({"email": email}) if (db is not None and email) else None
    code = ensure_user_referral_code(db, user_doc) if isinstance(user_doc, dict) else ""

    records = []
    if db is not None and email:
        records = list(
            db.referrals.find({"referrerEmail": email}, {"_id": 0})
            .sort("createdAt", -1)
            .limit(100)
        )

    verified_count = sum(1 for r in records if r.get("status") == "verified_paid")
    pending_count = sum(1 for r in records if r.get("status") != "verified_paid")
    progress_pct = min(100, round((verified_count / required) * 100)) if required > 0 else 0
    unlocked = bool((user_doc or {}).get("platinumUnlocked")) or verified_count >= required

    return {
        "referralCode": code,
        "shareUrl": f"https://exbos.pages.dev/register?ref={code}" if code else "",
        "active": bool(program.get("active", True)),
        "programName": program.get("name") or "Platinum Partner Program",
        "rewardTitle": program.get("rewardTitle") or "Free Platinum Enterprise Access",
        "autoUpgradeOnTarget": bool(program.get("autoUpgradeOnTarget", True)),
        "requiredReferrals": required,
        "verifiedCount": verified_count,
        "pendingCount": pending_count,
        "remainingCount": max(0, required - verified_count),
        "progressPercent": progress_pct,
        "platinumUnlocked": unlocked,
        "platinumUnlockedAt": (user_doc or {}).get("platinumUnlockedAt") or "",
        "rewardDelivered": bool((user_doc or {}).get("platinumRewardDelivered")),
        "referredByCode": (user_doc or {}).get("referredByCode") or "",
        "referralCredited": bool((user_doc or {}).get("referralCredited")),
        "referrals": records,
    }


def get_referral_leaderboard(db) -> list[dict[str, Any]]:
    if db is None:
        return []
    program = get_platinum_program_config(db)
    required = max(1, int(program.get("requiredReferrals") or 5))

    all_refs = list(db.referrals.find({}, {"_id": 0}))
    by_referrer: dict[str, dict[str, Any]] = {}
    for r in all_refs:
        remail = str(r.get("referrerEmail") or "").strip().lower()
        if not remail:
            continue
        bucket = by_referrer.setdefault(
            remail,
            {
                "referrerEmail": remail,
                "referralCode": r.get("referralCode") or "",
                "verifiedCount": 0,
                "pendingCount": 0,
                "totalPaidVolumeRWF": 0.0,
            },
        )
        if r.get("status") == "verified_paid":
            bucket["verifiedCount"] += 1
            bucket["totalPaidVolumeRWF"] += float(r.get("paidAmountRWF") or 0)
        else:
            bucket["pendingCount"] += 1

    rows = []
    for remail, stats in by_referrer.items():
        u = db.users.find_one({"email": remail}) or {}
        code = stats["referralCode"] or ensure_user_referral_code(db, u)
        verified = stats["verifiedCount"]
        rows.append(
            {
                "email": remail,
                "fullName": u.get("fullName") or u.get("name") or remail,
                "businessName": u.get("businessName") or "ExBOS Business",
                "referralCode": code,
                "verifiedCount": verified,
                "pendingCount": stats["pendingCount"],
                "requiredReferrals": required,
                "progressPercent": min(100, round((verified / required) * 100)) if required > 0 else 0,
                "totalPaidVolumeRWF": round(stats["totalPaidVolumeRWF"]),
                "platinumUnlocked": bool(u.get("platinumUnlocked")) or verified >= required,
                "platinumUnlockedAt": u.get("platinumUnlockedAt") or "",
                "rewardDelivered": bool(u.get("platinumRewardDelivered")),
                "rewardDeliveredAt": u.get("platinumRewardDeliveredAt") or "",
            }
        )

    rows.sort(key=lambda x: (-x["verifiedCount"], -x["pendingCount"], x["businessName"]))
    return rows
