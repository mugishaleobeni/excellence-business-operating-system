"""
Pytest configuration for ExBOS backend tests.
Provides a fast, zero-network, feature-complete in-memory MongoDB mock for all unit tests
unless EXBOS_LIVE_DB_TESTS=1 is explicitly enabled, and resets global caches/rate limits
before every test so suites never leak state into each other.
"""

from __future__ import annotations

import copy
import os
import re
import sys
from unittest.mock import patch

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))


def _get_nested_values(doc, key):
    """Return (exists, values_list) supporting nested dicts and lists of dicts (e.g. records.Documents.id)."""
    parts = key.split(".")
    frontier = [doc]
    for part in parts:
        nxt = []
        for cur in frontier:
            if isinstance(cur, dict) and part in cur:
                nxt.append(cur[part])
            elif isinstance(cur, list):
                for item in cur:
                    if isinstance(item, dict) and part in item:
                        nxt.append(item[part])
        if not nxt:
            return False, []
        frontier = nxt
    return True, frontier


def _get_nested_scalar(doc, key):
    exists, vals = _get_nested_values(doc, key)
    if not exists or not vals:
        return None
    return vals[0]


def _set_nested(doc, key, val):
    parts = key.split(".")
    cur = doc
    for part in parts[:-1]:
        if part not in cur or not isinstance(cur[part], dict):
            cur[part] = {}
        cur = cur[part]
    cur[parts[-1]] = val


def _unset_nested(doc, key):
    parts = key.split(".")
    cur = doc
    for part in parts[:-1]:
        if not isinstance(cur, dict) or part not in cur:
            return
        cur = cur[part]
    if isinstance(cur, dict):
        cur.pop(parts[-1], None)


def _match_single(val, exists, cond):
    if isinstance(cond, dict):
        if "$exists" in cond:
            if bool(cond["$exists"]) != exists:
                return False
        if "$in" in cond:
            if isinstance(val, list):
                if not any(v in cond["$in"] for v in val):
                    return False
            elif val not in cond["$in"]:
                return False
        if "$nin" in cond:
            if val in cond["$nin"]:
                return False
        if "$ne" in cond and val == cond["$ne"]:
            return False
        if "$gt" in cond:
            if val is None or not (val > cond["$gt"]):
                return False
        if "$gte" in cond:
            if val is None or not (val >= cond["$gte"]):
                return False
        if "$lt" in cond:
            if val is None or not (val < cond["$lt"]):
                return False
        if "$lte" in cond:
            if val is None or not (val <= cond["$lte"]):
                return False
        if "$regex" in cond:
            flags = re.IGNORECASE if "i" in str(cond.get("$options") or "") else 0
            if not re.search(cond["$regex"], str(val or ""), flags):
                return False
        return True
    if isinstance(val, list):
        return cond in val
    return val == cond


def _match(doc, query):
    for k, cond in (query or {}).items():
        if k == "$or" and isinstance(cond, list):
            if not any(_match(doc, sub) for sub in cond):
                return False
            continue
        if k == "$and" and isinstance(cond, list):
            if not all(_match(doc, sub) for sub in cond):
                return False
            continue
        exists, vals = _get_nested_values(doc, k)
        if not exists:
            if not _match_single(None, False, cond):
                return False
        else:
            if not any(_match_single(v, True, cond) for v in vals):
                return False
    return True


class FakeCursor(list):
    def sort(self, key, direction=1):
        if isinstance(key, list):
            for k, d in reversed(key):
                super().sort(key=lambda doc: str(_get_nested_scalar(doc, k) or ""), reverse=(d == -1))
        else:
            super().sort(key=lambda doc: str(_get_nested_scalar(doc, key) or ""), reverse=(direction == -1))
        return self

    def skip(self, n):
        return FakeCursor(self[n:])

    def limit(self, n):
        return FakeCursor(self[:n])


class FakeResult:
    def __init__(self, matched=0, modified=0, upserted_id=None, deleted=0, inserted_id=None, inserted_ids=None):
        self.matched_count = matched
        self.modified_count = modified
        self.upserted_id = upserted_id
        self.deleted_count = deleted
        self.inserted_id = inserted_id or upserted_id
        self.inserted_ids = inserted_ids or []


