import { Users, Devices } from './Access.js';
import { Dashboard, Backups } from './Operations.js';
import { useState, useEffect, useRef, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Account } from '../../shared/contracts.js';
import { api, message } from './api.js';
import { Brand, ErrorText, Icon, Modal } from './ui.js';
import { Search } from './Search.js';
import { ImportPage, Logs } from './Admin.js';
import './index.css';
import './workspace.css';

function Login({ onLogin, notice }: { onLogin: (user: Account) => void; notice: string }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError('');
    setBusy(true);
    try {
      const username = String(form.get('username')).trim();
      const password = form.get('password');
      onLogin(await api<Account>('/auth/login', { username, password }));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <section className="cover">
        <Brand />
        <img className="archive" alt="" src="/records.svg" />
        <div className="cover-note">
          <span />
          内部档案 · 授权访问
        </div>
      </section>
      <section className="entry">
        <div className="entry-inner">
          <Brand />
          <h1>账号登录</h1>
          <p className="subtitle">登录后查询或管理人员档案</p>
          <form onSubmit={submit}>
            <label htmlFor="username">账号</label>
            <div className="field">
              <Icon name="user" />
              <input
                id="username"
                name="username"
                autoComplete="username"
                required
                maxLength={48}
                placeholder="请输入账号"
              />
            </div>
            <label htmlFor="password">密码</label>
            <div className="field">
              <Icon name="lock" />
              <input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={128}
                required
                placeholder="请输入密码"
              />
              <button
                className="icon"
                type="button"
                aria-label={visible ? '隐藏密码' : '显示密码'}
                onClick={() => setVisible(!visible)}
              >
                <Icon name={visible ? 'hidden' : 'eye'} />
              </button>
            </div>
            {notice && !error && <p role="status">{notice}</p>}
            <ErrorText error={error} />
            <button className="primary wide" disabled={busy}>
              {busy ? '正在登录…' : '登录'}
            </button>
          </form>
          <div className="login-help">
            <Icon name="shield" size={17} />
            如需开通账号或重置密码，请联系管理员。
          </div>
        </div>
      </section>
    </main>
  );
}

