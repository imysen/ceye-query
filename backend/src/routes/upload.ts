import { Worker } from 'node:worker_threads';
import { Router } from 'express';
import multer from 'multer';
import type { Pool, ResultSetHeader } from 'mysql2/promise';
import { adminOnly, current, clientIp, limit } from './auth.js';
import { audit, transaction, RequestError } from '../utils/db.js';
import { template, type ImportRow } from '../utils/excel.js';

function parseFile(buffer: Buffer) {
  return new Promise<ImportRow[]>((resolve, reject) => {
    const worker = new Worker(new URL('../utils/parser.js', import.meta.url), {
      workerData: buffer, resourceLimits: { maxOldGenerationSizeMb: 192 },
    });
    const timer = setTimeout(() => {
      reject(new RequestError(400, '文件解析超时，请减少行数或格式后再试。'));
      void worker.terminate();
    }, 20_000);
    worker.once('message', result => {
      clearTimeout(timer);
      if (result.error) reject(new RequestError(400, result.error));
      else resolve(result.rows);
    });
    worker.once('error', () => reject(new RequestError(400, '无法读取工作簿，请简化表格后重试。')));
    worker.once('exit', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new RequestError(400, '工作簿处理异常。'));
    });
  });
}

export function imports(pool: Pool) {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: {
    fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2,
  } });
  let active = false;
  router.get('/template', adminOnly, async (_req, res) => {
    res.attachment('directory-template.xlsx').send(Buffer.from(await template()));
  });
  router.post('/upload', adminOnly, limit(12, 60_000), upload.single('file'), async (req, res) => {
    if (!req.file?.size || !/\.xlsx$/i.test(req.file.originalname)) throw new RequestError(400, '请选择非空的 .xlsx 文件。');
    if (active) throw new RequestError(409, '另一份名单正在导入，请稍后重试。');
    active = true;
    try {
      const rows = await parseFile(req.file.buffer);
      const report = await transaction(pool, async db => {
        let imported = 0;
        for (const row of rows) {
          let id: number;
          try {
            const [result] = await db.execute<ResultSetHeader>(`INSERT INTO persons (name,id_card,gender,age,birth_date,address) VALUES (?,?,?,?,?,?)`,
              [row.name, row.idCard, row.gender, row.age, row.birthDate, row.address]);
            id = result.insertId;
          } catch (error) {
            if ((error as { code?: string }).code === 'ER_DUP_ENTRY') continue;
            throw error;
          }
          if (row.extra.length) {
            const slots = row.extra.map(() => '(?,?,?)').join(',');
            await db.execute(`INSERT INTO additional_info (person_id,key_name,key_value) VALUES ${slots}`,
              row.extra.flatMap(([key, value]) => [id, key, value]));
          }
          imported++;
        }
        const skipped = rows.length - imported;
        await audit(db, current(res).username, clientIp(req), 'import', `新增 ${imported} 条，跳过重复 ${skipped} 条`);
        return { imported, skipped, total: rows.length };
      });
      res.json(report);
    } finally { active = false; }
  });
  return router;
}
