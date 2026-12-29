from dataclasses import replace
from fastapi.testclient import TestClient
from travel_desk.api import routes_evaluation as route
from travel_desk.main import create_app
from travel_desk.services import evaluation_runs
from travel_desk.services.errors import ServiceError

ADMIN = {'X-Demo-User':'u-wangwu'}
EMPLOYEE = {'X-Demo-User':'u-zhangsan'}

def record(behavior='answer', clauses=None, numbers=None):
    return {'id':'test', 'candidate':{'question':'测试问题', 'category':'direct', 'expected_behavior':behavior,
        'expected_answer':'500元', 'expected_clauses':clauses or [], 'expected_numbers':numbers or []}}


def test_scoring_distinguishes_retrieval_supplements_and_manual_review():
    answer={'answer':'每晚 500 元','answerable':True,'needs_clarification':False,
            'citations':[{'clause':'POL-1'},{'clause':'POL-2'}],
            'retrieval':{'chunks':[{'clause':'POL-2'}], 'supplements':[{'clause':'POL-1'}]}}
    result=evaluation_runs.judge(record(clauses=['POL-1','POL-2'], numbers=['500']),answer)
    assert result['status']=='needs_review'
    assert result['checks']=={'retrieval_hit':False,'retrieval_with_supplements':True,'citation_hit':True,
                               'behavior_ok':True,'number_literal_present':True}
    assert evaluation_runs.judge(record(behavior='refuse'),{'answerable':False,'needs_clarification':True})['checks']['behavior_ok'] is False
    summary=evaluation_runs.summarize([result,{'status':'error'}, {'status':'not_run'}])
    assert summary['counts']=={'total':3,'completed_needs_review':1,'error':1,'not_run':1}
    assert summary['metrics']['citation_hit']=={'passed':1,'total':1,'rate':1}
    assert summary['metrics']['number_literal_present']['total']==1
    assert evaluation_runs.summarize([])['metrics']['behavior_ok']['rate'] is None
    assert summary['metrics']['automatic_pass']=={'passed':0,'total':1,'rate':0}
    assert summary['metrics']['refusal_rate']=={'passed':0,'total':1,'rate':0}
    assert summary['metrics']['downgrade_rate']['rate'] is None


def test_run_snapshot_with_failure_not_counted_as_success(settings, monkeypatch):
    async def fake_generate(*args, **kwargs):
        return route.Generated(candidates=[
          route.Candidate(question='员工在上海住宿上限?',category='multi_clause',expected_behavior='answer',expected_answer='500元',expected_clauses=['POL-1','POL-2'],expected_numbers=['500']),
          route.Candidate(question='展会期间可否自动超标?',category='no_basis',expected_behavior='refuse',expected_answer='无依据',review_basis='审核过完整制度')])
    async def fake_ask(settings,engine,legacy,actor,body,**kwargs):
        if '展会' in body['question']:
            raise ServiceError(503,'MODEL_UNAVAILABLE','预算已暂停',{'retryable':False})
        return {'answer':'每晚上限 500 元','answerable':True,'needs_clarification':False,
                'citations':[{'clause':'POL-1','locator':'line:9'},{'clause':'POL-2','locator':'line:13'}],
                'retrieval':{'chunks':[{'clause':'POL-2'}],'supplements':[{'clause':'POL-1'}]},'agent':{'tool_calls':1}}
    monkeypatch.setattr(route,'structured_call',fake_generate)
    monkeypatch.setattr(evaluation_runs.policy_agent,'ask_agent',fake_ask)
    with TestClient(create_app(replace(settings,llm_mode='real'))) as client:
        src=client.get('/api/evaluation/sources',headers=ADMIN).json()
        generated=client.post('/api/evaluation/generate',headers=ADMIN,json={'chunk_ids':[src['chunks'][1]['id']],'count':2}).json()['candidates']
        for q in generated:
            assert client.post(f"/api/evaluation/candidates/{q['id']}/review",headers=ADMIN,json={'candidate':q['candidate'],'decision':'approved'}).status_code==200
        saved=client.post('/api/evaluation/sets',headers=ADMIN,json={'ids':[q['id'] for q in generated]}).json()
        assert client.post('/api/evaluation/runs',headers=EMPLOYEE,json={'set_id':saved['id']}).status_code==403
        r=client.post('/api/evaluation/runs',headers=ADMIN,json={'set_id':saved['id']})
        assert r.status_code==202, r.text
        run=client.get('/api/evaluation/runs/'+r.json()['id'],headers=ADMIN).json()
        assert run['status']=='stopped'
        assert run['config']['set_sha256']==saved['sha256']
        assert run['config']['llm_mode']=='real'
        assert run['config']['rerank_min_score']==settings.rerank_min_score
        assert run['summary']['counts']['error']==1
        assert run['summary']['counts']['completed_needs_review'] in (0,1)
        assert all(x['status']!='passed' for x in run['rows'])

def test_only_one_run_at_a_time(settings):
    from travel_desk.db.database import db_session
    from pytest import raises
    with TestClient(create_app(settings)):
        with db_session(settings.db_path) as conn:
            conn.execute("INSERT INTO eval_runs VALUES (?,?,?,?,?,?,?,?,?,?)",('running','x','running','now',None,'u-wangwu','{}','[]','{}','{}'))
        with raises(ServiceError) as exc:
            evaluation_runs.create(settings, {'id':'u-wangwu','role':'admin'}, 'missing')
        assert exc.value.code=='EVAL_RUN_IN_PROGRESS'
