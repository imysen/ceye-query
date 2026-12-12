import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Action, Details, Extra } from '../../../shared/contracts.js';
import { RequestError, integer } from './db.js';
import { aliases, columns, excelDate, type ImportRow } from './excel.js';
import { nameIndex, revision } from './names.js';

export const ageSql =
  'COALESCE(TIMESTAMPDIFF(YEAR, p.birth_date, DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)), p.age)';
export const projection = `p.id,p.name,p.gender,p.id_card AS idCard,p.birth_date AS birthDate,p.address,
  ${ageSql} AS age,p.revision,p.deleted_at AS deletedAt,p.deleted_by AS deletedBy`;
export const pageSize = 20;
export type Db = Pool | PoolConnection;
export const recordId = (id: unknown) => integer(id, 1, 2147483647, '档案编号');
export const pageNumber = (page: unknown) => integer(page ?? 1, 1, 1_000_000, '页码');

export function field(value: unknown, max: number, label: string, required = false) {
  const text = value ?? '';
  if (
    typeof text !== 'string' ||
    (required && !text.trim()) ||
    text.trim().length > max ||
    /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(text)
  ) {
    throw new RequestError(400, `${label}格式有误，${required ? '不能为空，' : ''}最多 ${max} 个字符。`);
  }
  return text.trim();
}
export function parsePerson(raw: Record<string, unknown>): ImportRow {
  const name = field(raw?.name, 100, '姓名', true);
  const idCard = field(raw.idCard, 20, '证件号', true).toUpperCase();
  if (!/^[A-Z0-9-]{3,20}$/.test(idCard))
    throw new RequestError(400, '证件号应为 3 至 20 位字母、数字或短横线。');
  const gender = field(raw.gender, 10, '性别') || null;
  const address = field(raw.address, 500, '住址') || null;
  const age = raw.age == null || raw.age === '' ? null : integer(raw.age, 0, 150, '年龄');
  const date = field(raw.birthDate, 12, '出生日期');
  const birthDate = date ? excelDate(date, 1) : null;
  const extra: ImportRow['extra'] = [];
  const keys = new Set([...columns, ...aliases.keys()]);
  const pairs = raw.additional ?? [];
  if (!Array.isArray(pairs) || pairs.length > 28) throw new RequestError(400, '最多可添加 28 个自定义字段。');
  for (const item of pairs) {
    const key = field(item?.key, 50, '字段名', true);
    if (keys.has(key)) throw new RequestError(400, `重复或已保留的字段名：${key}`);
    keys.add(key);
    extra.push([key, field(item.value, 1000, key, true)]);
  }
  return { name, idCard, gender, age: birthDate ? null : age, birthDate, address, extra };
}

// Every directory mutation (including restore/import) takes this lock before reading.
export async function lockDirectory(db: PoolConnection, token: Buffer) {
  const [state] = await db.query<RowDataPacket[]>(
    'SELECT generation FROM directory_state WHERE id=1 FOR UPDATE',
  );
  if (!state.length) throw new Error('Directory state missing');
  const [session] = await db.execute<RowDataPacket[]>(
    'SELECT user_id FROM app_sessions WHERE token_hash=? AND expires_at>UTC_TIMESTAMP() FOR UPDATE',
    [token],
  );
  if (!session.length) throw new RequestError(401, '账号状态发生变化，请重新登录。');
  await db.query('UPDATE directory_state SET generation=generation+1 WHERE id=1');
  return Number(state[0].generation);
}
export async function getRecord(db: Db, id: number, includeTrash = false): Promise<Details> {
  const [rows] = await db.execute<(RowDataPacket & Details)[]>(
    `SELECT ${projection} FROM persons p WHERE p.id=? ${includeTrash ? '' : 'AND p.deleted_at IS NULL'}`,
    [id],
  );
  if (!rows.length) throw new RequestError(404, '未找到这条档案。');
  const [additional] = await db.execute<(RowDataPacket & Extra)[]>(
    'SELECT key_name AS `key`,key_value AS `value` FROM additional_info WHERE person_id=? ORDER BY id',
    [id],
  );
  return { ...rows[0], additional };
}
export async function changed(
  db: PoolConnection,
  actor: string,
  action: Action,
  before: Details | null,
  after: Details | null,
) {
  await db.execute(
    `INSERT INTO record_changes (person_id,actor,action,before_json,after_json,occurred_at)
    VALUES (?,?,?,?,?,UTC_TIMESTAMP())`,
    [before?.id ?? after!.id, actor, action, before && JSON.stringify(before), after && JSON.stringify(after)],
  );
}
export function assertVersion(before: Details, expected: unknown) {
  if (!expected || expected !== before.revision)
    throw new RequestError(409, '档案已被其他人修改，请刷新后再操作。');
}
export async function saveRecord(
  db: PoolConnection,
  actor: string,
  row: ImportRow,
  action: 'create' | 'edit' | 'import',
  before?: Details,
) {
  const values = [
    row.name,
    row.idCard,
    row.gender,
    row.age,
    row.birthDate,
    row.address,
    ...nameIndex(row.name),
    revision(),
  ];
  let id: number;
  if (before) {
    id = before.id;
    await db.execute(
      `UPDATE persons SET name=?,id_card=?,gender=?,age=?,birth_date=?,address=?,name_pinyin=?,name_initials=?,revision=? WHERE id=?`,
      [...values, id],
    );
    await db.execute('DELETE FROM additional_info WHERE person_id=?', [id]);
  } else {
    const [result] = await db.execute<ResultSetHeader>(
      `INSERT INTO persons (name,id_card,gender,age,birth_date,address,name_pinyin,name_initials,revision)
      VALUES (?,?,?,?,?,?,?,?,?)`,
      values,
    );
    id = result.insertId;
  }
  if (row.extra.length) {
    await db.execute(
      `INSERT INTO additional_info(person_id,key_name,key_value) VALUES ${row.extra.map(() => '(?,?,?)').join(',')}`,
      row.extra.flatMap(([key, value]) => [id, key, value]),
    );
  }
  const after = await getRecord(db, id);
  await changed(db, actor, action, before ?? null, after);
  return after;
}
