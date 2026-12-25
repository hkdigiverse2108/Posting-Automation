from fastapi import APIRouter, Depends, Query

from app.api.deps import reader
from app.db.database import db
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
