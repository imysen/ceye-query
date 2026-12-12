import { useEffect, useState, type FormEvent } from 'react';
import {
  allRights,
  needsDetail,
  rights,
  type Account,
  type Device,
  type Right,
  type RoleRecord,
  type UserRecord,
} from '../../shared/contracts.js';
import { api, message } from './api.js';
import { ErrorText, Icon, Modal, Notice, localTime } from './ui.js';

interface AccessList {
  users: UserRecord[];
  roles: RoleRecord[];
}
interface DialogProps {
  close: () => void;
  done: (text: string) => void;
}
function AccountForm({ entry, roles, close, done }: DialogProps & { entry?: UserRecord; roles: RoleRecord[] }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const role = String(data.get('role'));
    const username = String(data.get('username')).trim();
    setBusy(true);
    setError('');
    try {
      await api('/users', {
        id: entry?.id,
        username,
        role: role === 'admin' ? 'admin' : 'viewer',
        roleId: Number(role) || null,
        enabled: data.has('enabled'),
        password: data.get('password'),
      });
      done(`${username} 的账号设置已保存。`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={entry ? '编辑账号' : '新增账号'} onClose={close}>
      <form onSubmit={submit} autoComplete="off">
        <label>
          账号
          <input
            name="username"
            defaultValue={entry?.username}
            readOnly={!!entry}
            minLength={3}
            maxLength={48}
            required
            placeholder="3–48 位字母、数字、点、下划线或短横线"
          />
        </label>
        <label>
          所属角色
          <select name="role" defaultValue={entry?.roleId ?? entry?.role ?? 'viewer'}>
            <option value="viewer">查询员</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
            <option value="admin">管理员（全部权限）</option>
          </select>
        </label>
        <label>
          {entry ? '重置密码（留空保留原密码）' : '初始密码'}
          <input
            name="password"
            autoComplete="new-password"
            type="password"
            required={!entry}
            minLength={12}
            maxLength={128}
            placeholder="至少 12 个字符"
          />
        </label>
        <label className="checkline">
          <input type="checkbox" name="enabled" defaultChecked={entry ? !!entry.enabled : true} />
          启用账号
        </label>
        {entry && <p className="muted">保存后，该账号的所有设备将退出登录。</p>}
        <ErrorText error={error} />
        <div className="foot">
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={busy}>
            保存账号
          </button>
        </div>
      </form>
    </Modal>
  );
}
function RoleForm({ entry, close, done }: DialogProps & { entry?: RoleRecord }) {
  const [name, setName] = useState(entry?.name || '');
  const [selected, setSelected] = useState<Right[]>(entry?.permissions || []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  function change(key: Right, grant: boolean) {
    const next = new Set(selected);
    if (grant) {
      next.add(key);
      if (needsDetail.includes(key)) next.add('detail');
      if (key === 'trash') next.add('advanced');
    } else {
      next.delete(key);
      if (key === 'detail') needsDetail.forEach((item) => next.delete(item));
      if (key === 'advanced') next.delete('trash');
    }
    setSelected([...next]);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/roles', { id: entry?.id, name: remove ? entry?.name : name, permissions: selected, remove });
      done(remove ? '自定义角色已删除。' : '角色权限已保存。');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={entry ? '编辑角色' : '新增角色'} onClose={close} wide>
      <form onSubmit={submit}>
        {remove ? (
          <p className="explain">确认删除角色「{entry?.name}」？</p>
        ) : (
          <>
            <label>
              角色名称
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                required
                placeholder="如：档案维护员"
              />
            </label>
            <p className="muted explain">
              默认有查询员权限。勾选编辑、回收、历史或导出时会一并授予完整档案权限。
            </p>
            <div className="permissions">
              {allRights.map((key) => (
                <label className="checkline" key={key}>
                  <input
                    type="checkbox"
                    checked={selected.includes(key)}
                    onChange={(e) => change(key, e.target.checked)}
                  />
                  {rights[key]}
                </label>
              ))}
            </div>
            {entry && <p className="muted">保存后，此角色下的 {entry.members} 个账号需要重新登录。</p>}
          </>
        )}
        <ErrorText error={error} />
        <div className="foot">
          {entry && !entry.members && !remove && (
            <button type="button" className="link danger-text" onClick={() => setRemove(true)}>
              删除角色
            </button>
          )}
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button className={`primary ${remove ? 'destructive' : ''}`} disabled={busy}>
            {remove ? '确认删除' : '保存角色'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Users({ user }: { user: Account }) {
  const [list, setList] = useState<AccessList>();
  const [tab, setTab] = useState<'users' | 'roles'>('users');
  const [edit, setEdit] = useState<number>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [key, setKey] = useState('');
  function load() {
    setError('');
    api<AccessList>('/users')
      .then(setList)
      .catch((err) => setError(message(err)));
  }
  useEffect(load, []);
  const close = () => setEdit(undefined);
  const done = (text: string) => {
    close();
    setNotice(text);
    load();
  };
  const roles = list?.roles ?? [];
  return (
    <>
      <ErrorText error={error} />
      <Notice>{notice}</Notice>
      <section className="panel">
        <div className="panel-head result-head">
          <div className="tabs">
            <button aria-pressed={tab === 'users'} onClick={() => setTab('users')}>
              账号列表
            </button>
            <button aria-pressed={tab === 'roles'} onClick={() => setTab('roles')}>
              角色权限
            </button>
          </div>
          <div className="tools">
            {tab === 'users' && (
              <input
                aria-label="查找账号"
                className="small-input"
                placeholder="查找账号"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            )}
            <button className="primary compact" disabled={!list} onClick={() => setEdit(0)}>
              <Icon name="add" size={17} />
              {tab === 'users' ? '新增账号' : '新增角色'}
            </button>
          </div>
        </div>
        {!list ? (
          <div className="blank">正在读取账号…</div>
        ) : tab === 'users' ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>账号</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th>有效会话</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {list.users
                  .filter((u) => u.username.toLowerCase().includes(key.toLowerCase()))
                  .map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.username}</strong>
                      </td>
                      <td>
                        {roles.find((r) => r.id === u.roleId)?.name ||
                          (u.role === 'admin' ? '管理员' : '查询员')}
                      </td>
                      <td>
                        <span className={`badge ${u.enabled ? '' : 'off'}`}>{u.enabled ? '启用' : '禁用'}</span>
                      </td>
                      <td>{u.sessions}</td>
                      <td>{localTime(u.createdAt)}</td>
                      <td>
                        {user.id === u.id ? (
                          <span className="muted">当前账号</span>
                        ) : (
                          <button className="link" onClick={() => setEdit(u.id)}>
                            编辑账号
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="role-list">
            <div>
              <strong>管理员</strong>
              <p>全部业务权限，包括用户、角色、设备和备份管理。</p>
            </div>
            <div>
              <strong>查询员</strong>
              <p>按姓名、拼音或完整证件号查询，仅查看脱敏结果。可管理自己的密码和设备。</p>
            </div>
            {roles.map((r) => (
              <div key={r.id}>
                <strong>
                  {r.name} · {r.members} 人
                </strong>
                <p>{r.permissions.map((p) => rights[p]).join('、') || '仅查询员基础权限'}</p>
                <button className="link" onClick={() => setEdit(r.id)}>
                  编辑角色
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      {edit !== undefined &&
        (tab === 'users' ? (
          <AccountForm entry={list?.users.find((u) => u.id === edit)} roles={roles} close={close} done={done} />
        ) : (
          <RoleForm entry={roles.find((r) => r.id === edit)} close={close} done={done} />
        ))}
    </>
  );
}
export function Devices() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [edit, setEdit] = useState<Device>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function load() {
    setError('');
    api<Device[]>('/devices')
      .then(setDevices)
      .catch((err) => setError(message(err)));
  }
  useEffect(load, []);
  async function revoke() {
    setBusy(true);
    try {
      await api('/devices/revoke', { id: edit?.id });
      load();
    } catch (err) {
      setError(message(err));
    } finally {
      setEdit(undefined);
      setBusy(false);
    }
  }
  return (
    <>
      <ErrorText error={error} />
      <section className="panel">
        <div className="panel-head result-head">
          <h2>有效登录 · {devices.length}</h2>
          <button className="secondary" onClick={load}>
            <Icon name="refresh" size={15} />
            刷新
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>账号 / 设备</th>
                <th>登录 IP</th>
                <th>最近活动</th>
                <th>到期时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id}>
                  <td>
                    <strong>{d.username}</strong>
                    <div className="agent" title={d.agent}>
                      {d.agent || '未知设备'}
                    </div>
                  </td>
                  <td>{d.ip}</td>
                  <td>{localTime(d.lastSeen)}</td>
                  <td>{localTime(d.expiresAt)}</td>
                  <td>
                    {d.current ? (
                      <span className="badge">当前设备</span>
                    ) : (
                      <button className="link danger-text" onClick={() => setEdit(d)}>
                        强制下线
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="panel-tip">这里列出尚未过期的登录会话，不代表用户正在操作。最近活动每分钟更新一次。</p>
      </section>
      {edit && (
        <Modal title="注销设备" onClose={() => setEdit(undefined)}>
          <p className="explain">
            确认将 {edit.username} 在 {edit.ip} 的这次登录强制下线？
          </p>
          <div className="foot">
            <button className="secondary" onClick={() => setEdit(undefined)}>
              取消
            </button>
            <button className="primary destructive" disabled={busy} onClick={revoke}>
              确认下线
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
