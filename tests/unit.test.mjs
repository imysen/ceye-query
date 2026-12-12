import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { excelDate, parseWorkbook, template } from '../dist/backend/src/utils/excel.js';
import { masked, searchPattern } from '../dist/backend/src/routes/search.js';
import { settings } from '../dist/backend/src/utils/db.js';

export async function workbook(rows) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('名单');
  sheet.addRows(rows);
  return Buffer.from(await book.xlsx.writeBuffer());
}

test('支持文本、Excel 日期单元格、日期序号与 1904 日期系统', () => {
  assert.equal(excelDate('2000年2月29日', 2), '2000-02-29');
  assert.equal(excelDate(new Date('2000-02-29T00:00:00Z'), 2), '2000-02-29');
  assert.equal(excelDate(36281, 2), '1999-05-01');
  assert.equal(excelDate(0, 2, true), '1904-01-01');
  assert.throws(() => excelDate('2023-02-29', 4), /第 4 行/);
  assert.throws(() => excelDate(60, 4), /不存在/);
});
test('模板可填写导入，保留自定义列和零值，不丢前导零', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await template());
  const sheet = book.worksheets[0];
  assert.equal(sheet.getColumn(2).numFmt, '@');
  sheet.addRow(['样本甲','00000-001x','女',0,new Date('2001-01-02T00:00:00Z'),'示例路','资料组',0]);
  const rows = await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()));
  assert.deepEqual(rows, [{ name:'样本甲', idCard:'00000-001X', gender:'女', age:0, birthDate:'2001-01-02', address:'示例路', extra:[['部门','资料组'],['备注','0']] }]);
});
test('校验中文表头、证件号精度、公式及非法文件', async () => {
  for (const [rows, message] of [
    [[['姓名','年龄'],['甲',30]], /第一行/],
    [[['姓名','身份证号','身份证'],['甲','ABC','DEF']], /重复表头/],
    [[['姓名','身份证号码'],['甲',1e17]], /文本/],
    [[['姓名','身份证'],['甲',{ formula:'1+2',result:3 }]], /公式/],
    [[['姓名','身份证','年龄'],['甲','ABCD',-1]], /年龄/],
    [[['姓名','身份证'],['甲','ABCD','无表头']], /缺少表头/],
  ]) await assert.rejects(parseWorkbook(await workbook(rows)), message);
  await assert.rejects(parseWorkbook(Buffer.from('not a zip')), /无法读取/);
});
test('查询阻止空白，转义通配符；列表不泄露附加字段和证件号', () => {
  assert.throws(() => searchPattern('   '), /查询关键词/);
  assert.equal(searchPattern(' %_! '), '%!%!_!!%');
  const row = masked({ id:1, name:'甲', gender:null, age:0, idCard:'TEST123456789', address:'不公开', birthDate:'2002-02-03', additional:['保密'] });
  assert.equal(row.birthDate,'2002-**-**');
  assert.equal(row.age, 0);
  assert.ok(!JSON.stringify(row).match(/不公开|123456789|保密/));
});
test('缺配置拒绝启动，非本机 MySQL 连接校验 TLS', () => {
  assert.throws(() => settings({}), /DB_PASSWORD/);
  const cfg=settings({DB_USER:'demo',DB_PASSWORD:'example',DB_NAME:'dir_test',DB_HOST:'db.internal'});
  assert.equal(cfg.database.ssl.verifyIdentity,true);
  assert.equal(cfg.database.allowPublicKeyRetrieval,false);
});
