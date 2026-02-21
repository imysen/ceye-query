# 人员查询系统

基于 React、Express 和 MySQL 的检索原型。可从 Excel 读取人员信息，并按姓名、证件号或地址片段查询。数据库结构见 [database/init.sql](database/init.sql)。

> 实验代码。早期前后端的路由和数据格式未完全对齐，读写接口缺少完整鉴权和校验，请勿部署或导入真实数据。

## 接口草案

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/api/auth/login` | 验证认证码 |
| POST | `/api/search/search` | 查询人员和附加字段 |
| POST | `/api/upload/upload` | 导入表格 |

## 数据模型

### `persons`（主表）

- `id`：主键
- `name`：姓名（必填）
- `id_card`：身份证（必填）
- `gender`：性别
- `age`：年龄
- `birth_date`：出生日期
- `address`：住址

### `additional_info`（附加信息）

- `id`：主键
- `person_id`：外键（关联 `persons.id`）
- `key_name`：附加字段名
- `key_value`：附加字段值
- 外键删除策略：`ON DELETE CASCADE`
