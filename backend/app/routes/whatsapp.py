import logging
import os
import threading
import time
from datetime import datetime, timezone
from flask import Blueprint, current_app, request
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from app.database import get_db
from app.routes.super_admin import require_super_admin
from app.services.whatsapp_client import (
    build_wa_me_link,
    build_welcome_message,
    download_meta_media_as_data_uri,
    download_meta_media_bytes,
    get_session_window_status,
    get_whatsapp_delivery_config,
    is_meta_configured,
    normalize_phone,
    notify_registered_whatsapp_recipients,
    record_inbound_session,
    save_whatsapp_delivery_config,
    send_whatsapp_message,
)
from app.services.whatsapp_engine import (
    get_unpaid_customers_summary,
    handle_incoming_whatsapp_message,
    send_debt_reminders,
    verify_customer_payment,
)
from app.utils.responses import error_response, success_response

logger = logging.getLogger(__name__)
whatsapp_bp = Blueprint("whatsapp", __name__, url_prefix="/api/v1/whatsapp")


def _resolve_active_user(db):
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

    if email:
        user_doc = db.users.find_one({"email": email}, {"_id": 0})
        if user_doc:
            return user_doc

    snap = db.platform_config.find_one({"key": "active_user_snapshot"})
    if snap and isinstance(snap.get("value"), dict):
        snap_email = (snap["value"].get("email") or "").strip().lower()
        if snap_email:
            user_doc = db.users.find_one({"email": snap_email}, {"_id": 0})
            if user_doc:
                return user_doc

    return db.users.find_one({}, {"_id": 0}, sort=[("created_at", -1)])


@whatsapp_bp.route("/status", methods=["GET"])
def whatsapp_status():
    """Return Meta Cloud API readiness and user's WhatsApp connection status."""
    db = get_db()
    user_doc = _resolve_active_user(db)
    official_num = os.getenv("WHATSAPP_OFFICIAL_NUMBER", "+250 792 946 680")
    linked_phone = normalize_phone(user_doc.get("phone", "")) if user_doc else ""
    integ = None
    if user_doc:
        integ = db.integrations.find_one({"userEmail": user_doc.get("email")}, {"_id": 0})
    wa_integ = (integ or {}).get("whatsapp") or {}

    return success_response(
        data={
            "metaConfigured": is_meta_configured(),
            "officialNumber": official_num,
            "connected": bool(wa_integ.get("connected", bool(linked_phone))),
            "linkedBusinessPhone": wa_integ.get("linkedBusinessPhone") or linked_phone,
            "architectureId": (user_doc or {}).get("architectureId", "buy-and-sell"),
        },
        message="WhatsApp integration status fetched.",
    )


@whatsapp_bp.route("/webhook", methods=["GET"])
def verify_meta_webhook():
    """Meta WhatsApp Cloud API Webhook verification endpoint."""
    mode = request.args.get("hub.mode")
    token = request.args.get("hub.verify_token")
    challenge = request.args.get("hub.challenge")
    expected_token = os.getenv("WHATSAPP_VERIFY_TOKEN", "exbos-whatsapp-verify-2026")

    if mode == "subscribe" and token == expected_token:
        return str(challenge or ""), 200
    return error_response("Webhook verification token mismatch.", status_code=403)


