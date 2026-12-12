export const rights = {
  advanced: '浏览名册、证件片段、住址与附加字段检索',
  detail: '查看完整档案',
  write: '新增与编辑档案',
  trash: '移入回收站与恢复',
  history: '查看修改历史',
  import: '导入 Excel 名册',
  export: '导出完整 Excel',
  stats: '统计概览',
  logs: '查看操作日志',
} as const;
export type Right = keyof typeof rights;
export const allRights = Object.keys(rights) as Right[];
export const needsDetail: Right[] = ['write', 'trash', 'history', 'export'];
export type Role = 'admin' | 'viewer';
export interface Account {
  id: number;
  username: string;
  role: Role;
  roleName: string;
  permissions: Right[];
  gated: boolean;
}
export interface RoleRecord {
  id: number;
  name: string;
  permissions: Right[];
  members: number;
}
export interface UserRecord {
  id: number;
  username: string;
  role: Role;
  roleId: number | null;
  enabled: number;
  createdAt: string;
  sessions: number;
}
export interface Device {
  id: string;
  username: string;
  agent: string;
  ip: string;
  current: boolean;
  lastSeen: string;
  expiresAt: string;
}
export interface Person {
  id: number;
  name: string;
  gender: string | null;
  age: number | null;
  idCard: string;
  birthDate: string | null;
  address: string | null;
  revision: string;
  deletedAt?: string | null;
  deletedBy?: string | null;
  match?: string;
}
export interface Extra {
  key: string;
  value: string;
}
export interface Details extends Person {
  additional: Extra[];
}
export interface Filters {
  keyword: string;
  gender?: string;
  minAge?: string;
  maxAge?: string;
  department?: string;
  field?: string;
  value?: string;
  sort?: 'recent' | 'relevance';
  browse?: boolean;
}
export const actionNames = {
  login: '登录',
  logout: '退出',
  search: '查询',
  detail: '查看详情',
  import: '导入',
  password: '修改密码',
  create: '新增档案',
  edit: '编辑档案',
  trash: '移入回收站',
  recover: '恢复档案',
  history: '查看历史',
  export: '导出',
  user: '账号管理',
  role: '角色管理',
  session: '注销设备',
  backup: '创建备份',
  restore: '恢复快照',
} as const;
export type Action = keyof typeof actionNames;
export interface AuditEvent {
  id: number;
  actor: string;
  action: Action;
  ip: string;
  summary: string;
  occurredAt: string;
}
export interface Change {
  id: number;
  actor: string;
  action: Action;
  time: string;
  before: Details | null;
  after: Details | null;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface ImportReport {
  imported: number;
  skipped: number;
  total: number;
  updated?: number;
}
export interface Backup {
  id: string;
  time: string;
  actor: string;
  kind: 'manual' | 'safety';
  count: number;
  deleted: number;
  bytes: number;
}
export interface Group {
  label: string;
  count: number;
}
export interface Stats {
  total: number;
  deleted: number;
  today: number;
  searches: number;
  genders: Group[];
  ages: Group[];
  departments: Group[];
  trend: Group[];
}
