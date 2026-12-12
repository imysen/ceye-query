import { useEffect, useRef, type ReactNode } from 'react';

const paths = {
  chart: 'M3 4v16h18M7 15v-3m5 3V5m5 10V9',
  bin: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  filter: 'M3 6h4m4 0h10M3 18h10m4 0h4M3 12h12m4 0h2M7 4v4m8 2v4m-2 2v4',
  add: 'M12 4v16M4 12h16',
  device: 'M3 4h18v13H3zM8 21h8M12 17v4',
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  edit: 'M5 15l-1 5 5-1L21 7l-4-4zM14 6l4 4',
  restore: 'M3 11a9 9 0 1 1 3 8M3 5v6h6M12 7v5l3 2',
  search: 'M17 17l4 4 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2 M7 10V7a5 5 0 0 1 10 0v3 M12 14v3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hidden: 'M3 3l18 18 M9 5.5Q17 3 22 12l-3 4 M6 7l-4 5q6 10 14 6 M10 10a3 3 0 0 0 4 4',
  right: 'm9 6 6 6-6 6',
  left: 'm15 6-6 6 6 6',
  down: 'm6 9 6 6 6-6',
  upload: 'M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4 M12 15V3m-5 5 5-5 5 5',
  download: 'M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4 M12 3v12m-5-5 5 5 5-5',
  logs: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z M8 8h8 M8 12h8 M8 16h5',
  exit: 'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5 M9 12h12m-5-5 5 5-5 5',
  close: 'M6 6l12 12M6 18 18 6',
  check: 'm4 12 5 5 11-11',
  sheet: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6M8 12h8v5H8zM12 12v5',
  refresh: 'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
  shield: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5Z M8.5 11.5l2.5 2.5 5-5',
};
export function Icon({ name, size = 19 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <img alt="" src="/mark.svg" />
      册页<span>人员档案系统</span>
    </div>
  );
}
export function ErrorText({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  wide?: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      className={wide ? 'large' : ''}
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="modal-body">
        <div className="between">
          <h2 id="dialog-title">{title}</h2>
          <button className="icon" aria-label="关闭" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Pager({
  page,
  total,
  pageSize,
  change,
  busy,
}: {
  page: number;
  total: number;
  pageSize: number;
  change: (page: number) => void;
  busy: boolean;
}) {
  const end = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span>共 {total} 条</span>
      <div>
        <button
          className="icon"
          aria-label="上一页"
          disabled={page === 1 || busy}
          onClick={() => change(page - 1)}
        >
          <Icon name="left" size={16} />
        </button>
        {page} / {end}
        <button
          className="icon"
          aria-label="下一页"
          disabled={page === end || busy}
          onClick={() => change(page + 1)}
        >
          <Icon name="right" size={16} />
        </button>
      </div>
    </div>
  );
}

export function localTime(time: string) {
  return new Date(time).toLocaleString('zh-CN', { hour12: false });
}
export function Notice({ children }: { children: ReactNode }) {
  return children ? (
    <div className="notice" role="status">
      <Icon name="check" size={17} />
      {children}
    </div>
  ) : null;
}
