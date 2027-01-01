import hashlib, secrets, time
from collections import defaultdict, deque
from threading import Lock, BoundedSemaphore
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from sqlalchemy import delete, select
from pydantic import BaseModel, ConfigDict, Field, field_validator
from .db import User, Login, database

router = APIRouter()
hasher = PasswordHasher(memory_cost=32768, parallelism=1, time_cost=3)
workers = BoundedSemaphore(2)
attempts = defaultdict(deque)
lock = Lock()


def limit(key, count):
    with lock:
        q = attempts[key]
        t = time.monotonic()
        while q and t - q[0] > 60:
            q.popleft()
        if len(q) >= count:
            raise HTTPException(429, "Too many requests. Retry in one minute.")
        q.append(t)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    @field_validator("*")
    @classmethod
    def safe(cls, v):
        if isinstance(v, str):
            v.encode()
            if "\0" in v:
                raise ValueError("Invalid text")
        return v


class Name(Input):
    name: str = Field(min_length=1, max_length=60)

    @field_validator("name")
    @classmethod
    def trimmed(cls, v):
        if not v.strip():
            raise ValueError("Name required")
        return v.strip()


class Credentials(Input):
    name: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,32}$")
    password: str = Field(min_length=12, max_length=128)


def digest(key):
    return hashlib.sha256(key.encode()).hexdigest()


def session_user(db, key):
    login = db.get(Login, digest(key or ""))
    if not login or login.expires <= time.time():
        raise HTTPException(401, "Sign in to continue")
    return db.get(User, login.user)


def current(request: Request, db=Depends(database)):
    return session_user(db, request.cookies.get("studio"))


def profile(u):
    return dict(id=u.id, name=u.name, display=u.display)


@router.post("/register")
@router.post("/login")
def login(
    body: Credentials, request: Request, response: Response, db=Depends(database)
):
    limit(("login", request.client.host), 20)
    name = body.name.lower()
    with workers:
        if request.url.path.endswith("/register"):
            u = User(name=name, display=body.name, password=hasher.hash(body.password))
            db.add(u)
            db.flush()
        else:
            u = db.scalar(select(User).filter_by(name=name))
            try:
                if not u:
                    raise VerifyMismatchError()
                hasher.verify(u.password, body.password)
            except VerifyMismatchError:
                raise HTTPException(401, "Invalid username or password")
    token = secrets.token_urlsafe(32)
    db.execute(delete(Login).where(Login.expires <= int(time.time())))
    db.add(Login(key=digest(token), user=u.id, expires=int(time.time()) + 86400))
    db.commit()
    response.set_cookie(
        "studio",
        token,
        max_age=86400,
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
    )
    return profile(u)


@router.post("/logout")
def logout(request: Request, response: Response, db=Depends(database)):
    db.execute(delete(Login).filter_by(key=digest(request.cookies.get("studio", ""))))
    db.commit()
    response.delete_cookie("studio")
    return True


@router.get("/me")
def me(u=Depends(current)):
    return profile(u)


@router.put("/me")
def update(body: Name, u=Depends(current), db=Depends(database)):
    u.display = body.name
    db.commit()
    return profile(u)
