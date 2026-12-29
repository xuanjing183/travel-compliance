from dataclasses import replace
import hashlib
import json

from fastapi.testclient import TestClient
from travel_desk.api import routes_evaluation as route
from travel_desk.main import create_app

ADMIN = {'X-Demo-User': 'u-wangwu'}
EMPLOYEE = {'X-Demo-User': 'u-zhangsan'}


def make_candidate(question, category, behavior, clauses, basis=''):
    return route.Candidate(question=question, category=category, expected_behavior=behavior,
                           expected_answer='需依据制度核对', expected_clauses=clauses, review_basis=basis)


def test_candidate_review_export_and_policy_change(settings, monkeypatch):
    async def fake_call(*args, **kwargs):
        return route.Generated(candidates=[make_candidate('北京员工住宿上限?', 'multi_clause', 'answer', ['POL-1','POL-2']),
            make_candidate('展会可以自动超标吗?', 'no_basis', 'refuse', [], '检查整份制度')])
    monkeypatch.setattr(route, 'structured_call', fake_call)
    app = create_app(replace(settings, llm_mode='real'))
    with TestClient(app) as client:
        assert client.get('/api/evaluation/sources', headers=EMPLOYEE).status_code == 403
        response = client.get('/api/evaluation/sources', headers=ADMIN)
        assert response.status_code == 200, response.text
        data=response.json(); source=next(c for c in data['chunks'] if c['clause']=='POL-2')
        response=client.post('/api/evaluation/generate', headers=ADMIN, json={'chunk_ids':[source['id']], 'count':2})
        assert response.status_code == 200, response.text
        first, second=response.json()['candidates']
        assert client.post('/api/evaluation/sets',headers=ADMIN,json={'ids':[first['id']]}).status_code == 422
        wrong=dict(first['candidate'],expected_clauses=['POL-999'])
        assert client.post(f"/api/evaluation/candidates/{first['id']}/review",headers=ADMIN,json={'candidate':wrong,'decision':'approved'}).status_code == 422
        for item in (first,second):
            r=client.post(f"/api/evaluation/candidates/{item['id']}/review",headers=ADMIN,json={'candidate':item['candidate'],'decision':'approved'})
            assert r.status_code == 200, r.text
            assert r.json()['reviewed_by']=='u-wangwu'
        out=client.post('/api/evaluation/sets',headers=ADMIN,json={'ids':[first['id'],second['id']]})
        assert out.status_code == 200, out.text
        result=out.json(); raw=json.dumps(result['content'],ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
        assert result['sha256']==hashlib.sha256(raw).hexdigest()
        assert client.get('/api/evaluation/sets/'+result['id'],headers=ADMIN).json()['content']==result['content']
        assert client.post(f"/api/evaluation/candidates/{first['id']}/review",headers=ADMIN,json={'candidate':first['candidate'],'decision':'approved'}).status_code==409
        from travel_desk.db.database import db_session
        with db_session(settings.db_path) as conn:
            conn.execute("UPDATE policy_versions SET document_hash='changed' WHERE status='published'")
        assert client.post('/api/evaluation/sets',headers=ADMIN,json={'ids':[first['id']]}).status_code==422


def test_fake_mode_does_not_pretend_to_generate(client):
    s=client.get('/api/evaluation/sources',headers=ADMIN).json()
    r=client.post('/api/evaluation/generate',headers=ADMIN,json={'chunk_ids':[s['chunks'][0]['id']]})
    assert r.status_code==503
    assert r.json()['error']['code']=='REAL_MODEL_REQUIRED'



def test_set_numbers_stable_and_delete_removes_its_runs(settings, monkeypatch):
    from travel_desk.services import evaluation_runs
    async def fake_call(*args, **kwargs):
        return route.Generated(candidates=[make_candidate('员工在上海住宿上限?', 'multi_clause', 'answer', ['POL-1'])])
    async def fake_ask(settings, engine, legacy, actor, body, **kwargs):
        return {'answer': '500 元', 'answerable': True, 'needs_clarification': False,
                'citations': [{'clause': 'POL-1', 'locator': 'line:9'}],
                'retrieval': {'chunks': [{'clause': 'POL-1'}], 'supplements': []}, 'agent': {'tool_calls': 1}}
    monkeypatch.setattr(route, 'structured_call', fake_call)
    monkeypatch.setattr(evaluation_runs.policy_agent, 'ask_agent', fake_ask)
    with TestClient(create_app(replace(settings, llm_mode='real'))) as client:
        source = client.get('/api/evaluation/sources', headers=ADMIN).json()
        generated = client.post('/api/evaluation/generate', headers=ADMIN, json={'chunk_ids': [source['chunks'][1]['id']], 'count': 1}).json()['candidates']
        q = generated[0]
        assert client.post(f"/api/evaluation/candidates/{q['id']}/review", headers=ADMIN, json={'candidate': q['candidate'], 'decision': 'approved'}).status_code == 200
        a = client.post('/api/evaluation/sets', headers=ADMIN, json={'ids': [q['id']]}).json()
        b = client.post('/api/evaluation/sets', headers=ADMIN, json={'ids': [q['id']]}).json()
        assert (a['set_no'], b['set_no']) == (1, 2)
        run = client.post('/api/evaluation/runs', headers=ADMIN, json={'set_id': a['id']}).json()
        assert client.get('/api/evaluation/runs/' + run['id'], headers=ADMIN).json()['status'] == 'completed'
        assert client.delete('/api/evaluation/sets/' + a['id'], headers=EMPLOYEE).status_code == 403
        removed = client.delete('/api/evaluation/sets/' + a['id'], headers=ADMIN)
        assert removed.status_code == 200 and removed.json()['runs_deleted'] == 1
        assert client.get('/api/evaluation/runs/' + run['id'], headers=ADMIN).status_code == 404
        remaining = client.get('/api/evaluation/sets', headers=ADMIN).json()['sets']
        assert [s['set_no'] for s in remaining] == [2]
        c = client.post('/api/evaluation/sets', headers=ADMIN, json={'ids': [q['id']]}).json()
        assert c['set_no'] == 3
        assert client.delete('/api/evaluation/sets/missing', headers=ADMIN).status_code == 404
