"""Repository-scoped token supplied per action, never persisted."""

import base64, json
from urllib.parse import quote
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, field_validator
from .db import database, project, require, Review
from .auth import current, Input, limit
from .team import valid_path, Content, create_file

router = APIRouter()


class Repo(Input):
    repo: str = Field(pattern=r"^[\w-]+/[\w.-]+$", max_length=180)
    token: str = Field(pattern="^[A-Za-z0-9_]+$", min_length=10, max_length=255)

    @field_validator("repo")
    @classmethod
    def check(cls, v):
        return valid_path(v)


class Browse(Repo):
    path: str = ""

    @field_validator("path")
    @classmethod
    def check_file(cls, v):
        return valid_path(v) if v else ""


class Pull(Repo):
    number: int = Field(gt=0, le=99999999)
    page: int = Field(default=1, ge=1, le=100)


def call(auth, suffix, post=None):
    headers = {
        "Authorization": "Bearer " + auth.token,
        "Accept": "application/vnd.github+json",
    }
    try:
        with httpx.Client(trust_env=False, timeout=20) as client, client.stream(
            "POST" if post else "GET",
            "https://api.github.com/repos/" + auth.repo + suffix,
            headers=headers,
            json=post,
        ) as r:
            if not r.is_success:
                if r.status_code == 429 or (r.status_code == 403 and r.headers.get("x-ratelimit-remaining") == "0"):
                    raise HTTPException(429, "GitHub rate limit reached. Retry after the limit resets.")
                if r.status_code == 401:
                    raise HTTPException(422, "GitHub token is invalid or expired.")
                if r.status_code in (403, 404):
                    raise HTTPException(403, "Repository unavailable or token lacks permission.")
                raise HTTPException(
                    502,
                    f"GitHub returned {r.status_code}. Check repository, token permissions and rate limit.",
                )
            data = bytearray()
            for chunk in r.iter_bytes():
                data.extend(chunk)
                if len(data) > 4000000:
                    raise HTTPException(413, "GitHub response too large")
            return json.loads(data)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Could not read GitHub response")


def authorize(db, u, pid):
    project(db, u, pid)
    limit(("github", u.id), 40)
    db.rollback()


@router.post("/projects/{pid}/browse")
def browse(pid: int, b: Browse, u=Depends(current), db=Depends(database)):
    authorize(db, u, pid)
    items = call(b, "/contents/" + quote(b.path))
    if not isinstance(items, list):
        raise HTTPException(422, "Choose a repository directory")
    return [
        dict(path=x["path"], type=x["type"])
        for x in items
        if x["type"] in ("dir", "file")
    ]


@router.post("/projects/{pid}/import")
def import_file(pid: int, b: Browse, u=Depends(current), db=Depends(database)):
    authorize(db, u, pid)
    item = call(b, "/contents/" + quote(b.path))
    try:
        if item["type"] != "file" or item["encoding"] != "base64":
            raise ValueError
        content = Content(path=b.path, code=base64.b64decode(item["content"]).decode())
    except (TypeError, ValueError, KeyError):
        raise HTTPException(422, "Choose a small UTF-8 text file")
    return create_file(pid, content, u, db)


@router.post("/projects/{pid}/pull")
def pull(pid: int, b: Pull, u=Depends(current), db=Depends(database)):
    authorize(db, u, pid)
    return [
        dict(path=x["filename"], patch=x.get("patch"), sha=x["sha"])
        for x in call(b, f"/pulls/{b.number}/files?per_page=30&page={b.page}")
    ]


class Publish(Repo):
    body: str = Field(min_length=1, max_length=4000)
    confirm: bool


@router.post("/reviews/{rid}/publish")
def publish(rid: int, b: Publish, u=Depends(current), db=Depends(database)):
    r = require(db, Review, rid)
    project(db, u, r.project)
    if (
        not b.confirm
        or r.mode != "pull"
        or r.source["repo"] != b.repo
        or not b.body.strip()
    ):
        raise HTTPException(422, "Confirm the destination and enter a comment")
    number = r.source["number"]
    authorize(db, u, r.project)
    return call(b, f"/issues/{number}/comments", {"body": b.body})["id"]
