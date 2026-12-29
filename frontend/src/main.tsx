import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PageContainer } from "@ant-design/pro-components";
import {
  App,
  Alert,
  Avatar,
  Button,
  ConfigProvider,
  Dropdown,
  Modal,
  Result,
  Space,
  Spin,
  Tag,
  Tooltip,
} from "antd";
import zhCN from "antd/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import {
  AppstoreOutlined,
  AuditOutlined,
  BarChartOutlined,
  FileTextOutlined,
  PlusOutlined,
  RobotOutlined,
  SendOutlined,
  SettingOutlined,
  SwapOutlined,
  DownOutlined,
  QuestionCircleOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Desk, useModel, go, people, editable } from "./desk";
import Workplace from "./pages/dashboard/workplace";
import BasicList from "./pages/list/basic-list";
import Policies from "./pages/list/card-list";
import Chat from "./pages/chatbot";
import Create from "./pages/Create";
import Detail from "./pages/profile/advanced";
import Success from "./pages/result/success";
import Fail from "./pages/result/fail";
import { Reports, Operations } from "./pages/Tools";
import Preferences from "./pages/Preferences";
import Evaluation from "./pages/Evaluation";
import "./global.css";
import "./shell.css";
dayjs.locale("zh-cn");
import { startup, useQuery, adapt, type Person } from "./desk";
import { api, setIdentity } from "./api/client";

type NavChild = { key: string; label: string; path: string; icon: ReactNode };
type NavEntry = {
  key: string;
  label: string;
  short: string;
  icon: ReactNode;
  path: string;
  badge?: number;
  badgeText?: string;
  children?: NavChild[];
};

function activeTop(path: string) {
  const area = path.split("/")[1] || "home";
  return ["home", "trips", "approvals", "ask", "reports", "system"].includes(
    area,
  )
    ? area
    : "";
}

function Boot() {
  const q = useQuery("startup", startup);
  return q.data ? (
    <Shell {...q.data} />
  ) : q.error ? (
    <Result
      status="error"
      title={q.error}
      extra={<Button onClick={q.refresh}>重新连接</Button>}
    />
  ) : (
    <Spin fullscreen />
  );
}

