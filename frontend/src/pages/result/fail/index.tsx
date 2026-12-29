import { CloseCircleOutlined, RightOutlined } from "@ant-design/icons";
import { GridContent } from "@ant-design/pro-components";
import { Button, Card, Result } from "antd";
import { useDesk, type Trip, route, go, editable } from "../../../desk";
import useStyles from "./index.style";
export default function Fail({ t, list }: { t: Trip; list: string }) {
  const { styles } = useStyles();
  const { who } = useDesk();
  const edit = who === t.owner && editable(t);
  return (
    <GridContent>
      <Card variant="borderless">
        <Result
          status={t.status === "退回修改" ? "warning" : "error"}
          title={
            t.status === "校验阻断"
              ? "申请未通过校验"
              : t.status === "退回修改"
                ? "申请已退回修改"
                : t.status === "已驳回"
                  ? "申请已驳回"
                  : t.status
          }
          subTitle={
            edit
              ? "请核对并修改以下信息后，再重新提交。"
              : route(t) + " · " + t.purpose
          }
          extra={
            <Button
              type="primary"
              onClick={() => go(edit ? "/trips/new/" + t.id : list)}
            >
              {edit ? "返回修改" : "返回列表"}
            </Button>
          }
          style={{ marginTop: 48, marginBottom: 16 }}
        >
          <div className={styles.title}>
            {t.status === "校验阻断" ? "以下问题需要处理" : "审批意见"}
          </div>
          <CloseCircleOutlined
            className={styles.error_icon}
            style={{ marginRight: 8 }}
          />
          {t.comment}
          <Button type="link" onClick={() => go("/trips/detail/" + t.id)}>
            查看详情
            <RightOutlined />
          </Button>
        </Result>
      </Card>
    </GridContent>
  );
}
