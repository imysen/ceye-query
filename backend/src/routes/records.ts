import { Router } from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { audit, RequestError, transaction } from '../utils/db.js';
import {
  assertVersion,
  changed,
  getRecord,
  lockDirectory,
  pageNumber,
  pageSize,
  parsePerson,
  recordId,
  saveRecord,
} from '../utils/records.js';
import { revision } from '../utils/names.js';
import { clientIp, current, limit, requireRight } from './auth.js';

export function records(pool: Pool) {
  const router = Router();
  router.get('/people/:id', requireRight('detail'), limit(40, 60_000), async (req, res) => {
    const id = recordId(req.params.id);
    const user = current(res);
    const person = await transaction(pool, async (db) => {
      const row = await getRecord(db, id, user.permissions.includes('trash'));
      await audit(db, user.username, clientIp(req), 'detail', `查看档案 #${id}`);
      return row;
    });
    res.json(person);
  });
  router.get('/people/:id/history', requireRight('history'), limit(40, 60_000), async (req, res) => {
    const id = recordId(req.params.id);
    const page = pageNumber(req.query.page);
    const user = current(res);
    await getRecord(pool, id, user.permissions.includes('trash'));
    const [count] = await pool.execute<RowDataPacket[]>(
      'SELECT COUNT(*) AS n FROM record_changes WHERE person_id=?',
      [id],
    );
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id,actor,action,before_json,after_json,DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%sZ') AS time
      FROM record_changes WHERE person_id=? ORDER BY id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      [id],
    );
    await audit(pool, user.username, clientIp(req), 'history', `查看档案 #${id} 的修改历史`);
    res.json({
      items: rows.map(({ before_json, after_json, ...event }) => ({
        ...event,
        before: before_json && JSON.parse(before_json),
        after: after_json && JSON.parse(after_json),
      })),
      total: count[0].n,
      page,
      pageSize,
    });
  });
  router.post(['/people', '/people/:id'], requireRight('write'), limit(40, 60_000), async (req, res) => {
    const id = req.params.id ? recordId(req.params.id) : null;
    const row = parsePerson(req.body);
    const actor = current(res).username;
    const data = await transaction(pool, async (db) => {
      await lockDirectory(db, res.locals.tokenHash);
      const before = id ? await getRecord(db, id) : undefined;
      if (before) assertVersion(before, req.body.revision);
      const action = before ? 'edit' : 'create';
      const after = await saveRecord(db, actor, row, action, before);
      await audit(db, actor, clientIp(req), action, `${before ? '修改' : '新增'}档案 #${after.id}`);
      return after;
    });
    res.json(data);
  });
  router.post(['/trash', '/recover'], requireRight('trash'), limit(30, 60_000), async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 100)
      throw new RequestError(400, '一次请选择 1 到 100 条记录。');
    const action = req.path === '/trash' ? 'trash' : 'recover';
    const actor = current(res).username;
    await transaction(pool, async (db) => {
      await lockDirectory(db, res.locals.tokenHash);
      for (const item of items) {
        const id = recordId(item?.id);
        const before = await getRecord(db, id, true);
        assertVersion(before, item.revision);
        if (!!before.deletedAt !== (action === 'recover'))
          throw new RequestError(409, '档案状态已变化，请刷新。');
        if (action === 'trash') {
          await db.execute('UPDATE persons SET deleted_at=UTC_TIMESTAMP(),deleted_by=?,revision=? WHERE id=?', [
            actor,
            revision(),
            id,
          ]);
        } else {
          await db.execute('UPDATE persons SET deleted_at=NULL,deleted_by=NULL,revision=? WHERE id=?', [
            revision(),
            id,
          ]);
        }
        await changed(db, actor, action, before, await getRecord(db, id, true));
      }
      await audit(
        db,
        actor,
        clientIp(req),
        action,
        `${action === 'trash' ? '移入回收站' : '恢复档案'} ${items.length} 条`,
      );
    });
    res.json({ count: items.length });
  });
  return router;
}
