import { useEffect, useState, type FormEvent } from 'react';
import type { Backup, Group, Stats } from '../../shared/contracts.js';
import { api, message } from './api.js';
import { ErrorText, Icon, localTime, Modal, Notice } from './ui.js';

function Breakdown({ title, items, total }: { title: string; items: Group[]; total: number }) {
  return (
    <section className="panel plot">
      <h2>{title}</h2>
      {items.length ? (
        items.map((x, i) => (
          <div className="distribution" key={i}>
            <span title={x.label}>{x.label}</span>
            <progress aria-label={x.label} max={Math.max(1, total)} value={x.count} />
            <strong>{x.count}</strong>
          </div>
        ))
      ) : (
        <div className="blank">暂无分布数据</div>
      )}
    </section>
  );
}
function Trend({ items }: { items: Group[] }) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(Date.now() + 28800000 - (6 - index) * 86400000).toISOString().slice(0, 10);
    return { date, count: items.find((x) => x.label === date)?.count ?? 0 };
  });
  const peak = Math.max(1, ...days.map((d) => d.count));
  return (
    <section className="panel plot">
      <h2>近七日查询次数</h2>
      <div className="trend">
        {days.map((d) => (
          <div key={d.date}>
            <strong>{d.count}</strong>
            <svg width="100%" height="96" role="img" aria-label={`${d.date} 查询 ${d.count} 次`}>
              <rect x="26%" width="48%" height="96" rx="4" fill="var(--canvas)" />
              <rect
                x="26%"
                y={96 - (96 * d.count) / peak}
                width="48%"
                height={(96 * d.count) / peak}
                rx="4"
                fill="currentColor"
              />
            </svg>
            <small>{d.date.slice(5).replace('-', '/')}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
export function Dashboard() {
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState('');
  function load() {
    setError('');
    api<Stats>('/stats')
      .then(setStats)
      .catch((err) => setError(message(err)));
  }
  useEffect(load, []);
  return (
    <>
      <div className="between page-heading">
        <h1>统计概览</h1>
        <button className="secondary" onClick={load}>
          <Icon name="refresh" size={16} />
          刷新
        </button>
      </div>
      <ErrorText error={error} />
      {stats ? (
        <>
          <div className="summary-band">
            {[
              ['在册档案', stats.total],
              ['今日新增', stats.today],
              ['今日查询', stats.searches],
              ['回收站', stats.deleted],
            ].map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{n.toLocaleString()}</strong>
              </div>
            ))}
          </div>
          <div className="plots">
            <Trend items={stats.trend} />
            <Breakdown title="年龄分布" items={stats.ages} total={stats.total} />
            <Breakdown title="部门人数 · 前八名" items={stats.departments} total={stats.total} />
            <Breakdown title="性别分布" items={stats.genders} total={stats.total} />
          </div>
          <p className="panel-tip">按北京时间统计。分布仅含在册档案，部门按同名自定义字段汇总。</p>
        </>
      ) : (
        !error && <p>正在统计…</p>
      )}
    </>
  );
}
type BackupList = { generation: number; items: Backup[] };
export function Backups() {
  const [list, setList] = useState<BackupList>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Backup>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const phrase = remove ? '删除快照' : '恢复名册';
  function load() {
    setError('');
    api<BackupList>('/backups')
      .then(setList)
      .catch((err) => setError(message(err)));
  }
  useEffect(load, []);
  function choose(item: Backup, deleting: boolean) {
    setSelected(item);
    setRemove(deleting);
    setProblem('');
  }
  async function run(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (busy) return;
    setNotice('');
    setError('');
    setProblem('');
    setBusy(true);
    try {
      if (e && selected) {
        const form = new FormData(e.currentTarget);
        await api('/backups/' + (remove ? 'remove' : 'restore'), {
          id: selected.id,
          generation: list?.generation,
          password: form.get('password'),
          confirm: form.get('confirm'),
        });
        setNotice(remove ? '快照已删除。' : '名册已恢复，恢复前的内容已自动备份。');
        setSelected(undefined);
      } else {
        await api('/backups', {});
        setNotice('已创建加密快照。');
      }
      load();
    } catch (err) {
      if (selected) setProblem(message(err));
      else setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <ErrorText error={error} />
      <Notice>{notice}</Notice>
      <section className="panel">
        <div className="panel-head result-head">
          <h2>名册备份</h2>
          <div className="tools">
            <button className="icon" aria-label="刷新备份" disabled={busy} onClick={load}>
              <Icon name="refresh" size={17} />
            </button>
            <button className="primary compact" disabled={busy || !list} onClick={() => run()}>
              <Icon name="archive" size={17} />
              {busy ? '处理中…' : '创建快照'}
            </button>
          </div>
        </div>
        <p className="panel-tip">
          加密保存在服务器，包含在册、回收站和自定义字段。恢复不回退账号、角色、操作日志或修改历史。不能代替异地数据库备份。
        </p>
        {list?.items.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>创建时间</th>
                  <th>类型</th>
                  <th>创建人</th>
                  <th>在册 / 回收站</th>
                  <th>文件大小</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {localTime(item.time)}
                      <div className="muted">#{item.id.slice(0, 8)}</div>
                    </td>
                    <td>{item.kind === 'manual' ? '手动备份' : '恢复前备份'}</td>
                    <td>{item.actor}</td>
                    <td>
                      {item.count} / {item.deleted}
                    </td>
                    <td>{(item.bytes / 1024).toFixed(1)} KB</td>
                    <td>
                      <div className="row-actions">
                        <button className="link" disabled={busy} onClick={() => choose(item, false)}>
                          恢复
                        </button>
                        <button className="link danger-text" disabled={busy} onClick={() => choose(item, true)}>
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="blank">{list ? '还没有快照。建议在批量导入前创建一份。' : '暂无可用备份'}</div>
        )}
      </section>
      {selected && (
        <Modal
          title={phrase}
          onClose={() => {
            if (!busy) setSelected(undefined);
          }}
        >
          <p className="explain">
            {localTime(selected.time)} · 在册 {selected.count} 条，回收站 {selected.deleted} 条。
          </p>
          <p className="warning">
            {remove
              ? '将永久删除这份加密快照，不影响当前名册。'
              : '将替换当前全部档案，快照之后新增的档案也会移出名册。恢复前会自动创建一份安全快照。'}
          </p>
          <form onSubmit={run}>
            <label>
              管理员密码
              <input required type="password" autoComplete="current-password" name="password" />
            </label>
            <label>
              输入「{phrase}」确认
              <input name="confirm" autoComplete="off" required pattern={phrase} />
            </label>
            <ErrorText error={problem} />
            <div className="foot">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setSelected(undefined)}
              >
                取消
              </button>
              <button className="primary destructive" disabled={busy}>
                {busy ? '处理中…' : phrase}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
