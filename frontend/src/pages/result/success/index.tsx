import { GridContent } from "@ant-design/pro-components";
import { Button, Card, Descriptions, Result } from "antd";
import { Progress } from "../../profile/advanced";
import {
  type Trip,
  route,
  people,
  go,
  amount,
  money,
  total,
} from "../../../desk";
import useStyles from "./index.style";
export default function Success({ t, list }: { t: Trip; list: string }) {
  const { styles } = useStyles();
  const done = t.status === "已交付" && !!t.raw.delivery.itinerary_url,
    waiting = t.status === "待交付",
    base = list === "/approvals" ? list : "/trips";
  return (
    <GridContent>
      <Card variant="borderless">
        <Result
          status={waiting ? "warning" : "success"}
          title={
            done
              ? "行程单已生成"
              : t.status === "待审批"
                ? "申请已提交"
                : t.status
          }
          subTitle={
            done
              ? "可查看对应版本行程单。"
              : waiting
                ? t.comment || "交付尚未完成"
                : t.status === "待审批"
                  ? "等待直属经理审批"
                  : ["已批准", "自动通过"].includes(t.status)
                    ? "尚未交付，暂无行程单。"
                    : "请刷新查看最新进度"
          }
          extra={
            <>
              <Button type="primary" onClick={() => go(list)}>
                返回列表
              </Button>
              <Button onClick={() => go(base + "/detail/" + t.id)}>
                查看申请
              </Button>
              {done && (
                <Button onClick={() => go(base + "/itinerary/" + t.id)}>
                  查看行程单
                </Button>
              )}
            </>
          }
        >
          <Descriptions
            title={route(t) + " · " + t.purpose}
            items={[
              { label: "申请编号", children: t.id },
              { label: "申请人", children: people[t.owner].name },
              { label: "方案总额", children: amount(t) },
            ]}
          />
          <br />
          <div className={styles.title}>
            <Progress t={t} dot />
          </div>
        </Result>
      </Card>
    </GridContent>
  );
}
