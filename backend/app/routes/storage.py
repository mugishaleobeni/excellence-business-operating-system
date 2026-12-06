import logging
from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request
from app.database import get_db, serialize_doc
from app.routes.workspaces import _sync_bucket_to_module_records
from app.schemas.workspace_schemas import StorageSnapshotSchema
from app.seed_defaults import (
    DEFAULT_INTEGRATIONS,
    DEFAULT_PLATINUM_PROGRAM,
    DEFAULT_PRICING_PLANS,
    MODULE_RECORD_BUCKETS,
    create_empty_record_buckets,
    get_default_workspaces,
)
from app.utils.responses import validate_json

logger = logging.getLogger("app.persistence")
storage_bp = Blueprint("storage", __name__, url_prefix="/api/storage")


from app.utils.scope import resolve_scope_key as _resolve_scope_key


def _get_config_val(db, key: str, default):
    doc = db.platform_config.find_one({"key": key})
    if doc and "value" in doc:
        return serialize_doc(doc["value"])
    return default


def _set_config_val(db, key: str, value, now_iso: str) -> None:
    db.platform_config.update_one(
        {"key": key},
        {"$set": {"key": key, "value": value, "updated_at": now_iso}},
        upsert=True,
    )


@storage_bp.route("", methods=["GET"])
@storage_bp.route("/", methods=["GET"])
def get_storage_snapshot():
    """
    Hydrate full application state for ExbosContext.jsx on initial load.
    Reads directly from MongoDB collections (workspaces, transactions, businesses, platform_config).
    """
    db = get_db()
    scope_key = _resolve_scope_key(db)

    # Resolve live authenticated actor profile directly from db.users so any WhatsApp
    # Super Admin action (revoke, reject, approve, plan change, suspend, delete) takes
    # immediate effect on the user's open Web Dashboard without requiring re-login.
    live_current_user = None
    try:
        verify_jwt_in_request(optional=True)
        jwt_email = get_jwt_identity()
        if isinstance(jwt_email, str) and jwt_email.strip():
            actor_email = jwt_email.strip().lower()
            actor_doc = db.users.find_one({"email": actor_email})
            if not actor_doc:
                return (
                    jsonify(
                        {
                            "success": False,
                            "error": "Your account has been removed by the platform administrator.",
                            "code": "ACCOUNT_DELETED",
                        }
                    ),
                    401,
                )
            actor_status = str(actor_doc.get("accountStatus") or "Active").strip().lower()
            if actor_status in ("suspended", "deactivated", "deleted"):
                reason = (
                    actor_doc.get("suspensionReason")
                    or "Your account has been suspended by the platform administrator."
                )
                return (
                    jsonify(
                        {
                            "success": False,
                            "error": f"Account suspended: {reason}",
                            "code": "ACCOUNT_SUSPENDED",
                        }
                    ),
                    403,
                )
            from app.routes.auth import _strip_sensitive_user_fields

            live_current_user = _strip_sensitive_user_fields(actor_doc)
    except Exception:
        live_current_user = None

    # 0. Load deletion tombstones per architecture so deleted products or categories NEVER resurrect
    tombstones_by_arch: dict[str, set[str]] = {}
    if scope_key and scope_key != "default":
        for td in db.deleted_records.find({"scopeKey": scope_key}):
            t_arch = str(td.get("architectureId") or "buy-and-sell")
            t_id = str(td.get("id") or "")
            if t_id:
                tombstones_by_arch.setdefault(t_arch, set()).add(t_id)
            t_cat = str(td.get("categoryName") or "").strip().lower()
            if t_cat:
                tombstones_by_arch.setdefault(t_arch, set()).add(f"cat-name:{t_cat}")

    def _is_tombstoned(arch_id_val: str, bucket_val: str, item_val) -> bool:
        t_set = tombstones_by_arch.get(arch_id_val)
        if not t_set:
            return False
        if isinstance(item_val, dict):
            iid = str(item_val.get("id") or "")
            if iid and iid in t_set:
                return True
            if bucket_val == "Categories":
                c_low = str(item_val.get("name") or item_val.get("title") or "").strip().lower()
                if c_low and f"cat-name:{c_low}" in t_set:
                    return True
        elif isinstance(item_val, str) and bucket_val == "Categories":
            c_low = item_val.strip().lower()
            if c_low and f"cat-name:{c_low}" in t_set:
                return True
        return False

    # 1. Assemble all 6 architecture workspaces and union with db.module_records
    workspaces_map = get_default_workspaces()
    cursor = db.workspaces.find({"scopeKey": scope_key})
    for ws_doc in cursor:
        clean_ws = serialize_doc(ws_doc)
        arch_id = clean_ws.get("architectureId")
        clean_ws.pop("_id", None)
        clean_ws.pop("scopeKey", None)
        if arch_id:
            records_obj = clean_ws.get("records")
            if not isinstance(records_obj, dict):
                records_obj = create_empty_record_buckets()
            else:
                for b in MODULE_RECORD_BUCKETS:
                    raw_b_list = records_obj.get(b, [])
                    if isinstance(raw_b_list, list):
                        records_obj[b] = [
                            it for it in raw_b_list if not _is_tombstoned(arch_id, b, it)
                        ]
                    else:
                        records_obj[b] = []
            clean_ws["records"] = records_obj
            workspaces_map[arch_id] = {**workspaces_map.get(arch_id, {}), **clean_ws}

    # Ensure every record in db.module_records for this tenant is present in the snapshot
    if scope_key and scope_key != "default":
        mod_cursor = db.module_records.find({"scopeKey": scope_key}).sort("updated_at", -1)
        for mdoc in mod_cursor:
            clean_m = serialize_doc(mdoc)
            clean_m.pop("_id", None)
            clean_m.pop("scopeKey", None)
            m_arch = clean_m.get("architectureId") or "buy-and-sell"
            m_bucket = clean_m.get("bucket") or "Inventory"
            m_id = str(clean_m.get("id") or "")
            if not m_id or m_arch not in workspaces_map:
                continue
            if _is_tombstoned(m_arch, m_bucket, clean_m):
                continue
            ws_records = workspaces_map[m_arch].setdefault("records", create_empty_record_buckets())
            target_buckets = [m_bucket]
            if m_bucket in ("Products", "FinishedGoods", "Stock", "Inventory"):
                if "Inventory" not in target_buckets:
                    target_buckets.append("Inventory")
            for tb in target_buckets:
                b_list = ws_records.setdefault(tb, [])
                if not any(str(x.get("id") or "") == m_id for x in b_list if isinstance(x, dict)):
                    b_list.insert(0, clean_m)

    # Cap embedded Inventory/Products in /api/storage to 500 items per architecture so
    # 100k-1M+ product accounts never blow up JSON payload size or Render RAM; full catalog
    # is fetched 50/page via GET /api/v1/workspaces/<arch_id>/catalog.
    EMBEDDED_STORAGE_CAP = 500
    catalog_meta: dict[str, dict] = {}
    for a_id, ws_obj in workspaces_map.items():
        recs = ws_obj.get("records") if isinstance(ws_obj, dict) else None
        if isinstance(recs, dict):
            inv_arr = recs.get("Inventory") or []
            prod_arr = recs.get("Products") or []
            if len(inv_arr) > EMBEDDED_STORAGE_CAP:
                recs["Inventory"] = inv_arr[:EMBEDDED_STORAGE_CAP]
            if len(prod_arr) > EMBEDDED_STORAGE_CAP:
                recs["Products"] = prod_arr[:EMBEDDED_STORAGE_CAP]
            indexed_total = 0
            if scope_key and scope_key != "default":
                try:
                    indexed_total = int(
                        db.products.count_documents({"scopeKey": scope_key, "architectureId": a_id})
                    )
                except Exception:
                    indexed_total = 0
            effective_total = max(indexed_total, len(inv_arr))
            catalog_meta[a_id] = {
                "totalProducts": effective_total,
                "embeddedCount": len(recs.get("Inventory") or []),
                "paginated": effective_total > EMBEDDED_STORAGE_CAP,
            }

    # 2. Load recent financial ledger transactions (STRICTLY isolated to authenticated tenant scope_key; never return all users' transactions when scope_key is default!)
    if scope_key and scope_key != "default":
        tx_cursor = db.transactions.find({"scopeKey": scope_key}).sort("timestamp", -1).limit(500)
        transactions = []
        for tx in tx_cursor:
            clean_tx = serialize_doc(tx)
            clean_tx.pop("_id", None)
            transactions.append(clean_tx)
    else:
        transactions = []

    # 3. Load tenant businesses
    biz_cursor = db.businesses.find({}).sort("created_at", -1)
    businesses = []
    for biz in biz_cursor:
        clean_biz = serialize_doc(biz)
        clean_biz.pop("_id", None)
        businesses.append(clean_biz)

    # 4. Load active user snapshot and platform configurations
    # Tenant-scoped configs (saved_analyses, integrations, export_history) are isolated per scope_key
    # so one business's Gmail/Drive/Export history never leaks to another business.
    active_user = _get_config_val(db, "active_user_snapshot", None)
    pricing_plans = _get_config_val(db, "pricing_plans", DEFAULT_PRICING_PLANS)
    platinum_program = _get_config_val(db, "platinum_program", DEFAULT_PLATINUM_PROGRAM)
    super_admin_broadcast = _get_config_val(db, "super_admin_broadcast", None)

    scoped_suffix = f":{scope_key}" if scope_key and scope_key != "default" else ""
    saved_analyses = _get_config_val(db, f"saved_analyses{scoped_suffix}", [])
    integrations = _get_config_val(db, f"integrations{scoped_suffix}", DEFAULT_INTEGRATIONS)
    export_history = _get_config_val(db, f"export_history{scoped_suffix}", [])

    snapshot = {
        "workspaces": workspaces_map,
        "catalogMeta": catalog_meta,
        "transactions": transactions,
        "user": active_user,
        "currentUser": live_current_user,
        "businesses": businesses,
        "pricingPlans": pricing_plans,
        "platinumProgram": platinum_program,
        "superAdminBroadcast": super_admin_broadcast,
        "savedAnalyses": saved_analyses,
        "integrations": integrations,
        "exportHistory": export_history,
        "savedAt": int(datetime.now(timezone.utc).timestamp() * 1000),
    }
    return jsonify(snapshot), 200