class FakeCollection:
    def __init__(self, name=""):
        self.name = name
        self.docs: list[dict] = []

    def create_index(self, *args, **kwargs):
        return "idx_mock"

    def insert_one(self, doc):
        d = copy.deepcopy(doc)
        d.setdefault("_id", f"oid-{self.name}-{len(self.docs) + 1}")
        self.docs.append(d)
        return FakeResult(upserted_id=d["_id"], inserted_id=d["_id"])

    def insert_many(self, docs):
        ids = []
        for doc in docs:
            ids.append(self.insert_one(doc).inserted_id)
        return FakeResult(inserted_ids=ids)

    def _apply_projection(self, item: dict, projection):
        if not isinstance(projection, dict) or not projection:
            return item
        includes = [k for k, v in projection.items() if k != "_id" and v]
        excludes = [k for k, v in projection.items() if not v]
        if includes:
            out = {}
            if projection.get("_id", 1) != 0 and "_id" in item:
                out["_id"] = item["_id"]
            for k in includes:
                if k in item:
                    out[k] = item[k]
            return out
        for k in excludes:
            item.pop(k, None)
        return item

    def find(self, query=None, projection=None, sort=None):
        out = []
        for d in self.docs:
            if _match(d, query):
                item = self._apply_projection(copy.deepcopy(d), projection)
                out.append(item)
        cur = FakeCursor(out)
        if sort:
            cur.sort(sort)
        return cur

    def find_one(self, query=None, projection=None, sort=None):
        matches = self.find(query, projection, sort=sort)
        return matches[0] if matches else None

    def count_documents(self, query=None):
        return len(self.find(query))

    def distinct(self, key, query=None):
        seen = []
        for d in self.find(query):
            val = _get_nested_scalar(d, key)
            if val is not None and val not in seen:
                seen.append(val)
        return seen

    def _apply_update(self, d, update):
        for k, v in (update.get("$set") or {}).items():
            _set_nested(d, k, copy.deepcopy(v))
        for k, v in (update.get("$unset") or {}).items():
            _unset_nested(d, k)
        for k, v in (update.get("$inc") or {}).items():
            cur = _get_nested_scalar(d, k) or 0
            _set_nested(d, k, cur + v)
        for k, v in (update.get("$push") or {}).items():
            cur = _get_nested_scalar(d, k)
            if not isinstance(cur, list):
                cur = []
                _set_nested(d, k, cur)
            cur.append(copy.deepcopy(v))

    def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if _match(d, query):
                self._apply_update(d, update)
                return FakeResult(matched=1, modified=1)
        if upsert:
            new_doc: dict = {"_id": f"oid-{self.name}-{len(self.docs) + 1}"}
            for k, v in (query or {}).items():
                if not k.startswith("$") and not isinstance(v, dict):
                    _set_nested(new_doc, k, copy.deepcopy(v))
            for k, v in (update.get("$setOnInsert") or {}).items():
                _set_nested(new_doc, k, copy.deepcopy(v))
            self._apply_update(new_doc, update)
            self.docs.append(new_doc)
            return FakeResult(upserted_id=new_doc["_id"])
        return FakeResult()

    def update_many(self, query, update):
        count = 0
        for d in self.docs:
            if _match(d, query):
                self._apply_update(d, update)
                count += 1
        return FakeResult(matched=count, modified=count)

    def replace_one(self, query, replacement, upsert=False):
        for idx, d in enumerate(self.docs):
            if _match(d, query):
                rep = copy.deepcopy(replacement)
                rep.setdefault("_id", d.get("_id"))
                self.docs[idx] = rep
                return FakeResult(matched=1, modified=1)
        if upsert:
            return self.insert_one(replacement)
        return FakeResult()

    def delete_one(self, query):
        for idx, d in enumerate(self.docs):
            if _match(d, query):
                self.docs.pop(idx)
                return FakeResult(deleted=1)
        return FakeResult()

    def delete_many(self, query):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not _match(d, query)]
        return FakeResult(deleted=before - len(self.docs))


class FakeDB:
    def __init__(self):
        self._cols: dict[str, FakeCollection] = {}

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        if name not in self._cols:
            self._cols[name] = FakeCollection(name)
        return self._cols[name]

    def __getitem__(self, name):
        return self.__getattr__(name)

    def list_collection_names(self):
        return list(self._cols.keys())

    def command(self, cmd, *args, **kwargs):
        return {"ok": 1}


_SHARED_TEST_DB = FakeDB()


@pytest.fixture(scope="session", autouse=True)
def _session_isolate_from_live_atlas():
    """Block all live MongoDB Atlas / SMTP / WhatsApp network calls during automated tests."""
    if os.getenv("EXBOS_LIVE_DB_TESTS") == "1":
        yield
        return

    import app.database as db_mod

    def _fake_init_db(app_instance=None):
        db_mod._mongo_uri = "memory://exbos-test"
        db_mod._mongo_db = _SHARED_TEST_DB
        db_mod._db_ready = True
        return _SHARED_TEST_DB

    def _fake_get_db():
        if db_mod._mongo_db is None:
            _fake_init_db()
        return db_mod._mongo_db

    _fake_init_db()
    with (
        patch("app.init_db", side_effect=_fake_init_db),
        patch("app.database.init_db", side_effect=_fake_init_db),
        patch("app.database.get_db", side_effect=_fake_get_db),
        patch("app.utils.mailer.start_email_outbox_relay", return_value=None),
    ):
        yield


@pytest.fixture(autouse=True)
def _reset_caches_and_rate_limits():
    """Ensure every test starts with clean entitlement cache & rate-limiter state."""
    from app.utils.entitlements import invalidate_plan_limits_cache
    from app.utils.rate_limit import reset_rate_limits

    invalidate_plan_limits_cache()
    reset_rate_limits()
    yield
    invalidate_plan_limits_cache()
    reset_rate_limits()
