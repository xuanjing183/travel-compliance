import { Collapse, Typography } from "antd";

export type AnswerRecord = {
  kind: "answer";
  text: string;
  elapsedMs: number;
  version?: string;
  answerable?: boolean;
  needsClarification?: boolean;
  citations: Array<{ clause?: string; locator?: string; quote?: string }>;
  retrieval?: { mode?: string; chunks?: Array<{ clause?: string; locator?: string; rank?: number }>; supplements?: Array<{ clause?: string; locator?: string; reason?: string }> };
  agent?: { mode?: string; tool_calls?: number; queries?: string[]; paths?: string[] };
  error?: string;
  progress?: string[];
  memoryMode?: string;
};

function items(values: string[] | undefined) {
  return values === undefined ? <span>未返回</span> : values.length ? <ul>{values.map((v, i) => <li key={i}>{v}</li>)}</ul> : <span>无</span>;
}
function places(values: Array<{clause?: string; locator?: string}> | undefined) {
  return items(values?.map((v) => [v.clause, v.locator].filter(Boolean).join(" · ")));
}
export function AnswerDetails({ record }: { record: AnswerRecord }) {
  const a = record.agent;
  const state = record.error ? "请求失败" : record.needsClarification ? "需要补充信息" : record.answerable === false ? "未能给出答案" : "已返回回答";
  return <div style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>
    <div>{record.text}</div>
    {record.memoryMode === 'unavailable_in_fallback' && <Typography.Text type="secondary">测试替身不支持会话记忆。</Typography.Text>}
    {!!record.progress?.length && <details><summary>实时执行过程 · {record.progress.length} 步</summary>{record.progress.map((step,i)=><div key={i}>{step}</div>)}</details>}
    {!!record.citations.length && <div style={{marginTop:8}}><strong>制度依据</strong>{record.citations.map((c,i)=><p key={i}>{[record.version,c.clause,c.locator].filter(Boolean).join(" · ")}<br/>{c.quote}</p>)}</div>}
    <Collapse size="small" style={{marginTop:10}} items={[{key:"trace",label:"查看本次执行记录",children:<div>
      <p><strong>结果：</strong>{state}；<strong>总耗时：</strong>{record.elapsedMs} 毫秒（浏览器计时）</p>
      {record.error ? <p><strong>失败信息：</strong>{record.error}。服务没有返回执行明细。</p> : <>
        <p><strong>制度版本：</strong>{record.version || "未返回"}；<strong>检索方式：</strong>{record.retrieval?.mode || "未返回"}</p>
        {a && <p><strong>执行方式：</strong>{a.mode === "fallback" ? "测试替身回退" : a.mode === "react" ? "增强问答" : a.mode || "未返回"}；<strong>工具调用次数：</strong>{typeof a.tool_calls === "number" ? a.tool_calls : "未返回"}</p>}
        <p><strong>工具接收的问题：</strong></p>{items(a?.queries)}
        <p><strong>检索查询路径：</strong></p>{items(a?.paths)}
        <p><strong>检索命中（按本次工具汇总）：</strong></p>{places(record.retrieval?.chunks)}
        <p><strong>依赖补充条款：</strong></p>{places(record.retrieval?.supplements)}
        <p><strong>最终引用：</strong></p>{places(record.citations)}
        <Typography.Text type="secondary">本记录来自接口返回的工具和检索结果，不能单独证明回答语义正确。</Typography.Text>
      </>}
    </div>}]} />
  </div>;
}
