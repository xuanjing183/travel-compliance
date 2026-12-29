import { PageContainer } from "@ant-design/pro-components";
import {
  Avatar,
  Card,
  Col,
  Row,
  List,
  Statistic,
  Space,
  Badge,
  Empty,
  Typography,
} from "antd";
import {
  PlusCircleOutlined,
  RobotOutlined,
  ProfileOutlined,
  SettingOutlined,
  AuditOutlined,
  BarChartOutlined,
  FileTextOutlined,
  SendOutlined,
} from "@ant-design/icons";
import type { FC } from "react";
import useStyles from "./style.style";
import {
  useDesk,
  TripIcon,
  people,
  period,
  colors,
  amount,
  money,
  total,
  route,
  go,
  Status,
  editable,
  type Trip,
} from "../../../desk";
type CurrentUser = {
  avatar: string;
  name: string;
  title: string;
  group: string;
};
const PageHeaderContent: FC<{
  currentUser: Partial<CurrentUser>;
}> = ({ currentUser }) => {
  const { styles } = useStyles();
  return (
    <div className={styles.pageHeaderContent}>
      <div className={styles.avatar}>
        <Avatar size="large" src={currentUser.avatar} />
      </div>
      <div className={styles.content}>
        <div className={styles.contentTitle}>
          你好，
          {currentUser.name}
          ，祝你工作顺利！
        </div>
        <div>
          {currentUser.title} | {currentUser.group}
        </div>
      </div>
    </div>
  );
};

