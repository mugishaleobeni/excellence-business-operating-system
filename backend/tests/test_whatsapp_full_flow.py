import re
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from app.services.whatsapp_engine import handle_incoming_whatsapp_message
from app.services.whatsapp_onboarding import handle_unregistered_whatsapp_message
from app.services.whatsapp_super_admin import handle_super_admin_whatsapp_message
from app.utils.entitlements import (
    DEFAULT_PLAN_LIMITS,
    get_all_plan_limits,
    invalidate_plan_limits_cache,
    validate_monotonic_plan_prices,
)
from app.utils.security import hash_password


def _get_nested(doc, key):
    cur = doc
    for part in key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _set_nested(doc, key, val):
    parts = key.split(".")
    cur = doc
    for part in parts[:-1]:
        if part not in cur or not isinstance(cur[part], dict):
            cur[part] = {}
        cur = cur[part]
    cur[parts[-1]] = val


def _match(doc, query):
    for k, cond in (query or {}).items():
        val = _get_nested(doc, k)
        if isinstance(cond, dict):
            if "$in" in cond and val not in cond["$in"]:
                return False
            if "$ne" in cond and val == cond["$ne"]:
                return False
            if "$regex" in cond:
                if not re.search(cond["$regex"], str(val or "")):
                    return False
        elif val != cond:
            return False
    return True


class _FakeCursor(list):
    def sort(self, key, direction=1):
        super().sort(key=lambda d: str(_get_nested(d, key) or ""), reverse=(direction == -1))
        return self

    def limit(self, n):
        return _FakeCursor(self[:n])


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def insert_one(self, doc):
        self.docs.append(dict(doc))

    def find(self, query=None, projection=None):
        return _FakeCursor([dict(d) for d in self.docs if _match(d, query)])

    def find_one(self, query=None, projection=None, sort=None):
        matches = self.find(query, projection)
        if sort:
            for k, direction in reversed(sort):
                matches.sort(k, direction)
        return matches[0] if matches else None

    def count_documents(self, query=None):
        return len(self.find(query))

    def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if _match(d, query):
                for k, v in (update.get("$set") or {}).items():
                    _set_nested(d, k, v)
                return
        if upsert:
            new_doc = {}
            for k, v in (query or {}).items():
                if not isinstance(v, dict):
                    _set_nested(new_doc, k, v)
            for k, v in (update.get("$set") or {}).items():
                _set_nested(new_doc, k, v)
            self.docs.append(new_doc)

    def update_many(self, query, update):
        for d in self.docs:
            if _match(d, query):
                for k, v in (update.get("$set") or {}).items():
                    _set_nested(d, k, v)

    def delete_one(self, query):
        for idx, d in enumerate(self.docs):
            if _match(d, query):
                self.docs.pop(idx)
                return

    def delete_many(self, query):
        self.docs = [d for d in self.docs if not _match(d, query)]


class _FakeDB:
    def __init__(self):
        self._cols = {}

    def __getattr__(self, name):
        if name not in self._cols:
            self._cols[name] = _FakeCollection()
        return self._cols[name]


def _make_db():
    return _FakeDB()


def test_inverted_plan_prices_validation_and_guard():
    """WA-05: Monotonic price check rejects Silver > Gold and get_all_plan_limits self-heals inverted DB config."""
    db = _make_db()
    invalidate_plan_limits_cache()

    bad = {
        "free": {"priceRWF": 0},
        "bronze": {"priceRWF": 5000},
        "silver": {"priceRWF": 15000},
        "gold": {"priceRWF": 10000},
    }
    ok, err = validate_monotonic_plan_prices(bad)
    assert ok is False
    assert "Silver" in err

    db.platform_config.insert_one({"key": "plan_limits", "value": bad})
    invalidate_plan_limits_cache()
    loaded = get_all_plan_limits(db=db)
    assert loaded["bronze"]["priceRWF"] == DEFAULT_PLAN_LIMITS["bronze"]["priceRWF"]
    assert loaded["silver"]["priceRWF"] == DEFAULT_PLAN_LIMITS["silver"]["priceRWF"]
    assert loaded["gold"]["priceRWF"] == DEFAULT_PLAN_LIMITS["gold"]["priceRWF"]
    assert loaded["bronze"]["priceRWF"] <= loaded["silver"]["priceRWF"] <= loaded["gold"]["priceRWF"]


