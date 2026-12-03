"""
Pytest configuration for ExBOS backend tests (DEF-003).
Prevents legacy tests from connecting to live MongoDB Atlas during offline/CI runs
unless EXBOS_LIVE_DB_TESTS=1 is explicitly enabled.
"""

from __future__ import annotations

import os
import sys
from unittest.mock import patch

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))


@pytest.fixture(autouse=True)
def _isolate_from_live_atlas():
    if os.getenv("EXBOS_LIVE_DB_TESTS") == "1":
        yield
        return
    with patch("app.init_db", return_value=None), patch("app.database.init_db", return_value=None):
        yield

