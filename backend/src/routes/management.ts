import { Router } from 'express';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { allRights, needsDetail, type Right } from '../../../shared/contracts.js';
import { audit, integer, RequestError, transaction } from '../utils/db.js';
import { field } from '../utils/records.js';
import { accountName, adminOnly, clientIp, current, limit, passwordHash } from './auth.js';

export function validateRights(raw: unknown): Right[] {
  if (!Array.isArray(raw) || raw.some((right) => !allRights.includes(right)))
    throw new RequestError(400, '未知的角色权限。');
  const grants = [...new Set<Right>(raw)];
  if (needsDetail.some((right) => grants.includes(right)) && !grants.includes('detail')) {
    throw new RequestError(400, '编辑、回收、历史与导出需要完整档案权限。');
  }
  if (grants.includes('trash') && !grants.includes('advanced'))
    throw new RequestError(400, '回收站需要浏览名册权限。');
  return grants;
}
async function lockAdmin(db: PoolConnection, token: Buffer) {
  // Serialize permission changes and reject stale admin sessions after waiting.
  await db.query("SELECT id FROM app_users WHERE role='admin' AND enabled=1 ORDER BY id FOR UPDATE");
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT u.id FROM app_users u JOIN app_sessions s ON s.user_id=u.id
    WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP() AND u.role='admin' AND u.enabled=1 FOR UPDATE`,
    [token],
  );
  if (!rows.length) throw new RequestError(401, '请重新登录。');
}
export function management(pool: Pool) {
  const router = Router();
  router.get('/devices', async (_req, res) => {
    const admin = current(res).role === 'admin';
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT s.device_id AS id,u.username,s.agent,s.ip,
      DATE_FORMAT(s.last_seen,'%Y-%m-%dT%H:%i:%sZ') AS lastSeen,DATE_FORMAT(s.expires_at,'%Y-%m-%dT%H:%i:%sZ') AS expiresAt
      FROM app_sessions s JOIN app_users u ON s.user_id=u.id WHERE s.expires_at>UTC_TIMESTAMP()
      ${admin ? '' : 'AND u.id=?'} ORDER BY s.last_seen DESC`,
      admin ? [] : [current(res).id],
    );
    res.json(rows.map((row) => ({ ...row, current: row.id === res.locals.device })));
  });
  router.post('/devices/revoke', limit(20, 60_000), async (req, res) => {
    const id = field(req.body?.id, 32, '设备编号', true);
    if (id === res.locals.device) throw new RequestError(400, '请使用退出登录注销当前设备。');
    const user = current(res);
    await transaction(pool, async (db) => {
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT u.username,u.id FROM app_sessions s JOIN app_users u ON s.user_id=u.id
        WHERE s.device_id=? FOR UPDATE`,
        [id],
      );
      if (!rows.length || (user.role !== 'admin' && user.id !== rows[0].id))
        throw new RequestError(404, '未找到该设备。');
      await db.execute('DELETE FROM app_sessions WHERE device_id=?', [id]);
      await audit(db, user.username, clientIp(req), 'session', `注销 ${rows[0].username} 的一个会话`);
    });
    res.sendStatus(204);
  });
  router.get('/users', adminOnly, async (_req, res) => {
    const [users] = await pool.query(`SELECT u.id,username,role,role_id AS roleId,enabled,
      DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%sZ') AS createdAt,
      (SELECT COUNT(*) FROM app_sessions s WHERE s.user_id=u.id AND s.expires_at>UTC_TIMESTAMP()) AS sessions
      FROM app_users u ORDER BY u.id`);
    const [roles] = await pool.query<
      RowDataPacket[]
    >(`SELECT id,name,permissions,(SELECT COUNT(*) FROM app_users u WHERE u.role_id=r.id) AS members
      FROM custom_roles r ORDER BY id`);
    res.json({ users, roles: roles.map((row) => ({ ...row, permissions: JSON.parse(row.permissions) })) });
  });
  router.post('/users', adminOnly, limit(20, 60_000), async (req, res) => {
    const { id, username, role, roleId, enabled, password } = req.body ?? {};
    const target = id == null ? null : integer(id, 1, 2147483647, '用户编号');
    const actor = current(res);
    if (target === actor.id) throw new RequestError(403, '不能修改自己的角色或状态，请通过账号菜单修改密码。');
    if (typeof username !== 'string' || !accountName.test(username))
      throw new RequestError(400, '账号限 3–48 位字母、数字、点、下划线或短横线。');
    if (!['admin', 'viewer'].includes(role) || typeof enabled !== 'boolean')
      throw new RequestError(400, '角色或状态不正确。');
    const custom = roleId == null ? null : integer(roleId, 1, 2147483647, '角色编号');
    if (custom && role === 'admin') throw new RequestError(400, '管理员不能同时分配自定义角色。');
    const hash = !target || password ? await passwordHash(password) : null;
    await transaction(pool, async (db) => {
      await lockAdmin(db, res.locals.tokenHash);
      if (custom) {
        const [roles] = await db.execute<RowDataPacket[]>('SELECT id FROM custom_roles WHERE id=? FOR UPDATE', [
          custom,
        ]);
        if (!roles.length) throw new RequestError(400, '角色不存在。');
      }
      if (target) {
        const [found] = await db.execute<RowDataPacket[]>(
          'SELECT username FROM app_users WHERE id=? FOR UPDATE',
          [target],
        );
        if (found[0]?.username !== username) throw new RequestError(409, '用户已变化，请刷新后重试。');
        await db.execute(
          'UPDATE app_users SET role=?,role_id=?,enabled=?,password_hash=COALESCE(?,password_hash) WHERE id=?',
          [role, custom, enabled, hash, target],
        );
        await db.execute('DELETE FROM app_sessions WHERE user_id=?', [target]);
      } else {
        await db.execute(
          'INSERT INTO app_users(username,password_hash,role,role_id,enabled) VALUES (?,?,?,?,?)',
          [username, hash, role, custom, enabled],
        );
      }
      await audit(
        db,
        actor.username,
        clientIp(req),
        'user',
        `${target ? '更新' : '新增'}账号 ${username} · ${enabled ? '启用' : '禁用'} · ${custom ? `角色 #${custom}` : role}${hash && target ? ' · 重置密码' : ''}`,
      );
    });
    res.sendStatus(204);
  });
  router.post('/roles', adminOnly, limit(20, 60_000), async (req, res) => {
    const id = req.body?.id == null ? null : integer(req.body.id, 1, 2147483647, '角色编号');
    const name = field(req.body?.name, 40, '角色名', true);
    if (['管理员', '查询员', 'admin', 'viewer'].includes(name.toLowerCase()))
      throw new RequestError(400, '请勿使用系统角色名。');
    const remove = req.body.remove === true;
    const rights = JSON.stringify(validateRights(req.body.permissions));
    await transaction(pool, async (db) => {
      await lockAdmin(db, res.locals.tokenHash);
      if (id) {
        const [rows] = await db.execute<RowDataPacket[]>(
          'SELECT name FROM custom_roles WHERE id=? FOR UPDATE',
          [id],
        );
        if (!rows.length) throw new RequestError(404, '自定义角色不存在。');
        if (remove) {
          const [members] = await db.execute<RowDataPacket[]>(
            'SELECT id FROM app_users WHERE role_id=? LIMIT 1 FOR UPDATE',
            [id],
          );
          if (members.length || rows[0].name !== name)
            throw new RequestError(409, '角色仍在使用或名称已变更。');
          await db.execute('DELETE FROM custom_roles WHERE id=?', [id]);
        } else {
          await db.execute('UPDATE custom_roles SET name=?,permissions=? WHERE id=?', [name, rights, id]);
          await db.execute(
            'DELETE FROM app_sessions WHERE user_id IN (SELECT id FROM app_users WHERE role_id=?)',
            [id],
          );
        }
      } else if (!remove) {
        await db.execute('INSERT INTO custom_roles(name,permissions) VALUES (?,?)', [name, rights]);
      } else throw new RequestError(400, '请选择角色。');
      await audit(
        db,
        current(res).username,
        clientIp(req),
        'role',
        `${remove ? '删除' : id ? '更新' : '新增'}角色 ${name}`,
      );
    });
    res.sendStatus(204);
  });
  return router;
}