def test_pending_approval_user_gets_pending_status_not_forever_free():
    """WA-01 & WA-02: Sarah's exact flow — PendingApproval Gold user replying '2' sees Pending Verification, NOT Forever Free."""
    db = _make_db()
    invalidate_plan_limits_cache()
    now_iso = datetime.now(timezone.utc).isoformat()

    db.users.insert_one(
        {
            "id": "USR-SARAH",
            "name": "sarah",
            "email": "sarah@uwasarah.rw",
            "phone": "+250788111222",
            "role": "BUSINESS_OWNER",
            "businessName": "uwasarah",
            "architectureId": "buy-and-sell",
            "plan": "Free",
            "planTier": "Free",
            "pendingPlanTier": "Gold",
            "subscriptionStatus": "PendingApproval",
            "paymentReference": "MOMO-991122",
            "created_at": now_iso,
            "updated_at": now_iso,
        }
    )
    db.subscription_requests.insert_one(
        {
            "id": "UPG-SARAH",
            "email": "sarah@uwasarah.rw",
            "businessName": "uwasarah",
            "requestedPlan": "Gold",
            "paymentReference": "MOMO-991122",
            "status": "pending",
            "createdAt": now_iso,
        }
    )

    res = handle_incoming_whatsapp_message(db, "+250788111222", "2")
    assert res["action"] == "subscription_pending_approval"
    assert "PAYMENT VERIFICATION PENDING" in res["reply"]
    assert "Gold" in res["reply"]
    assert "Forever Free" not in res["reply"]
    assert "SUBSCRIPTION REQUIRED" not in res["reply"]


def test_whatsapp_sa_approval_activates_plan_clears_pending_and_notifies_owner():
    """WA-04: Approving payment via WhatsApp Super Admin clears pendingPlanTier, uses live price, and notifies owner."""
    db = _make_db()
    invalidate_plan_limits_cache()
    now_iso = datetime.now(timezone.utc).isoformat()

    db.users.insert_one(
        {
            "id": "USR-SARAH",
            "name": "sarah",
            "email": "sarah@uwasarah.rw",
            "phone": "+250788111222",
            "role": "BUSINESS_OWNER",
            "businessName": "uwasarah",
            "architectureId": "buy-and-sell",
            "plan": "Free",
            "planTier": "Free",
            "pendingPlanTier": "Gold",
            "subscriptionStatus": "PendingApproval",
            "created_at": now_iso,
            "updated_at": now_iso,
        }
    )
    db.businesses.insert_one(
        {
            "id": "BIZ-SARAH",
            "email": "sarah@uwasarah.rw",
            "name": "uwasarah",
            "plan": "Free",
            "pendingPlanTier": "Gold",
            "status": "PendingApproval",
        }
    )
    db.subscription_requests.insert_one(
        {
            "id": "UPG-SARAH",
            "email": "sarah@uwasarah.rw",
            "requestedPlan": "Gold",
            "status": "pending",
            "createdAt": now_iso,
        }
    )

    sa_user = {"email": "mugishaleobeni0@gmail.com", "name": "Super Admin", "isSuperAdmin": True}
    sent_messages = []

    def _fake_send(phone, text, **kwargs):
        sent_messages.append((phone, text, kwargs))
        return {"sent": True}

    with patch("app.services.whatsapp_client.send_whatsapp_message", side_effect=_fake_send):
        res = handle_super_admin_whatsapp_message(
            db=db,
            user_doc=sa_user,
            normalized_phone="+250792946680",
            clean_text="YES",
            current_step="sa_confirm_action",
            step_data={
                "op": "approve_payment",
                "reqId": "UPG-SARAH",
                "targetEmail": "sarah@uwasarah.rw",
                "newPlan": "Gold",
            },
            lang="en",
            set_session=lambda step, data=None: None,
        )

    assert res["action"] == "sa_payment_approved"
    updated_user = db.users.find_one({"email": "sarah@uwasarah.rw"})
    assert updated_user["plan"] == "Gold"
    assert updated_user["pendingPlanTier"] == ""
    assert updated_user["subscriptionStatus"] == "Active"
    assert updated_user["monthlySpendRWF"] == 35000.0
    assert len(sent_messages) == 1
    assert sent_messages[0][0] == "+250788111222"
    assert "GOLD PLAN ACTIVATED" in sent_messages[0][1]
    assert "View, Edit & Delete Products" in sent_messages[0][1]


