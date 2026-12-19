const TOKEN_KEY = 'guobiao_token';
const TOKEN_EXP_KEY = 'guobiao_token_exp';
const THIRTY_DAYS_SEC = 30 * 24 * 60 * 60;
const THIRTY_DAYS_MS = THIRTY_DAYS_SEC * 1000;

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function getToken(): string | null {
  try {
    const expRaw = localStorage.getItem(TOKEN_EXP_KEY);
    if (expRaw && Number(expRaw) > 0 && Date.now() > Number(expRaw)) {
      setToken(null);
      return null;
    }
    const stored = localStorage.getItem(TOKEN_KEY);
    if (stored) return stored;
  } catch {
    // Fallback to cookie if localStorage is unavailable
  }
  const cookieToken = readCookie(TOKEN_KEY);
  if (cookieToken) {
    try {
      localStorage.setItem(TOKEN_KEY, cookieToken);
      localStorage.setItem(TOKEN_EXP_KEY, String(Date.now() + THIRTY_DAYS_MS));
    } catch {
      // Ignore storage error
    }
    return cookieToken;
  }
  return null;
}

export function setToken(token: string | null): void {
  if (token) {
    try {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_EXP_KEY, String(Date.now() + THIRTY_DAYS_MS));
    } catch {
      // Ignore
    }
    if (typeof document !== 'undefined') {
      document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; Max-Age=${THIRTY_DAYS_SEC}; Path=/; SameSite=Lax`;
    }
  } else {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_EXP_KEY);
    } catch {
      // Ignore
    }
    if (typeof document !== 'undefined') {
      document.cookie = `${TOKEN_KEY}=; Max-Age=0; Path=/; SameSite=Lax`;
    }
  }
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError((data as { error?: string }).error || `请求失败 (${res.status})`, res.status);
  }
  return data as T;
}

export type WsHandler = (event: string, payload: unknown) => void;

export class GameSocket {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsHandler>();
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private closedManually = false;

  public connect(token: string): void {
    this.closedManually = false;
    this.cleanup();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.emit('ws:connected', {});
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event: 'ping', payload: {} }));
        }
      }, 20000);
    };

    ws.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as { event: string; payload: unknown };
        this.emit(parsed.event, parsed.payload);
      } catch {
        // ignore malformed
      }
    };

    ws.onclose = () => {
      this.emit('ws:disconnected', {});
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (!this.closedManually) {
        const t = getToken();
        if (t) {
          this.reconnectTimer = window.setTimeout(() => this.connect(t), 2500);
        }
      }
    };
  }

  public send(event: string, payload: Record<string, unknown> = {}): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, payload }));
    }
  }

  public subscribe(fn: WsHandler): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(event: string, payload: unknown): void {
    for (const fn of this.listeners) fn(event, payload);
  }

  public disconnect(): void {
    this.closedManually = true;
    this.cleanup();
  }

  private cleanup(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

export const gameSocket = new GameSocket();
