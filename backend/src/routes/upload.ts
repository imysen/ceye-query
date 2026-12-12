import { Worker } from 'node:worker_threads';
import { Router } from 'express';
import multer from 'multer';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { requireRight, current, clientIp, limit } from './auth.js';
import { getRecord, lockDirectory, saveRecord } from '../utils/records.js';
import { audit, transaction, RequestError } from '../utils/db.js';
import { template, type ImportRow } from '../utils/excel.js';

function parseFile(buffer: Buffer) {
  return new Promise<ImportRow[]>((resolve, reject) => {
    const worker = new Worker(new URL('../utils/parser.js', import.meta.url), {
      workerData: buffer,
      resourceLimits: { maxOldGenerationSizeMb: 192 },
    });
    const timer = setTimeout(() => {
      reject(new RequestError(400, '文件解析超时，请减少行数或格式后再试。'));
      void worker.terminate();
    }, 20_000);
    worker.once('message', (result) => {
      clearTimeout(timer);
      if (result.error) reject(new RequestError(400, result.error));
      else resolve(result.rows);
    });
    worker.once('error', () => reject(new RequestError(400, '无法读取工作簿，请简化表格后重试。')));
    worker.once('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new RequestError(400, '工作簿处理异常。'));
    });
  });
}

export function imports(pool: Pool) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024,
      files: 1,
      fields: 1,
      fieldSize: 40,
      parts: 3,
    },
  });
  let active = false;
  router.get('/template', requireRight('import'), async (_req, res) => {
    res.attachment('directory-template.xlsx').send(Buffer.from(await template()));
  });
  router.post('/upload', requireRight('import'), limit(12, 60_000), upload.single('file'), async (req, res) => {
    if (!req.file?.size || !/\.xlsx$/i.test(req.file.originalname))
      throw new RequestError(400, '请选择非空的 .xlsx 文件。');
    if (active) throw new RequestError(409, '另一份名单正在导入，请稍后重试。');
    active = true;
    try {
      const mode = req.body?.mode ?? 'skip';
      if (!['skip', 'overwrite'].includes(mode)) throw new RequestError(400, '未知的重复处理方式。');
      const actor = current(res);
      if (mode === 'overwrite' && !actor.permissions.includes('write'))
        throw new RequestError(403, '覆盖导入需要编辑权限。');
      const rows = await parseFile(req.file.buffer);
      const report = await transaction(pool, async (db) => {
        await lockDirectory(db, res.locals.tokenHash);
        let imported = 0;
        let updated = 0;
        const seen = new Set<string>();
        for (const row of rows) {
          if (seen.has(row.idCard)) continue;
          seen.add(row.idCard);
          const [matches] = await db.execute<RowDataPacket[]>(
            'SELECT id,deleted_at FROM persons WHERE id_card=?',
            [row.idCard],
          );
          const match = matches[0];
          if (match && (match.deleted_at || mode === 'skip')) continue;
          const before = match ? await getRecord(db, match.id) : undefined;
          await saveRecord(db, actor.username, row, 'import', before);
          if (match) updated++;
          else imported++;
        }
        const skipped = rows.length - imported - updated;
        await audit(
          db,
          actor.username,
          clientIp(req),
          'import',
          `新增 ${imported} 条，覆盖 ${updated} 条，跳过 ${skipped} 条`,
        );
        return { imported, skipped, total: rows.length, ...(mode === 'overwrite' && { updated }) };
      });
      res.json(report);
    } finally {
      active = false;
    }
  });
  return router;
}
