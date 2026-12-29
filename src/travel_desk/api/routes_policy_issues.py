"""Administrator workflow for unresolved policy questions."""
from __future__ import annotations

import json
import uuid

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from travel_desk.api.deps import require_admin
from travel_desk.api.errors import get_trace_id
from travel_desk.api.routes_evaluation import Candidate, ctx, ensure_current, timestamp, validate
from travel_desk.db.database import db_session, read_session
from travel_desk.services import audit
from travel_desk.services.errors import ServiceError

router = APIRouter(prefix='/api/policy-issues', tags=['policy-issues'])


def missing():
    return ServiceError(404, 'ISSUE_NOT_FOUND', '待处理问题不存在')


def unpack(row):
    result = dict(row)
    result['evidence'] = json.loads(result.pop('evidence_json'))
    raw = result.pop('resolution_json')
    result['resolution'] = json.loads(raw) if raw else None
    return result


@router.get('')
def list_issues(request: Request, user: dict = Depends(require_admin)):
    with read_session(request.app.state.settings.db_path) as conn:
        return {'issues': [unpack(row) for row in conn.execute(
            'SELECT * FROM policy_issues ORDER BY created_at DESC LIMIT 200')]}


@router.delete('/{issue_id}')
def delete_issue(issue_id: str, request: Request, user: dict = Depends(require_admin)):
    settings = request.app.state.settings
    with db_session(settings.db_path) as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = conn.execute('SELECT * FROM policy_issues WHERE id=?', (issue_id,)).fetchone()
        if row is None:
            raise missing()
        conn.execute('DELETE FROM policy_issues WHERE id=?', (issue_id,))
        audit.record(conn, trip_id=None, revision=None, actor=user['id'], event_type='policy_issue_deleted',
                     payload={'issue_id': issue_id, 'status': row['status'], 'had_candidate': bool(row['candidate_id'])},
                     trace_id=get_trace_id(request), refs=[])
    return {'id': issue_id, 'status': 'deleted'}


@router.post('/{issue_id}/candidate', status_code=201)
def make_candidate(issue_id: str, body: Candidate, request: Request, user: dict = Depends(require_admin)):
    settings = request.app.state.settings
    version, digest, doc, chunks = ctx(settings, user)
    problems = validate(body, chunks)
    if problems:
        raise ServiceError(422, 'INVALID_CANDIDATE', '候选题检查未通过', {'checks': problems})
    source = [{'id': c.id, 'clause': c.clause, 'locator': c.locator, 'quote': c.quote}
              for c in chunks if c.clause in body.expected_clauses]
    if any(doc.locate(c['quote']) != c['locator'] for c in source):
        raise ServiceError(409, 'INVALID_SOURCE', '制度来源定位无法核验')
    with db_session(settings.db_path) as conn:
        conn.execute('BEGIN IMMEDIATE')
        ensure_current(conn, version, digest)
        issue = conn.execute('SELECT * FROM policy_issues WHERE id=?', (issue_id,)).fetchone()
        if issue is None:
            raise missing()
        if issue['status'] != 'open':
            raise ServiceError(409, 'ISSUE_ALREADY_LINKED', '问题已处理')
        if issue['candidate_id']:
            previous = conn.execute('SELECT status,version FROM eval_candidates WHERE id=?', (issue['candidate_id'],)).fetchone()
            if previous and previous['status'] != 'rejected' and previous['version'] == version:
                raise ServiceError(409, 'ISSUE_ALREADY_LINKED', '问题已有待审核或已通过候选题')
        if body.question != issue['question']:
            raise ServiceError(422, 'QUESTION_MISMATCH', '候选题问题必须与原问题一致')
        ident = str(uuid.uuid4())
        conn.execute('INSERT INTO eval_candidates VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
                     (ident, version, digest, json.dumps(source, ensure_ascii=False), body.model_dump_json(),
                      '[]', 'pending', timestamp(), user['id'], None, None, 'manual:policy_issue', issue['question']))
        conn.execute('UPDATE policy_issues SET candidate_id=? WHERE id=?', (ident, issue_id))
        audit.record(conn, trip_id=None, revision=None, actor=user['id'], event_type='policy_issue_candidate',
                     payload={'issue_id': issue_id, 'candidate_id': ident}, trace_id=get_trace_id(request), refs=[])
    return {'candidate_id': ident, 'status': 'pending'}


class Resolution(BaseModel):
    model_config = ConfigDict(extra='forbid')
    kind: str
    note: str = Field(min_length=1, max_length=1000)
    run_id: str | None = Field(default=None, max_length=100)


@router.post('/{issue_id}/resolve')
def resolve(issue_id: str, body: Resolution, request: Request, user: dict = Depends(require_admin)):
    if body.kind not in ('regression', 'policy_changed') or not body.note.strip():
        raise ServiceError(422, 'INVALID_RESOLUTION', '请选择处理方式并填写说明')
    settings = request.app.state.settings
    with db_session(settings.db_path) as conn:
        conn.execute('BEGIN IMMEDIATE')
        issue = conn.execute('SELECT * FROM policy_issues WHERE id=?', (issue_id,)).fetchone()
        if issue is None:
            raise missing()
        if issue['status'] != 'open':
            raise ServiceError(409, 'ISSUE_CLOSED', '问题已经处理')
        resolution = {'kind': body.kind, 'note': body.note.strip()}
        expected_version = issue['version']
        if body.kind == 'policy_changed':
            published = conn.execute("SELECT version FROM policy_versions WHERE status='published'").fetchone()
            if not published or published['version'] == issue['version']:
                raise ServiceError(409, 'NEW_POLICY_REQUIRED', '请先通过制度发布流程发布新版本')
            resolution['published_version'] = published['version']
            expected_version = published['version']
        run = conn.execute('SELECT * FROM eval_runs WHERE id=?', (body.run_id,)).fetchone()
        if not run or run['status'] != 'completed' or not issue['candidate_id']:
            raise ServiceError(409, 'REGRESSION_REQUIRED', '需要已完成的关联回归评测')
        config = json.loads(run['config_json'])
        rows = json.loads(run['rows_json'])
        item = next((x for x in rows if x['id'] == issue['candidate_id']), None)
        if (config.get('version') != expected_version or not item or item.get('question') != issue['question']
                or item['status'] != 'needs_review' or any(v is False for v in item['checks'].values())):
            raise ServiceError(409, 'REGRESSION_FAILED', '关联题版本不符、未执行或自动检查未通过')
        resolution.update({'run_id': body.run_id, 'candidate_id': issue['candidate_id'],
                           'mode': config.get('llm_mode'),
                           'review_note': '自动检查不代表语义正确，需人工核实'})
        conn.execute("UPDATE policy_issues SET status='resolved',resolution_json=?,resolved_at=?,resolved_by=? WHERE id=?",
                     (json.dumps(resolution, ensure_ascii=False), timestamp(), user['id'], issue_id))
        audit.record(conn, trip_id=None, revision=None, actor=user['id'], event_type='policy_issue_resolved',
                     payload={'issue_id': issue_id, **resolution}, trace_id=get_trace_id(request), refs=[])
    return {'id': issue_id, 'status': 'resolved', 'resolution': resolution}
