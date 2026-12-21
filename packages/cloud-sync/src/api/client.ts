import type { DrawnixDocumentData } from '../format';
import type {
  AuthSnapshot,
  DocumentListResponse,
  LoginResponse,
  RemoteDocument,
  RemoteDocumentMeta,
  RemoteSession,
  RemoteUser,
} from './types';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly body?: unknown
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type CloudApiOptions = {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  deviceName?: () => string;
};

type RequestOptions = RequestInit & { allowRefresh?: boolean };

const DEFAULT_DEVICE_NAME_KEY = 'drawnix_cloud_device_name';

export const getOrCreateDeviceName = (): string => {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(DEFAULT_DEVICE_NAME_KEY);
      if (existing) {
        return existing;
      }
    }
  } catch {
    // ignore storage access errors
  }
  const platform =
    typeof navigator !== 'undefined' && navigator.platform ? navigator.platform : 'Web';
  const suffix = Math.random().toString(36).slice(2, 6);
  const name = `${platform} ${suffix}`;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEFAULT_DEVICE_NAME_KEY, name);
    }
  } catch {
    // ignore storage access errors
  }
  return name;
};

export class CloudApi {
  private accessToken: string | null = null;
  private user: RemoteUser | null = null;
  private readonly listeners = new Set<(snapshot: AuthSnapshot) => void>();
  private refreshInFlight: Promise<boolean> | null = null;
  private readonly fetchImpl: FetchLike;
  private readonly deviceName: () => string;
  private readonly baseUrl?: string;

  constructor(options: CloudApiOptions = {}) {
    this.baseUrl = options.baseUrl;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.deviceName = options.deviceName ?? getOrCreateDeviceName;
  }

  private resolveBaseUrl(): string {
    if (this.baseUrl !== undefined) {
      return this.baseUrl.replace(/\/$/, '');
    }
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
  }

  getAuthSnapshot(): AuthSnapshot {
    return { user: this.user, accessToken: this.accessToken };
  }

  subscribe(listener: (snapshot: AuthSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snapshot = this.getAuthSnapshot();
    this.listeners.forEach((listener) => listener(snapshot));
  }

  private setAuth(accessToken: string, user: RemoteUser): void {
    this.accessToken = accessToken;
    this.user = user;
    this.notify();
  }

  private clearAuth(): void {
    this.accessToken = null;
    this.user = null;
    this.notify();
  }

  private async rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!headers.has('x-device-name')) {
      headers.set('x-device-name', this.deviceName());
    }
    return this.fetchImpl(`${this.resolveBaseUrl()}${path}`, {
      credentials: 'include',
      ...init,
      headers,
    });
  }

  private async parseError(response: Response): Promise<ApiRequestError> {
    let body: { code?: string; message?: string } | undefined;
    try {
      body = (await response.json()) as { code?: string; message?: string };
    } catch {
      body = undefined;
    }
    return new ApiRequestError(
      response.status,
      body?.code ?? 'REQUEST_FAILED',
      body?.message ?? `Request failed with status ${response.status}`,
      body
    );
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { allowRefresh = true, ...init } = options;
    const headers = new Headers(init.headers);
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    const response = await this.rawFetch(path, { ...init, headers });
    if (
      response.status === 401 &&
      allowRefresh &&
      !path.startsWith('/api/auth/login') &&
      !path.startsWith('/api/auth/refresh')
    ) {
      const refreshed = await this.refreshSession();
      if (refreshed) {
        return this.request<T>(path, { ...options, allowRefresh: false });
      }
    }
    if (!response.ok) {
      throw await this.parseError(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  async initializeAuth(): Promise<RemoteUser | null> {
    const refreshed = await this.refreshSession();
    return refreshed ? this.user : null;
  }

  async refreshSession(): Promise<boolean> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }
    this.refreshInFlight = (async () => {
      try {
        const response = await this.rawFetch('/api/auth/refresh', { method: 'POST' });
        if (!response.ok) {
          this.clearAuth();
          return false;
        }
        const data = (await response.json()) as LoginResponse;
        this.setAuth(data.accessToken, data.user);
        return true;
      } catch {
        this.clearAuth();
        return false;
      } finally {
        this.refreshInFlight = null;
      }
    })();
    return this.refreshInFlight;
  }

  async login(username: string, password: string, deviceName?: string): Promise<RemoteUser> {
    const data = await this.request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        deviceName: deviceName ?? this.deviceName(),
      }),
      allowRefresh: false,
    });
    this.setAuth(data.accessToken, data.user);
    return data.user;
  }

  async logout(): Promise<void> {
    try {
      await this.request<void>('/api/auth/logout', { method: 'POST', allowRefresh: false });
    } finally {
      this.clearAuth();
    }
  }

  async me(): Promise<RemoteUser> {
    const user = await this.request<RemoteUser>('/api/auth/me');
    this.user = user;
    this.notify();
    return user;
  }

  async listSessions(): Promise<RemoteSession[]> {
    const result = await this.request<{ items: RemoteSession[] }>('/api/auth/sessions');
    return result.items;
  }

  async revokeSession(id: string): Promise<void> {
    await this.request<void>(`/api/auth/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async listDocuments(cursor?: string | null, limit?: number): Promise<DocumentListResponse> {
    const params = new URLSearchParams();
    if (cursor) {
      params.set('cursor', cursor);
    }
    if (limit) {
      params.set('limit', String(limit));
    }
    const query = params.toString();
    return this.request<DocumentListResponse>(`/api/documents${query ? `?${query}` : ''}`);
  }

  async getDocument(id: string): Promise<RemoteDocument> {
    return this.request<RemoteDocument>(`/api/documents/${encodeURIComponent(id)}`);
  }

  async createDocument(input: {
    id: string;
    name: string;
    content: DrawnixDocumentData;
  }): Promise<RemoteDocumentMeta> {
    return this.request<RemoteDocumentMeta>('/api/documents', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async updateDocument(
    id: string,
    input: {
      name?: string;
      content: DrawnixDocumentData;
      base_revision: number;
    }
  ): Promise<RemoteDocumentMeta> {
    return this.request<RemoteDocumentMeta>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  async deleteDocument(id: string): Promise<RemoteDocumentMeta> {
    return this.request<RemoteDocumentMeta>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async restoreDocument(id: string): Promise<RemoteDocumentMeta> {
    return this.request<RemoteDocumentMeta>(`/api/documents/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    });
  }
}
