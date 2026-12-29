import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
assert.equal((await (await fetch('http://127.0.0.1:5173/api/health')).json()).llm_mode, 'fake', 'Refusing to change real preferences');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1536, height: 940 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto('http://127.0.0.1:5173/#/prefs');
  const notes = page.getByPlaceholder('例如靠窗座位');
  await notes.waitFor();
  await page.waitForFunction(() => !document.querySelector('textarea')?.disabled);
  await notes.fill('联调偏好持久化');
  const saved = page.waitForResponse(r => r.url().endsWith('/preferences') && r.request().method() === 'PUT');
  await page.getByRole('button', { name: /保.*存/ }).click();
  console.log(await page.locator('body').innerText());
  assert.equal((await saved).status(), 200);
  await page.getByText('已保存并从后端核实').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('textarea')?.value === '联调偏好持久化');
  await page.getByRole('button', { name: '清空偏好' }).click();
  await page.getByText('已清空并从后端核实').waitFor();
  assert.equal(await notes.inputValue(), '');
  const users = await (await page.request.get('http://127.0.0.1:8010/api/users')).json();
  const employee = users.users.find(u => u.role === 'employee');
  const manager = users.users.find(u => u.role === 'manager');
  const denied = await page.request.get(`http://127.0.0.1:8010/api/users/${manager.id}/preferences`, { headers: { 'X-Demo-User': employee.id } });
  assert.equal(denied.status(), 403);
  assert.deepEqual(errors, []);
  await mkdir('../artifacts/integration/preferences', { recursive: true });
  await page.screenshot({ path: '../artifacts/integration/preferences/desktop.png' });
  await writeFile('../artifacts/integration/preferences/results.json', JSON.stringify({ passed: ['UI load via proxy', 'PUT save', 'reload persists', 'DELETE clear + GET readback', 'cross-user 403', 'no page errors'] }, null, 2));
  console.log('PASS preferences: save / reload / clear / forbidden / browser');
} finally { await browser.close(); }

