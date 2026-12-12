import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import type { Action } from '../../../shared/contracts.js';

export class RequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export function integer(value: unknown, min: number, max: number, label: string): number {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d+$/.test(String(value))
    || Number(value) < min || Number(value) > max) {
    throw new RequestError(400, `${label}须为 ${min} 到 ${max} 之间的整数`);
  }
  return Number(value);
}

export function settings(env = process.env) {
  if (!env.DB_USER || !env.DB_PASSWORD || !env.DB_NAME || !/^[\w-]{1,64}$/.test(env.DB_NAME)) {
    throw new Error('请在 .env 中填写 DB_USER、DB_PASSWORD 和 DB_NAME。库名仅限字母、数字、下划线或连字符。');
  }
  for (const flag of ['COOKIE_SECURE', 'TRUST_PROXY']) {
    if (env[flag] && !['true', 'false'].includes(env[flag])) throw new Error(`${flag} 只能为 true 或 false`);
  }
  if (env.HOST && !['127.0.0.1', 'localhost', '::1'].includes(env.HOST) && env.COOKIE_SECURE !== 'true') {
    throw new Error('非本机监听需要 HTTPS，请设置 COOKIE_SECURE=true 并配置 HTTPS 反向代理。');
  }
  const dbHost = env.DB_HOST || '127.0.0.1';
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(dbHost);
  return {
    host: env.HOST || '127.0.0.1',
    port: integer(env.PORT ?? 3000, 1, 65535, 'PORT'),
    secure: env.COOKIE_SECURE === 'true',
    proxy: env.TRUST_PROXY === 'true',
    hours: integer(env.SESSION_HOURS ?? 8, 1, 24, 'SESSION_HOURS'),
    database: {
      host: dbHost,
      allowPublicKeyRetrieval: loopback,
      ssl: loopback ? undefined : { rejectUnauthorized: true, verifyIdentity: true },
      port: integer(env.DB_PORT ?? 3306, 1, 65535, 'DB_PORT'),
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      charset: 'utf8mb4',
      timezone: 'Z',
      dateStrings: true,
      connectTimeout: 8000,
    },
  };
}
export type Settings = ReturnType<typeof settings>;

export function createDatabase(config: Settings) {
  return mysql.createPool({ ...config.database, connectionLimit: 10, queueLimit: 50 });
}

export async function transaction<T>(pool: Pool, work: (connection: PoolConnection) => Promise<T>) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function audit(db: Pool | PoolConnection, actor: string, ip: string, action: Action, summary: string) {
  await db.execute('INSERT INTO audit_events (actor, ip, action, summary, occurred_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())',
    [actor, ip, action, summary]);
}

export async function requireSchema(db: Pool) {
  const [rows] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND ENGINE = 'InnoDB'
    AND TABLE_NAME IN ('persons', 'additional_info', 'app_users', 'app_sessions', 'audit_events')`);
  if (rows[0].n !== 5) throw new Error('数据库尚未初始化或表不是 InnoDB，请先执行 pnpm db:init。');
  if (!await hasCardIndex(db)) throw new Error('缺少身份证唯一索引，请先运行 pnpm db:init。');
  const [admins] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE role='admin' LIMIT 1");
  if (!admins.length) throw new Error('尚无管理员，请运行 pnpm db:init。');
}

export async function hasCardIndex(db: Pool) {
  const [rows] = await db.query<RowDataPacket[]>(`SELECT INDEX_NAME FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='persons' AND NON_UNIQUE=0
    GROUP BY INDEX_NAME HAVING COUNT(*)=1 AND MIN(COLUMN_NAME)='id_card' AND COUNT(SUB_PART)=0`);
  return rows.length > 0;
}