@whatsapp_bp.route("/webhook", methods=["POST"])
def receive_meta_webhook():
    """Meta WhatsApp Cloud API incoming message webhook with HMAC-SHA256 signature verification."""
    import hashlib
    import hmac

    app_secret = (
        os.getenv("META_APP_SECRET")
        or os.getenv("WHATSAPP_APP_SECRET")
        or ""
    ).strip()
    if app_secret:
        sig_header = (request.headers.get("X-Hub-Signature-256") or "").strip()
        raw_body = request.get_data() or b""
        expected_sig = "sha256=" + hmac.new(
            app_secret.encode("utf-8"),
            raw_body,
            hashlib.sha256,
        ).hexdigest()
        if not sig_header or not hmac.compare_digest(sig_header, expected_sig):
            return error_response("Invalid Meta webhook signature.", status_code=403)

    db = get_db()
    payload = request.get_json(silent=True) or {}
    queued = []
    skipped_duplicates = 0
    now_ts = time.time()
    app_obj = current_app._get_current_object()

    # Collect only unseen, non-stale messages and atomically claim their Meta wamid
    # BEFORE returning 200 OK so Meta retries can NEVER produce duplicate replies.
    tasks_to_run: list[dict] = []

    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            for msg in value.get("messages") or []:
                from_phone = msg.get("from", "")
                msg_id = str(msg.get("id") or "").strip()
                msg_type = msg.get("type", "text")

                # Skip ancient stale webhook replays older than 15 minutes
                raw_ts = msg.get("timestamp")
                if raw_ts:
                    try:
                        if now_ts - float(raw_ts) > 900:
                            skipped_duplicates += 1
                            continue
                    except (TypeError, ValueError):
                        pass

                # Atomic idempotency gate on Meta message ID (wamid)
                if msg_id:
                    claim = db.whatsapp_processed_ids.update_one(
                        {"msgId": msg_id},
                        {
                            "$setOnInsert": {
                                "msgId": msg_id,
                                "from": normalize_phone(from_phone),
                                "createdAt": datetime.now(timezone.utc),
                            }
                        },
                        upsert=True,
                    )
                    if claim.upserted_id is None:
                        skipped_duplicates += 1
                        continue

                tasks_to_run.append({"msg": msg, "from_phone": from_phone, "msg_type": msg_type, "msg_id": msg_id})
                queued.append({"from": normalize_phone(from_phone), "msgId": msg_id})

    processed: list[dict[str, Any]] = []

    def _process_whatsapp_tasks(task_list: list[dict]):
        with app_obj.app_context():
            worker_db = get_db()
            for task in task_list:
                try:
                    msg = task["msg"]
                    from_phone = task["from_phone"]
                    msg_type = task["msg_type"]
                    text_body = ""
                    media_data = None
                    if msg_type == "text":
                        text_body = (msg.get("text") or {}).get("body", "")
                    elif msg_type == "interactive":
                        inter = msg.get("interactive") or {}
                        text_body = (
                            (inter.get("button_reply") or {}).get("id")
                            or (inter.get("list_reply") or {}).get("id")
                            or ""
                        )
                    elif msg_type == "image":
                        img_obj = msg.get("image") or {}
                        media_id = str(img_obj.get("id") or "").strip()
                        caption = str(img_obj.get("caption") or "").strip()
                        text_body = caption
                        downloaded = download_meta_media_as_data_uri(media_id) if media_id else None
                        media_data = {
                            "type": "image",
                            "mediaId": media_id,
                            "caption": caption,
                            "mimeType": (downloaded or {}).get("mimeType") or img_obj.get("mime_type") or "image/jpeg",
                            "dataUri": (downloaded or {}).get("dataUri") or "",
                            "tooLarge": bool((downloaded or {}).get("tooLarge")),
                        }
                    elif msg_type == "document":
                        doc_obj = msg.get("document") or {}
                        doc_mime = str(doc_obj.get("mime_type") or "").lower()
                        if doc_mime.startswith("image/"):
                            media_id = str(doc_obj.get("id") or "").strip()
                            caption = str(doc_obj.get("caption") or "").strip()
                            text_body = caption
                            downloaded = download_meta_media_as_data_uri(media_id) if media_id else None
                            media_data = {
                                "type": "image",
                                "mediaId": media_id,
                                "caption": caption,
                                "mimeType": (downloaded or {}).get("mimeType") or doc_mime,
                                "dataUri": (downloaded or {}).get("dataUri") or "",
                                "tooLarge": bool((downloaded or {}).get("tooLarge")),
                            }
                    elif msg_type == "audio":
                        aud_obj = msg.get("audio") or {}
                        media_id = str(aud_obj.get("id") or "").strip()
                        downloaded = download_meta_media_bytes(media_id) if media_id else None
                        media_data = {
                            "type": "audio",
                            "mediaId": media_id,
                            "mimeType": (downloaded or {}).get("mimeType") or aud_obj.get("mime_type") or "audio/ogg",
                            "bytes": (downloaded or {}).get("bytes") or b"",
                            "tooLarge": bool((downloaded or {}).get("tooLarge")),
                            "isVoice": bool(aud_obj.get("voice", True)),
                        }

                    if from_phone and (text_body or media_data):
                        record_inbound_session(worker_db, from_phone)
                        worker_db.whatsapp_messages.insert_one({
                            "direction": "inbound",
                            "msgId": task.get("msg_id") or "",
                            "from": normalize_phone(from_phone),
                            "message": text_body or ("[Voice Note]" if (media_data or {}).get("type") == "audio" else "[Image Attachment]"),
                            "hasMedia": bool(media_data),
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        })
                        engine_res = handle_incoming_whatsapp_message(
                            worker_db,
                            from_phone,
                            text_body,
                            media_data=media_data,
                        )
                        processed.append({"from": normalize_phone(from_phone), **engine_res})
                        send_whatsapp_message(
                            from_phone,
                            engine_res["reply"],
                            db=worker_db,
                            metadata={"action": engine_res.get("action"), "replyToMsgId": task.get("msg_id") or ""},
                            is_inbound_reply=True,
                        )
                except Exception as exc:
                    logger.exception("Async WhatsApp webhook task failed for %s: %s", task.get("from_phone"), exc)

    if tasks_to_run:
        if app_obj.config.get("TESTING"):
            _process_whatsapp_tasks(tasks_to_run)
        else:
            threading.Thread(
                target=_process_whatsapp_tasks,
                args=(tasks_to_run,),
                daemon=True,
            ).start()

    # Return 200 OK immediately (<50ms) so Meta never times out or retries duplicate deliveries
    resp_data: dict[str, Any] = {"queued": queued, "skippedDuplicates": skipped_duplicates}
    if app_obj.config.get("TESTING"):
        resp_data["processed"] = processed
    return success_response(
        data=resp_data,
        message="Webhook accepted.",
    )


