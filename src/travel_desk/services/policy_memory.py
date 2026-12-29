"""Bounded server-owned policy conversation history; no client-supplied history."""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone

from travel_desk.db.database import db_session, read_session
from travel_desk.services.errors import ServiceError

MAX_TURNS = 10
CONVERSATION = re.compile(r'[A-Za-z0-9_-]{1,64}\Z')


class MemoryRevision(int):
    def __new__(cls, value, generation):
        obj = super().__new__(cls, value)
        obj.generation = generation
        return obj


def split_body(body):
    if not isinstance(body, dict):
        return body, None
    value = body.get('conversation_id')
    if 'conversation_id' in body and (not isinstance(value, str) or not CONVERSATION.fullmatch(value)):
        raise ServiceError(422, 'VALIDATION_ERROR', 'conversation_id 必须是 1～64 位字母、数字、下划线或连字符')
    return {key: val for key, val in body.items() if key != 'conversation_id'}, value


def load(settings, actor, version, digest, conversation_id):
    with read_session(settings.db_path) as conn:
        generation_row = conn.execute("SELECT value FROM meta WHERE key='policy_memory_generation'").fetchone()
        if generation_row is None:
            raise ServiceError(503, 'CONVERSATION_UNAVAILABLE', '会话记录不可用，请稍后重试')
        generation = generation_row['value']
        row = conn.execute('SELECT * FROM policy_conversations WHERE actor_id=? AND version=? AND conversation_id=?',
                           (actor, version, conversation_id)).fetchone()
    if row is None:
        return MemoryRevision(0, generation), []
    if row['document_hash'] != digest:
        raise ServiceError(409, 'CONVERSATION_POLICY_CHANGED', '制度内容已变化，请新建会话')
    try:
        turns = json.loads(row['turns_json'])
        if (not isinstance(turns, list) or any(not isinstance(t, dict)
                or not isinstance(t.get('question'), str) or not isinstance(t.get('answer'), str)
                or not isinstance(t.get('citations'), list)
                or any(not isinstance(k, str) for k in t['citations']) for t in turns)):
            raise ValueError('invalid conversation')
    except (ValueError, TypeError):
        raise ServiceError(503, 'CONVERSATION_UNAVAILABLE', '会话记录不可用，请稍后重试') from None
    return MemoryRevision(row['revision'], generation), turns[-MAX_TURNS:]


def save(settings, actor, version, digest, conversation_id, revision, turns, question, answer):
    new_turn = {'question': question, 'answer': answer.answer,
                'citations': [f'{c.clause}@{c.locator}' for c in answer.citations]}
    data = json.dumps((turns + [new_turn])[-MAX_TURNS:], ensure_ascii=False)
    with db_session(settings.db_path) as conn:
        conn.execute('BEGIN IMMEDIATE')
        generation_row = conn.execute("SELECT value FROM meta WHERE key='policy_memory_generation'").fetchone()
        if generation_row is None or (hasattr(revision, 'generation') and revision.generation != generation_row['value']):
            raise ServiceError(409, 'CONVERSATION_CONFLICT', '会话已重置，请重新提问')
        row = conn.execute('SELECT revision,document_hash FROM policy_conversations '
                           'WHERE actor_id=? AND version=? AND conversation_id=?',
                           (actor, version, conversation_id)).fetchone()
        if (row is None and revision != 0) or (row is not None and
                (row['revision'] != revision or row['document_hash'] != digest)):
            raise ServiceError(409, 'CONVERSATION_CONFLICT', '会话已被其他请求更新，请重试')
        if row is None:
            conn.execute('INSERT INTO policy_conversations VALUES (?,?,?,?,?,?,?)',
                         (actor, version, conversation_id, digest, 1, data, datetime.now(timezone.utc).isoformat()))
        else:
            conn.execute('UPDATE policy_conversations SET revision=?, turns_json=?, updated_at=? '
                         'WHERE actor_id=? AND version=? AND conversation_id=?',
                         (revision + 1, data, datetime.now(timezone.utc).isoformat(), actor, version, conversation_id))