export function Costs({
  data,
  expenses,
}: {
  data: Trip[];
  expenses?: { label: string; fen: number }[];
}) {
  const items = (
    expenses
      ? expenses.map((e) => ({ name: e.label, value: e.fen / 100 }))
      : [...new Set(data.map((t) => t.status))].map((name) => ({
          name,
          value: data.filter((t) => t.status === name).length,
        }))
  ).map((x, i) => ({ ...x, key: x.name, color: colors[i % 6] }));
  const sum = items.reduce((a, b) => a + b.value, 0);
  if (!sum) return <Empty />;
  const fmt = (v: number) => (expenses ? money(v) : v + " 件");
  let end = 0;
  const parts = items.map((o) => {
    const value = o.value;
    const start = end;
    end += (value / sum) * 100;
    return { ...o, value, arc: o.color + " " + start + "% " + end + "%" };
  });
  return (
    <div className="legend">
      <div
        className="ring"
        style={{
          background:
            "conic-gradient(" + parts.map((p) => p.arc).join(",") + ")",
        }}
      >
        <div className="ring-center">
          <Typography.Text type="secondary">
            {expenses ? "费用合计" : "申请总数"}
          </Typography.Text>
          <strong>{fmt(sum)}</strong>
        </div>
      </div>
      <Space orientation="vertical" size={15}>
        {parts.map((p) => (
          <Badge
            key={p.key}
            color={p.color}
            text={p.name + "　" + fmt(p.value)}
          />
        ))}
      </Space>
    </div>
  );
}
export default function Workplace() {
  const { styles } = useStyles();
  const { visible, user, admin, manager, who, pending, versions, published } =
    useDesk();
  const data = visible;
  const stats = admin
    ? [
        ["全部申请", data.length],
        ["草稿制度", versions.filter((v) => v.status === "草稿").length],
        ["待交付", data.filter((t) => t.status === "待交付").length],
      ]
    : manager
      ? [
          ["待我审批", pending.length],
          ["团队申请", data.filter((t) => t.owner !== who).length],
          ["我的申请", data.filter((t) => t.owner === who).length],
        ]
      : [
          ["待处理", data.filter(editable).length],
          ["待审批", data.filter((t) => t.status === "待审批").length],
          ["已交付", data.filter((t) => t.status === "已交付").length],
        ];
  const links = [
    ...(admin
      ? [
          ["制度管理", "/system/policies", FileTextOutlined],
          ["系统运维", "/system/ops", SettingOutlined],
        ]
      : [
          ["新建差旅", "/trips/new", PlusCircleOutlined],
          ["出行偏好", "/prefs", SettingOutlined],
        ]),
    ["差旅列表", "/trips/list", ProfileOutlined],
    ["制度问答", "/ask", RobotOutlined],
    ...(manager ? [["审批中心", "/approvals", AuditOutlined]] : []),
    ...(manager || admin ? [["报表分析", "/reports", BarChartOutlined]] : []),
  ] as [string, string, typeof SendOutlined][];
  const dest = (t: Trip) =>
    pending.includes(t)
      ? "/approvals/detail/" + t.id
      : editable(t) && who === t.owner && t.status !== "校验阻断"
        ? "/trips/new/" + t.id
        : "/trips/" + (t.status === "校验阻断" ? "result/" : "detail/") + t.id;
  return (
    <PageContainer
      title="工作台"
      content={
        <PageHeaderContent
          currentUser={{
            avatar: "/avatar.svg",
            name: user.name,
            title: user.dept + " · " + user.role,
            group:
              "常驻" +
              user.city +
              (user.manager_id
                ? "　直属经理 " + people[user.manager_id]?.name
                : "") +
              "　差旅制度 " +
              published,
          }}
        />
      }
      extraContent={
        <div className={styles.extraContent}>
          {stats.map(([label, v]) => (
            <div className={styles.statItem} key={label}>
              <Statistic title={label} value={v} />
            </div>
          ))}
        </div>
      }
    >
      <Row gutter={[24, 24]}>
        <Col xl={16} xs={24}>
          <Card
            className={styles.projectList + " recent-trips"}
            title={manager ? "团队与我的差旅" : "近期差旅"}
            variant="borderless"
            extra={<a href="#/trips/list">全部差旅</a>}
          >
            {data.slice(0, 6).map((t) => (
              <Card.Grid
                className={styles.projectGrid}
                key={t.id}
                onClick={() => go(dest(t))}
              >
                <Card.Meta
                  title={
                    <div className={styles.cardTitle}>
                      <TripIcon t={t} />
                      <a href={"#" + dest(t)}>{route(t)}</a>
                    </div>
                  }
                  description={
                    <>
                      <span title={t.id}>
                        {t.id.slice(0, 8)} · 第 {t.revision} 版
                      </span>
                      <br />
                      <span>
                        {period(t)}　{amount(t)}
                      </span>
                    </>
                  }
                  style={{ width: "100%" }}
                />
                <div className={styles.projectItemContent}>
                  <a href={"#" + dest(t)}>
                    {people[t.owner].name} · {people[t.owner].dept}
                  </a>
                  <Status t={t} />
                </div>
              </Card.Grid>
            ))}
            {!data.length && <Empty />}
          </Card>
          <Card
            styles={{ body: { padding: 0 } }}
            variant="borderless"
            className={styles.activeCard}
            title="最近动态"
          >
            <List
              dataSource={visible.slice(0, 6)}
              className={styles.activitiesList}
              size="large"
              renderItem={(t) => (
                <List.Item key={t.id}>
                  <List.Item.Meta
                    avatar={<Avatar src="/avatar.svg" />}
                    title={
                      <span>
                        <span className={styles.username}>
                          {people[t.owner].name}
                        </span>
                        　
                        <a href={"#" + dest(t)}>
                          {route(t)} · {t.id.slice(0, 8)}
                        </a>
                      </span>
                    }
                    description={t.logs.at(-1)}
                  />
                </List.Item>
              )}
            />
          </Card>
        </Col>
        <Col xl={8} xs={24}>
          <Card title="快速开始 / 便捷导航" variant="borderless">
            <Row className="quick" gutter={[12, 8]}>
              {links.map(([name, href, Icon]) => (
                <Col key={href} span={12}>
                  <a href={"#" + href}>
                    <Icon />
                    {name}
                  </a>
                </Col>
              ))}
            </Row>
          </Card>
          <Card
            variant="borderless"
            title="申请状态分布"
            extra={manager || admin ? <a href="#/reports">查看报表</a> : null}
          >
            <Costs data={data} />
          </Card>
          <Card
            variant="borderless"
            title="常用制度"
            extra={<a href="#/ask">去提问</a>}
          >
            <Row gutter={[16, 14]}>
              {["住宿标准", "自动审批条件", "机票提前预订", "伙食补贴"].map(
                (s, i) => (
                  <Col span={12} key={s}>
                    <a href={"#/ask/" + i}>
                      <FileTextOutlined /> {s}
                    </a>
                  </Col>
                ),
              )}
            </Row>
          </Card>
        </Col>
      </Row>
    </PageContainer>
  );
}
