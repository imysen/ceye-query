import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import ExcelJS from 'exceljs';
import { createApp } from '../dist/backend/src/app.js';
import { settings, createDatabase, requireSchema } from '../dist/backend/src/utils/db.js';
import { passwordHash } from '../dist/backend/src/routes/auth.js';

const config = settings();
assert.match(config.database.database, /_v2_test$/);
assert.ok(['127.0.0.1', 'localhost', '::1'].includes(config.database.host));
const pool = createDatabase(config);
await requireSchema(pool);
assert.equal((await pool.query('SELECT COUNT(*) AS n FROM persons'))[0][0].n, 0, '仅允许在独立空白测试库运行');
const backupDir = await mkdtemp(path.join(os.tmpdir(), 'query-ui-'));
const secret = () => randomBytes(32).toString('hex');
const entry = secret();
const prefix = 'U' + secret().slice(0, 8).toUpperCase();
const username = prefix + 'admin';
const password = secret();
const server = createApp(pool, { ...config, secure: false, entry, backupDir, backupKey: secret() }).listen(
  0,
  '127.0.0.1',
);
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const dir = process.env.SCREEN_DIR;
if (dir) await mkdir(dir, { recursive: true });
let browser;
let page;
const errors = [];
try {
  await pool.execute("INSERT INTO app_users(username,password_hash,role) VALUES (?,?,'admin')", [
    username,
    await passwordHash(password),
  ]);
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
  page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
  });
  page.setDefaultTimeout(8500);
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('401'))
      errors.push(msg.text() + ' ' + msg.location().url.split('#')[0]);
  });
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });
  const text = (value) => page.getByText(value, { exact: true });
  const visible = async (value) => text(value).first().waitFor({ state: 'visible' });
  const input = (name) => page.locator(`input[name="${name}"]`);
  async function shot(name) {
    await page.evaluate(() => document.fonts.ready);
    if (dir)
      await page.screenshot({ path: path.join(dir, name + '.png'), fullPage: true, animations: 'disabled' });
    assert.equal(
      await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
      true,
      `${name} overflow`,
    );
  }
  await page.goto(`${base}/entry#${entry}`);
  await visible('账号登录');
  assert.equal(new URL(page.url()).hash, '');
  await input('username').fill(username);
  await input('password').fill(password);
  await btn('登录').click();
  await visible('查找人员档案');
  await shot('home');
  await btn('新增档案').click();
  await input('name').fill('张小明');
  await input('idCard').fill(prefix + '-015');
  await input('age').fill('29');
  await input('gender').fill('男');
  await btn('添加字段').click();
  await page.getByLabel('字段名 1').fill('部门');
  await page.getByLabel('字段内容 1').fill('研发部');
  await shot('edit');
  await btn('保存档案').click();
  await visible('查询结果');
  await btn('查看详情').click();
  await btn('编辑档案').click();
  await input('age').fill('31');
  await btn('保存档案').click();
  await visible('31');
  await btn('查看详情').click();
  await btn('修改历史').click();
  await visible('29');
  await shot('history');
  await btn('关闭').click();
  await btn('筛选').click();
  await page.getByLabel('查询关键词').fill('zxm');
  await page.getByLabel('最小年龄').fill('30');
  await page.getByLabel('部门', { exact: true }).fill('研发');
  await btn('查询').click();
  await visible('拼音');
  assert.equal(await page.locator('mark').first().innerText(), '张小明');
  await shot('filters');
  const download = page.waitForEvent('download');
  await btn('导出 Excel').click();
  await btn('确认导出').click();
  assert.match((await download).suggestedFilename(), /xlsx$/);
  await page.getByLabel('选择本页').check();
  await btn('移入回收站（1）').click();
  await btn('移入回收站').click();
  await visible('未找到匹配的档案');
  await link('回收站').click();
  await btn('恢复').click();
  await page.getByRole('dialog').getByRole('button', { name: '恢复' }).click();
  await visible('回收站为空');
  console.log('入口、登录、增改、历史、筛选高亮、下载、回收与恢复通过');
  await link('导入名册').click();
  await visible('上传 Excel 文件');
  const book = new ExcelJS.Workbook();
  book.addWorksheet('名册').addRows([
    ['姓名', '身份证', '部门', '年龄'],
    ['张小明', prefix + '-015', '技术部', 32],
    ['李华', prefix + '-016', '工程部', 40],
  ]);
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'sample.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(await book.xlsx.writeBuffer()),
    });
  await page.getByLabel('覆盖同证件号的在册档案').check();
  await btn('确认覆盖并导入').click();
  await page.getByText(/覆盖 1 条/).waitFor();
  await link('统计概览').click();
  await visible('工程部');
  await shot('stats');
  await link('系统管理').click();
  await btn('角色权限').click();
  await btn('新增角色').click();
  await page.getByPlaceholder('如：档案维护员').fill(prefix);
  await page.getByRole('checkbox', { name: '导出完整 Excel' }).check();
  await btn('保存角色').click();
  await visible('编辑角色');
  await btn('账号列表').click();
  await btn('新增账号').click();
  await input('username').fill(prefix + 'reader');
  await input('password').fill(secret());
  await page.locator('select[name=role]').selectOption({ label: prefix });
  await btn('保存账号').click();
  await visible(prefix + 'reader');
  await page
    .locator('tr')
    .filter({ hasText: prefix + 'reader' })
    .getByText('编辑账号')
    .click();
  await page.getByLabel('启用账号').uncheck();
  await btn('保存账号').click();
  await visible('禁用');
  await shot('users');
  await link('在线设备').click();
  await visible('当前设备');
  await link('操作日志').click();
  await page.getByLabel('筛选日志类型').selectOption('user');
  await page
    .getByText(/更新账号 /)
    .first()
    .waitFor();
  await link('备份与恢复').click();
  await btn('创建快照').click();
  await visible('手动备份');
  await shot('backups');
  await btn('恢复').click();
  await input('password').fill(password);
  await input('confirm').fill('恢复名册');
  await btn('恢复名册').click();
  await visible('恢复前备份');
  console.log('Excel 覆盖、统计、账号、角色、禁用、设备、日志、快照与恢复通过');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('mobile-backups');
  await link('人员查询').click();
  await btn('查看全部').click();
  await visible('查询结果');
  await page.locator('.filter-button').click();
  await shot('mobile-search');
  await btn('新增档案').click();
  await shot('mobile-edit');
  await btn('关闭').click();
  await link('统计概览').click();
  await visible('工程部');
  await shot('mobile-stats');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('mobile-dark');
  await page.locator('summary').click();
  await btn('退出登录').click();
  await visible('已关闭安全入口');
  assert.equal((await page.request.get(base + '/')).status(), 404);
  assert.deepEqual(errors, []);
  console.log('移动端、深色模式、退出入口通过');
} catch (err) {
  if (dir && page) await page.screenshot({ path: path.join(dir, 'failed.png'), fullPage: true });
  console.error(errors);
  throw err;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await pool.execute('DELETE FROM persons WHERE id_card IN (?,?)', [prefix + '-015', prefix + '-016']);
  await pool.execute('DELETE FROM audit_events WHERE actor=?', [username]);
  await pool.execute('DELETE FROM record_changes WHERE actor=?', [username]);
  await pool.execute('DELETE FROM app_users WHERE username IN (?,?)', [username, prefix + 'reader']);
  await pool.execute('DELETE FROM custom_roles WHERE name=?', [prefix]);
  await pool.end();
  await rm(backupDir, { recursive: true, force: true });
}
