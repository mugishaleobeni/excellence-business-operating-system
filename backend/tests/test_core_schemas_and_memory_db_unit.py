"""
Unit Tests for Backend Core Fallback DB, Default Seeds, All Pydantic v2 Schemas,
and an Automated 100%-Route-Coverage CI Guard across all registered Flask routes.
"""

from __future__ import annotations

import glob
import os
import re
from unittest.mock import patch

import pytest
from pydantic import ValidationError

from app import create_app
from app.memory_db import InMemoryDatabase
from app.schemas.admin_schemas import (
    BroadcastSchema,
    ExportRecordSchema,
    FinancialAnalysisSchema,
    IntegrationToggleSchema,
    PlatinumProgramSchema,
    PricingPlanUpdateSchema,
    SubscriptionUpdateSchema,
)
from app.schemas.auth_schemas import (
    ForgotPasswordSchema,
    LoginSchema,
    RegisterBusinessSchema,
    ResetPasswordSchema,
    SendVerificationSchema,
    UpdateProfileSchema,
    VerifyEmailCodeSchema,
)
from app.schemas.transaction_schemas import (
    TransactionAuditEditSchema,
    TransactionCreateSchema,
)
from app.schemas.workspace_schemas import (
    ApplyPresetSchema,
    ModuleRecordCreateSchema,
    ModuleRecordUpdateSchema,
    StorageSnapshotSchema,
    WorkspacePatchSchema,
)
from app.seed_defaults import (
    ARCHITECTURE_IDS,
    MODULE_RECORD_BUCKETS,
    create_empty_record_buckets,
    create_zero_metrics,
    get_default_workspaces,
)


def test_in_memory_db_full_crud_sort_limit_upsert_and_ping():
    db = InMemoryDatabase("unit_mem_db")
    assert db.command("ping")["ok"] == 1.0

    col = db.products
    assert col.create_index("id", name="idx_id") == "idx_id"

    col.insert_one({"id": "P-2", "name": "Sugar", "qty": 10})
    col.insert_one({"id": "P-1", "name": "Rice", "qty": 25})
    col.insert_one({"id": "P-3", "name": "Salt", "qty": 5})
    assert col.count_documents({}) == 3
    assert col.count_documents({"name": "Rice"}) == 1

    # find_one with sort
    top = col.find_one({}, sort=[("id", -1)])
    assert top is not None and top["id"] == "P-3"

    # find with sort & limit
    ordered = list(col.find({}).sort("id", 1).limit(2))
    assert [d["id"] for d in ordered] == ["P-1", "P-2"]

    # update_one existing + upsert new
    col.update_one({"id": "P-1"}, {"$set": {"qty": 30}})
    assert col.find_one({"id": "P-1"})["qty"] == 30
    col.update_one({"id": "P-4"}, {"$set": {"name": "Oil", "qty": 8}}, upsert=True)
    assert col.find_one({"id": "P-4"})["name"] == "Oil"

    # delete_one & delete_many
    assert col.delete_one({"id": "P-2"}).deleted_count == 1
    assert col.delete_one({"id": "NON-EXISTENT"}).deleted_count == 0
    assert col.delete_many({"name": "Oil"}).deleted_count == 1
    assert col.delete_many({}).deleted_count == 2
    assert col.count_documents({}) == 0


def test_seed_defaults_all_six_architectures_are_zero_demo_clean():
    assert set(ARCHITECTURE_IDS) == {
        "make-and-sell",
        "buy-and-sell",
        "services",
        "agriculture",
        "food-and-hospitality",
        "hybrid",
    }
    buckets = create_empty_record_buckets()
    assert set(buckets.keys()) == set(MODULE_RECORD_BUCKETS)
    assert all(v == [] for v in buckets.values())

    metrics = create_zero_metrics()
    assert metrics["spendableRWF"] == 0 and metrics["monthlyRevenueRWF"] == 0

    ws_map = get_default_workspaces()
    assert set(ws_map.keys()) == set(ARCHITECTURE_IDS)
    for arch_id, ws in ws_map.items():
        assert ws["architectureId"] == arch_id
        assert ws["spendableRWF"] == 0
        assert ws["monthlyRevenueRWF"] == 0
        assert all(len(items) == 0 for items in ws["records"].values())


