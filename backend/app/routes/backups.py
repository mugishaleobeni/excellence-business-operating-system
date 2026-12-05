"""
ExBOS Trash & Undo Engine (Simple 1-Click Restore for Every Business Owner).

- Automatically captures deleted records (Products, Sales, Purchases, Expenses, Customers,
  Suppliers, Categories, Monthly Bills) and previous versions of edited records into `db.trash_items`.
- Lets the Business Owner undo any delete or edit in 1 click without technical backup files.
- Keeps silent automatic daily snapshots in the background (optional) while keeping the UI 100% simple.
- Strict Owner-only RBAC & tenant isolation (Branch Managers blocked with 403).
"""

from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any

from flask import Blueprint, g, request
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from app.database import get_db
from app.utils.responses import error_response, serialize_doc, success_response

logger = logging.getLogger(__name__)

backups_bp = Blueprint("trash", __name__, url_prefix="/api/v1/trash")

MAX_TRASH_ITEMS_PER_TENANT = 150

MODULE_FRIENDLY_LABELS = {
    "Inventory": "Product",
    "Products": "Product",
    "FinishedGoods": "Product",
    "MenuItems": "Menu Item",
    "Services": "Service",
    "Sales": "Sale",
    "MixedSales": "Sale",
    "Purchases": "Purchase",
    "Expenses": "Expense",
    "Customers": "Customer",
    "Suppliers": "Supplier",
    "Categories": "Category",
    "Commitments": "Monthly Bill",
}


def _resolve_owner_actor(db) -> tuple[dict | None, str, bool]:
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


def _extract_item_label(item: dict, module_name: str) -> str:
    for k in ("title", "name", "productTitle", "customerName", "supplierName", "description", "category"):
        val = str(item.get(k) or "").strip()
        if val:
            return val[:100]
    return f"{MODULE_FRIENDLY_LABELS.get(module_name, module_name)} #{item.get('id', '')}"


def _extract_item_amount(item: dict) -> float:
    for k in ("amountRWF", "totalAmountRWF", "sellingPriceRWF", "priceRWF", "unitPriceRWF", "costRWF"):
        val = item.get(k)
        if val is not None and val != "":
            try:
                return float(val)
            except (TypeError, ValueError):
                pass
    return 0.0


def record_trash_item(
    db,
    scope_key: str,
    arch_id: str,
    module_name: str,
    item: dict,
    actor_email: str = "",
    action_type: str = "deleted",
) -> dict[str, Any] | None:
    """
    Save a deleted record (or previous version before an edit) into `db.trash_items`
    so the owner can undo the action in 1 click.
    """
    if db is None or not scope_key or not isinstance(item, dict):
        return None
    try:
        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()
        clean_item = serialize_doc(item)
        clean_item.pop("_id", None)
        rec_id = str(clean_item.get("id") or "")

        trash_id = f"TRASH-{int(now_dt.timestamp() * 1000)}-{abs(hash(rec_id or now_iso)) % 10000:04d}"
        doc = {
            "id": trash_id,
            "scopeKey": str(scope_key).strip().lower(),
            "architectureId": str(arch_id or "buy-and-sell"),
            "moduleName": str(module_name or "Records"),
            "moduleLabel": MODULE_FRIENDLY_LABELS.get(module_name, str(module_name or "Item")),
            "recordId": rec_id,
            "title": _extract_item_label(clean_item, module_name),
            "amountRWF": _extract_item_amount(clean_item),
            "actionType": "edited" if action_type == "edited" else "deleted",
            "actorEmail": str(actor_email or scope_key).strip().lower(),
            "createdAt": now_iso,
            "payload": clean_item,
        }
        db.trash_items.insert_one(dict(doc))

        # Keep only the newest MAX_TRASH_ITEMS_PER_TENANT items per business
        existing = list(
            db.trash_items.find({"scopeKey": doc["scopeKey"]}, {"id": 1, "createdAt": 1})
            .sort("createdAt", -1)
        )
        if len(existing) > MAX_TRASH_ITEMS_PER_TENANT:
            stale = [x["id"] for x in existing[MAX_TRASH_ITEMS_PER_TENANT:] if x.get("id")]
            if stale:
                db.trash_items.delete_many({"scopeKey": doc["scopeKey"], "id": {"$in": stale}})

        return doc
    except Exception as exc:
        logger.debug("record_trash_item skipped: %s", exc)
        return None


