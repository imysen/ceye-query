import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createApp } from '../dist/backend/src/app.js';
import { createDatabase, settings, requireSchema } from '../dist/backend/src/utils/db.js';
import { passwordHash } from '../dist/backend/src/routes/auth.js';

const config = settings();
if (
  !config.database.database.endsWith('_v2_test') ||
  !['localhost', '127.0.0.1', '::1'].includes(config.database.host)
) {
  throw new Error('必须是本机专用、空白的 *_v2_test 测试库。');
}
const secret = () => randomBytes(32).toString('hex');

test('v2: 入口、档案生命周期、检索、权限、设备、加密快照与恢复', async (t) => {
  const pool = createDatabase(config);
  t.after(async () => pool.end());
  await requireSchema(pool);
  const [existing] = await pool.query('SELECT COUNT(*) AS n FROM persons');
  assert.equal(existing[0].n, 0, '测试会执行快照恢复，名册必须为空！');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'query-v2-'));
  const entry = secret();
  const app = createApp(pool, { ...config, backupDir: dir, backupKey: secret(), entry, secure: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const prefix = 'V' + secret().slice(0, 8).toUpperCase();
  const username = prefix + 'admin';
  const reader = prefix + 'reader';
  const password = secret();
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  try {
    await pool.execute("INSERT INTO app_users(username,password_hash,role) VALUES (?,?,'admin')", [
      username,
      await passwordHash(password),
    ]);
    let gate = '';
    let admin = '';
    const raw = async (url, data, cookie = admin, status = 200, headers = {}) => {
      const form = data instanceof FormData;
      const r = await fetch(base + url, {
        method: data ? 'POST' : 'GET',
        headers: {
          cookie: [gate, cookie].filter(Boolean).join('; '),
          ...(data && !form && { 'content-type': 'application/json' }),
          ...headers,
        },
        body: form ? data : data ? JSON.stringify(data) : undefined,
      });
      if (r.status !== status)
        assert.fail(`${url} ${r.status} expected ${status} ${(await r.text()).slice(0, 200)}`);
      return r;
    };
    const api = async (url, data, cookie) => (await raw('/api' + url, data, cookie)).json();
    const post = async (url, data, cookie) => raw('/api' + url, data, cookie, 204);
    const login = async (name) =>
      (await raw('/api/auth/login', { username: name, password }, '')).headers.get('set-cookie').split(';')[0];
    await t.test('闭锁主页、旧登录页与 API；门票不替代账号', async () => {
      for (const url of ['/', '/login', '/index.html', '/admin', '/api/auth/me']) await raw(url, null, '', 404);
      await raw('/api/auth/login', { username, password }, '', 404);
      await raw('/entry', { token: secret() }, '', 404);
      await raw('/entry', { token: entry }, '', 404, { origin: 'https://other.invalid' });
      const r = await raw('/entry', { token: entry }, '', 204);
      assert.match(r.headers.get('set-cookie'), /HttpOnly/);
      gate = r.headers.get('set-cookie').split(';')[0];
      await raw('/api/auth/me', null, '', 401);
      admin = await login(username);
      const me = await api('/auth/me');
      assert.equal(me.gated, true);
      await raw('/api/users', { ...me, role: 'viewer', enabled: false }, admin, 403);
    });
    const person = {
      name: '张小明',
      idCard: prefix + '-01',
      gender: '男',
      age: 33,
      address: '星城路',
      additional: [
        { key: '部门', value: '信息处' },
        { key: '专长', value: '翻译' },
      ],
    };
    const first = await api('/people', person);
    const second = await api('/people', { ...person, name: '张小明同学', age: 25, idCard: prefix + '-02' });
    const ref = (p) => ({ id: p.id, revision: p.revision });
    let edited;
    await t.test('拼音/首字母、相关性、部门、性别、年龄与自定义字段交集、并发旧版本', async () => {
      for (const keyword of ['zhangxiaoming', 'zxm', 'Zhang Xiao Ming', '张小明', '星城', '翻译']) {
        const r = await api('/search', { keyword });
        assert.equal(r.total, 2, keyword);
        if (['张小明', 'zxm', 'zhangxiaoming'].includes(keyword)) assert.equal(r.items[0].id, first.id);
      }
      assert.equal((await api('/search', { keyword: '张小明', sort: 'recent' })).items[0].id, second.id);
      const filter = { gender: '男', minAge: 31, maxAge: 40, department: '信息', field: '专长', value: '翻译' };
      assert.equal((await api('/search', filter)).total, 1);
      assert.equal((await api('/search', { ...filter, gender: '女' })).total, 0);
      assert.equal((await api('/search', { ...filter, field: '部门' })).total, 0);
      await raw('/api/search', { minAge: 42, maxAge: 22 }, admin, 400);
      await raw('/api/people', person, admin, 409);
      edited = await api('/people/' + first.id, { ...first, age: 35 });
      await raw('/api/people/' + first.id, first, admin, 409);
      await raw('/api/trash', { items: [ref(second), ref(first)] }, admin, 409);
      assert.equal((await api('/search', { browse: true })).total, 2);
      const stats = await api('/stats');
      assert.equal(stats.total, 2);
      assert.equal(stats.departments[0].count, 2);
      assert.equal(stats.ages.length, 2);
    });
    await t.test('回收站批量操作、修改历史、导入覆盖与按条件导出', async () => {
      await api('/trash', { items: [ref(edited), ref(second)] });
      assert.equal((await api('/search', { browse: true })).total, 0);
      const bin = await api('/search', { browse: true, trash: true });
      assert.equal(bin.total, 2);
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet('名册');
      sheet.addRows([
        ['姓名', '身份证', '部门', '备注'],
        ['曾晓美', person.idCard, '研发部', '=1+1'],
        ['重复', person.idCard, '丢弃'],
      ]);
      const upload = async () => {
        const form = new FormData();
        form.append('mode', 'overwrite');
        form.append('file', new Blob([await book.xlsx.writeBuffer()]), 'team.xlsx');
        return form;
      };
      assert.equal((await api('/upload', await upload())).skipped, 2);
      await api('/recover', { items: bin.items.map(ref) });
      const report = await api('/upload', await upload());
      assert.equal(report.updated, 1);
      assert.equal(report.skipped, 1);
      assert.equal((await api('/search', { keyword: 'zengxiaomei' })).total, 1);
      const hist = await api(`/people/${first.id}/history`);
      assert.deepEqual(
        hist.items.map((x) => x.action),
        ['import', 'recover', 'trash', 'edit', 'create'],
      );
      assert.equal(hist.items[0].before.age, 35);
      const result = new ExcelJS.Workbook();
      await result.xlsx.load(await (await raw('/api/export', { department: '研发' })).arrayBuffer());
      assert.equal(result.worksheets[0].rowCount, 2);
      assert.equal(result.worksheets[0].getCell('B2').value, person.idCard);
      assert.equal(result.worksheets[0].getCell('H2').value, '=1+1');
    });
    await t.test('自定义角色、设备注销、账号禁用及重置即时失效', async () => {
      await raw('/api/roles', { name: prefix, permissions: ['export'] }, admin, 400);
      await post('/roles', { name: prefix, permissions: ['stats', 'import'] });
      const role = (await api('/users')).roles.find((r) => r.name === prefix);
      const input = { username: reader, password, role: 'viewer', roleId: role.id, enabled: true };
      await post('/users', input);
      const user = (await api('/users')).users.find((u) => u.username === reader);
      const one = await login(reader);
      const two = await login(reader);
      assert.equal((await api('/stats', null, one)).total, 2);
      assert.equal((await api('/search', { keyword: 'zxm' }, one)).total, 2);
      assert.equal((await api('/search', { keyword: '研发' }, one)).total, 0);
      await raw('/api/search', { department: '研发' }, one, 403);
      await raw('/api/export', { keyword: '张' }, one, 403);
      for (const url of ['/users', '/backups', '/logs', `/people/${first.id}`, `/people/${first.id}/history`])
        await raw('/api' + url, null, one, 403);
      const devices = await api('/devices', null, one);
      assert.equal(devices.length, 2);
      await post('/devices/revoke', { id: devices.find((d) => !d.current).id }, one);
      await raw('/api/auth/me', null, two, 401);
      await post('/roles', { ...role, permissions: ['detail'] });
      await raw('/api/auth/me', null, one, 401);
      const detailSession = await login(reader);
      assert.equal((await api('/people/' + first.id, null, detailSession)).name, '曾晓美');
      await post('/users', { ...user, enabled: false });
      await raw('/api/auth/me', null, detailSession, 401);
      await raw('/api/auth/login', { username: reader, password }, '', 401);
      await post('/users', { ...user, roleId: null, enabled: true, password });
      await post('/roles', { ...role, remove: true });
      assert.equal((await api('/auth/me', null, await login(reader))).roleName, '查询员');
    });
    await t.test('加密快照防篡改、二次验证、并发保护、恢复前自动快照与撤销', async () => {
      const saved = await api('/backups', {});
      const file = path.join(dir, saved.id + '.qsb');
      const data = await readFile(file);
      assert.equal(data.includes(Buffer.from('曾晓美')), false);
      const state = () => api('/backups');
      const old = await state();
      const row = await api('/people/' + first.id);
      await api('/trash', { items: [ref(row)] });
      const restore = { id: saved.id, password, confirm: '恢复名册', generation: (await state()).generation };
      await raw('/api/backups/restore', { ...restore, password: 'incorrect' }, admin, 403);
      await raw('/api/backups/restore', { ...restore, generation: old.generation }, admin, 409);
      const bad = Buffer.from(data);
      bad[bad.length - 1] ^= 1;
      await writeFile(file, bad);
      await raw('/api/backups/restore', restore, admin, 409);
      await writeFile(file, data);
      await post('/backups/restore', restore);
      assert.equal((await api('/search', { browse: true })).total, 2);
      const next = await state();
      const safety = next.items.find((i) => i.kind === 'safety');
      assert.equal(safety.deleted, 1);
      await post('/backups/restore', { ...restore, generation: next.generation, id: safety.id });
      assert.equal((await api('/search', { browse: true })).total, 1);
      await post('/backups/remove', {
        ...restore,
        confirm: '删除快照',
        generation: (await state()).generation,
      });
      assert.ok(!(await state()).items.some((i) => i.id === saved.id));
    });
  } finally {
    await pool.execute('DELETE FROM persons WHERE id_card IN (?,?)', [prefix + '-01', prefix + '-02']);
    await pool.execute('DELETE FROM record_changes WHERE actor IN (?,?)', [username, reader]);
    await pool.execute('DELETE FROM audit_events WHERE actor IN (?,?)', [username, reader]);
    await pool.execute('DELETE FROM app_users WHERE username IN (?,?)', [username, reader]);
    await pool.execute('DELETE FROM custom_roles WHERE name=?', [prefix]);
  }
});