@storage_bp.route("", methods=["POST"])
@storage_bp.route("/", methods=["POST"])
@validate_json(StorageSnapshotSchema)
def save_storage_snapshot(validated_data: StorageSnapshotSchema):
    """
    Persist the debounced state snapshot from ExbosContext.jsx into MongoDB collections.
    Note: Tenant businesses (`db.businesses`) are managed exclusively by `/api/v1/auth/register`
    and `/api/v1/admin/businesses` so browser snapshots can never re-insert deleted or demo businesses.
    """
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    scope_key = _resolve_scope_key(db, fallback_user=validated_data.user)

    if scope_key == "default":
        return jsonify({"success": True, "skipped": "no_authenticated_scope", "timestamp": now_ms}), 200

    user_arch = None
    if isinstance(validated_data.user, dict):
        user_arch = validated_data.user.get("architectureId")
    if not user_arch:
        u_doc = db.users.find_one({"email": scope_key})
        if u_doc:
            user_arch = u_doc.get("architectureId")

    # 1. Persist workspaces (only for the user's active architecture or workspaces with records)
    if validated_data.workspaces and isinstance(validated_data.workspaces, dict):
        for arch_id, ws_data in validated_data.workspaces.items():
            if not isinstance(ws_data, dict):
                continue
            existing_ws = db.workspaces.find_one(
                {"scopeKey": scope_key, "architectureId": arch_id}
            )
            incoming_records = ws_data.get("records")
            has_any_records = isinstance(incoming_records, dict) and any(
                isinstance(v, list) and len(v) > 0 for v in incoming_records.values()
            )
            if arch_id != user_arch and not existing_ws and not has_any_records:
                continue

            if isinstance(incoming_records, dict) and existing_ws:
                existing_records = existing_ws.get("records") or {}
                merged_records = dict(existing_records)
                # Load tombstones of explicitly deleted records so stale snapshots NEVER resurrect them
                tombstone_ids: set[str] = set()
                for td in db.deleted_records.find({"scopeKey": scope_key, "architectureId": arch_id}):
                    if td.get("id"):
                        tombstone_ids.add(str(td.get("id")))
                    if td.get("categoryName"):
                        tombstone_ids.add(f"cat-name:{str(td.get('categoryName')).strip().lower()}")

                # Query live IDs in db.module_records for this architecture so a stale snapshot from
                # another device (e.g. PC vs Phone PWA) never wipes out records added on the other device.
                live_mod_docs = list(
                    db.module_records.find(
                        {"scopeKey": scope_key, "architectureId": arch_id}
                    )
                )
                live_by_bucket: dict[str, dict[str, dict]] = {}
                for ldoc in live_mod_docs:
                    c_doc = serialize_doc(ldoc)
                    c_doc.pop("_id", None)
                    c_doc.pop("scopeKey", None)
                    b_name = c_doc.get("bucket") or "Inventory"
                    r_id = str(c_doc.get("id") or "")
                    if r_id and r_id not in tombstone_ids:
                        live_by_bucket.setdefault(b_name, {})[r_id] = c_doc
                        if b_name in ("Products", "FinishedGoods", "Stock"):
                            live_by_bucket.setdefault("Inventory", {})[r_id] = c_doc

                for bucket_name, bucket_items in incoming_records.items():
                    if not isinstance(bucket_items, list):
                        continue
                    seen_ids: set[str] = set()
                    seen_cat_names: set[str] = set()
                    combined_bucket: list[dict] = []
                    for item in bucket_items:
                        if isinstance(item, str) and bucket_name == "Categories":
                            c_low = item.strip().lower()
                            if not c_low or f"cat-name:{c_low}" in tombstone_ids:
                                continue
                            item = {"id": f"cat-{c_low.replace(' ', '-')}", "name": item.strip(), "status": "Active"}
                        if not isinstance(item, dict):
                            continue
                        iid = str(item.get("id") or "")
                        if iid and iid in tombstone_ids:
                            continue
                        if bucket_name == "Categories":
                            c_low = str(item.get("name") or item.get("title") or "").strip().lower()
                            if c_low and f"cat-name:{c_low}" in tombstone_ids:
                                continue
                            if c_low:
                                if c_low in seen_cat_names:
                                    continue
                                seen_cat_names.add(c_low)
                        if iid:
                            seen_ids.add(iid)
                        combined_bucket.append(item)

                    # For Categories, incoming_records["Categories"] is the complete authoritative list;
                    # never re-insert categories from db.module_records that the user deleted!
                    if bucket_name != "Categories":
                        for live_id, live_item in live_by_bucket.get(bucket_name, {}).items():
                            if live_id not in seen_ids and live_id not in tombstone_ids:
                                combined_bucket.insert(0, live_item)
                                seen_ids.add(live_id)

                    merged_records[bucket_name] = combined_bucket
                    _sync_bucket_to_module_records(
                        db, scope_key, arch_id, bucket_name, combined_bucket, now_iso
                    )
                ws_data = {**ws_data, "records": merged_records}
            elif isinstance(incoming_records, dict):
                for bucket_name, bucket_items in incoming_records.items():
                    if isinstance(bucket_items, list):
                        _sync_bucket_to_module_records(
                            db, scope_key, arch_id, bucket_name, bucket_items, now_iso
                        )

            # Ensure enabledActivities matches the user's architecture unless hybrid
            if arch_id != "hybrid" and ws_data.get("enabledActivities") == ["buy-and-sell", "services"]:
                ws_data["enabledActivities"] = [arch_id]

            payload = {
                **ws_data,
                "architectureId": arch_id,
                "scopeKey": scope_key,
                "updated_at": now_iso,
            }
            payload.pop("_id", None)
            db.workspaces.update_one(
                {"scopeKey": scope_key, "architectureId": arch_id},
                {"$set": payload},
                upsert=True,
            )

    # 2. Persist non-demo transactions
    if validated_data.transactions is not None:
        for tx in validated_data.transactions:
            if not isinstance(tx, dict):
                continue
            created_by = str(tx.get("createdBy") or "")
            tx_id = str(tx.get("id") or f"TX-{now_ms}")
            if "demo" in created_by.lower() or tx_id in {
                "TX-2148",
                "TX-3823",
                "TX-9004",
                "TX-9003",
                "TX-9002",
                "TX-9001",
            }:
                continue
            tx_payload = {
                **tx,
                "id": tx_id,
                "scopeKey": scope_key,
                "updated_at": now_iso,
            }
            tx_payload.pop("_id", None)
            db.transactions.update_one(
                {"scopeKey": scope_key, "id": tx_id},
                {"$set": tx_payload},
                upsert=True,
            )

    # 3. Persist user snapshot & platform configs (NEVER upsert db.businesses from client localStorage)
    if validated_data.user is not None:
        _set_config_val(db, "active_user_snapshot", validated_data.user, now_iso)
    if validated_data.pricingPlans is not None:
        _set_config_val(db, "pricing_plans", validated_data.pricingPlans, now_iso)
    if validated_data.platinumProgram is not None:
        _set_config_val(db, "platinum_program", validated_data.platinumProgram, now_iso)
    if validated_data.superAdminBroadcast is not None:
        _set_config_val(
            db, "super_admin_broadcast", validated_data.superAdminBroadcast, now_iso
        )
    scoped_suffix = f":{scope_key}" if scope_key and scope_key != "default" else ""
    if validated_data.savedAnalyses is not None:
        _set_config_val(db, f"saved_analyses{scoped_suffix}", validated_data.savedAnalyses, now_iso)
    if validated_data.integrations is not None:
        _set_config_val(db, f"integrations{scoped_suffix}", validated_data.integrations, now_iso)
    if validated_data.exportHistory is not None:
        _set_config_val(db, f"export_history{scoped_suffix}", validated_data.exportHistory, now_iso)

    return jsonify({"success": True, "timestamp": now_ms}), 200


@storage_bp.route("/reset", methods=["POST"])
def reset_storage_snapshot():
    """
    Reset the user's architecture workspace and ledger transactions to a clean zero-base state.
    Matches ExbosContext.jsx resetWorkspaceData().
    """
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    scope_key = _resolve_scope_key(db)

    default_workspaces = get_default_workspaces()
    for arch_id, ws_payload in default_workspaces.items():
        doc = {
            **ws_payload,
            "scopeKey": scope_key,
            "architectureId": arch_id,
            "updated_at": now_iso,
        }
        db.workspaces.update_one(
            {"scopeKey": scope_key, "architectureId": arch_id},
            {"$set": doc},
            upsert=True,
        )

    tx_filter = {"scopeKey": scope_key} if scope_key != "default" else {}
    db.transactions.delete_many(tx_filter)
    db.module_records.delete_many({"scopeKey": scope_key})
    db.businesses.delete_many({"id": {"$in": ["BIZ-1001", "BIZ-1002", "BIZ-1003"]}})
    _set_config_val(db, "saved_analyses", [], now_iso)
    _set_config_val(db, "export_history", [], now_iso)
    _set_config_val(db, "super_admin_broadcast", None, now_iso)

    return jsonify({"success": True, "reset": True}), 200

