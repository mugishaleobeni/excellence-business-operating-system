import logging
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
from flask import Blueprint, request
from flask_jwt_extended import (
    create_access_token,
    create_refresh_token,
    get_jwt_identity,
    set_access_cookies,
    set_refresh_cookies,
    verify_jwt_in_request,
)

from app.database import get_db
from app.utils.mailer import send_gmail_email
from app.utils.email_templates import render_exbos_email
from app.utils.responses import error_response, success_response
from app.utils.security import hash_password, verify_password

logger = logging.getLogger(__name__)
branches_bp = Blueprint("branches", __name__, url_prefix="/api/v1/branches")


def _default_branch_permissions(is_main: bool = False) -> dict:
    if is_main:
        return {
            "canDeleteRecords": True,
            "canEditPrices": True,
            "canViewProfitReports": True,
            "canAddInventory": True,
            "canEditProducts": True,
            "canDeleteProducts": True,
            "canRecordExpenses": True,
            "maxExpenseLimitRWF": 0,
        }
    return {
        "canDeleteRecords": False,
        "canEditPrices": False,
        "canViewProfitReports": False,
        "canAddInventory": True,
        "canEditProducts": False,
        "canDeleteProducts": False,
        "canRecordExpenses": True,
        "maxExpenseLimitRWF": 0,
    }


def _normalize_branch_doc(b: dict) -> dict:
    out = dict(b)
    out.pop("_id", None)
    pin_hash = out.pop("ownerSwitchPinHash", None)
    is_main = bool(out.get("isMain") or out.get("id") == "main")
    out["isMain"] = is_main
    out["status"] = out.get("status") or "Active"
    if "requirePinForMainSwitch" not in out:
        out["requirePinForMainSwitch"] = True
    out["hasOwnerPin"] = bool(pin_hash)
    base_perms = _default_branch_permissions(is_main)
    existing_perms = out.get("permissions") if isinstance(out.get("permissions"), dict) else {}
    merged_perms = {**base_perms, **existing_perms}
    out["permissions"] = merged_perms
    return out


def _is_branch_manager(user_doc: dict | None) -> bool:
    if not user_doc:
        return False
    role = str(user_doc.get("role") or "").strip().lower()
    assigned = str(user_doc.get("assignedBranchId") or "").strip()
    owner_scope = str(user_doc.get("ownerScopeKey") or "").strip().lower()
    user_email = str(user_doc.get("email") or "").strip().lower()
    is_sub_staff = bool(owner_scope and user_email and owner_scope != user_email)
    return (
        role in ("branch manager", "branch_manager")
        or (bool(assigned) and assigned != "main")
        or is_sub_staff
    )


def _resolve_scope_and_user(db):
    email = ""
    try:
        verify_jwt_in_request(optional=True)
        ident = get_jwt_identity()
        if isinstance(ident, str) and ident.strip():
            email = ident.strip().lower()
    except Exception:
        pass

    if not email:
        arg_scope = (request.args.get("scopeKey") or "").strip().lower()
        if arg_scope and arg_scope != "default":
            email = arg_scope

    user_doc = None
    if email:
        user_doc = db.users.find_one({"email": email}, {"_id": 0})

    if not user_doc:
        snap = db.platform_config.find_one({"key": "active_user_snapshot"})
        if snap and isinstance(snap.get("value"), dict):
            snap_email = (snap["value"].get("email") or "").strip().lower()
            if snap_email:
                user_doc = db.users.find_one({"email": snap_email}, {"_id": 0})
                email = snap_email

    if not user_doc:
        user_doc = db.users.find_one({}, {"_id": 0}, sort=[("created_at", -1)])
        if user_doc:
            email = (user_doc.get("email") or "").strip().lower()

    scope_key = (user_doc.get("ownerScopeKey") or email or "default").strip().lower() if user_doc else (email or "default")
    return scope_key, user_doc


