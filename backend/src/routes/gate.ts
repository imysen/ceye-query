import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { parse } from 'cookie';
import type { Express, Response } from 'express';
import express from 'express';
import { limit } from '../utils/limit.js';
import type { Settings } from '../utils/db.js';

const gateCookie = (secure: boolean) => (secure ? '__Host-directory_gate' : 'directory_gate');
const options = (secure: boolean) => ({ httpOnly: true, sameSite: 'strict' as const, secure, path: '/' });
export function clearGate(res: Response, config: Settings) {
  if (config.entry) res.clearCookie(gateCookie(config.secure), options(config.secure));
}
function equal(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Keep the secret in the URL fragment, never in the proxy request path or referrer.
const bridge = `const token=location.hash.slice(1);if(token)document.body.textContent='正在验证入口…';history.replaceState(null,'','/entry');
if(token)fetch('/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})})
.then(r=>{if(r.ok)location.replace('/login');else document.body.textContent=r.status===429?'请稍后再试':'404 Not Found';})
.catch(()=>{document.body.textContent='连接失败，请重新打开安全入口';});`;
export function installGate(app: Express, config: Settings) {
  if (!config.entry) return;
  const mac = (value: string) =>
    createHmac('sha256', config.entry).update(`directory:${value}`).digest('base64url');
  const name = gateCookie(config.secure);
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  app.get('/entry', (_req, res) => {
    res
      .type('html')
      .send(
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="icon" href="data:,"><title>正在验证入口</title><body>404 Not Found<script src="/entry.js"></script></body></html>',
      );
  });
  app.get('/entry.js', (_req, res) => {
    res.type('js').send(bridge);
  });
  app.post('/entry', limit(12, 15 * 60_000, true), express.json({ limit: '1kb' }), (req, res) => {
    const token = req.body?.token;
    const origin = req.get('origin');
    if (
      (origin && origin !== `${req.protocol}://${req.get('host')}`) ||
      req.get('sec-fetch-site') === 'cross-site' ||
      typeof token !== 'string' ||
      !equal(config.entry, token)
    ) {
      res.sendStatus(404);
      return;
    }
    const maxAge = 24 * 3600_000;
    const ticket = `${Date.now() + maxAge}.${randomBytes(16).toString('hex')}`;
    res.cookie(name, `${ticket}.${mac(ticket)}`, { ...options(config.secure), maxAge }).sendStatus(204);
  });
  app.use((req, res, next) => {
    const cookie = parse(req.headers.cookie || '')[name] ?? '';
    const [expiry, nonce, sig] = cookie.split('.');
    if (
      !/^\d{13}\.[a-f0-9]{32}\.[\w-]{43}$/.test(cookie) ||
      Number(expiry) <= Date.now() ||
      !equal(mac(`${expiry}.${nonce}`), sig)
    ) {
      res.sendStatus(404);
      return;
    }
    next();
  });
}
