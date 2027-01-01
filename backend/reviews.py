from typing import Optional, Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select
import app as ollama
from .auth import Input, current, limit
from .db import database, require, project, File, Review, Finding, Comment, User, now
from .github import Pull, pull
from .live import notify

router = APIRouter()


class Target(Input):
    id: int
    version: int


class Selection(Input):
    file: Target
    before: str = Field(max_length=60000)
    selected: str = Field(min_length=1, max_length=12000)


class Patch(Pull):
    path: str = Field(max_length=1024)
    sha: str = Field(max_length=64)
    patch: str = Field(max_length=12000)


class Request(Input):
    mode: Literal["demo", "files", "selection", "pull"]
    files: list[Target] = Field(default_factory=list, max_length=5)
    selection: Optional[Selection] = None
    pull: Optional[Patch] = None
    language: str = Field(default="auto", pattern=r"^[a-zA-Z0-9+#-]{1,30}$")


def snapshot(db, u, pid, b):
    def read(t):
        f = require(db, File, t.id)
        if f.project != pid or f.version != t.version:
            raise HTTPException(409, "Source changed. Reload and try again.")
        return f

    if b.mode == "pull" and b.pull:
        a = b.pull
        items = pull(pid, a, u, db)
        if not any(
            item == dict(path=a.path, sha=a.sha, patch=a.patch) for item in items
        ):
            raise HTTPException(409, "Patch changed. Reload the pull request.")
        return a.path, a.patch, a.model_dump(exclude={"patch", "token"})
    if b.mode == "selection" and b.selection:
        s = b.selection
        f = read(s.file)
        if not f.code.startswith(s.before + s.selected):
            raise HTTPException(409, "Selection no longer matches")
        return (
            f.path,
            s.selected,
            dict(first=s.before.count("\n") + 1, version=f.version),
        )
    if b.mode == "files" and b.files:
        files = [read(t) for t in b.files]
        if len(files) == 1:
            return files[0].path, files[0].code, dict(version=files[0].version)
        return (
            f"{len(files)} files",
            "\n".join(f"--- {f.path} (v{f.version})\n{f.code}" for f in files),
            dict(files=[t.model_dump() for t in b.files]),
        )
    if b.mode == "demo":
        return "orders.py", ollama.SAMPLE, {}
    raise HTTPException(422, "Choose review input")


@router.post("/projects/{pid}/reviews")
def run(pid: int, b: Request, u=Depends(current), db=Depends(database)):
    p = project(db, u, pid)
    limit(("review", u.id), 20)
    standards = p.standards if b.mode != "demo" else ""
    path, code, source = snapshot(db, u, pid, b)
    if not code.strip() or len(code) > 12000:
        raise HTTPException(422, "Review 1–12,000 characters including file headers.")
    db.rollback()
    language = (
        "unified diff, focus on additions and use patch row numbers"
        if b.mode == "pull"
        else (path if b.language == "auto" else b.language)
    )
    if b.mode != "demo":
        source.update(model=ollama.MODEL, language=language)
    try:
        result = (
            ollama.demo_review()
            if b.mode == "demo"
            else ollama.model_review(code, language, standards)
        )
    except (RuntimeError, ValueError) as e:
        raise HTTPException(503, str(e))
    project(db, u, pid).updated = now()
    r = Review(
        project=pid,
        mode=b.mode,
        path=path,
        code=code,
        source=source,
        standards=standards,
        summary=result["summary"],
    )
    db.add(r)
    db.flush()
    db.add_all(Finding(review=r.id, detail=f) for f in result["findings"])
    db.commit()
    notify(pid)
    return r.id


def access(db, u, rid):
    r = require(db, Review, rid)
    project(db, u, r.project)
    return r


@router.get("/reviews/{rid}")
def detail(rid: int, u=Depends(current), db=Depends(database)):
    r = access(db, u, rid)
    findings = [
        dict(id=f.id, status=f.status, **f.detail)
        for f in db.scalars(select(Finding).filter_by(review=rid).order_by(Finding.id))
    ]
    comments = [
        dict(author=name, body=c.body, created=c.created, finding=c.finding)
        for c, name in db.execute(
            select(Comment, User.name)
            .join(User)
            .where(Comment.review == rid)
            .order_by(Comment.id)
        )
    ]
    return dict(review=r, findings=findings, comments=comments)


class Decision(Input):
    status: Literal["open", "resolved", "dismissed"]


@router.put("/findings/{fid}")
def decide(fid: int, b: Decision, u=Depends(current), db=Depends(database)):
    f = require(db, Finding, fid)
    r = access(db, u, f.review)
    f.status = b.status
    db.commit()
    notify(r.project)


class Message(Input):
    body: str = Field(min_length=1, max_length=2000)
    finding: Optional[int] = None


@router.post("/reviews/{rid}/comments")
def comment(rid: int, b: Message, u=Depends(current), db=Depends(database)):
    r = access(db, u, rid)
    if not b.body.strip() or (
        b.finding is not None and require(db, Finding, b.finding).review != rid
    ):
        raise HTTPException(422, "Invalid comment or thread")
    db.add(Comment(review=rid, author=u.id, **b.model_dump()))
    db.commit()
    notify(r.project)
