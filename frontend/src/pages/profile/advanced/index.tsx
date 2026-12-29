import { PageContainer, GridContent } from "@ant-design/pro-components";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Input,
  Modal,
  Space,
  Statistic,
  Steps,
  Table,
  Timeline,
  Tag,
} from "antd";
import { useState, type ReactNode } from "react";
import {
  CheckCircleOutlined,
  CheckOutlined,
  ExclamationCircleOutlined,
} from "@ant-design/icons";
import {
  useDesk,
  route,
  people,
  editable,
  go,
  money,
  nights,
  total,
  amount,
  useQuery,
  type Trip,
  type State,
} from "../../../desk";
import { api, key, errorText } from "../../../api/client";
import useStyles from "./style.style";
function sourceLabel(source?: string) {
  if (source === "live") return "实时查询";
  if (source === "demo_fixture") return "本地目录";
  if (source === "backup_fixture") return "本地备选";
  return source;
}

const CABIN_LABELS: Record<string, string> = {
  economy: "经济舱",
  business: "公务舱",
  first: "头等舱",
  second_class: "二等座",
  first_class: "一等座",
  business_class: "商务座",
  soft_sleeper: "软卧",
  hard_sleeper: "硬卧",
  hard_seat: "硬座",
  no_seat: "无座",
};
const cabinText = (c?: string | null) => (c ? CABIN_LABELS[c] || c : "—");

const VIOLATION_TITLES: Record<string, string> = {
  HOTEL_OVER_CAP: "住宿超标准",
  ADVANCE_BOOKING_VIOLATION: "提前预订天数不足",
  CABIN_CLASS_VIOLATION: "舱位/座席等级不符",
};

const REASON_TITLES: Record<string, string> = {
  BUDGET_EXCEEDED: "超出申报预算",
  OVER_AUTO_APPROVAL_LIMIT: "超过自动通过额度",
  PLAN_INCOMPLETE: "方案不完整",
};

const COMPONENT_LABELS: Record<string, string> = {
  transport: "交通",
  hotel: "酒店",
};

function legDisplay(planData: any, subject: string) {
  const t = planData?.transport;
  if (t) {
    if (t.outbound?.id === subject) {
      const o = t.outbound;
      return "去程 " + ([o.service_no || o.carrier].filter(Boolean).join(" ") || "");
    }
    if (t.return?.id === subject) {
      const r = t.return;
      return "返程 " + ([r.service_no || r.carrier].filter(Boolean).join(" ") || "");
    }
  }
  const h = planData?.hotel?.candidate;
  if (h && h.id === subject) return h.name || "酒店";
  return "";
}

const numOf = (v: any): number => (typeof v === "number" ? v : NaN);
const fmtNum = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString("zh-CN", { maximumFractionDigits: 2 })
    : "—";

function ViolationCard({
  v,
  planData,
  id,
}: {
  v: any;
  planData: any;
  id?: string;
}) {
  const n = numOf(v.actual_value),
    limit = numOf(v.limit_value);
  const subject = legDisplay(planData, v.subject) || "方案项目";
  let metric: ReactNode;
  if (v.code === "HOTEL_OVER_CAP") {
    metric = (
      <>
        实际 <b>{money(n / 100)}/晚</b>　制度上限 {money(limit / 100)}/晚
        {Number.isFinite(n) && Number.isFinite(limit) && n > limit && (
          <>　超出 <b>{money((n - limit) / 100)}/晚</b></>
        )}
      </>
    );
  } else if (v.code === "ADVANCE_BOOKING_VIOLATION") {
    metric = (
      <>
        实际提前 <b>{fmtNum(n)} 天</b>　制度要求 ≥ {fmtNum(limit)} 天
      </>
    );
  } else if (v.code === "CABIN_CLASS_VIOLATION") {
    const allowed = Array.isArray(v.limit_value)
      ? v.limit_value.map(cabinText).join("、")
      : String(v.limit_value ?? "—");
    metric = (
      <>
        实际 <b>{cabinText(String(v.actual_value ?? ""))}</b>　允许 {allowed}
      </>
    );
  } else {
    metric = (
      <>
        实际 {String(v.actual_value ?? "—")}　制度要求{" "}
        {String(v.limit_value ?? "—")}
      </>
    );
  }
  return (
    <div className="vio-card" id={id}>
      <div className="vio-head">
        <span className="vio-subject">{subject}</span>
        <span className="vio-title">{VIOLATION_TITLES[v.code] || v.code}</span>
      </div>
      <div className="vio-metric">{metric}</div>
      <div className="vio-basis">
        <span>
          制度依据 <b>{v.clause}</b>
          {v.policy_version ? " · " + v.policy_version : ""}
        </span>
        {v.locator && <span className="rule-loc">{v.locator}</span>}
      </div>
      {v.quote && <div className="vio-quote">{v.quote}</div>}
    </div>
  );
}

