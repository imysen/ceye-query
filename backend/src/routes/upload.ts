import express from 'express';
import multer from 'multer';
import xlsx from 'xlsx';
import { parseExcelToDB } from '../utils/excel';
import pool from '../utils/db';

const router = express.Router();
const upload = multer({ dest: 'uploads/' });

router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).send('未上传文件');
    }
    await parseExcelToDB(req.file.path);
    res.send('数据导入成功');
  } catch (error) {
    console.error('文件上传失败:', error);
    res.status(500).send('服务器错误');
  }
});

export default router;
