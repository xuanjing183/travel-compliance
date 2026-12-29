"""Evaluation runs for reviewed snapshots; structural checks are not semantic grading."""
from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from travel_desk.db.database import db_session, read_session
from travel_desk.services import policy_agent, policy_qa
from travel_desk.services.errors import ServiceError


def now():
    return datetime.now(timezone.utc).isoformat()


def judge(record: dict, answer: dict) -> dict:
    gold = record['candidate']
    expected = gold.get('expected_clauses') or []
    retrieval = answer.get('retrieval') or {}
    hits = [x.get('clause') for x in retrieval.get('chunks', [])]
    supplements = [x.get('clause') for x in retrieval.get('supplements', [])]
    citations = [x.get('clause') for x in answer.get('citations', [])]
    answer_text = answer.get('answer') or ''
    behavior = gold['expected_behavior']
    clarify = bool(answer.get('needs_clarification'))
    if behavior == 'answer':
        behavior_ok = bool(answer.get('answerable')) and not clarify
    elif behavior == 'clarify':
        behavior_ok = clarify
    else:
        behavior_ok = not bool(answer.get('answerable')) and not clarify
    numbers = gold.get('expected_numbers') or []
    number_ok = (all(re.search(r'(?<![\d.])' + re.escape(str(n)) + r'(?![\d.])', answer_text)
                     for n in numbers) if numbers else None)
    checks = {
        'retrieval_hit': all(x in hits for x in expected) if expected else None,
        'retrieval_with_supplements': all(x in hits + supplements for x in expected) if expected else None,
        'citation_hit': all(x in citations for x in expected) if expected else None,
        'behavior_ok': behavior_ok,
        'number_literal_present': number_ok,
    }
    warnings = [name for name, value in checks.items() if value is False]
    return {'id': record['id'], 'question': gold['question'], 'category': gold['category'],
            'expected': gold, 'status': 'needs_review', 'checks': checks, 'warnings': warnings,
            'review_reason': '自动检查不判断语义、数值单位或条款是否适用，需人工核对',
            'answer': answer, 'error': None}


def summarize(rows: list[dict]) -> dict:
    successful = [r for r in rows if r['status'] == 'needs_review']
    metrics = {}
    for key in ('retrieval_hit', 'retrieval_with_supplements', 'citation_hit', 'behavior_ok', 'number_literal_present'):
        vals = [r['checks'][key] for r in successful if r['checks'].get(key) is not None]
        metrics[key] = {'passed': sum(v is True for v in vals), 'total': len(vals),
                        'rate': sum(v is True for v in vals) / len(vals) if vals else None}
    def add_rate(name, values):
        metrics[name] = {'passed': sum(v is True for v in values), 'total': len(values),
                         'rate': sum(v is True for v in values) / len(values) if values else None}
    add_rate('automatic_pass', [all(v is not False for v in r['checks'].values()) for r in successful])
    add_rate('refusal_rate', [r['answer'].get('answerable') is False for r in successful])
    add_rate('downgrade_rate', [r['downgraded'] for r in successful if isinstance(r.get('downgraded'), bool)])
    return {'counts': {'total': len(rows), 'completed_needs_review': len(successful),
                       'error': sum(r['status']=='error' for r in rows),
                       'not_run': sum(r['status']=='not_run' for r in rows)}, 'metrics': metrics}


def recover(settings):
    # Local single-process demo: unfinished work cannot survive a process restart.
    with db_session(settings.db_path) as conn:
        conn.execute("UPDATE eval_runs SET status='interrupted', ended_at=? WHERE status='running'", (now(),))


