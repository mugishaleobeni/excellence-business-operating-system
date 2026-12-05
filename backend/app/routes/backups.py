"""
ExBOS 100% Free Per-User Data Backup & 1-Click Restore Engine.

Features:
- Compressed (gzip + base64) per-business snapshots stored in MongoDB `tenant_backups`.
- Automatic daily snapshot (1 per 24h per business) + manual snapshots + pre-restore safety snapshots.
- Retention pruning (keeps last 15 snapshots per business to stay lightweight on free Atlas).
- 1-click Cloud Restore AND Upload .json File Restore (both auto-save a safety backup first).
- Strict Owner-only RBAC & tenant isolation (Branch Managers blocked with 403).
"""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
import json
import logging
from typing import Any

from flask import Blueprint, g, request
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from app.database import get_db
from app.utils.responses import error_response, serialize_doc, success_response

logger = logging.getLogger(__name__)

backups_bp = Blueprint("backups", __name__, url_prefix="/api/v1/backups")

MAX_BACKUPS_PER_TENANT = 15
BACKUP_SCHEMA_VERSION = "1.0"


def _resolve_owner_actor(db) -> tuple[dict | None, str, bool]:
    """Return (user_doc, owner_scope, is_branch_manager)."""
    email = ""
    try:
        verify_jwt_in_request(optional=True)
        ident = get_jwt_identity()
        if isinstance(ident, str) and ident.strip():
            email = ident.strip().lower()
    except Exception:
        pass
    if not email:
        email = str(getattr(g, "authenticated_email", "") or "").strip().lower()
    if not email:
        return None, "", False

    user_doc = db.users.find_one({"email": email})
    if not isinstance(user_doc, dict):
        return None, "", False

    role_lower = str(user_doc.get("role") or "").strip().lower()
    is_mgr = bool(user_doc.get("assignedBranchId")) or (
        "manager" in role_lower and "owner" not in role_lower
    )
    owner_scope = str(user_doc.get("ownerScopeKey") or email).strip().lower()
    return user_doc, owner_scope, is_mgr


def _collect_tenant_payload(db, scope_key: str) -> tuple[dict[str, Any], dict[str, int]]:
    """Collect all operational collections belonging to this tenant."""
    def _clean_many(col_name: str, query: dict) -> list[dict]:
        col = getattr(db, col_name, None)
        if col is None:
            return []
        rows = []
        for d in col.find(query):
            c = serialize_doc(d)
            c.pop("_id", None)
            rows.append(c)
        return rows

    workspaces = _clean_many("workspaces", {"scopeKey": scope_key})
    branches = _clean_many("branches", {"scopeKey": scope_key})
    commitments = _clean_many("commitments", {"scopeKey": scope_key})
    transactions = _clean_many("transactions", {"scopeKey": scope_key})
    tax_profiles = _clean_many("tax_profiles", {"scopeKey": scope_key})

    biz_doc = db.businesses.find_one({"email": scope_key})
    business = serialize_doc(biz_doc) if isinstance(biz_doc, dict) else {}
    business.pop("_id", None)

    products_count = 0
    sales_count = 0
    expenses_count = 0
    for ws in workspaces:
        recs = ws.get("records") if isinstance(ws.get("records"), dict) else {}
        products_count += len(recs.get("Inventory") or []) + len(recs.get("Products") or [])
        sales_count += len(recs.get("Sales") or []) + len(recs.get("MixedSales") or [])
        expenses_count += len(recs.get("Expenses") or [])

    counts = {
        "workspaces": len(workspaces),
        "branches": len(branches),
        "products": products_count,
        "sales": sales_count,
        "expenses": expenses_count,
        "commitments": len(commitments),
        "transactions": len(transactions),
    }

    payload = {
        "exbosBackupVersion": BACKUP_SCHEMA_VERSION,
        "scopeKey": scope_key,
        "businessName": business.get("name") or (workspaces[0].get("businessName") if workspaces else "ExBOS Business"),
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "recordCounts": counts,
        "data": {
            "business": business,
            "workspaces": workspaces,
            "branches": branches,
            "commitments": commitments,
            "transactions": transactions,
            "tax_profiles": tax_profiles,
        },
    }
    return payload, counts


