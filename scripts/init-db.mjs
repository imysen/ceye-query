import { migrate } from './migrate.mjs';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {
  createDatabase,
  hasCardIndex,
  requireSchema,
  settings,
  transaction,
} from '../dist/backend/src/utils/db.js';
import { accountName, passwordHash } from '../dist/backend/src/routes/auth.js';

async function account(pool, username, role, supplied, reset) {
  if (!accountName.test(username ?? '') || !['admin', 'viewer'].includes(role)) {
    throw new Error(
      '用法：pnpm user:set 用户名 admin或viewer（用户名限 3-48 位英文、数字、点、下划线或短横线）',
    );
  }
  const password = supplied || randomBytes(18).toString('base64url');
  const hash = await passwordHash(password);
  await transaction(pool, async (db) => {
    const [admins] = await db.query("SELECT id FROM app_users WHERE role='admin' AND enabled=1 FOR UPDATE");
    const [users] = await db.execute('SELECT id, role FROM app_users WHERE username=? FOR UPDATE', [username]);
    const user = users[0];
    if (!user) {
      await db.execute('INSERT INTO app_users(username,password_hash,role) VALUES (?,?,?)', [
        username,
        hash,
        role,
      ]);
    } else if (reset) {
      if (role !== 'admin' && admins.some((a) => a.id === user.id) && admins.length <= 1)
        throw new Error('不能降级最后一个管理员。');
      await db.execute('UPDATE app_users SET password_hash=?,role=?,role_id=NULL,enabled=1 WHERE id=?', [
        hash,
        role,
        user.id,
      ]);
      await db.execute('DELETE FROM app_sessions WHERE user_id=?', [user.id]);
    } else {
      throw new Error('账号 admin 已存在且不是管理员，请用 pnpm user:set 恢复。');
    }
  });
  console.log(`账号 ${username}（${role}）已设置。`);
  if (!supplied) console.log(`随机密码（只显示一次，请妥善保存）：${password}`);
}
async function init() {
  const config = settings();
  const pool = createDatabase(config);
  try {
    if (process.argv[2] === 'account') {
      await account(pool, process.argv[3], process.argv[4], process.env.ACCOUNT_PASSWORD, true);
      return;
    }
    try {
      await pool.query('SELECT 1');
    } catch (error) {
      if (error.code !== 'ER_BAD_DB_ERROR') throw error;
      const { database, ...options } = config.database;
      const server = await mysql.createConnection(options);
      try {
        await server.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', [database]);
      } finally {
        await server.end();
      }
    }
    const sql = await readFile(new URL('../database/init.sql', import.meta.url), 'utf8');
    for (const statement of sql.split(';')) if (statement.trim()) await pool.query(statement);
    if (!(await hasCardIndex(pool))) {
      const [invalid] = await pool.query(`SELECT 1 FROM persons GROUP BY id_card
        HAVING COUNT(*)>1 OR TRIM(id_card)='' OR id_card IS NULL LIMIT 1`);
      if (invalid.length)
        throw new Error('旧表存在空白或重复证件号。未修改人员记录，请先备份并核对，或使用新库。');
      await pool.query('ALTER TABLE persons ADD UNIQUE KEY uq_person_idcard (id_card)');
    }
    await migrate(pool);
    const [users] = await pool.query("SELECT id FROM app_users WHERE role='admin' LIMIT 1");
    if (!users.length) await account(pool, 'admin', 'admin', process.env.INITIAL_ADMIN_PASSWORD, false);
    await requireSchema(pool);
    console.log('MySQL 初始化完成，已有账号和人员记录均保留。');
  } finally {
    await pool.end();
  }
}
init().catch((error) => {
  console.error(error.code ? `MySQL 操作失败：${error.code}。请检查连接、权限和表结构。` : error.message);
  process.exitCode = 1;
});
