"""
Comprehensive Unit Tests for ExBOS WhatsApp AI & Multimodal Service (`app.services.whatsapp_ai`):
- API key configuration checks (NVIDIA NIM & Groq/OpenAI Whisper ASR)
- Catalog compaction with color/style/variant metadata & max_items cap
- Robust JSON extraction (raw JSON, fenced markdown blocks, prose-wrapped, invalid)
- NVIDIA NIM primary -> fallback model failover & timeout/HTTP error resilience
- Text intent parsing, multimodal image analysis, multi-item daily draft sheet scanning
- Voice-note audio transcription (MIME extension mapping, Groq -> OpenAI fallback)
"""

from __future__ import annotations

import json
import os
from unittest.mock import MagicMock, patch

from app.services.whatsapp_ai import (
    _call_nvidia_chat,
    _compact_catalog_lines,
    _extract_json_object,
    interpret_whatsapp_image,
    interpret_whatsapp_text,
    is_whatsapp_ai_configured,
    is_whatsapp_asr_configured,
    scan_daily_draft_sheet,
    transcribe_whatsapp_audio,
)


def _mock_http_response(ok: bool = True, status_code: int = 200, json_data: dict | None = None, text: str = ""):
    resp = MagicMock()
    resp.ok = ok
    resp.status_code = status_code
    resp.text = text
    if json_data is not None:
        resp.content = json.dumps(json_data).encode("utf-8")
        resp.json.return_value = json_data
    else:
        resp.content = b""
        resp.json.return_value = {}
    return resp


def test_config_flags_catalog_compaction_and_json_extraction():
    with patch.dict(os.environ, {"NVIDIA_API_KEY": "", "NVIDIA_FALLBACK_API_KEY": "", "GROQ_API_KEY": "", "OPENAI_API_KEY": ""}):
        assert is_whatsapp_ai_configured() is False
        assert is_whatsapp_asr_configured() is False

    with patch.dict(os.environ, {"NVIDIA_API_KEY": "nvapi-test", "GROQ_API_KEY": "gsk-test"}):
        assert is_whatsapp_ai_configured() is True
        assert is_whatsapp_asr_configured() is True

    # Catalog compaction
    assert _compact_catalog_lines([]) == "(Catalog is currently empty)"
    lines = _compact_catalog_lines([
        {"title": "Nike Air", "color": "Red", "style": "Size 42", "sellingPriceRWF": 45000, "currentStock": 8},
        {"name": "Blue Soap", "priceRWF": 1200, "quantity": 25},
        {"title": "Item 3", "unitPriceRWF": 500, "stock": 10},
    ], max_items=2)
    assert "1. Nike Air [Red / Size 42] | Sell: 45000 RWF | Stock: 8" in lines
    assert "2. Blue Soap | Sell: 1200 RWF | Stock: 25" in lines
    assert "Item 3" not in lines

    # JSON extraction across clean, fenced, prose-wrapped, and malformed outputs
    assert _extract_json_object('{"intent":"sale","qty":3}') == {"intent": "sale", "qty": 3}
    assert _extract_json_object('```json\n{"intent":"expense","amountRWF":5000}\n```') == {"intent": "expense", "amountRWF": 5000}
    assert _extract_json_object('Here is the result:\n{"intent":"purchase","qty":10}\nDone!') == {"intent": "purchase", "qty": 10}
    assert _extract_json_object("not json at all") is None
    assert _extract_json_object("[1, 2, 3]") is None
    assert _extract_json_object("") is None


def test_nvidia_chat_primary_and_automatic_fallback_failover():
    env = {"NVIDIA_API_KEY": "primary-key", "NVIDIA_FALLBACK_API_KEY": "fallback-key"}
    fail_resp = _mock_http_response(ok=False, status_code=503, text="Model overloaded")
    ok_resp = _mock_http_response(
        ok=True,
        status_code=200,
        json_data={"choices": [{"message": {"content": '{"intent":"sale","qty":2}'}}]},
    )

    with patch.dict(os.environ, env), patch("app.services.whatsapp_ai.requests.post", side_effect=[fail_resp, ok_resp]) as m_post:
        out = _call_nvidia_chat([{"role": "user", "content": "sold 2"}])
        assert out == '{"intent":"sale","qty":2}'
        assert m_post.call_count == 2
        assert "Bearer primary-key" in m_post.call_args_list[0].kwargs["headers"]["Authorization"]
        assert "Bearer fallback-key" in m_post.call_args_list[1].kwargs["headers"]["Authorization"]

    # If all providers raise network exceptions, cleanly return None
    with patch.dict(os.environ, env), patch("app.services.whatsapp_ai.requests.post", side_effect=RuntimeError("timeout")):
        assert _call_nvidia_chat([{"role": "user", "content": "hi"}]) is None


