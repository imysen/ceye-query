import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import { createApp } from '../dist/backend/src/app.js';
import { createDatabase, settings, requireSchema } from '../dist/backend/src/utils/db.js';
import { passwordHash } from '../dist/backend/src/routes/auth.js';

const config = { ...settings(), entry: '' };
if (!config.database.database.endsWith('_test') || !['localhost','127.0.0.1','::1'].includes(config.database.host)) {
  throw new Error('只允许在本机独立的 *_test 测试库运行。');
}

test('真实 MySQL：登录、权限、Excel 导入、分页查询、审计、会话失效', async t => {
  const pool = createDatabase(config);
  const prefix = 'T' + randomBytes(5).toString('hex').toUpperCase();
  const admin = prefix + 'admin';
  const viewer = prefix + 'viewer';
  const password = randomBytes(21).toString('base64url');
  await requireSchema(pool);
  const server = createApp(pool, config).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.close();
    try {
      await pool.execute('DELETE FROM record_changes WHERE actor IN (?,?)', [admin,viewer]);
      await pool.execute('DELETE FROM persons WHERE id_card LIKE ? AND name LIKE ?', [prefix+'-%',prefix+'%']);
      await pool.execute('DELETE FROM audit_events WHERE actor IN (?,?)', [admin,viewer]);
      await pool.execute('DELETE FROM app_users WHERE username IN (?,?)', [admin,viewer]);
    } finally { await pool.end(); }
  });
  for (const [username,role] of [[admin,'admin'],[viewer,'viewer']]) {
    await pool.execute('INSERT INTO app_users(username,password_hash,role) VALUES (?,?,?)', [username,await passwordHash(password),role]);
  }
  async function call(path, { body, cookie, status=200, headers={} }={}) {
    const isForm = body instanceof FormData;
    const response = await fetch(base+path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(cookie && { cookie }), ...(body && !isForm && { 'content-type':'application/json' }), ...headers },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
    if (response.status !== status) assert.fail(`${path}: ${response.status} (expected ${status}) ${(await response.text()).slice(0,160)}`);
    return response;
  }
  async function login(username) {
    const res=await call('/api/auth/login',{body:{username,password}});
    const header=res.headers.get('set-cookie');
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    return header.split(';')[0];
  }
  const query=(keyword,page=1)=>({keyword,page});
  const fileForm=(file,filename='test.xlsx')=>{
    const form=new FormData();
    form.append('file',new Blob([file]),filename);
    return form;
  };
  await call('/healthz');
  for (const path of ['/','/login','/admin','/logs']) assert.match(await (await call(path)).text(), /人员档案系统/);
  await call('/api/search',{body:query('甲'),status:401});
  await call('/api/upload',{body:{},status:401});
  await call('/api/logs',{status:401});
  await call('/api/auth/login',{body:{username:admin,password:'wrong'},status:401});
  await call('/api/auth/login',{headers:{origin:'https://other.invalid'},body:{username:admin,password},status:403});
  const cookie=await login(admin);
  const limited=await login(viewer);
  assert.equal((await (await call('/api/auth/me',{cookie})).json()).role,'admin');
  for (const path of ['/api/logs','/api/template','/api/people/1']) await call(path,{cookie:limited,status:403});
  await call('/api/upload',{body:{},cookie:limited,status:403});
  await call('/api/search',{body:query('   '),cookie,status:400});
  await call('/api/search',{body:query('甲',-1),cookie,status:400});
  await call('/api/upload',{cookie,body:fileForm('invalid'),status:400});
  await call('/api/upload',{cookie,body:fileForm('x','bad.xls'),status:400});
  await call('/api/upload',{cookie,body:fileForm(new Uint8Array(5*1024*1024+1)),status:413});
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(await (await call('/api/template',{cookie})).arrayBuffer());
  const sheet=book.worksheets[0];
  for (let n=0;n<21;n++) sheet.addRow([prefix+'样本'+n,prefix+'-'+n,'男',6,new Date('1999-05-01T00:00:00Z'),prefix+'示例路','运维',0]);
  const valid=await book.xlsx.writeBuffer();
  sheet.addRow([prefix+'无证件']);
  await call('/api/upload',{cookie,body:fileForm(await book.xlsx.writeBuffer()),status:400});
  const search=async (keyword, page=1, session=cookie)=>(await call('/api/search',{cookie:session,body:query(keyword,page)})).json();
  assert.equal((await search(prefix)).total,0);
  for(const n of [21,0]) {
    const upload=await call('/api/upload',{cookie,body:fileForm(valid)});
    assert.deepEqual(await upload.json(), {imported:n,skipped:21-n,total:21});
  }
  const first=await search(prefix+'样本');
  assert.equal(first.items.length,20);
  assert.equal(first.total,21);
  assert.equal((await search(prefix+'样本',2)).items.length,1);
  assert.equal((await search(prefix+'示例路')).total,21);
  assert.equal((await search(prefix+'%')).total,0);
  assert.equal((await search(prefix+'示例路',1,limited)).total,0);
  const record=(await search(prefix+'-20',1,limited)).items[0];
  assert.ok(record && !record.idCard.includes(prefix));
  assert.equal(record.address,'已隐藏');
  assert.equal(record.birthDate,'1999-**-**');
  assert.ok(!record.additional);
  const detail=await (await call('/api/people/'+record.id,{cookie})).json();
  assert.equal(detail.birthDate,'1999-05-01');
  assert.ok(detail.age>20);
  assert.equal(detail.idCard,prefix+'-20');
  assert.deepEqual(detail.additional,[{key:'部门',value:'运维'},{key:'备注',value:'0'}]);
  const logs=await (await call('/api/logs?action=search',{cookie})).json();
  assert.ok(logs.items.some(row=>row.actor===admin && row.action==='search'));
  assert.ok(!JSON.stringify(logs).includes('示例路'));
  assert.match(logs.items[0].occurredAt,/Z$/);
  await call('/api/auth/password',{cookie:limited,body:{currentPassword:password,newPassword:password+'more'},status:204});
  await call('/api/auth/me',{cookie:limited,status:401});
  await call('/api/auth/logout',{cookie,body:{},status:204});
  await call('/api/auth/me',{cookie,status:401});
});
