from fastapi import APIRouter, Depends, Query

from app.api.deps import reader
from app.db.database import db
from app.db.mongo import get_mongo_db
from app.social import now

router = APIRouter()

RETENTION_SECONDS = 14 * 86400


@router.get("/logs")
def list_logs(
    status: str = "",
    network: str = "",
    company: int = 0,
    search: str = Query("", max_length=200),
    days: int = Query(14, ge=1, le=14),
    offset: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=500),
    u=Depends(reader),
):
    cutoff = now() - days * 86400
    mdb = get_mongo_db()
    if mdb is not None:
        query: dict = {"created_at": {"$gte": cutoff}}
        if status.strip():
            query["status"] = status.strip()
        if network.strip():
            query["network"] = network.strip()
        if company > 0:
            query["company_id"] = company
        if search.strip():
            rx = {"$regex": search.strip(), "$options": "i"}
            query["$or"] = [
                {"post_title": rx},
                {"account_name": rx},
                {"company_name": rx},
                {"error": rx},
            ]
        col = mdb["logs"]
        total = col.count_documents(query)
        docs = list(
            col.find(query, {"_id": 0})
            .sort([("created_at", -1), ("id", -1)])
            .skip(offset)
            .limit(limit)
        )
        return {"total": total, "items": docs}

    where = ["created_at >= ?"]
    args: list = [cutoff]
    if status.strip():
        where.append("status = ?")
        args.append(status.strip())
    if network.strip():
        where.append("network = ?")
        args.append(network.strip())
    if company > 0:
        where.append("company_id = ?")
        args.append(company)
    if search.strip():
        like = f"%{search.strip().casefold()}%"
        where.append(
            "(fold(post_title) LIKE ? OR fold(account_name) LIKE ? OR fold(company_name) LIKE ? OR fold(error) LIKE ?)"
        )
        args.extend([like, like, like, like])

    clause = " WHERE " + " AND ".join(where)
    with db() as c:
        total = c.execute("SELECT COUNT(*) FROM logs" + clause, args).fetchone()[0]
        rows = c.execute(
            "SELECT * FROM logs" + clause + " ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
            [*args, limit, offset],
        ).fetchall()
    return {"total": total, "items": [dict(r) for r in rows]}
