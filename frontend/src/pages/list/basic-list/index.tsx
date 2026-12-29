import { PageContainer } from "@ant-design/pro-components";
import {
  Button,
  Card,
  Col,
  Dropdown,
  Input,
  List,
  Row,
  Segmented,
  Space,
  Select,
} from "antd";
import { DownOutlined, PlusOutlined } from "@ant-design/icons";
import React, { useState, type FC } from "react";
import {
  go,
  people,
  useDesk,
  TripIcon,
  Status,
  money,
  period,
  total,
  route,
  editable,
  reasons,
  amount,
  useQuery,
  type Trip,
  states,
} from "../../../desk";
import { api } from "../../../api/client";
import { Alert } from "antd";
import useStyles from "./style.style";
const Info: FC<{
  title: React.ReactNode;
  value: React.ReactNode;
  bordered?: boolean;
}> = ({ title, value, bordered }) => {
  const { styles } = useStyles();
  return (
    <div className={styles.headerInfo}>
      <span>{title}</span>
      <p>{value}</p>
      {bordered && <em />}
    </div>
  );
};

export default function BasicList({ approvals }: { approvals: boolean }) {
  const { styles } = useStyles();
  const { visible, summary, who, admin, manager } = useDesk();
  const [filter, setFilter] = useState(approvals ? "待审批" : "全部");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(5);
  const [scope, setScope] = useState("全部范围");
  const tab =
    filter === "待审批" ? "pending" : filter === "已处理" ? "decided" : "all";
  const qInbox = useQuery(approvals ? tab : "", () =>
    api.get("/approvals?tab=" + tab),
  );
  const queue: Trip[] = (qInbox.data?.approvals || []).flatMap((a: any) => {
    const t = visible.find((v) => v.id === a.trip_id);
    if (!t) return [];
    return [
      {
        ...t,
        from: a.card.slots.origin,
        to: a.card.slots.destination,
        start: a.card.slots.start_date,
        end: a.card.slots.end_date,
        known:
          a.card.cost_breakdown?.known_subtotal_fen == null
            ? null
            : a.card.cost_breakdown.known_subtotal_fen / 100,
        approvalId: a.id,
        revision: a.revision,
        comment: a.comment,
        status:
          a.status === "pending"
            ? "待审批"
            : a.decision === "approve"
              ? "已批准"
              : a.decision === "reject"
                ? "已驳回"
                : a.decision === "request_changes"
                  ? "退回修改"
                  : "已失效",
        raw: a.card,
        amount:
          a.card?.cost_breakdown?.total_fen == null
            ? null
            : a.card.cost_breakdown.total_fen / 100,
      },
    ];
  });
  const data = approvals
    ? queue
    : visible.filter(
        (t) => scope === "全部范围" || (scope === "本人") === (t.owner === who),
      );
  const filtered = data.filter(
    (t) =>
      (approvals ||
        filter === "全部" ||
        (filter === "已处理" ? t.status !== "待审批" : t.status === filter)) &&
      [t.id, t.from, t.to, t.purpose, people[t.owner].name]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const pending = data.filter((t) => t.status === "待审批").length;
  const stats = approvals
    ? [
        ["待我审批", summary?.pending_count],
        ["今日处理", summary?.decided_today],
        ["本月处理", summary?.decided_this_month],
      ]
    : [
        ["差旅总数", data.length],
        ["待审批", pending],
        ["已交付", data.filter((t) => t.status === "已交付").length],
      ];
  const filters = approvals
    ? ["待审批", "已处理", "全部"]
    : ["全部", ...Object.keys(states)];
  const base = approvals ? "/approvals" : "/trips";
  const select = (s: string) => {
    setFilter(s);
    setPage(1);
  };
  return (
    <PageContainer
      title={approvals ? "审批中心" : admin ? "全部差旅" : "差旅列表"}
      extra={
        !approvals && !admin ? (
          <Button
            icon={<PlusOutlined />}
            type="primary"
            onClick={() => go("/trips/new")}
          >
            新建差旅
          </Button>
        ) : null
      }
    >
      <div className={styles.standardList + " trip-list"}>
        <Card variant="borderless">
          <Row>
            {stats.map(([label, n], i) => (
              <Col key={label} sm={8} xs={8}>
                <Info title={label} value={n + " 件"} bordered={i !== 2} />
              </Col>
            ))}
          </Row>
        </Card>
        <Card
          className={styles.listCard}
          variant="borderless"
          title={approvals ? "审批列表" : "申请记录"}
          styles={{ body: { padding: "0 24px 32px" } }}
          extra={
            <Space wrap>
              {manager && !approvals && (
                <Select
                  value={scope}
                  onChange={(v) => {
                    setScope(v);
                    setPage(1);
                  }}
                  options={["全部范围", "本人", "直属下属"].map((value) => ({
                    value,
                  }))}
                />
              )}
              {approvals ? (
                <Segmented options={filters} value={filter} onChange={select} />
              ) : (
                <Select
                  style={{ width: 115 }}
                  value={filter}
                  options={filters.map((value) => ({
                    value,
                    label: value === "全部" ? "全部状态" : value,
                  }))}
                  onChange={select}
                />
              )}
              <Input.Search
                allowClear
                style={{ width: 210 }}
                placeholder="城市、申请人或单号"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
            </Space>
          }
        >
          {qInbox.error && <Alert type="error" title={qInbox.error} />}
          <List<Trip>
            size="large"
            rowKey={(t) => t.approvalId || t.id}
            loading={approvals && !qInbox.data && !qInbox.error}
            dataSource={filtered}
            pagination={{
              pageSize: size,
              current: page,
              onChange: (p, s) => {
                setSize(s);
                setPage(p);
              },
              pageSizeOptions: [5, 10, 20],
              showQuickJumper: true,
              showSizeChanger: true,
              hideOnSinglePage: false,
            }}
            renderItem={(t) => {
              const detail = base + "/detail/" + t.id;
              const edit = !approvals && editable(t) && t.owner === who;
              const options = [
                { key: detail, label: "申请详情" },
                ...(t.status === "已交付"
                  ? [{ key: base + "/itinerary/" + t.id, label: "行程单" }]
                  : []),
                ...(t.status !== "待补充"
                  ? [{ key: base + "/result/" + t.id, label: "处理结果" }]
                  : []),
              ];
              return (
                <List.Item
                  actions={[
                    <Button
                      key="open"
                      type="link"
                      style={{ minWidth: 90 }}
                      onClick={() => go(edit ? "/trips/new/" + t.id : detail)}
                    >
                      {edit
                        ? "继续填写"
                        : approvals && t.status === "待审批"
                          ? "去审批"
                          : "查看"}
                    </Button>,
                    <Dropdown
                      key="more"
                      menu={{ items: options, onClick: (e) => go(e.key) }}
                    >
                      <Button type="link">
                        更多 <DownOutlined />
                      </Button>
                    </Dropdown>,
                  ]}
                >
                  <List.Item.Meta
                    avatar={<TripIcon t={t} big />}
                    title={
                      <a href={"#" + detail}>
                        {route(t)} · 第 {t.revision} 版
                      </a>
                    }
                    description={
                      approvals
                        ? [t.comment, reasons(t).join("，"), "查看当前申请"]
                            .filter(Boolean)
                            .join(" · ")
                        : t.id
                    }
                  />
                  <Space size={24} wrap>
                    {[
                      ["申请人", people[t.owner].name],
                      ["出行日期", period(t)],
                      ["方案金额", amount(t)],
                    ].map(([k, v]) => (
                      <div key={k} style={{ color: "#666" }}>
                        {k}
                        <br />
                        {v}
                      </div>
                    ))}
                    <div style={{ minWidth: 70 }}>
                      <Status t={t} />
                    </div>
                  </Space>
                </List.Item>
              );
            }}
          />
        </Card>
      </div>
    </PageContainer>
  );
}
