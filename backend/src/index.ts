import express from 'express';
import cors from 'cors';
import authRouter from './routes/auth';
import searchRouter from './routes/search';
import uploadRouter from './routes/upload';

const app = express();
app.use(cors());
app.use(express.json());

// 路由挂载
app.use('/api/auth', authRouter);
app.use('/api/search', searchRouter);
app.use('/api/upload', uploadRouter);

app.listen(3000, () => {
  console.log('后端运行在 http://localhost:3000');
});
