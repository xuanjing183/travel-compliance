import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
await mkdir(".qa", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1536, height: 940 } });
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.log(e.stack?.slice(0, 500));
});
page.on("request", (r) => {
  if (
    !r.url().startsWith("http://127.0.0.1:5173") &&
    !r.url().startsWith("data:") &&
    !r.url().startsWith("blob:")
  )
    errors.push(r.url());
});
page.on("console", (msg) => {
  if (msg.type() === "error") console.log(msg.text().slice(0, 180));
});
page.setDefaultTimeout(6000);
const text = (s) => page.getByText(s, { exact: true }).first();
const click = (s) => text(s).click();
async function snap(name) {
  await page.waitForTimeout(530);
  await page.screenshot({
    path: ".qa/" + name + ".png",
    animations: "disabled",
  });
  console.log(
    name,
    (await page.locator("body").innerText()).slice(0, 100),
    await page.evaluate(() => [innerWidth, document.body.scrollWidth]),
  );
}
const open = async (p) =>
  page.goto("http://127.0.0.1:5173/#/" + p, { timeout: 45000 });
const as = async (name) => {
  await page.getByRole("button", { name: "切换身份" }).click();
  const item = page
    .locator(".ant-dropdown-menu-item")
    .filter({ hasText: name });
  await item.waitFor();
  await page.waitForTimeout(350);
  await item.click();
  await page.waitForFunction(
    (n) => document.querySelector(".user-menu")?.innerText.includes(n),
    name.slice(0, 2),
    { timeout: 3000 },
  );
};
try {
  await open("home");
  await text("近期差旅").waitFor({ timeout: 20000 });
  await snap("home");
  assert.ok(
    await page.locator('aside a[href="#/trips/new"]').first().isVisible(),
  );
  await open("trips/list");
  await snap("list");
  await page.locator(".ant-list-item-meta-title a").first().click();
  await snap("detail");
  await click("合规分析");
  await text("合规分析").waitFor();
  await open("ask");
  await page.waitForTimeout(1500);
  await snap("ask");
  await click("机票需要提前几天预订？");
  await page.getByText(/POL-5/).first().waitFor();
  await page.locator('aside a[href="#/trips/new"]').first().click();
  await snap("new");
  await click("试填示例 · 上海供应商大会");
  await click("提交校验");
  await text("申请已提交").waitFor();
  await snap("result");
  await as("李四 · 直属经理 · 销售部");
  await page.locator('aside a[href="#/approvals"]').first().click();
  await snap("manager");
  await click("去审批");
  await click("通过审批");
  await page.locator(".ant-modal .ant-btn-primary").click();
  await text("行程单已生成").waitFor();
  await click("查看行程单");
  await snap("itinerary");
  await as("王五 · 管理员 · 行政财务部");
  await page.locator('aside a[href="#/system/policies"]').first().click();
  await snap("policies");
  await click("审核规则");
  await snap("review");
  await open("system/ops");
  await snap("ops");
  await open("reports");
  await snap("reports");
  await as("张三 · 员工 · 销售部");
  await open("trips/list");
  await page.locator(".ant-pagination-item-2").first().click();
  await page
    .getByText(/北京 → 武汉/)
    .first()
    .click();
  await page.waitForTimeout(400);
  await open("trips/result/" + page.url().split("/").at(-1));
  await snap("blocked");
  await click("返回修改");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["home", "trips/list", "trips/new", "ask"]) {
    await open(path);
    await snap("mobile-" + path.replace("/", "-"));
  }
  assert.deepEqual(errors, []);
} finally {
  await snap("last");
  await browser.close();
}
