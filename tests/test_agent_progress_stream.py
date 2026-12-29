import json

from test_api import ZHANG, h
from test_policy_agent_api import FakeEngine, real_client, sample
from travel_desk.policy.rag import Hit, Retrieval
from travel_desk.policy.rag_agent import AgentAnswer


def events(response):
    return [json.loads(line[5:].strip()) for line in response.text.splitlines() if line.startswith('data:')]


def test_fallback_stream_does_not_invent_progress(client):
    result = client.post('/api/policy/ask-agent/stream', json={'question': '上海住宿标准'}, headers=h(ZHANG))
    assert result.status_code == 200
    received = events(result)
    assert received[-1]['type'] == 'done'
    assert all(e['type'] == 'answer_delta' for e in received[:-1])
    assert ''.join(e['text'] for e in received[:-1]) == received[-1]['response']['answer']
    assert received[-1]['response']['agent']['mode'] == 'fallback'


def test_stream_forwards_progress_before_answer(settings):
    _, chunks = sample(settings)
    chunk = next(c for c in chunks if c.clause == 'POL-2')
    answer = AgentAnswer(True, True, '500 元', [chunk], [], False, 'stub', 1, ['住宿'])
    retrieval = Retrieval('bm25', [Hit(chunk, 1, 1)], [])
    class Engine(FakeEngine):
        async def ask(self, version, document_hash, question, document, *, links=None, progress=None):
            progress({'stage': 'search_start', 'query': question, 'elapsed_ms': 0})
            progress({'stage': 'citation_check', 'citation_count': 1, 'downgraded': False, 'dropped_count': 0})
            return self.answer, self.retrieval
    _, client = real_client(settings, Engine(answer, retrieval))
    with client:
        result = client.post('/api/policy/ask-agent/stream', json={'question':'上海住宿标准'}, headers=h(ZHANG))
    received = events(result)
    assert [e['type'] for e in received[:2]] == ['progress', 'progress']
    assert received[-1]['type'] == 'done'
    assert ''.join(e['text'] for e in received[2:-1]) == received[-1]['response']['answer']
    assert received[-1]['response']['citations'][0]['clause'] == 'POL-2'


def test_stream_validates_before_open(client):
    response = client.post('/api/policy/ask-agent/stream', json={'question':''}, headers=h(ZHANG))
    assert response.status_code == 422
    assert response.headers['content-type'].startswith('application/json')