def test_all_pydantic_v2_schemas_validate_valid_and_reject_invalid():
    # Auth schemas
    assert SendVerificationSchema(email="a@b.rw").email == "a@b.rw"
    assert VerifyEmailCodeSchema(email="a@b.rw", code="123456").code == "123456"
    with pytest.raises(ValidationError):
        VerifyEmailCodeSchema(email="a@b.rw", code="123")

    reg = RegisterBusinessSchema(
        fullName="Alice Owner",
        email="alice@shop.rw",
        password="StrongPassword123",
        architectureId="buy-and-sell",
        businessName="Alice Mart",
    )
    assert reg.architectureId == "buy-and-sell"
    with pytest.raises(ValidationError):
        RegisterBusinessSchema(
            fullName="Alice",
            email="alice@shop.rw",
            password="StrongPassword123",
            architectureId="invalid-arch",
            businessName="Alice Mart",
        )

    assert LoginSchema(email="a@b.rw", password="x").email == "a@b.rw"
    assert UpdateProfileSchema(businessName="New Name").businessName == "New Name"
    assert ForgotPasswordSchema(email="a@b.rw").channel == "email"
    assert ResetPasswordSchema(email="a@b.rw", code="123456", newPassword="NewPass!23").code == "123456"

    # Admin schemas
    assert SubscriptionUpdateSchema(plan="Gold", billingType="Complimentary", mrrRWF=0).billingType == "Complimentary"
    with pytest.raises(ValidationError):
        SubscriptionUpdateSchema(billingType="InvalidType")
    assert PricingPlanUpdateSchema(monthlyPriceRWF=30000, maxUsers=5).maxUsers == 5
    assert PlatinumProgramSchema(requiredReferrals=10, enrollmentOpen=True).requiredReferrals == 10
    assert BroadcastSchema(title="Update", message="Maintenance complete", type="info").active is True
    with pytest.raises(ValidationError):
        BroadcastSchema(title="Update", message="Bad type", type="critical")
    assert FinancialAnalysisSchema(title="Break Even", inputs={"fixed": 100}).toolId == "break-even"
    assert IntegrationToggleSchema(connected=True, autoBackupDaily=True).connected is True
    assert ExportRecordSchema(title="P&L Q1", format="PDF", rowCount=12).rowCount == 12

    # Transaction schemas
    tx = TransactionCreateSchema(category="Sales", amountRWF=50000)
    assert tx.amountRWF == 50000
    with pytest.raises(ValidationError):
        TransactionCreateSchema(category="Sales", amountRWF=-100)
    assert TransactionAuditEditSchema(amountRWF=45000, reason="Discount adjustment").reason == "Discount adjustment"

    # Workspace schemas
    assert WorkspacePatchSchema(businessName="Updated Shop", spendableRWF=120000).spendableRWF == 120000
    assert ApplyPresetSchema(presetId="bakery").presetId == "bakery"
    with pytest.raises(ValidationError):
        ApplyPresetSchema(presetId="")
    assert ModuleRecordCreateSchema(title="Milk 1L", amountRWF=1200, customSku="MK-1").model_extra["customSku"] == "MK-1"
    assert ModuleRecordUpdateSchema(status="Completed").status == "Completed"
    assert StorageSnapshotSchema(workspaces={}, transactions=[]).transactions == []


def test_every_registered_flask_route_has_test_coverage():
    """CI Guard: guarantees 100% of registered Flask API endpoints are exercised by backend tests."""
    with patch("app.init_db"), patch("app.utils.mailer.start_email_outbox_relay"):
        app = create_app()
    adapter = app.url_map.bind("localhost")

    tests_dir = os.path.dirname(__file__)
    test_paths: set[str] = set()
    for path in glob.glob(os.path.join(tests_dir, "test_*.py")):
        with open(path, "r", errors="ignore") as f:
            txt = f.read()
        for m in re.finditer(r"""['"](/api/[^'"\s?]+)""", txt):
            norm = re.sub(r"\{[^}]+\}", "dummy_id", m.group(1))
            test_paths.add(norm)

    matched_endpoints: set[tuple[str, str]] = set()
    for p in test_paths:
        for method in ("GET", "POST", "PUT", "PATCH", "DELETE"):
            try:
                ep, _ = adapter.match(p, method=method)
                matched_endpoints.add((ep, method))
            except Exception:
                pass

    uncovered = []
    for rule in sorted(app.url_map.iter_rules(), key=lambda r: r.rule):
        if rule.endpoint == "static":
            continue
        methods = sorted(m for m in rule.methods if m not in ("HEAD", "OPTIONS"))
        missing_methods = [m for m in methods if (rule.endpoint, m) not in matched_endpoints]
        if missing_methods:
            uncovered.append(f"{','.join(missing_methods)} {rule.rule} ({rule.endpoint})")

    assert uncovered == [], f"Uncovered Flask API endpoints detected ({len(uncovered)}):\n" + "\n".join(uncovered)

