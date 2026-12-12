import { parentPort, workerData } from 'node:worker_threads';
import { parseWorkbook } from './excel.js';
import { RequestError } from './db.js';

try {
  const rows = await parseWorkbook(Buffer.from(workerData));
  parentPort?.postMessage({ rows });
} catch (error) {
  parentPort?.postMessage({ error: error instanceof RequestError ? error.message : '工作簿解析失败，请检查格式。' });
}
