"""
ExBOS Interactive WhatsApp AI & Multimodal Service.

Provides:
- Fast natural-language intent & product variant/color/style extraction via NVIDIA NIM
  (`thinkingmachines/inkling-2-small` with `reasoning_effort: "low"`, ~3s latency).
- Image understanding (product photos, receipts, invoices, shelf stock) via multimodal Vision.
- Voice-note transcription (`.ogg`/opus WhatsApp audio) via Groq Whisper / OpenAI Whisper.

Security:
- All API keys are loaded strictly from environment variables (`NVIDIA_API_KEY`,
  `NVIDIA_FALLBACK_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`) — never hardcoded.
- AI NEVER writes directly to MongoDB; it only returns structured drafts that feed into
  the existing ExBOS `VERIFY BEFORE SAVING (YES / EDIT / NO)` confirmation cards.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any, Optional

import requests

logger = logging.getLogger(__name__)

NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
DEFAULT_PRIMARY_MODEL = "thinkingmachines/inkling-2-small"
DEFAULT_FALLBACK_MODEL = "mistralai/mistral-large-4-1t-a52b"


def is_whatsapp_ai_configured() -> bool:
    return bool(
        os.getenv("NVIDIA_API_KEY", "").strip()
        or os.getenv("NVIDIA_FALLBACK_API_KEY", "").strip()
    )


def is_whatsapp_asr_configured() -> bool:
    return bool(
        os.getenv("GROQ_API_KEY", "").strip()
        or os.getenv("OPENAI_API_KEY", "").strip()
    )


def _compact_catalog_lines(catalog: list[dict[str, Any]], max_items: int = 40) -> str:
    if not catalog:
        return "(Catalog is currently empty)"
    lines = []
    for idx, item in enumerate(catalog[:max_items], start=1):
        title = str(item.get("title") or item.get("name") or "").strip()
        color = str(item.get("color") or "").strip()
        style = str(item.get("style") or item.get("variant") or "").strip()
        meta_parts = [p for p in (color, style) if p]
        meta_str = f" [{' / '.join(meta_parts)}]" if meta_parts else ""
        price = item.get("sellingPriceRWF") or item.get("unitPriceRWF") or item.get("priceRWF") or 0
        qty = (
            item.get("currentStock")
            if item.get("currentStock") is not None
            else (item.get("quantity") if item.get("quantity") is not None else item.get("stock") or 0)
        )
        lines.append(f"{idx}. {title}{meta_str} | Sell: {int(float(price or 0))} RWF | Stock: {qty}")
    return "\n".join(lines)


def _extract_json_object(raw_text: str) -> Optional[dict[str, Any]]:
    text = str(raw_text or "").strip()
    if not text:
        return None
    # Strip markdown code fences if present
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        pass
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if match:
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except Exception:
            return None
    return None


def _call_nvidia_chat(
    messages: list[dict[str, Any]],
    *,
    timeout: int = 20,
    max_tokens: int = 1024,
) -> Optional[str]:
    primary_key = os.getenv("NVIDIA_API_KEY", "").strip()
    primary_model = os.getenv("NVIDIA_PRIMARY_MODEL", DEFAULT_PRIMARY_MODEL).strip() or DEFAULT_PRIMARY_MODEL
    fallback_key = os.getenv("NVIDIA_FALLBACK_API_KEY", "").strip()
    fallback_model = os.getenv("NVIDIA_FALLBACK_MODEL", DEFAULT_FALLBACK_MODEL).strip() or DEFAULT_FALLBACK_MODEL

    attempts: list[tuple[str, str]] = []
    if primary_key:
        attempts.append((primary_model, primary_key))
    if fallback_key:
        attempts.append((fallback_model, fallback_key))

    for model, api_key in attempts:
        try:
            resp = requests.post(
                NVIDIA_CHAT_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "messages": messages,
                    "temperature": 0.1,
                    "top_p": 1,
                    "max_tokens": max_tokens,
                    "reasoning_effort": "low",
                    "stream": False,
                },
                timeout=timeout,
            )
            if not resp.ok:
                logger.warning("NVIDIA NIM %s returned HTTP %s: %s", model, resp.status_code, resp.text[:200])
                continue
            data = resp.json() if resp.content else {}
            msg = (data.get("choices") or [{}])[0].get("message") or {}
            content = str(msg.get("content") or "").strip()
            if content:
                return content
        except Exception as exc:
            logger.warning("NVIDIA NIM %s request failed: %s", model, exc)
    return None


def interpret_whatsapp_text(
    text: str,
    catalog: list[dict[str, Any]],
    business_name: str = "ExBOS Business",
    lang: str = "en",
) -> Optional[dict[str, Any]]:
    """
    Parse free-form English or Kinyarwanda WhatsApp messages (including specific
    product piece / color / style / variant references) into a structured ExBOS action draft.
    """
    if not text or not is_whatsapp_ai_configured():
        return None

    catalog_ctx = _compact_catalog_lines(catalog)
    system_prompt = (
        "You are ExBOS WhatsApp POS intent parser for a business in Rwanda (English & Kinyarwanda). "
        "Given the user's message and their live product catalog, return ONLY valid JSON with these exact keys:\n"
        '{"intent":"sale|purchase|expense|add_product|stock_check|unknown",'
        '"productName":"","color":"","style":"","qty":0,"unitPriceRWF":0,"costPriceRWF":0,'
        '"amountRWF":0,"customer":"","paymentMethod":"","expenseTitle":"","summary":""}\n'
        "Rules:\n"
        "- If the user mentions a specific piece, color, size, or style (e.g. 'red medium Nike shoes' or 'isabune y ubururu'), "
        "populate productName, color, and style accurately.\n"
        "- Match paymentMethod to one of: Cash, MTN MoMo Business, Airtel Money, Bank Transfer, Customer Credit, or empty string.\n"
        "- Numbers must be plain numbers (no commas or currency text). If unknown, use 0 or empty string.\n"
        "- Output JSON ONLY. No markdown, no extra text."
    )
    user_prompt = (
        f"Business: {business_name}\n"
        f"Preferred Language: {lang}\n"
        f"Live Catalog:\n{catalog_ctx}\n\n"
        f"User Message: {text}"
    )

    raw = _call_nvidia_chat(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        timeout=18,
        max_tokens=1024,
    )
    return _extract_json_object(raw or "")


def interpret_whatsapp_image(
    data_uri: str,
    caption: str,
    catalog: list[dict[str, Any]],
    business_name: str = "ExBOS Business",
    lang: str = "en",
) -> Optional[dict[str, Any]]:
    """
    Analyze an uploaded WhatsApp photo (product on shelf, receipt, supplier bill, or customer item)
    using multimodal Vision and return structured ExBOS action JSON + short plain description.
    """
    if not data_uri or not is_whatsapp_ai_configured():
        return None

    catalog_ctx = _compact_catalog_lines(catalog)
    system_prompt = (
        "You are ExBOS WhatsApp Vision POS assistant for a business in Rwanda (English & Kinyarwanda). "
        "Analyze the uploaded photo and optional caption against the business catalog. "
        "Return ONLY valid JSON with these exact keys:\n"
        '{"intent":"sale|purchase|expense|add_product|stock_check|unknown",'
        '"description":"short 1-sentence description of what is in the photo",'
        '"productName":"","color":"","style":"","qty":1,"unitPriceRWF":0,"costPriceRWF":0,'
        '"amountRWF":0,"customer":"","paymentMethod":"","expenseTitle":""}\n'
        "Rules:\n"
        "- If it is a paper receipt or bill/invoice for an expense, set intent='expense', expenseTitle, and amountRWF.\n"
        "- If the caption says they sold the item(s), set intent='sale' and match the closest catalog productName + color/style.\n"
        "- If the caption says they bought/restocked the item(s), set intent='purchase'.\n"
        "- If it is a product photo with no sale/expense caption, set intent='add_product' and fill productName, color, and style.\n"
        "- Output JSON ONLY. No markdown, no extra text."
    )
    user_text = (
        f"Business: {business_name}\n"
        f"Language: {lang}\n"
        f"Caption: {caption or '(no caption)'}\n"
        f"Live Catalog:\n{catalog_ctx}"
    )

    raw = _call_nvidia_chat(
        [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": data_uri}},
                    {"type": "text", "text": user_text},
                ],
            },
        ],
        timeout=25,
        max_tokens=1024,
    )
    return _extract_json_object(raw or "")


def scan_daily_draft_sheet(
    *,
    data_uri: str = "",
    text: str = "",
    catalog: list[dict[str, Any]] = None,
    business_name: str = "ExBOS Business",
    lang: str = "en",
) -> Optional[dict[str, Any]]:
    """
    Scan a handwritten daily sales notebook photo, receipt sheet, voice transcript,
    or text draft and extract ALL individual sales, expenses, and purchases so the user
    can verify the full scanned list and save every entry to ExBOS in one YES reply.
    """
    if (not data_uri and not text) or not is_whatsapp_ai_configured():
        return None

    catalog_ctx = _compact_catalog_lines(catalog or [])
    system_prompt = (
        "You are ExBOS Daily Draft Sheet Scanner for a business in Rwanda (English & Kinyarwanda). "
        "Scan the uploaded notebook/draft photo (and/or text/voice transcript) and extract EVERY individual "
        "sale, purchase/restock, or expense written on the page. Return ONLY valid JSON:\n"
        '{"summary":"short 1-sentence summary of the page",'
        '"items":[{"type":"sale|expense|purchase","productName":"","color":"","style":"",'
        '"qty":1,"unitPriceRWF":0,"amountRWF":0,"customer":"","paymentMethod":"Cash","expenseTitle":""}]}\n'
        "Rules:\n"
        "- Extract EVERY line item visible on the page (up to 25 items).\n"
        "- For each sale: set type='sale', match productName (+ optional color/style) to the Live Catalog if possible, "
        "and fill qty, unitPriceRWF, and amountRWF (qty * unitPriceRWF).\n"
        "- For each expense: set type='expense', expenseTitle, and amountRWF.\n"
        "- For each purchase/restock: set type='purchase', productName, qty, and amountRWF.\n"
        "- If the photo/text has no individual line items (just a general note), return items: [] and a clear summary.\n"
        "- Numbers must be plain numbers (no commas or currency text). Output JSON ONLY."
    )
    user_prompt = (
        f"Business: {business_name}\n"
        f"Language: {lang}\n"
        f"Additional text/caption: {text or '(none)'}\n"
        f"Live Catalog:\n{catalog_ctx}"
    )

    if data_uri:
        user_content: Any = [
            {"type": "image_url", "image_url": {"url": data_uri}},
            {"type": "text", "text": user_prompt},
        ]
    else:
        user_content = user_prompt

    raw = _call_nvidia_chat(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        timeout=28,
        max_tokens=2048,
    )
    return _extract_json_object(raw or "")


def transcribe_whatsapp_audio(
    audio_bytes: bytes,
    mime_type: str = "audio/ogg",
    lang: str = "en",
) -> dict[str, Any]:
    """
    Transcribe a WhatsApp voice note (`.ogg`/opus, `.mp4`, `.mpeg`) to text.
    Uses Groq Whisper (`whisper-large-v3-turbo`) when `GROQ_API_KEY` is set,
    falling back to OpenAI Whisper (`whisper-1`) when `OPENAI_API_KEY` is set.
    """
    if not audio_bytes:
        return {"ok": False, "error": "Empty audio payload."}

    ext = "ogg"
    m_low = str(mime_type or "").lower()
    if "mp4" in m_low or "m4a" in m_low:
        ext = "m4a"
    elif "mpeg" in m_low or "mp3" in m_low:
        ext = "mp3"
    elif "wav" in m_low:
        ext = "wav"
    elif "webm" in m_low:
        ext = "webm"

    providers: list[tuple[str, str, str, str]] = []
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    if groq_key:
        providers.append(
            (
                "groq",
                "https://api.groq.com/openai/v1/audio/transcriptions",
                os.getenv("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo").strip() or "whisper-large-v3-turbo",
                groq_key,
            )
        )
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    if openai_key:
        providers.append(
            (
                "openai",
                "https://api.openai.com/v1/audio/transcriptions",
                os.getenv("OPENAI_WHISPER_MODEL", "whisper-1").strip() or "whisper-1",
                openai_key,
            )
        )

    if not providers:
        return {"ok": False, "error": "Voice transcription provider is not configured (set GROQ_API_KEY or OPENAI_API_KEY)."}

    for prov_name, url, model_name, api_key in providers:
        try:
            files = {"file": (f"voice.{ext}", audio_bytes, mime_type or "audio/ogg")}
            data = {"model": model_name}
            resp = requests.post(
                url,
                headers={"Authorization": f"Bearer {api_key}"},
                files=files,
                data=data,
                timeout=20,
            )
            if not resp.ok:
                logger.warning("Whisper ASR (%s) HTTP %s: %s", prov_name, resp.status_code, resp.text[:200])
                continue
            payload = resp.json() if resp.content else {}
            transcript = str(payload.get("text") or "").strip()
            if transcript:
                return {"ok": True, "transcript": transcript, "provider": prov_name}
        except Exception as exc:
            logger.warning("Whisper ASR (%s) failed: %s", prov_name, exc)

    return {"ok": False, "error": "Could not transcribe voice note."}