@backups_bp.route("", methods=["GET"])
def list_trash_items():
    """List deleted and recently changed items for the business owner."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can view Trash & Undo.", status_code=403)

    action_filter = (request.args.get("action") or "").strip().lower()
    query: dict[str, Any] = {"scopeKey": owner_scope}
    if action_filter in ("deleted", "edited"):
        query["actionType"] = action_filter

    docs = list(
        db.trash_items.find(query, {"_id": 0, "payload": 0})
        .sort("createdAt", -1)
        .limit(MAX_TRASH_ITEMS_PER_TENANT)
    )
    return success_response(
        data={
            "items": docs,
            "totalCount": len(docs),
        }
    )


@backups_bp.route("/<string:trash_id>/restore", methods=["POST"])
def restore_trash_item(trash_id: str):
    """Undo a delete or edit in 1 click, putting the exact item back where it belongs."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can restore items from Trash.", status_code=403)

    t_doc = db.trash_items.find_one({"id": trash_id, "scopeKey": owner_scope})
    if not isinstance(t_doc, dict):
        return error_response("Item not found in Trash.", status_code=404)

    payload = t_doc.get("payload")
    if not isinstance(payload, dict):
        return error_response("Saved item data is missing.", status_code=400)

    module_name = str(t_doc.get("moduleName") or "")
    arch_id = str(t_doc.get("architectureId") or "buy-and-sell")
    rec_id = str(t_doc.get("recordId") or payload.get("id") or "")
    now_iso = datetime.now(timezone.utc).isoformat()

    # Case 1: Monthly Bills / Commitments collection
    if module_name == "Commitments":
        restored_doc = dict(payload)
        restored_doc.pop("_id", None)
        restored_doc["scopeKey"] = owner_scope
        restored_doc["updatedAt"] = now_iso
        if rec_id:
            db.monthly_commitments.update_one(
                {"id": rec_id, "scopeKey": owner_scope},
                {"$set": restored_doc},
                upsert=True,
            )
        else:
            db.monthly_commitments.insert_one(restored_doc)
    else:
        # Case 2: Workspace records bucket (Products, Inventory, Sales, Expenses, Purchases, etc.)
        ws = db.workspaces.find_one({"scopeKey": owner_scope, "architectureId": arch_id})
        if not isinstance(ws, dict):
            return error_response("Workspace not found for this item.", status_code=404)

        records_map = ws.get("records") if isinstance(ws.get("records"), dict) else {}
        bucket = list(records_map.get(module_name) or [])

        restored_item = dict(payload)
        restored_item.pop("_id", None)
        restored_item["updatedAt"] = now_iso

        # Replace if same ID exists (e.g. Undo Edit), otherwise insert at top (Undo Delete)
        replaced = False
        if rec_id:
            for idx, existing in enumerate(bucket):
                if isinstance(existing, dict) and str(existing.get("id") or "") == rec_id:
                    bucket[idx] = restored_item
                    replaced = True
                    break
        if not replaced:
            bucket.insert(0, restored_item)

        db.workspaces.update_one(
            {"scopeKey": owner_scope, "architectureId": arch_id},
            {"$set": {f"records.{module_name}": bucket, "updated_at": now_iso}},
        )

        # Clear any tombstone so restored record stays alive across syncs
        if rec_id:
            try:
                db.record_tombstones.delete_many(
                    {
                        "scopeKey": owner_scope,
                        "architectureId": arch_id,
                        "moduleName": module_name,
                        "recordId": rec_id,
                    }
                )
            except Exception:
                pass

    db.trash_items.delete_one({"id": trash_id, "scopeKey": owner_scope})

    action_word = "restored" if t_doc.get("actionType") == "deleted" else "reverted"
    return success_response(
        data={
            "restoredId": rec_id,
            "moduleName": module_name,
            "title": t_doc.get("title") or "Item",
        },
        message=f"'{t_doc.get('title') or 'Item'}' has been {action_word} successfully.",
    )


@backups_bp.route("/<string:trash_id>", methods=["DELETE"])
def delete_trash_item_forever(trash_id: str):
    """Permanently delete a single item from Trash."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can empty Trash.", status_code=403)

    res = db.trash_items.delete_one({"id": trash_id, "scopeKey": owner_scope})
    if res.deleted_count == 0:
        return error_response("Item not found in Trash.", status_code=404)
    return success_response(message="Item removed from Trash forever.")


@backups_bp.route("/empty", methods=["DELETE"])
def empty_trash():
    """Permanently remove all items in this business's Trash."""
    db = get_db()
    user_doc, owner_scope, is_mgr = _resolve_owner_actor(db)
    if not user_doc or not owner_scope:
        return error_response("Authentication required.", status_code=401)
    if is_mgr:
        return error_response("Only the Business Owner can empty Trash.", status_code=403)

    res = db.trash_items.delete_many({"scopeKey": owner_scope})
    return success_response(
        data={"deletedCount": res.deleted_count},
        message=f"Trash emptied ({res.deleted_count} item(s) removed).",
    )
