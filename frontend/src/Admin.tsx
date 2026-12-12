import { actionNames } from '../../shared/contracts.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, AuditEvent, ImportReport, Page } from '../../shared/contracts.js';
import { api, message } from './api.js';
import { ErrorText, Icon, Pager } from './ui.js';

export function ImportPage({ canWrite }: { canWrite: boolean }) {
  const [overwrite, setOverwrite] = useState(false);
  const [file, setFile] = useState<File>();
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ImportReport>();
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  function choose(files: FileList | null) {
    if (busy || !files?.length) return;
    setError('');
    setReport(undefined);
    setFile(undefined);
    setOverwrite(false);
    const selected = files[0];
    if (files.length !== 1 || !/\.xlsx$/i.test(selected.name)) setError('一次只能导入一个 .xlsx 文件。');
    else if (!selected.size || selected.size > 5 * 1024 * 1024) setError('文件为空或超过 5 MB。');
    else setFile(selected);
  }
  async function upload() {
    if (busy || !file) return;
    setBusy(true);
    setError('');
    const form = new FormData();
    form.append('file', file);
    form.append('mode', overwrite ? 'overwrite' : 'skip');
    try {
      setReport(await api<ImportReport>('/upload', form));
      setFile(undefined);
      setOverwrite(false);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="between page-heading">
        <h1>导入名册</h1>
        <a className="secondary" href="/api/template" download>
          <Icon name="download" size={17} />
          下载模板
        </a>
      </div>
      <section className="panel importer">
        <div>
          <h2>上传 Excel 文件</h2>
          <input
            type="file"
            hidden
            accept=".xlsx"
            ref={input}
            onChange={(e) => {
              choose(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            className={`dropzone${drag ? ' drag' : ''}`}
            disabled={busy}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              choose(e.dataTransfer.files);
            }}
          >
            <Icon name={file ? 'sheet' : 'upload'} size={30} />
            <strong>{file ? file.name : '点击选择或拖放文件到此处'}</strong>
            <span>{file ? `${Math.ceil(file.size / 1024)} KB · 点击重新选择` : '仅支持 .xlsx，最大 5 MB'}</span>
          </button>
          {canWrite && (
            <label className="checkline">
              <input
                type="checkbox"
                checked={overwrite}
                disabled={busy}
                onChange={(e) => setOverwrite(e.target.checked)}
              />
              覆盖同证件号的在册档案
            </label>
          )}
          {overwrite && (
            <div className="warning" role="alert">
              整条替换，包括清空表格中未填写的旧字段。请先备份。回收站不覆盖，同一文件内重复只取首条。
            </div>
          )}
          <ErrorText error={error} />
          {report && (
            <div role="status" className="report">
              <Icon name="check" />
              已处理 {report.total} 行，新增 {report.imported} 条，覆盖 {report.updated ?? 0} 条，跳过重复{' '}
              {report.skipped} 条。
            </div>
          )}
          <div className="actions">
            <button className="primary" disabled={busy || !file} onClick={upload}>
              {busy ? '正在校验并导入…' : overwrite ? '确认覆盖并导入' : '确认导入'}
            </button>
            {file && (
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  setFile(undefined);
                  setError('');
                }}
              >
                移除文件
              </button>
            )}
            {report && (
              <a className="link" href="/">
                查询档案
                <Icon name="right" size={14} />
              </a>
            )}
          </div>
        </div>
        <aside>
          <h2>填写说明</h2>
          <dl>
            <div>
              <dt>必填列</dt>
              <dd>姓名、身份证。证件号列请先设为文本，再粘贴号码，避免尾数丢失。</dd>
            </div>
            <div>
              <dt>其他字段</dt>
              <dd>支持性别、年龄、出生日期、住址及自定义列。填写出生日期后，年龄自动计算。</dd>
            </div>
            <div>
              <dt>导入规则</dt>
              <dd>
                仅限一张工作表，最多 1000 行数据、30
                列。默认跳过重复证件号，回收站记录始终跳过。格式有误时整批不写入。
              </dd>
            </div>
          </dl>
        </aside>
      </section>
    </>
  );
}
const actions: Record<Action, string> = actionNames;
export function Logs() {
  const [filter, setFilter] = useState('');
  const [result, setResult] = useState<Page<AuditEvent>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (page = 1) => {
      setBusy(true);
      setError('');
      try {
        setResult(await api<Page<AuditEvent>>(`/logs?page=${page}&action=${filter}`));
      } catch (err) {
        setResult(undefined);
        setError(message(err));
      } finally {
        setBusy(false);
      }
    },
    [filter],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <div className="between page-heading">
        <h1>操作日志</h1>
        <button className="secondary" disabled={busy} onClick={() => load()}>
          <Icon name="refresh" size={16} />
          刷新
        </button>
      </div>
      <section className="panel">
        <div className="panel-head">
          <select
            value={filter}
            disabled={busy}
            aria-label="筛选日志类型"
            onChange={(e) => {
              setResult(undefined);
              setFilter(e.target.value);
            }}
          >
            <option value="">全部操作</option>
            {Object.entries(actions).map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
          <span className="muted">不记录原始查询词</span>
        </div>
        <ErrorText error={error} />
        {result?.items.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>时间（本地）</th>
                    <th>操作人</th>
                    <th>操作类型</th>
                    <th>操作内容</th>
                    <th>IP 地址</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((item) => (
                    <tr key={item.id}>
                      <td className="num">
                        {new Date(item.occurredAt).toLocaleString('zh-CN', { hour12: false })}
                      </td>
                      <td>{item.actor}</td>
                      <td>{actions[item.action]}</td>
                      <td>{item.summary}</td>
                      <td className="num">{item.ip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager {...result} busy={busy} change={load} />
          </>
        ) : (
          <div className="empty">{busy ? '正在加载…' : '暂无操作记录'}</div>
        )}
      </section>
    </>
  );
}
