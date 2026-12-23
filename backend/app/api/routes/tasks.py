from fastapi import APIRouter, Depends

from app.api.deps import need
from app.db.database import q
from app.schemas.models import Task

router = APIRouter()


@router.get("/tasks")
def tasks(u=Depends(need("dashboard", "calendar", "tasks"))):
    if u["role"] == "admin":
        return q("SELECT * FROM tasks ORDER BY date,time")[0]
    return q("SELECT * FROM tasks WHERE owner=? ORDER BY date,time", u["id"])[0]


@router.post("/tasks")
def add_task(t: Task, u=Depends(need("tasks"))):
    q(
        "INSERT INTO tasks(owner,title,date,time) VALUES(?,?,?,?)",
        u["id"],
        t.title,
        t.date,
        t.time,
    )


@router.put("/tasks/{i}")
def edit_task(i: int, t: Task, u=Depends(need("tasks"))):
    q(
        "UPDATE tasks SET title=?,date=?,time=?,done=? WHERE id=? AND (owner=? OR ?='admin')",
        t.title,
        t.date,
        t.time,
        t.done,
        i,
        u["id"],
        u["role"],
    )


@router.delete("/tasks/{i}")
def del_task(i: int, u=Depends(need("tasks"))):
    q("DELETE FROM tasks WHERE id=? AND (owner=? OR ?='admin')", i, u["id"], u["role"])