def create_tenant_backup(
    db,
    scope_key: str,
    label: str = "",
    source: str = "manual",
    created_by: str = "",
) -> dict[str, Any]:
    """Create a gzip-compressed snapshot in db.tenant_backups and prune old backups beyond retention."""
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    payload, counts = _collect_tenant_payload(db, scope_key)

    raw_bytes = json.dumps(payload, separators=(",", ":"), default=str).encode("utf-8")
    checksum = hashlib.sha256(raw_bytes).hexdigest()
    gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
    b64_payload = base64.b64encode(gz_bytes).decode("ascii")

    backup_id = f"BKP-{int(now_dt.timestamp() * 1000)}"
    friendly_label = label.strip() or (
        f"Auto Daily Backup ({now_dt.strftime('%Y-%m-%d')})"
        if source == "auto_daily"
        else f"Manual Backup ({now_dt.strftime('%Y-%m-%d %H:%M')})"
    )

    doc = {
        "id": backup_id,
        "scopeKey": scope_key,
        "businessName": payload.get("businessName") or "ExBOS Business",
        "label": friendly_label,
        "source": source,
        "createdBy": created_by or scope_key,
        "createdAt": now_iso,
        "version": BACKUP_SCHEMA_VERSION,
        "sizeBytes": len(gz_bytes),
        "rawBytes": len(raw_bytes),
        "checksumSha256": checksum,
        "recordCounts": counts,
        "payloadGzipB64": b64_payload,
    }
    db.tenant_backups.insert_one(dict(doc))

    # Retention pruning: keep only the newest MAX_BACKUPS_PER_TENANT backups per business
    try:
        all_for_tenant = list(
            db.tenant_backups.find({"scopeKey": scope_key}, {"id": 1, "createdAt": 1})
            .sort("createdAt", -1)
        )
        if len(all_for_tenant) > MAX_BACKUPS_PER_TENANT:
            stale_ids = [b["id"] for b in all_for_tenant[MAX_BACKUPS_PER_TENANT:] if b.get("id")]
            if stale_ids:
                db.tenant_backups.delete_many({"scopeKey": scope_key, "id": {"$in": stale_ids}})
    except Exception:
        pass

    meta = {k: v for k, v in doc.items() if k != "payloadGzipB64"}
    return meta


def _decompress_backup_doc(doc: dict) -> dict[str, Any]:
    b64_str = str(doc.get("payloadGzipB64") or "")
    if not b64_str:
        raise ValueError("Backup payload is empty.")
    gz_bytes = base64.b64decode(b64_str.encode("ascii"))
    raw_bytes = gzip.decompress(gz_bytes)
    expected_sha = str(doc.get("checksumSha256") or "")
    if expected_sha and hashlib.sha256(raw_bytes).hexdigest() != expected_sha:
        raise ValueError("Backup checksum verification failed (file may be corrupted).")
    return json.loads(raw_bytes.decode("utf-8"))


def _apply_restore_payload(db, scope_key: str, payload: dict[str, Any], actor_email: str) -> dict[str, Any]:
    """
    Safely restore a tenant's collections from a verified ExBOS backup payload.
    Always creates a pre-restore safety backup first so no data is ever permanently overwritten.
    """
    data = payload.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("workspaces"), list):
        raise ValueError("Invalid ExBOS backup file format (missing data.workspaces).")

    # 1. Always save a safety snapshot before overwriting current data
    safety_meta = create_tenant_backup(
        db=db,
        scope_key=scope_key,
        label=f"Safety Backup Before Restore ({datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M')})",
        source="pre_restore_safety",
        created_by=actor_email,
    )

    restored_counts = {}
    collection_keys = ("workspaces", "branches", "commitments", "transactions", "tax_profiles")
    for col_name in collection_keys:
        items = data.get(col_name)
        if not isinstance(items, list):
            continue
        col = getattr(db, col_name, None)
        if col is None:
            continue
        col.delete_many({"scopeKey": scope_key})
        inserted = 0
        for item in items:
            if not isinstance(item, dict):
                continue
            doc_copy = dict(item)
            doc_copy.pop("_id", None)
            doc_copy["scopeKey"] = scope_key  # Strictly enforce tenant isolation on restore
            col.insert_one(doc_copy)
            inserted += 1
        restored_counts[col_name] = inserted

    return {
        "restoredCounts": restored_counts,
        "safetyBackupId": safety_meta["id"],
        "restoredFrom": payload.get("exportedAt") or "",
    }


def ensure_daily_backup_if_due(db, scope_key: str) -> dict[str, Any] | None:
    """Create today's automatic daily backup if the tenant has none in the last 24 hours."""
    try:
        latest = db.tenant_backups.find_one(
            {"scopeKey": scope_key, "source": "auto_daily"},
            {"createdAt": 1, "id": 1},
            sort=[("createdAt", -1)],
        )
        if latest and latest.get("createdAt"):
            last_dt = datetime.fromisoformat(str(latest["createdAt"]).replace("Z", "+00:00"))
            if datetime.now(timezone.utc) - last_dt < timedelta(hours=24):
                return None
        return create_tenant_backup(
            db=db,
            scope_key=scope_key,
            source="auto_daily",
            created_by="system",
        )
    except Exception as exc:
        logger.debug("ensure_daily_backup_if_due skipped for %s: %s", scope_key, exc)
        return None


