import { copyFile, chmod } from 'node:fs/promises';
import { constants } from 'node:fs';

try {
  await copyFile('.env.example', '.env', constants.COPYFILE_EXCL);
  await chmod('.env', 0o600);
  console.log('已创建 .env。请填写 MySQL 连接信息。源码版先运行 pnpm build；预构建包直接运行 pnpm db:init。');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('已有 .env，已保留原配置。');
}
