# 册页 · 人员档案系统（MySQL 版）

React + TypeScript + Vite，Express + mysql2。单个 Node.js 进程同时提供页面和 `/api`，数据库使用 MySQL 8。无需单独部署前端服务。默认仅在 `127.0.0.1:3000` 监听。

## 1. 快速部署

准备 Node.js 24（最低 22.18）、pnpm 10 和 MySQL 8.0/8.4。建议 MySQL 与 Node.js 同机。以下命令均在项目根目录执行，不要进入 `backend` 或 `frontend` 单独安装。

**从源码构建**：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm env:init
```

`pnpm env:init` 只在不存在时生成 `.env`。请先通过数据库面板或 MySQL 管理员建库及专用账号，示例中的密码必须自行替换。

```sql
CREATE DATABASE ceye_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'ceye_app'@'127.0.0.1' IDENTIFIED BY 'REPLACE_WITH_MY_OWN_RANDOM_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES
  ON ceye_demo.* TO 'ceye_app'@'127.0.0.1';
```

编辑 `.env` 中的 `DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`。确认库名正确且不是无关的旧库。库名限 1–64 位英文、数字、下划线及短横线。不要用数据库 root 账户运行网站。密码含 `#` 或空格时用引号包裹。随后：

```sh
pnpm db:init
pnpm start
```

- 打开 **http://127.0.0.1:3000/**。首次 `db:init` 创建管理员 **admin**，随机密码只显示一次，登录后在右上角修改。也可在第一次初始化前通过临时环境变量 `INITIAL_ADMIN_PASSWORD` 指定 12–128 位密码，用后立即移除，不要写进仓库。
- 重新执行 `db:init` 不重置账号，不删除原有档案。已存在的数据库无需另行导入 SQL；仅手动执行 `database/init.sql` 不会创建登录账号，还需运行初始化命令。
- 启动后访问 `/healthz` 检查 MySQL 连接，正常返回 `{"ok":true}`。要结束前台运行按 Ctrl+C。更改 `.env` 后重启服务。环境变量优先于 `.env`。
- 初始化完成后可收回用于建表的 `CREATE, ALTER, INDEX, REFERENCES` 权限，仅保留本库的 `SELECT, INSERT, UPDATE, DELETE`。下次执行数据库初始化前需要恢复建表权限。

## 2. 账号、导入和查询

```sh
# 新建查询员；如果同名用户已存在，则更新角色、重置密码并注销其所有会话
pnpm user:set reader01 viewer
# 丢失管理员密码时在服务器本地执行
pnpm user:set admin admin
```

账号限 3–48 位英文、数字、点、下划线或短横线。默认随机生成密码，仅输出一次；可通过临时环境变量 `ACCOUNT_PASSWORD` 指定密码。禁止降级最后一个管理员。账号指令仅供有服务器权限的维护人员使用。

| 页面 | 管理员 | 查询员 |
| --- | --- | --- |
| `/` 人员查询 | 按姓名、证件号或住址部分匹配；可单独查看完整档案 | 按姓名或完整证件号匹配；仅能看到脱敏列表 |
| `/admin` 导入名册 | 下载模板、选择文件、确认导入 | 无权限 |
| `/logs` 操作日志 | 分页查看，按操作类型筛选 | 无权限 |
| 右上角账号 | 修改本人密码、退出登录 | 同左 |

查询每页 20 条，拒绝空关键词。列表隐藏住址和证件号中段，生日仅显示年份。管理员打开详情时另行鉴权并记录。日志只记录账号、操作、时间、IP 和摘要，不存原始查询词。不将 Excel 原件保存至磁盘。请制定日志、备份和个人信息的保留与清理规则。

### 填表要求

1. 在「导入名册」下载模板。只接受一张表的 `.xlsx`，每次不超过 5 MB、1000 行数据、30 列，解压后不超过 24 MB。旧 `.xls` 文件请先另存为 `.xlsx`。
2. 首行为表头。`姓名`、`身份证` 必填；`身份证号`、`身份证号码`、`证件号` 也可识别。证件号按 **文本** 保存，支持 3–20 位字母、数字或短横线；这是档案唯一键，不进行公民身份真实性验证。Excel 已将长数字截断时，仅改变格式无法恢复，请从原始来源重新粘贴。
3. `性别`、`年龄`、`出生日期`、`住址` 可选。生日支持真实 Excel 日期或 `YYYY-MM-DD`；有生日时按北京时间动态计算周岁。其他列作为附加字段展示。请用纯值，不要使用公式、合并单元格或加密文件。
4. 重复证件号只保留首次写入的档案，后续重复行跳过，**不会覆盖**。校验失败时提示行号；写库采用事务，异常则回滚。需要改错时先核对已有记录，不要把重新导入当作更新。

