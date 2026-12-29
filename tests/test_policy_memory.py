from dataclasses import replace
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from test_api import ZHANG, h
from test_policy_agent_api import sample

from travel_desk.main import create_app
from travel_desk.policy.rag import Hit, Retrieval
from travel_desk.policy.rag_agent import AgentAnswer
from travel_desk.services import policy_memory
from travel_desk.services.errors import ServiceError


class MemoryEngine:
    def __init__(self, answer, retrieval):
        self.answer, self.retrieval, self.histories = answer, retrieval, []

    async def ask(self, version, document_hash, question, document, *, links=None, history=None, progress=None):
        self.histories.append(history)
        return self.answer, self.retrieval


def engine_for(settings):
    _, chunks = sample(settings)
    chunk = next(c for c in chunks if c.clause == 'POL-2')
    return MemoryEngine(AgentAnswer(True, True, '每晚 500 元。', [chunk], [], False,
                                    'stub', 1, ['住宿']), Retrieval('stub', [Hit(chunk, 1, 1)], []))


def test_memory_survives_restart_and_is_scoped(settings):
    real = replace(settings, llm_mode='real')
    e1 = engine_for(settings)
    app = create_app(real)
    app.state.policy_agent = e1
    body = {'question':'上海员工住宿上限？','conversation_id':'conv-a'}
    with TestClient(app) as client:
        first = client.post('/api/policy/ask-agent', json=body, headers=h(ZHANG))
        assert first.status_code == 200 and first.json()['memory_mode'] == 'sqlite'
        assert e1.histories == [[]]
    e2 = engine_for(settings)
    app2 = create_app(real)
    app2.state.policy_agent = e2
    with TestClient(app2) as client:
        second = client.post('/api/policy/ask-agent', json={'question':'那经理呢？','conversation_id':'conv-a'}, headers=h(ZHANG))
        assert second.status_code == 200
        assert e2.histories[0][0]['question'] == body['question']
        assert e2.histories[0][0]['citations'] == ['POL-2@line:13']
        other = client.post('/api/policy/ask-agent', json=body, headers=h('u-lisi'))
        assert other.status_code == 200 and e2.histories[1] == []
        separate = client.post('/api/policy/ask-agent', json={**body,'conversation_id':'conv-b'}, headers=h(ZHANG))
        assert separate.status_code == 200 and e2.histories[2] == []
        assert client.post('/api/policy/ask-agent', json={**body,'conversation_id':'bad id'}, headers=h(ZHANG)).status_code == 422
        assert client.post('/api/policy/ask', json=body, headers=h(ZHANG)).status_code == 422


def test_version_digest_conflict_and_optimistic_write(settings, client):
    chunk = SimpleNamespace(clause='POL-2', locator='line:13')
    answer = SimpleNamespace(answer='500元', citations=[chunk])
    policy_memory.save(settings, 'u-zhangsan', 'v1.2', 'digest', 'c', 0, [], '问题', answer)
    rev, turns = policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'digest', 'c')
    assert rev == 1 and turns[0]['citations'] == ['POL-2@line:13']
    with pytest.raises(ServiceError) as mismatch:
        policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'different', 'c')
    assert mismatch.value.code == 'CONVERSATION_POLICY_CHANGED'
    with pytest.raises(ServiceError) as conflict:
        policy_memory.save(settings, 'u-zhangsan', 'v1.2', 'digest', 'c', 0, [], '另一个', answer)
    assert conflict.value.code == 'CONVERSATION_CONFLICT'
    assert policy_memory.load(settings, 'u-zhangsan', 'v2', 'digest', 'c') == (0, [])
    for i in range(12):
        rev, turns = policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'digest', 'c')
        policy_memory.save(settings, 'u-zhangsan', 'v1.2', 'digest', 'c', rev, turns, str(i), answer)
    assert len(policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'digest', 'c')[1]) == 10


def test_memory_persists_across_independent_python_processes(settings, client):
    import json
    import subprocess
    import sys
    source = '''
import json,sys
from pathlib import Path
from types import SimpleNamespace
sys.path[:0] = json.loads(sys.argv[2])
from travel_desk.services import policy_memory
s = SimpleNamespace(db_path=Path(sys.argv[1]))
if sys.argv[3] == "write":
    a = SimpleNamespace(answer="500元", citations=[SimpleNamespace(clause="POL-2",locator="line:13")])
    policy_memory.save(s,"u-zhangsan","v1.2","digest","process",0,[],"住宿？",a)
else:
    print(json.dumps(policy_memory.load(s,"u-zhangsan","v1.2","digest","process"),ensure_ascii=False))
'''
    args = [sys.executable, '-S', '-c', source, str(settings.db_path), json.dumps(sys.path)]
    subprocess.run([*args, 'write'], check=True, capture_output=True, text=True, encoding='utf-8')
    got = subprocess.run([*args, 'read'], check=True, capture_output=True, text=True, encoding='utf-8')
    revision, turns = json.loads(got.stdout)
    assert revision == 1 and turns[0]['citations'] == ['POL-2@line:13']


