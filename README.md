<p align="center">
  <img src="frontend/public/mark.svg" alt="" width="60" />
</p>
<h1 align="center">册页 · Ceye Query</h1>
<p align="center">自托管的人员档案查询与管理系统</p>
<p align="center">
  <a href="docs/guide.md">使用与部署</a> · <a href="CHANGELOG.md">版本记录</a> · <a href="SECURITY.md">安全说明</a> · <a href="CONTRIBUTING.md">参与开发</a>
</p>

**册页**把 Excel 名册整理为可检索的 MySQL 档案。表格中的部门、工号等额外列会保留为自定义字段，无需先改表结构。查询员看到的是脱敏列表，查看详情、编辑、导出等操作可以分别授权。

例如，输入 `zxm`，再把最小年龄设为 `30`、部门填成 `研发`，就能找到研发部的张小明。下面的截图使用虚构的测试数据。

![人员查询：拼音首字母、年龄与部门组合筛选](docs/images/search.png)

## 功能

| 场景 | 支持的操作 |
| --- | --- |
| 查找人员 | 姓名片段、拼音与首字母、组合筛选、匹配排序和关键词高亮 |
| 维护档案 | 单条增改、修改前后对比、批量移入回收站与恢复 |
| 交换数据 | 下载 Excel 模板、校验表格、跳过或整条覆盖重复记录、按查询条件导出 |
| 控制访问 | 安全入口、角色与权限、账号停用、设备下线、操作审计 |
| 日常管理 | 查询趋势、人员分布、加密名册快照与恢复 |

## 从源码运行

准备 **Node.js 22.18+**（建议 24）、**pnpm 10** 和 **MySQL 8**。React 前端和 Express API 由同一个 Node.js 进程提供。所有命令均在仓库根目录执行。

```sh
git clone https://github.com/imysen/ceye-query.git
cd ceye-query
pnpm install --frozen-lockfile
pnpm build
pnpm env:init
```

1. 按[建库示例](docs/guide.md#install)创建独立数据库和专用用户，在 `.env` 中填写 `DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER` 和 `DB_PASSWORD`。保留自动生成的 `ENTRY_TOKEN` 和 `BACKUP_KEY`。
2. 执行 `pnpm db:init` 初始化数据库。第一次会创建 `admin`，请妥善保存终端中只显示一次的随机密码。
3. 执行 `pnpm start`。打开 `http://127.0.0.1:3000/entry#<ENTRY_TOKEN>`，将 `<ENTRY_TOKEN>` 整段替换为本机 `.env` 中的实际值，再使用管理员账号登录。

> **直接访问首页得到 404？** 新配置默认启用安全入口，需先打开完整入口链接。不要将带令牌的链接贴到公开 Issue、日志或截图中。

## 部署与升级

- [使用指南](docs/guide.md#usage)：表格格式、导入冲突、检索权限和快照范围。
- [Linux 部署](docs/guide.md#deploy)：HTTPS 反向代理与 systemd 示例。不要把整个仓库设成 Web 静态目录。
- [从 1.0 升级](docs/guide.md#upgrade)：先停写并备份数据库、配置和密钥，再运行迁移。名册快照不包含账号、角色与审计记录，不能替代整库备份。
- [开发与测试](CONTRIBUTING.md)：单元测试不需要数据库。涉及恢复的测试必须使用本机专用空库。

导入真实名册前，请确认已获得相应授权，阅读[安全说明](SECURITY.md)，并用虚构数据验证查询、导出和恢复权限。

## 开源协议

本项目采用 [MIT License](LICENSE) 开源。
