import { useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Select, Space, Table, Tag } from "antd";
import { api, errorText } from "../api/client";

export default function PolicyIssues({ sources, runs, candidates, onChange }: { sources: any; runs: any[]; candidates: any[]; onChange: () => void }) {
  const { message } = App.useApp();
  const [issues, setIssues] = useState<any[]>([]);
  const [issue, setIssue] = useState<any>();
  const [mode, setMode] = useState<"candidate" | "resolve">("candidate");
  const [form] = Form.useForm();
  async function refresh() { try { const data = await api.get('/policy-issues'); setIssues(data.issues); } catch (e) { message.error(errorText(e)); } }
  useEffect(() => { void refresh(); }, []);
  async function submit() {
    try {
      const data = await form.validateFields();
      if (mode === 'candidate') {
        await api.post(`/policy-issues/${issue.id}/candidate`, { ...data, question: issue.question, expected_numbers: data.expected_numbers || [], expected_clauses: data.expected_clauses || [], review_basis: data.review_basis || '' });
        message.success('候选题已创建，请在下方审核并保存到回归集');
      } else {
        await api.post(`/policy-issues/${issue.id}/resolve`, data);
        message.success('处理结果已记录');
      }
      setIssue(undefined); await refresh(); onChange();
    } catch (e) { if (e instanceof Error) message.error(errorText(e)); }
  }
  return <Card title="0. 未解决问题" extra={<Button onClick={refresh}>刷新</Button>} style={{marginTop:16}}>
    <Alert type="info" title="拒答或引用降级会产生待处理记录；澄清和评测运行不会自动建单。处理结果不会修改制度或直接用于回答。" />
    <Table rowKey="id" dataSource={issues} pagination={{pageSize:5}} expandable={{expandedRowRender: (r:any) => <><p>来源：{r.version} · 用户 {r.actor_id} · {r.created_at}</p><p>检索：{(r.evidence?.retrieved || []).map((x:any)=>`${x.clause} ${x.locator}`).join('；') || '无'}</p><p>引用：{(r.evidence?.cited || []).map((x:any)=>`${x.clause} ${x.locator}`).join('；') || '无'}</p><pre style={{whiteSpace:'pre-wrap'}}>{r.resolution ? JSON.stringify(r.resolution,null,2) : ''}</pre></>}} columns={[
      {title:'问题', dataIndex:'question'}, {title:'制度', dataIndex:'version'},
      {title:'原因', render:(_:any,r:any)=>({no_hits:'未命中',unanswerable:'无法回答',citation_downgraded:'引用降级'} as any)[r.reason] || r.reason},
      {title:'状态', render:(_:any,r:any)=><Tag color={r.status==='open'?'orange':'green'}>{r.status==='open'?'待处理':'已处理'}</Tag>},
      {title:'操作',render:(_:any,r:any)=><Space><Button disabled={r.status!=='open'||(!!r.candidate_id && candidates.find(c=>c.id===r.candidate_id)?.status!=='rejected' && r.version===sources?.version)} onClick={()=>{setMode('candidate');setIssue(r);form.resetFields();form.setFieldsValue({category:'direct',expected_behavior:'answer',expected_clauses:[]})}}>创建候选题</Button><Button disabled={r.status!=='open'} onClick={()=>{setMode('resolve');setIssue(r);form.resetFields();form.setFieldsValue({kind:'regression'})}}>记录处理</Button></Space>},
    ]}/>
    <Modal title={mode==='candidate'?'从问题创建待审核题':'记录处理结果'} open={!!issue} onCancel={()=>setIssue(undefined)} onOk={submit} destroyOnHidden>
      <p>原问题：{issue?.question}</p>
      <Form form={form} layout="vertical" preserve={false}>
        {mode==='candidate' ? <>
          <Form.Item name="category" label="题型" rules={[{required:true}]}><Select options={[{value:'direct',label:'直接提问'},{value:'paraphrase',label:'口语改写'},{value:'multi_clause',label:'跨条款'},{value:'no_basis',label:'缺少依据'},{value:'clarification',label:'需要澄清'}]}/></Form.Item>
          <Form.Item name="expected_behavior" label="预期行为" rules={[{required:true}]}><Select options={[{value:'answer',label:'回答'},{value:'refuse',label:'拒答'},{value:'clarify',label:'澄清'}]}/></Form.Item>
          <Form.Item name="expected_answer" label="预期结果" rules={[{required:true}]}><Input.TextArea maxLength={1000}/></Form.Item>
          <Form.Item name="expected_clauses" label="预期条款"><Select mode="multiple" options={[...new Set<string>((sources?.chunks || []).map((c:any)=>c.clause))].map(c=>({value:c,label:c}))}/></Form.Item>
          <Form.Item name="expected_numbers" label="预期数值（可选）"><Select mode="tags" tokenSeparators={[',']}/></Form.Item>
          <Form.Item name="review_basis" label="审核依据（拒答或澄清必填）"><Input.TextArea/></Form.Item>
        </> : <>
          <Alert type="warning" title="两种处理方式都需要审核题并运行回归；制度修改还需先发布新版本并在新版本下重建题目。仍需人工核实答案语义。"/>
          <Form.Item name="kind" label="处理方式" rules={[{required:true}]}><Select options={[{value:'regression',label:'关联回归评测'},{value:'policy_changed',label:'制度已发布新版本'}]}/></Form.Item>
          <Form.Item name="run_id" label="评测运行（关联回归时必填）"><Select allowClear options={runs.filter((r:any)=>r.status==='completed').map((r:any)=>({value:r.id,label:`${r.started_at} · ${r.id}`}))}/></Form.Item>
          <Form.Item name="note" label="处理说明" rules={[{required:true,whitespace:true}]}><Input.TextArea maxLength={1000}/></Form.Item>
        </>}
      </Form>
    </Modal>
  </Card>;
}