def test_whatsapp_onboarding_no_email_otp_and_paid_starts_pending():
    """WA-03 & WA-06: WhatsApp self-registration skips Email OTP and keeps paid plans in PendingApproval."""
    db = _make_db()
    invalidate_plan_limits_cache()
    phone = "+250788333444"

    r1 = handle_unregistered_whatsapp_message(db, phone, "1")
    assert r1["action"] == "reg_full_name"
    r2 = handle_unregistered_whatsapp_message(db, phone, "Jean Paul")
    assert r2["action"] == "reg_email"
    r3 = handle_unregistered_whatsapp_message(db, phone, "jean@shop.rw")
    assert r3["action"] == "reg_password"
    r4 = handle_unregistered_whatsapp_message(db, phone, "secret123")
    assert r4["action"] == "reg_architecture"
    r5 = handle_unregistered_whatsapp_message(db, phone, "2")
    assert r5["action"] == "reg_business_name"
    r6 = handle_unregistered_whatsapp_message(db, phone, "Jean Shop")
    assert r6["action"] == "reg_location"
    r7 = handle_unregistered_whatsapp_message(db, phone, "Kigali")
    assert r7["action"] == "reg_category"
    r8 = handle_unregistered_whatsapp_message(db, phone, "Retail")
    assert r8["action"] == "reg_plan"
    r9 = handle_unregistered_whatsapp_message(db, phone, "4")
    assert r9["action"] == "reg_payment_proof"
    r10 = handle_unregistered_whatsapp_message(db, phone, "Paid 35000 RWF ref TXN-881122")
    assert r10["action"] == "confirm_registration"
    r11 = handle_unregistered_whatsapp_message(db, phone, "YES")
    assert r11["action"] == "registration_completed"
    assert "PAYMENT PENDING VERIFICATION" in r11["reply"]
    assert "Reply with a *Menu Number*" not in r11["reply"]

    user = db.users.find_one({"email": "jean@shop.rw"})
    assert user["plan"] == "Free"
    assert user["pendingPlanTier"] == "Gold"
    assert user["subscriptionStatus"] == "PendingApproval"
    req = db.subscription_requests.find_one({"email": "jean@shop.rw"})
    assert req["status"] == "pending"


