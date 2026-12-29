import { preview } from "vite";
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, appendFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const root = await mkdtemp(join(tmpdir(), "desk-qa-")),
  python = resolve("../.venv/Scripts/python.exe");
const env = {
  ...process.env,
 PYTHONPATH:resolve("../src"),
 TRAVEL_DESK_POLICIES_DIR:resolve("../tests/fixtures/policies"),
 TRAVEL_DESK_PROVIDERS_DIR:resolve("../tests/fixtures/providers"),
  TRAVEL_DESK_DATA_DIR: root,
  TRAVEL_DESK_DB: join(root, "qa.sqlite"),
  TRAVEL_DESK_UPLOAD_DIR: join(root, "uploads"),
  TRAVEL_DESK_CHECKPOINT_DB: join(root, "check.sqlite"),
  TRAVEL_DESK_LLM_MODE: "fake",
  TRAVEL_DESK_PROVIDER_MODE: "demo",
  DEMO_TODAY: "2026-10-20",
};
async function start(portWanted = 0) {
  const child = spawn(
    python,
    [
      "-B",
      "-c",
      `import uvicorn,socket,travel_desk,os,pathlib
assert pathlib.Path(travel_desk.__file__).is_relative_to(os.environ['PYTHONPATH'])
s=socket.socket()
s.bind(('127.0.0.1',${portWanted}))
print(s.getsockname()[1],flush=True)
uvicorn.Server(uvicorn.Config('travel_desk.main:app',log_level='error')).run(sockets=[s])`,
    ],
    { env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
  );
  const port = await new Promise((ok, no) => {
    child.stdout.once("data", (d) => ok(+d.toString()));
    child.once("exit", () => no(Error("backend exited")));
  });
  const api = "http://127.0.0.1:" + port;
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(api + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return { child, api };
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw Error("startup");
}
let service = await start();
process.env.DESK_API = service.api;
const server = await preview({
  preview: { host: "127.0.0.1", port: 4173, strictPort: false },
});
const url = server.resolvedUrls.local[0],
  b = await chromium.launch({ channel: "msedge" }),
  p = await b.newPage();
const dir = "../artifacts/integration/isolated";
await mkdir(dir, { recursive: true });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(4500);
const pass = async (label) => {
  assert.deepEqual(errors, []);
  console.log("PASS", label);
  await appendFile(
    dir + "/checks.md",
    "\n- " + new Date().toISOString() + " " + label + " 通过\n",
  );
};
const emp = "u-zhangsan",
  mgr = "u-lisi",
  admin = "u-wangwu";
async function open(path, user = emp) {
  await p.goto(url + "#/" + path);
  await p.evaluate((u) => localStorage.setItem("desk.user", u), user);
  await p.reload();
  await p.locator(".user-menu").waitFor();
}
const wait = (t) => p.getByText(t).first().waitFor(),
  btn = (t) => p.getByRole("button", { name: t }).last().click(),
  ok = () => p.locator(".ant-modal-footer .ant-btn-primary").last().click();
const req = async (
  path,
  body,
  user = emp,
  method = body ? "POST" : "GET",
  key = crypto.randomUUID(),
) => {
  const r = await fetch(service.api + "/api/" + path, {
    method,
    headers: {
      "X-Demo-User": user,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  assert.ok(r.ok, text.slice(0, 200));
  return text.startsWith("{") ? JSON.parse(text) : text;
};
const trip = (id) => req("trips/" + id);
async function create(
  start = 28,
  end = 30,
  destination = "上海",
  budget = 400000,
) {
  const { trip: t } = await req("trips", {}),
    path = "trips/" + t.id;
  await req(
    path + "/slots",
    {
      expected_revision: 1,
      slots: {
        origin: "北京",
        destination,
        start_date: "2026-10-" + start,
        end_date: "2026-10-" + end,
        purpose: "供应商大会",
        declared_budget_fen: budget,
      },
    },
    emp,
    "PATCH",
  );
  await req(path + "/submit", { expected_revision: 1 });
  return t.id;
}
try {
  if (process.argv.includes("full")) {
    const old = await fetch(service.api + "/");
    assert.ok(old.ok);
    assert.match(await old.text(), /static/);
    await open("home");
    await wait("近期差旅");
    assert.equal((await req("trips")).trips.length, 0);
    await pass("V20 原入口与全新库冷启动");
    const example = await req("trips", {});
    const patch = "trips/" + example.trip.id + "/slots";
    const bad = async (path, body, status, method = "PATCH", who = emp) => {
      const res = await fetch(service.api + "/api/" + path, {
        method,
        body: JSON.stringify(body),
        headers: { "X-Demo-User": who, "Content-Type": "application/json" },
      });
      assert.equal(res.status, status);
      return res.json();
    };
    await bad(patch, { expected_revision: 2, slots: { purpose: "过期" } }, 409);
    await bad(
      patch,
      { expected_revision: 1, slots: { declared_budget_fen: -1 } },
      422,
    );
    await bad(
      "trips/" + example.trip.id + "/itinerary?revision=1",
      undefined,
      404,
      "GET",
    );
    await pass("V18 过期版本409、非法金额422、未交付行程404");
    await open("trips/new", mgr);
    await p.getByText(/试填示例/).click();
    await p.waitForURL("**/new/*");
    await p.waitForFunction(
      () => document.querySelector("#to")?.value === "上海",
    );
    await btn("提交校验");
    await wait("没有直属经理");
    await pass("V18 无上级明确提示");
    await open("trips/new");
    await p.locator("#to").fill("杭州");
    await p.locator("#budget").fill("123.45");
    await btn("保存草稿");
    await p.waitForURL("**/trips/list");
    const saved = (await req("trips")).trips.find(
      (t) => t.destination === "杭州",
    );
    assert.equal((await trip(saved.id)).slots.declared_budget_fen, 12345);
    await p.getByPlaceholder("城市、申请人或单号").fill(saved.id);
    await wait("北京 → 杭州");
    await pass("A03 A08 搜索与小数金额草稿");

    await open("trips/new");
    const send = async (s) => {
      const input = p.getByPlaceholder(/描述行程/);
      await input.fill(s);
      await input.press("Enter");
    };
    await send("下周去杭州");
    await p.waitForURL("**/new/*");
    const draft = p.url().split("/").at(-1);
    await p.waitForFunction(
      () => document.querySelector("#to")?.value === "杭州",
    );
    assert.equal((await trip(draft)).slots.start_date, null);
    const next = p.waitForResponse((r) => r.url().endsWith("/messages"));
    await send("预算两千元");
    assert.equal((await next).status(), 200);
    await p.waitForFunction(
      () => Number(document.querySelector("#budget")?.value) === 2000,
    );
    await p.reload();
    await p.waitForFunction(
      () => Number(document.querySelector("#budget")?.value) === 2000,
    );
    await pass("A09 V05 多轮同单刷新 " + draft);
    for (const [n, d, e, to, expected] of [
      [2, 25, 26, "上海", "AUTO_APPROVED"],
      [3, 27, 29, "成都", "HOTEL_OVER_CAP"],
      [4, 22, 23, "上海", "ADVANCE_BOOKING_VIOLATION"],
      [6, 19, 20, "上海", "POLICY_BLOCKED"],
    ]) {
      const id = await create(d, e, to),
        t = await trip(id);
      assert.equal(t.violations[0]?.code || t.status, expected);
      await open("trips/detail/" + id);
      await wait("流程进度");
      if (n === 6) {
        assert.ok(
          !(await req("trips/" + id + "/audit")).events.some(
            (e) => e.type === "provider_call",
          ),
        );
        await req(
          "trips/" + id + "/slots",
          {
            expected_revision: 1,
            slots: { start_date: "2026-10-25", end_date: "2026-10-26" },
          },
          emp,
          "PATCH",
        );
        await p.reload();
        await btn("继续填写");
        await btn("提交校验");
        await wait("尚未交付");
      }
      await pass("V0" + n + " " + expected + " " + id);
    }
    for (const action of ["驳回", "退回修改"]) {
      const id = await create();
      await open("approvals/detail/" + id, mgr);
      await btn(action === "驳回" ? /驳.*回/ : action);
      await ok();
      await wait("请填写审批意见");
      await p.locator(".ant-modal textarea").fill("请调整方案");
      await ok();
      await p.waitForURL("**/result/*");
      const t = await trip(id);
      assert.equal(t.status, action === "驳回" ? "REJECTED" : "COLLECTING");
      assert.equal(
        (await req("outbox?trip_id=" + id, undefined, admin)).emails[0].kind,
        "workflow_notification",
      );
      if (action === "退回修改") {
        assert.equal(t.revision, 2);
        await open("trips/new/" + id);
        await wait("请调整方案");
        await p.locator("#purpose").fill("补充事由");
        await btn("提交校验");
        await wait("申请已提交");
        assert.equal((await trip(id)).revision, 2);
      }
      await pass("A14 " + action + " " + id);
    }
    await open("system/ops", admin);
    await wait("demo_transport");
    for (const [i, f] of [
      "transport_timeout",
      "no_protocol_hotel",
      "weather_unavailable",
    ].entries()) {
      const toggle = async (enabled) => {
        await p.getByRole("switch").nth(i).click();
        await p.waitForFunction(
          ([i, val]) =>
            document
              .querySelectorAll("[role=switch]")
              [i]?.getAttribute("aria-checked") === String(val),
          [i, enabled],
        );
        assert.equal(
          (await req("demo/faults", undefined, admin)).faults[f],
          enabled,
        );
      };
      await toggle(true);
      if (!i) {
        const id = await create(),
          t = await trip(id);
        assert.equal(t.cost_breakdown.total_fen, null);
        await toggle(false);
        await open("trips/detail/" + id);
        await wait("已知小计");
        await open("system/ops", admin);
        await wait("demo_transport");
      } else await toggle(false);
      await pass("A33 " + f + " 开关与恢复");
    }
  }
  if (!process.argv.includes("policy")) {
    await req("users/" + emp + "/preferences", { notes: "靠窗" }, emp, "PUT");
    const snapshot = await create(25, 26);
    await req("users/" + emp + "/preferences", { notes: "过道" }, emp, "PUT");
    await req("users/" + emp + "/preferences", undefined, emp, "DELETE");
    assert.equal((await trip(snapshot)).preferences_used.notes, "靠窗");
    await pass("V15 覆盖、删除后历史快照不变");
    const pending = await create();
    await open("system/ops", admin);
    await wait("demo_transport");
    const port = Number(new URL(service.api).port);
    service.child.kill();
    await new Promise((r) => service.child.once("exit", r));
    await p.reload();
    await wait("重新连接");
    service = await start(port);
    await btn("重新连接");
    await wait("demo_transport");
    await open("approvals/detail/" + pending, mgr);
    await wait("通过审批");
    const k = crypto.randomUUID(),
      decision = { revision: 1, decision: "approve", comment: "审批通过" },
      path = "trips/" + pending + "/decision";
    await req(path, decision, mgr, "POST", k);
    await req(path, decision, mgr, "POST", k);
    assert.equal(
      (await req("trips/" + pending + "/audit")).events.filter(
        (e) => e.type === "decision_recorded",
      ).length,
      1,
    );
    await assert.rejects(
      req(path, { ...decision, comment: "另一决定" }, mgr, "POST", k),
      /IDEMPOTENCY/,
    );
    await p.reload();
    await wait("尚未交付");
    assert.equal(await p.getByText("通过审批").count(), 0);
    await pass("V10 V18 停机提示、重启恢复待办、同键重放、异体拒绝");
  }
  const auto = await create(25, 26);
  execFileSync(
    python,
    [
      "-B",
      "-c",
      `from travel_desk.config import Settings
from travel_desk.services.delivery import deliver
import sys
def fault(*args):raise RuntimeError('integration fixture')
deliver(Settings.from_env(),sys.argv[1],actor='system',trace_id='test',fault_hook=fault)`,
      auto,
    ],
    { env, stdio: "pipe" },
  );
  assert.equal((await trip(auto)).status, "DELIVERY_PENDING");
  await open("trips/detail/" + auto, admin);
  await btn("重试交付");
  await wait("行程单已生成");
  await btn("查看行程单");
  await wait("打印行程单");
  assert.equal(
    (await req("outbox?trip_id=" + auto, undefined, admin)).emails.length,
    1,
  );
  await pass("A18-A19 测试钩子待交付、重试、行程单、唯一邮件");
  const id = await create();
  await open("system/policies", admin);
  await btn("上传新版本");
  await p.locator("#version").fill("v1.3");
  await p
    .locator("input[type=file]")
    .setInputFiles("../tests/fixtures/policies/v1.3.md");
  await ok();
  await btn("抽取规则");
  await wait("candidate");
  await pass("A23-A24 制度上传抽取");
  const rules = (await req("policies/v1.3", undefined, admin)).rules;
  let reviewed = 0;
  for (const r of rules) {
    if (r.status !== "candidate") continue;
    reviewed++;
    const row = p
      .locator(".ant-list-item")
      .filter({ hasText: r.clause })
      .filter({ hasText: "candidate" })
      .first();
    const resp = p.waitForResponse((r) => r.request().method() === "PATCH");
    await row
      .getByRole("button", {
        name: r.quote_status === "valid" ? /确.*认/ : /拒.*绝/,
      })
      .click();
    assert.equal((await resp).status(), 200);
    await p.waitForFunction(
      (n) =>
        document.querySelectorAll(".ant-list-item-meta-title").length > 0 &&
        [...document.querySelectorAll(".ant-list-item-meta-title")].filter(
          (e) => /confirmed|rejected/.test(e.innerText),
        ).length === n,
      reviewed,
    );
  }
  await btn("发布此版本");
  await btn(/确.*定/);
  await wait("上传新版本");
  await pass("A25-A26 制度确认发布");
  const calls = async () =>
    (await req("trips/" + id + "/audit")).events.filter(
      (e) => e.type === "provider_call",
    ).length;
  const before = await calls();
  await open("trips/detail/" + id);
  await btn("按新版本重新校验");
  await p.waitForURL("**/result/*");
  assert.equal((await trip(id)).policy_version, "v1.3");
  assert.equal(await calls(), before);
  assert.equal((await trip(id)).violations[0].limit_value, 45000);
  await pass("A15 重校验 " + id);
  await open("system/ops", admin);
  await btn("重置演示库");
  await btn(/取.*消/);
  assert.ok((await req("trips")).trips.length);
  await btn("重置演示库");
  await p.locator(".ant-modal input").fill("RESET_DEMO_DATA");
  const reset = p.waitForResponse((r) => r.url().endsWith("/demo/reset"));
  await ok();
  assert.equal((await reset).status(), 200);
  assert.equal((await req("trips")).trips.length, 0);
  await pass("A34 临时库重置");
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(-450));
  throw e;
} finally {
  await b.close();
  service.child.kill();
  server.httpServer.closeAllConnections();
  server.httpServer.close();
}
