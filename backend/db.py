"""Team storage. The legacy reviews database stays private and independent."""

import os
from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    ForeignKey,
    JSON,
    UniqueConstraint,
    create_engine,
    event,
    text,
    select,
)
from sqlalchemy.orm import declarative_base, sessionmaker
from fastapi import HTTPException

Base = declarative_base()
engine = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///./studio.sqlite"),
    hide_parameters=True,
    pool_pre_ping=True,
)
Session = sessionmaker(engine, expire_on_commit=False)

if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def foreign_keys(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=10000")


def now():
    return datetime.now(timezone.utc).isoformat()


def pk():
    return Column(Integer, primary_key=True)


def ref(table):
    return Column(
        Integer,
        ForeignKey(table + ".id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )


class User(Base):
    __tablename__ = "users"
    id = pk()
    name = Column(String, unique=True, nullable=False)
    password = Column(String, nullable=False)
    display = Column(String, nullable=False)


class Login(Base):
    __tablename__ = "logins"
    key = Column(String, primary_key=True)
    user = ref("users")
    expires = Column(Integer, nullable=False)


class Space(Base):
    __tablename__ = "spaces"
    id = pk()
    name = Column(String, nullable=False)


class Member(Base):
    __tablename__ = "members"
    id = pk()
    space = ref("spaces")
    user = ref("users")
    role = Column(String, nullable=False)
    __table_args__ = (UniqueConstraint("space", "user"),)


class Invite(Base):
    __tablename__ = "invites"
    key = Column(String, primary_key=True)
    space = ref("spaces")
    expires = Column(Integer, nullable=False)


class Project(Base):
    __tablename__ = "projects"
    id = pk()
    space = ref("spaces")
    name = Column(String, nullable=False)
    standards = Column(Text, default="")
    updated = Column(String, default=now)
    visibility = Column(String, nullable=False, default="workspace")


class Access(Base):
    __tablename__ = "project_access"
    id = pk()
    project = ref("projects")
    user = ref("users")
    state = Column(String, nullable=False, default="pending")
    __table_args__ = (UniqueConstraint("project", "user"),)


class File(Base):
    __tablename__ = "files"
    __table_args__ = (
        UniqueConstraint("project", "path"),
        {"sqlite_autoincrement": True},
    )
    id = pk()
    project = ref("projects")
    path = Column(String, nullable=False)
    code = Column(Text, nullable=False)
    version = Column(Integer, default=1, nullable=False)


class Review(Base):
    __tablename__ = "snapshots"
    id = pk()
    project = ref("projects")
    created = Column(String, default=now)
    mode = Column(String)
    path = Column(String)
    code = Column(Text)
    standards = Column(Text)
    summary = Column(Text)
    source = Column(JSON)


class Finding(Base):
    __tablename__ = "findings"
    id = pk()
    review = ref("snapshots")
    status = Column(String, default="open")
    detail = Column(JSON)


class Comment(Base):
    __tablename__ = "discussion"
    id = pk()
    review = ref("snapshots")
    finding = Column(Integer, ForeignKey("findings.id", ondelete="CASCADE"))
    author = ref("users")
    body = Column(Text)
    created = Column(String, default=now)


def migrate():
    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            conn.execute(text("SELECT pg_advisory_xact_lock(740207)"))
        else:
            conn.exec_driver_sql("BEGIN IMMEDIATE")
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS schema_versions(version INTEGER PRIMARY KEY)"
            )
        )
        version = conn.scalar(
            text("SELECT COALESCE(MAX(version),0) FROM schema_versions")
        )
        if version > 2:
            raise RuntimeError("Database requires a newer server")
        if version == 0:
            Base.metadata.create_all(conn, checkfirst=True)
            conn.execute(text("INSERT INTO schema_versions VALUES(1)"))
        if version < 2:
            from sqlalchemy import inspect
            if "visibility" not in {c["name"] for c in inspect(conn).get_columns("projects")}:
                conn.execute(text("ALTER TABLE projects ADD COLUMN visibility VARCHAR NOT NULL DEFAULT 'workspace'"))
            Access.__table__.create(conn, checkfirst=True)
            conn.execute(text("INSERT INTO schema_versions VALUES(2)"))


def database():
    with Session() as db:
        yield db


def require(db, model, key):
    row = db.get(model, key)
    if not row:
        raise HTTPException(404, "Item unavailable")
    return row


def membership(db, user, space, roles=None):
    m = db.scalar(select(Member).filter_by(space=space, user=user.id))
    if not m or (roles and m.role not in roles):
        raise HTTPException(403, "Insufficient workspace permissions")
    return m


def project(db, user, pid, manage=False):
    p = require(db, Project, pid)
    m = membership(db, user, p.space, ("admin", "owner") if manage else None)
    if p.visibility == "private" and m.role == "member":
        grant = db.scalar(select(Access).filter_by(project=pid, user=user.id, state="approved"))
        if not grant:
            raise HTTPException(403, "Project access required")
    return p


if __name__ == "__main__":
    migrate()