def test_whatsapp_link_existing_account_uses_password_not_email_otp():
    """WA-06: Linking an existing ExBOS account via WhatsApp verifies password instead of Email OTP."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "id": "USR-LINK",
            "name": "Alice",
            "email": "alice@biz.rw",
            "phone": "+250780000000",
            "password_hash": hash_password("MyPass123"),
            "role": "BUSINESS_OWNER",
            "businessName": "Alice Mart",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )
    new_phone = "+250788555666"
    assert handle_unregistered_whatsapp_message(db, new_phone, "2")["action"] == "link_enter_email"
    r_pw = handle_unregistered_whatsapp_message(db, new_phone, "alice@biz.rw")
    assert r_pw["action"] == "link_enter_password"
    r_bad = handle_unregistered_whatsapp_message(db, new_phone, "WrongPass")
    assert r_bad["action"] == "link_password_invalid"
    r_ok = handle_unregistered_whatsapp_message(db, new_phone, "MyPass123")
    assert r_ok["action"] == "account_linked"
    assert db.users.find_one({"email": "alice@biz.rw"})["phone"] == new_phone


def test_deactivated_user_returns_dict_not_str():
    """WA-07: Deactivated users must return a dict with 'reply' so webhook never crashes with TypeError."""
    db = _make_db()
    db.users.insert_one(
        {
            "email": "cut@biz.rw",
            "phone": "+250788777888",
            "accountStatus": "Deactivated",
            "plan": "Gold",
        }
    )
    res = handle_incoming_whatsapp_message(db, "+250788777888", "Hi")
    assert isinstance(res, dict)
    assert res["action"] == "account_deactivated"
    assert "deactivated" in res["reply"].lower()


def test_stale_session_expires_after_30_minutes():
    """WA-08: Stale session (>30 min old) auto-clears so '5' opens Business Report instead of stale sale step."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "owner@biz.rw",
            "phone": "+250788999000",
            "role": "BUSINESS_OWNER",
            "businessName": "Biz One",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )
    old_ts = (datetime.now(timezone.utc) - timedelta(minutes=45)).isoformat()
    db.whatsapp_sessions.insert_one(
        {"phone": "+250788999000", "step": "sale_enter_qty", "data": {"productTitle": "Old Item"}, "updated_at": old_ts}
    )

    res = handle_incoming_whatsapp_message(db, "+250788999000", "5")
    assert res["action"] == "report"


def test_menu_7_numbered_verify_payment_flow():
    """WA-09: Menu 7 lets users reply '1' to pick customer #1 -> YES confirmation instead of triggering Menu 1."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "credit@biz.rw",
            "phone": "+250788121212",
            "role": "BUSINESS_OWNER",
            "businessName": "Credit Shop",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )
    db.workspaces.insert_one(
        {
            "scopeKey": "credit@biz.rw",
            "architectureId": "buy-and-sell",
            "businessName": "Credit Shop",
            "records": {
                "Sales": [
                    {
                        "id": "S-1",
                        "title": "Rice 25kg",
                        "customer": "Jean Bosco",
                        "amountRWF": 30000,
                        "paidAmountRWF": 0,
                        "remainingAmountRWF": 30000,
                        "status": "Unpaid",
                        "branchId": "main",
                    }
                ]
            },
        }
    )

    r1 = handle_incoming_whatsapp_message(db, "+250788121212", "7")
    assert r1["action"] == "verify_pick_customer"
    assert "Jean Bosco" in r1["reply"]

    r2 = handle_incoming_whatsapp_message(db, "+250788121212", "1")
    assert r2["action"] == "confirm_verify_payment"
    assert "Jean Bosco" in r2["reply"]

    r3 = handle_incoming_whatsapp_message(db, "+250788121212", "YES")
    assert r3["action"] == "payment_verified"
    assert "30,000 RWF" in r3["reply"]


def test_branch_manager_rbac_and_frozen_guard():
    """WA-11: Branch Manager permissions (canAddInventory, canRecordExpenses, maxExpenseLimitRWF, canDeleteRecords) & frozen guard."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "hq@biz.rw",
            "phone": "+250788000001",
            "role": "BUSINESS_OWNER",
            "businessName": "HQ Corp",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )
    db.users.insert_one(
        {
            "email": "mgr@biz.rw",
            "ownerScopeKey": "hq@biz.rw",
            "phone": "+250788000002",
            "role": "Branch Manager",
            "assignedBranchId": "br-1",
            "businessName": "HQ Corp",
            "architectureId": "buy-and-sell",
        }
    )
    db.branches.insert_one(
        {
            "id": "br-1",
            "scopeKey": "hq@biz.rw",
            "name": "Kigali Branch",
            "status": "Active",
            "permissions": {
                "canAddInventory": False,
                "canRecordExpenses": False,
                "canDeleteRecords": False,
                "canEditPrices": False,
                "maxExpenseLimitRWF": 10000,
            },
        }
    )

    assert handle_incoming_whatsapp_message(db, "+250788000002", "3")["action"] == "permission_denied_purchase"
    assert handle_incoming_whatsapp_message(db, "+250788000002", "8")["action"] == "permission_denied_add_product"
    assert handle_incoming_whatsapp_message(db, "+250788000002", "4")["action"] == "permission_denied_expense"

    db.branches.update_one({"id": "br-1"}, {"$set": {"permissions.canRecordExpenses": True}})
    assert handle_incoming_whatsapp_message(db, "+250788000002", "4")["action"] == "expense_enter_title"
    assert handle_incoming_whatsapp_message(db, "+250788000002", "Transport")["action"] == "expense_enter_amount"
    r_cap = handle_incoming_whatsapp_message(db, "+250788000002", "25000")
    assert r_cap["action"] == "permission_denied_expense_limit"

    db.branches.update_one({"id": "br-1"}, {"$set": {"status": "Frozen"}})
    db.whatsapp_sessions.delete_one({"phone": "+250788000002"})
    assert handle_incoming_whatsapp_message(db, "+250788000002", "7")["action"] == "branch_frozen"


