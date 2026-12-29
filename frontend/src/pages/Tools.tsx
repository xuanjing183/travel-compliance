import { PageContainer } from "@ant-design/pro-components";
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Empty,
  Form,
  Input,
  List,
  Progress,
  Row,
  Statistic,
  Switch,
  Tag,
  Typography,
} from "antd";
import { useDesk, route, money, useQuery } from "../desk";
import { api, errorText } from "../api/client";
import { useState } from "react";
import { Select, Alert, Modal, Space, Table } from "antd";
import { Costs } from "./dashboard/workplace";
export function Reports() {
  const { admin, visible } = useDesk(),
    [period, set] = useState("month");
  const q = useQuery(admin ? period : "", () =>
      api.get("/reports?period=" + period),
    ),
    r = q.data;
  const known = visible.filter((t) => t.amount != null),
    sum = known.reduce((s, t) => s + t.amount!, 0);
  const stats = admin
    ? [
        ["申请数", r?.summary.trip_count],
        ["已知费用", money(r?.summary.total_fen / 100)],
        ["平均费用", money(r?.summary.avg_fen / 100)],
        ["历史审批通过率", r?.summary.approval_pass_rate + "%"],
      ]
    : [
        ["申请数", visible.length],
        ["完整方案合计", money(sum)],
        ["完整方案均价", known.length ? money(sum / known.length) : "—"],
        ["已交付", visible.filter((t) => t.status === "已交付").length],
      ];
  const dest = admin
    ? r?.top_destinations || []
    : [...new Set(visible.map((t) => t.to))]
        .map((destination) => ({
          destination,
          trip_count: visible.filter((t) => t.to === destination).length,
        }))
        .sort((a, b) => b.trip_count - a.trip_count);
  return (
    <PageContainer
      title="报表分析"
      subTitle={
        admin
          ? "全库 · " + (r?.period_start || "") + " 起"
          : "本人及直属下属 · 全部时间"
      }
      extra={
        admin && (
          <Select
            value={period}
            onChange={set}
            options={["week", "month", "quarter", "year"].map((value, i) => ({
              value,
              label: ["本周", "本月", "本季度", "本年"][i],
            }))}
          />
        )
      }
    >
      {admin && !r ? (
        <Card loading={!q.error}>{q.error}</Card>
      ) : (
        <Row gutter={[24, 24]}>
          {stats.map(([name, v]) => (
            <Col xs={12} lg={6} key={name}>
              <Card variant="borderless">
                <Statistic title={name} value={v} />
              </Card>
            </Col>
          ))}
          <Col xs={24} lg={12}>
            <Card title={admin ? "费用构成" : "申请状态分布"}>
              <Costs data={visible} expenses={r?.expense_breakdown} />
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="目的地次数排名">
              {dest.length ? (
                dest.slice(0, 5).map((d: any) => (
                  <div key={d.destination}>
                    {d.destination || "待定"} · {d.trip_count} 次
                    <Progress
                      percent={Math.round(
                        (100 * d.trip_count) / dest[0].trip_count,
                      )}
                      showInfo={false}
                    />
                  </div>
                ))
              ) : (
                <Empty />
              )}
            </Card>
          </Col>
          {r && (
            <>
              <Col xs={24} lg={12}>
                <Card title="近六个月费用">
                  {r.monthly_trend.map((m: any) => (
                    <p key={m.label}>
                      {m.label}　{m.trip_count} 次　{money(m.total_fen / 100)}
                    </p>
                  ))}
                </Card>
              </Col>
              <Col xs={24} lg={12}>
                <Card title="部门费用与审批效率">
                  {r.department_comparison.map((d: any) => (
                    <p key={d.department}>
                      {d.department}　{money(d.total_fen / 100)}
                    </p>
                  ))}
                  近 30 天平均审批{" "}
                  {r.approval_efficiency.avg_decision_hours ?? "—"} 小时
                </Card>
              </Col>
            </>
          )}
        </Row>
      )}
    </PageContainer>
  );
}
export function Operations() {
  const { visible } = useDesk(),
    { message } = App.useApp();
  const q = useQuery("ops", () =>
    Promise.all([
      api.get("/health/providers"),
      api.get("/demo/faults"),
      api.get("/outbox"),
    ]),
  );
  const [busy, set] = useState(false),
    [confirm, input] = useState<string>();
  const [health, faults, out] = q.data || [];
  async function write(path: string, b: any) {
    set(true);
    try {
      await api.post(path, b);
      if (path === "/demo/reset") {
        Object.keys(sessionStorage)
          .filter((k) => k.startsWith("desk.ask."))
          .forEach((k) => sessionStorage.removeItem(k));
        location.reload();
      } else q.refresh();
    } catch (e) {
      message.error(errorText(e));
    } finally {
      set(false);
    }
  }
  return (
    <PageContainer title="系统运维">
      {q.error && (
        <Alert
          title={q.error}
          action={<Button onClick={q.refresh}>重试</Button>}
        />
      )}
      <Card
        loading={!health && !q.error}
        title="运行状态"
        extra={
          <Tag>
            {health?.llm_mode} · {health?.provider_mode || "demo"}
          </Tag>
        }
      >
        {health?.providers.map((p: any) => (
          <p key={p.name}>
            {p.name}　{p.implementation}　<Tag>{p.status}</Tag>
            {p.last_error?.status} {p.last_error?.ts}
          </p>
        ))}
        {health?.llm && (
          <p>
            文本模型　{health.llm.text_model}　视觉模型　
            {health.llm.vision_model}
          </p>
        )}
        {health &&
          health.provider_mode !== "live" &&
          Object.entries({
            transport_timeout: "交通超时",
            no_protocol_hotel: "无协议酒店",
            weather_unavailable: "天气不可用",
          }).map(([fault, label]) => (
            <p key={fault}>
              <Switch
                disabled={busy || !faults}
                checked={!!faults?.faults[fault]}
                onChange={(enabled) =>
                  write("/demo/faults", { fault, enabled })
                }
              />
              　{label}
            </p>
          ))}
        {visible
          .filter((t) => t.status === "待交付")
          .map((t) => (
            <a key={t.id} href={"#/trips/detail/" + t.id}>
              {route(t)} · 待交付
            </a>
          ))}
      </Card>
      <Card title="本地发件箱">
        <List<any>
          dataSource={out?.emails.slice().reverse() || []}
          renderItem={(m) => (
            <List.Item>
              <List.Item.Meta
                title={<a href={"#/trips/detail/" + m.trip_id}>{m.subject}</a>}
                description={
                  <details>
                    <summary>
                      {m.kind} · 第 {m.revision} 版 · {m.created_at}
                    </summary>
                    {m.body}
                  </details>
                }
              />
            </List.Item>
          )}
        />
      </Card>
      {health?.llm_mode === "fake" && health.provider_mode !== "live" && (
        <Button danger onClick={() => input("")}>
          重置演示库
        </Button>
      )}
      <Modal
        open={confirm !== undefined}
        title="清除服务端演示数据"
        onCancel={() => input(undefined)}
        okButtonProps={{
          danger: true,
          disabled: confirm !== "RESET_DEMO_DATA",
        }}
        confirmLoading={busy}
        onOk={() => write("/demo/reset", { confirmation: confirm })}
      >
        将清除所有演示申请和上传，输入 RESET_DEMO_DATA 确认
        <Input value={confirm} onChange={(e) => input(e.target.value)} />
      </Modal>
    </PageContainer>
  );
}
