import { useEffect, useState } from 'react';
import type { Details, Page, Person } from '../../shared/contracts.js';
import { api, message } from './api.js';
import { ErrorText, Icon, Modal, Pager } from './ui.js';

function Profile({ id, close }: { id: number; close: () => void }) {
  const [person, setPerson] = useState<Details>();
  const [error, setError] = useState('');
  useEffect(() => {
    api<Details>(`/people/${id}`).then(setPerson).catch(err => setError(message(err)));
  }, [id]);
  return <Modal title="档案详情" onClose={close}>
    <ErrorText error={error} />
    {person ? <>
      <div className="profile"><span className="avatar">{person.name[0]}</span><strong>{person.name}</strong><span>#{person.id}</span></div>
      <dl>{[
        ['身份证', person.idCard], ['性别', person.gender], ['年龄', person.age], ['出生日期', person.birthDate], ['住址', person.address],
        ...person.additional.map(extra => [extra.key, extra.value]),
      ].map(([key, value], index) => <div key={index}><dt>{key}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
      <p className="muted note"><Icon name="shield" size={16} />本次查看已记录，请妥善保管个人信息。</p>
    </> : !error && <p>正在载入…</p>}
  </Modal>;
}

export function Search({ admin }: { admin: boolean }) {
  const [keyword, setKeyword] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Page<Person>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<number>();
  async function search(value: string, page = 1) {
    if (!value.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const pageData = await api<Page<Person>>('/search', { keyword: value.trim(), page });
      setResult(pageData); setQuery(value.trim());
    } catch (err) { setResult(undefined); setError(message(err)); }
    finally { setBusy(false); }
  }
  return <>
    <div className="between page-heading"><h1>人员查询</h1><span className="muted note"><Icon name="shield" size={16} />查询结果已脱敏</span></div>
    <form className="searchbar" onSubmit={e => { e.preventDefault(); void search(keyword); }}>
      <div className="field"><Icon name="search" size={22} /><input autoComplete="off" maxLength={100} aria-label="查询关键词" value={keyword} disabled={busy}
        placeholder={admin ? '输入姓名、身份证号或住址' : '输入姓名或完整身份证号'} onChange={e => setKeyword(e.target.value)} />
        {keyword && <button className="icon" type="button" aria-label="清空查询" disabled={busy} onClick={() => { setKeyword(''); setQuery(''); setResult(undefined); setError(''); }}><Icon name="close" size={17} /></button>}
      </div>
      <button className="primary" disabled={!keyword.trim() || busy}>{busy ? '查询中…' : '查询'}</button>
    </form>
    <ErrorText error={error} />
    <section className="panel" aria-live="polite">
      {result?.items.length ? <>
        <div className="panel-head"><h2>查询结果</h2><span className="muted truncate">“{query}”</span></div>
        <div className="table-wrap"><table><thead><tr><th>姓名</th><th>身份证号</th><th>性别</th><th>年龄</th><th>出生日期</th>{admin && <th>操作</th>}</tr></thead>
          <tbody>{result.items.map(person => <tr key={person.id}>
            <td><strong>{person.name}</strong></td><td className="num">{person.idCard}</td><td>{person.gender || '—'}</td>
            <td>{person.age ?? '—'}</td><td className="num">{person.birthDate ?? '—'}</td>
            {admin && <td><button className="link" onClick={() => setDetail(person.id)}>查看详情<Icon name="right" size={14} /></button></td>}
          </tr>)}</tbody></table></div>
        <Pager {...result} busy={busy} change={page => search(query, page)} />
      </> : <div className="empty">
        <img src="/records.svg" alt="" />
        <h2>{busy ? '正在查询…' : result ? '未找到匹配的档案' : '查找人员档案'}</h2>
        <p>{result ? '请检查关键词或换一个条件再试。' : admin ? '输入关键词开始查询，支持部分姓名、证件号和住址。' : '可按部分姓名查询，或输入完整身份证号进行匹配。'}</p>
      </div>}
    </section>
    {detail !== undefined && <Profile id={detail} close={() => setDetail(undefined)} />}
  </>;
}