@whatsapp_bp.route("/connect", methods=["POST"])
def connect_official_whatsapp():
    """Link user's phone to Official ExBOS WhatsApp and dispatch Welcome Message."""
    db = get_db()
    payload = request.get_json(silent=True) or {}
    user_doc = _resolve_active_user(db)
    if not user_doc:
        return error_response("Authenticated business user not found.", status_code=404)

    phone_input = payload.get("phone") or user_doc.get("phone") or ""
    normalized = normalize_phone(phone_input)
    if not normalized:
        return error_response("A valid WhatsApp phone number is required.", status_code=400)

    user_email = user_doc.get("email")
    arch_id = payload.get("architectureId") or user_doc.get("architectureId") or "buy-and-sell"
    business_name = user_doc.get("businessName") or user_doc.get("name") or "ExBOS Business"
    official_num = os.getenv("WHATSAPP_OFFICIAL_NUMBER", "+250 792 946 680")
    now_iso = datetime.now(timezone.utc).isoformat()

    db.users.update_one({"email": user_email}, {"$set": {"phone": normalized, "enableWhatsAppLink": True}})
    db.integrations.update_one(
        {"userEmail": user_email},
        {
            "$set": {
                "userEmail": user_email,
                "whatsapp": {
                    "id": "whatsapp",
                    "connected": True,
                    "officialNumber": official_num,
                    "linkedBusinessPhone": normalized,
                    "connectedAt": now_iso,
                },
                "updated_at": now_iso,
            }
        },
        upsert=True,
    )

    from app.services.whatsapp_super_admin import is_whatsapp_super_admin
    welcome_text = build_welcome_message(
        business_name,
        arch_id,
        official_num,
        is_super_admin=is_whatsapp_super_admin(user_doc, normalized),
    )
    delivery = send_whatsapp_message(
        normalized,
        welcome_text,
        db=db,
        metadata={"type": "welcome_message", "userEmail": user_email},
    )

    return success_response(
        data={
            "connected": True,
            "officialNumber": official_num,
            "linkedBusinessPhone": normalized,
            "welcomeMessage": welcome_text,
            "delivery": delivery,
        },
        message="Official ExBOS WhatsApp connected and welcome message dispatched.",
    )


