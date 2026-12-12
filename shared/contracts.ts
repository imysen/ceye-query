export type Role = 'admin' | 'viewer';
export interface Account {
  username: string;
  role: Role;
}
export interface Person {
  id: number;
  name: string;
  gender: string | null;
  age: number | null;
  idCard: string;
  birthDate: string | null;
  address: string | null;
}
export interface Details extends Person {
  additional: { key: string; value: string }[];
}
export type Action = 'login' | 'logout' | 'search' | 'detail' | 'import' | 'password';
export interface AuditEvent {
  id: number;
  actor: string;
  action: Action;
  ip: string;
  summary: string;
  occurredAt: string;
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
}
