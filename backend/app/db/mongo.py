from os import getenv
import threading
from pymongo import MongoClient, ReplaceOne

_client: MongoClient | None = None


def get_mongo_db():
    """Return the MongoDB Atlas database if MONGO_URI is configured, else None."""
    global _client
    uri = getenv("MONGO_URI", "").strip()
    if not uri:
        return None
    if _client is None:
        _client = MongoClient(uri, serverSelectionTimeoutMS=5000)
    db_name = getenv("MONGO_DB", "planner").strip() or "planner"
    return _client[db_name]


def sync_doc(collection: str, doc_id, data: dict):
    """Upsert a document into MongoDB Atlas when MONGO_URI is configured."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    mdb[collection].update_one(
        {"_id": doc_id},
        {"$set": {**data, "_id": doc_id}},
        upsert=True,
    )


def delete_doc(collection: str, doc_id):
    """Delete a document from MongoDB Atlas when MONGO_URI is configured."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    mdb[collection].delete_one({"_id": doc_id})


def sync_all_to_mongo(conn):
    """Sync all core tables from SQLite into MongoDB Atlas using bulk_write and delete sync."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    for table in ("users", "companies", "accounts", "posts", "deliveries", "media", "logs"):
        try:
            rows = conn.execute(f"SELECT * FROM {table}").fetchall()
            ops = []
            active_ids = []
            for r in rows:
                d = dict(r)
                doc_id = d.get("id")
                if doc_id is not None:
                    active_ids.append(doc_id)
                    ops.append(ReplaceOne({"_id": doc_id}, {**d, "_id": doc_id}, upsert=True))
            if ops:
                mdb[table].bulk_write(ops, ordered=False)
            if active_ids:
                mdb[table].delete_many({"_id": {"$nin": active_ids}})
            else:
                mdb[table].delete_many({})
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
    """Create MongoDB indexes for fast queries and uniqueness."""
    mdb = get_mongo_db()
    if mdb is None:
        return
    mdb["users"].create_index("email", unique=True)
    mdb["companies"].create_index("name", unique=True)
    mdb["accounts"].create_index([("network", 1), ("external", 1)], unique=True)
    mdb["posts"].create_index("due")
    mdb["deliveries"].create_index("post")
    mdb["deliveries"].create_index("account")
    mdb["deliveries"].create_index("status")
    mdb["logs"].create_index("created_at")
