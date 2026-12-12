# 参与开发

请先用虚构名册复现问题。提交 Issue 时附上版本、运行环境、最小复现步骤和预期行为。涉及访问权限或个人信息的问题，请先阅读[安全说明](SECURITY.md)。

## 目录

| 目录 | 内容 |
| --- | --- |
| `frontend/` | React 页面、浏览器请求封装和静态资源 |
| `backend/src/` | Express 服务、路由、鉴权、名册与 Excel 处理 |
| `shared/` | 前后端共享类型、权限和操作定义 |
| `database/`、`scripts/` | 建表脚本、环境初始化、升级和账号维护 |
| `tests/` | 单元测试、MySQL 集成测试和浏览器回归测试 |
| `deploy/` | Nginx 和 systemd 示例 |

## 本地检查

使用 Node.js 22.18 以上版本和 pnpm 10，在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

构建包括类型检查、后端编译和前端打包。单元测试不依赖运行中的数据库。只做类型检查可用 `pnpm typecheck`。

## 数据库及浏览器测试

**测试会写入数据库，并执行名册恢复。不得使用生产库、业务副本或含真实数据的数据库。**

1. 在本机 MySQL 新建空库，库名以 `_v2_test` 结尾，例如 `ceye_v2_test`，使用只对该库有权限的专用测试用户。
2. 参考 `.env.example` 单独创建 `.env.test`，设置本机数据库地址、库名和账号。不要复制生产配置。先检查当前进程中没有会覆盖测试文件的 `DB_*` 环境变量。
3. 执行以下命令，一次运行一项，不能并发。浏览器测试需要 Playwright Chromium，或用 `CHROME_BIN` 指定本机 Chrome 可执行文件。

```sh
node --env-file=.env.test scripts/init-db.mjs
pnpm test:mysql
pnpm test:v2
pnpm test:browser
```

## 提交变更

- 一个提交聚焦一个改动。接口变化请同步 `shared/` 和相应测试；数据结构变化请同时考虑新装和旧版迁移。
- 修改查询或导出权限时，检查普通查询员和管理员两种视角，不能只依赖前端隐藏按钮。
- 不提交 `.env`、真实名册、日志、密钥、快照、数据库导出、依赖目录或构建产物。截图使用虚构数据，并检查地址栏与账号信息。
