import { access } from 'node:fs/promises';
import { createApp } from './app.js';
import { createDatabase, requireSchema, settings } from './utils/db.js';

async function start() {
  const config = settings();
  await access('frontend/dist/index.html').catch(() => { throw new Error('未找到前端文件，请先运行 pnpm build。'); });
  const pool = createDatabase(config);
  try {
    await requireSchema(pool);
    const app = createApp(pool, config);
    const server = app.listen(config.port, config.host, () => {
      console.log(`人员档案服务已启动：${config.host}:${config.port}`);
    });
    server.once('error', error => {
      console.error('无法启动监听：', (error as NodeJS.ErrnoException).code);
      void pool.end();
      process.exitCode = 1;
    });
    const shutdown = () => server.close(() => { void pool.end(); });
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (error) {
    await pool.end();
    throw error;
  }
}
start().catch(error => {
  console.error(error.code ? `启动失败：${error.code}，请检查 MySQL 连接和权限。` : error.message);
  process.exitCode = 1;
});
