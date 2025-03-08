import express from 'express';
import jwt from 'jsonwebtoken';

const router = express.Router();

router.post('/login', (req, res) => {
  const { code } = req.body;
  const { AUTH_CODE, JWT_SECRET } = process.env;
  if (!AUTH_CODE || !JWT_SECRET) {
    res.status(503).json({ error: '尚未配置认证信息' });
    return;
  }
  if (code === AUTH_CODE) {
    const token = jwt.sign({ role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
    res.json({ token });
  } else {
    res.status(401).json({ error: '认证码无效' });
  }
});

export default router;
