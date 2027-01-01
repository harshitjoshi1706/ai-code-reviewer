"""Single-worker project notifications. Clients refetch through authorized routes."""

import asyncio, os
from anyio import from_thread
from fastapi import APIRouter, WebSocket, HTTPException, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool
from .db import Session, project
from .auth import session_user

origins = os.getenv(
    "ORIGINS",
    "http://localhost:8000,http://127.0.0.1:8000,http://localhost:5173,http://127.0.0.1:5173",
).split(",")
router = APIRouter()
rooms = {}


def wake(pid):
    for signal in list(rooms.get(pid, {})):
        signal.set()


def notify(pid):
    from_thread.run_sync(wake, pid)


def identity(key, pid):
    with Session() as db:
        u = session_user(db, key)
        project(db, u, pid)
        return u.name


@router.websocket("/live/{pid}")
async def live(ws: WebSocket, pid: int):
    if ws.headers.get("origin") not in origins:
        return await ws.close(code=1008)
    signal = asyncio.Event()
    key = ws.cookies.get("studio")
    try:
        name = await run_in_threadpool(identity, key, pid)
        await ws.accept()
        room = rooms.setdefault(pid, {})
        room[signal] = name
        wake(pid)
        while True:
            try:
                await asyncio.wait_for(signal.wait(), 15)
            except asyncio.TimeoutError:
                pass
            signal.clear()
            await run_in_threadpool(identity, key, pid)
            await ws.send_json(sorted(set(room.values())))
    except HTTPException:
        await ws.close(code=1008)
    except (WebSocketDisconnect, OSError, RuntimeError):
        pass
    finally:
        room = rooms.get(pid, {})
        if signal in room:
            del room[signal]
            wake(pid)
            if not room:
                rooms.pop(pid, None)