def test_simultaneous_first_turn_does_not_overwrite(settings, client):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    barrier = Barrier(2)
    def writer(question):
        barrier.wait(timeout=5)
        try:
            policy_memory.save(settings, 'u-zhangsan', 'v1.2', 'digest', 'race', 0, [], question,
                               SimpleNamespace(answer='答', citations=[]))
            return 'saved'
        except ServiceError as exc:
            return exc.code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(writer, ['第一问', '第二问']))
    assert sorted(results) == ['CONVERSATION_CONFLICT', 'saved']
    assert len(policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'digest', 'race')[1]) == 1


def test_fallback_explicitly_reports_no_memory(client):
    response = client.post('/api/policy/ask-agent', json={'question':'住宿标准','conversation_id':'c'}, headers=h(ZHANG))
    assert response.status_code == 200 and response.json()['memory_mode'] == 'unavailable_in_fallback'


def test_database_failure_does_not_return_uncalibrated_answer(settings, monkeypatch):
    import sqlite3
    app = create_app(replace(settings, llm_mode='real'))
    engine = engine_for(settings)
    app.state.policy_agent = engine
    def unavailable(*args, **kwargs):
        raise sqlite3.OperationalError('private database detail')
    monkeypatch.setattr(policy_memory, 'load', unavailable)
    with TestClient(app) as client:
        response = client.post('/api/policy/ask-agent', json={'question':'上海住宿','conversation_id':'x'}, headers=h(ZHANG))
    assert response.status_code == 503
    assert response.json()['error']['code'] == 'CONVERSATION_UNAVAILABLE'
    assert 'private database detail' not in response.text
    assert engine.histories == []


def test_stream_accepts_conversation_and_fallback_does_not_claim_persistence(client):
    response = client.post('/api/policy/ask-agent/stream',
                           json={'question':'住宿标准','conversation_id':'c'}, headers=h(ZHANG))
    assert response.status_code == 200
    assert 'unavailable_in_fallback' in response.text
    assert client.post('/api/policy/ask-agent/stream',
                       json={'question':'住宿','conversation_id':'bad id'}, headers=h(ZHANG)).status_code == 422


def test_save_failure_does_not_return_unpersisted_answer(settings, monkeypatch):
    import sqlite3
    app = create_app(replace(settings, llm_mode='real'))
    engine = engine_for(settings)
    app.state.policy_agent = engine
    def unavailable(*args, **kwargs):
        raise sqlite3.OperationalError('disk failure')
    monkeypatch.setattr(policy_memory, 'save', unavailable)
    with TestClient(app) as client:
        response = client.post('/api/policy/ask-agent', json={'question':'住宿','conversation_id':'x'}, headers=h(ZHANG))
    assert response.status_code == 503 and response.json()['error']['code'] == 'CONVERSATION_UNAVAILABLE'
    assert len(engine.histories) == 1 and '500' not in response.text


def test_reset_clears_conversations(client, settings):
    old_revision, old_turns = policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'digest', 'pending')
    answer = SimpleNamespace(answer='答', citations=[])
    policy_memory.save(settings, 'u-zhangsan', 'v1.2', 'digest', 'c', 0, [], '问题', answer)
    response = client.post('/api/demo/reset', json={'confirmation':'RESET_DEMO_DATA'}, headers={'X-Demo-User':'u-wangwu'})
    assert response.status_code == 200
    assert policy_memory.load(settings, 'u-zhangsan', 'v1.2', 'digest', 'c') == (0, [])
    with pytest.raises(ServiceError) as exc:
        policy_memory.save(settings, 'u-zhangsan', 'v1.2', 'digest', 'pending', old_revision, old_turns, '旧请求', answer)
    assert exc.value.code == 'CONVERSATION_CONFLICT'


async def test_agent_reuses_only_valid_previously_shown_citation(settings, monkeypatch):
    from test_policy_agent import KeepReranker, StubOptimizer, doc, local_meter
    from travel_desk.policy import rag_agent
    from travel_desk.policy.enhanced_retriever import EnhancedRetriever
    from travel_desk.policy.rag import Retriever
    from langchain_core.messages import AIMessage

    captured = {}
    def factory(model, tools, *, prompt, response_format, name):
        captured['prompt'] = prompt
        class Graph:
            async def ainvoke(self, state, config=None):
                captured['messages'] = state['messages']
                return {'messages': state['messages'] + [AIMessage(content='')],
                        'structured_response': response_format(grounded=True, answerable=True,
                                                              answer='上限500元', citation_ids=['POL-2@line:13'])}
        return Graph()
    monkeypatch.setattr(rag_agent, 'create_react_agent', factory)
    monkeypatch.setattr(rag_agent, 'chat_model', lambda *args, **kwargs: object())
    agent = rag_agent.PolicyAgent(settings, EnhancedRetriever(Retriever('bm25', None)),
                                  StubOptimizer(), KeepReranker(), local_meter(settings))
    prior = [{'question':'住宿上限？','answer':'500元','citations':['POL-2@line:13','POL-99@line:0']}]
    result, _ = await agent.ask('v1.2', 'hash', '刚才的上限呢？', doc(settings), history=prior)
    assert result.answerable and result.citations[0].clause == 'POL-2'
    assert 'POL-99@line:0' not in captured['prompt']
    assert captured['messages'][0] == ('human', '住宿上限？')
    result, _ = await agent.ask('v1.2', 'hash', '刚才的上限呢？', doc(settings), history=[])
    assert not result.answerable and result.downgraded