@backups_bp.route("", methods=["GET"])
def list_my_backups():
    """List the business owner's saved cloud backups (and ensure today's auto-daily backup exists)."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can access data backups.", status_code=403)

    ensure_daily_backup_if_due(db, owner_scope)

    docs = list(
        db.tenant_backups.find({"scopeKey": owner_scope}, {"_id": 0, "payloadGzipB64": 0})
        .sort("createdAt", -1)
        .limit(MAX_BACKUPS_PER_TENANT)
    )
    return success_response(
        data={
            "backups": docs,
            "retentionLimit": MAX_BACKUPS_PER_TENANT,
            "autoDailyEnabled": True,
        }
    )


@backups_bp.route("/create", methods=["POST"])
def create_manual_backup():
    """Create an instant manual cloud backup for the authenticated business owner."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can create data backups.", status_code=403)

    payload = request.get_json(silent=True) or {}
    label = str(payload.get("label") or "").strip()[:120]
    meta = create_tenant_backup(
        db=db,
        scope_key=owner_scope,
        label=label,
        source="manual",
        created_by=str(user_doc.get("email") or owner_scope),
    )
    return success_response(
        data=meta,
        message="Full business backup saved safely.",
        status_code=201,
    )


@backups_bp.route("/<string:backup_id>/download", methods=["GET"])
def download_backup_json(backup_id: str):
    """Download a full decompressed JSON backup file (scoped strictly to the owner)."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can download backups.", status_code=403)

    doc = db.tenant_backups.find_one({"id": backup_id, "scopeKey": owner_scope})
    if not isinstance(doc, dict):
        return error_response("Backup not found.", status_code=404)

    try:
        full_payload = _decompress_backup_doc(doc)
    except Exception as exc:
        return error_response(f"Could not read backup: {exc}", status_code=500)

    return success_response(
        data={
            "backupId": backup_id,
            "filename": f"exbos-backup-{str(doc.get('createdAt') or '')[:10]}-{backup_id}.json",
            "payload": full_payload,
        }
    )


@backups_bp.route("/<string:backup_id>/restore", methods=["POST"])
def restore_from_cloud_backup(backup_id: str):
    """1-click restore from a saved cloud backup (auto-saves a pre-restore safety backup first)."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can restore backups.", status_code=403)

    doc = db.tenant_backups.find_one({"id": backup_id, "scopeKey": owner_scope})
    if not isinstance(doc, dict):
        return error_response("Backup not found.", status_code=404)

    try:
        full_payload = _decompress_backup_doc(doc)
        result = _apply_restore_payload(
            db=db,
            scope_key=owner_scope,
            payload=full_payload,
            actor_email=str(user_doc.get("email") or owner_scope),
        )
    except ValueError as exc:
        return error_response(str(exc), status_code=400)
    except Exception as exc:
        return error_response(f"Restore failed: {exc}", status_code=500)

    return success_response(
        data=result,
        message=f"Business data restored from {doc.get('label', backup_id)}. A safety backup of your previous state was saved automatically.",
    )


@backups_bp.route("/restore-file", methods=["POST"])
def restore_from_uploaded_file():
    """Restore business data from a user-uploaded ExBOS .json backup file."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can restore backups.", status_code=403)

    body = request.get_json(silent=True) or {}
    backup_payload = body.get("payload") if isinstance(body.get("payload"), dict) else body
    try:
        result = _apply_restore_payload(
            db=db,
            scope_key=owner_scope,
            payload=backup_payload,
            actor_email=str(user_doc.get("email") or owner_scope),
        )
    except ValueError as exc:
        return error_response(str(exc), status_code=400)
    except Exception as exc:
        return error_response(f"Restore failed: {exc}", status_code=500)

    return success_response(
        data=result,
        message="Business data restored from your uploaded backup file. A safety backup was saved automatically.",
    )


@backups_bp.route("/<string:backup_id>", methods=["DELETE"])
def delete_backup(backup_id: str):
    """Delete a saved cloud backup belonging to the authenticated business owner."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can delete backups.", status_code=403)

    res = db.tenant_backups.delete_one({"id": backup_id, "scopeKey": owner_scope})
    if res.deleted_count == 0:
        return error_response("Backup not found.", status_code=404)
    return success_response(message="Backup deleted.")
