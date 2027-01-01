import secrets, time, re
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, field_validator
from sqlalchemy import select, delete, update
from .auth import current, Input, Name, profile, digest
from .db import (
    database,
    require,
    project,
    membership,
    Space,
    Project,
    Access,
    User,
    Member,
    Invite,
    File,
    Review,
    Finding,
    now,
)
from .live import notify

router = APIRouter()
managers = ("owner", "admin")


@router.get("/spaces")
def spaces(u=Depends(current), db=Depends(database)):
    return [
        dict(id=s.id, name=s.name, role=m.role)
        for s, m in db.execute(
            select(Space, Member)
            .join(Member)
            .where(Member.user == u.id)
            .order_by(Space.id)
        )
    ]


@router.post("/spaces")
def create(body: Name, u=Depends(current), db=Depends(database)):
    s = Space(name=body.name)
    db.add(s)
    db.flush()
    db.add(Member(space=s.id, user=u.id, role="owner"))
    db.commit()
    return s.id


@router.put("/spaces/{sid}")
def rename(sid: int, body: Name, u=Depends(current), db=Depends(database)):
    membership(db, u, sid, managers)
    require(db, Space, sid).name = body.name
    db.commit()


@router.post("/spaces/{sid}/invite")
def invite(sid: int, u=Depends(current), db=Depends(database)):
    membership(db, u, sid, managers)
    key = secrets.token_urlsafe(24)
    db.add(Invite(space=sid, key=digest(key), expires=int(time.time()) + 86400))
    db.commit()
    return key


class Token(Input):
    token: str = Field(min_length=32, max_length=32)


@router.post("/join")
def join(body: Token, u=Depends(current), db=Depends(database)):
    key = digest(body.token)
    sid = require(db, Invite, key).space
    if not db.execute(
        delete(Invite).where(Invite.key == key, Invite.expires > int(time.time()))
    ).rowcount:
        raise HTTPException(410, "Invitation expired or used")
    db.add(Member(space=sid, user=u.id, role="member"))
    db.commit()
    return sid


class Role(Input):
    role: Literal["member", "admin", "remove"]


@router.put("/spaces/{sid}/members/{uid}")
def role(sid: int, uid: int, body: Role, u=Depends(current), db=Depends(database)):
    membership(db, u, sid, ("owner",))
    m = membership(db, require(db, User, uid), sid, ("admin", "member"))
    if body.role == "remove":
        db.delete(m)
    else:
        m.role = body.role
    db.commit()
    for pid in db.scalars(select(Project.id).filter_by(space=sid)):
        notify(pid)


@router.get("/spaces/{sid}")
def overview(sid: int, u=Depends(current), db=Depends(database)):
    membership(db, u, sid)
    members = [
        dict(**profile(a), role=m.role)
        for a, m in db.execute(
            select(User, Member).join(Member).where(Member.space == sid)
        )
    ]
    projects = list(
        db.scalars(
            select(Project).filter_by(space=sid).order_by(Project.updated.desc())
        )
    )
    visible, restricted = [], []
    for p in projects:
        try:
            project(db, u, p.id)
            visible.append(p)
        except HTTPException as e:
            if e.status_code != 403:
                raise
            grant = db.scalar(select(Access).filter_by(project=p.id, user=u.id))
            restricted.append(dict(id=p.id, name=p.name, state=grant.state if grant else "none"))
    allowed = {p.id for p in visible}
    projects = visible
    history = {}
    rows = db.execute(
        select(
            Review.id, Review.path, Review.mode, Review.created, Review.project, Finding
        )
        .join(Project, Project.id == Review.project)
        .outerjoin(Finding, Finding.review == Review.id)
        .where(Project.space == sid)
        .order_by(Review.id.desc(), Finding.id)
    )
    for rid, path, mode, date, pid, f in rows:
        if pid not in allowed:
            continue
        r = history.setdefault(
            rid,
            dict(id=rid, path=path, mode=mode, created=date, project=pid, findings=[]),
        )
        if f:
            r["findings"].append(
                dict(
                    id=f.id,
                    status=f.status,
                    title=f.detail["title"],
                    severity=f.detail["severity"],
                )
            )
    return dict(members=members, projects=projects, history=list(history.values()), restricted=restricted)


