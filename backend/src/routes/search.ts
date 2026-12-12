import { Router } from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { adminOnly, clientIp, current, limit } from './auth.js';
import { audit, integer, RequestError } from '../utils/db.js';
import type { Person } from '../../../shared/contracts.js';

const projection = `id, name, gender, id_card AS idCard, birth_date AS birthDate, address,
  COALESCE(TIMESTAMPDIFF(YEAR, birth_date, DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)), age) AS age`;
const pageSize = 20;
export function masked(person: Person): Person {
  const card = person.idCard;
  return {
    id: person.id, name: person.name, gender: person.gender, age: person.age,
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

export function directory(pool: Pool) {
  const router = Router();
  router.post('/search', limit(60, 60_000), async (req, res) => {
    const pattern = searchPattern(req.body?.keyword);
    const page = integer(req.body?.page ?? 1, 1, 1_000_000, '页码');
    const user = current(res);
    // 普通账号只能通过姓名或完整证件号匹配，不能逐字猜测地址和证件号。
    const conditions = user.role === 'admin'
      ? "name LIKE ? ESCAPE '!' OR id_card LIKE ? ESCAPE '!' OR address LIKE ? ESCAPE '!'"
      : "name LIKE ? ESCAPE '!' OR id_card=?";
    const values = user.role === 'admin' ? [pattern, pattern, pattern] : [pattern, req.body.keyword.trim()];
    const [counts] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM persons WHERE ${conditions}`, values);
    const total = Number(counts[0].total);
    const [rows] = await pool.execute<(RowDataPacket & Person)[]>(`SELECT ${projection} FROM persons
      WHERE ${conditions} ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, values);
    await audit(pool, user.username, clientIp(req), 'search', `匹配 ${total} 条，第 ${page} 页`);
    res.json({ items: rows.map(masked), total, page, pageSize });
  });
  router.get('/people/:id', adminOnly, limit(40, 60_000), async (req, res) => {
    const id = integer(req.params.id, 1, 2147483647, '档案编号');
    const [people] = await pool.execute<RowDataPacket[]>(`SELECT ${projection} FROM persons WHERE id=?`, [id]);
    if (!people.length) throw new RequestError(404, '未找到这条档案。');
    const [additional] = await pool.execute<RowDataPacket[]>('SELECT key_name AS `key`, key_value AS `value` FROM additional_info WHERE person_id=? ORDER BY id', [id]);
    await audit(pool, current(res).username, clientIp(req), 'detail', `查看档案 #${id}`);
    res.json({ ...people[0], additional });
  });
  router.get('/logs', adminOnly, async (req, res) => {
    const page = integer(req.query.page ?? 1, 1, 1_000_000, '页码');
    const action = req.query.action ?? '';
    if (typeof action !== 'string' || !['', 'login', 'logout', 'search', 'detail', 'import', 'password'].includes(action)) {
      throw new RequestError(400, '未知的日志类型。');
    }
    const filter = action ? 'WHERE action=?' : '';
    const values = action ? [action] : [];
    const [counts] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM audit_events ${filter}`, values);
    const [items] = await pool.execute<RowDataPacket[]>(`SELECT id, actor, action, ip, summary,
      DATE_FORMAT(occurred_at, '%Y-%m-%dT%H:%i:%sZ') AS occurredAt FROM audit_events ${filter}
      ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, values);
    res.json({ items, page, pageSize, total: Number(counts[0].total) });
  });
  return router;
}
