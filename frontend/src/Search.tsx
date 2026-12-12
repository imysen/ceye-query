import { useEffect, useState } from 'react';
import type { Account, Filters, Page, Person } from '../../shared/contracts.js';
import { api, download, message } from './api.js';
import { ErrorText, Icon, localTime, Modal, Notice, Pager } from './ui.js';
import { Profile } from './Profile.js';

function Highlight({ text, keyword, phonetic }: { text: string; keyword: string; phonetic?: boolean }) {
  if (phonetic) return <mark>{text}</mark>;
  if (!keyword) return text;
  const parts = text.split(new RegExp('(' + keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'));
  return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
const empty: Filters = { keyword: '', sort: 'relevance' };
type Prompt = { type: 'export' } | { type: 'trash' | 'recover'; items: Person[] };
export function Search({ user, trash = false }: { user: Account; trash?: boolean }) {
  const rights = user.permissions;
  const advanced = rights.includes('advanced');
  const selectable = rights.includes('trash');
  const [input, setInput] = useState<Filters>(empty);
  const [active, setActive] = useState<Filters>(empty);
  const [filters, setFilters] = useState(false);
  const [result, setResult] = useState<Page<Person>>();
  const [selected, setSelected] = useState<number[]>([]);
  const [profile, setProfile] = useState<number>();
  const [prompt, setPrompt] = useState<Prompt>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const count = [input.gender, input.minAge, input.maxAge, input.department, input.field, input.value].filter(
    Boolean,
  ).length;
  const action = trash ? 'recover' : 'trash';
  function bind(key: keyof Filters) {
    return {
      value: String(input[key] ?? ''),
      onChange: (e: { target: { value: string } }) => setInput({ ...input, [key]: e.target.value }),
    };
  }
  async function search(values: Filters, page = 1, success = '') {
    const query = { ...values, keyword: values.keyword.trim(), ...(advanced && { browse: true }) };
    setBusy(true);
    setError('');
    setNotice('');
    setSelected([]);
    try {
      let data = await api<Page<Person>>('/search', { ...query, page, trash });
      if (page > 1 && !data.items.length)
        data = await api<Page<Person>>('/search', { ...query, page: 1, trash });
      setResult(data);
      setActive(query);
      setNotice(success);
    } catch (err) {
      setResult(undefined);
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (trash) void search(empty);
  }, [trash]);
  function reset() {
    setInput(empty);
    setActive(empty);
    setError('');
    setNotice('');
    setResult(undefined);
    setSelected([]);
    if (trash) void search(empty);
  }
  async function confirm() {
    if (!prompt || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setPrompt(undefined);
    try {
      if (prompt.type === 'export') {
        await download('/export', active);
        setNotice('Excel 已生成，请妥善保管导出文件。');
      } else {
        const { count } = await api<{ count: number }>('/' + prompt.type, {
          items: prompt.items.map(({ id, revision }) => ({ id, revision })),
        });
        await search(
          active,
          result?.page,
          trash ? `已恢复 ${count} 条档案。` : `已将 ${count} 条档案移入回收站。`,
        );
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  const rows = result?.items ?? [];
  const selectedRows = rows.filter((p) => selected.includes(p.id));
  const batchLabel = trash ? '恢复' : '移入回收站';
  return (
    <>
      <div className="between page-heading">
        <h1>{trash ? '回收站' : '人员查询'}</h1>
        <div className="tools">
          <span className="muted note">
            <Icon name="shield" size={16} />
            {trash ? '恢复后可重新检索' : '列表已脱敏'}
          </span>
          {!trash && rights.includes('write') && (
            <button className="primary compact" disabled={busy} onClick={() => setProfile(0)}>
              <Icon name="add" />
              新增档案
            </button>
          )}
        </div>
      </div>
      <datalist id="genders">
        <option value="男" />
        <option value="女" />
        <option value="其他" />
      </datalist>
      <form
        className="query-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void search(input);
        }}
      >
        <div className="searchbar">
          <div className="field">
            <Icon name="search" size={22} />
            <input
              autoComplete="off"
              maxLength={100}
              aria-label="查询关键词"
              disabled={busy}
              placeholder={advanced ? '姓名、拼音、证件号等' : '姓名、拼音或完整证件号'}
              {...bind('keyword')}
            />
            {input.keyword && (
              <button className="icon" type="button" aria-label="清空查询" disabled={busy} onClick={reset}>
                <Icon name="close" size={17} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="filter-button"
            aria-label="筛选"
            aria-expanded={filters}
            onClick={() => setFilters(!filters)}
          >
            <Icon name="filter" />
            <span>筛选</span>
            {count > 0 && <b>{count}</b>}
          </button>
          <button className="primary" disabled={(!advanced && !input.keyword.trim()) || busy}>
            {busy ? '查询中…' : advanced && !count && !input.keyword.trim() ? '查看全部' : '查询'}
          </button>
        </div>
        {filters && (
          <div className="filter-grid">
            <label>
              性别
              <input list="genders" placeholder="不限" maxLength={10} {...bind('gender')} />
            </label>
            <label>
              最小年龄
              <input type="number" min={0} max={150} placeholder="0" {...bind('minAge')} />
            </label>
            <label>
              最大年龄
              <input type="number" min={0} max={150} placeholder="150" {...bind('maxAge')} />
            </label>
            {advanced && (
              <>
                <label>
                  部门
                  <input placeholder="输入部门关键词" maxLength={100} {...bind('department')} />
                </label>
                <label>
                  自定义字段
                  <input placeholder="如：工号" maxLength={50} {...bind('field')} />
                </label>
                <label>
                  字段内容
                  <input placeholder="包含…" maxLength={100} {...bind('value')} />
                </label>
              </>
            )}
            <div className="filter-foot between">
              <span className="muted">同时满足已填写条件的档案才会显示。</span>
              <button type="button" className="link" onClick={reset} disabled={busy}>
                重置条件
              </button>
            </div>
          </div>
        )}
      </form>
      <ErrorText error={error} />
      <Notice>{notice}</Notice>
      <section className="panel" aria-live="polite" aria-busy={busy}>
        {rows.length && result ? (
          <>
            <div className="panel-head result-head">
              <div className="tools">
                <h2>{trash ? '已删除档案' : '查询结果'}</h2>
                {active.keyword && <span className="muted truncate">“{active.keyword}”</span>}
                {selectedRows.length > 0 && (
                  <button
                    className={trash ? 'link' : 'link danger-text'}
                    disabled={busy}
                    onClick={() => setPrompt({ type: action, items: selectedRows })}
                  >
                    {batchLabel}（{selectedRows.length}）
                  </button>
                )}
              </div>
              <div className="tools">
                {active.keyword && (
                  <select
                    aria-label="结果顺序"
                    value={active.sort}
                    disabled={busy}
                    onChange={(e) => {
                      const sort = e.target.value === 'recent' ? 'recent' : 'relevance';
                      setInput({ ...input, sort });
                      void search({ ...active, sort });
                    }}
                  >
                    <option value="relevance">按匹配度</option>
                    <option value="recent">最新在前</option>
                  </select>
                )}
                {!trash && rights.includes('export') && (
                  <button className="secondary" disabled={busy} onClick={() => setPrompt({ type: 'export' })}>
                    <Icon name="download" size={16} />
                    导出 Excel
                  </button>
                )}
              </div>
            </div>
            <div className="table-wrap directory-table">
              <table>
                <thead>
                  <tr>
                    {selectable && (
                      <th className="selection">
                        <input
                          aria-label="选择本页"
                          type="checkbox"
                          checked={selectedRows.length === rows.length}
                          onChange={(e) => setSelected(e.target.checked ? rows.map((p) => p.id) : [])}
                        />
                      </th>
                    )}
                    <th>姓名</th>
                    <th>证件号</th>
                    {trash ? (
                      <>
                        <th>删除人</th>
                        <th>删除时间</th>
                      </>
                    ) : (
                      <>
                        <th>性别</th>
                        <th>年龄</th>
                        <th>出生日期</th>
                      </>
                    )}
                    {rights.includes('detail') && <th>操作</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className={selected.includes(p.id) ? 'selected' : ''}>
                      {selectable && (
                        <td className="selection">
                          <input
                            type="checkbox"
                            checked={selected.includes(p.id)}
                            aria-label={`选择档案 ${p.id}`}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id),
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="person-name">
                        <strong>
                          <Highlight text={p.name} keyword={active.keyword} phonetic={p.match === '拼音'} />
                        </strong>
                        {p.match && <small className="badge">{p.match}</small>}
                      </td>
                      <td className="num person-card">
                        <Highlight text={p.idCard} keyword={active.keyword} />
                      </td>
                      {trash ? (
                        <>
                          <td data-label="删除人">{p.deletedBy}</td>
                          <td data-label="删除时间">{localTime(p.deletedAt!)}</td>
                        </>
                      ) : (
                        <>
                          <td data-label="性别">{p.gender || '—'}</td>
                          <td data-label="年龄">{p.age ?? '—'}</td>
                          <td data-label="生日" className="num">
                            {p.birthDate ?? '—'}
                          </td>
                        </>
                      )}
                      {rights.includes('detail') && (
                        <td className="person-tools">
                          <div className="row-actions">
                            <button className="link" onClick={() => setProfile(p.id)}>
                              查看详情
                            </button>
                            {selectable && (
                              <button
                                className={trash ? 'link' : 'link danger-text'}
                                disabled={busy}
                                onClick={() => setPrompt({ type: action, items: [p] })}
                              >
                                {trash ? '恢复' : '删除'}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager {...result} busy={busy} change={(page) => search(active, page)} />
          </>
        ) : (
          <div className="empty">
            <img src="/records.svg" alt="" />
            <h2>
              {busy
                ? '正在查询…'
                : result
                  ? trash && !active.keyword && !count
                    ? '回收站为空'
                    : '未找到匹配的档案'
                  : '查找人员档案'}
            </h2>
            <p>
              {result
                ? trash
                  ? '移入回收站的档案可在这里恢复。'
                  : '请检查关键词或调整筛选条件。'
                : advanced
                  ? '支持姓名、证件号、住址及附加字段。可输入全拼或首字母，如 zhangxiaoming、zxm。'
                  : '可搜索姓名、拼音、首字母或完整证件号。'}
            </p>
          </div>
        )}
      </section>
      {profile !== undefined && (
        <Profile
          user={user}
          id={profile}
          close={() => setProfile(undefined)}
          saved={(item) => {
            setProfile(undefined);
            const next = { ...empty, keyword: item.name };
            setInput(next);
            void search(next, 1, `档案 #${item.id} 已保存。`);
          }}
        />
      )}
      {prompt && (
        <Modal
          title={prompt.type === 'export' ? '导出完整档案' : `确认${batchLabel}`}
          onClose={() => setPrompt(undefined)}
        >
          <p className="explain">
            {prompt.type === 'export'
              ? `将导出符合上次查询条件的全部 ${result?.total} 条档案，包含未脱敏证件号、住址及自定义字段。请仅用于已授权的工作。`
              : `将${prompt.type === 'trash' ? '从名册移除' : '恢复'} ${prompt.items.length} 条档案。${trash ? '恢复后可重新查询。' : '之后可在回收站恢复。'}`}
          </p>
          <div className="foot">
            <button className="secondary" onClick={() => setPrompt(undefined)}>
              取消
            </button>
            <button className={`primary ${prompt.type === 'trash' ? 'destructive' : ''}`} onClick={confirm}>
              {prompt.type === 'export' ? '确认导出' : batchLabel}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
