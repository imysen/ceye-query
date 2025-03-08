import express from 'express';
import pool from '../utils/db';

const router = express.Router();

router.post('/search', async (req, res) => {
  const { keyword } = req.body;
  try {
    const [rows] = await pool.query(
      `SELECT p.*, ai.key_name, ai.key_value
       FROM persons p
       LEFT JOIN additional_info ai ON p.id = ai.person_id
       WHERE p.name LIKE ? OR p.id_card LIKE ? OR p.address LIKE ?`,
      [`%${keyword}%`, `%${keyword}%`, `%${keyword}%`]
    );
    res.json(rows);
  } catch (error) {
    res.status(500).send('数据库查询失败');
  }
});

export default router;
