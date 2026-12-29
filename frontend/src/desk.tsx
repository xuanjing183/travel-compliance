import { createContext, useContext, useState } from "react";
import { Avatar, Tag } from "antd";
import {
  SendOutlined,
  CarOutlined,
  ShopOutlined,
  EnvironmentOutlined,
  GlobalOutlined,
  ApartmentOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

import { useEffect } from "react";
import { api, errorText, setIdentity } from "./api/client";
export type Person = {
  id: string;
  name: string;
  role: string;
  dept: string;
  city: string;
  manager_id: string;
};
export const people: Record<string, Person> = {};
const labels: Record<string, State> = {
  COLLECTING: "待补充",
  POLICY_BLOCKED: "校验阻断",
  VALIDATING: "校验中",
  PLANNING: "规划中",
  PENDING_APPROVAL: "待审批",
  APPROVED: "已批准",
  AUTO_APPROVED: "自动通过",
  DELIVERY_PENDING: "待交付",
  DELIVERED: "已交付",
  REJECTED: "已驳回",
};
export const states = {
  待审批: "processing",
  待补充: "gold",
  已交付: "success",
  校验阻断: "error",
  已驳回: "red",
  退回修改: "warning",
  待交付: "cyan",
  已批准: "green",
  自动通过: "green",
  校验中: "blue",
  规划中: "blue",
  已失效: "default",
  未知: "default",
};
export type State = keyof typeof states;
export type Trip = {
  id: string;
  owner: string;
  revision: number;
  raw: any;
  amount: number | null;
  known: number | null;
  approvalId?: string;
  from: string;
  to: string;
  purpose: string;
  start: string;
  end: string;
  budget: number;
  transport: number | null;
  hotel: number | null;
  meal: number | null;
  status: State;
  comment: string;
  version: string;
  logs: string[];
  icon: number;
  auto?: boolean;
};
export const editable = (t: Trip) =>
  ["待补充", "退回修改", "校验阻断"].includes(t.status);
export const total = (t: Trip) => t.amount;
export const money = (n?: number | null) =>
  n == null
    ? "—"
    : "¥" + n.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
export const amount = (t: Trip) =>
  t.amount == null && t.known != null
    ? "已知小计 " + money(t.known)
    : money(t.amount);
export const route = (t: Trip) => (t.from || "待定") + " → " + (t.to || "待定");
export const period = (t: Trip) =>
  t.start && t.end
    ? t.start.slice(5).replace("-", ".") +
      " – " +
      t.end.slice(5).replace("-", ".")
    : "日期待确认";
export const go = (p: string) => {
  location.hash = p;
};
export const date = (offset: number) =>
  dayjs().add(offset, "day").format("YYYY-MM-DD");
export const nights = (t: Trip) =>
  Math.max(dayjs(t.end).diff(t.start, "day"), 0);
export const describe = (v: any): string =>
  typeof v === "string"
    ? v
    : v?.message || v?.reason || v?.description || JSON.stringify(v);
export const reasons = (t: Trip): string[] =>
  (t.raw.approval_reasons || []).map(describe);
const icons = [
  SendOutlined,
  CarOutlined,
  ShopOutlined,
  EnvironmentOutlined,
  GlobalOutlined,
  ApartmentOutlined,
];
export const colors = [
  "#1677ff",
  "#13b7a6",
  "#7359dc",
  "#ff9331",
  "#009bd9",
  "#f36379",
];
export function TripIcon({ t, big = false }: { t: Trip; big?: boolean }) {
  const Icon = icons[t.icon];
  return (
    <Avatar
      size={big ? 48 : 25}
      shape={big ? "square" : "circle"}
      style={{ background: colors[t.icon], fontSize: big ? 24 : 15 }}
      icon={<Icon />}
    />
  );
}
export function Status({ t }: { t: Trip }) {
  return <Tag color={states[t.status]}>{t.status}</Tag>;
}

export type Policy = {
  version: string;
  status: string;
  effective: string;
  counts: Record<string, number>;
};
export function adapt(r: any, events: any[] = []): Trip {
  const a = r.slots || r,
    c = r.cost_breakdown || r,
    last = events.filter((e) => e.type === "decision_recorded").at(-1)?.payload;
  const returned =
    r.status === "COLLECTING" && last?.decision === "request_changes";
  return {
    raw: { ...r, events },
    revision: r.revision,
    id: r.id,
    owner: r.employee_id,
    from: a.origin,
    to: a.destination,
    purpose: a.purpose || "",
    start: a.start_date,
    end: a.end_date,
    budget: a.declared_budget_fen == null ? NaN : a.declared_budget_fen / 100,
    amount: c.total_fen == null ? null : c.total_fen / 100,
    known: c.known_subtotal_fen == null ? null : c.known_subtotal_fen / 100,
    transport: c.transport_fen == null ? null : c.transport_fen / 100,
    hotel: c.hotel_fen == null ? null : c.hotel_fen / 100,
    meal: c.meal_fen == null ? null : c.meal_fen / 100,
    status: returned ? "退回修改" : labels[r.status] || "未知",
    auto: r.status === "AUTO_APPROVED",
    version: r.policy_version || "未绑定",
    icon: r.id.charCodeAt(0) % 6,
    comment:
      r.blocks?.map(describe).join("，") ||
      r.current_approval?.comment ||
      (returned ? last.comment : "") ||
      (r.delivery?.error && describe(r.delivery.error)) ||
      "",
    logs: [
      dayjs(r.updated_at).format("YYYY-MM-DD HH:mm") + " · " + labels[r.status],
    ],
  };
}
export function useQuery<T>(key: string, load: () => Promise<T>) {
  const [n, retry] = useState(0);
  const [result, set] = useState<{ key: string; data?: T; error?: string }>({
    key: "",
  });
  useEffect(() => {
    let live = true;
    if (key)
      load()
        .then((data) => {
          if (live) set({ key, data });
        })
        .catch((e) => {
          if (live) set({ key, error: errorText(e) });
        });
    return () => {
      live = false;
    };
  }, [key, n]);
  return {
    ...(result.key === key ? result : {}),
    refresh: () => retry((i) => i + 1),
  };
}
export async function startup() {
  const [health, { users }] = await Promise.all([
    api.get("/health"),
    api.get("/users"),
  ]);
  if (health.db !== "ok" || health.status !== "ok" || !users.length)
    throw Error("服务或账号目录不可用");
  for (const u of users)
    people[u.id] = {
      id: u.id,
      name: u.name,
      dept: u.department,
      city: u.home_city,
      manager_id: u.manager_id,
      role:
        u.role === "admin"
          ? "管理员"
          : u.role === "manager"
            ? "直属经理"
            : "员工",
    };
  const user =
    people[localStorage.getItem("desk.user") || ""] ||
    Object.values(people).find((u) => u.role === "员工");
  if (!user) throw Error("无可用员工账号");
  setIdentity(user.id);
  return { user, health };
}
export function useModel(user: Person, path: string, health: any) {
  const who = user.id,
    admin = user.role === "管理员",
    manager = user.role === "直属经理";
  const scopes = admin ? ["all"] : manager ? ["mine", "reports"] : ["mine"];
  const rows = useQuery(path, async () => {
    const data = await Promise.all(
      scopes.map((scope) => api.get("/trips?scope=" + scope)),
    );
    return [
      ...new Map<string, Trip>(
        data.flatMap((d) => d.trips.map((r: any) => [r.id, adapt(r)])),
      ).values(),
    ].sort((a, b) => b.raw.updated_at.localeCompare(a.raw.updated_at));
  });
  const policies = useQuery<Policy[]>(path, async () =>
    (await api.get("/policies")).policies.map((p: any) => ({
      version: p.version,
      status:
        p.status === "published"
          ? "已发布"
          : p.status === "draft"
            ? "草稿"
            : "已归档",
      effective: p.effective_date,
      counts: p.rule_counts,
    })),
  );
  const inbox = useQuery(manager ? path : "", () =>
    api.get("/approvals?tab=pending"),
  );
  const visible = rows.data || [],
    versions = policies.data || [],
    pending = visible.filter((t) =>
      inbox.data?.approvals.some(
        (a: any) => a.trip_id === t.id && a.revision === t.revision,
      ),
    );
  return {
    user,
    who,
    admin,
    manager,
    health,
    visible,
    versions,
    pending,
    summary: inbox.data?.summary,
    published: versions.find((p) => p.status === "已发布")?.version || "",
    refresh: () => {
      rows.refresh();
      policies.refresh();
      inbox.refresh();
    },
    loading:
      (!rows.data && !rows.error) ||
      (!policies.data && !policies.error) ||
      (manager && !inbox.data && !inbox.error),
    error: rows.error || policies.error || inbox.error,
  };
}
export const Desk = createContext<ReturnType<typeof useModel>>(null!);
export const useDesk = () => useContext(Desk);