function ReasonItem({ r }: { r: any }) {
  const n = numOf(r.actual_value),
    limit = numOf(r.limit_value);
  let metric: ReactNode;
  if (r.code === "PLAN_INCOMPLETE") {
    const missing = (r.missing || [])
      .map((m: string) => COMPONENT_LABELS[m] || m)
      .join("、");
    metric = (
      <>
        缺少 {missing || "完整方案"} 报价，无法自动通过，需人工补录。
      </>
    );
  } else if (r.code === "BUDGET_EXCEEDED") {
    metric = (
      <>
        {r.lower_bound ? "已知小计" : "方案总额"}{" "}
        <b className="num">{money(n / 100)}</b>　申报预算{" "}
        {money(limit / 100)}
        {Number.isFinite(n) && Number.isFinite(limit) && n > limit && (
          <>　超出 <b>{money((n - limit) / 100)}</b></>
        )}
      </>
    );
  } else if (r.code === "OVER_AUTO_APPROVAL_LIMIT") {
    metric = (
      <>
        方案总额 <b className="num">{money(n / 100)}</b>　自动通过阈值{" "}
        {money(limit / 100)}
      </>
    );
  } else {
    metric = <>{r.message || "—"}</>;
  }
  return (
    <div className="reason-item">
      <div className="reason-head">
        <span>{REASON_TITLES[r.code] || r.code}</span>
      </div>
      <div className="reason-metric">{metric}</div>
      {r.basis && (
        <div className="reason-basis">
          依据 {r.basis.clause_ref || r.basis.clause} · {r.basis.rule_id}
          {r.basis.policy_version ? " · " + r.basis.policy_version : ""}
        </div>
      )}
    </div>
  );
}
export function Progress({ t, dot = false }: { t: Trip; dot?: boolean }) {
  const done = t.status === "已交付",
    error = ["已驳回", "校验阻断"].includes(t.status);
  const index = done
    ? 5
    : ["已批准", "自动通过", "待交付"].includes(t.status)
      ? 4
      : t.status === "规划中"
        ? 2
        : ["校验阻断", "校验中"].includes(t.status)
          ? 1
          : editable(t)
            ? 0
            : 3;
  return (
    <Steps
      type={dot ? "dot" : "default"}
      current={index}
      status={error ? "error" : done ? "finish" : "process"}
      items={[
        { title: "填写申请", content: people[t.owner].name },
        { title: "合规校验", content: index >= 1 ? t.version : "" },
        { title: "方案规划", content: index > 2 ? amount(t) : "" },
        {
          title: t.auto ? "自动通过" : "经理审批",
          content:
            index >= 3
              ? t.auto
                ? "系统"
                : people[t.raw.current_approval?.approver_id]?.name || t.status
              : "",
        },
        {
          title: "行程交付",
          content: done ? "已交付" : index === 4 ? "尚未交付" : "",
        },
      ]}
    />
  );
}
export default function Detail({
  t,
  list,
  itinerary,
}: {
  t: Trip;
  list: string;
  itinerary: boolean;
}) {
  const { who, pending, refresh, admin, published } = useDesk();
  const { styles } = useStyles();
  const { message } = App.useApp();
  const [tab, setTab] = useState(
    itinerary && t.raw.delivery.itinerary_url ? "行程单" : "申请详情",
  );
  const [decision, setDecision] = useState<State>();
  const [comment, setComment] = useState("");
  const a = t.raw.current_approval;
  const can =
      a?.approver_id === who &&
      a.status === "pending" &&
      a.revision === t.revision &&
      pending.some((v) => v.id === t.id) &&
      who !== t.owner,
    owner = who === t.owner;
  const delivered = t.status === "已交付" && !!t.raw.delivery.itinerary_url;
  const policy = useQuery(t.raw.policy_version || "", () =>
    api.get("/policies/" + encodeURIComponent(t.version)),
  );
  const ticket = useQuery(delivered ? t.id : "", () =>
    api.get("/trips/" + t.id + "/itinerary?revision=" + t.revision),
  );
  const snapshot = tab === "行程单" ? ticket.data?.itinerary : t.raw,
    planData = snapshot?.plan,
    c = snapshot?.cost_breakdown;
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => new Map<string, string>());
  async function act(action: string) {
    if (busy) return;
    if (action === "decision" && decision !== "已批准" && !comment.trim())
      return message.warning("请填写审批意见");
    const body =
      action === "decision"
        ? {
            revision: t.revision,
            decision:
              decision === "已批准"
                ? "approve"
                : decision === "已驳回"
                  ? "reject"
                  : "request_changes",
            comment: comment.trim(),
          }
        : action === "revalidate"
          ? { revision: t.revision }
          : undefined;
    const intent = action + JSON.stringify(body);
    if (!keys.has(intent)) keys.set(intent, key());
    setBusy(true);
    try {
      await api.post(
        "/trips/" + t.id + "/" + action,
        body,
        body ? keys.get(intent) : undefined,
      );
      refresh();
      go((list === "/approvals" ? list : "/trips") + "/result/" + t.id);
    } catch (e) {
      message.error(errorText(e));
      refresh();
      if (location.hash.endsWith(t.id)) setDecision(undefined);
    } finally {
      setBusy(false);
    }
  }
  const extra = (
    <Space wrap>
      {can && (
        <Space.Compact>
          <Button onClick={() => setDecision("退回修改")}>退回修改</Button>
          <Button danger onClick={() => setDecision("已驳回")}>
            驳回
          </Button>
        </Space.Compact>
      )}
      {can && (
        <Button type="primary" onClick={() => setDecision("已批准")}>
          通过审批
        </Button>
      )}
      {owner && editable(t) && (
        <Button type="primary" onClick={() => go("/trips/new/" + t.id)}>
          继续填写
        </Button>
      )}
      {delivered && ticket.data && (
        <Button
          type="primary"
          onClick={() => (tab === "行程单" ? window.print() : setTab("行程单"))}
        >
          {tab === "行程单" ? "打印行程单" : "查看行程单"}
        </Button>
      )}
      {admin && t.status === "待交付" && (
        <Button
          type="primary"
          loading={busy}
          onClick={() => act("delivery/retry")}
        >
          重试交付
        </Button>
      )}
    </Space>
  );
  const desc = (
    <Descriptions
      className={styles.headerList}
      column={{ xs: 1, sm: 2 }}
      items={[
        {
          label: "申请人",
          children: people[t.owner].name + " · " + people[t.owner].dept,
        },
        { label: "出差事由", children: t.purpose },
        {
          label: "出行日期",
          children: t.start ? t.start + " 至 " + t.end : "待确认",
        },
        {
          label: "申报预算",
          children: Number.isFinite(t.budget) ? money(t.budget) : "待填写",
        },
        { label: "会议地址", children: t.raw.slots.meeting_address || "—" },
        {
          label: "偏好快照",
          children:
            [
              t.raw.preferences_used?.avoid_early_departure ? "回避早班" : "",
              t.raw.preferences_used?.notes,
            ]
              .filter(Boolean)
              .join(" · ") || "—",
        },
        { label: "申请编号", children: t.id + " · 第 " + t.revision + " 版" },
        {
          label: "绑定制度",
          children: c ? (
            <a onClick={() => setTab("合规分析")}>差旅管理制度 {t.version}</a>
          ) : (
            t.version
          ),
        },
      ]}
    />
  );
  const costs = (
    <Card title="费用明细" variant="borderless">
      <Table
        rowKey="name"
        pagination={false}
        columns={[
          { title: "费用项目", dataIndex: "name" },
          { title: "说明", dataIndex: "info" },
          { title: "金额", align: "right", dataIndex: "value", render: money },
        ]}
        dataSource={[
          {
            name: "往返交通",
            info: route(t) + " → " + t.from,
            value: c?.transport_fen == null ? null : c.transport_fen / 100,
          },
          {
            name: "酒店住宿",
            info: nights(t) + " 晚",
            value: c?.hotel_fen == null ? null : c.hotel_fen / 100,
          },
          {
            name: "伙食补贴",
            info: nights(t) + 1 + " 天",
            value: c?.meal_fen == null ? null : c.meal_fen / 100,
          },
          {
            name: "方案合计",
            info: "申报预算 " + money(t.budget),
            value: c?.total_fen == null ? null : c.total_fen / 100,
          },
        ]}
      />
    </Card>
  );
  const violations: any[] = t.raw.violations || [];
  const approvalReasons: any[] = t.raw.approval_reasons || [];
  const triggered = new Map<string, number>();
  violations.forEach((v: any) => {
    if (v.rule_id)
      triggered.set(v.rule_id, (triggered.get(v.rule_id) || 0) + 1);
  });
  const basisIds = new Set<string>();
  approvalReasons.forEach((r: any) => {
    if (r.basis?.rule_id) basisIds.add(r.basis.rule_id);
  });
  const clean = violations.length === 0 && approvalReasons.length === 0;
  const verdictTitle = clean
    ? "未发现违规项与审批理由，符合自动通过条件"
    : [
        violations.length ? "违规 " + violations.length + " 项" : "",
        approvalReasons.length
          ? "审批理由 " + approvalReasons.length + " 项"
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
  const locateViolation = (ruleId: string) => {
    const index = violations.findIndex((v: any) => v.rule_id === ruleId);
    if (index < 0) return;
    const el = document.getElementById("vio-" + index);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("vio-flash");
    void el.offsetWidth;
    el.classList.add("vio-flash");
  };
  const compliance = (
    <Card
      title="合规分析"
      variant="borderless"
      extra={<Tag color="blue">{t.version}</Tag>}
    >
      <Descriptions
        style={{ marginBottom: 16 }}
        items={[
          {
            label: "申报预算",
            children: Number.isFinite(t.budget) ? money(t.budget) : "待填写",
          },
          { label: "方案总额", children: amount(t) },
          {
            label: "预算差额",
            children:
              c?.budget_delta_fen == null
                ? "—"
                : (c.budget_delta_fen > 0 ? "超出 " : "结余 ") +
                  money(Math.abs(c.budget_delta_fen) / 100),
          },
        ]}
      />
      <Alert
        showIcon
        style={{ marginBottom: 4 }}
        type={clean ? "success" : "warning"}
        title={verdictTitle}
        description={
          clean
            ? "方案未触发任何制度违规项，也没有需要人工审批的理由。"
            : violations.length
              ? approvalReasons.length
                ? "存在违规项及审批理由，需转人工审批；下方逐条列出明细与制度依据。"
                : "存在违规项，不满足自动通过条件，需转人工审批；下方逐条列出明细与制度依据。"
              : "未发现制度违规，但以下事项需直属经理审批。"
        }
      />
      <div className="sec-head">
        <span className="sec-title">违规项</span>
        {violations.length ? (
          <Tag color="orange">{violations.length} 项</Tag>
        ) : (
          <Tag color="success">无</Tag>
        )}
      </div>
      {violations.length ? (
        <div className="vio-list">
          {violations.map((v: any, i: number) => (
            <ViolationCard
              key={v.rule_id + "-" + i}
              id={"vio-" + i}
              v={v}
              planData={planData}
            />
          ))}
        </div>
      ) : (
        <div className="ok-row">
          <CheckCircleOutlined /> 未发现违反差旅制度的方案项
        </div>
      )}
      <div className="sec-head">
        <span className="sec-title">审批理由</span>
        {approvalReasons.length ? (
          <Tag color="gold">{approvalReasons.length} 项</Tag>
        ) : (
          <Tag>无</Tag>
        )}
      </div>
      {approvalReasons.length ? (
        <div className="reason-list">
          {approvalReasons.map((r: any, i: number) => (
            <ReasonItem key={r.code + "-" + i} r={r} />
          ))}
        </div>
      ) : (
        <div className="ok-row">
          <CheckCircleOutlined />
          {violations.length
            ? "无金额或方案完整性类审批理由（因存在违规项已转人工审批）"
            : "无预算、自动通过额度或方案完整性方面的审批理由"}
        </div>
      )}
      {policy.error ? (
        <Alert type="error" title={policy.error} />
      ) : !policy.data ? (
        <>
          <div className="sec-head">
            <span className="sec-title">制度依据</span>
          </div>
          <div className="muted">正在读取制度条款…</div>
        </>
      ) : (
        (() => {
          const rules: any[] = policy.data.rules || [];
          const hits = rules.filter(
            (r) => triggered.has(r.id) || basisIds.has(r.id),
          );
          const rest = rules.filter(
            (r) => !triggered.has(r.id) && !basisIds.has(r.id),
          );
          const row = (r: any) => {
            const n = triggered.get(r.id) || 0;
            const isBasis = basisIds.has(r.id);
            return (
              <div
                key={r.id}
                role={n ? "button" : undefined}
                tabIndex={n ? 0 : undefined}
                title={n ? "点击定位到对应违规卡" : undefined}
                onClick={n ? () => locateViolation(r.id) : undefined}
                onKeyDown={
                  n
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          locateViolation(r.id);
                        }
                      }
                    : undefined
                }
                className={
                  "rule-row" +
                  (n
                    ? " rule-row-hit rule-row-jump"
                    : isBasis
                      ? " rule-row-basis"
                      : "")
                }
              >
                <div className="rule-row-head">
                  <span className="rule-clause">{r.clause}</span>
                  <span className="rule-loc">{r.locator}</span>
                  {n ? (
                    <span className="rule-state">
                      <ExclamationCircleOutlined /> 触发违规
                      {n > 1 ? " ×" + n : ""}
                    </span>
                  ) : isBasis ? (
                    <span className="rule-state">
                      <ExclamationCircleOutlined /> 构成审批理由
                    </span>
                  ) : (
                    <span className="rule-state">
                      <CheckOutlined /> 已核对通过
                    </span>
                  )}
                  {n > 0 && <span className="rule-jump">定位违规明细 ↓</span>}
                </div>
                <div className="rule-quote">{r.quote}</div>
              </div>
            );
          };
          return (
            <>
              <div className="sec-head">
                <span className="sec-title">制度依据</span>
                <Tag color="blue">{t.version}</Tag>
                <span className="muted" style={{ fontSize: 12 }}>
                  共核对 {rules.length} 条 · 命中 {hits.length} 条
                </span>
              </div>
              {hits.length > 0 && (
                <div className="rule-list">{hits.map(row)}</div>
              )}
              {rest.length > 0 && hits.length > 0 ? (
                <details open className="rule-rest">
                  <summary>其余已核对通过的条款（{rest.length} 条）</summary>
                  <div className="rule-list">{rest.map(row)}</div>
                </details>
              ) : rest.length > 0 ? (
                <div className="rule-list">{rest.map(row)}</div>
              ) : null}
              {!rules.length && (
                <div className="muted">该制度版本没有可展示的规则条款。</div>
              )}
            </>
          );
        })()
      )}
    </Card>
  );
  const plan = (
    <Card
      title={tab === "行程单" ? "行程单 · " + t.id : "出行方案"}
      extra={<Tag>{t.version}</Tag>}
      variant="borderless"
    >
      {tab === "行程单" && !snapshot ? (
        "正在读取行程…"
      ) : (
        <>
          {planData?.summary?.text && (
            <Alert
              style={{ marginBottom: 24 }}
              type="info"
              title={["行程摘要", planData.summary.generator]
                .filter(Boolean)
                .join(" · ")}
              description={planData.summary.text}
            />
          )}
          <Timeline
            items={planData?.itinerary?.map((day: any) => ({
              title: day.date,
              content: day.items.map((i: any, j: number) => (
                <div key={j}>
                  {i.time} {i.title}{" "}
                  {i.source && <Tag>{sourceLabel(i.source)}</Tag>}
                </div>
              )),
            }))}
          />
          <p>
            {planData?.hotel?.candidate?.name}{" "}
            {planData?.hotel?.candidate?.kind === "contract"
              ? "协议酒店"
              : planData?.hotel?.candidate?.kind === "backup"
                ? "备用酒店"
                : planData?.hotel?.candidate?.kind}{" "}
            {sourceLabel(planData?.hotel?.candidate?.source)} ·{" "}
            {money(
              c?.hotel_per_night_fen == null
                ? null
                : c.hotel_per_night_fen / 100,
            )}
            /晚 {planData?.hotel?.note} {planData?.transport?.note}
          </p>
          {planData?.weather?.days?.map((d: any) => (
            <Tag key={d.date}>
              {d.date} {d.summary} {d.temp_low_c}–{d.temp_high_c}℃{" "}
              {sourceLabel(d.source)}
            </Tag>
          ))}
          {planData?.weather?.note}
        </>
      )}
      <Alert
        type="info"
        title="仅供行程规划参考，未实际订票、预订酒店或付款。"
      />
    </Card>
  );
  const tabs = [
    "申请详情",
    ...(c ? ["出行方案", "费用明细", "合规分析"] : []),
    "审批记录",
    "操作记录",
    ...(ticket.data ? ["行程单"] : []),
  ];
  return (
    <PageContainer
      className={styles.pageHeader}
      title={route(t) + " · " + t.purpose}
      breadcrumb={{
        items: [
          {
            title: list === "/approvals" ? "审批中心" : "差旅列表",
            href: "#" + list,
          },
          { title: "申请详情" },
        ],
      }}
      content={desc}
      extra={extra}
      extraContent={
        <Space size={32}>
          <Statistic title="状态" value={t.status} />
          <Statistic title="方案总额" value={amount(t)} />
        </Space>
      }
      tabList={tabs.map((key) => ({ tab: key, key }))}
      tabActiveKey={tab}
      onTabChange={setTab}
    >
      <div className={styles.main}>
        <GridContent>
          {t.comment && (
            <Alert
              style={{ marginBottom: 16 }}
              showIcon
              type={delivered ? "success" : "warning"}
              title={t.comment}
            />
          )}
          {ticket.error && <Alert title={ticket.error} />}{" "}
          {t.raw.delivery.attempts > 0 && (
            <Tag>交付尝试 {t.raw.delivery.attempts} 次</Tag>
          )}
          {t.raw.policy_change_notice && (
            <Alert
              style={{ marginBottom: 16 }}
              type="warning"
              title={
                "当前制度已更新为 " +
                published +
                "，申请按 " +
                t.version +
                " 校验。"
              }
              action={
                owner || can ? (
                  <Button loading={busy} onClick={() => act("revalidate")}>
                    按新版本重新校验
                  </Button>
                ) : undefined
              }
            />
          )}
          {tab === "申请详情" && (
            <>
              <Card title="流程进度" variant="borderless">
                <Progress t={t} />
              </Card>
              {c ? (
                compliance
              ) : (
                <Card title="申请信息">
                  {desc}
                  {owner && editable(t) && (
                    <Button
                      type="primary"
                      onClick={() => go("/trips/new/" + t.id)}
                    >
                      补充申请信息
                    </Button>
                  )}
                </Card>
              )}
            </>
          )}
          {(tab === "出行方案" || tab === "行程单") && plan}
          {(tab === "申请详情" || tab === "费用明细" || tab === "行程单") &&
            !!c &&
            costs}
          {tab === "合规分析" && compliance}
          {tab.endsWith("记录") && (
            <Card title={tab}>
              <Timeline
                items={t.raw.events
                  .filter(
                    (e: any) =>
                      tab === "操作记录" ||
                      /approv|decis|reject|changes/.test(e.type),
                  )
                  .map((e: any) => ({
                    title: e.ts,
                    content: (
                      <>
                        <b>
                          #{e.seq} · 第 {e.revision} 版 ·{" "}
                          {people[e.actor]?.name || e.actor} · {e.type}
                        </b>{" "}
                        {e.payload.comment}
                        <details>
                          <summary>查看记录与引用</summary>
                          <pre
                            style={{
                              whiteSpace: "pre-wrap",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {JSON.stringify(
                              { payload: e.payload, refs: e.refs },
                              null,
                              2,
                            )}
                          </pre>
                        </details>
                      </>
                    ),
                  }))}
              />
            </Card>
          )}
        </GridContent>
      </div>
      <Modal
        open={!!decision}
        title={decision === "已批准" ? "通过审批" : decision}
        onCancel={() => setDecision(undefined)}
        confirmLoading={busy}
        onOk={() => act("decision")}
        okText="确认"
        okButtonProps={{ danger: decision === "已驳回" }}
      >
        <p>
          {route(t)} · {t.purpose}　{amount(t)}
        </p>
        <Input.TextArea
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={
            decision === "已批准" ? "审批意见（选填）" : "审批意见（必填）"
          }
        />
      </Modal>
    </PageContainer>
  );
}