## 3. Linux 服务器部署

1. 将源码放在非公开目录，例如 `/opt/ceye-query`。整个项目目录、`.env`、SQL、日志和源码都不应直接由网站静态托管。按上面的源码构建流程安装依赖、配库、初始化。不要上传开发机的 `node_modules`。
2. 将 Node.js 服务的工作目录设为项目根目录，启动命令 `pnpm start`，端口 3000。若只支持 Node 命令，使用 `node --env-file=.env dist/backend/src/index.js`。不使用面板时，可按 `deploy/ceye-query.service` 配置 systemd；不要同时启用两套进程管理。
3. 对外访问必须使用 HTTPS。为域名配置证书与 HTTP 跳转；在 HTTPS 站点使用 `deploy/nginx.conf` 的反向代理片段，移除冲突的 `location /`。保持 `HOST=127.0.0.1`，设置 `COOKIE_SECURE=true`、`TRUST_PROXY=true` 后重启 Node；仅信任本机反向代理。不要向公网开放端口 3000 或 3306。
4. `SESSION_HOURS` 控制登录有效期，默认 8 小时，范围 1–24。密码经 scrypt 加盐存储，会话以随机 Cookie 表示，数据库只存其摘要。限流为单进程内存计数，建议单实例运行；多实例需要在入口统一限流。
5. 远程 MySQL 使用校验主机名的 TLS，使用证书匹配的 DNS 主机名；私有 CA 通过 Node 启动前的 `NODE_EXTRA_CA_CERTS` 指定。仅回环地址允许 MySQL 驱动在本机获取认证公钥。生产数据库、备份及其访问权限需单独保护。

**systemd 示例**：先创建无特权用户和组 `ceye`，确保其可读项目、`.env` 仅该服务用户可读，将服务文件内的路径和 Node 可执行文件位置改为服务器实际值。再由服务器管理员执行：

```sh
sudo cp deploy/ceye-query.service /etc/systemd/system/ceye-query.service
sudo systemctl daemon-reload
sudo systemctl enable --now ceye-query
sudo systemctl status ceye-query
```

## 4. 旧数据和版本边界

- 最安全的方式是使用新库，先用虚构名单验证，再从原始 Excel 重新导入。旧版中文表头可能写错列，不自动猜测或修复旧人员信息。
- 若要复用旧库，先备份并在副本试运行。沿用 `persons`、`additional_info`，要求 InnoDB，增加证件号唯一索引。若旧表没有该索引且存在空白或重复证件号，初始化会中止，不自动删行。检查库内的重复项、缺失字段和引擎后再重试。旧 `admins`、`logs` 不删除、不自动迁移；新版使用 `app_users`、`app_sessions`、`audit_events`，旧认证码无效。


## 5. 验证与故障排查

源码开发运行 `pnpm build` 和 `pnpm test`。`pnpm test:mysql` 需要已初始化的独立本地测试库：将测试用的连接信息另存为 `.env.test`，库名必须以 `_test` 结尾，先执行 `node --env-file=.env.test scripts/init-db.mjs`。集成测试只创建及清理随机前缀的虚构人员、测试账户和对应日志；不要指向业务库。

- `ECONNREFUSED`：确认 MySQL 正在运行、端口与主机正确；确认端口与监听地址正确。
- `ER_ACCESS_DENIED_ERROR`：核对数据库账号、密码及允许登录的来源主机；初始化建表权限不足时联系数据库管理员。
- 登录后又回到登录页：检查 HTTPS 与 `COOKIE_SECURE`；纯本机 HTTP 使用 `false`。若提示请求来源不符，核对反向代理的 `Host`、`X-Forwarded-Proto` 和 `TRUST_PROXY`。
- `EADDRINUSE`：修改 `.env` 的 `PORT` 并同步反向代理端口。若上传收到 413，请检查应用的 5 MB 限制与代理的请求大小设置。