@whatsapp_bp.route("/simulate", methods=["POST"])
@require_super_admin
def simulate_whatsapp_command():
    """Execute the deterministic WhatsApp engine directly from Dashboard Simulator."""
    db = get_db()
    payload = request.get_json(silent=True) or {}
    text = (payload.get("message") or "").strip()
    image_data_uri = (payload.get("imageDataUri") or "").strip()
    if not text and not image_data_uri:
        return error_response("Message text or imageDataUri is required.", status_code=400)

    media_data = None
    if image_data_uri:
        media_data = {
            "type": "image",
            "mediaId": "sim-image",
            "caption": text,
            "mimeType": "image/jpeg",
            "dataUri": image_data_uri,
            "tooLarge": False,
        }

    is_unregistered_sim = bool(payload.get("unregistered"))
    user_doc = None if is_unregistered_sim else _resolve_active_user(db)
    if not is_unregistered_sim and not user_doc:
        return error_response("No active business user found.", status_code=404)

    from_phone = payload.get("phone") or (user_doc or {}).get("phone") or "+250788000000"
    res = handle_incoming_whatsapp_message(
        db,
        from_phone,
        text,
        user_doc=user_doc,
        media_data=media_data,
    )
    return success_response(data=res, message="WhatsApp command processed.")


@whatsapp_bp.route("/unpaid", methods=["GET"])
def list_unpaid_customers():
    """List all unpaid / part-paid customers with products bought, paid, and remaining amounts."""
    db = get_db()
    user_doc = _resolve_active_user(db)
    if not user_doc:
        return error_response("User workspace not found.", status_code=404)

    scope_key = (user_doc.get("ownerScopeKey") or user_doc.get("email") or "").strip().lower()
    arch_id = request.args.get("archId") or user_doc.get("architectureId") or "buy-and-sell"
    role_str = str(user_doc.get("role") or "").strip().lower()
    assigned_branch = str(user_doc.get("assignedBranchId") or "").strip()
    branch_filter = assigned_branch if (role_str == "branch manager" or (assigned_branch and assigned_branch != "main")) else None
    items = get_unpaid_customers_summary(db, scope_key, arch_id, branch_id=branch_filter)
    return success_response(
        data={"unpaid": items, "count": len(items)},
        message="Unpaid customers fetched.",
    )


@whatsapp_bp.route("/reminders/send", methods=["POST"])
def send_reminders_route():
    """Send itemized WhatsApp debt reminders (single or bulk 'ALL')."""
    db = get_db()
    payload = request.get_json(silent=True) or {}
    user_doc = _resolve_active_user(db)
    if not user_doc:
        return error_response("User workspace not found.", status_code=404)

    scope_key = user_doc.get("email", "").strip().lower()
    arch_id = payload.get("archId") or user_doc.get("architectureId") or "buy-and-sell"
    business_name = user_doc.get("businessName") or user_doc.get("name") or "ExBOS Business"
    target_id = payload.get("targetId") or "ALL"

    res = send_debt_reminders(
        db,
        scope_key,
        arch_id,
        target_id=target_id,
        business_name=business_name,
    )
    return success_response(data=res, message="Debt reminders processed.")


