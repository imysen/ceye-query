import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, readdir, unlink, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { Backup, Details } from '../../../shared/contracts.js';
import { audit, type Settings, transaction, RequestError } from '../utils/db.js';
import { changed, lockDirectory, projection } from '../utils/records.js';
import { nameIndex, revision } from '../utils/names.js';
import { adminOnly, clientIp, current, limit, verifyPassword } from './auth.js';

// Only authenticated, locally-created directory snapshots can be restored. No SQL upload.
type SnapshotRow = Details & { storedAge: number | null };
const maxSize = 24 * 1024 * 1024;
const headerSize = 512;
const tooLarge = () => new RequestError(400, '名册超过在线快照容量，请单独备份数据库。');
const unreadable = () => new RequestError(409, '无法验证快照，请检查备份密钥及文件完整性。');
const idFormat = /^[0-9a-f]{32}$/;
const filename = (dir: string, id: string) => path.join(dir, `${id}.qsb`);
async function snapshot(db: PoolConnection) {
  const [size] = await db.query<
    RowDataPacket[]
  >(`SELECT (SELECT COUNT(*) FROM persons) AS people,COUNT(*) AS extras,
    SUM(LENGTH(key_value)+LENGTH(key_name)) AS extraBytes,(SELECT SUM(LENGTH(COALESCE(address,''))+LENGTH(name)) FROM persons) AS mainBytes FROM additional_info`);
  if (
    size[0].people > 20000 ||
    size[0].extras > 120000 ||
    Number(size[0].extraBytes) + Number(size[0].mainBytes) > maxSize
  )
    throw tooLarge();
  const [rows] = await db.query<(RowDataPacket & SnapshotRow)[]>(
    `SELECT ${projection},p.age AS storedAge FROM persons p ORDER BY id`,
  );
  const [fields] = await db.query<RowDataPacket[]>(
    'SELECT person_id,key_name,key_value FROM additional_info ORDER BY id',
  );
  const people = new Map<number, SnapshotRow>();
  for (const row of rows) people.set(row.id, { ...row, additional: [] });
  for (const x of fields) people.get(x.person_id)!.additional.push({ key: x.key_name, value: x.key_value });
  return [...people.values()];
}
async function save(config: Settings, rows: SnapshotRow[], actor: string, kind: Backup['kind']) {
  const data = Buffer.from(JSON.stringify(rows));
  if (data.length > maxSize) throw tooLarge();
  const id = revision();
  const deleted = rows.filter((row) => row.deletedAt).length;
  const meta = {
    id,
    kind,
    actor,
    count: rows.length - deleted,
    deleted,
    time: new Date().toISOString(),
    bytes: data.length + headerSize + 28,
  };
  const header = Buffer.from(JSON.stringify(meta).padEnd(headerSize));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(config.backupKey, 'hex'), iv);
  cipher.setAAD(header);
  const body = Buffer.concat([header, iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  const file = filename(config.backupDir, id);
  await writeFile(file + '.part', body, { mode: 0o600, flag: 'wx' });
  await rename(file + '.part', file);
  return meta;
}
async function readSnapshot(config: Settings, id: string) {
  try {
    const bytes = await readFile(filename(config.backupDir, id));
    const header = bytes.subarray(0, headerSize);
    const decipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(config.backupKey, 'hex'),
      bytes.subarray(headerSize, headerSize + 12),
      { authTagLength: 16 },
    );
    decipher.setAAD(header);
    decipher.setAuthTag(bytes.subarray(-16));
    const data = Buffer.concat([decipher.update(bytes.subarray(headerSize + 12, -16)), decipher.final()]);
    if (JSON.parse(header.toString()).id !== id) throw unreadable();
    const people: SnapshotRow[] = JSON.parse(data.toString());
    if (!Array.isArray(people) || people.some((row) => !Number.isSafeInteger(row.id) || row.id <= 0))
      throw unreadable();
    return people;
  } catch {
    throw unreadable();
  }
}
async function list(config: Settings) {
  await mkdir(config.backupDir, { recursive: true, mode: 0o700 });
  const files = (await readdir(config.backupDir)).filter((name) => /^[a-f0-9]{32}\.qsb$/.test(name));
  const items: Backup[] = [];
  for (const file of files) {
    const handle = await open(path.join(config.backupDir, file), 'r');
    try {
      const header = Buffer.alloc(headerSize);
      await handle.read(header, 0, headerSize, 0);
      const meta = JSON.parse(header.toString());
      const size = (await handle.stat()).size;
      if (`${meta.id}.qsb` !== file || size !== meta.bytes || size > maxSize + headerSize + 28)
        throw unreadable();
      items.push(meta);
    } catch {
      throw unreadable();
    } finally {
      await handle.close();
    }
  }
  return items.sort((a, b) => b.time.localeCompare(a.time));
}
async function restore(db: PoolConnection, actor: string, prior: SnapshotRow[], rows: SnapshotRow[]) {
  // DELETE, not TRUNCATE: the whole data swap and its history must roll back together.
  await db.query('DELETE FROM additional_info');
  await db.query('DELETE FROM persons');
  const before = new Map(prior.map((p) => [p.id, p]));
  for (const p of rows) {
    await db.execute(
      `INSERT INTO persons (id,name,id_card,gender,age,birth_date,address,deleted_at,deleted_by,name_pinyin,name_initials,revision)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        p.id,
        p.name,
        p.idCard,
        p.gender,
        p.storedAge,
        p.birthDate,
        p.address,
        p.deletedAt ?? null,
        p.deletedBy ?? null,
        ...nameIndex(p.name),
        revision(),
      ],
    );
    if (p.additional.length) {
      await db.execute(
        `INSERT INTO additional_info(person_id,key_name,key_value) VALUES ${p.additional.map(() => '(?,?,?)').join(',')}`,
        p.additional.flatMap((x) => [p.id, x.key, x.value]),
      );
    }
    const old = before.get(p.id);
    if (old?.revision !== p.revision) await changed(db, actor, 'restore', old ?? null, p);
    before.delete(p.id);
  }
  for (const p of before.values()) await changed(db, actor, 'restore', p, null);
}
export function backups(pool: Pool, config: Settings) {
  const router = Router();
  router.use('/backups', adminOnly, (_req, _res, next) => {
    const relative = path.relative(path.resolve('frontend/dist'), path.resolve(config.backupDir));
    if (!config.backupKey || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))) {
      throw new RequestError(503, '请在服务器配置独立的 BACKUP_KEY 和非公开备份目录。');
    }
    next();
  });
  router.get('/backups', async (_req, res) => {
    const [rows] = await pool.query<RowDataPacket[]>('SELECT generation FROM directory_state WHERE id=1');
    res.json({ generation: rows[0].generation, items: await list(config) });
  });
  router.post('/backups', limit(8, 60_000), async (req, res) => {
    const actor = current(res).username;
    const item = await transaction(pool, async (db) => {
      await lockDirectory(db, res.locals.tokenHash);
      if ((await list(config)).length >= 50) throw new RequestError(409, '已达 50 份快照，请先归档旧备份。');
      const meta = await save(config, await snapshot(db), actor, 'manual');
      await audit(
        db,
        actor,
        clientIp(req),
        'backup',
        `创建名册快照 ${meta.id.slice(0, 8)} · ${meta.count} 条在册`,
      );
      return meta;
    });
    res.json(item);
  });
  router.post(
    ['/backups/restore', '/backups/remove'],
    limit(5, 15 * 60_000, true),
    limit(8, 60_000),
    async (req, res) => {
      const { id, password, confirm, generation } = req.body ?? {};
      const remove = req.path === '/backups/remove';
      if (typeof id !== 'string' || !idFormat.test(id) || confirm !== (remove ? '删除快照' : '恢复名册'))
        throw new RequestError(400, '请核对快照并输入确认文字。');
      const user = current(res);
      const [users] = await pool.execute<RowDataPacket[]>('SELECT password_hash FROM app_users WHERE id=?', [
        user.id,
      ]);
      if (
        typeof password !== 'string' ||
        password.length > 128 ||
        !(await verifyPassword(password, users[0].password_hash))
      )
        throw new RequestError(403, '管理员密码不正确。');
      await transaction(pool, async (db) => {
        const currentVersion = await lockDirectory(db, res.locals.tokenHash);
        if (currentVersion !== generation)
          throw new RequestError(409, '名册或快照已有变化，请刷新后重新确认。');
        const files = await list(config);
        if (!files.some((f) => f.id === id)) throw new RequestError(404, '快照不存在。');
        if (remove) {
          await audit(db, user.username, clientIp(req), 'backup', `删除名册快照 ${id.slice(0, 8)}`);
          await unlink(filename(config.backupDir, id));
          return;
        }
        if (files.length >= 55) throw new RequestError(409, '没有空间创建恢复前快照，请先归档。');
        const target = await readSnapshot(config, id);
        const prior = await snapshot(db);
        const safety = await save(config, prior, user.username, 'safety');
        await restore(db, user.username, prior, target);
        await audit(
          db,
          user.username,
          clientIp(req),
          'restore',
          `恢复快照 ${id.slice(0, 8)} · 操作前快照 ${safety.id.slice(0, 8)}`,
        );
      });
      res.sendStatus(204);
    },
  );
  return router;
}
