import { useEffect, useState, type FormEvent } from 'react';
import {
  actionNames,
  type Account,
  type Change,
  type Details,
  type Extra,
  type Page,
} from '../../shared/contracts.js';
import { api, message } from './api.js';
import { ErrorText, Icon, localTime, Modal, Pager } from './ui.js';

interface Props {
  id?: number;
  close: () => void;
  saved: (item: Details) => void;
  user: Account;
}
const attributes = (p: Details | null) =>
  new Map<string, string>(
    !p
      ? []
      : [
          ['姓名', p.name],
          ['证件号', p.idCard],
          ['性别', p.gender || ''],
          ['年龄', String(p.age ?? '')],
          ['出生日期', p.birthDate || ''],
          ['住址', p.address || ''],
          ['档案状态', p.deletedAt ? '回收站' : '在册'],
          ...p.additional.map(({ key, value }) => [key, value] as [string, string]),
        ],
  );
function Difference({ change }: { change: Change }) {
  const before = attributes(change.before);
  const after = attributes(change.after);
  const keys = [...new Set([...before.keys(), ...after.keys()])].filter(
    (key) => before.get(key) !== after.get(key),
  );
  return (
    <article className="change">
      <div className="between">
        <strong>
          {actionNames[change.action]} · {change.actor}
        </strong>
        <time>{localTime(change.time)}</time>
      </div>
      {keys.length ? (
        <dl>
          {keys.map((key) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>
                {change.before && (
                  <>
                    <del>{before.get(key) || '—'}</del> →{' '}
                  </>
                )}
                {after.get(key) || '—'}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="muted">字段内容未变</p>
      )}
    </article>
  );
}
function History({ id }: { id: number }) {
  const [page, setPage] = useState(1);
  const [list, setList] = useState<Page<Change>>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    setList(undefined);
    api<Page<Change>>(`/people/${id}/history?page=${page}`)
      .then((data) => {
        if (live) setList(data);
      })
      .catch((err) => {
        if (live) setError(message(err));
      });
    return () => {
      live = false;
    };
  }, [id, page]);
  if (error) return <ErrorText error={error} />;
  if (!list) return <p className="muted">正在加载修改历史…</p>;
  return list.total ? (
    <div className="timeline">
      {list.items.map((row) => (
        <Difference key={row.id} change={row} />
      ))}
      {list.total > list.pageSize && <Pager {...list} busy={false} change={setPage} />}
    </div>
  ) : (
    <p className="muted">还没有修改记录，旧版档案从升级后开始记录。</p>
  );
}
function Editor({ person, saved, close }: Pick<Props, 'saved' | 'close'> & { person?: Details }) {
  const [fields, setFields] = useState<Extra[]>(person?.additional ?? []);
  const [date, setDate] = useState(person?.birthDate || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function update(index: number, patch: Partial<Extra>) {
    setFields(fields.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      saved(
        await api<Details>(person ? `/people/${person.id}` : '/people', {
          ...body,
          additional: fields,
          revision: person?.revision,
        }),
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} autoComplete="off">
      <div className="form-grid">
        <label>
          姓名 *<input name="name" defaultValue={person?.name} required maxLength={100} />
        </label>
        <label>
          证件号 *
          <input
            name="idCard"
            defaultValue={person?.idCard}
            required
            maxLength={20}
            minLength={3}
            placeholder="字母、数字或短横线"
          />
        </label>
        <label>
          性别
          <input name="gender" defaultValue={person?.gender ?? ''} list="genders" maxLength={10} />
        </label>
        <label>
          出生日期
          <input
            name="birthDate"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            type="date"
            min="1900-01-01"
          />
        </label>
        <label>
          年龄
          <input
            type="number"
            name="age"
            key={date ? 'auto' : 'manual'}
            disabled={!!date}
            defaultValue={date ? '' : (person?.age ?? '')}
            placeholder={date ? '按出生日期计算' : '0–150'}
            min={0}
            max={150}
          />
        </label>
        <label>
          住址
          <input name="address" defaultValue={person?.address ?? ''} maxLength={500} />
        </label>
      </div>
      <div className="between form-section">
        <strong>自定义字段</strong>
        <button
          className="link"
          type="button"
          disabled={fields.length >= 28}
          onClick={() => setFields([...fields, { key: '', value: '' }])}
        >
          <Icon name="add" size={15} />
          添加字段
        </button>
      </div>
      {fields.map((entry, i) => (
        <div key={i} className="extra-row">
          <input
            value={entry.key}
            required
            maxLength={50}
            placeholder="如：部门"
            aria-label={`字段名 ${i + 1}`}
            onChange={(e) => update(i, { key: e.target.value })}
          />
          <input
            value={entry.value}
            required
            maxLength={1000}
            placeholder="字段内容"
            aria-label={`字段内容 ${i + 1}`}
            onChange={(e) => update(i, { value: e.target.value })}
          />
          <button
            className="icon"
            type="button"
            aria-label={`移除字段 ${i + 1}`}
            onClick={() => setFields(fields.filter((_, n) => n !== i))}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
      <ErrorText error={error} />
      <div className="foot">
        <button type="button" className="secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button className="primary" disabled={busy}>
          {busy ? '保存中…' : '保存档案'}
        </button>
      </div>
    </form>
  );
}
export function Profile({ id, close, saved, user }: Props) {
  const [person, setPerson] = useState<Details>();
  const [tab, setTab] = useState<'view' | 'history' | 'edit'>(id ? 'view' : 'edit');
  const [error, setError] = useState('');
  useEffect(() => {
    if (id)
      api<Details>(`/people/${id}`)
        .then(setPerson)
        .catch((err) => setError(message(err)));
  }, [id]);
  return (
    <Modal wide title={!id ? '新增档案' : tab === 'edit' ? '编辑档案' : `档案详情 · #${id}`} onClose={close}>
      <ErrorText error={error} />
      {tab === 'edit' ? (
        <Editor person={person} saved={saved} close={id ? () => setTab('view') : close} />
      ) : person ? (
        <>
          <div className="profile">
            <span className="avatar">{person.name[0]}</span>
            <strong>{person.name}</strong>
            {person.deletedAt ? (
              <span className="badge">回收站</span>
            ) : (
              user.permissions.includes('write') && (
                <button className="link push" onClick={() => setTab('edit')}>
                  <Icon name="edit" size={15} />
                  编辑档案
                </button>
              )
            )}
          </div>
          {user.permissions.includes('history') && (
            <div className="tabs">
              <button aria-pressed={tab === 'view'} onClick={() => setTab('view')}>
                基本资料
              </button>
              <button aria-pressed={tab === 'history'} onClick={() => setTab('history')}>
                修改历史
              </button>
            </div>
          )}
          {tab === 'history' ? (
            <History id={person.id} />
          ) : (
            <dl>
              {[...attributes(person)].map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value || '—'}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="muted note">
            <Icon name="shield" size={16} />
            本次查看已记录，请妥善保管个人信息。
          </p>
        </>
      ) : (
        !error && <p>正在载入…</p>
      )}
    </Modal>
  );
}