def test_duplicate_phone_resolution_prefers_active_paid_user():
    """WA-10: When multiple user docs share a phone, engine deterministically selects Active paid account over old Free one."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "old_free@biz.rw",
            "phone": "+250788444555",
            "role": "BUSINESS_OWNER",
            "businessName": "Old Free",
            "architectureId": "buy-and-sell",
            "plan": "Free",
            "planTier": "Free",
            "created_at": "2026-01-01T00:00:00+00:00",
        }
    )
    db.users.insert_one(
        {
            "email": "new_gold@biz.rw",
            "phone": "+250788444555",
            "role": "BUSINESS_OWNER",
            "businessName": "New Gold",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
            "created_at": "2026-12-01T00:00:00+00:00",
        }
    )

    res = handle_incoming_whatsapp_message(db, "+250788444555", "Hi")
    assert res["action"] == "menu"
    assert "New Gold" in res["reply"]


def test_add_product_single_line_key_value_and_inline_command():
    """Menu 8 parses single-line key:value (Sarah's exact message), multi-line, partial, and ADD PRODUCT inline."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "sarah@uwasarah.rw",
            "phone": "+250788111222",
            "role": "BUSINESS_OWNER",
            "businessName": "uwasarah",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )

    # 1. Sarah's exact single-line input with inconsistent spacing ("selling price :2000 costprice:1500")
    assert handle_incoming_whatsapp_message(db, "+250788111222", "8")["action"] == "product_enter_name"
    r1 = handle_incoming_whatsapp_message(
        db, "+250788111222", "name:isukari selling price :2000 costprice:1500 stock:12"
    )
    assert r1["action"] == "confirm_product"
    assert "isukari" in r1["reply"]
    assert "2,000 RWF" in r1["reply"]
    assert "1,500 RWF" in r1["reply"]
    assert "12" in r1["reply"]

    # 2. Inline ADD PRODUCT while inside Menu 8
    handle_incoming_whatsapp_message(db, "+250788111222", "NO")
    assert handle_incoming_whatsapp_message(db, "+250788111222", "8")["action"] == "product_enter_name"
    r2 = handle_incoming_whatsapp_message(db, "+250788111222", "ADD PRODUCT Sugar 1kg 2200 1700 20")
    assert r2["action"] == "confirm_product"
    assert "Sugar 1kg" in r2["reply"]
    assert "2,200 RWF" in r2["reply"]

    # 3. Partial key:value input extracts clean product name and asks only for missing stock
    handle_incoming_whatsapp_message(db, "+250788111222", "NO")
    assert handle_incoming_whatsapp_message(db, "+250788111222", "8")["action"] == "product_enter_name"
    r3 = handle_incoming_whatsapp_message(db, "+250788111222", "name: Umuceri selling price: 1800 costprice: 1400")
    assert r3["action"] == "product_enter_qty"
    assert "Umuceri" in r3["reply"]
    assert "name:" not in r3["reply"].lower()