@whatsapp_bp.route("/reminders/verify", methods=["POST"])
def verify_payment_route():
    """Business owner verifies customer payment -> clears from unpaid list & posts INFLOW."""
    db = get_db()
    payload = request.get_json(silent=True) or {}
    user_doc = _resolve_active_user(db)
    if not user_doc:
        return error_response("User workspace not found.", status_code=404)

    target_id = payload.get("targetId") or payload.get("recordId") or ""
    if not target_id:
        return error_response("targetId is required to verify payment.", status_code=400)

    scope_key = user_doc.get("email", "").strip().lower()
    arch_id = payload.get("archId") or user_doc.get("architectureId") or "buy-and-sell"
    amount = payload.get("amount")
    payment_method = payload.get("paymentMethod") or "MoMo / Cash"

    res = verify_customer_payment(
        db,
        scope_key,
        arch_id,
        target_id=str(target_id),
        amount=float(amount) if amount is not None else None,
        payment_method=payment_method,
        source="Dashboard",
    )
    if not res.get("ok"):
        return error_response(res.get("error", "Verification failed."), status_code=404)

    return success_response(data=res, message="Customer payment verified and ledger updated.")


def _send_whatsapp_message(db, scope_key: str, to_phone: str, message_text: str) -> bool:
    """Helper used by branches.py and other modules to send a WhatsApp notification."""
    res = send_whatsapp_message(
        to_phone,
        message_text,
        db=db,
        metadata={"scopeKey": scope_key},
    )
    return bool(res.get("sent"))


def _build_live_business_summary_text(db, user_doc: dict, arch_id: str) -> str:
    """Build a crisp, emoji-free executive WhatsApp summary of live business numbers."""
    scope_key = str(user_doc.get("ownerScopeKey") or user_doc.get("email") or "").strip().lower()
    biz_name = user_doc.get("businessName") or user_doc.get("name") or "ExBOS Business"
    ws = db.workspaces.find_one({"scopeKey": scope_key, "architectureId": arch_id}, {"_id": 0}) or {}
    records = ws.get("records") or {}
    sales = list(records.get("Sales") or [])
    expenses = list(records.get("Expenses") or [])
    products = list(records.get("Products") or records.get("Inventory") or [])

    total_sales = sum(float(s.get("amountRWF") or 0) for s in sales)
    total_paid = sum(float(s.get("paidAmountRWF") if s.get("paidAmountRWF") is not None else s.get("amountRWF") or 0) for s in sales)
    total_unpaid = sum(float(s.get("remainingAmountRWF") or 0) for s in sales)
    total_expenses = sum(float(e.get("amountRWF") or 0) for e in expenses)
    net_cash = total_paid - total_expenses
    low_stock = [
        p for p in products
        if float(p.get("quantity") if p.get("quantity") is not None else p.get("currentStock") or 0)
        <= float(p.get("lowStockAlert") or 5)
    ]

    return (
        f"*EXCELLENCE BOS — Live Business Summary*\n"
        f"Business: *{biz_name}*\n"
        f"Total Sales: *{int(round(total_sales)):,} RWF* ({len(sales)} records)\n"
        f"Payments Received: *{int(round(total_paid)):,} RWF*\n"
        f"Customer Credit Owed: *{int(round(total_unpaid)):,} RWF*\n"
        f"Total Expenses: *{int(round(total_expenses)):,} RWF*\n"
        f"Net Cash Position: *{int(round(net_cash)):,} RWF*\n"
        f"Low-Stock Alerts: *{len(low_stock)} item(s)*\n\n"
        f"Reply *0* for Menu or *5* for Full Report."
    )


