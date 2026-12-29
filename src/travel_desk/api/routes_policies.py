"""Policy endpoints #18–#23 (docs/api.md §3)."""
from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Form, Header, Request, UploadFile
from sse_starlette.sse import EventSourceResponse

from travel_desk.api.deps import current_user
from travel_desk.api.errors import get_trace_id
from travel_desk.services import policies, policy_agent, policy_memory, policy_qa
from travel_desk.services.errors import ServiceError

router = APIRouter(prefix="/api", tags=["policies"])


@router.post("/policy/ask")
async def ask(request: Request, body: Any = Body(None), user: dict = Depends(current_user)):
    state = request.app.state
    return await policy_qa.ask(state.settings, state.policy_qa, user, body, trace_id=get_trace_id(request))


@router.post("/policy/ask-agent")
async def ask_agent(request: Request, body: Any = Body(None), user: dict = Depends(current_user)):
    """Enhanced agent chain (real mode); fake/recorded falls back to the delivered path."""
    state = request.app.state
    return await policy_agent.ask_agent(state.settings, state.policy_agent, state.policy_qa, user, body,
                                        trace_id=get_trace_id(request))


@router.post("/policy/ask-agent/stream")
async def ask_agent_stream(request: Request, body: Any = Body(None), user: dict = Depends(current_user)):
    state = request.app.state
    clean_body, _ = policy_memory.split_body(body)
    _, requested = policy_qa.check_ask(clean_body)
    policy_qa._resolve_version(state.settings, user, requested)
    trace_id = get_trace_id(request)

    async def frames():
        queue: asyncio.Queue = asyncio.Queue()
        def progress(event):
            queue.put_nowait(("progress", event))
        async def run():
            try:
                response = await policy_agent.ask_agent(state.settings, state.policy_agent, state.policy_qa,
                                                        user, body, trace_id=trace_id, progress=progress)
                queue.put_nowait(("done", {"response": response}))
            except ServiceError as exc:
                queue.put_nowait(("error", {"message": exc.message, "code": exc.code}))
            except Exception:
                queue.put_nowait(("error", {"message": "服务器内部错误", "code": "INTERNAL_ERROR"}))
        task = asyncio.create_task(run())
        try:
            while True:
                kind, payload = await queue.get()
                if kind == "done":
                    # Only expose text after citation checks and persistence have succeeded.
                    answer = payload["response"].get("answer") or ""
                    for pos in range(0, len(answer), 8):
                        chunk = {"event_id": uuid.uuid4().hex, "type": "answer_delta", "text": answer[pos:pos + 8]}
                        yield {"id": chunk["event_id"], "event": "answer_delta", "data": json.dumps(chunk, ensure_ascii=False)}
                        await asyncio.sleep(0.02)
                event = {"event_id": uuid.uuid4().hex, "type": kind, **payload}
                yield {"id": event["event_id"], "event": kind, "data": json.dumps(event, ensure_ascii=False)}
                if kind in ("done", "error"):
                    break
        finally:
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
    return EventSourceResponse(frames(), ping=15)


@router.get("/policies")
def list_policies(request: Request, user: dict = Depends(current_user)):
    return policies.list_policies(request.app.state.settings, user)


@router.get("/policies/{version}")
def get_policy(version: str, request: Request, user: dict = Depends(current_user)):
    return policies.get_policy(request.app.state.settings, user, version)


@router.post("/policies", status_code=201)
async def upload_policy(request: Request, file: UploadFile | None = File(None), version: Any = Form(None),
                        effective_date: Any = Form(None), user: dict = Depends(current_user)):
    settings = request.app.state.settings
    data = await file.read(settings.max_upload_bytes + 1) if file is not None else None
    return policies.upload_policy(settings, user, version=version, effective_date=effective_date,
                                  filename=file.filename if file is not None else None, data=data,
                                  trace_id=get_trace_id(request))


@router.post("/policies/{version}/extract")
async def extract(version: str, request: Request, body: Any = Body(None), user: dict = Depends(current_user)):
    state = request.app.state
    return await policies.extract_rules(state.settings, state.rule_extractor, user, version, body,
                                        trace_id=get_trace_id(request))


@router.patch("/policies/{version}/rules/{rule_id}")
def update_rule(version: str, rule_id: str, request: Request, body: Any = Body(None),
                user: dict = Depends(current_user)):
    return policies.update_rule(request.app.state.settings, user, version, rule_id, body,
                                trace_id=get_trace_id(request))


@router.post("/policies/{version}/publish")
def publish(version: str, request: Request, user: dict = Depends(current_user),
            idempotency_key: str | None = Header(None, alias="Idempotency-Key")):
    return policies.publish(request.app.state.settings, user, version, idempotency_key=idempotency_key,
                            trace_id=get_trace_id(request))