function ChangePassword({ done, close }: { done: () => void; close: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const newPassword = form.get('newPassword');
    if (newPassword !== form.get('repeat')) {
      setError('两次输入的新密码不一致。');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/password', { newPassword, currentPassword: form.get('currentPassword') });
      done();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="修改密码" onClose={close}>
      <form onSubmit={submit}>
        <label>
          当前密码
          <input name="currentPassword" type="password" autoComplete="current-password" required />
        </label>
        <label>
          新密码
          <input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            placeholder="至少 12 个字符"
            required
          />
        </label>
        <label>
          确认新密码
          <input name="repeat" type="password" autoComplete="new-password" required />
        </label>
        <ErrorText error={error} />
        <button className="primary wide" disabled={busy}>
          保存并重新登录
        </button>
      </form>
    </Modal>
  );
}
function App() {
  const [user, setUser] = useState<Account | null>();
  const [notice, setNotice] = useState('');
  const [changing, setChanging] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const menu = useRef<HTMLDetailsElement>(null);
  const path = window.location.pathname;
  useEffect(() => {
    const expired = () => {
      setUser(null);
      setChanging(false);
      setNotice('登录已过期，请重新登录。');
    };
    const lock = () => {
      setUser(null);
      setChanging(false);
      setLocked(true);
    };
    const outside = (event: Event) => {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menu.current) menu.current.open = false;
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener('session-ended', expired);
    window.addEventListener('entry-ended', lock);
    window.addEventListener('pageshow', restored);
    document.addEventListener('click', outside);
    document.addEventListener('keydown', keyDown);
    api<Account>('/auth/me')
      .then(setUser)
      .catch((err) => {
        setUser(null);
        if (message(err) !== '请先登录。') setNotice(message(err));
      });
    return () => {
      window.removeEventListener('session-ended', expired);
      window.removeEventListener('entry-ended', lock);
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('click', outside);
      document.removeEventListener('keydown', keyDown);
    };
  }, []);
  if (locked)
    return (
      <main className="loading">
        <h1>已关闭安全入口</h1>
        <p className="explain">如需再次登录，请重新打开保存的入口链接。</p>
      </main>
    );
  if (user === undefined) return <p className="loading">正在打开档案系统…</p>;
  if (!user)
    return (
      <Login
        notice={notice}
        onLogin={(account) => {
          if (path === '/login') location.replace('/');
          else {
            setError('');
            setNotice('');
            setUser(account);
          }
        }}
      />
    );
  const admin = user.role === 'admin';
  const can = (key: Account['permissions'][number]) => user.permissions.includes(key);
  const settings = [
    { path: '/users', text: '用户与角色', show: admin, panel: <Users user={user} /> },
    { path: '/devices', text: '在线设备', show: true, panel: <Devices /> },
    { path: '/logs', text: '操作日志', show: can('logs'), panel: <Logs /> },
    { path: '/backups', text: '备份与恢复', show: admin, panel: <Backups /> },
  ].filter((item) => item.show);
  const section = settings.find((item) => item.path === path);
  const pages = [
    { path: '/', text: '人员查询', icon: 'search', show: true, panel: <Search user={user} /> },
    { path: '/dashboard', text: '统计概览', icon: 'chart', show: can('stats'), panel: <Dashboard /> },
    {
      path: '/admin',
      text: '导入名册',
      icon: 'upload',
      show: can('import'),
      panel: <ImportPage canWrite={can('write')} />,
    },
    { path: '/recycle', text: '回收站', icon: 'bin', show: can('trash'), panel: <Search user={user} trash /> },
    {
      path: settings[0].path,
      text: settings.length > 1 ? '系统管理' : '我的设备',
      icon: 'shield',
      show: true,
      panel: null,
    },
  ] as const;
  const page = pages.find((item) => item.path === path && item.show) ?? pages[0];
  const logout = async () => {
    try {
      await api('/auth/logout', {});
      if (user.gated) {
        setLocked(true);
        setUser(null);
      } else location.replace('/login');
    } catch (err) {
      setError(message(err));
    }
  };
  return (
    <>
      <header className="bar">
        <div className="shell bar-inner">
          <Brand />
          <nav aria-label="主导航">
            {pages
              .filter((item) => item.show)
              .map((item) => (
                <a
                  key={item.path}
                  href={item.path}
                  aria-current={(section ? item.icon === 'shield' : item === page) ? 'page' : undefined}
                >
                  <Icon name={item.icon} size={18} />
                  {item.text}
                </a>
              ))}
          </nav>
          <details className="account" ref={menu}>
            <summary>
              <span className="avatar">{user.username[0].toUpperCase()}</span>
              <span className="account-name">
                {user.username}
                <small>{user.roleName}</small>
              </span>
              <Icon name="down" size={15} />
            </summary>
            <div className="menu">
              <a href="/devices">
                <Icon name="device" size={16} />
                在线设备
              </a>
              <button
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                  setChanging(true);
                }}
              >
                <Icon name="lock" size={16} />
                修改密码
              </button>
              <button onClick={logout}>
                <Icon name="exit" size={16} />
                退出登录
              </button>
            </div>
          </details>
        </div>
      </header>
      <main className="shell content">
        <ErrorText error={error} />
        {section ? (
          <>
            <div className="between page-heading">
              <h1>{settings.length > 1 ? '系统管理' : '我的设备'}</h1>
            </div>
            {settings.length > 1 && (
              <div className="sections">
                {settings.map((item) => (
                  <a href={item.path} key={item.path} aria-current={section === item ? 'page' : undefined}>
                    {item.text}
                  </a>
                ))}
              </div>
            )}
            {section.panel}
          </>
        ) : (
          page.panel
        )}
      </main>
      {changing && (
        <ChangePassword
          close={() => setChanging(false)}
          done={() => {
            setChanging(false);
            setUser(null);
            setNotice('密码已更新，请重新登录。');
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