def test_optional_product_color_and_style_and_ai_variant_matching():
    """Users can optionally add Color/Style on Menu 8, and AI matches specific pieces/styles or asks to pick."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "boutique@biz.rw",
            "phone": "+250788654321",
            "role": "BUSINESS_OWNER",
            "businessName": "Kigali Boutique",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )

    # Add two Nike Sneakers with different optional Color & Style via Menu 8
    assert handle_incoming_whatsapp_message(db, "+250788654321", "8")["action"] == "product_enter_name"
    r_red = handle_incoming_whatsapp_message(
        db, "+250788654321", "Name: Nike Sneakers Color: Red Style: Size 42 Selling Price: 35000 Cost Price: 25000 Stock: 5"
    )
    assert r_red["action"] == "confirm_product"
    assert "Red" in r_red["reply"]
    assert "Size 42" in r_red["reply"]
    assert handle_incoming_whatsapp_message(db, "+250788654321", "YES")["action"] == "product_added"

    assert handle_incoming_whatsapp_message(db, "+250788654321", "8")["action"] == "product_enter_name"
    r_blk = handle_incoming_whatsapp_message(
        db, "+250788654321", "Name: Nike Sneakers Color: Black Style: Size 44 Selling Price: 36000 Cost Price: 25000 Stock: 3"
    )
    assert r_blk["action"] == "confirm_product"
    assert handle_incoming_whatsapp_message(db, "+250788654321", "YES")["action"] == "product_added"

    # 1. Specific piece/color reference -> jumps straight to confirm_sale (YES / EDIT / NO)
    with patch(
        "app.services.whatsapp_ai.interpret_whatsapp_text",
        return_value={
            "intent": "sale",
            "productName": "Nike Sneakers",
            "color": "Red",
            "style": "Size 42",
            "qty": 2,
            "customer": "Eric",
            "paymentMethod": "MTN MoMo Business",
        },
    ):
        r_sale = handle_incoming_whatsapp_message(db, "+250788654321", "I sold 2 red size 42 Nike sneakers to Eric via MoMo")
    assert r_sale["action"] == "confirm_sale"
    assert "Red / Size 42" in r_sale["reply"]
    assert "70,000 RWF" in r_sale["reply"]
    handle_incoming_whatsapp_message(db, "+250788654321", "NO")

    # 2. Ambiguous piece (no color specified) -> shows numbered picker for Red vs Black
    with patch(
        "app.services.whatsapp_ai.interpret_whatsapp_text",
        return_value={"intent": "sale", "productName": "Nike Sneakers", "color": "", "style": "", "qty": 1},
    ):
        r_amb = handle_incoming_whatsapp_message(db, "+250788654321", "Sold 1 Nike sneakers")
    assert r_amb["action"] == "ai_pick_variant"
    assert "Red / Size 42" in r_amb["reply"]
    assert "Black / Size 44" in r_amb["reply"]
    r_pick = handle_incoming_whatsapp_message(db, "+250788654321", "1")
    assert r_pick["action"] == "confirm_sale"
    assert "Black / Size 44" in r_pick["reply"]
    handle_incoming_whatsapp_message(db, "+250788654321", "NO")

    # 3. Uploaded image (expense receipt) -> opens confirm_expense verification card
    with patch(
        "app.services.whatsapp_ai.interpret_whatsapp_image",
        return_value={
            "intent": "expense",
            "description": "Electricity utility receipt for 18,500 RWF",
            "expenseTitle": "Electricity Bill",
            "amountRWF": 18500,
        },
    ):
        r_img = handle_incoming_whatsapp_message(
            db,
            "+250788654321",
            "",
            media_data={"type": "image", "dataUri": "data:image/jpeg;base64,AAAA", "tooLarge": False},
        )
    assert r_img["action"] == "confirm_expense"
    assert "18,500 RWF" in r_img["reply"]
    handle_incoming_whatsapp_message(db, "+250788654321", "NO")

    # 4. Voice note -> transcribes & routes to live stock check for specific color
    with patch(
        "app.services.whatsapp_ai.transcribe_whatsapp_audio",
        return_value={"ok": True, "transcript": "How many red Nike sneakers are in stock?"},
    ), patch(
        "app.services.whatsapp_ai.interpret_whatsapp_text",
        return_value={"intent": "stock_check", "productName": "Nike Sneakers", "color": "Red", "style": ""},
    ):
        r_voice = handle_incoming_whatsapp_message(
            db,
            "+250788654321",
            "",
            media_data={"type": "audio", "bytes": b"OggSfake", "mimeType": "audio/ogg", "tooLarge": False},
        )
    assert r_voice["action"] == "ai_stock_check"
    assert "Heard voice note" in r_voice["reply"]
    assert "Red / Size 42" in r_voice["reply"]


def test_menu_12_daily_summary_photo_upload_flow():
    """Menu 12 scans a multi-item draft photo (sales + expenses), shows ALL scanned items, and saves them to ExBOS on YES."""
    db = _make_db()
    invalidate_plan_limits_cache()
    db.users.insert_one(
        {
            "email": "day@biz.rw",
            "phone": "+250788765432",
            "role": "BUSINESS_OWNER",
            "businessName": "Day Shop",
            "architectureId": "buy-and-sell",
            "plan": "Gold",
            "planTier": "Gold",
            "subscriptionStatus": "Active",
        }
    )
    db.workspaces.insert_one(
        {
            "scopeKey": "day@biz.rw",
            "architectureId": "buy-and-sell",
            "businessName": "Day Shop",
            "records": {
                "Inventory": [
                    {
                        "id": "PRD-SUGAR",
                        "title": "Isukari",
                        "sellingPriceRWF": 2000,
                        "purchasePriceRWF": 1500,
                        "quantity": 20,
                        "currentStock": 20,
                        "branchId": "main",
                    }
                ],
                "Sales": [],
                "Expenses": [],
                "Purchases": [],
            },
        }
    )

    r_menu = handle_incoming_whatsapp_message(db, "+250788765432", "Hi")
    assert "*12.*" in r_menu["reply"]

    r1 = handle_incoming_whatsapp_message(db, "+250788765432", "12")
    assert r1["action"] == "daily_summary_upload"
    assert "Photo" in r1["reply"]

    # Typing "photo" must prompt the user to attach an image — NEVER save "photo" as a Text Note!
    r_word = handle_incoming_whatsapp_message(db, "+250788765432", "photo")
    assert r_word["action"] == "daily_summary_awaiting_photo"
    assert "Camera" in r_word["reply"]

    with patch(
        "app.services.whatsapp_ai.scan_daily_draft_sheet",
        return_value={
            "summary": "Handwritten notebook page with 2 sales and 1 transport expense.",
            "items": [
                {"type": "sale", "productName": "Isukari", "qty": 3, "unitPriceRWF": 2000, "amountRWF": 6000, "paymentMethod": "Cash"},
                {"type": "expense", "expenseTitle": "Transport", "amountRWF": 5000, "paymentMethod": "Cash"},
            ],
        },
    ):
        r2 = handle_incoming_whatsapp_message(
            db,
            "+250788765432",
            "",
            media_data={"type": "image", "dataUri": "data:image/jpeg;base64,BBBB", "tooLarge": False},
        )
    assert r2["action"] == "confirm_daily_summary"
    assert r2["scannedCount"] == 2
    assert "[SALE] Isukari x3" in r2["reply"]
    assert "6,000 RWF" in r2["reply"]
    assert "[EXPENSE] Transport" in r2["reply"]
    assert "5,000 RWF" in r2["reply"]

    r3 = handle_incoming_whatsapp_message(db, "+250788765432", "YES")
    assert r3["action"] == "daily_summary_saved"
    assert r3["savedCounts"]["sales"] == 1
    assert r3["savedCounts"]["expenses"] == 1
    # Verify stock deducted (20 - 3 = 17) and transactions posted!
    ws_after = db.workspaces.find_one({"scopeKey": "day@biz.rw"})
    assert ws_after["records"]["Inventory"][0]["currentStock"] == 17
    assert len(ws_after["records"]["Sales"]) == 1
    assert len(ws_after["records"]["Expenses"]) == 1
    saved = db.daily_business_logs.find_one({"scopeKey": "day@biz.rw"})
    assert saved is not None
    assert saved["hasPhoto"] is True
    assert saved["savedSalesCount"] == 1



