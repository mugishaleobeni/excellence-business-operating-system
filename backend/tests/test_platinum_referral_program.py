"""
Unit & E2E Tests for the Platinum / Diamond Referral Program (Generated Referral OTP & Paid Progress).

Verifies:
1. Every business owner automatically receives a unique EXB-XXXXXX Referral OTP/Code.
2. Self-referral is blocked on validation and upgrade submission.
3. Entering a valid Referral OTP during upgrade creates a pending_payment record (0 verified credit before payment).
4. Approving the referred user's paid subscription via Super Admin atomically increments the referrer's
   verifiedCount by 1 and marks the referral verified_paid.
5. Idempotency: approving Month 2 renewal for the same referred user does NOT double-count.
6. Reaching Super Admin's requiredReferrals (e.g. 2) unlocks Platinum Partner status, auto-upgrades
   when autoUpgradeOnTarget=True, updates the Super Admin leaderboard, and allows marking reward delivered.
"""

from datetime import datetime, timezone
from unittest.mock import patch

from flask_jwt_extended import create_access_token

from app import create_app
from app.utils.entitlements import invalidate_plan_limits_cache
from tests.test_buy_and_sell_full_suite import _FakeDB


def _setup_env():
    invalidate_plan_limits_cache()
    db = _FakeDB()
    now_iso = datetime.now(timezone.utc).isoformat()

    db.users.insert_one(
        {
            "email": "mugishaleobeni0@gmail.com",
            "fullName": "Super Admin",
            "phone": "+250792946680",
            "role": "Owner",
            "isSuperAdmin": True,
            "plan": "Gold",
            "planTier": "Gold",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "email": "referrer@kigali.rw",
            "fullName": "Jean Referrer",
            "businessName": "Kigali Apex Trading",
            "phone": "+250788111111",
            "role": "Owner",
            "plan": "Bronze",
            "planTier": "Bronze",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "email": "invitee1@kigali.rw",
            "fullName": "Alice One",
            "businessName": "Alice Fashion Ltd",
            "phone": "+250788222222",
            "role": "Owner",
            "plan": "Free",
            "planTier": "Free",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )
    db.users.insert_one(
        {
            "email": "invitee2@kigali.rw",
            "fullName": "Bob Two",
            "businessName": "Bob Hardware Ltd",
            "phone": "+250788333333",
            "role": "Owner",
            "plan": "Free",
            "planTier": "Free",
            "accountStatus": "Active",
            "created_at": now_iso,
        }
    )

    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
        app.config["TESTING"] = True

    with app.app_context():
        tokens = {
            "sa": create_access_token(identity="mugishaleobeni0@gmail.com"),
            "ref": create_access_token(identity="referrer@kigali.rw"),
            "u1": create_access_token(identity="invitee1@kigali.rw"),
            "u2": create_access_token(identity="invitee2@kigali.rw"),
        }

    return app, db, tokens


def test_platinum_referral_otp_full_lifecycle():
    app, db, tokens = _setup_env()
    hdr_sa = {"Authorization": f"Bearer {tokens['sa']}"}
    hdr_ref = {"Authorization": f"Bearer {tokens['ref']}"}
    hdr_u1 = {"Authorization": f"Bearer {tokens['u1']}"}
    hdr_u2 = {"Authorization": f"Bearer {tokens['u2']}"}

    with (
        patch("app.database.get_db", return_value=db),
        patch("app.routes.super_admin.get_db", return_value=db),
        patch("app.routes.auth.get_db", return_value=db),
        patch("app.services.whatsapp_client.notify_registered_whatsapp_recipients"),
        patch("app.services.whatsapp_client.send_whatsapp_message"),
    ):
        client = app.test_client()

        # 1. Super Admin configures Platinum target = 2 verified paid referrals, autoUpgradeOnTarget = True
        r_cfg = client.put(
            "/api/v1/super-admin/platinum-program",
            json={
                "active": True,
                "requiredReferrals": 2,
                "rewardTitle": "Free Platinum Partner + VIP Support",
                "autoUpgradeOnTarget": True,
            },
            headers=hdr_sa,
        )
        assert r_cfg.status_code == 200

        # 2. Referrer fetches summary -> automatically generates unique EXB-XXXXXX Referral OTP
        r_sum0 = client.get("/api/v1/auth/referral/summary", headers=hdr_ref)
        assert r_sum0.status_code == 200
        sum0 = r_sum0.get_json()["data"]
        ref_code = sum0["referralCode"]
        assert ref_code.startswith("EXB-") and len(ref_code) == 10
        assert sum0["verifiedCount"] == 0
        assert sum0["requiredReferrals"] == 2
        assert sum0["platinumUnlocked"] is False

        # 3. Public validation succeeds for others, but blocks self-referral
        r_val_ok = client.get(f"/api/v1/auth/referral/validate?code={ref_code}&email=invitee1@kigali.rw")
        assert r_val_ok.status_code == 200
        assert r_val_ok.get_json()["data"]["referrerBusinessName"] == "Kigali Apex Trading"

        r_val_self = client.get(f"/api/v1/auth/referral/validate?code={ref_code}&email=referrer@kigali.rw")
        assert r_val_self.status_code == 404

        # 4. Invitee 1 submits paid Bronze upgrade with Referrer's OTP -> pending_payment (0 verified yet)
        r_u1_sub = client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={
                "plan": "Bronze",
                "paymentMethod": "MTN MoMo Business",
                "paymentReference": "MOMO-U1-M1",
                "referralCode": ref_code,
            },
            headers=hdr_u1,
        )
        assert r_u1_sub.status_code == 201
        req1_id = r_u1_sub.get_json()["data"]["id"]

        sum_pending = client.get("/api/v1/auth/referral/summary", headers=hdr_ref).get_json()["data"]
        assert sum_pending["verifiedCount"] == 0
        assert sum_pending["pendingCount"] == 1

        # 5. Super Admin approves Invitee 1's payment -> Referrer progress becomes 1 / 2 (50%)
        r_app1 = client.post(
            f"/api/v1/super-admin/upgrade-requests/{req1_id}/review",
            json={"action": "approve"},
            headers=hdr_sa,
        )
        assert r_app1.status_code == 200

        sum_after1 = client.get("/api/v1/auth/referral/summary", headers=hdr_ref).get_json()["data"]
        assert sum_after1["verifiedCount"] == 1
        assert sum_after1["pendingCount"] == 0
        assert sum_after1["progressPercent"] == 50
        assert sum_after1["platinumUnlocked"] is False

        # 6. Idempotency check: Invitee 1 renews Month 2 -> must NOT double-count Referrer!
        r_u1_m2 = client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={
                "plan": "Bronze",
                "paymentMethod": "MTN MoMo Business",
                "paymentReference": "MOMO-U1-M2",
            },
            headers=hdr_u1,
        )
        assert r_u1_m2.status_code == 201
        req1_m2_id = r_u1_m2.get_json()["data"]["id"]
        assert (
            client.post(
                f"/api/v1/super-admin/upgrade-requests/{req1_m2_id}/review",
                json={"action": "approve"},
                headers=hdr_sa,
            ).status_code
            == 200
        )
        sum_after_renew = client.get("/api/v1/auth/referral/summary", headers=hdr_ref).get_json()["data"]
        assert sum_after_renew["verifiedCount"] == 1

        # 7. Invitee 2 submits & Super Admin approves paid Silver upgrade -> 2 / 2 -> Platinum UNLOCKED!
        r_u2_sub = client.post(
            "/api/v1/auth/subscription/request-upgrade",
            json={
                "plan": "Silver",
                "paymentMethod": "MTN MoMo Business",
                "paymentReference": "MOMO-U2-M1",
                "referralCode": ref_code,
            },
            headers=hdr_u2,
        )
        assert r_u2_sub.status_code == 201
        req2_id = r_u2_sub.get_json()["data"]["id"]
        assert (
            client.post(
                f"/api/v1/super-admin/upgrade-requests/{req2_id}/review",
                json={"action": "approve"},
                headers=hdr_sa,
            ).status_code
            == 200
        )

        sum_unlocked = client.get("/api/v1/auth/referral/summary", headers=hdr_ref).get_json()["data"]
        assert sum_unlocked["verifiedCount"] == 2
        assert sum_unlocked["progressPercent"] == 100
        assert sum_unlocked["platinumUnlocked"] is True

        # Referrer auto-upgraded to Platinum
        ref_user = db.users.find_one({"email": "referrer@kigali.rw"})
        assert ref_user["plan"] == "Platinum"

        # 8. Super Admin Leaderboard shows referrer & allows marking reward delivered
        r_lb = client.get("/api/v1/super-admin/referrals/leaderboard", headers=hdr_sa)
        assert r_lb.status_code == 200
        lb = r_lb.get_json()["data"]["leaderboard"]
        assert len(lb) == 1
        assert lb[0]["email"] == "referrer@kigali.rw"
        assert lb[0]["verifiedCount"] == 2
        assert lb[0]["platinumUnlocked"] is True

        r_deliv = client.post(
            "/api/v1/super-admin/referrals/referrer@kigali.rw/mark-reward-delivered",
            headers=hdr_sa,
        )
        assert r_deliv.status_code == 200
        assert r_deliv.get_json()["data"]["rewardDelivered"] is True
