import {
  PlusOutlined,
  FileTextOutlined,
  ReadOutlined,
  InfoCircleOutlined,
  HistoryOutlined,
} from "@ant-design/icons";
import { PageContainer } from "@ant-design/pro-components";
import {
  App,
  Avatar,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Form,
  Input,
  List,
  Modal,
  Space,
  Steps,
  Tag,
  Typography,
  Upload,
} from "antd";
import { useState } from "react";
import dayjs from "dayjs";
import { api, key, errorText } from "../../../api/client";
import { useDesk, useQuery, type Policy } from "../../../desk";
import useStyles from "./style.style";
export default function Policies() {
  const { styles } = useStyles();
  const { versions, refresh, published } = useDesk();
  const { message, modal } = App.useApp();
  const [upload, setUpload] = useState(false);
  const [form] = Form.useForm();
  const [selected, setSelected] = useState("");
  const selectedPolicy = versions.find((v) => v.version === selected);
  const detail = useQuery(selected, () => api.get("/policies/" + selected));
  const rules: any[] = detail.data?.rules || [];
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => new Map<string, string>());
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      message.success("已更新");
    } catch (e) {
      message.error(errorText(e));
    } finally {
      refresh();
      detail.refresh();
      setBusy(false);
    }
  }
  function read(p: Policy) {
    run(async () => {
      const d = await api.get("/policies/" + p.version);
      modal.info({
        title: p.version,
        width: 680,
        content: d.rules.map((r: any) => (
          <p key={r.id}>
            {r.clause} · {r.locator} {r.quote}
          </p>
        )),
      });
    });
  }
  function publish(p: Policy) {
    modal.confirm({
      title: "发布 " + p.version + "？",
      content: "原制度将归档。",
      onOk: () =>
        run(async () => {
          if (!keys.has(p.version)) keys.set(p.version, key());
          await api.post(
            "/policies/" + p.version + "/publish",
            undefined,
            keys.get(p.version),
          );
          setSelected("");
        }),
    });
  }
  if (selectedPolicy) {
    const p = selectedPolicy,
      draft = p.status === "草稿";
    return (
      <PageContainer
        title={"差旅管理制度 " + p.version}
        subTitle={p.status}
        onBack={() => setSelected("")}
        extra={
          <Space>
            <Button onClick={() => read(p)}>查看条款引用</Button>
            {draft && (
              <Button
                type="primary"
                disabled={
                  busy ||
                  !rules.length ||
                  rules.some((r) => r.status === "candidate")
                }
                onClick={() => publish(p)}
              >
                发布此版本
              </Button>
            )}
          </Space>
        }
      >
        <Card variant="borderless" title="审核进度">
          <Steps
            current={draft ? (rules.length ? 2 : 1) : 4}
            items={["上传制度", "抽取规则", "逐条审核", "发布制度"].map(
              (title) => ({ title }),
            )}
          />
        </Card>
        <Card
          variant="borderless"
          title={
            "已确认 " +
            rules.filter((r) => r.status === "confirmed").length +
            " / " +
            rules.length +
            " 条规则"
          }
          extra={
            draft && (
              <Button
                loading={busy}
                onClick={() => {
                  const extract = () =>
                    run(async () => {
                      await api.post("/policies/" + selected + "/extract", {
                        overwrite: !!rules.length,
                      });
                    });
                  if (rules.length)
                    modal.confirm({
                      title: "覆盖现有审核结果？",
                      onOk: extract,
                    });
                  else extract();
                }}
              >
                {rules.length ? "重新抽取" : "抽取规则"}
              </Button>
            )
          }
        >
          {detail.error}
          <List
            loading={busy}
            dataSource={rules}
            renderItem={(r) => (
              <List.Item
                extra={
                  <Space wrap>
                    {draft &&
                      ["confirmed", "rejected", "unsupported"].map(
                        (status, i) => (
                          <Button
                            key={status}
                            disabled={
                              busy ||
                              status === r.status ||
                              (status === "confirmed" &&
                                (!r.supported || r.quote_status !== "valid"))
                            }
                            onClick={() =>
                              run(async () => {
                                await api.patch(
                                  "/policies/" + selected + "/rules/" + r.id,
                                  { status },
                                );
                              })
                            }
                          >
                            {["确认", "拒绝", "不支持"][i]}
                          </Button>
                        ),
                      )}
                    {draft && (
                      <Button
                        onClick={() => {
                          let value = JSON.stringify(r.value),
                            condition = JSON.stringify(r.condition),
                            reason = "";
                          modal.confirm({
                            title: "编辑并确认规则",
                            content: (
                              <>
                                <Input
                                  aria-label="规则值 JSON"
                                  addonBefore="规则值"
                                  defaultValue={value}
                                  onChange={(e) => (value = e.target.value)}
                                />
                                <Input
                                  aria-label="适用条件 JSON"
                                  addonBefore="适用条件"
                                  defaultValue={condition}
                                  onChange={(e) => (condition = e.target.value)}
                                />
                                <Input
                                  placeholder="修改原因"
                                  onChange={(e) => (reason = e.target.value)}
                                />
                              </>
                            ),
                            onOk: () =>
                              run(async () => {
                                await api.patch(
                                  "/policies/" + selected + "/rules/" + r.id,
                                  {
                                    status: "confirmed",
                                    value: JSON.parse(value),
                                    condition: JSON.parse(condition),
                                    modification_reason: reason,
                                  },
                                );
                              }),
                          });
                        }}
                      >
                        编辑
                      </Button>
                    )}
                  </Space>
                }
              >
                <List.Item.Meta
                  title={r.clause + " · " + r.status}
                  description={
                    <>
                      {r.quote} {r.locator}{" "}
                      {r.problems
                        ?.map((x: any) => x.message || x.code)
                        .join("，")}
                    </>
                  }
                />
              </List.Item>
            )}
          />
        </Card>
      </PageContainer>
    );
  }
  const content = (
    <div className={styles.pageHeaderContent}>
      <p>
        管理差旅制度的发布版本，核对抽取的规则与原文。新上传的制度需逐条确认后才能发布。
      </p>
      <Space wrap size={24}>
        <a onClick={() => read(versions.find((p) => p.version === published)!)}>
          <ReadOutlined /> 当前制度
        </a>
        <a
          onClick={() =>
            modal.info({
              title: "上传说明",
              content: "支持 Markdown 和文本 PDF。",
            })
          }
        >
          <InfoCircleOutlined /> 上传说明
        </a>
      </Space>
    </div>
  );
  return (
    <PageContainer
      title="制度管理"
      content={content}
      extraContent={
        <div className={styles.extraImg}>
          <ReadOutlined style={{ fontSize: 84, color: "#d8e6fa" }} />
        </div>
      }
    >
      <div className={styles.cardList}>
        <List<Policy | null>
          rowKey={(p) => p?.version || "add"}
          grid={{ gutter: 16, xs: 1, sm: 2, md: 2, lg: 3, xl: 4, xxl: 4 }}
          dataSource={[null, ...versions]}
          renderItem={(p) =>
            p ? (
              <List.Item key={p.version}>
                <Card
                  hoverable
                  className={styles.card}
                  actions={[
                    <Button
                      key="detail"
                      type="link"
                      onClick={() => setSelected(p.version)}
                    >
                      {p.status === "草稿" ? "审核规则" : "查看规则"}
                    </Button>,
                    <Button key="read" type="link" onClick={() => read(p)}>
                      查看条款引用
                    </Button>,
                  ]}
                >
                  <Card.Meta
                    avatar={
                      <Avatar
                        size={48}
                        style={{
                          background:
                            p.status === "已发布"
                              ? "#1677ff"
                              : p.status === "草稿"
                                ? "#faad14"
                                : "#8c9ab4",
                        }}
                        icon={
                          p.status === "已归档" ? (
                            <HistoryOutlined />
                          ) : (
                            <FileTextOutlined />
                          )
                        }
                      />
                    }
                    title={
                      <a onClick={() => setSelected(p.version)}>
                        差旅制度 {p.version}
                      </a>
                    }
                    description={
                      <div className={styles.item}>
                        <Tag
                          color={
                            p.status === "草稿"
                              ? "gold"
                              : p.status === "已发布"
                                ? "green"
                                : "default"
                          }
                        >
                          {p.status}
                        </Tag>
                        <br />
                        生效日期 {p.effective}
                        <br />
                        已确认 {p.counts?.confirmed} 条 · 待审核{" "}
                        {p.counts?.candidate} 条
                      </div>
                    }
                  />
                </Card>
              </List.Item>
            ) : (
              <List.Item>
                <Button
                  className={styles.newButton}
                  type="dashed"
                  onClick={() => setUpload(true)}
                >
                  <PlusOutlined />
                  上传新版本
                </Button>
              </List.Item>
            )
          }
        />
      </div>
      <Modal
        title="上传新版本"
        open={upload}
        onCancel={() => setUpload(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        okText="上传草稿"
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ effective: dayjs() }}
          onFinish={(v) => {
            const version = v.version.trim();
            if (versions.some((p) => p.version === version))
              return message.error("版本号已存在");
            const body = new FormData();
            body.append("version", version);
            body.append("effective_date", v.effective.format("YYYY-MM-DD"));
            body.append("file", v.files[0].originFileObj);
            run(async () => {
              await api.post("/policies", body);
              setUpload(false);
              form.resetFields();
              setSelected(version);
            });
          }}
        >
          <Form.Item
            label="版本号"
            name="version"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input placeholder="如 v1.4" />
          </Form.Item>
          <Form.Item
            label="生效日期"
            name="effective"
            rules={[{ required: true }]}
          >
            <DatePicker />
          </Form.Item>
          <Form.Item
            label="制度文件"
            name="files"
            valuePropName="fileList"
            getValueFromEvent={(e) => e.fileList}
            rules={[{ required: true }]}
          >
            <Upload beforeUpload={() => false} accept=".md,.pdf" maxCount={1}>
              <Button>选择文件</Button>
            </Upload>
          </Form.Item>
          <Typography.Text type="secondary">
            上传后请抽取并逐条核对规则。
          </Typography.Text>
        </Form>
      </Modal>
    </PageContainer>
  );
}
