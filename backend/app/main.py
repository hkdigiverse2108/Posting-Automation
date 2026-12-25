from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.routes import accounts, auth, media, posts, subadmins, tasks
from app.core.config import MAX_MB, SITE
from app.db.database import db, init_db
from app.db.mongo import ensure_indexes, sync_all_to_mongo
from app.social.worker import start_workers


@asynccontextmanager
async def lifespan(app):
    init_db()
    with db() as c:
        ensure_indexes()
        sync_all_to_mongo(c)
    stop = start_workers()
    try:
        yield
    finally:
        stop()


app = FastAPI(
    title="Planner API",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.middleware("http")
async def guard(req: Request, call_next):
    if req.method not in ("GET", "HEAD"):
        origin = req.headers.get("origin", SITE)
        if (
            req.headers.get("X-Planner") != "1"
            or (
                origin != SITE
                and not origin.startswith("http://localhost:")
                and not origin.endswith(".trycloudflare.com")
            )
        ):
            return JSONResponse({"detail": "Check SITE_URL and reload the page."}, 403)
        if int(req.headers.get("content-length") or 0) > (MAX_MB + 1) * 1024**2:
            return JSONResponse({"detail": "Upload too large."}, 413)
    response = await call_next(req)
    response.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
            "Referrer-Policy": "no-referrer",
        }
    )
    return response


@app.get("/health")
def health():
    return {"ok": True}


for route in (auth, subadmins, tasks, accounts, media, posts):
    app.include_router(route.router)
