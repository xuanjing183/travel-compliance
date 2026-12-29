import { useEffect, useRef, useState } from "react";
import { PageContainer } from "@ant-design/pro-components";
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Space,
  Spin,
} from "antd";
import { useDesk } from "../desk";
import { api, errorText } from "../api/client";

export default function Preferences() {
  const { user } = useDesk();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [id, setId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const mounted = useRef(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    mounted.current = true;
    let live = true;
    setLoading(true);
    setError("");
    setId("");
    (async () => {
      const selected = user;
      const result = await api.get(
        `/users/${encodeURIComponent(selected.id)}/preferences`,
      );
      if (!live) return;
      setId(selected.id);
      form.setFieldsValue({
        avoid_early_departure: false,
        notes: "",
        ...result.preferences,
      });
    })()
      .catch((e) => {
        if (live) setError(errorText(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
      mounted.current = false;
    };
  }, [user.id, retry, form]);
  async function save(clear = false) {
    if (lock.current || !id) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const values = form.getFieldsValue();
      const path = `/users/${encodeURIComponent(id)}/preferences`;
      if (clear) await api.del(path);
      else await api.put(path, values);
      const result = await api.get(path);
      if (!mounted.current) return;
      form.setFieldsValue({
        avoid_early_departure: false,
        notes: "",
        ...result.preferences,
      });
      message.success(clear ? "已清空并从后端核实" : "已保存并从后端核实");
    } catch (e) {
      if (mounted.current) setError(errorText(e));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <PageContainer title="出行偏好">
      <Card variant="borderless" title="个人设置">
        {error && (
          <Alert
            showIcon
            type="error"
            title={error}
            action={
              <Button onClick={() => setRetry((n) => n + 1)}>重新加载</Button>
            }
            style={{ marginBottom: 20 }}
          />
        )}
        <Spin spinning={loading}>
          <Form
            form={form}
            layout="vertical"
            style={{ maxWidth: 500 }}
            onFinish={() => save()}
            disabled={loading || busy || !id}
          >
            <Form.Item name="avoid_early_departure" valuePropName="checked">
              <Checkbox>回避早班（08:00 前出发）</Checkbox>
            </Form.Item>
            <Form.Item
              label="备注"
              name="notes"
              rules={[{ max: 200, message: "备注最多 200 字" }]}
            >
              <Input.TextArea placeholder="例如靠窗座位" maxLength={200} />
            </Form.Item>
            <p style={{ color: "#888" }}>
              偏好保存至后端，在下次提交时使用；已提交申请保留原偏好快照。
            </p>
            <Space>
              <Button type="primary" htmlType="submit" loading={busy}>
                保存
              </Button>
              <Button onClick={() => save(true)}>清空偏好</Button>
            </Space>
          </Form>
        </Spin>
      </Card>
    </PageContainer>
  );
}