@whatsapp_bp.route("/config", methods=["GET"])
@require_super_admin
def get_whatsapp_config_route():
    """Super Admin only: Return Hybrid Sandbox/Production config, Webhook info, Registered Recipients, and delivery logs."""
    db = get_db()
    user_doc = _resolve_active_user(db)
    cfg = get_whatsapp_delivery_config(db)
    official_num = os.getenv("WHATSAPP_OFFICIAL_NUMBER", "+250 792 946 680")
    verify_token = os.getenv("WHATSAPP_VERIFY_TOKEN", "exbos-whatsapp-verify-2026")
    public_api_base = (request.host_url or "https://exbos.onrender.com/").rstrip("/")
    webhook_url = f"{public_api_base}/api/v1/whatsapp/webhook"

    enriched_recipients = []
    for rec in cfg.get("registeredRecipients") or []:
        phone = normalize_phone(rec.get("phone", ""))
        if not phone:
            continue
        win = get_session_window_status(db, phone)
        enriched_recipients.append({
            **rec,
            "phone": phone,
            "sessionWindowOpen": win["sessionWindowOpen"],
            "windowHoursLeft": win["hoursRemaining"],
            "lastInboundAt": win["lastInboundAt"],
        })

    recent_logs = list(
        db.whatsapp_messages.find({}, {"_id": 0}).sort("timestamp", -1).limit(15)
    )

    return success_response(
        data={
            "mode": cfg.get("mode", "sandbox"),
            "metaConfigured": is_meta_configured(),
            "officialNumber": official_num,
            "webhookUrl": webhook_url,
            "verifyToken": verify_token,
            "registeredRecipients": enriched_recipients,
            "alerts": cfg.get("alerts") or {},
            "recentLogs": recent_logs,
            "activeUserEmail": (user_doc or {}).get("email", ""),
        },
        message="WhatsApp hybrid config loaded.",
    )


@whatsapp_bp.route("/config", methods=["PATCH"])
@require_super_admin
def update_whatsapp_config_route():
    """Toggle Sandbox vs Production mode and automated WhatsApp alert switches."""
    db = get_db()
    payload = request.get_json(silent=True) or {}
    cfg = get_whatsapp_delivery_config(db)

    if "mode" in payload:
        next_mode = str(payload.get("mode") or "sandbox").strip().lower()
        if next_mode not in ("sandbox", "production"):
            return error_response("Mode must be 'sandbox' or 'production'.", status_code=400)
        cfg["mode"] = next_mode

    if isinstance(payload.get("alerts"), dict):
        merged_alerts = dict(cfg.get("alerts") or {})
        for k, v in payload["alerts"].items():
            merged_alerts[k] = bool(v)
        cfg["alerts"] = merged_alerts

    saved = save_whatsapp_delivery_config(db, cfg)
    return success_response(data=saved, message=f"WhatsApp mode updated to {saved['mode'].upper()}.")


@whatsapp_bp.route("/recipients", methods=["POST"])
@require_super_admin
def add_registered_recipient_route():
    """Register a Meta-verified test/recipient phone number (up to 5 in Meta Sandbox, unlimited in Production)."""
    db = get_db()
    user_doc = _resolve_active_user(db)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone") or "")
    if not phone or len(phone) < 10:
        return error_response("Please enter a valid WhatsApp phone number (e.g. +250788123456).", status_code=400)

    label = str(payload.get("label") or "").strip() or "Registered Recipient"
    role = str(payload.get("role") or "owner").strip().lower()
    if role not in ("owner", "super_admin", "staff", "tester"):
        role = "owner"

    scope_key = str((user_doc or {}).get("ownerScopeKey") or (user_doc or {}).get("email") or "").strip().lower()
    cfg = get_whatsapp_delivery_config(db)
    recipients = [
        r for r in (cfg.get("registeredRecipients") or [])
        if normalize_phone(r.get("phone", "")) != phone
    ]
    recipients.insert(0, {
        "phone": phone,
        "label": label,
        "role": role,
        "scopeKey": scope_key,
        "addedAt": datetime.now(timezone.utc).isoformat(),
    })
    cfg["registeredRecipients"] = recipients
    save_whatsapp_delivery_config(db, cfg)
    win = get_session_window_status(db, phone)

    return success_response(
        data={
            "recipient": {
                **recipients[0],
                "sessionWindowOpen": win["sessionWindowOpen"],
                "windowHoursLeft": win["hoursRemaining"],
                "lastInboundAt": win["lastInboundAt"],
            },
            "count": len(recipients),
        },
        message=f"Registered {phone} ({label}) for live Meta WhatsApp delivery.",
        status_code=201,
    )


