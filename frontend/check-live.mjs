import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir, appendFile } from "node:fs/promises";
const url = process.env.DESK_URL || "http://127.0.0.1:5173";
assert.equal((await (await fetch(url + "/api/health")).json()).llm_mode, "fake", "This suite requires a fake backend");
const dir = "../artifacts/integration/live";
await mkdir(dir, { recursive: true });
const b = await chromium.launch({ channel: "msedge" }),
  p = await b.newPage({ viewport: { width: 1536, height: 940 } });
p.setDefaultTimeout(5500);
const errors = [],
  seen = new Set();
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
p.on("response", (r) => {
  if (r.url().includes("/api/")) {
    seen.add(
      r.request().method() +
        " " +
        r
          .url()
          .split("/api/")[1]
          .split("?")[0]
          .replace(/[a-f0-9-]{36}/g, ":id"),
    );
    if (!r.ok()) console.log(r.status(), r.url());
  }
});
const open = async (path) => {
  await p.goto(url + "/#/" + path);
  await p.waitForURL("**/#/" + path);
};
const wait = (t) => p.getByText(t, { exact: false }).first().waitFor();
const click = (t) => p.getByText(t, { exact: true }).last().click();
const as = async (name) => {
  await p.locator(".user-menu").click();
  await p.locator(".ant-dropdown-menu-item").filter({ hasText: name }).click();
  await p.locator(".user-menu").filter({ hasText: name }).waitFor();
  await wait("最近动态");
};
const get = async (path, id = "u-zhangsan") => {
  const r = await p.request.get(url + "/api/" + path, {
    headers: { "X-Demo-User": id },
  });
  assert.ok(r.ok());
  return r.json();
};
const pass = async (label) => {
  assert.deepEqual(errors, []);
  console.log("PASS", label);
  await appendFile(
    dir + "/checks.md",
    "\n- " + new Date().toISOString() + " " + label + " 通过\n",
  );
  await p.screenshot({
    path: dir + "/" + label.split(" ")[0] + ".png",
    animations: "disabled",
  });
};
try {
  await open("home");
  await wait("近期差旅");
  await pass("A01-A02 工作台加载");
  await open("trips/list");
  await wait("申请记录");
  await pass("A03 差旅列表");
  await open("trips/new");
  await wait("试填示例");
  await p.getByText(/试填示例/).click();
  await p.waitForURL("**/#/trips/new/*");
  const id = p.url().split("/").at(-1),
    path = "trips/" + id;
  await p.locator("#to").evaluate((el) => el.value);
  await p.waitForFunction(
    () => document.querySelector("#to")?.value === "上海",
  );
  await pass("A07 首轮识别 " + id);
  await p.locator("#purpose").fill("供应商大会联调");
  await click("提交校验");
  await wait("申请已提交");
  const r = await get(path);
  assert.equal(r.status, "PENDING_APPROVAL");
  assert.equal(r.cost_breakdown.total_fen, 476000);
  assert.equal(r.approval_reasons.length, 2);
  await pass("A08+A10 提交回读 " + id);
  await click("查看申请");
  await wait("费用明细");
  await click("查看制度依据 →");
  await wait("POL-1");
  await click("操作记录");
  await wait("查看记录与引用");
  await pass("A04-A06 详情与审计");
  await as("李四");
  await open("approvals");
  await wait("去审批");
  await pass("A17 待办");
  const inbox=await get("approvals?tab=pending","u-lisi")
  assert.equal(Number(await p.locator(".queue-count").first().innerText()),inbox.summary.pending_count)
  for(const [label,tab] of [["已处理","decided"],["全部","all"]]){
    const response=p.waitForResponse(r=>r.url().includes("approvals?tab="+tab))
    await click(label);assert.equal((await response).status(),200)
  }
  await pass("A17-tab 角标与三种筛选");
  await open("approvals/detail/" + id);
  await click("通过审批");
  await p.locator(".ant-modal-footer .ant-btn-primary").click();
  await wait("尚未交付");
  assert.equal((await get(path)).status, "APPROVED");
  await pass("A14 批准未交付 " + id);
  await open("reports");
  await wait("完整方案合计");
  assert.ok(!seen.has("GET reports"));
  await as("赵六");
  await open("trips/detail/" + id);
  await wait("不存在或不可见");
  await pass("V13 非直属经理拒绝");
  await as("王五");
  await open("reports");
  await wait("近六个月费用");
  await pass("A22 管理员报表");
  for(const [label,period] of [["本周","week"],["本季度","quarter"],["本年","year"],["本月","month"]]){
    const response=p.waitForResponse(r=>r.url().includes("reports?period="+period))
    await p.locator(".ant-select").last().click()
    await p.locator(".ant-select-item-option").filter({hasText:label}).click()
    const report=await (await response).json()
    await wait(report.period_start);await wait("近六个月费用")
    assert.equal(report.period,period)
  }
  await pass("V16 报表周期切换");
  await open("system/ops");
  await wait("demo_transport");
  await pass("A30-A32 状态故障发件箱");
  await open("system/policies");
  await wait("查看规则");
  await pass("A16 制度版本");
  await as("张三");
  await open("ask");
  await wait("你好，有什么我能帮你的吗");
  const askInput = p.getByPlaceholder("给制度助手发送消息");
  await askInput.fill("上海出差住宿上限是多少？");
  await p.keyboard.press("Enter");
  await wait("500");
  await pass("A20 普通问答");
  await p.locator(".ask-page .pill").filter({ hasText: "深度思考" }).click();
  await askInput.fill("机票需要提前几天预订？");
  await p.keyboard.press("Enter");
  await wait("已深度思考");
  await wait("3 个自然日");
  await pass("A21 增强问答");
  await p.locator(".ask-page .pill").filter({ hasText: "深度思考" }).click();
  await p.locator(".ask-page .version-wrap > .pill").click();
  await p.locator(".ask-page .version-opt").filter({ hasText: "v1.0" }).click();
  await wait("你好，有什么我能帮你的吗");
  const archivedResp = p.waitForResponse(r => r.url().endsWith("/policy/ask"));
  await p.getByPlaceholder("给制度助手发送消息").fill("上海出差住宿上限是多少？");
  await p.keyboard.press("Enter");
  const archivedAnswer = await (await archivedResp).json();
  assert.equal(archivedAnswer.version, "v1.0");
  await wait("500");
  const refusal = p.waitForResponse(r => r.url().endsWith("/policy/ask"));
  await p.getByPlaceholder("给制度助手发送消息").fill("怎么种植月季花？");
  await p.keyboard.press("Enter");
  const answer = await (await refusal).json();
  assert.equal(answer.answerable, false);
  assert.equal(answer.citations.length, 0);
  await pass("V14 归档条款与拒答");
  await open("trips/new");
  await p
    .locator("input[type=file]")
    .setInputFiles(
      "../tests/fixtures/invitations/shanghai_supplier_conference.png",
    );
  await wait("确认邀请函");
  await pass("A11-A12 上传识别");
  const inviteId=p.url().split("/").at(-1)
  await p.locator(".ant-modal .ant-btn-default").click()
  await p.locator(".ant-modal").waitFor({state:"hidden"})
  assert.equal((await get("trips/"+inviteId)).slots.destination,null)
  await p.locator("input[type=file]").setInputFiles("../tests/fixtures/invitations/shanghai_supplier_conference.png")
  await wait("确认邀请函")
  await p.locator(".ant-modal input").last().fill("浦东会议中心")
  await click("填入表单");
  await p.waitForFunction(
    () => document.querySelector("#to")?.value === "上海",
  );
  assert.equal((await get("trips/"+inviteId)).slots.meeting_address,"浦东会议中心")
  assert.ok((await get("trips/"+inviteId+"/audit")).events.some(e=>e.type==="image_confirmed"))
  await pass("A13 确认回填");
  await p.setViewportSize({ width: 390, height: 844 });
  await open("home");
  await wait("近期差旅");
  await pass("V19 手机工作台");
  for (const [screen, marker] of [
    ["trips/list", "申请记录"],
    ["trips/detail/" + id, "流程进度"],
    ["ask", "输入制度问题"],
    ["trips/new", "提交校验"],
    ["prefs", "清空偏好"],
  ]) {
    await open(screen);
    if (screen === "ask") await p.getByPlaceholder(/输入制度问题/).waitFor();
    else await wait(marker);
    const overflow = await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    console.log(screen, overflow);
    await pass(
      "mobile-" + screen.split("/").slice(0, 2).join("-") + " " + marker,
    );
  }
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(-600));
  throw e;
} finally {
  console.log([...seen]);
  await b.close();
}
