export async function api<T>(url: string, body?: object): Promise<T> {
  const upload = body instanceof FormData;
  const response = await fetch('/api' + url, {
    method: body ? 'POST' : 'GET',
    headers: body && !upload ? { 'Content-Type': 'application/json' } : undefined,
    body: upload ? body : body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (response.status === 401 && url !== '/auth/login' && url !== '/auth/me') {
    window.dispatchEvent(new Event('session-ended'));
  }
  if (response.status === 404 && !data) {
    window.dispatchEvent(new Event('entry-ended'));
    throw new Error('请重新打开安全入口。');
  }
  if (!response.ok || !data) {
    throw new Error(data?.error || (response.status === 413 ? '上传文件过大。' : '服务异常，请稍后再试。'));
  }
  return data;
}
export function message(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : '连接失败，请检查网络后重试。';
}
export async function download(url: string, body: object) {
  const response = await fetch('/api' + url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 401) window.dispatchEvent(new Event('session-ended'));
  if (!response.ok)
    throw new Error((await response.json().catch(() => null))?.error || '导出失败，请重新打开安全入口。');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = `人员名册-${new Date().toLocaleDateString('sv-SE')}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