@whatsapp_bp.route("/recipients/<path:phone>", methods=["DELETE"])
@require_super_admin
def remove_registered_recipient_route(phone: str):
    """Remove a phone number from the Registered Recipients list."""
    db = get_db()
    target = normalize_phone(phone)
    cfg = get_whatsapp_delivery_config(db)
    before = len(cfg.get("registeredRecipients") or [])
    cfg["registeredRecipients"] = [
        r for r in (cfg.get("registeredRecipients") or [])
        if normalize_phone(r.get("phone", "")) != target
    ]
    save_whatsapp_delivery_config(db, cfg)
    return success_response(
        data={"removed": before - len(cfg["registeredRecipients"]), "phone": target},
        message=f"Removed {target} from registered recipients.",
    )


@whatsapp_bp.route("/test-send", methods=["POST"])
def test_send_whatsapp_route():
    """Send a live test WhatsApp message (custom text, hello_world template, or live summary) to a recipient."""
    db = get_db()
    user_doc = _resolve_active_user(db)
    payload = request.get_json(silent=True) or {}
    to_phone = normalize_phone(payload.get("phone") or (user_doc or {}).get("phone") or "")
    if not to_phone:
        return error_response("Destination phone number is required.", status_code=400)

    test_type = str(payload.get("testType") or "custom").strip().lower()
    arch_id = payload.get("architectureId") or (user_doc or {}).get("architectureId") or "buy-and-sell"
    force_template = test_type == "template"

    if test_type == "summary" and user_doc:
        message_text = _build_live_business_summary_text(db, user_doc, arch_id)
    elif test_type == "template":
        message_text = "Meta hello_world template ping from ExBOS."
    else:
        message_text = str(payload.get("message") or "").strip() or (
            "Hello from EXCELLENCE BOS! Your Meta WhatsApp Sandbox connection is active. "
            "Reply '0' to open your live ExBOS Business Menu."
        )

    delivery = send_whatsapp_message(
        to_phone,
        message_text,
        db=db,
        metadata={"type": f"test_{test_type}", "userEmail": (user_doc or {}).get("email", "")},
        force_template=force_template,
    )
    return success_response(
        data=delivery,
        message=f"WhatsApp test processed ({delivery.get('status')}).",
    )


@whatsapp_bp.route("/daily-summary", methods=["POST"])
def send_daily_summary_route():
    """Send a live Executive Business Summary to all registered owner WhatsApp numbers."""
    db = get_db()
    user_doc = _resolve_active_user(db)
    if not user_doc:
        return error_response("Authenticated business user not found.", status_code=404)

    payload = request.get_json(silent=True) or {}
    arch_id = payload.get("architectureId") or user_doc.get("architectureId") or "buy-and-sell"
    scope_key = str(user_doc.get("ownerScopeKey") or user_doc.get("email") or "").strip().lower()
    summary_text = _build_live_business_summary_text(db, user_doc, arch_id)

    deliveries = notify_registered_whatsapp_recipients(
        db,
        alert_type="dailySummary",
        message_text=summary_text,
        scope_key=scope_key,
        target_roles=["owner", "super_admin"],
    )
    if not deliveries:
        fallback_phone = normalize_phone(user_doc.get("phone") or "")
        return success_response(
            data={
                "deliveries": [],
                "summaryText": summary_text,
                "waMeLink": build_wa_me_link(fallback_phone, summary_text) if fallback_phone else "",
            },
            message="No registered WhatsApp recipients found yet. Add your phone to Registered Recipients first.",
        )

    return success_response(
        data={"deliveries": deliveries, "summaryText": summary_text},
        message=f"Live business summary sent to {len(deliveries)} registered recipient(s).",
    )