def _ensure_main_branch(db, scope_key: str, user_doc: dict | None):
    arch_id = (user_doc or {}).get("architectureId") or "buy-and-sell"
    biz_name = (user_doc or {}).get("businessName") or (user_doc or {}).get("name") or "Main HQ"
    loc = (user_doc or {}).get("location") or "Headquarters"
    now_iso = datetime.now(timezone.utc).isoformat()

    existing = db.branches.find_one({"scopeKey": scope_key, "id": "main"}, {"_id": 0})
    if not existing:
        main_doc = {
            "id": "main",
            "scopeKey": scope_key,
            "name": f"{biz_name} (Main HQ)",
            "location": loc,
            "architectureId": arch_id,
            "isMain": True,
            "status": "Active",
            "requirePinForMainSwitch": True,
            "permissions": _default_branch_permissions(is_main=True),
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        db.branches.insert_one(dict(main_doc))
        return _normalize_branch_doc(main_doc)
    return _normalize_branch_doc(existing)


def _safe_update_many(collection, filt: dict, update_doc: dict):
    """Update matching docs on MongoDB or _InMemoryCollection fallback."""
    if hasattr(collection, "update_many"):
        return collection.update_many(filt, update_doc)
    for doc in list(collection.find(filt)):
        if "_id" in doc:
            collection.update_one({"_id": doc["_id"]}, update_doc)
        else:
            collection.update_one(filt, update_doc)


def _safe_delete_many(collection, filt: dict):
    """Delete matching docs on MongoDB or _InMemoryCollection fallback."""
    if hasattr(collection, "delete_many"):
        return collection.delete_many(filt)
    for doc in list(collection.find(filt)):
        if "_id" in doc:
            collection.delete_one({"_id": doc["_id"]})
        else:
            collection.delete_one(filt)


def _find_branch_manager_user(db, scope_key: str, branch_id: str, branch_doc: dict | None = None):
    """Locate the db.users record for a branch's assigned Branch Manager (never returning the owner)."""
    scope_lower = str(scope_key or "").strip().lower()
    user_doc = db.users.find_one(
        {
            "ownerScopeKey": scope_lower,
            "assignedBranchId": branch_id,
            "email": {"$ne": scope_lower},
        }
    )
    if user_doc:
        return user_doc
    mgr_meta = (branch_doc or {}).get("manager")
    if isinstance(mgr_meta, dict):
        mgr_email = str(mgr_meta.get("email") or "").strip().lower()
        if mgr_email and mgr_email != scope_lower:
            return db.users.find_one({"email": mgr_email, "ownerScopeKey": scope_lower})
    return None


def _sync_branch_manager_status(db, scope_key: str, branch_doc: dict) -> dict:
    """Enrich a normalized branch dict with the manager's live accountStatus from db.users."""
    mgr = branch_doc.get("manager")
    if not isinstance(mgr, dict):
        return branch_doc
    mgr_user = _find_branch_manager_user(db, scope_key, branch_doc.get("id", ""), branch_doc)
    enriched = dict(mgr)
    if mgr_user:
        acct_status = str(mgr_user.get("accountStatus") or "Active").strip()
        enriched["accountStatus"] = acct_status
        enriched["hasAccount"] = True
        if acct_status.lower() == "suspended":
            enriched["status"] = "Deactivated"
        elif enriched.get("status") != "Pending Setup":
            enriched["status"] = "Active"
        if mgr_user.get("name") and not enriched.get("name"):
            enriched["name"] = mgr_user["name"]
        if mgr_user.get("email") and not enriched.get("email"):
            enriched["email"] = mgr_user["email"]
        if mgr_user.get("phone") and not enriched.get("phone"):
            enriched["phone"] = mgr_user["phone"]
    else:
        enriched["hasAccount"] = False
    branch_doc["manager"] = enriched
    return branch_doc


@branches_bp.route("", methods=["GET"])
@branches_bp.route("/", methods=["GET"])
def list_branches():
    """Return branches for the authenticated user. Branch Managers only see their assigned branch (Main HQ blocked)."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    _ensure_main_branch(db, scope_key, user_doc)

    raw_items = list(db.branches.find({"scopeKey": scope_key}, {"_id": 0}).sort("createdAt", 1))
    items = [_sync_branch_manager_status(db, scope_key, _normalize_branch_doc(b)) for b in raw_items]
    # Always keep Main HQ first
    items.sort(key=lambda b: (0 if b.get("isMain") or b.get("id") == "main" else 1, b.get("createdAt", "")))

    if _is_branch_manager(user_doc):
        assigned_id = str((user_doc or {}).get("assignedBranchId") or "").strip()
        if assigned_id:
            items = [b for b in items if b.get("id") == assigned_id]

    return success_response(
        data={"branches": items},
        extra={"branches": items},
        message="Branches loaded.",
    )


@branches_bp.route("", methods=["POST"])
@branches_bp.route("/", methods=["POST"])
def create_branch():
    """Create a new branch with strict sub-branch isolation defaults."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response("Only the Business Owner at Main HQ can create new branches.", status_code=403)
    _ensure_main_branch(db, scope_key, user_doc)

    from app.utils.entitlements import check_entitlement
    allowed, limit_err = check_entitlement(db, scope_key, "maxBranches", user_doc)
    if not allowed:
        return error_response(
            error=limit_err["message"],
            details=limit_err,
            status_code=402,
        )

    payload = request.get_json(silent=True) or {}
    name = (payload.get("name") or "").strip()
    if not name:
        return error_response("Branch name is required.", status_code=400)

    arch_id = payload.get("architectureId") or (user_doc or {}).get("architectureId") or "buy-and-sell"
    location = (payload.get("location") or "").strip() or "Rwanda"
    now_iso = datetime.now(timezone.utc).isoformat()
    slug = "".join(ch if ch.isalnum() else "-" for ch in name.lower()).strip("-")[:20] or "branch"
    branch_id = f"br-{slug}-{int(time.time() * 1000) % 10000}"

    default_perms = _default_branch_permissions(is_main=False)
    incoming_perms = payload.get("permissions") if isinstance(payload.get("permissions"), dict) else {}
    merged_perms = {**default_perms, **incoming_perms}

    branch_doc = {
        "id": branch_id,
        "scopeKey": scope_key,
        "name": name,
        "location": location,
        "architectureId": arch_id,
        "isMain": False,
        "status": str(payload.get("status") or "Active"),
        "requirePinForMainSwitch": bool(payload.get("requirePinForMainSwitch", True)),
        "permissions": merged_perms,
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    owner_pin = str(payload.get("ownerPin") or "").strip()
    if owner_pin:
        branch_doc["ownerSwitchPinHash"] = hash_password(owner_pin)

    db.branches.insert_one(dict(branch_doc))
    clean_branch = _normalize_branch_doc(branch_doc)
    return success_response(
        data={"branch": clean_branch},
        extra={"branch": clean_branch},
        message=f"Branch '{name}' created with isolated access controls.",
        status_code=201,
    )


@branches_bp.route("/<branch_id>", methods=["PATCH"])
def update_branch(branch_id: str):
    """Edit an existing branch's name, location, status, Main HQ lock, or permissions."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response("Only the Business Owner can modify branch settings or permissions.", status_code=403)
    _ensure_main_branch(db, scope_key, user_doc)

    existing = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not existing:
        return error_response("Branch not found.", status_code=404)

    payload = request.get_json(silent=True) or {}
    updates = {"updatedAt": datetime.now(timezone.utc).isoformat()}
    if "name" in payload:
        name = str(payload.get("name") or "").strip()
        if not name:
            return error_response("Branch name cannot be empty.", status_code=400)
        updates["name"] = name
    if "location" in payload:
        updates["location"] = str(payload.get("location") or "").strip() or "Rwanda"
    if "architectureId" in payload and not existing.get("isMain") and branch_id != "main":
        arch_id = str(payload.get("architectureId") or "").strip()
        if arch_id:
            updates["architectureId"] = arch_id
    if "status" in payload and branch_id != "main":
        st = str(payload.get("status") or "Active").strip()
        if st in ("Active", "Frozen"):
            updates["status"] = st
    if "requirePinForMainSwitch" in payload:
        updates["requirePinForMainSwitch"] = bool(payload.get("requirePinForMainSwitch"))
    if "ownerPin" in payload:
        raw_pin = str(payload.get("ownerPin") or "").strip()
        if raw_pin:
            updates["ownerSwitchPinHash"] = hash_password(raw_pin)
    if "permissions" in payload and isinstance(payload.get("permissions"), dict):
        is_main = bool(existing.get("isMain") or branch_id == "main")
        cur_perms = {**_default_branch_permissions(is_main), **(existing.get("permissions") or {})}
        for k in (
            "canDeleteRecords",
            "canEditPrices",
            "canViewProfitReports",
            "canAddInventory",
            "canEditProducts",
            "canDeleteProducts",
            "canRecordExpenses",
        ):
            if k in payload["permissions"]:
                cur_perms[k] = bool(payload["permissions"][k])
        if "maxExpenseLimitRWF" in payload["permissions"]:
            try:
                cur_perms["maxExpenseLimitRWF"] = max(0.0, float(payload["permissions"]["maxExpenseLimitRWF"] or 0))
            except Exception:
                pass
        updates["permissions"] = cur_perms

    db.branches.update_one({"scopeKey": scope_key, "id": branch_id}, {"$set": updates})
    updated = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    clean_updated = _normalize_branch_doc(updated)
    return success_response(
        data={"branch": clean_updated},
        extra={"branch": clean_updated},
        message="Branch settings & permissions updated.",
    )


@branches_bp.route("/<branch_id>/assign-manager", methods=["POST"])
def assign_branch_manager(branch_id: str):
    """
    Create or update a Branch Manager account with a password, assign them to this branch,
    and send them a direct dashboard login link via email (and WhatsApp if phone is provided).
    """
    db = get_db()
    scope_key, owner_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(owner_doc):
        return error_response("Only the Business Owner can assign branch managers.", status_code=403)
    _ensure_main_branch(db, scope_key, owner_doc)

    branch_doc = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not branch_doc:
        return error_response("Branch not found.", status_code=404)

    payload = request.get_json(silent=True) or {}
    manager_name = str(payload.get("name") or "").strip()
    manager_email = str(payload.get("email") or "").strip().lower()
    manager_phone = str(payload.get("phone") or "").strip()
    password = str(payload.get("password") or "")
    frontend_origin = str(payload.get("frontendOrigin") or "https://exbos.pages.dev").strip().rstrip("/")

    if not manager_name:
        return error_response("Manager full name is required.", status_code=400)
    if not manager_email or "@" not in manager_email:
        return error_response("A valid manager email address is required.", status_code=400)

    existing_user = db.users.find_one({"email": manager_email})
    if existing_user and existing_user.get("ownerScopeKey") not in (None, "", scope_key):
        return error_response("This email belongs to another independent ExBOS account.", status_code=409)
    if not existing_user and len(password) < 6:
        return error_response("Password must be at least 6 characters for a new manager account.", status_code=400)
    if password and len(password) < 6:
        return error_response("Password must be at least 6 characters.", status_code=400)

    now_iso = datetime.now(timezone.utc).isoformat()
    branch_arch = branch_doc.get("architectureId") or (owner_doc or {}).get("architectureId") or "buy-and-sell"
    biz_name = (owner_doc or {}).get("businessName") or branch_doc.get("name") or "ExBOS Business"

    user_updates = {
        "name": manager_name,
        "email": manager_email,
        "phone": manager_phone or (existing_user or {}).get("phone", ""),
        "role": "Branch Manager",
        "ownerScopeKey": scope_key,
        "assignedBranchId": branch_id,
        "assignedBranchName": branch_doc.get("name", ""),
        "businessName": biz_name,
        "architectureId": branch_arch,
        "enabledActivities": (owner_doc or {}).get("enabledActivities") or [branch_arch],
        "plan": (owner_doc or {}).get("plan") or "Starter",
        "location": branch_doc.get("location") or (owner_doc or {}).get("location") or "Rwanda",
        "emailVerified": True,
        "updated_at": now_iso,
    }
    if password:
        user_updates["password_hash"] = hash_password(password)

    if existing_user:
        db.users.update_one({"_id": existing_user["_id"]}, {"$set": user_updates})
    else:
        user_updates["created_at"] = now_iso
        db.users.insert_one(user_updates)

    manager_meta = {
        "name": manager_name,
        "email": manager_email,
        "phone": manager_phone,
        "assignedAt": now_iso,
    }
    db.branches.update_one(
        {"scopeKey": scope_key, "id": branch_id},
        {"$set": {"manager": manager_meta, "updatedAt": now_iso}},
    )
    updated_branch = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})

    login_link = f"{frontend_origin}/login?email={quote(manager_email)}&branch={quote(branch_id)}"
    branch_name = branch_doc.get("name", "Branch")

    branch_details = [
        ("Business", biz_name),
        ("Assigned Branch", branch_name),
        ("Role", "Branch Manager"),
        ("Login Email", manager_email),
    ]
    if password:
        branch_details.append(
            (
                "Password",
                f'<code style="background:#EEF4FB;border:1px solid #BFDBFE;padding:3px 8px;border-radius:6px;color:#0A2786;font-family:monospace;">{password}</code>',
            )
        )

    email_html = render_exbos_email(
        category="Branch Access",
        title=f"Branch Manager Access — {branch_name}",
        greeting=f"Hello <strong>{manager_name}</strong>,",
        intro_html=f"You have been assigned as the <strong>Branch Manager</strong> for <strong>{branch_name}</strong> ({biz_name}). Sign in using the credentials below to record sales, purchases, expenses, and inventory for your branch.",
        details=branch_details,
        primary_cta=("Open Branch Dashboard", login_link),
        footer_note=f"Your access is scoped directly to {branch_name} under Main HQ supervision.",
        fallback_link=login_link,
    )
    email_text = (
        f"Hello {manager_name}, you have been assigned as Branch Manager for {branch_name} ({biz_name}). "
        f"Login at: {login_link} with email {manager_email}"
        f"{f' and password {password}' if password else ''}."
    )
    email_sent = send_gmail_email(
        to_email=manager_email,
        subject=f"ExBOS Branch Manager Invite — {branch_name}",
        html_body=email_html,
        text_body=email_text,
    )

    whatsapp_sent = False
    if manager_phone:
        try:
            from app.routes.whatsapp import _send_whatsapp_message
            wa_msg = (
                f"Hello {manager_name}, you are now Branch Manager for *{branch_name}* ({biz_name}).\n"
                f"Email: {manager_email}\n"
                f"{f'Password: {password}' + chr(10) if password else ''}"
                f"Dashboard Link: {login_link}"
            )
            whatsapp_sent = bool(_send_whatsapp_message(db, scope_key, manager_phone, wa_msg))
        except Exception as exc:
            logger.debug("Optional WhatsApp invite skipped: %s", exc)

    result_payload = {
        "branch": _sync_branch_manager_status(db, scope_key, _normalize_branch_doc(updated_branch)) if updated_branch else None,
        "manager": manager_meta,
        "loginLink": login_link,
        "emailSent": email_sent,
        "whatsappSent": whatsapp_sent,
    }
    return success_response(
        data=result_payload,
        extra=result_payload,
        message=f"Branch Manager '{manager_name}' assigned to '{branch_name}'.",
        status_code=200,
    )


@branches_bp.route("/<branch_id>/manager", methods=["PUT"])
def update_branch_manager(branch_id: str):
    """
    Business Owner only: Edit an existing Branch Manager's name, email, phone,
    and optional new password. Updates both db.users and db.branches.manager.
    """
    db = get_db()
    scope_key, owner_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(owner_doc):
        return error_response("Only the Business Owner can edit branch managers.", status_code=403)
    _ensure_main_branch(db, scope_key, owner_doc)

    branch_doc = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not branch_doc:
        return error_response("Branch not found.", status_code=404)

    existing_meta = branch_doc.get("manager") if isinstance(branch_doc.get("manager"), dict) else None
    mgr_user = _find_branch_manager_user(db, scope_key, branch_id, branch_doc)
    if not existing_meta and not mgr_user:
        return error_response("No branch manager is currently assigned to this branch.", status_code=404)

    payload = request.get_json(silent=True) or {}
    new_name = str(payload.get("name") if "name" in payload else (existing_meta or {}).get("name") or (mgr_user or {}).get("name") or "").strip()
    new_email = str(payload.get("email") if "email" in payload else (existing_meta or {}).get("email") or (mgr_user or {}).get("email") or "").strip().lower()
    new_phone = str(payload.get("phone") if "phone" in payload else (existing_meta or {}).get("phone") or (mgr_user or {}).get("phone") or "").strip()
    new_password = str(payload.get("password") or "")

    if not new_name:
        return error_response("Manager full name cannot be empty.", status_code=400)
    if mgr_user and (not new_email or "@" not in new_email):
        return error_response("A valid manager email address is required.", status_code=400)
    if new_email and new_email == scope_key:
        return error_response("Branch manager email cannot be the same as the Business Owner email.", status_code=400)
    if new_password and len(new_password) < 6:
        return error_response("New password must be at least 6 characters.", status_code=400)

    # Check email uniqueness if email is changing
    if new_email:
        current_email = str((mgr_user or {}).get("email") or (existing_meta or {}).get("email") or "").strip().lower()
        if new_email != current_email:
            collision = db.users.find_one({"email": new_email})
            if collision and (not mgr_user or collision.get("_id") != mgr_user.get("_id")):
                return error_response("This email address is already used by another ExBOS account.", status_code=409)

    now_iso = datetime.now(timezone.utc).isoformat()
    if mgr_user:
        user_updates = {
            "name": new_name,
            "email": new_email,
            "phone": new_phone,
            "assignedBranchName": branch_doc.get("name", ""),
            "updated_at": now_iso,
        }
        if new_password:
            user_updates["password_hash"] = hash_password(new_password)
        db.users.update_one({"_id": mgr_user["_id"]}, {"$set": user_updates})

    updated_meta = dict(existing_meta or {})
    updated_meta.update(
        {
            "name": new_name,
            "email": new_email,
            "phone": new_phone,
            "updatedAt": now_iso,
        }
    )
    if "status" not in updated_meta:
        updated_meta["status"] = (
            "Deactivated"
            if mgr_user and str(mgr_user.get("accountStatus") or "Active").lower() == "suspended"
            else "Active"
        )

    db.branches.update_one(
        {"scopeKey": scope_key, "id": branch_id},
        {"$set": {"manager": updated_meta, "updatedAt": now_iso}},
    )

    if updated_meta.get("status") == "Pending Setup":
        _safe_update_many(
            db.branch_invites,
            {"scopeKey": scope_key, "branchId": branch_id, "status": "pending"},
            {"$set": {"suggestedName": new_name, "suggestedEmail": new_email, "suggestedPhone": new_phone, "updatedAt": now_iso}},
        )

    db.branch_audit_logs.insert_one(
        {
            "scopeKey": scope_key,
            "branchId": branch_id,
            "branchName": branch_doc.get("name", ""),
            "action": "manager_updated",
            "actorEmail": str((owner_doc or {}).get("email") or scope_key),
            "targetEmail": new_email,
            "targetName": new_name,
            "passwordChanged": bool(new_password),
            "timestamp": now_iso,
        }
    )

    updated_branch = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    clean_branch = _sync_branch_manager_status(db, scope_key, _normalize_branch_doc(updated_branch)) if updated_branch else None
    result_payload = {"branch": clean_branch, "manager": (clean_branch or {}).get("manager") or updated_meta}
    return success_response(
        data=result_payload,
        extra=result_payload,
        message=f"Branch Manager '{new_name}' updated.",
    )


@branches_bp.route("/<branch_id>/manager/status", methods=["PUT"])
def set_branch_manager_status(branch_id: str):
    """
    Business Owner only: Deactivate (cut off / suspend) or Activate (restore) an existing Branch Manager.
    Immediately blocks or restores both Web JWT sessions and WhatsApp POS access.
    """
    db = get_db()
    scope_key, owner_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(owner_doc):
        return error_response("Only the Business Owner can deactivate or activate branch managers.", status_code=403)
    _ensure_main_branch(db, scope_key, owner_doc)

    branch_doc = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not branch_doc:
        return error_response("Branch not found.", status_code=404)

    payload = request.get_json(silent=True) or {}
    raw_status = str(payload.get("status") or "").strip().lower()
    if raw_status not in ("active", "deactivated", "suspended"):
        return error_response("Status must be 'Active' or 'Deactivated'.", status_code=400)

    is_activating = raw_status == "active"
    reason = str(payload.get("reason") or "Access deactivated by Business Owner.").strip()
    now_iso = datetime.now(timezone.utc).isoformat()

    existing_meta = branch_doc.get("manager") if isinstance(branch_doc.get("manager"), dict) else None
    mgr_user = _find_branch_manager_user(db, scope_key, branch_id, branch_doc)
    if not mgr_user and not existing_meta:
        return error_response("No branch manager is currently assigned to this branch.", status_code=404)

    if mgr_user:
        if is_activating:
            db.users.update_one(
                {"_id": mgr_user["_id"]},
                {"$set": {"accountStatus": "Active", "updated_at": now_iso}, "$unset": {"suspensionReason": ""}},
            )
        else:
            db.users.update_one(
                {"_id": mgr_user["_id"]},
                {"$set": {"accountStatus": "Suspended", "suspensionReason": reason, "updated_at": now_iso}},
            )
            # Clear active WhatsApp POS session immediately when cutting off a manager
            mgr_phone = str(mgr_user.get("phone") or (existing_meta or {}).get("phone") or "").strip()
            if mgr_phone:
                digits = "".join(ch for ch in mgr_phone if ch.isdigit())
                _safe_delete_many(db.whatsapp_sessions, {"phone": {"$in": [mgr_phone, digits, f"+{digits}"]}})

    if not is_activating:
        _safe_update_many(
            db.branch_invites,
            {"scopeKey": scope_key, "branchId": branch_id, "status": "pending"},
            {"$set": {"status": "revoked", "updatedAt": now_iso}},
        )

    new_manager_status = "Active" if is_activating else "Deactivated"
    updated_meta = dict(existing_meta or {})
    if mgr_user:
        updated_meta.setdefault("name", mgr_user.get("name") or "Branch Manager")
        updated_meta.setdefault("email", mgr_user.get("email") or "")
        updated_meta.setdefault("phone", mgr_user.get("phone") or "")
    updated_meta["status"] = new_manager_status
    updated_meta["updatedAt"] = now_iso
    if not is_activating:
        updated_meta["deactivatedAt"] = now_iso
        updated_meta["deactivationReason"] = reason
    else:
        updated_meta.pop("deactivatedAt", None)
        updated_meta.pop("deactivationReason", None)

    db.branches.update_one(
        {"scopeKey": scope_key, "id": branch_id},
        {"$set": {"manager": updated_meta, "updatedAt": now_iso}},
    )

    db.branch_audit_logs.insert_one(
        {
            "scopeKey": scope_key,
            "branchId": branch_id,
            "branchName": branch_doc.get("name", ""),
            "action": "manager_activated" if is_activating else "manager_deactivated",
            "actorEmail": str((owner_doc or {}).get("email") or scope_key),
            "targetEmail": updated_meta.get("email", ""),
            "targetName": updated_meta.get("name", ""),
            "reason": "" if is_activating else reason,
            "timestamp": now_iso,
        }
    )

    updated_branch = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    clean_branch = _sync_branch_manager_status(db, scope_key, _normalize_branch_doc(updated_branch)) if updated_branch else None
    result_payload = {
        "branch": clean_branch,
        "manager": (clean_branch or {}).get("manager") or updated_meta,
        "status": new_manager_status,
    }
    action_label = "activated and access restored" if is_activating else "deactivated and access cut off"
    return success_response(
        data=result_payload,
        extra=result_payload,
        message=f"Branch Manager '{updated_meta.get('name', 'Manager')}' has been {action_label}.",
    )


@branches_bp.route("/<branch_id>/manager", methods=["DELETE"])
def delete_branch_manager(branch_id: str):
    """
    Business Owner only: Permanently remove/revoke a Branch Manager from the branch
    (e.g., manager left or was dismissed). Deletes their manager login account,
    revokes pending invites, clears branch.manager, and preserves historical branch sales/records.
    """
    db = get_db()
    scope_key, owner_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(owner_doc):
        return error_response("Only the Business Owner can remove branch managers.", status_code=403)
    _ensure_main_branch(db, scope_key, owner_doc)

    branch_doc = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not branch_doc:
        return error_response("Branch not found.", status_code=404)

    existing_meta = branch_doc.get("manager") if isinstance(branch_doc.get("manager"), dict) else None
    mgr_user = _find_branch_manager_user(db, scope_key, branch_id, branch_doc)
    if not existing_meta and not mgr_user:
        return error_response("No branch manager is currently assigned to this branch.", status_code=404)

    now_iso = datetime.now(timezone.utc).isoformat()
    removed_name = (existing_meta or {}).get("name") or (mgr_user or {}).get("name") or "Branch Manager"
    removed_email = (existing_meta or {}).get("email") or (mgr_user or {}).get("email") or ""

    # Never delete the Business Owner's own account
    if mgr_user and str(mgr_user.get("email") or "").strip().lower() != scope_key:
        mgr_phone = str(mgr_user.get("phone") or (existing_meta or {}).get("phone") or "").strip()
        if mgr_phone:
            digits = "".join(ch for ch in mgr_phone if ch.isdigit())
            _safe_delete_many(db.whatsapp_sessions, {"phone": {"$in": [mgr_phone, digits, f"+{digits}"]}})
        db.users.delete_one({"_id": mgr_user["_id"]})

    _safe_update_many(
        db.branch_invites,
        {"scopeKey": scope_key, "branchId": branch_id, "status": "pending"},
        {"$set": {"status": "revoked", "updatedAt": now_iso}},
    )
    db.branches.update_one(
        {"scopeKey": scope_key, "id": branch_id},
        {"$set": {"manager": None, "updatedAt": now_iso}},
    )

    db.branch_audit_logs.insert_one(
        {
            "scopeKey": scope_key,
            "branchId": branch_id,
            "branchName": branch_doc.get("name", ""),
            "action": "manager_removed",
            "actorEmail": str((owner_doc or {}).get("email") or scope_key),
            "targetEmail": removed_email,
            "targetName": removed_name,
            "timestamp": now_iso,
        }
    )

    updated_branch = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    clean_branch = _normalize_branch_doc(updated_branch) if updated_branch else None
    result_payload = {"branch": clean_branch, "removed": True}
    return success_response(
        data=result_payload,
        extra=result_payload,
        message=f"Branch Manager '{removed_name}' was permanently removed from '{branch_doc.get('name', 'Branch')}'.",
    )


@branches_bp.route("/<branch_id>/manager-invite", methods=["POST"])
def create_branch_manager_invite(branch_id: str):
    """
    Generate a secure, single-use 7-day setup link for a Branch Manager.
    When the manager opens the link, they enter their own email & chosen password to activate their account.
    """
    db = get_db()
    scope_key, owner_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(owner_doc):
        return error_response("Only the Business Owner can generate branch manager invite links.", status_code=403)
    _ensure_main_branch(db, scope_key, owner_doc)

    branch_doc = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not branch_doc:
        return error_response("Branch not found.", status_code=404)

    payload = request.get_json(silent=True) or {}
    suggested_name = str(payload.get("name") or "").strip()
    suggested_email = str(payload.get("email") or "").strip().lower()
    suggested_phone = str(payload.get("phone") or "").strip()
    frontend_origin = str(payload.get("frontendOrigin") or "https://exbos.pages.dev").strip().rstrip("/")

    now_dt = datetime.now(timezone.utc)
    expires_dt = now_dt + timedelta(days=7)
    now_iso = now_dt.isoformat()
    expires_iso = expires_dt.isoformat()

    token = secrets.token_urlsafe(32)
    branch_name = branch_doc.get("name") or "Branch"
    branch_location = branch_doc.get("location") or "Rwanda"
    branch_arch = branch_doc.get("architectureId") or (owner_doc or {}).get("architectureId") or "buy-and-sell"
    biz_name = (owner_doc or {}).get("businessName") or branch_name or "ExBOS Business"
    owner_email = str((owner_doc or {}).get("email") or scope_key).strip().lower()

    # Invalidate older pending invites for the same branch so only the newest link is valid
    db.branch_invites.update_many(
        {"scopeKey": scope_key, "branchId": branch_id, "status": "pending"},
        {"$set": {"status": "replaced", "updatedAt": now_iso}},
    )

    invite_link = f"{frontend_origin}/branch-invite/{token}"
    invite_doc = {
        "token": token,
        "scopeKey": scope_key,
        "ownerEmail": owner_email,
        "branchId": branch_id,
        "branchName": branch_name,
        "branchLocation": branch_location,
        "businessName": biz_name,
        "architectureId": branch_arch,
        "suggestedName": suggested_name,
        "suggestedEmail": suggested_email,
        "suggestedPhone": suggested_phone,
        "status": "pending",
        "inviteLink": invite_link,
        "createdAt": now_iso,
        "expiresAt": expires_iso,
    }
    db.branch_invites.insert_one(dict(invite_doc))

    existing_manager = branch_doc.get("manager") if isinstance(branch_doc.get("manager"), dict) else {}
    manager_meta = {
        "name": suggested_name or existing_manager.get("name") or "Pending Branch Manager",
        "email": suggested_email or existing_manager.get("email") or "",
        "phone": suggested_phone or existing_manager.get("phone") or "",
        "status": "Pending Setup",
        "inviteLink": invite_link,
        "inviteCreatedAt": now_iso,
        "inviteExpiresAt": expires_iso,
    }
    db.branches.update_one(
        {"scopeKey": scope_key, "id": branch_id},
        {"$set": {"manager": manager_meta, "updatedAt": now_iso}},
    )
    updated_branch = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})

    email_sent = False
    if suggested_email and "@" in suggested_email:
        greeting_name = suggested_name or "Branch Manager"
        email_html = render_exbos_email(
            category="Branch Invitation",
            title=f"Set Up Your Branch Manager Account — {branch_name}",
            greeting=f"Hello <strong>{greeting_name}</strong>,",
            intro_html=(
                f"You have been invited to manage <strong>{branch_name}</strong> ({biz_name}) on ExBOS. "
                f"Click the secure setup button below to enter your email and choose your own password."
            ),
            details=[
                ("Business", biz_name),
                ("Assigned Branch", branch_name),
                ("Location", branch_location),
                ("Role", "Branch Manager"),
                ("Link Validity", "7 Days (Single-Use)"),
            ],
            primary_cta=("Set Up My Manager Account", invite_link),
            footer_note="For your security, you will choose your own private password on the setup page.",
            fallback_link=invite_link,
        )
        email_text = (
            f"Hello {greeting_name}, you have been invited to manage {branch_name} ({biz_name}) on ExBOS. "
            f"Open this secure link to enter your email and create your password: {invite_link}"
        )
        email_sent = send_gmail_email(
            to_email=suggested_email,
            subject=f"ExBOS Invitation — Set Up Your Branch Manager Account ({branch_name})",
            html_body=email_html,
            text_body=email_text,
        )

    whatsapp_sent = False
    if suggested_phone:
        try:
            from app.routes.whatsapp import _send_whatsapp_message
            wa_msg = (
                f"Hello {suggested_name or 'Branch Manager'}, you have been invited as Branch Manager for *{branch_name}* ({biz_name}).\n"
                f"Open this secure link to enter your email and set your own password:\n{invite_link}"
            )
            whatsapp_sent = bool(_send_whatsapp_message(db, scope_key, suggested_phone, wa_msg))
        except Exception as exc:
            logger.debug("Optional WhatsApp branch invite skipped: %s", exc)

    result_payload = {
        "branch": _normalize_branch_doc(updated_branch) if updated_branch else None,
        "inviteLink": invite_link,
        "token": token,
        "expiresAt": expires_iso,
        "emailSent": email_sent,
        "whatsappSent": whatsapp_sent,
    }
    return success_response(
        data=result_payload,
        extra=result_payload,
        message=f"Secure Branch Manager setup link generated for '{branch_name}'.",
        status_code=201,
    )


@branches_bp.route("/invite/<token>", methods=["GET"])
def get_branch_manager_invite(token: str):
    """Public endpoint to validate a Branch Manager setup link and return safe display details."""
    db = get_db()
    clean_token = str(token or "").strip()
    if not clean_token:
        return error_response("Invalid invitation link.", status_code=400)

    invite = db.branch_invites.find_one({"token": clean_token}, {"_id": 0})
    if not invite:
        return error_response("This invitation link is invalid or does not exist.", status_code=404)

    status = str(invite.get("status") or "pending").lower()
    if status == "used":
        return error_response("This invitation link has already been used. Please sign in on the login page.", status_code=410)
    if status != "pending":
        return error_response("This invitation link is no longer active. Please ask the business owner for a new link.", status_code=410)

    expires_at = str(invite.get("expiresAt") or "")
    try:
        if expires_at and datetime.fromisoformat(expires_at) < datetime.now(timezone.utc):
            db.branch_invites.update_one({"token": clean_token}, {"$set": {"status": "expired"}})
            return error_response("This invitation link has expired. Please ask the business owner for a fresh link.", status_code=410)
    except Exception:
        pass

    public_info = {
        "businessName": invite.get("businessName") or "ExBOS Business",
        "branchId": invite.get("branchId") or "",
        "branchName": invite.get("branchName") or "Branch",
        "branchLocation": invite.get("branchLocation") or "Rwanda",
        "suggestedName": invite.get("suggestedName") or "",
        "suggestedEmail": invite.get("suggestedEmail") or "",
        "suggestedPhone": invite.get("suggestedPhone") or "",
        "expiresAt": expires_at,
    }
    return success_response(data=public_info, extra=public_info, message="Invitation link is valid.")


@branches_bp.route("/invite/<token>/complete", methods=["POST"])
def complete_branch_manager_invite(token: str):
    """
    Public endpoint where the invited Branch Manager submits their own fullName, email, phone, and chosen password.
    Activates the branch manager account, notifies the Business Owner (in-app + branded email), and returns a JWT session.
    """
    db = get_db()
    clean_token = str(token or "").strip()
    invite = db.branch_invites.find_one({"token": clean_token})
    if not invite:
        return error_response("This invitation link is invalid or does not exist.", status_code=404)

    status = str(invite.get("status") or "pending").lower()
    if status == "used":
        return error_response("This invitation link has already been used. Please sign in normally.", status_code=410)
    if status != "pending":
        return error_response("This invitation link is no longer active.", status_code=410)

    expires_at = str(invite.get("expiresAt") or "")
    try:
        if expires_at and datetime.fromisoformat(expires_at) < datetime.now(timezone.utc):
            db.branch_invites.update_one({"token": clean_token}, {"$set": {"status": "expired"}})
            return error_response("This invitation link has expired.", status_code=410)
    except Exception:
        pass

    payload = request.get_json(silent=True) or {}
    full_name = str(payload.get("fullName") or payload.get("name") or invite.get("suggestedName") or "").strip()
    manager_email = str(payload.get("email") or "").strip().lower()
    manager_phone = str(payload.get("phone") or invite.get("suggestedPhone") or "").strip()
    password = str(payload.get("password") or "")
    confirm_password = str(payload.get("confirmPassword") or password)

    if not full_name:
        return error_response("Please enter your full name.", status_code=400)
    if not manager_email or "@" not in manager_email or "." not in manager_email.split("@")[-1]:
        return error_response("Please enter a valid email address.", status_code=400)
    if len(password) < 6:
        return error_response("Password must be at least 6 characters long.", status_code=400)
    if password != confirm_password:
        return error_response("Passwords do not match. Please re-enter.", status_code=400)

    scope_key = str(invite.get("scopeKey") or "").strip().lower()
    branch_id = str(invite.get("branchId") or "").strip()
    branch_name = str(invite.get("branchName") or "Branch").strip()
    biz_name = str(invite.get("businessName") or "ExBOS Business").strip()
    branch_arch = str(invite.get("architectureId") or "buy-and-sell").strip()
    owner_email = str(invite.get("ownerEmail") or scope_key).strip().lower()

    if manager_email == owner_email:
        return error_response("Branch manager email cannot be the same as the Business Owner's email.", status_code=409)

    existing_user = db.users.find_one({"email": manager_email})
    if existing_user and existing_user.get("ownerScopeKey") not in (None, "", scope_key):
        return error_response("This email already belongs to another independent ExBOS business account.", status_code=409)

    owner_doc = db.users.find_one({"email": owner_email}, {"_id": 0}) or {}
    now_iso = datetime.now(timezone.utc).isoformat()

    user_doc = {
        "name": full_name,
        "email": manager_email,
        "phone": manager_phone,
        "role": "Branch Manager",
        "ownerScopeKey": scope_key,
        "assignedBranchId": branch_id,
        "assignedBranchName": branch_name,
        "businessName": biz_name,
        "architectureId": branch_arch,
        "enabledActivities": owner_doc.get("enabledActivities") or [branch_arch],
        "plan": owner_doc.get("plan") or "Free",
        "location": invite.get("branchLocation") or owner_doc.get("location") or "Rwanda",
        "emailVerified": True,
        "accountStatus": "Active",
        "password_hash": hash_password(password),
        "updated_at": now_iso,
    }

    if existing_user:
        db.users.update_one({"_id": existing_user["_id"]}, {"$set": user_doc})
    else:
        user_doc["created_at"] = now_iso
        db.users.insert_one(dict(user_doc))

    # Mark invite used
    db.branch_invites.update_one(
        {"token": clean_token},
        {
            "$set": {
                "status": "used",
                "usedAt": now_iso,
                "activatedEmail": manager_email,
                "activatedName": full_name,
            }
        },
    )

    # Update branch manager metadata to Active
    manager_meta = {
        "name": full_name,
        "email": manager_email,
        "phone": manager_phone,
        "status": "Active",
        "assignedAt": now_iso,
        "activatedAt": now_iso,
    }
    db.branches.update_one(
        {"scopeKey": scope_key, "id": branch_id},
        {"$set": {"manager": manager_meta, "updatedAt": now_iso}},
    )

    # 1) Create persistent in-app notification for the Business Owner / Admin
    notif_id = f"notif-bm-{int(time.time() * 1000)}"
    notif_doc = {
        "id": notif_id,
        "scopeKey": scope_key,
        "type": "branch_manager_activated",
        "title": "Branch Manager Account Activated",
        "message": f"{full_name} ({manager_email}) successfully set up their Branch Manager account for {branch_name}.",
        "branchId": branch_id,
        "branchName": branch_name,
        "managerName": full_name,
        "managerEmail": manager_email,
        "read": False,
        "createdAt": now_iso,
    }
    db.owner_notifications.insert_one(dict(notif_doc))

    # 2) Send branded ExBOS confirmation email to the Business Owner
    owner_notified_email = False
    if owner_email and "@" in owner_email:
        owner_name = owner_doc.get("name") or "Business Owner"
        frontend_origin = str(payload.get("frontendOrigin") or "https://exbos.pages.dev").strip().rstrip("/")
        owner_email_html = render_exbos_email(
            category="Branch Security Alert",
            title=f"Branch Manager Account Set Up — {branch_name}",
            greeting=f"Hello <strong>{owner_name}</strong>,",
            intro_html=(
                f"Your invited Branch Manager <strong>{full_name}</strong> has successfully completed their "
                f"account setup and is now active on <strong>{branch_name}</strong>."
            ),
            details=[
                ("Manager Name", full_name),
                ("Manager Email", manager_email),
                ("Phone", manager_phone or "Not provided"),
                ("Assigned Branch", branch_name),
                ("Status", "Active & Branch-Locked"),
                ("Activated At (UTC)", now_iso[:19].replace("T", " ")),
            ],
            primary_cta=("Manage Branches in ExBOS", f"{frontend_origin}/dashboard"),
            footer_note="You can review branch permissions, expense limits, or freeze branch access at any time from Settings -> Branches Control.",
        )
        owner_email_text = (
            f"Hello {owner_name}, {full_name} ({manager_email}) has successfully set up their Branch Manager account "
            f"for {branch_name} ({biz_name})."
        )
        owner_notified_email = send_gmail_email(
            to_email=owner_email,
            subject=f"ExBOS Alert: Branch Manager Account Activated — {branch_name}",
            html_body=owner_email_html,
            text_body=owner_email_text,
        )

    # 3) Send live WhatsApp alert to owner's registered Meta recipient number(s)
    try:
        from app.services.whatsapp_client import notify_registered_whatsapp_recipients
        wa_alert_text = (
            f"*EXCELLENCE BOS — Branch Security Alert*\n"
            f"Branch Manager *{full_name}* ({manager_email}) has successfully set up their account for *{branch_name}*.\n"
            f"Status: Active & Branch-Locked."
        )
        notify_registered_whatsapp_recipients(
            db,
            alert_type="branchManagerActivated",
            message_text=wa_alert_text,
            scope_key=scope_key,
            target_roles=["owner", "super_admin"],
        )
    except Exception as exc:
        logger.debug("Optional WhatsApp branch activation alert skipped: %s", exc)

    access_token = create_access_token(identity=manager_email)
    refresh_token = create_refresh_token(identity=manager_email)
    safe_user = {k: v for k, v in user_doc.items() if k not in ("password_hash", "_id")}

    res_payload = {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "user": safe_user,
        "branchId": branch_id,
        "branchName": branch_name,
        "ownerNotified": True,
        "ownerEmailSent": owner_notified_email,
    }
    resp, status = success_response(
        data=res_payload,
        extra=res_payload,
        message=f"Account set up successfully! Welcome to {branch_name}.",
        status_code=201,
    )
    set_access_cookies(resp, access_token)
    set_refresh_cookies(resp, refresh_token)
    return resp, status


@branches_bp.route("/notifications", methods=["GET"])
def list_branch_notifications():
    """Return owner-scoped branch notifications (e.g., Branch Manager account activations)."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return success_response(data={"notifications": []}, extra={"notifications": []})

    items = list(
        db.owner_notifications.find({"scopeKey": scope_key, "read": {"$ne": True}}, {"_id": 0})
        .sort("createdAt", -1)
        .limit(30)
    )
    return success_response(
        data={"notifications": items},
        extra={"notifications": items},
        message="Owner notifications loaded.",
    )


@branches_bp.route("/notifications/<notif_id>/read", methods=["PATCH"])
def mark_branch_notification_read(notif_id: str):
    """Mark a single owner notification (or 'all') as read."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response("Only the Business Owner can dismiss branch notifications.", status_code=403)

    if notif_id == "all":
        db.owner_notifications.update_many(
            {"scopeKey": scope_key, "read": {"$ne": True}},
            {"$set": {"read": True, "readAt": datetime.now(timezone.utc).isoformat()}},
        )
    else:
        db.owner_notifications.update_one(
            {"scopeKey": scope_key, "id": notif_id},
            {"$set": {"read": True, "readAt": datetime.now(timezone.utc).isoformat()}},
        )
    return success_response(data={"ok": True}, message="Notification marked as read.")


@branches_bp.route("/verify-owner-switch", methods=["POST"])
def verify_owner_switch():
    """
    Verify Business Owner password or Owner Branch PIN before unlocking a switch
    from a sub-branch into Main HQ (or unlocking restricted HQ settings).
    Branch Manager accounts are strictly blocked from Main HQ.
    """
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response(
            "Access Denied: Sub-branch managers cannot enter Main HQ.",
            status_code=403,
        )

    payload = request.get_json(silent=True) or {}
    secret = str(payload.get("secret") or payload.get("password") or payload.get("pin") or "").strip()
    from_branch_id = str(payload.get("fromBranchId") or "").strip()
    if not secret:
        return error_response("Please enter the Business Owner password or security PIN.", status_code=400)

    owner_user = db.users.find_one({"email": scope_key}) or user_doc or {}
    owner_pw_hash = owner_user.get("password_hash") or ""

    verified = False
    if owner_pw_hash and verify_password(secret, owner_pw_hash):
        verified = True

    if not verified and from_branch_id:
        b_doc = db.branches.find_one({"scopeKey": scope_key, "id": from_branch_id})
        if b_doc and b_doc.get("ownerSwitchPinHash"):
            if verify_password(secret, b_doc["ownerSwitchPinHash"]):
                verified = True

    if not verified:
        main_doc = db.branches.find_one({"scopeKey": scope_key, "id": "main"})
        if main_doc and main_doc.get("ownerSwitchPinHash"):
            if verify_password(secret, main_doc["ownerSwitchPinHash"]):
                verified = True

    if not verified:
        return error_response(
            "Invalid Owner password or security PIN. Main HQ remains locked.",
            status_code=401,
        )

    return success_response(
        data={"verified": True, "scopeKey": scope_key},
        extra={"verified": True},
        message="Owner identity verified. Main HQ unlocked.",
    )


@branches_bp.route("/<branch_id>/transfer-stock", methods=["POST"])
def transfer_branch_stock(branch_id: str):
    """
    Transfer stock quantity of one or multiple products from Main HQ ('main') to a sub-branch atomically.
    Logs every handover in db.branch_stock_transfers for full auditability.
    Only the Business Owner can initiate inter-branch stock transfers.
    """
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response("Only the Business Owner at Main HQ can transfer stock between branches.", status_code=403)

    from app.utils.entitlements import check_entitlement
    allowed, limit_err = check_entitlement(db, scope_key, "allowMultiBranchTransfer", user_doc)
    if not allowed:
        return error_response(
            error=limit_err["message"],
            details=limit_err,
            status_code=402,
        )
    if branch_id == "main":
        return error_response("Select a destination sub-branch to receive stock from Main HQ.", status_code=400)

    target_branch = db.branches.find_one({"scopeKey": scope_key, "id": branch_id}, {"_id": 0})
    if not target_branch:
        return error_response("Destination branch not found.", status_code=404)

    payload = request.get_json(silent=True) or {}
    arch_id = str(payload.get("architectureId") or target_branch.get("architectureId") or "buy-and-sell").strip()
    dispatch_notes = str(payload.get("notes") or "").strip()

    raw_items = payload.get("items")
    if isinstance(raw_items, list) and len(raw_items) > 0:
        transfer_requests = []
        for entry in raw_items:
            if not isinstance(entry, dict):
                continue
            pid = str(entry.get("productId") or "").strip()
            try:
                q = float(entry.get("quantity") or 0)
            except Exception:
                q = 0.0
            if pid and q > 0:
                transfer_requests.append((pid, q))
    else:
        product_id = str(payload.get("productId") or "").strip()
        try:
            qty = float(payload.get("quantity") or 0)
        except Exception:
            qty = 0.0
        transfer_requests = [(product_id, qty)] if (product_id and qty > 0) else []

    if not transfer_requests:
        return error_response("Valid product(s) and positive transfer quantities are required.", status_code=400)

    ws = db.workspaces.find_one({"scopeKey": scope_key, "architectureId": arch_id})
    if not ws:
        return error_response("Workspace inventory not found.", status_code=404)

    records = ws.get("records") or {}
    now_iso = datetime.now(timezone.utc).isoformat()
    today_str = now_iso[:10]

    # Validate all requested items before mutating so multi-item dispatch is atomic
    validated_plan = []
    for req_pid, req_qty in transfer_requests:
        source_prod = None
        source_bucket = None
        for b_name in ("Products", "Inventory"):
            arr = records.get(b_name)
            if not isinstance(arr, list):
                continue
            for item in arr:
                if (item.get("id") == req_pid) and (item.get("branchId") or "main") == "main":
                    source_prod = item
                    source_bucket = b_name
                    break
            if source_prod:
                break

        if not source_prod:
            return error_response(f"Source product '{req_pid}' not found in Main HQ inventory.", status_code=404)

        avail_qty = float(source_prod.get("quantity") if source_prod.get("quantity") is not None else (source_prod.get("stock") or 0))
        if req_qty > avail_qty:
            return error_response(
                f"Insufficient Main HQ stock for '{source_prod.get('title') or source_prod.get('name')}'. Available: {avail_qty:g}.",
                status_code=400,
            )
        validated_plan.append((req_pid, req_qty, source_prod, source_bucket))

    transferred_items_summary = []
    total_units_dispatched = 0.0
    base_ms = int(time.time() * 1000)

    for idx_item, (req_pid, req_qty, source_prod, source_bucket) in enumerate(validated_plan):
        avail_qty = float(source_prod.get("quantity") if source_prod.get("quantity") is not None else (source_prod.get("stock") or 0))
        new_hq_qty = max(0.0, avail_qty - req_qty)
        prod_title = (source_prod.get("title") or source_prod.get("name") or "Product").strip()

        # Deduct from matching Main HQ items in Products & Inventory (update quantity, stock, AND currentStock!)
        for b_name in ("Products", "Inventory"):
            arr = records.get(b_name)
            if not isinstance(arr, list):
                continue
            for item in arr:
                item_title = (item.get("title") or item.get("name") or "").strip().lower()
                if (item.get("branchId") or "main") == "main" and (
                    item.get("id") == req_pid or (prod_title and item_title == prod_title.lower())
                ):
                    item["quantity"] = new_hq_qty
                    item["stock"] = new_hq_qty
                    item["currentStock"] = new_hq_qty
                    u_cost = float(
                        item.get("purchasePriceRWF")
                        or item.get("unitCostRWF")
                        or item.get("buyingPriceRWF")
                        or item.get("costPrice")
                        or 0
                    )
                    if u_cost > 0:
                        item["amountRWF"] = round(new_hq_qty * u_cost)
                    item["status"] = "Out of Stock" if new_hq_qty <= 0 else ("Low Stock" if new_hq_qty <= 5 else "In Stock")
                    item["updatedAt"] = now_iso

        # Add or increment in destination branch across Products & Inventory using ONE canonical ID
        # (and collapse any accidental legacy duplicate entries for the same title+branchId)
        unit_cost = float(
            source_prod.get("purchasePriceRWF")
            or source_prod.get("unitCostRWF")
            or source_prod.get("buyingPriceRWF")
            or source_prod.get("costPrice")
            or 0
        )
        sell_price = float(source_prod.get("sellingPriceRWF") or source_prod.get("unitPriceRWF") or source_prod.get("price") or 0)

        target_bucket = source_bucket or "Products"
        sibling_bucket = "Inventory" if target_bucket == "Products" else "Products"
        dest_arr = list(records.get(target_bucket) or [])

        # Find all existing destination entries for this branch + title to guarantee zero duplicates
        dest_matches = [
            item
            for item in dest_arr
            if item.get("branchId") == branch_id
            and (item.get("title") or item.get("name") or "").strip().lower() == prod_title.lower()
        ]
        # Keep non-matching items intact
        dest_remaining = [
            item
            for item in dest_arr
            if not (
                item.get("branchId") == branch_id
                and (item.get("title") or item.get("name") or "").strip().lower() == prod_title.lower()
            )
        ]

        if dest_matches:
            primary_dest = dict(dest_matches[0])
            # Take the authoritative existing qty (avoid double-summing mirrored duplicates)
            prev_dest_qty = float(
                primary_dest.get("quantity")
                if primary_dest.get("quantity") is not None
                else (primary_dest.get("currentStock") if primary_dest.get("currentStock") is not None else (primary_dest.get("stock") or 0))
            )
            next_dest_qty = prev_dest_qty + req_qty
            primary_dest["quantity"] = next_dest_qty
            primary_dest["stock"] = next_dest_qty
            primary_dest["currentStock"] = next_dest_qty
            if sell_price > 0:
                primary_dest["sellingPriceRWF"] = sell_price
            if unit_cost > 0:
                primary_dest["purchasePriceRWF"] = unit_cost
                primary_dest["unitCostRWF"] = unit_cost
                primary_dest["amountRWF"] = round(next_dest_qty * unit_cost)
            primary_dest["status"] = "Low Stock" if next_dest_qty <= 5 else "In Stock"
            primary_dest["updatedAt"] = now_iso
            dest_ref = primary_dest
            dest_remaining.insert(0, dest_ref)
        else:
            canonical_id = f"PROD-{base_ms + idx_item}-{branch_id[-4:]}"
            cloned = {
                **source_prod,
                "id": canonical_id,
                "branchId": branch_id,
                "quantity": req_qty,
                "stock": req_qty,
                "currentStock": req_qty,
                "purchasePriceRWF": unit_cost,
                "unitCostRWF": unit_cost,
                "sellingPriceRWF": sell_price,
                "amountRWF": round(req_qty * (unit_cost or sell_price)),
                "status": "Low Stock" if req_qty <= 5 else "In Stock",
                "transferredFrom": "Main HQ",
                "date": today_str,
                "createdAt": now_iso,
                "updatedAt": now_iso,
            }
            dest_remaining.insert(0, cloned)
            dest_ref = cloned
        records[target_bucket] = dest_remaining

        # Mirror into the sibling catalog bucket with the EXACT SAME canonical ID so UI deduplication never shows 2 cards
        sib_arr = [
            x
            for x in list(records.get(sibling_bucket) or [])
            if not (
                x.get("branchId") == branch_id
                and (x.get("title") or x.get("name") or "").strip().lower() == prod_title.lower()
            )
        ]
        sib_arr.insert(0, dict(dest_ref))
        records[sibling_bucket] = sib_arr

        total_units_dispatched += req_qty
        transferred_items_summary.append(
            {
                "productId": req_pid,
                "productTitle": prod_title,
                "quantity": req_qty,
                "sellingPriceRWF": sell_price,
            }
        )

    db.workspaces.update_one(
        {"scopeKey": scope_key, "architectureId": arch_id},
        {"$set": {"records": records, "updated_at": now_iso}},
    )
    # Sync updated Products & Inventory buckets into db.module_records so reloads never revert HQ deductions
    try:
        from app.routes.workspaces import _sync_bucket_to_module_records
        for b_sync in ("Products", "Inventory"):
            _sync_bucket_to_module_records(db, scope_key, arch_id, b_sync, records.get(b_sync) or [])
    except Exception:
        pass

    transfer_record = {
        "id": f"TRF-{base_ms}",
        "scopeKey": scope_key,
        "branchId": branch_id,
        "branchName": target_branch.get("name", branch_id),
        "architectureId": arch_id,
        "items": transferred_items_summary,
        "itemCount": len(transferred_items_summary),
        "totalUnits": total_units_dispatched,
        "notes": dispatch_notes,
        "dispatchedBy": str((user_doc or {}).get("name") or (user_doc or {}).get("email") or "Business Owner"),
        "createdAt": now_iso,
    }
    db.branch_stock_transfers.insert_one(dict(transfer_record))

    first_item = transferred_items_summary[0]
    clean_ws = db.workspaces.find_one({"scopeKey": scope_key, "architectureId": arch_id}, {"_id": 0})
    msg = (
        f"Transferred {first_item['quantity']:g} units of '{first_item['productTitle']}' from Main HQ to {target_branch.get('name')}."
        if len(transferred_items_summary) == 1
        else f"Dispatched {len(transferred_items_summary)} products ({total_units_dispatched:g} total units) from Main HQ to {target_branch.get('name')}."
    )
    return success_response(
        data={
            "workspace": clean_ws,
            "transfer": transfer_record,
            "items": transferred_items_summary,
            "transferredQuantity": total_units_dispatched,
            "productTitle": first_item["productTitle"],
            "targetBranchId": branch_id,
            "targetBranchName": target_branch.get("name"),
        },
        message=msg,
    )


@branches_bp.route("/<branch_id>/transfers", methods=["GET"])
def list_branch_stock_transfers(branch_id: str):
    """Return recent HQ-to-Branch stock dispatch records for a branch."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        assigned = str((user_doc or {}).get("assignedBranchId") or "").strip()
        if assigned and assigned != branch_id:
            return error_response("Access denied to another branch's transfer history.", status_code=403)

    rows = list(db.branch_stock_transfers.find({"scopeKey": scope_key, "branchId": branch_id}, {"_id": 0}))
    rows.sort(key=lambda r: str(r.get("createdAt") or ""), reverse=True)
    return success_response(
        data={"transfers": rows[:30]},
        extra={"transfers": rows[:30]},
        message="Stock transfer history loaded.",
    )


@branches_bp.route("/<branch_id>", methods=["DELETE"])
def delete_branch(branch_id: str):
    """Permanently delete a sub-branch and cascade-delete ALL data belonging to that branch."""
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response("Only the Business Owner can delete branches.", status_code=403)
    if branch_id == "main":
        return error_response("The Main HQ branch cannot be deleted.", status_code=400)

    res = db.branches.delete_one({"scopeKey": scope_key, "id": branch_id})
    if res.deleted_count == 0:
        return error_response("Branch not found.", status_code=404)

    now_iso = datetime.now(timezone.utc).isoformat()
    removed_workspace_records = 0

    # 1. Remove every record belonging to this branch across all workspace buckets
    for ws in db.workspaces.find({"scopeKey": scope_key}):
        records = ws.get("records") or {}
        changed = False
        new_records = {}
        for bucket_name, bucket_items in records.items():
            if not isinstance(bucket_items, list):
                new_records[bucket_name] = bucket_items
                continue
            kept = [
                rec for rec in bucket_items
                if not (isinstance(rec, dict) and str(rec.get("branchId") or "main").strip() == branch_id)
            ]
            diff = len(bucket_items) - len(kept)
            if diff > 0:
                removed_workspace_records += diff
                changed = True
            new_records[bucket_name] = kept
        if changed:
            db.workspaces.update_one(
                {"_id": ws["_id"]},
                {"$set": {"records": new_records, "updated_at": now_iso}},
            )

    # 2. Delete all branch transactions, module_records, and mirrored products
    tx_res = db.transactions.delete_many({"scopeKey": scope_key, "branchId": branch_id})
    mod_res = db.module_records.delete_many({"scopeKey": scope_key, "branchId": branch_id})
    prod_res = db.products.delete_many({"scopeKey": scope_key, "branchId": branch_id})

    # 3. Delete branch manager user accounts, their integrations, and WhatsApp sessions
    from app.services.whatsapp_client import normalize_phone
    branch_managers = list(
        db.users.find({"ownerScopeKey": scope_key, "assignedBranchId": branch_id}, {"_id": 0, "email": 1, "phone": 1})
    )
    for mgr in branch_managers:
        m_email = str(mgr.get("email") or "").strip().lower()
        m_phone = normalize_phone(mgr.get("phone") or "")
        if m_email:
            db.integrations.delete_many({"userEmail": m_email})
        if m_phone:
            db.whatsapp_sessions.delete_many({"phone": m_phone})
            db.whatsapp_window_sessions.delete_many({"phone": m_phone})
    mgr_res = db.users.delete_many({"ownerScopeKey": scope_key, "assignedBranchId": branch_id})

    # 4. Delete pending branch manager invites and branch notifications
    inv_res = db.branch_invites.delete_many({"scopeKey": scope_key, "branchId": branch_id})
    db.owner_notifications.delete_many({"scopeKey": scope_key, "branchId": branch_id})

    return success_response(
        data={
            "deletedId": branch_id,
            "removedWorkspaceRecords": removed_workspace_records,
            "removedTransactions": tx_res.deleted_count,
            "removedModuleRecords": mod_res.deleted_count,
            "removedProducts": prod_res.deleted_count,
            "removedManagers": mgr_res.deleted_count,
            "removedInvites": inv_res.deleted_count,
        },
        message="Branch and all associated branch data permanently deleted.",
    )


@branches_bp.route("/analytics", methods=["GET"])
def branch_analytics():
    """
    Aggregate cross-branch performance metrics, identify the Best Performing Branch,
    and build a GitHub-contribution-style daily activity & revenue heatmap.
    """
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    main_branch = _ensure_main_branch(db, scope_key, user_doc)

    branches = list(db.branches.find({"scopeKey": scope_key}, {"_id": 0}))
    branches.sort(key=lambda b: (0 if b.get("isMain") or b.get("id") == "main" else 1, b.get("createdAt", "")))

    arch_id = request.args.get("archId") or main_branch.get("architectureId") or "buy-and-sell"
    ws = db.workspaces.find_one({"scopeKey": scope_key, "architectureId": arch_id}, {"_id": 0}) or {}
    records = ws.get("records") or {}

    sales_list = list(records.get("Sales") or []) + list(records.get("ServiceJobs") or []) + list(records.get("KitchenOrders") or []) + list(records.get("MixedSales") or [])
    purchases_list = list(records.get("Purchases") or [])
    expenses_list = list(records.get("Expenses") or [])
    products_list = list(records.get("Products") or []) + list(records.get("Inventory") or [])

    branch_stats = {}
    for b in branches:
        bid = b["id"]
        branch_stats[bid] = {
            "id": bid,
            "name": b["name"],
            "location": b.get("location", ""),
            "isMain": bool(b.get("isMain") or bid == "main"),
            "revenueRWF": 0.0,
            "cogsRWF": 0.0,
            "grossProfitRWF": 0.0,
            "purchasesRWF": 0.0,
            "expensesRWF": 0.0,
            "netProfitRWF": 0.0,
            "salesCount": 0,
            "productsCount": 0,
            "totalStockUnits": 0.0,
            "stockValueRWF": 0.0,
        }

    # Build deduplicated product cost lookup for accurate COGS & stock valuation
    prod_cost_by_id: dict[str, float] = {}
    prod_cost_by_title: dict[str, float] = {}
    seen_prod_ids: set[str] = set()
    dedup_products: list[dict] = []
    for prod in products_list:
        if not isinstance(prod, dict):
            continue
        pid = str(prod.get("id") or "").strip()
        ptitle = str(prod.get("title") or prod.get("name") or "").strip().lower()
        ucost = float(
            prod.get("purchasePriceRWF")
            or prod.get("unitCostRWF")
            or prod.get("costPerUnitRWF")
            or prod.get("unitCost")
            or 0
        )
        if pid and ucost > 0:
            prod_cost_by_id[pid] = ucost
        if ptitle and ucost > 0:
            prod_cost_by_title[ptitle] = ucost
        dedup_key = f"{str(prod.get('branchId') or 'main').strip()}::{pid or ptitle}"
        if dedup_key not in seen_prod_ids:
            seen_prod_ids.add(dedup_key)
            dedup_products.append(prod)

    # Daily heatmap aggregator (date -> {count, revenueRWF}) globally and per-branch
    daily_map: dict[str, dict] = defaultdict(lambda: {"count": 0, "revenueRWF": 0.0})
    daily_by_branch: dict[str, dict[str, dict]] = defaultdict(
        lambda: defaultdict(lambda: {"count": 0, "revenueRWF": 0.0})
    )

    def _b_id(rec: dict) -> str | None:
        raw = str(rec.get("branchId") or "main").strip()
        if raw in branch_stats:
            return raw
        return None

    for s in sales_list:
        bid = _b_id(s)
        if not bid:
            continue
        amt = float(s.get("amountRWF") or s.get("totalAmount") or 0)
        branch_stats[bid]["revenueRWF"] += amt
        branch_stats[bid]["salesCount"] += 1

        # Compute exact COGS per sale (explicit cogs -> qty * unitCost -> catalog lookup)
        explicit_cogs = s.get("costOfGoodsRWF") if s.get("costOfGoodsRWF") is not None else s.get("cogsRWF")
        if explicit_cogs is not None:
            sale_cogs = max(0.0, float(explicit_cogs or 0))
        else:
            s_qty = float(s.get("quantity") if s.get("quantity") is not None else 1)
            s_pid = str(s.get("productId") or "").strip()
            s_title = str(s.get("productTitle") or s.get("productName") or s.get("title") or "").strip().lower()
            unit_c = float(
                s.get("unitCostRWF")
                or s.get("purchasePriceRWF")
                or prod_cost_by_id.get(s_pid, 0.0)
                or prod_cost_by_title.get(s_title, 0.0)
                or 0.0
            )
            sale_cogs = max(0.0, s_qty * unit_c)
        branch_stats[bid]["cogsRWF"] += sale_cogs

        d_str = str(s.get("date") or "")[:10]
        if len(d_str) == 10:
            daily_map[d_str]["count"] += 1
            daily_map[d_str]["revenueRWF"] += amt
            daily_by_branch[bid][d_str]["count"] += 1
            daily_by_branch[bid][d_str]["revenueRWF"] += amt

    for p in purchases_list:
        bid = _b_id(p)
        if not bid:
            continue
        amt = float(p.get("amountRWF") or 0)
        branch_stats[bid]["purchasesRWF"] += amt
        d_str = str(p.get("date") or "")[:10]
        if len(d_str) == 10:
            daily_map[d_str]["count"] += 1
            daily_by_branch[bid][d_str]["count"] += 1

    for e in expenses_list:
        bid = _b_id(e)
        if not bid:
            continue
        amt = float(e.get("amountRWF") or 0)
        branch_stats[bid]["expensesRWF"] += amt
        d_str = str(e.get("date") or "")[:10]
        if len(d_str) == 10:
            daily_map[d_str]["count"] += 1
            daily_by_branch[bid][d_str]["count"] += 1

    for prod in dedup_products:
        bid = _b_id(prod)
        if not bid:
            continue
        branch_stats[bid]["productsCount"] += 1
        qty_p = float(
            prod.get("currentStock")
            if prod.get("currentStock") is not None
            else (prod.get("quantity") if prod.get("quantity") is not None else prod.get("stock") or 0)
        )
        cost_p = float(
            prod.get("purchasePriceRWF")
            or prod.get("unitCostRWF")
            or prod.get("sellingPriceRWF")
            or 0
        )
        if qty_p > 0:
            branch_stats[bid]["totalStockUnits"] += qty_p
            branch_stats[bid]["stockValueRWF"] += qty_p * cost_p

    perf_list = []
    for bid, st in branch_stats.items():
        st["grossProfitRWF"] = round(st["revenueRWF"] - st["cogsRWF"], 2)
        st["netProfitRWF"] = round(st["grossProfitRWF"] - st["expensesRWF"], 2)
        st["profitMarginPct"] = round((st["netProfitRWF"] / st["revenueRWF"]) * 100, 1) if st["revenueRWF"] > 0 else 0.0
        perf_list.append(st)

    perf_sorted = sorted(perf_list, key=lambda x: (x["revenueRWF"], x["netProfitRWF"], x["salesCount"]), reverse=True)
    best_branch = perf_sorted[0] if perf_sorted else None

    # Build 24-week (168 days) GitHub-style calendar grid ending today
    today = datetime.now(timezone.utc).date()
    days_count = 168
    start_date = today - timedelta(days=days_count - 1)
    max_rev = max((v["revenueRWF"] for v in daily_map.values()), default=0) or 1
    max_cnt = max((v["count"] for v in daily_map.values()), default=0) or 1

    heatmap = []
    for i in range(days_count):
        cur = start_date + timedelta(days=i)
        d_iso = cur.isoformat()
        info = daily_map.get(d_iso, {"count": 0, "revenueRWF": 0.0})
        cnt = info["count"]
        rev = info["revenueRWF"]
        if cnt == 0 and rev == 0:
            level = 0
        else:
            ratio = max(rev / max_rev if max_rev else 0, cnt / max_cnt if max_cnt else 0)
            level = 1 if ratio <= 0.25 else 2 if ratio <= 0.5 else 3 if ratio <= 0.75 else 4
        heatmap.append({
            "date": d_iso,
            "count": cnt,
            "revenueRWF": rev,
            "level": level,
        })

    # Resolve business registration date from owner user record or main branch
    owner_doc = user_doc
    if not owner_doc or (owner_doc.get("email") or "").strip().lower() != scope_key:
        owner_doc = db.users.find_one({"email": scope_key}) or user_doc or {}
    raw_registered_at = (
        owner_doc.get("created_at")
        or owner_doc.get("createdAt")
        or main_branch.get("createdAt")
        or ""
    )
    if isinstance(raw_registered_at, datetime):
        business_registered_at = raw_registered_at.date().isoformat()
    else:
        business_registered_at = str(raw_registered_at or "").strip()[:10]

    return success_response(
        data={
            "branches": perf_sorted,
            "bestBranch": best_branch,
            "heatmap": heatmap,
            "dailyActivity": {k: dict(v) for k, v in daily_map.items()},
            "dailyActivityByBranch": {
                bid: {d: dict(val) for d, val in dmap.items()}
                for bid, dmap in daily_by_branch.items()
            },
            "businessRegisteredAt": business_registered_at,
            "totalRevenueRWF": sum(b["revenueRWF"] for b in perf_sorted),
            "totalCogsRWF": sum(b["cogsRWF"] for b in perf_sorted),
            "totalGrossProfitRWF": sum(b["grossProfitRWF"] for b in perf_sorted),
            "totalExpensesRWF": sum(b["expensesRWF"] for b in perf_sorted),
            "totalNetProfitRWF": sum(b["netProfitRWF"] for b in perf_sorted),
            "totalStockValueRWF": sum(b["stockValueRWF"] for b in perf_sorted),
        },
        message="Branch analytics calculated.",
    )


def _parse_record_datetime(rec: dict) -> tuple[str, str, str, str]:
    """
    Extract (date_iso 'YYYY-MM-DD', time_str 'HH:MM', day_name 'Monday', sort_iso) from a record.
    Handles ISO YYYY-MM-DD, DD/MM/YYYY, and full ISO timestamps.
    """
    raw_ts = str(
        rec.get("timestamp")
        or rec.get("createdAt")
        or rec.get("updatedAt")
        or rec.get("openedAt")
        or rec.get("closedAt")
        or rec.get("date")
        or ""
    ).strip()
    raw_date_candidate = str(rec.get("date") or raw_ts or "").strip()
    date_iso = ""
    dt_obj = None
    if len(raw_date_candidate) >= 10:
        head10 = raw_date_candidate[:10]
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d"):
            try:
                dt_obj = datetime.strptime(head10, fmt).date()
                date_iso = dt_obj.isoformat()
                break
            except Exception:
                continue
    if not dt_obj and raw_ts:
        try:
            dt_obj = datetime.fromisoformat(raw_ts.replace("Z", "+00:00")).date()
            date_iso = dt_obj.isoformat()
        except Exception:
            dt_obj = None

    time_part = ""
    if "T" in raw_ts and len(raw_ts) >= 16:
        time_part = raw_ts[11:16]
    elif " " in raw_ts and len(raw_ts) >= 16:
        time_part = raw_ts[11:16]
    elif rec.get("time"):
        time_part = str(rec.get("time"))[:5]

    day_name = dt_obj.strftime("%A") if dt_obj else ""
    sort_iso = raw_ts if len(raw_ts) >= 10 else (f"{date_iso}T{time_part or '00:00'}:00" if date_iso else "")
    return date_iso, (time_part or "—"), day_name, sort_iso


def _matches_period_and_day(date_iso: str, day_name: str, period: str, day_of_week: str, today_date) -> bool:
    if day_of_week and day_of_week != "all":
        if not day_name or day_name.lower() != day_of_week.lower():
            return False
    if not period or period == "all":
        return True
    if len(date_iso) != 10:
        return False
    try:
        d_obj = datetime.strptime(date_iso, "%Y-%m-%d").date()
    except Exception:
        return False
    if period == "today":
        return d_obj == today_date
    if period == "7d":
        diff = (today_date - d_obj).days
        return 0 <= diff <= 7
    if period == "month":
        return d_obj.year == today_date.year and d_obj.month == today_date.month
    return True


@branches_bp.route("/intelligence", methods=["GET"])
def branch_executive_intelligence():
    """
    Business Owner Executive Branch Inspector & Multi-Branch Comparison Engine.
    Returns per-branch stock, quantity, cost/retail valuation, low-stock alerts,
    most-bought products, chronological action audit history (with day, date, time),
    and cross-branch profit/revenue comparison filtered by time period and day of week.
    """
    db = get_db()
    scope_key, user_doc = _resolve_scope_and_user(db)
    if _is_branch_manager(user_doc):
        return error_response(
            "Only the Business Owner can access the Multi-Branch Executive Intelligence Center.",
            status_code=403,
        )
    main_branch = _ensure_main_branch(db, scope_key, user_doc)

    raw_branches = list(db.branches.find({"scopeKey": scope_key}, {"_id": 0}))
    branches = [_sync_branch_manager_status(db, scope_key, _normalize_branch_doc(b)) for b in raw_branches]
    branches.sort(key=lambda b: (0 if b.get("isMain") or b.get("id") == "main" else 1, b.get("createdAt", "")))

    arch_id = (request.args.get("archId") or main_branch.get("architectureId") or "buy-and-sell").strip()
    period = (request.args.get("period") or "all").strip().lower()
    if period not in ("today", "7d", "month", "all"):
        period = "all"
    day_of_week = (request.args.get("dayOfWeek") or "all").strip().lower()
    valid_days = ("all", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
    if day_of_week not in valid_days:
        day_of_week = "all"

    today_date = datetime.now(timezone.utc).date()
    ws = db.workspaces.find_one({"scopeKey": scope_key, "architectureId": arch_id}, {"_id": 0}) or {}
    records = ws.get("records") or {}

    sales_list = (
        list(records.get("Sales") or [])
        + list(records.get("ServiceJobs") or [])
        + list(records.get("KitchenOrders") or [])
        + list(records.get("MixedSales") or [])
    )
    purchases_list = list(records.get("Purchases") or [])
    expenses_list = list(records.get("Expenses") or [])
    raw_catalog = list(records.get("Inventory") or []) + list(records.get("Products") or [])

    branch_ids = {b["id"] for b in branches}

    def _resolve_bid(rec: dict) -> str:
        b = str(rec.get("branchId") or "main").strip()
        return b if b in branch_ids else "main"

    # 1. Build deduplicated product catalog per branch
    catalog_by_branch: dict[str, dict[str, dict]] = {b["id"]: {} for b in branches}
    for prod in raw_catalog:
        if not isinstance(prod, dict):
            continue
        bid = _resolve_bid(prod)
        title = str(prod.get("title") or prod.get("name") or "").strip()
        if not title:
            continue
        dedup_key = title.lower()
        if dedup_key in catalog_by_branch[bid]:
            continue
        qty = float(
            prod.get("quantity")
            if prod.get("quantity") is not None
            else (prod.get("currentStock") if prod.get("currentStock") is not None else (prod.get("stock") or 0))
        )
        low_alert = float(prod.get("lowStockAlert") if prod.get("lowStockAlert") is not None else 5)
        cost_p = float(prod.get("purchasePriceRWF") or prod.get("unitCostRWF") or prod.get("costPerUnitRWF") or 0)
        sell_p = float(prod.get("sellingPriceRWF") or prod.get("unitPriceRWF") or prod.get("price") or 0)
        cost_val = round(max(0.0, qty) * cost_p)
        retail_val = round(max(0.0, qty) * (sell_p or cost_p))
        exp_margin = round(max(0.0, qty) * max(0.0, sell_p - cost_p))
        stock_status = "Out of Stock" if qty <= 0 else ("Low Stock" if qty <= low_alert else "In Stock")

        catalog_by_branch[bid][dedup_key] = {
            "id": str(prod.get("id") or ""),
            "title": title,
            "category": str(prod.get("category") or "General"),
            "sku": str(prod.get("sku") or prod.get("barcode") or ""),
            "unit": str(prod.get("unit") or "pcs"),
            "branchId": bid,
            "quantity": int(qty) if qty.is_integer() else qty,
            "lowStockAlert": int(low_alert) if low_alert.is_integer() else low_alert,
            "purchasePriceRWF": cost_p,
            "sellingPriceRWF": sell_p,
            "stockCostValuationRWF": cost_val,
            "stockRetailValuationRWF": retail_val,
            "expectedMarginRWF": exp_margin,
            "stockStatus": stock_status,
            "unitsSold": 0,
            "salesCount": 0,
            "salesRevenueRWF": 0.0,
            "profitEarnedRWF": 0.0,
        }

    # 2. Initialize per-branch aggregators
    intel_by_branch: dict[str, dict] = {}
    actions_by_branch: dict[str, list] = {b["id"]: [] for b in branches}
    sold_products_by_branch: dict[str, dict[str, dict]] = {b["id"]: {} for b in branches}
    cross_product_Perf: dict[str, dict] = {}

    for b in branches:
        bid = b["id"]
        prods = list(catalog_by_branch[bid].values())
        total_units = sum(float(p["quantity"] or 0) for p in prods)
        cost_val_sum = sum(float(p["stockCostValuationRWF"] or 0) for p in prods)
        retail_val_sum = sum(float(p["stockRetailValuationRWF"] or 0) for p in prods)
        margin_val_sum = sum(float(p["expectedMarginRWF"] or 0) for p in prods)
        low_cnt = sum(1 for p in prods if p["stockStatus"] == "Low Stock")
        oos_cnt = sum(1 for p in prods if p["stockStatus"] == "Out of Stock")

        intel_by_branch[bid] = {
            "id": bid,
            "name": b.get("name") or bid,
            "location": b.get("location") or "Rwanda",
            "isMain": bool(b.get("isMain") or bid == "main"),
            "status": b.get("status") or "Active",
            "manager": b.get("manager"),
            "permissions": b.get("permissions") or {},
            "productsCount": len(prods),
            "totalUnitsInStock": int(total_units) if float(total_units).is_integer() else round(total_units, 2),
            "stockCostValuationRWF": cost_val_sum,
            "stockRetailValuationRWF": retail_val_sum,
            "expectedStockMarginRWF": margin_val_sum,
            "lowStockCount": low_cnt,
            "outOfStockCount": oos_cnt,
            "salesCount": 0,
            "unitsSoldTotal": 0,
            "revenueRWF": 0.0,
            "costOfGoodsRWF": 0.0,
            "grossProfitRWF": 0.0,
            "purchasesRWF": 0.0,
            "expensesRWF": 0.0,
            "netProfitRWF": 0.0,
            "profitMarginPct": 0.0,
        }

    # 3. Process Sales (filtered by period & dayOfWeek)
    for s in sales_list:
        if not isinstance(s, dict):
            continue
        bid = _resolve_bid(s)
        d_iso, t_str, d_name, sort_iso = _parse_record_datetime(s)
        if not _matches_period_and_day(d_iso, d_name, period, day_of_week, today_date):
            continue

        amt = float(s.get("amountRWF") or s.get("totalAmount") or 0)
        qty = float(s.get("quantity") or 1) or 1.0
        p_title = str(s.get("productTitle") or s.get("title") or s.get("name") or "Sale Item").strip()
        p_key = p_title.lower()
        cat_entry = catalog_by_branch[bid].get(p_key)

        unit_cost = float(
            s.get("unitCostRWF")
            or s.get("purchasePriceRWF")
            or (cat_entry.get("purchasePriceRWF") if cat_entry else 0)
            or 0
        )
        explicit_profit = s.get("profitRWF")
        if explicit_profit is not None:
            sale_profit = float(explicit_profit)
            cogs = max(0.0, amt - sale_profit)
        elif unit_cost > 0:
            cogs = round(unit_cost * qty)
            sale_profit = amt - cogs
        else:
            cogs = round(amt * 0.65)
            sale_profit = amt - cogs

        st = intel_by_branch[bid]
        st["salesCount"] += 1
        st["unitsSoldTotal"] += int(qty) if qty.is_integer() else round(qty, 2)
        st["revenueRWF"] += amt
        st["costOfGoodsRWF"] += cogs
        st["grossProfitRWF"] += sale_profit

        if cat_entry:
            cat_entry["unitsSold"] += int(qty) if qty.is_integer() else round(qty, 2)
            cat_entry["salesCount"] += 1
            cat_entry["salesRevenueRWF"] += amt
            cat_entry["profitEarnedRWF"] += sale_profit

        sp = sold_products_by_branch[bid].setdefault(
            p_key,
            {
                "title": p_title,
                "category": (cat_entry or {}).get("category") or str(s.get("category") or "General"),
                "unitsSold": 0,
                "salesCount": 0,
                "revenueRWF": 0.0,
                "profitRWF": 0.0,
                "stockLeft": (cat_entry or {}).get("quantity", 0),
                "stockStatus": (cat_entry or {}).get("stockStatus", "In Stock"),
            },
        )
        sp["unitsSold"] += int(qty) if qty.is_integer() else round(qty, 2)
        sp["salesCount"] += 1
        sp["revenueRWF"] += amt
        sp["profitRWF"] += sale_profit

        cp = cross_product_Perf.setdefault(
            p_key,
            {
                "title": p_title,
                "totalUnitsSold": 0,
                "totalRevenueRWF": 0.0,
                "totalProfitRWF": 0.0,
                "byBranch": {},
            },
        )
        cp["totalUnitsSold"] += int(qty) if qty.is_integer() else round(qty, 2)
        cp["totalRevenueRWF"] += amt
        cp["totalProfitRWF"] += sale_profit
        b_perf = cp["byBranch"].setdefault(
            bid,
            {
                "branchId": bid,
                "branchName": st["name"],
                "unitsSold": 0,
                "revenueRWF": 0.0,
                "profitRWF": 0.0,
                "stockLeft": (cat_entry or {}).get("quantity", 0),
            },
        )
        b_perf["unitsSold"] += int(qty) if qty.is_integer() else round(qty, 2)
        b_perf["revenueRWF"] += amt
        b_perf["profitRWF"] += sale_profit

        actor = str(
            s.get("recordedByName")
            or s.get("createdBy")
            or s.get("cashierName")
            or (st["manager"] or {}).get("name")
            or "Branch Staff"
        )
        actions_by_branch[bid].append(
            {
                "id": str(s.get("id") or f"SAL-{len(actions_by_branch[bid])}"),
                "category": "sale",
                "actionLabel": "Sale Recorded",
                "title": f"{int(qty) if qty.is_integer() else qty}x {p_title}",
                "details": f"Customer: {s.get('customerName') or s.get('customer') or 'Walk-in'} · {s.get('paymentMethod') or 'Cash'}",
                "actorName": actor,
                "amountRWF": amt,
                "profitRWF": sale_profit,
                "date": d_iso,
                "time": t_str,
                "dayName": d_name or "—",
                "sortIso": sort_iso,
            }
        )

    # 4. Process Purchases & Expenses (filtered by period & dayOfWeek)
    for p in purchases_list:
        if not isinstance(p, dict):
            continue
        bid = _resolve_bid(p)
        d_iso, t_str, d_name, sort_iso = _parse_record_datetime(p)
        if not _matches_period_and_day(d_iso, d_name, period, day_of_week, today_date):
            continue
        amt = float(p.get("amountRWF") or 0)
        intel_by_branch[bid]["purchasesRWF"] += amt
        actor = str(p.get("recordedByName") or p.get("createdBy") or (intel_by_branch[bid]["manager"] or {}).get("name") or "Branch Staff")
        actions_by_branch[bid].append(
            {
                "id": str(p.get("id") or f"PUR-{len(actions_by_branch[bid])}"),
                "category": "purchase",
                "actionLabel": "Purchase / Restock",
                "title": str(p.get("title") or p.get("productTitle") or "Stock Purchase"),
                "details": f"Supplier: {p.get('supplierName') or p.get('supplier') or 'Vendor'}",
                "actorName": actor,
                "amountRWF": amt,
                "date": d_iso,
                "time": t_str,
                "dayName": d_name or "—",
                "sortIso": sort_iso,
            }
        )

    for e in expenses_list:
        if not isinstance(e, dict):
            continue
        bid = _resolve_bid(e)
        d_iso, t_str, d_name, sort_iso = _parse_record_datetime(e)
        if not _matches_period_and_day(d_iso, d_name, period, day_of_week, today_date):
            continue
        amt = float(e.get("amountRWF") or 0)
        intel_by_branch[bid]["expensesRWF"] += amt
        actor = str(e.get("recordedByName") or e.get("createdBy") or (intel_by_branch[bid]["manager"] or {}).get("name") or "Branch Staff")
        actions_by_branch[bid].append(
            {
                "id": str(e.get("id") or f"EXP-{len(actions_by_branch[bid])}"),
                "category": "expense",
                "actionLabel": "Expense Logged",
                "title": str(e.get("title") or e.get("category") or "Branch Expense"),
                "details": str(e.get("category") or e.get("paymentMethod") or "Operating Cost"),
                "actorName": actor,
                "amountRWF": amt,
                "date": d_iso,
                "time": t_str,
                "dayName": d_name or "—",
                "sortIso": sort_iso,
            }
        )

    # 5. Include Stock Transfers, Cashier Shifts, and Branch Audit Logs in the Action History
    for tr in db.branch_stock_transfers.find({"scopeKey": scope_key}, {"_id": 0}):
        bid = str(tr.get("branchId") or "").strip()
        if bid not in intel_by_branch:
            continue
        d_iso, t_str, d_name, sort_iso = _parse_record_datetime(tr)
        if not _matches_period_and_day(d_iso, d_name, period, day_of_week, today_date):
            continue
        items_str = ", ".join(f"{i.get('productTitle')} ({i.get('quantity')})" for i in (tr.get("items") or []))
        actions_by_branch[bid].append(
            {
                "id": str(tr.get("id") or "TRF"),
                "category": "transfer",
                "actionLabel": "HQ Stock Dispatched",
                "title": f"{tr.get('totalUnits', 0)} units received from Main HQ",
                "details": items_str + (f" · {tr.get('notes')}" if tr.get("notes") else ""),
                "actorName": str(tr.get("dispatchedBy") or "Business Owner"),
                "amountRWF": 0,
                "date": d_iso,
                "time": t_str,
                "dayName": d_name or "—",
                "sortIso": sort_iso,
            }
        )

    for sh in db.cashier_shifts.find({"scopeKey": scope_key}, {"_id": 0}):
        bid = str(sh.get("branchId") or "main").strip()
        if bid not in intel_by_branch:
            continue
        d_iso, t_str, d_name, sort_iso = _parse_record_datetime(sh)
        if not _matches_period_and_day(d_iso, d_name, period, day_of_week, today_date):
            continue
        is_closed = str(sh.get("status") or "").lower() == "closed"
        actions_by_branch[bid].append(
            {
                "id": str(sh.get("id") or "SHF"),
                "category": "shift",
                "actionLabel": "Cashier Shift Closed" if is_closed else "Cashier Shift Opened",
                "title": f"Float: {float(sh.get('openingFloatRWF') or 0):,.0f} RWF"
                + (f" · Variance: {float(sh.get('varianceRWF') or 0):+,.0f} RWF" if is_closed else ""),
                "details": str(sh.get("closingNotes") or sh.get("notes") or "Drawer shift activity"),
                "actorName": str(sh.get("cashierName") or "Cashier"),
                "amountRWF": float(sh.get("countedCashRWF") or sh.get("openingFloatRWF") or 0),
                "date": d_iso,
                "time": t_str,
                "dayName": d_name or "—",
                "sortIso": sort_iso,
            }
        )

    for al in db.branch_audit_logs.find({"scopeKey": scope_key}, {"_id": 0}):
        bid = str(al.get("branchId") or "main").strip()
        if bid not in intel_by_branch:
            continue
        d_iso, t_str, d_name, sort_iso = _parse_record_datetime(al)
        if not _matches_period_and_day(d_iso, d_name, period, day_of_week, today_date):
            continue
        act_label = str(al.get("actionType") or al.get("action") or "Branch Audit").replace("_", " ").title()
        actions_by_branch[bid].append(
            {
                "id": f"AUD-{sort_iso}-{len(actions_by_branch[bid])}",
                "category": "audit",
                "actionLabel": act_label,
                "title": str(al.get("productTitle") or al.get("targetName") or al.get("branchName") or act_label),
                "details": str(al.get("summary") or al.get("reason") or al.get("targetEmail") or "Security & catalog audit"),
                "actorName": str(al.get("managerName") or al.get("actorEmail") or "Staff"),
                "amountRWF": 0,
                "date": d_iso,
                "time": t_str,
                "dayName": d_name or "—",
                "sortIso": sort_iso,
            }
        )

    # 6. Finalize per-branch structures
    branches_output = []
    for b in branches:
        bid = b["id"]
        st = intel_by_branch[bid]
        st["netProfitRWF"] = round(st["grossProfitRWF"] - st["expensesRWF"], 2)
        st["profitMarginPct"] = round((st["netProfitRWF"] / st["revenueRWF"]) * 100, 1) if st["revenueRWF"] > 0 else 0.0

        branch_prods = list(catalog_by_branch[bid].values())
        branch_prods.sort(key=lambda p: (p["unitsSold"], p["profitEarnedRWF"], p["stockRetailValuationRWF"]), reverse=True)
        st["products"] = branch_prods
        st["lowStockItems"] = [p for p in branch_prods if p["stockStatus"] in ("Low Stock", "Out of Stock")]

        top_sold = sorted(
            sold_products_by_branch[bid].values(),
            key=lambda x: (x["unitsSold"], x["profitRWF"], x["revenueRWF"]),
            reverse=True,
        )
        st["mostBoughtProducts"] = top_sold[:50]
        st["topProduct"] = top_sold[0] if top_sold else None
        st["restockRecommendations"] = [
            p for p in branch_prods
            if p["stockStatus"] in ("Low Stock", "Out of Stock") or (p["unitsSold"] > 0 and p["quantity"] <= p["unitsSold"])
        ][:8]

        acts = actions_by_branch[bid]
        acts.sort(key=lambda a: str(a.get("sortIso") or ""), reverse=True)
        st["actionsHistory"] = acts[:60]
        st["actionsCount"] = len(acts)
        branches_output.append(st)

    by_profit = sorted(branches_output, key=lambda x: (x["netProfitRWF"], x["revenueRWF"]), reverse=True)
    by_revenue = sorted(branches_output, key=lambda x: (x["revenueRWF"], x["salesCount"]), reverse=True)
    by_stock = sorted(branches_output, key=lambda x: x["stockCostValuationRWF"], reverse=True)

    cross_products_sorted = sorted(
        (
            {
                **cp,
                "byBranch": sorted(cp["byBranch"].values(), key=lambda x: (x["unitsSold"], x["profitRWF"]), reverse=True),
            }
            for cp in cross_product_Perf.values()
        ),
        key=lambda x: (x["totalUnitsSold"], x["totalProfitRWF"]),
        reverse=True,
    )[:12]

    return success_response(
        data={
            "period": period,
            "dayOfWeek": day_of_week,
            "architectureId": arch_id,
            "branches": branches_output,
            "comparison": {
                "mostProfitableBranch": by_profit[0] if by_profit else None,
                "topSellingBranch": by_revenue[0] if by_revenue else None,
                "highestStockBranch": by_stock[0] if by_stock else None,
                "totalCompanyRevenueRWF": sum(b["revenueRWF"] for b in branches_output),
                "totalCompanyNetProfitRWF": sum(b["netProfitRWF"] for b in branches_output),
                "totalCompanyStockCostRWF": sum(b["stockCostValuationRWF"] for b in branches_output),
                "totalCompanyStockRetailRWF": sum(b["stockRetailValuationRWF"] for b in branches_output),
                "totalCompanyLowStockCount": sum(b["lowStockCount"] + b["outOfStockCount"] for b in branches_output),
                "crossBranchTopProducts": cross_products_sorted,
            },
        },
        message="Executive branch intelligence loaded.",
    )