function Shell({ user, health }: { user: Person; health: any }) {
  const [path, setPath] = useState(location.hash.slice(1) || "/home");
  const desk = useModel(user, path, health);
  const { who, admin, manager, pending, visible } = desk;
  const [help, setHelp] = useState(false);
  const [pop, setPop] = useState<string | null>(null);
  useEffect(() => {
    function update() {
      setPath(location.hash.slice(1) || "/home");
      setPop(null);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const [_, area, action, id] = path.split("/");
  const detail = useQuery(id ? path : "", async () => {
    const p = "/trips/" + encodeURIComponent(id);
    const [r, a] = await Promise.all([api.get(p), api.get(p + "/audit")]);
    return adapt(r, a.events);
  });
  const trip = detail.data;
  useEffect(() => {
    if (!trip || !["校验中", "规划中"].includes(trip.status)) return;
    let count = 0;
    const timer = setInterval(() => {
      detail.refresh();
      if (++count >= 8) clearInterval(timer);
    }, 1500);
    return () => clearInterval(timer);
  }, [path, trip?.status]);

  const list = area === "approvals" ? "/approvals" : "/trips/list";
  const tripsAttention = visible.filter((t) =>
    admin ? t.status === "待交付" : t.status === "退回修改",
  ).length;
  const nav: NavEntry[] = [
    {
      key: "home",
      label: "工作台",
      short: "工作台",
      icon: <AppstoreOutlined />,
      path: "/home",
    },
    {
      key: "trips",
      label: "差旅管理",
      short: "差旅",
      icon: <SendOutlined />,
      path: "/trips/list",
      ...(tripsAttention
        ? {
            badge: tripsAttention,
            badgeText: admin
              ? `${tripsAttention} 件待交付`
              : `${tripsAttention} 件待修改`,
          }
        : {}),
      ...(admin
        ? {}
        : {
            children: [
              {
                key: "create",
                label: "新建差旅",
                path: "/trips/new",
                icon: <PlusOutlined />,
              },
              {
                key: "trips",
                label: "差旅列表",
                path: "/trips/list",
                icon: <SendOutlined />,
              },
            ],
          }),
    },
    ...(manager
      ? [
          {
            key: "approvals",
            label: "审批中心",
            short: "审批",
            icon: <AuditOutlined />,
            path: "/approvals",
            ...(pending.length
              ? {
                  badge: pending.length,
                  badgeText: `${pending.length} 件待审批`,
                }
              : {}),
          },
        ]
      : []),
    {
      key: "ask",
      label: "AI 制度助手",
      short: "AI 助手",
      icon: <RobotOutlined />,
      path: "/ask",
    },
    ...(manager || admin
      ? [
          {
            key: "reports",
            label: "报表分析",
            short: "报表",
            icon: <BarChartOutlined />,
            path: "/reports",
          },
        ]
      : []),
    ...(admin
      ? [
          {
            key: "system",
            label: "系统管理",
            short: "系统",
            icon: <SettingOutlined />,
            path: "/system/policies",
            children: [
              {
                key: "policies",
                label: "制度管理",
                path: "/system/policies",
                icon: <FileTextOutlined />,
              },
              {
                key: "evaluation",
                label: "评测题管理",
                path: "/system/evaluation",
                icon: <BarChartOutlined />,
              },
              {
                key: "ops",
                label: "系统运维",
                path: "/system/ops",
                icon: <SettingOutlined />,
              },
            ],
          },
        ]
      : []),
  ];
  const top = activeTop(path);
  const popEntry = nav.find((n) => n.key === pop && n.children);
  function renderPage() {
    if (id && detail.error)
      return (
        <Result
          status="error"
          title={detail.error}
          extra={<Button onClick={detail.refresh}>重试</Button>}
        />
      );
    if ((id && !trip) || (desk.loading && !id)) return <Spin size="large" />;
    if (area === "home") return <Workplace />;
    if (area === "ask") return <Chat />;
    if (area === "reports" && (manager || admin)) return <Reports />;
    if (area === "prefs" && !admin) return <Preferences />;
    if (area === "system" && admin)
      return action === "ops" ? <Operations /> : action === "evaluation" ? <Evaluation /> : <Policies />;
    if (area === "trips" || (area === "approvals" && manager)) {
      if (
        action === "new" &&
        !admin &&
        (!id || (trip && trip.owner === who && editable(trip)))
      )
        return <Create initial={trip} />;
      if (!id) return <BasicList approvals={area === "approvals"} />;
      if (trip && (area === "trips" || manager)) {
        if (action === "result")
          return [
            "已交付",
            "已批准",
            "自动通过",
            "待审批",
            "待交付",
            "校验中",
            "规划中",
          ].includes(trip.status) ? (
            <Success t={trip} list={list} />
          ) : (
            <Fail t={trip} list={list} />
          );
        return (
          <Detail t={trip} list={list} itinerary={action === "itinerary"} />
        );
      }
    }
    return (
      <PageContainer>
        <Result
          status="403"
          title="当前身份无法查看此页面"
          extra={<Button onClick={() => go("/home")}>返回工作台</Button>}
        />
      </PageContainer>
    );
  }
  function change(key: string) {
    if (key === "prefs") go("/prefs");
    else {
      setIdentity(key);
      localStorage.setItem("desk.user", key);
      history.replaceState(null, "", "#/home");
      location.reload();
    }
  }
  function openTop(item: NavEntry, mobile: boolean) {
    if (mobile && item.children) {
      setPop(pop === item.key ? null : item.key);
      return;
    }
    setPop(null);
    go(item.path);
  }
  return (
    <Desk.Provider value={desk}>
      <div className="app-shell">
        <header className="app-header">
          <div
            className="desk-brand"
            role="button"
            tabIndex={0}
            aria-label="返回工作台"
            onClick={() => go("/home")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") go("/home");
            }}
          >
            <img src="/logo.svg" alt="" />
            <span>差旅合规工作台</span>
          </div>
          <nav className="a-nav" aria-label="主导航">
            {nav.map((item) => {
              const button = <button
                key={item.key}
                type="button"
                className={"a-nav-item" + (item.key === top ? " active" : "")}
                aria-label={item.label}
                aria-current={item.key === top ? "page" : undefined}
                title={
                  item.badgeText
                    ? item.label + " · " + item.badgeText
                    : item.label
                }
                onClick={item.children ? undefined : () => openTop(item, false)}
              >
                <span className="a-nav-core">
                  <span className="a-nav-ico">
                    {item.icon}
                    {item.badge ? (
                      <span className="nav-badge">{item.badge}</span>
                    ) : null}
                  </span>
                  <span className="a-nav-label">{item.label}</span>
                  {item.children ? (
                    <DownOutlined className="a-caret" />
                  ) : null}
                </span>
                <span className="a-route">
                  <span className="a-plane">
                    <SendOutlined />
                  </span>
                </span>
              </button>;
              return item.children ? <Dropdown key={item.key} trigger={["click"]} menu={{
                items: item.children.map((child) => ({key: child.path, label: child.label, icon: child.icon})),
                onClick: ({key}) => go(key),
              }}>{button}</Dropdown> : button;
            })}
          </nav>
          <div className="header-right">
            <Tag
              className="session-pill"
              style={{ lineHeight: "22px" }}
              color="blue"
              variant="filled"
            >
              {health.demo_today} · {health.llm_mode}
            </Tag>
            <Tooltip title="演示说明">
              <Button
                type="text"
                aria-label="演示说明"
                icon={<QuestionCircleOutlined />}
                onClick={() => setHelp(true)}
              />
            </Tooltip>
            <Dropdown
              trigger={["click"]}
              menu={{
                selectedKeys: [String(who)],
                onClick: ({ key }) => change(key),
                items: [
                  {
                    key: "roles",
                    label: (
                      <Space>
                        <SwapOutlined />
                        切换演示身份
                      </Space>
                    ),
                    type: "group",
                    children: Object.values(people).map((p) => ({
                      key: p.id,
                      label: p.name + " · " + p.role + " · " + p.dept,
                    })),
                  },
                  ...(admin
                    ? []
                    : [
                        {
                          key: "prefs",
                          icon: <UserOutlined />,
                          label: "出行偏好",
                        },
                      ]),
                ],
              }}
            >
              <button
                type="button"
                className="user-menu"
                aria-label="切换身份"
              >
                <Avatar
                  size={28}
                  src="/avatar.svg"
                  style={{ background: "#e6f4ff", flex: "none" }}
                />
                <span className="user-name">
                  {user.name} · {user.role}
                  <DownOutlined className="user-caret" />
                </span>
              </button>
            </Dropdown>
          </div>
        </header>
        <main className="app-main">
          {desk.error && (
            <Alert
              type="error"
              title={desk.error}
              action={<Button onClick={desk.refresh}>重试</Button>}
              style={{ marginBottom: 16 }}
            />
          )}
          <div key={path}>{renderPage()}</div>
        </main>
        <nav className="b-dock" aria-label="底部导航">
          {nav.map((item) => (
            <button
              key={item.key}
              type="button"
              className={"b-dock-item" + (item.key === top ? " active" : "")}
              aria-label={item.label}
              aria-haspopup={item.children ? "true" : undefined}
              aria-expanded={item.children ? pop === item.key : undefined}
              onClick={() => openTop(item, true)}
            >
              <span className="b-dock-ico">
                {item.icon}
                {item.badge ? (
                  <span className="nav-badge">{item.badge}</span>
                ) : null}
              </span>
              <span>{item.short}</span>
            </button>
          ))}
        </nav>
        <div
          className={"b-pop-scrim" + (pop ? " open" : "")}
          aria-hidden="true"
          onClick={() => setPop(null)}
        />
        <div
          className={"b-pop" + (pop ? " open" : "")}
          role="menu"
          aria-label={popEntry ? popEntry.label : undefined}
        >
          {popEntry && (
            <>
              <div className="b-pop-title">{popEntry.label}</div>
              {popEntry.children!.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="menuitem"
                  className={
                    "b-pop-item" + (c.path === path ? " active" : "")
                  }
                  onClick={() => {
                    setPop(null);
                    go(c.path);
                  }}
                >
                  {c.icon}
                  <span>{c.label}</span>
                </button>
              ))}
            </>
          )}
        </div>
        <Modal
          title="演示说明"
          open={help}
          onCancel={() => setHelp(false)}
          footer={null}
        >
          <p>
            当前身份由后端演示账号提供。申请、制度和审批保存在服务端。审批通过后，以实际交付状态为准。
          </p>
        </Modal>
      </div>
    </Desk.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <ConfigProvider
    locale={zhCN}
    variant="filled"
    theme={{
      token: {
        colorPrimary: "#1677ff",
        fontFamily: '"Segoe UI","Microsoft YaHei",sans-serif',
      },
    }}
  >
    <App>
      <Boot />
    </App>
  </ConfigProvider>,
);

