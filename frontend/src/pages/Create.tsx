import { PageContainer } from "@ant-design/pro-components";
import { Sender, Bubble, XProvider } from "@ant-design/x";
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Upload,
  Typography,
} from "antd";
import { PaperClipOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useState, useRef } from "react";
import { api, key, errorText, ApiError } from "../api/client";
import { go, useDesk, type Trip } from "../desk";
import { Checkbox } from "antd";
const fields = {
  from: "origin",
  to: "destination",
  start: "start_date",
  end: "end_date",
  purpose: "purpose",
  budget: "declared_budget_fen",
  meeting_address: "meeting_address",
};
function values(s: any) {
  return {
    from: s.origin,
    to: s.destination,
    purpose: s.purpose,
    meeting_address: s.meeting_address,
    budget: s.declared_budget_fen == null ? null : s.declared_budget_fen / 100,
    start: s.start_date ? dayjs(s.start_date) : null,
    end: s.end_date ? dayjs(s.end_date) : null,
    early: s.preferences?.avoid_early_departure,
    notes: s.preferences?.notes,
  };
}
export default function Create({ initial }: { initial?: Trip }) {
  const { user, health } = useDesk(),
    [form] = Form.useForm(),
    { message } = App.useApp();
  const [log, setLog] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [invite, setInvite] = useState<any>(),
    [progress, setProgress] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const current = useRef(initial?.raw),
    lock = useRef(false),
    keys = useRef(new Map<string, string>());
  const city = user.city === "上海" ? "北京" : "上海",
    date = (n: number) =>
      dayjs(health.demo_today).add(n, "day").format("YYYY-MM-DD");
  const example =
    "从" +
    user.city +
    "去" +
    city +
    "参加供应商大会，预算4000元，" +
    date(8) +
    " 至 " +
    date(10);
  function update(r: any) {
    current.current = r;
    form.setFieldsValue(values(r.slots));
  }
  async function run(action: string, text = "", file?: File) {
    if (lock.current || uncertain) return;
    lock.current = true;
    setBusy(true);
    setProgress("");
    const here = location.hash;
    try {
      let r = current.current;
      const v = form.getFieldsValue(),
        slots: any = {};
      for (const [k, f] of Object.entries(fields)) {
        let x = v[k];
        if (k === "start" || k === "end") x = x?.format("YYYY-MM-DD");
        if (k === "budget" && x != null) {
          const [i, d = ""] = String(x).split(".");
          x = Number(i + d.padEnd(2, "0"));
        }
        if (typeof x === "string") x = x.trim() || null;
        if ((x ?? null) !== (r?.slots[f] ?? null)) slots[f] = x ?? null;
      }
      if (
        (v.early ?? false) !==
          (r?.slots.preferences?.avoid_early_departure ?? false) ||
        (v.notes || "") !== (r?.slots.preferences?.notes || "")
      )
        slots.preferences =
          v.early || v.notes
            ? { avoid_early_departure: !!v.early, notes: v.notes || "" }
            : null;
      const first = !r;
      if (first) {
        const result = await api.post("/trips", text ? { text } : {});
        r = current.current = result.trip;
        if (location.hash !== here) return;
        history.replaceState(null, "", "#/trips/new/" + r.id);
        if (text) {
          setLog([
            text,
            result.assistant?.error?.message ||
              result.assistant?.text ||
              "请核对申请",
          ]);
          if (!form.isFieldTouched("from") && r.slots.origin)
            delete slots.origin;
        }
      }
      const path = "/trips/" + r.id;
      if (Object.keys(slots).length)
        r = current.current = await api.patch(path + "/slots", {
          expected_revision: r.revision,
          slots,
        });
      update(r);
      if (action === "draft") {
        if (location.hash.endsWith(r.id)) go("/trips/list");
        return;
      }
      if (action === "upload") {
        const data = new FormData();
        data.append("file", file!);
        const upload = await api.post("/uploads", data);
        setInvite(
          await api.post(path + "/image-extractions", { upload_id: upload.id }),
        );
        return;
      }
      if (action === "confirm") {
        update(
          await api.post(
            path + "/image-extractions/" + invite.id + "/confirm",
            { expected_revision: r.revision, fields: invite.fields },
          ),
        );
        setInvite(null);
        return;
      }
      if (first && text) return;
      const body = { expected_revision: r.revision, ...(text ? { text } : {}) },
        intent = action + JSON.stringify(body);
      if (!keys.current.has(intent)) keys.current.set(intent, key());
      let reply = "",
        terminal;
      try {
        terminal = await api.stream(
          path + "/" + action,
          body,
          keys.current.get(intent)!,
          (e) => {
            if (e.type === "token") reply += e.payload.text;
            if (e.type === "status" || e.type === "trip_status")
              setProgress(e.payload.message || e.payload.status || "处理中");
          },
        );
      } finally {
        let latest = await api.get(path);
        for (
          let n = 0;
          n < 5 &&
          ["VALIDATING", "PLANNING"].includes(latest.status) &&
          location.hash.endsWith(r.id);
          n++
        ) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          latest = await api.get(path);
        }
        update(latest);
      }
      if (terminal.type === "error")
        throw Error(
          terminal.payload?.message ||
            terminal.payload?.error?.message ||
            "处理失败，请核对申请",
        );
      keys.current.delete(intent);
      if (text) setLog((prev) => [...prev, text, reply || "请核对申请"]);
      else if (location.hash.endsWith(r.id)) go("/trips/result/" + r.id);
    } catch (e) {
      if (!current.current && (!(e instanceof ApiError) || e.status >= 500))
        setUncertain(true);
      if (e instanceof ApiError && e.status === 422) {
        const issues = e.details?.invalid_fields || e.details?.errors || [];
        for (const issue of issues) {
          const name = Object.entries(fields).find(
            ([, field]) => field === (issue.field || issue.loc?.at(-1)),
          )?.[0];
          if (name)
            form.setFields([
              { name, errors: [issue.message || issue.msg || e.message] },
            ]);
        }
      }
      if (e instanceof ApiError && e.status === 409 && current.current) {
        const latest = await api
          .get("/trips/" + current.current.id)
          .catch(() => null);
        if (
          latest &&
          window.confirm(
            "申请已更新。载入最新版本将替换当前输入，取消可保留输入。",
          )
        )
          location.reload();
      }
      message.error(errorText(e));
    } finally {
      setBusy(false);
      lock.current = false;
      setProgress("");
    }
  }
  const send = (s: string) => {
    if (s.trim()) void run("messages", s.trim());
  };
  const required = [{ required: true, message: "请补充此项" }];
  return (
    <PageContainer
      title={initial ? "修改差旅申请" : "新建差旅"}
      breadcrumb={{
        items: [
          { title: "差旅管理", href: "#/trips/list" },
          { title: "填写申请" },
        ],
      }}
    >
      {uncertain && (
        <Alert
          type="warning"
          title="建单结果未知，请先核对差旅列表，避免重复创建。"
          action={<Button onClick={() => go("/trips/list")}>查看列表</Button>}
        />
      )}
      {initial?.comment && (
        <Alert
          type="warning"
          showIcon
          title={initial.comment}
          style={{ marginBottom: 20 }}
        />
      )}
      <div className="two-col create-panels">
        <Card
          variant="borderless"
          title="AI 差旅助手"
          extra={
            <Upload
              disabled={busy || uncertain}
              accept="image/png,image/jpeg"
              showUploadList={false}
              beforeUpload={(f) => {
                void run("upload", "", f);
                return false;
              }}
            >
              <Button type="text" icon={<PaperClipOutlined />}>
                上传邀请函
              </Button>
            </Upload>
          }
        >
          <XProvider>
            <div
              style={{
                minHeight: 260,
                display: "grid",
                alignContent: "center",
                gap: 16,
              }}
            >
              {log.length ? (
                <Bubble.List
                  items={log.map((content, i) => ({
                    key: i,
                    content,
                    role: i % 2 ? "ai" : "user",
                  }))}
                  role={{
                    user: { placement: "end" },
                    ai: { avatar: <Avatar src="/avatar.svg" /> },
                  }}
                  style={{ maxHeight: 330, overflow: "auto" }}
                />
              ) : (
                <div style={{ textAlign: "center" }}>
                  <Avatar size={64} src="/avatar.svg" />
                  <Typography.Title level={3}>
                    这次想去哪里出差？
                  </Typography.Title>
                  <Typography.Text type="secondary">
                    告诉我城市、日期、事由和预算，我来帮你填写申请。
                  </Typography.Text>
                </div>
              )}
            </div>
            <Sender
              key={log.length}
              disabled={busy || uncertain}
              onSubmit={send}
              placeholder="描述行程，按 Enter 发送…"
              autoSize={{ minRows: 4, maxRows: 6 }}
            />
            <Button
              type="link"
              style={{ paddingLeft: 0 }}
              onClick={() => send(example)}
            >
              试填示例 · {city}供应商大会
            </Button>
          </XProvider>
        </Card>
        <Card title="核对申请信息" variant="borderless">
          <Form
            layout="vertical"
            form={form}
            disabled={busy || uncertain}
            initialValues={
              initial ? values(initial.raw.slots) : { from: user.city }
            }
            onFinish={() => run("submit")}
          >
            <div className="field-grid">
              {[
                ["from", "出发城市"],
                ["to", "目的城市"],
              ].map(([name, label]) => (
                <Form.Item
                  key={name}
                  label={label}
                  name={name}
                  rules={[
                    { required: true, whitespace: true, message: "请填写城市" },
                  ]}
                >
                  <Input placeholder="请输入城市" />
                </Form.Item>
              ))}
              {["start", "end"].map((k, i) => (
                <Form.Item
                  key={k}
                  label={i ? "返回日期" : "出发日期"}
                  name={k}
                  rules={required}
                >
                  <DatePicker style={{ width: "100%" }} />
                </Form.Item>
              ))}
            </div>
            <Form.Item
              label="出差事由"
              name="purpose"
              rules={[
                { required: true, whitespace: true, message: "请填写事由" },
              ]}
            >
              <Input placeholder="如供应商大会" />
            </Form.Item>
            <Form.Item label="申报预算" name="budget" rules={required}>
              <InputNumber
                prefix="¥"
                min={1}
                precision={2}
                style={{ width: "100%" }}
                placeholder="请输入预算"
              />
            </Form.Item>
            <Form.Item name="meeting_address" label="会议地址">
              <Input />
            </Form.Item>
            <Form.Item name="early" valuePropName="checked">
              <Checkbox>本次回避早班</Checkbox>
            </Form.Item>
            <Form.Item name="notes" label="本次偏好">
              <Input maxLength={200} />
            </Form.Item>
            {progress}
            <Space wrap>
              <Button type="primary" htmlType="submit">
                提交校验
              </Button>
              <Button onClick={() => run("draft")}>保存草稿</Button>
            </Space>
          </Form>
        </Card>
      </div>
      <Modal
        open={!!invite}
        title="确认邀请函"
        okText="填入表单"
        confirmLoading={busy}
        onCancel={() => setInvite(null)}
        onOk={() => run("confirm")}
      >
        {Object.entries({
          destination: "目的城市",
          start_date: "出发日期",
          end_date: "返回日期",
          purpose: "事由",
          meeting_address: "会议地址",
        }).map(([k, label]) => (
          <label key={k}>
            {label}
            <Input
              value={invite?.fields[k] || ""}
              onChange={(e) =>
                setInvite({
                  ...invite,
                  fields: { ...invite.fields, [k]: e.target.value || null },
                })
              }
            />
          </label>
        ))}
      </Modal>
    </PageContainer>
  );
}
