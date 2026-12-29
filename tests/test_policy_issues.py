from dataclasses import replace

from fastapi.testclient import TestClient
from test_api import ZHANG, h
from test_policy_agent_api import FakeEngine
from travel_desk.main import create_app
from travel_desk.policy.rag import Retrieval
from travel_desk.policy.rag_agent import AgentAnswer

ADMIN = {'X-Demo-User': 'u-wangwu'}
EMPLOYEE = {'X-Demo-User': ZHANG}


def test_refusal_can_be_reviewed_and_regression_linked(client):
    q = '员工的五险一金缴纳比例是多少？'
    response = client.post('/api/policy/ask-agent', json={'question': q}, headers=EMPLOYEE)
    assert response.status_code == 200 and not response.json()['answerable']
    assert client.get('/api/policy-issues', headers=EMPLOYEE).status_code == 403
    issues = client.get('/api/policy-issues', headers=ADMIN).json()['issues']
    assert len(issues) == 1 and issues[0]['question'] == q
    issue = issues[0]
    candidate = {'question': q, 'category': 'no_basis', 'expected_behavior': 'refuse',
                 'expected_answer': '制度未规定，应拒答', 'expected_clauses': [],
                 'review_basis': '已核对测试制度全文', 'expected_numbers': []}
    made = client.post(f"/api/policy-issues/{issue['id']}/candidate", json=candidate, headers=ADMIN)
    assert made.status_code == 201, made.text
    ident = made.json()['candidate_id']
    altered = dict(candidate, question='另一个问题')
    assert client.post(f'/api/evaluation/candidates/{ident}/review', json={'candidate':altered, 'decision':'approved'}, headers=ADMIN).status_code == 422
    assert client.post('/api/evaluation/sets', json={'ids':[ident]}, headers=ADMIN).status_code == 422
    assert client.post(f"/api/policy-issues/{issue['id']}/resolve", json={'kind':'regression','note':'已核实'}, headers=ADMIN).status_code == 409
    reviewed = client.post(f'/api/evaluation/candidates/{ident}/review', json={'candidate':candidate, 'decision':'approved'}, headers=ADMIN)
    assert reviewed.status_code == 200, reviewed.text
    saved = client.post('/api/evaluation/sets', json={'ids':[ident]}, headers=ADMIN).json()
    started = client.post('/api/evaluation/runs', json={'set_id':saved['id']}, headers=ADMIN)
    assert started.status_code == 202, started.text
    run_id = started.json()['id']
    run = client.get(f'/api/evaluation/runs/{run_id}', headers=ADMIN).json()
    assert run['status'] == 'completed' and run['rows'][0]['checks']['behavior_ok']
    assert len(client.get('/api/policy-issues', headers=ADMIN).json()['issues']) == 1
    resolved = client.post(f"/api/policy-issues/{issue['id']}/resolve", json={'kind':'regression','run_id':run_id,'note':'已核对测试数据'}, headers=ADMIN)
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()['resolution']['mode'] == 'fake'
    assert client.post(f"/api/policy-issues/{issue['id']}/resolve", json={'kind':'regression','run_id':run_id,'note':'重复'}, headers=ADMIN).status_code == 409


def test_clarification_is_not_a_ticket(settings):
    answer = AgentAnswer(False, True, '请问您的职级是什么？', [], [], False, 'stub', 1, ['住宿'], needs_clarification=True)
    app = create_app(replace(settings, llm_mode='real'))
    app.state.policy_agent = FakeEngine(answer, Retrieval('agent:none', [], []))
    with TestClient(app) as client:
        result = client.post('/api/policy/ask-agent', json={'question':'住宿标准是多少？'}, headers=EMPLOYEE)
        assert result.status_code == 200 and result.json()['needs_clarification']
        assert client.get('/api/policy-issues', headers=ADMIN).json()['issues'] == []


def test_policy_change_needs_new_published_version(client):
    client.post('/api/policy/ask-agent', json={'question':'公司每年有多少天带薪年假？'}, headers=EMPLOYEE)
    issue = client.get('/api/policy-issues', headers=ADMIN).json()['issues'][0]
    response = client.post(f"/api/policy-issues/{issue['id']}/resolve", json={'kind':'policy_changed','note':'测试'}, headers=ADMIN)
    assert response.status_code == 409


def test_trace_header_does_not_disable_or_deduplicate_issue_capture(client):
    headers = {**EMPLOYEE, 'X-Trace-Id': 'eval-customer'}
    for _ in range(2):
        assert client.post('/api/policy/ask-agent', json={'question':'公司每年有多少天带薪年假？'}, headers=headers).status_code == 200
    assert len(client.get('/api/policy-issues', headers=ADMIN).json()['issues']) == 2