class Settings(Name):
    standards: str = Field(default="", max_length=500)
    visibility: Literal["workspace", "private"] = "workspace"


@router.post("/spaces/{sid}/projects")
def add_project(sid: int, body: Settings, u=Depends(current), db=Depends(database)):
    membership(db, u, sid, managers)
    p = Project(space=sid, **body.model_dump())
    db.add(p)
    db.commit()
    return p.id


@router.put("/projects/{pid}")
def settings(pid: int, body: Settings, u=Depends(current), db=Depends(database)):
    p = project(db, u, pid, True)
    p.name, p.standards, p.updated, p.visibility = body.name, body.standards, now(), body.visibility
    db.commit()
    notify(pid)


def valid_path(path):
    if not re.fullmatch(r"[A-Za-z0-9_@. +/()-]{1,180}", path) or any(
        x.strip() in ("", ".", "..") for x in path.split("/")
    ):
        raise ValueError("Invalid relative path")
    return path


class Content(Input):
    path: str
    code: str = Field(max_length=60000)
    check_path = field_validator("path")(valid_path)


class Edit(Content):
    version: int = Field(ge=1, le=2147483646)


@router.get("/projects/{pid}/files")
def files(pid: int, u=Depends(current), db=Depends(database)):
    project(db, u, pid)
    return list(db.scalars(select(File).filter_by(project=pid).order_by(File.path)))


@router.post("/projects/{pid}/files")
def create_file(pid: int, body: Content, u=Depends(current), db=Depends(database)):
    project(db, u, pid).updated = now()
    f = File(project=pid, **body.model_dump())
    db.add(f)
    db.commit()
    notify(pid)
    return f


def change(db, u, pid, fid, version, body=None):
    p = project(db, u, pid)
    stmt = (
        delete(File)
        if body is None
        else update(File).values(code=body.code, path=body.path, version=version + 1)
    )
    if not db.execute(
        stmt.where(File.project == pid, File.id == fid, File.version == version)
    ).rowcount:
        raise HTTPException(
            409, "File changed or deleted. Compare your draft with the saved copy."
        )
    p.updated = now()
    db.commit()
    notify(pid)
    return version + 1


@router.put("/projects/{pid}/files/{fid}")
def edit(pid: int, fid: int, body: Edit, u=Depends(current), db=Depends(database)):
    return change(db, u, pid, fid, body.version, body)


@router.delete("/projects/{pid}/files/{fid}")
def remove(pid: int, fid: int, version: int, u=Depends(current), db=Depends(database)):
    return change(db, u, pid, fid, version)


@router.post("/projects/{pid}/access")
def request_access(pid: int, u=Depends(current), db=Depends(database)):
    p = require(db, Project, pid)
    membership(db, u, p.space)
    if p.visibility != "private":
        raise HTTPException(422, "Project is already shared")
    grant = db.scalar(select(Access).filter_by(project=pid, user=u.id))
    if not grant:
        grant = Access(project=pid, user=u.id, state="pending")
        db.add(grant)
    elif grant.state != "approved":
        grant.state = "pending"
    db.commit()
    return grant.state


@router.get("/projects/{pid}/access")
def requests(pid: int, u=Depends(current), db=Depends(database)):
    project(db, u, pid, True)
    return [dict(user=a.user, name=name, state=a.state)
            for a, name in db.execute(select(Access, User.name).join(User, User.id == Access.user)
            .where(Access.project == pid))]


class AccessDecision(Input):
    state: Literal["approved", "denied"]


@router.put("/projects/{pid}/access/{uid}")
def decide_access(pid: int, uid: int, body: AccessDecision, u=Depends(current), db=Depends(database)):
    p = project(db, u, pid, True)
    membership(db, require(db, User, uid), p.space)
    grant = db.scalar(select(Access).filter_by(project=pid, user=uid))
    if not grant:
        raise HTTPException(404, "Request unavailable")
    grant.state = body.state
    db.commit()
    notify(pid)