def create(settings, actor, set_id):
    with db_session(settings.db_path) as conn:
        conn.execute('BEGIN IMMEDIATE')
        if conn.execute("SELECT 1 FROM eval_runs WHERE status='running' LIMIT 1").fetchone():
            raise ServiceError(409, 'EVAL_RUN_IN_PROGRESS', '已有评测正在运行，请等待结束')
        row = conn.execute('SELECT * FROM eval_sets WHERE id=?', (set_id,)).fetchone()
        if not row:
            raise ServiceError(404, 'EVAL_SET_NOT_FOUND', '评测集不存在')
        content = json.loads(row['content_json'])
        version, digest, _, _ = policy_qa._resolve_version(settings, actor, content['policy_version'])
        if digest != content['document_hash']:
            raise ServiceError(409, 'POLICY_CHANGED', '制度内容与评测集快照不一致')
        if not content.get('questions'):
            raise ServiceError(422, 'EMPTY_EVAL_SET', '评测集没有题目')
        config = {'llm_mode': settings.llm_mode, 'model': settings.text_model if settings.llm_mode == 'real' else None,
                  'retrieval_mode': settings.agent_retrieval_mode if settings.llm_mode == 'real' else 'fallback',
                  'rewrite_model': settings.rewrite_model if settings.llm_mode == 'real' else None,
                  'embedding_model': settings.embedding_model if settings.llm_mode == 'real' else None,
                  'rerank_model': settings.rerank_model if settings.llm_mode == 'real' else None,
                  'rerank_min_score': settings.rerank_min_score if settings.llm_mode == 'real' else None,
                  'endpoint': '/api/policy/ask-agent', 'version': version, 'document_hash': digest,
                  'set_id': set_id, 'set_sha256': row['sha256'],
                  'cost_cny': None, 'cost_note': '并发调用可能交错，未将共享费用日志归属单次运行'}
        rows = [{'id': q['id'], 'question': q['candidate']['question'], 'category': q['candidate']['category'],
                 'expected': q['candidate'], 'status': 'not_run', 'checks': {}, 'warnings': [],
                 'answer': None, 'error': None} for q in content['questions']]
        run_id = str(uuid.uuid4())
        conn.execute('INSERT INTO eval_runs VALUES (?,?,?,?,?,?,?,?,?,?)',
                     (run_id, set_id, 'running', now(), None, actor['id'], json.dumps(config, ensure_ascii=False),
                      json.dumps(rows, ensure_ascii=False), json.dumps(summarize(rows), ensure_ascii=False),
                      row['content_json']))
    return run_id


def persist(settings, run_id, rows, status='running'):
    with db_session(settings.db_path) as conn:
        conn.execute('UPDATE eval_runs SET status=?, ended_at=?, rows_json=?, summary_json=? WHERE id=?',
                     (status, None if status == 'running' else now(), json.dumps(rows, ensure_ascii=False),
                      json.dumps(summarize(rows), ensure_ascii=False), run_id))


async def run(settings, engine, legacy, actor, run_id):
    with read_session(settings.db_path) as conn:
        row = conn.execute('SELECT * FROM eval_runs WHERE id=?', (run_id,)).fetchone()
        content, rows = json.loads(row['set_json']), json.loads(row['rows_json'])
    final = 'completed'
    try:
        for index, record in enumerate(content['questions']):
            started = time.perf_counter()
            try:
                _, digest, _, _ = policy_qa._resolve_version(settings, actor, content['policy_version'])
                if digest != content['document_hash']:
                    raise ServiceError(409, 'POLICY_CHANGED', '制度内容与评测集快照不一致')
                case_trace = f'eval-{run_id}-{index}'
                answer = await policy_agent.ask_agent(settings, engine, legacy, actor,
                        {'question': record['candidate']['question'], 'version': content['policy_version']},
                        trace_id=case_trace, capture_issue=False)
                rows[index] = judge(record, answer)
                with read_session(settings.db_path) as conn:
                    event = conn.execute("SELECT payload_json FROM audit_events WHERE type='policy_question' AND trace_id=? ORDER BY seq DESC LIMIT 1", (case_trace,)).fetchone()
                rows[index]['downgraded'] = json.loads(event['payload_json']).get('downgraded') if event else None
            except ServiceError as exc:
                rows[index].update(status='error', error={'code': exc.code, 'message': exc.message})
                if exc.status_code in (401, 403, 409) or (exc.status_code == 503 and not exc.details.get('retryable', True)):
                    final = 'stopped'
            except Exception as exc:
                rows[index].update(status='error', error={'code': 'RUN_ERROR', 'message': type(exc).__name__})
                final = 'stopped'
            rows[index]['latency_ms'] = round((time.perf_counter() - started) * 1000)
            persist(settings, run_id, rows)
            if final == 'stopped':
                break
    except asyncio.CancelledError:
        persist(settings, run_id, rows, 'interrupted')
        raise
    persist(settings, run_id, rows, final)


def get(settings, run_id):
    with read_session(settings.db_path) as conn:
        row = conn.execute('SELECT * FROM eval_runs WHERE id=?', (run_id,)).fetchone()
        if row is None:
            raise ServiceError(404, 'EVAL_RUN_NOT_FOUND', '评测运行不存在')
        result = dict(row)
        result.pop('set_json')
        for key in ('config', 'rows', 'summary'):
            result[key] = json.loads(result.pop(key + '_json'))
        return result
