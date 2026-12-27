const API_BASE = 'http://127.0.0.1:3141/api';

export async function apiGet<T = any>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

export async function apiPost<T = any>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `POST ${path} failed: ${res.status}`);
  return data;
}

export function openExternalUrl(url: string) {
  const w = window as unknown as { aetherElectron?: { openExternal: (u: string) => void } };
  if (w.aetherElectron?.openExternal) {
    w.aetherElectron.openExternal(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