def test_interpret_text_image_and_scan_daily_draft_sheet():
    catalog = [{"title": "Nike Sneakers", "color": "Black", "style": "42", "sellingPriceRWF": 35000, "currentStock": 5}]

    # Unconfigured returns None without any HTTP call
    with patch.dict(os.environ, {"NVIDIA_API_KEY": "", "NVIDIA_FALLBACK_API_KEY": ""}):
        assert interpret_whatsapp_text("Sold 1 black Nike 42", catalog) is None
        assert interpret_whatsapp_image("data:image/jpeg;base64,abc", "sold", catalog) is None
        assert scan_daily_draft_sheet(text="1. Bread 2000", catalog=catalog) is None

    # Text interpretation with color/style extraction
    text_reply = json.dumps({
        "intent": "sale",
        "productName": "Nike Sneakers",
        "color": "Black",
        "style": "42",
        "qty": 2,
        "unitPriceRWF": 35000,
        "amountRWF": 70000,
        "paymentMethod": "MTN MoMo Business",
    })
    with patch.dict(os.environ, {"NVIDIA_API_KEY": "nv-key"}), patch("app.services.whatsapp_ai._call_nvidia_chat", return_value=f"```json\n{text_reply}\n```"):
        parsed = interpret_whatsapp_text("Nagurishije inkweto 2 za Nike umukara 42 kuri MoMo", catalog, lang="rw")
        assert parsed["intent"] == "sale"
        assert parsed["color"] == "Black"
        assert parsed["qty"] == 2
        assert parsed["amountRWF"] == 70000

    # Multimodal vision image interpretation
    img_reply = json.dumps({
        "intent": "expense",
        "description": "REG electricity token receipt for 15,000 RWF",
        "expenseTitle": "Electricity Token",
        "amountRWF": 15000,
    })
    with patch.dict(os.environ, {"NVIDIA_API_KEY": "nv-key"}), patch("app.services.whatsapp_ai._call_nvidia_chat", return_value=img_reply) as m_chat:
        res_img = interpret_whatsapp_image("data:image/jpeg;base64,/9j/4AAQ", "REG receipt", catalog)
        assert res_img["intent"] == "expense"
        assert res_img["amountRWF"] == 15000
        # Verify image_url content block was sent to NIM
        sent_user_content = m_chat.call_args[0][0][1]["content"]
        assert isinstance(sent_user_content, list)
        assert sent_user_content[0]["type"] == "image_url"

    # Multi-item handwritten notebook draft sheet scan
    sheet_reply = json.dumps({
        "summary": "2 sales and 1 transport expense from today's notebook",
        "items": [
            {"type": "sale", "productName": "Nike Sneakers", "qty": 1, "unitPriceRWF": 35000, "amountRWF": 35000, "paymentMethod": "Cash"},
            {"type": "expense", "expenseTitle": "Moto Delivery", "amountRWF": 2000, "paymentMethod": "Cash"},
            {"type": "purchase", "productName": "Socks Pack", "qty": 10, "amountRWF": 15000, "paymentMethod": "Cash"},
        ],
    })
    with patch.dict(os.environ, {"NVIDIA_API_KEY": "nv-key"}), patch("app.services.whatsapp_ai._call_nvidia_chat", return_value=sheet_reply):
        scanned = scan_daily_draft_sheet(data_uri="data:image/jpeg;base64,/9j/4AAQ", text="today sales", catalog=catalog)
        assert len(scanned["items"]) == 3
        assert scanned["items"][0]["type"] == "sale"
        assert scanned["items"][1]["type"] == "expense"
        assert scanned["items"][2]["type"] == "purchase"

    # Empty draft input returns None
    with patch.dict(os.environ, {"NVIDIA_API_KEY": "nv-key"}):
        assert scan_daily_draft_sheet(data_uri="", text="", catalog=catalog) is None


def test_transcribe_whatsapp_audio_validation_mime_and_groq_to_openai_fallback():
    # Empty bytes
    r_empty = transcribe_whatsapp_audio(b"")
    assert r_empty["ok"] is False

    # Unconfigured ASR keys
    with patch.dict(os.environ, {"GROQ_API_KEY": "", "OPENAI_API_KEY": ""}):
        r_nocfg = transcribe_whatsapp_audio(b"OggS\x00\x02")
        assert r_nocfg["ok"] is False
        assert "not configured" in r_nocfg["error"].lower()

    # Groq failure automatically falls back to OpenAI Whisper with proper .m4a filename
    groq_fail = _mock_http_response(ok=False, status_code=429, text="rate limited")
    openai_ok = _mock_http_response(ok=True, status_code=200, json_data={"text": "Sold 3 bags of sugar for 195000"})
    with (
        patch.dict(os.environ, {"GROQ_API_KEY": "gsk-1", "OPENAI_API_KEY": "sk-1"}),
        patch("app.services.whatsapp_ai.requests.post", side_effect=[groq_fail, openai_ok]) as m_asr,
    ):
        res = transcribe_whatsapp_audio(b"FAKE_M4A_BYTES", mime_type="audio/mp4")
        assert res == {"ok": True, "transcript": "Sold 3 bags of sugar for 195000", "provider": "openai"}
        assert m_asr.call_count == 2
        assert m_asr.call_args_list[0].kwargs["files"]["file"][0] == "voice.m4a"
