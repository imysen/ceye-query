import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import type { Pool } from 'mysql2/promise';
import { RequestError, type Settings } from './utils/db.js';
import { authenticated, authentication } from './routes/auth.js';
import { installGate } from './routes/gate.js';
import { directory } from './routes/search.js';
import { management } from './routes/management.js';
import { dashboard } from './routes/dashboard.js';
import { records } from './routes/records.js';
import { backups } from './routes/backups.js';
import { imports } from './routes/upload.js';

export function createApp(pool: Pool, config: Settings) {
  const app = express();
  app.disable('x-powered-by');
  if (config.proxy) app.set('trust proxy', 'loopback');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: config.secure ? [] : null,
        },
      },
      strictTransportSecurity: config.secure ? undefined : false,
    }),
  );
  app.get('/healthz', async (req, res) => {
    if (
      config.entry &&
      (req.get('x-forwarded-for') ||
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? ''))
    ) {
      res.sendStatus(404);
      return;
    }
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });
  installGate(app, config);
  app.use(
    '/api',
    (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.get('origin');
        if (
          req.get('sec-fetch-site') === 'cross-site' ||
          (origin && origin !== `${req.protocol}://${req.get('host')}`)
        ) {
          throw new RequestError(403, '请求来源不符，请从本站重新打开。');
        }
      }
      next();
    },
    express.json({ limit: '140kb' }),
  );
  app.use('/api/auth', authentication(pool, config));
  app.use(
    '/api',
    authenticated(pool, config),
    directory(pool),
    records(pool),
    imports(pool),
    management(pool),
    dashboard(pool),
    backups(pool, config),
  );
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '接口不存在。' });
  });
  const web = path.resolve('frontend/dist');
  app.use(express.static(web, { index: false, redirect: false }));
  app.get(
    ['/', '/login', '/admin', '/logs', '/recycle', '/dashboard', '/users', '/devices', '/backups'],
    (_req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile(path.join(web, 'index.html'));
    },
  );
  app.use((_req, res) => {
    res.status(404).type('text').send('页面不存在');
  });
  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof RequestError) res.status(error.status).json({ error: error.message });
    else if (error.code === 'ER_DUP_ENTRY')
      res.status(409).json({ error: '记录已存在，请核对证件号（含回收站）、账号或角色名称。' });
    else if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      res
        .status(tooLarge ? 413 : 400)
        .json({ error: tooLarge ? '文件不能超过 5 MB。' : '请一次选择一个 .xlsx 文件。' });
    } else if (
      error.type === 'entity.parse.failed' ||
      error.type === 'entity.too.large' ||
      error.status === 400
    ) {
      res.status(400).json({ error: '请求格式错误或内容过大。' });
    } else {
      console.error('服务请求失败：', error.code ?? error.name);
      res.status(500).json({ error: '服务暂时不可用，请稍后重试。' });
    }
  };
  app.use(onError);
  return app;
}
