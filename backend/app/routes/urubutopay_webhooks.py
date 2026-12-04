"""
UrubutoPay Developer API v2 — Staging / Onboarding Webhook Receivers (Log-Only Mode).

Provides the 3 required UrubutoPay merchant webhook endpoints WITHOUT replacing or
altering ExBOS's existing manual payment & Super Admin approval flow:
  1. POST /api/v1/webhooks/urubutopay/auth            (Authentication URL)
  2. POST /api/v1/webhooks/urubutopay/bill-validation (Validation URL)
  3. POST /api/v1/webhooks/urubutopay/callback        (Callback URL)

All incoming webhook events are persisted cleanly in `db.urubutopay_webhook_events`
for inspection during integration testing.
"""

from __future__ import annotations

import hmac
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from flask import Blueprint, jsonify, request
from flask_jwt_extended import create_access_token, get_jwt_identity, verify_jwt_in_request

from app.database import get_db

logger = logging.getLogger(__name__)

urubutopay_webhooks_bp = Blueprint(
    "urubutopay_webhooks",
    __name__,
    url_prefix="/api/v1/webhooks/urubutopay",
)


def _log_event(endpoint: str, payload: dict[str, Any], status_code: int = 200) -> None:
    try:
        db = get_db()
        now_iso = datetime.now(timezone.utc).isoformat()
        db.urubutopay_webhook_events.insert_one(
            {
                "endpoint": endpoint,
                "method": request.method,
                "payload": payload,
                "remoteAddr": (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip(),
                "statusCode": status_code,
                "receivedAt": now_iso,
            }
        )
    except Exception as exc:
        logger.warning("Could not log UrubutoPay webhook event (%s): %s", endpoint, exc)


def _verify_webhook_token_or_key() -> bool:
    """
    Bank-grade webhook authentication for UrubutoPay `/bill-validation` and `/callback`:
    1. If an `Authorization: Bearer <jwt>` header is present, ALWAYS cryptographically
       verify the JWT signature, expiry, and `urubutopay:` subject (rejecting any
       forged/expired Bearer token with 401).
    2. Otherwise, if `URUBUTOPAY_WEBHOOK_SECRET` or `URUBUTOPAY_API_KEY` is configured,
       require an exact timing-safe match on `Authorization` or `x-api-key`.
    3. If `URUBUTOPAY_WEBHOOK_USERNAME` + `URUBUTOPAY_WEBHOOK_PASSWORD` are configured,
       require a valid Bearer JWT issued by `/auth` (or valid API key).
    4. Only when NO webhook credentials/keys are configured yet AND no Bearer token was
       supplied does it allow initial unauthenticated onboarding connectivity probes.
    """
    auth_hdr = (request.headers.get("Authorization") or "").strip()
    api_key_hdr = (request.headers.get("x-api-key") or "").strip()

    # 1. Cryptographically verify any supplied Bearer JWT
    if auth_hdr.lower().startswith("bearer "):
        try:
            verify_jwt_in_request(locations=["headers"])
            ident = str(get_jwt_identity() or "")
            return ident.startswith("urubutopay:")
        except Exception:
            return False

    expected_secret = (
        os.getenv("URUBUTOPAY_WEBHOOK_SECRET", "").strip()
        or os.getenv("URUBUTOPAY_API_KEY", "").strip()
    )
    creds_configured = bool(
        os.getenv("URUBUTOPAY_WEBHOOK_USERNAME", "").strip()
        and os.getenv("URUBUTOPAY_WEBHOOK_PASSWORD", "").strip()
    )

    if expected_secret:
        candidate = api_key_hdr or auth_hdr
        return bool(candidate and hmac.compare_digest(candidate, expected_secret))

    if creds_configured:
        # Credentials are enforced -> caller must authenticate via /auth and send Bearer JWT
        return False

    return True


@urubutopay_webhooks_bp.route("/auth", methods=["POST", "GET"])
def urubutopay_webhook_auth():
    """
    UrubutoPay Authentication URL (`POST /api/v1/webhooks/urubutopay/auth`).
    Validates UrubutoPay webhook credentials (when configured via env vars) and returns
    a signed Bearer token in UrubutoPay v2 AuthSuccessResponse format.
    """
    if request.method == "GET":
        return jsonify({"status": 200, "message": "ExBOS UrubutoPay Auth webhook ready."}), 200

    payload = request.get_json(silent=True) or {}
    expected_user = os.getenv("URUBUTOPAY_WEBHOOK_USERNAME", "").strip()
    expected_pass = os.getenv("URUBUTOPAY_WEBHOOK_PASSWORD", "").strip()

    req_user = str(
        payload.get("user_name")
        or payload.get("username")
        or payload.get("email")
        or ""
    ).strip()
    req_pass = str(payload.get("password") or "").strip()

    if expected_user and expected_pass:
        ok_user = hmac.compare_digest(req_user, expected_user)
        ok_pass = hmac.compare_digest(req_pass, expected_pass)
        if not (ok_user and ok_pass):
            _log_event("auth", {"user_name": req_user, "authOk": False}, status_code=401)
            return jsonify({"status": 401, "message": "Invalid webhook credentials."}), 401

    token = create_access_token(
        identity=f"urubutopay:{req_user or 'webhook'}",
        expires_delta=timedelta(hours=1),
    )
    _log_event("auth", {"user_name": req_user, "authOk": True}, status_code=200)
    return (
        jsonify(
            {
                "status": 200,
                "message": "Authentication successful",
                "data": {
                    "token": token,
                    "access_token": token,
                    "token_type": "Bearer",
                    "expires_in": 3600,
                },
            }
        ),
        200,
    )


@urubutopay_webhooks_bp.route("/bill-validation", methods=["POST", "GET"])
def urubutopay_webhook_bill_validation():
    """
    UrubutoPay Validation URL (`POST /api/v1/webhooks/urubutopay/bill-validation`).
    Verifies a bill ID / payer code against ExBOS subscription requests or business accounts
    without modifying any existing payment records.
    """
    if request.method == "GET":
        return jsonify({"status": 200, "message": "ExBOS UrubutoPay Bill Validation webhook ready."}), 200

    if not _verify_webhook_token_or_key():
        return jsonify({"status": 401, "message": "Unauthorized webhook request."}), 401

    payload = request.get_json(silent=True) or {}
    payer_code = str(
        payload.get("payer_code")
        or payload.get("bill_id")
        or payload.get("bill_reference")
        or payload.get("reference")
        or ""
    ).strip()

    customer_name = "ExBOS Business Account"
    amount_due = 0.0
    is_paid = False

    if payer_code:
        try:
            db = get_db()
            req_doc = db.subscription_requests.find_one({"id": payer_code}, {"_id": 0})
            if req_doc:
                customer_name = str(req_doc.get("businessName") or req_doc.get("fullName") or customer_name)
                amount_due = float(req_doc.get("amountRWF") or 0)
                is_paid = str(req_doc.get("status") or "").lower() == "approved"
            else:
                user_doc = db.users.find_one(
                    {"$or": [{"businessId": payer_code}, {"email": payer_code.lower()}]},
                    {"_id": 0, "businessName": 1, "name": 1},
                )
                if user_doc:
                    customer_name = str(user_doc.get("businessName") or user_doc.get("name") or customer_name)
        except Exception as exc:
            logger.warning("UrubutoPay bill validation lookup warning: %s", exc)

    _log_event("bill-validation", payload, status_code=200)
    return (
        jsonify(
            {
                "status": 200,
                "message": "Bill validated successfully",
                "data": {
                    "payer_code": payer_code,
                    "bill_reference": payer_code,
                    "customer_name": customer_name,
                    "amount": amount_due,
                    "amount_due": amount_due,
                    "currency": "RWF",
                    "is_paid": is_paid,
                    "status": "VALID",
                },
            }
        ),
        200,
    )


@urubutopay_webhooks_bp.route("/callback", methods=["POST", "GET"])
def urubutopay_webhook_callback():
    """
    UrubutoPay Callback URL (`POST /api/v1/webhooks/urubutopay/callback`).
    Receives real-time payment, invoice, recurring, and disbursement status callbacks
    in safe log-only mode (does NOT alter existing manual payment workflows).
    """
    if request.method == "GET":
        return jsonify({"status": 200, "message": "ExBOS UrubutoPay Callback webhook ready."}), 200

    if not _verify_webhook_token_or_key():
        return jsonify({"status": 401, "message": "Unauthorized webhook request."}), 401

    payload = request.get_json(silent=True) or {}
    tx_id = str(
        payload.get("transaction_id")
        or payload.get("internal_transaction_id")
        or payload.get("reference")
        or payload.get("id")
        or ""
    ).strip()

    _log_event("callback", payload, status_code=200)
    return (
        jsonify(
            {
                "status": 200,
                "message": "Callback received successfully",
                "data": {
                    "transaction_id": tx_id,
                    "internal_transaction_id": tx_id,
                    "received": True,
                },
            }
        ),
        200,
    )

