import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

try {
  const template = await readFile('.env.example', 'utf8');
  const file = template
    .replace(/^ENTRY_TOKEN=$/m, 'ENTRY_TOKEN=' + randomBytes(32).toString('base64url'))
    .replace(/^BACKUP_KEY=$/m, 'BACKUP_KEY=' + randomBytes(32).toString('hex'));
  await writeFile('.env', file, { flag: 'wx', mode: 0o600 });
  console.log(
    '已创建 .env 及随机入口、备份密钥。请填写 MySQL 连接信息并离线保管密钥。登录请打开 /entry# 后接 ENTRY_TOKEN。',
  );
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('已有 .env，已保留原配置。v1 升级请按 README 手动补充安全入口和备份设置。');
}
