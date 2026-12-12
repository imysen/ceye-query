import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { parse } from 'cookie';
import { Router, type RequestHandler, type Request, type Response } from 'express';
import { limit } from '../utils/limit.js';
export { limit };
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { audit, RequestError, transaction, type Settings } from '../utils/db.js';
import { clearGate } from './gate.js';
import { allRights, type Right, type Account } from '../../../shared/contracts.js';

const cookieName = 'directory_session';
export const accountName = /^[a-zA-Z0-9_.-]{3,48}$/;
export const clientIp = (req: Request) => req.ip || req.socket.remoteAddress || 'unknown';
export const current = (res: Response): Account => res.locals.account;
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function passwordHash(password: string) {
  if (typeof password !== 'string' || password.trim().length < 12 || password.length > 128) {
    throw new RequestError(400, '密码长度须为 12 至 128 个字符。');
  }
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt)).toString('hex')}`;
}

export async function verifyPassword(password: string, stored?: string) {
  const [salt, hash] = stored?.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
  const key = await derive(password, salt);
  return !!stored && timingSafeEqual(key, Buffer.from(hash, 'hex'));
}
const digest = (token: string) => createHash('sha256').update(token).digest();
function requestToken(req: Request) {
  const token = parse(req.headers.cookie ?? '')[cookieName];
  return token && /^[\w-]{43}$/.test(token) ? digest(token) : null;
}

export const userFields = `u.id,u.username,u.role,r.name AS roleName,r.permissions`;
export function accountFrom(row: RowDataPacket, gated: boolean): Account {
  const admin = row.role === 'admin';
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    gated,
    roleName: admin ? '管理员' : row.roleName || '查询员',
    permissions: admin ? allRights : row.permissions ? JSON.parse(row.permissions) : [],
  };
}
export function authenticated(pool: Pool, config: Settings): RequestHandler {
  return async (req, res, next) => {
    const hash = requestToken(req);
    if (!hash) throw new RequestError(401, '请先登录。');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${userFields},s.device_id FROM app_sessions s
      JOIN app_users u ON u.id=s.user_id LEFT JOIN custom_roles r ON u.role_id=r.id
      WHERE s.token_hash=? AND u.enabled=1 AND s.expires_at>UTC_TIMESTAMP()`,
      [hash],
    );
    if (!rows.length) throw new RequestError(401, '登录已过期，请重新登录。');
    res.locals.account = accountFrom(rows[0], !!config.entry);
    res.locals.userId = rows[0].id;
    res.locals.device = rows[0].device_id;
    res.locals.tokenHash = hash;
    await pool.execute(
      'UPDATE app_sessions SET last_seen=UTC_TIMESTAMP() WHERE token_hash=? AND last_seen<UTC_TIMESTAMP()-INTERVAL 60 SECOND',
      [hash],
    );
    next();
  };
}
export function requireRight(right: Right): RequestHandler {
  return (_req, res, next) => {
    if (!current(res).permissions.includes(right)) throw new RequestError(403, '当前账号无此操作权限。');
    next();
  };
}
export const adminOnly: RequestHandler = (_req, res, next) => {
  if (current(res).role !== 'admin') throw new RequestError(403, '此操作仅限管理员。');
  next();
};

export function authentication(pool: Pool, config: Settings) {
  const router = Router();
  const options = { httpOnly: true, secure: config.secure, sameSite: 'strict' as const, path: '/' };
  router.post('/login', limit(8, 15 * 60_000, true), async (req, res) => {
    const { username, password } = req.body ?? {};
    if (
      typeof username !== 'string' ||
      !accountName.test(username) ||
      typeof password !== 'string' ||
      password.length > 128
    ) {
      throw new RequestError(400, '请输入正确的账号和密码。');
    }
    const [users] = await pool.execute<RowDataPacket[]>(
      `SELECT ${userFields},u.password_hash FROM app_users u LEFT JOIN custom_roles r ON u.role_id=r.id WHERE u.username=? AND u.enabled=1`,
      [username],
    );
    const user = users[0];
    if (!(await verifyPassword(password, user?.password_hash)))
      throw new RequestError(401, '账号或密码不正确。');
    const token = randomBytes(32).toString('base64url');
    await pool.query('DELETE FROM app_sessions WHERE expires_at<=UTC_TIMESTAMP() LIMIT 500');
    await transaction(pool, async (db) => {
      const [valid] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM app_users WHERE id=? AND password_hash=? AND enabled=1 FOR UPDATE',
        [user.id, user.password_hash],
      );
      if (!valid.length) throw new RequestError(401, '账号信息已变更，请重新登录。');
      const previous = requestToken(req);
      if (previous) await db.execute('DELETE FROM app_sessions WHERE token_hash=?', [previous]);
      await db.execute(
        'INSERT INTO app_sessions (token_hash,user_id,expires_at,device_id,ip,agent,last_seen) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR),?,?,?,UTC_TIMESTAMP())',
        [
          digest(token),
          user.id,
          config.hours,
          randomBytes(16).toString('hex'),
          clientIp(req),
          (req.get('user-agent') || '').slice(0, 240),
        ],
      );
      await audit(db, user.username, clientIp(req), 'login', '登录成功');
    });
    res.cookie(cookieName, token, { ...options, maxAge: config.hours * 3_600_000 });
    res.json(accountFrom(user, !!config.entry));
  });
  router.use(authenticated(pool, config));
  router.get('/me', (_req, res) => {
    res.json(current(res));
  });
  router.post('/logout', async (req, res) => {
    await pool.execute('DELETE FROM app_sessions WHERE token_hash=?', [res.locals.tokenHash]);
    clearGate(res, config);
    res.clearCookie(cookieName, options);
    await audit(pool, current(res).username, clientIp(req), 'logout', '退出登录');
    res.sendStatus(204);
  });
  router.post('/password', limit(5, 15 * 60_000), async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (
      typeof currentPassword !== 'string' ||
      currentPassword.length > 128 ||
      currentPassword === newPassword
    ) {
      throw new RequestError(400, '请输入当前密码，并设置不同的新密码。');
    }
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT password_hash FROM app_users WHERE id=?', [
      res.locals.userId,
    ]);
    if (!(await verifyPassword(currentPassword, rows[0]?.password_hash)))
      throw new RequestError(400, '当前密码不正确。');
    const hash = await passwordHash(newPassword);
    await transaction(pool, async (db) => {
      const [locked] = await db.execute<RowDataPacket[]>(
        'SELECT password_hash FROM app_users WHERE id=? FOR UPDATE',
        [res.locals.userId],
      );
      if (locked[0]?.password_hash !== rows[0].password_hash) throw new RequestError(409, '账号信息已变更。');
      await db.execute('UPDATE app_users SET password_hash=? WHERE id=?', [hash, res.locals.userId]);
      await db.execute('DELETE FROM app_sessions WHERE user_id=?', [res.locals.userId]);
      await audit(db, current(res).username, clientIp(req), 'password', '密码已修改，所有会话已注销');
    });
    res.clearCookie(cookieName, options).sendStatus(204);
  });
  return router;
}
