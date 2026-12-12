import { Router } from 'express';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import ExcelJS from 'exceljs';
import { clientIp, current, limit, requireRight } from './auth.js';
import { audit, integer, RequestError, transaction } from '../utils/db.js';
import { ageSql, field, pageNumber, pageSize, projection } from '../utils/records.js';
import { columns } from '../utils/excel.js';
import { actionNames, type Account, type Person } from '../../../shared/contracts.js';

export function masked(person: Person): Person {
  const card = person.idCard;
  return {
    id: person.id,
    revision: person.revision,
    name: person.name,
    gender: person.gender,
    age: person.age,
    idCard: card.length >= 10 ? `${card.slice(0, 3)}${'•'.repeat(card.length - 7)}${card.slice(-4)}` : '••••••',
    birthDate: person.birthDate ? `${person.birthDate.slice(0, 4)}-**-**` : null,
    address: person.address ? '已隐藏' : null,
  };
}

export function searchPattern(input: unknown) {
  if (typeof input !== 'string' || !input.trim() || input.trim().length > 100) {
    throw new RequestError(400, '请输入 1 至 100 个字符的查询关键词。');
  }
  return `%${input.trim().replace(/[!%_]/g, '!$&')}%`;
}

function optionalAge(raw: unknown) {
  return raw == null || raw === '' ? null : integer(raw, 0, 150, '年龄');
}
// SQL fragments are selected only from fixed options. User data is always bound.
export function buildFilter(raw: Record<string, unknown>, user: Account, trash = false) {
  const advanced = user.permissions.includes('advanced');
  const keyword = field(raw?.keyword, 100, '关键词');
  const gender = field(raw?.gender, 10, '性别');
  const min = optionalAge(raw?.minAge);
  const max = optionalAge(raw?.maxAge);
  const department = field(raw?.department, 100, '部门');
  const key = field(raw?.field, 50, '自定义字段名');
  const value = field(raw?.value, 100, '自定义字段内容');
  if (min != null && max != null && min > max) throw new RequestError(400, '年龄下限不能超过上限。');
  if (!advanced && (department || key || value || raw?.browse)) throw new RequestError(403, '无高级查询权限。');
  if (
    !keyword &&
    !(advanced && (raw?.browse === true || gender || min != null || max != null || department || key || value))
  ) {
    throw new RequestError(400, '请输入查询关键词或设置筛选条件。');
  }
  const where = [trash ? 'p.deleted_at IS NOT NULL' : 'p.deleted_at IS NULL'];
  const params: (string | number)[] = [];
  const ranking: string[] = [];
  const rankParams: string[] = [];
  if (keyword) {
    const pattern = searchPattern(keyword);
    const like = (expr: string) => `${expr} LIKE ? ESCAPE '!'`;
    const tests = [like('p.name'), advanced ? like('p.id_card') : 'p.id_card=?'];
    params.push(pattern, advanced ? pattern : keyword);
    ranking.push(
      'WHEN p.name=? OR p.id_card=? THEN 100',
      `WHEN ${like('p.name')} THEN 90`,
      `WHEN ${like('p.name')} THEN 80`,
    );
    rankParams.push(keyword, keyword, pattern.slice(1), pattern);
    const roman = keyword.toLowerCase().replaceAll('ü', 'v').replace(/[\s']/g, '');
    if (/^[a-z]+$/.test(roman)) {
      const full = like('p.name_pinyin');
      const initials = like('p.name_initials');
      tests.push(full, initials);
      params.push(`%${roman}%`, `%${roman}%`);
      ranking.push(
        'WHEN p.name_pinyin=? THEN 75',
        'WHEN p.name_initials=? THEN 72',
        `WHEN ${full} OR ${initials} THEN 70`,
      );
      rankParams.push(roman, roman, `%${roman}%`, `%${roman}%`);
    }
    if (advanced) {
      ranking.push(`WHEN ${like('p.id_card')} THEN 60`, `WHEN ${like('p.address')} THEN 50`);
      rankParams.push(pattern, pattern);
      tests.push(
        like('p.address'),
        `EXISTS (SELECT 1 FROM additional_info x WHERE x.person_id=p.id AND ${like('x.key_value')})`,
      );
      params.push(pattern, pattern);
    }
    where.push(`(${tests.join(' OR ')})`);
  }
  if (gender) {
    where.push('p.gender=?');
    params.push(gender);
  }
  if (min != null) {
    where.push(`${ageSql}>=?`);
    params.push(min);
  }
  if (max != null) {
    where.push(`${ageSql}<=?`);
    params.push(max);
  }
  function extra(name: string, text: string) {
    if (!name && !text) return;
    const parts = ['x.person_id=p.id'];
    if (name) {
      parts.push('x.key_name=?');
      params.push(name);
    }
    if (text) {
      parts.push("x.key_value LIKE ? ESCAPE '!'");
      params.push(searchPattern(text));
    }
    where.push(`EXISTS (SELECT 1 FROM additional_info x WHERE ${parts.join(' AND ')})`);
  }
  extra(department ? '部门' : '', department);
  extra(key, value);
  return {
    keyword,
    from: `FROM persons p WHERE ${where.join(' AND ')}`,
    params,
    rankParams,
    rank: ranking.length ? `CASE ${ranking.join(' ')} ELSE 40 END` : '0',
    order: `${raw?.sort === 'recent' || !keyword ? '' : 'score DESC,'}${trash ? 'p.deleted_at DESC,' : ''}p.id DESC`,
  };
}
type Plan = ReturnType<typeof buildFilter>;
async function find(db: PoolConnection, plan: Plan, page: number, size: number) {
  const [counts] = await db.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total ${plan.from}`, plan.params);
  const total = Number(counts[0].total);
  const [rows] = await db.execute<(RowDataPacket & Person)[]>(
    `SELECT ${projection}, ${plan.rank} AS score ${plan.from}
    ORDER BY ${plan.order} LIMIT ${size} OFFSET ${(page - 1) * size}`,
    [...plan.rankParams, ...plan.params],
  );
  return { rows, total };
}
function matchLabel(score: number) {
  if (score >= 80) return '';
  if (score >= 70) return '拼音';
  return score === 60 ? '证件号' : score === 50 ? '住址' : score === 40 ? '附加字段' : '';
}
async function exportRecords(db: PoolConnection, plan: Plan) {
  const { rows, total } = await find(db, plan, 1, 5000);
  if (!total || total > 5000) throw new RequestError(400, '每次可导出 1–5000 条，请调整筛选条件。');
  const extra = new Map<number, Map<string, string>>();
  const keys = new Set<string>();
  let bytes = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const ids = rows.slice(i, i + 200).map((p) => p.id);
    const [fields] = await db.execute<RowDataPacket[]>(
      `SELECT person_id,key_name,key_value FROM additional_info WHERE person_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`,
      ids,
    );
    for (const x of fields) {
      bytes += Buffer.byteLength(x.key_value ?? '');
      keys.add(x.key_name);
      if (bytes > 12 * 1024 * 1024 || keys.size > 100 || (keys.size + 6) * total > 180000) {
        throw new RequestError(400, '附加字段过多，请缩小导出范围。');
      }
      if (!extra.has(x.person_id)) extra.set(x.person_id, new Map());
      extra.get(x.person_id)!.set(x.key_name, x.key_value);
    }
  }
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('人员名册', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [...columns, ...keys].map((header, i) => ({
    header,
    width: [18, 28, 10, 10, 18, 38][i] || 24,
  }));
  sheet.getColumn(2).numFmt = '@';
  sheet.getRow(1).font = { bold: true };
  for (const p of rows) {
    // Plain strings, not formula or hyperlink objects; preserve leading zeroes.
    sheet.addRow([
      p.name,
      p.idCard,
      p.gender,
      p.age,
      p.birthDate,
      p.address,
      ...Array.from(keys, (key) => extra.get(p.id)?.get(key) ?? null),
    ]);
  }
  return { total, book };
}
export function directory(pool: Pool) {
  const router = Router();
  router.post('/search', limit(60, 60_000), async (req, res) => {
    const user = current(res);
    const trash = req.body?.trash === true;
    if (trash && !user.permissions.includes('trash')) throw new RequestError(403, '无回收站权限。');
    const plan = buildFilter(req.body, user, trash);
    const page = pageNumber(req.body?.page);
    const { rows, total } = await transaction(pool, (db) => find(db, plan, page, pageSize));
    await audit(
      pool,
      user.username,
      clientIp(req),
      'search',
      `${trash ? '回收站，' : ''}匹配 ${total} 条，第 ${page} 页`,
    );
    res.json({
      items: rows.map((row) => ({
        ...masked(row),
        match: matchLabel(row.score),
        ...(trash && { deletedBy: row.deletedBy, deletedAt: row.deletedAt?.replace(' ', 'T') + 'Z' }),
      })),
      total,
      page,
      pageSize,
    });
  });
  router.post('/export', requireRight('export'), limit(3, 60_000), async (req, res) => {
    const plan = buildFilter(req.body, current(res));
    const { total, book } = await transaction(pool, (db) => exportRecords(db, plan));
    const buffer = await book.xlsx.writeBuffer();
    await audit(pool, current(res).username, clientIp(req), 'export', `导出完整档案 ${total} 条`);
    res.attachment('directory.xlsx').send(Buffer.from(buffer));
  });
  router.get('/logs', requireRight('logs'), async (req, res) => {
    const page = pageNumber(req.query.page);
    const action = req.query.action ?? '';
    if (typeof action !== 'string' || (action && !Object.hasOwn(actionNames, action)))
      throw new RequestError(400, '未知的日志类型。');
    const filter = action ? 'WHERE action=?' : '';
    const values = action ? [action] : [];
    const [counts] = await pool.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM audit_events ${filter}`,
      values,
    );
    const [items] = await pool.execute<RowDataPacket[]>(
      `SELECT id, actor, action, ip, summary,
      DATE_FORMAT(occurred_at, '%Y-%m-%dT%H:%i:%sZ') AS occurredAt FROM audit_events ${filter}
      ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      values,
    );
    res.json({ items, page, pageSize, total: Number(counts[0].total) });
  });
  return router;
}
