import logging, os
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse
from fastapi import FastAPI, Request, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from . import auth, db, team, reviews, github, live


@asynccontextmanager
async def startup(api):
    os.umask(0o077)
    db.migrate()
    yield


app = FastAPI(lifespan=startup, docs_url=None, redoc_url=None, openapi_url=None)
for module in (auth, team, reviews, github, live):
    app.include_router(module.router, prefix="/api")
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=[urlparse(x).hostname for x in live.origins]
)


def error(code, msg):
    return JSONResponse({"detail": msg}, code)


@app.middleware("http")
async def boundaries(req: Request, call_next):
    if req.headers.get("origin") and req.headers["origin"] not in live.origins:
        return error(403, "Origin blocked")
    if req.method not in ("GET", "HEAD"):
        try:
            auth.limit(("write", req.client.host), 600)
        except HTTPException as e:
            return error(e.status_code, e.detail)
        if req.headers.get("content-type", "").split(";")[0] != "application/json":
            return error(415, "Expected JSON")
        n = req.headers.get("content-length", "")
        if (
            not n.isdigit()
            or len(n) > 6
            or int(n) > 400000
            or "transfer-encoding" in req.headers
        ):
            return error(413, "Request too large or missing length")
    response = await call_next(req)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"
    )
    return response


@app.exception_handler(RequestValidationError)
async def invalid(req, e):
    item = e.errors()[0]
    return error(
        422,
        "Invalid "
        + ".".join(map(str, item["loc"]))
        + " — "
        + item["type"].replace("_", " "),
    )


@app.exception_handler(SQLAlchemyError)
async def issue(req, e):
    if isinstance(e, IntegrityError):
        return error(409, "Already exists or no longer available")
    logging.error("Database failure: %s", type(e).__name__)
    return error(500, "Database unavailable")


dist = Path(__file__).resolve().parents[1] / "frontend/dist"
if dist.exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")
    app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
