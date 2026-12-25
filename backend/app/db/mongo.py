import logging
from os import getenv
import threading
import certifi
from bson import ObjectId
from pymongo import MongoClient, UpdateOne

_client: MongoClient | None = None
CORE_COLLECTIONS = ("users", "companies", "accounts", "media", "posts", "deliveries", "logs")


def get_mongo_db():
    """Return the MongoDB Atlas database if MONGO_URI is configured, else None."""
    global _client
    uri = getenv("MONGO_URI", "").strip()
    if not uri:
        return None
    if _client is None:
        _client = MongoClient(
            uri,
            serverSelectionTimeoutMS=3000,
            connectTimeoutMS=3000,
            tlsCAFile=certifi.where() if uri.startswith("mongodb+srv://") or "tls=true" in uri.lower() else None,
        )
    db_name = getenv("MONGO_DB", "planner").strip() or "planner"
    return _client[db_name]


def _mongo_ready(mdb) -> bool:
    """Fast 3s connectivity check so unreachable Mongo never stalls startup for 70+ seconds."""
    if mdb is None:
        return False
    try:
        mdb.client.admin.command("ping")
        return True
    except Exception as exc:
        logging.warning("MongoDB unreachable, skipping sync: %s", exc)
        return False


def _migrate_non_object_ids(mdb):
    """Ensure every document in core collections uses a real BSON ObjectId as _id."""
    for table in CORE_COLLECTIONS:
        try:
            for doc in list(mdb[table].find({})):
                old_id = doc.get("_id")
                if isinstance(old_id, ObjectId):
                    continue
                new_doc = {k: v for k, v in doc.items() if k != "_id"}
                if "id" not in new_doc:
                    new_doc["id"] = old_id
                new_doc["_id"] = ObjectId()
                mdb[table].delete_one({"_id": old_id})
                mdb[table].insert_one(new_doc)
        except Exception:
            pass


def sync_doc(collection: str, doc_id, data: dict):
    """Upsert a document into MongoDB Atlas using ObjectId _id and relational id."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    clean = {k: v for k, v in data.items() if k != "_id"}
    clean["id"] = doc_id
    mdb[collection].update_one(
        {"id": doc_id},
        {"$set": clean, "$setOnInsert": {"_id": ObjectId()}},
        upsert=True,
    )


def delete_doc(collection: str, doc_id):
    """Delete a document from MongoDB Atlas when MONGO_URI is configured."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    mdb[collection].delete_one({"id": doc_id})


def delete_old_logs(cutoff_ts: int):
    """Remove delivery logs older than 14 days from MongoDB Atlas."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    try:
        mdb["logs"].delete_many({"created_at": {"$lt": cutoff_ts}})
    except Exception:
        pass


def hydrate_sqlite_from_mongo(conn):
    """Hydrate empty local SQLite tables from MongoDB Atlas on startup."""
    mdb = get_mongo_db()
    if not _mongo_ready(mdb):
        return
    for table in CORE_COLLECTIONS:
        try:
            local_count = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            docs = list(mdb[table].find({}))
            if not docs:
                continue
            if table == "users" and local_count > 1:
                continue
            if table != "users" and local_count > 0:
                continue
            cols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
            for doc in docs:
                row = {k: v for k, v in doc.items() if k in cols}
                if not row:
                    continue
                keys = ", ".join(row.keys())
                placeholders = ", ".join(["?"] * len(row))
                conn.execute(
                    f"INSERT OR IGNORE INTO {table} ({keys}) VALUES ({placeholders})",
                    tuple(row.values()),
                )
        except Exception:
            pass


def sync_all_to_mongo(conn):
    """Sync all core tables from SQLite into MongoDB Atlas preserving ObjectId _id."""
    mdb = get_mongo_db()
    if not _mongo_ready(mdb):
        return
    for table in CORE_COLLECTIONS:
        try:
            rows = conn.execute(f"SELECT * FROM {table}").fetchall()
            ops = []
            for r in rows:
                d = dict(r)
                doc_id = d.get("id")
                if doc_id is not None:
                    ops.append(
                        UpdateOne(
                            {"id": doc_id},
                            {"$set": d, "$setOnInsert": {"_id": ObjectId()}},
                            upsert=True,
                        )
                    )
            if ops:
                mdb[table].bulk_write(ops, ordered=False)
        except Exception:
            pass


def async_sync_mongo():
    """Sync all SQLite tables to MongoDB Atlas in a non-blocking background thread."""
    if not getenv("MONGO_URI", "").strip():
        return
    def _run():
        from app.db.database import db
        with db() as conn:
            sync_all_to_mongo(conn)
    threading.Thread(target=_run, daemon=True).start()


def next_id(name: str) -> int:
    """Return an atomic auto-incrementing integer ID for a MongoDB collection."""
    mdb = get_mongo_db()
    if mdb is None:
        raise RuntimeError("MONGO_URI is not configured")
    doc = mdb["counters"].find_one_and_update(
        {"_id": name},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=True,
    )
    return int(doc["seq"])


def ensure_indexes():
    """Create MongoDB indexes and migrate legacy integer _ids to ObjectId."""
    mdb = get_mongo_db()
    if not _mongo_ready(mdb):
        return
    try:
        _migrate_non_object_ids(mdb)
        for table in CORE_COLLECTIONS:
            try:
                mdb[table].create_index("id", unique=True, sparse=True)
            except Exception:
                pass
        mdb["users"].create_index("email", unique=True)
        mdb["companies"].create_index("name", unique=True)
        mdb["accounts"].create_index([("network", 1), ("external", 1)], unique=True)
        mdb["posts"].create_index("due")
        mdb["deliveries"].create_index("post")
        mdb["deliveries"].create_index("account")
        mdb["deliveries"].create_index("status")
        mdb["logs"].create_index("created_at")
    except Exception as exc:
        logging.warning("MongoDB ensure_indexes skipped (will retry on sync): %s", exc)
