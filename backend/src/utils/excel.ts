import ExcelJS from 'exceljs';
import { fromBufferPromise } from 'yauzl';
import { RequestError } from './db.js';

export const columns = ['姓名', '身份证', '性别', '年龄', '出生日期', '住址'];
export const aliases = new Map([['身份证号', '身份证'], ['身份证号码', '身份证'], ['证件号', '身份证'], ['地址', '住址'], ['出生年月日', '出生日期']]);
const maxExpanded = 24 * 1024 * 1024;
export interface ImportRow {
  name: string;
  idCard: string;
  gender: string | null;
  age: number | null;
  birthDate: string | null;
  address: string | null;
  extra: [string, string][];
}

function invalid(message: string): never {
  throw new RequestError(400, message);
}

// 检查实际解压量，而不是仅依赖文件后缀与 ZIP 中声明的大小。
async function checkArchive(buffer: Buffer) {
  const zip = await fromBufferPromise(buffer, { lazyEntries: true });
  try {
    let size = 0;
    let sheets = 0;
    const names = new Set<string>();
    if (zip.entryCount > 300) invalid('工作簿结构过于复杂，请仅保留数据表。');
    for await (const entry of zip.eachEntry()) {
      if (entry.isEncrypted() || /vbaProject\.bin$/i.test(entry.fileName)) invalid('不支持加密或包含宏的工作簿。');
      if (entry.fileName.endsWith('/')) continue;
      if (names.has(entry.fileName)) invalid('工作簿内含重复文件。');
      names.add(entry.fileName);
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.fileName)) sheets++;
      if (size + entry.uncompressedSize > maxExpanded) invalid('工作簿解压后超过 24 MB，请分批导入。');
      const stream = await zip.openReadStreamPromise(entry);
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > maxExpanded) invalid('工作簿解压后超过 24 MB，请分批导入。');
      }
    }
    if (!names.has('xl/workbook.xml') || sheets !== 1) invalid('请提供只有一张工作表的 .xlsx 文件。');
  } finally { zip.close(); }
}

export function excelDate(raw: ExcelJS.CellValue, row: number, date1904 = false): string | null {
  if (raw == null || raw === '') return null;
  let date = '';
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    date = raw.toISOString().slice(0, 10);
  } else if (typeof raw === 'number' && raw >= 0 && raw < 100000) {
    const serial = Math.floor(raw);
    if (!date1904 && serial === 60) invalid(`第 ${row} 行：出生日期不存在。`);
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    date = new Date(epoch + serial * 86400000).toISOString().slice(0, 10);
  } else if (typeof raw === 'string') {
    const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(raw.trim());
    if (match) date = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date < '1900-01-01' || date > today) {
    invalid(`第 ${row} 行：出生日期无效，请使用真实日期或 YYYY-MM-DD。`);
  }
  return date;
}

function text(value: ExcelJS.CellValue, row: number, label: string, max: number) {
  if (value == null) return '';
  let result: string;
  if (typeof value !== 'object') result = String(value);
  else if (value instanceof Date) result = value.toISOString().slice(0, 10);
  else if ('richText' in value) result = value.richText.map(part => part.text).join('');
  else if ('hyperlink' in value) result = value.text;
  else invalid(`第 ${row} 行「${label}」包含公式或无法识别的值，请粘贴为纯文本。`);
  result = result.trim();
  if (result.length > max) invalid(`第 ${row} 行「${label}」不能超过 ${max} 个字符。`);
  return result;
}

export async function parseWorkbook(buffer: Buffer): Promise<ImportRow[]> {
  const book = new ExcelJS.Workbook();
  try {
    await checkArchive(buffer);
    const data = Uint8Array.from(buffer).buffer;
    await book.xlsx.load(data, { ignoreNodes: ['dataValidations', 'drawing', 'conditionalFormatting', 'extLst'] });
  } catch (error) {
    if (error instanceof RequestError) throw error;
    invalid('无法读取工作簿，请使用未加密的 .xlsx 模板。');
  }
  const sheet = book.worksheets[0];
  if (!sheet || book.worksheets.length !== 1 || sheet.rowCount < 2) invalid('没有可导入的数据，请填写模板后再试。');
  if (sheet.rowCount > 1001 || sheet.columnCount > 30) invalid('每次限 1000 行数据、30 列，请拆分工作表。');
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, index) => {
    const title = text(cell.value, 1, '表头', 50);
    const key = aliases.get(title) ?? title;
    if (!key) return;
    if (headers.has(key)) invalid(`存在重复表头「${key}」。`);
    headers.set(key, index);
  });
  if (!headers.has('姓名') || !headers.has('身份证')) invalid('第一行必须包含「姓名」和「身份证」两列。');
  const rows: ImportRow[] = [];
  const known = new Set(headers.values());
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    let filled = false;
    row.eachCell((cell, number) => {
      if (cell.value == null || (typeof cell.value === 'string' && !cell.value.trim())) return;
      if (!known.has(number)) invalid(`第 ${index} 行：第 ${number} 列缺少表头。`);
      if (cell.isMerged || cell.type === ExcelJS.ValueType.Formula) invalid(`第 ${index} 行：不支持合并单元格或公式。`);
      filled = true;
    });
    if (!filled) return;
    const get = (key: string) => headers.has(key) ? row.getCell(headers.get(key) as number).value : null;
    const name = text(get('姓名'), index, '姓名', 100);
    const id = get('身份证');
    if (typeof id === 'number') invalid(`第 ${index} 行：身份证必须是文本。请先将该列设为文本，再重新粘贴原始号码。`);
    const idCard = text(id, index, '身份证', 20).toUpperCase();
    if (!name || !idCard) invalid(`第 ${index} 行：姓名和身份证不能为空。`);
    if (!/^[A-Z0-9-]{3,20}$/.test(idCard)) invalid(`第 ${index} 行：证件号应为 3 至 20 位字母、数字或短横线。`);
    const age = text(get('年龄'), index, '年龄', 3);
    if (age && (!/^\d+$/.test(age) || Number(age) > 150)) invalid(`第 ${index} 行：年龄必须是 0 至 150 之间的整数。`);
    const birthDate = excelDate(get('出生日期'), index, book.properties.date1904);
    const extra: [string, string][] = [];
    for (const key of headers.keys()) {
      if (columns.includes(key)) continue;
      const value = text(get(key), index, key, 1000);
      if (value) extra.push([key, value]);
    }
    rows.push({ name, idCard, birthDate, age: age === '' ? null : Number(age),
      gender: text(get('性别'), index, '性别', 10) || null,
      address: text(get('住址'), index, '住址', 500) || null, extra });
  });
  if (!rows.length) invalid('工作表中没有数据。');
  return rows;
}

export async function template() {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('人员名册', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [...columns, '部门', '备注'].map((header, i) => ({
    header, width: [18, 28, 10, 10, 18, 38, 20, 30][i],
  }));
  sheet.getColumn(2).numFmt = '@';
  sheet.getColumn(5).numFmt = 'yyyy-mm-dd';
  sheet.getRow(1).height = 26;
  sheet.getRow(1).eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF145950' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  return book.xlsx.writeBuffer();
}