def test_rejected_candidate_can_be_replaced(client):
    q = '公司每年有多少天带薪年假？'
    client.post('/api/policy/ask-agent', json={'question':q}, headers=EMPLOYEE)
    issue = client.get('/api/policy-issues', headers=ADMIN).json()['issues'][0]
    candidate = {'question':q,'category':'no_basis','expected_behavior':'refuse','expected_answer':'无依据',
                 'expected_clauses':[],'review_basis':'已查看全文','expected_numbers':[]}
    path = f"/api/policy-issues/{issue['id']}/candidate"
    first = client.post(path, json=candidate, headers=ADMIN).json()['candidate_id']
    assert client.post(path, json=candidate, headers=ADMIN).status_code == 409
    assert client.post(f'/api/evaluation/candidates/{first}/review', json={'candidate':candidate, 'decision':'rejected'}, headers=ADMIN).status_code == 200
    second = client.post(path, json=candidate, headers=ADMIN)
    assert second.status_code == 201 and second.json()['candidate_id'] != first


def test_issue_write_failure_does_not_lose_answer_or_audit(client, settings):
    from travel_desk.db.database import db_session, read_session
    with db_session(settings.db_path) as conn:
        conn.execute("CREATE TRIGGER reject_issues BEFORE INSERT ON policy_issues BEGIN SELECT RAISE(ABORT, 'test'); END")
    response = client.post('/api/policy/ask-agent', json={'question':'公司每年有多少天带薪年假？'}, headers=EMPLOYEE)
    assert response.status_code == 200 and not response.json()['answerable']
    with read_session(settings.db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM audit_events WHERE type='policy_question'").fetchone()[0] == 1
        assert conn.execute('SELECT COUNT(*) FROM policy_issues').fetchone()[0] == 0


def test_reset_removes_issue_data(client):
    client.post('/api/policy/ask-agent', json={'question':'公司每年有多少天带薪年假？'}, headers=EMPLOYEE)
    assert len(client.get('/api/policy-issues', headers=ADMIN).json()['issues']) == 1
    reset = client.post('/api/demo/reset', json={'confirmation':'RESET_DEMO_DATA'}, headers=ADMIN)
    assert reset.status_code == 200, reset.text
    assert client.get('/api/policy-issues', headers=ADMIN).json()['issues'] == []


def test_policy_change_requires_regression_against_new_version(client, settings):
    from travel_desk.db.database import db_session
    q = '公司每年有多少天带薪年假？'
    client.post('/api/policy/ask-agent', json={'question':q}, headers=EMPLOYEE)
    issue = client.get('/api/policy-issues', headers=ADMIN).json()['issues'][0]
    # Simulate the database state after a new version has been published.
    with db_session(settings.db_path) as conn:
        conn.execute("UPDATE policy_versions SET status='archived' WHERE version='v1.2'")
        conn.execute("INSERT INTO policy_versions SELECT 'v9.9','published',effective_date,document_path,document_hash,created_at,published_at FROM policy_versions WHERE version='v1.2'")
    url = f"/api/policy-issues/{issue['id']}/resolve"
    assert client.post(url, json={'kind':'policy_changed','note':'已发布'}, headers=ADMIN).status_code == 409
    candidate = {'question':q,'category':'no_basis','expected_behavior':'refuse','expected_answer':'无依据',
                 'expected_clauses':[],'review_basis':'已核对新制度','expected_numbers':[]}
    ident = client.post(f"/api/policy-issues/{issue['id']}/candidate", json=candidate, headers=ADMIN).json()['candidate_id']
    assert client.post(f'/api/evaluation/candidates/{ident}/review', json={'candidate':candidate,'decision':'approved'}, headers=ADMIN).status_code == 200
    set_id = client.post('/api/evaluation/sets', json={'ids':[ident]}, headers=ADMIN).json()['id']
    run_id = client.post('/api/evaluation/runs', json={'set_id':set_id}, headers=ADMIN).json()['id']
    result = client.post(url, json={'kind':'policy_changed','note':'新制度下已核对','run_id':run_id}, headers=ADMIN)
    assert result.status_code == 200, result.text
    assert result.json()['resolution']['published_version'] == 'v9.9'


def test_admin_can_delete_issue_any_status_and_candidate_kept(client):
    q = '员工的五险一金缴纳比例是多少？'
    client.post('/api/policy/ask-agent', json={'question': q}, headers=EMPLOYEE)
    issue = client.get('/api/policy-issues', headers=ADMIN).json()['issues'][0]
    candidate = {'question': q, 'category': 'no_basis', 'expected_behavior': 'refuse',
                 'expected_answer': '制度未规定，应拒答', 'expected_clauses': [],
                 'review_basis': '已核对测试制度全文', 'expected_numbers': []}
    ident = client.post(f"/api/policy-issues/{issue['id']}/candidate", json=candidate, headers=ADMIN).json()['candidate_id']
    assert client.delete(f"/api/policy-issues/{issue['id']}", headers=EMPLOYEE).status_code == 403
    removed = client.delete(f"/api/policy-issues/{issue['id']}", headers=ADMIN)
    assert removed.status_code == 200 and removed.json()['status'] == 'deleted'
    assert client.get('/api/policy-issues', headers=ADMIN).json()['issues'] == []
    candidates = client.get('/api/evaluation/candidates', headers=ADMIN).json()['candidates']
    assert any(c['id'] == ident for c in candidates)
    assert client.delete(f"/api/policy-issues/{issue['id']}", headers=ADMIN).status_code == 404
