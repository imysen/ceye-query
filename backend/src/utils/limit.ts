import { rateLimit } from 'express-rate-limit';
export const limit = (count: number, windowMs: number, success = false) =>
  rateLimit({
    windowMs,
    limit: count,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: success,
    message: { error: '操作过于频繁，请稍后再试。' },
  });
