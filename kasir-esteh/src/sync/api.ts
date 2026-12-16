import {
  clearNativeRefreshToken,
  getNativeRefreshToken,
  nativeAuthAvailable,
  saveNativeRefreshToken,
} from '../utils/nativeFile';
import type {
  AuthResponse,
  PullResponse,
  PushBody,
  PushResponse,
  SyncApi,
} from './types';

/**
 * Klien API sync.
 *
 * Access token hanya disimpan di memori. Web memakai cookie refresh
 * httpOnly (credentials: 'include'). APK (jembatan native punya fungsi
 * token) mengirim header x-kasir-client: apk dan menyimpan refresh token
 * lewat jembatan native; refresh/logout memakai header x-refresh-token
 * tanpa credentials. APK lama tanpa fungsi token dianggap web.
 */

export class ApiError extends Error {
  status?: number;
  network: boolean;
  constructor(message: string, opts?: { status?: number; network?: boolean }) {
    super(message);
    this.status = opts?.status;
    this.network = opts?.network ?? false;
  }
}

/**
 * Normalisasi alamat server yang diketik user: buang spasi dan slash di
 * akhir, tambahkan https:// bila hanya menulis domain. Kosong tetap kosong.
 * Melempar ApiError dengan pesan siap tampil bila tidak valid.
 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new ApiError(
      'Alamat server tidak valid. Contoh: kasir.contoh.com atau https://kasir.contoh.com.',
    );
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ApiError('Alamat server harus diawali https:// atau http://.');
  }
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

type FetchFn = typeof fetch;

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** Kirim Authorization Bearer dan coba refresh sekali bila 401. */
  auth?: boolean;
  /** Endpoint cookie web: login/setup/refresh/logout. */
  cookie?: boolean;
  /** Header tambahan, mis. x-refresh-token untuk APK. */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export class ApiClient implements SyncApi {
  private accessToken = '';
  private readonly getServer: () => string;
  private readonly fetchFn: FetchFn;
  private readonly onAuth?: (auth: AuthResponse) => void;

  constructor(opts: {
    getServer: () => string;
    fetchFn?: FetchFn;
    onAuth?: (auth: AuthResponse) => void;
  }) {
    this.getServer = opts.getServer;
    this.fetchFn = opts.fetchFn ?? ((...args) => fetch(...args));
    this.onAuth = opts.onAuth;
  }

  /** Mode APK: jembatan native tersedia dan punya fungsi token. */
  isApk(): boolean {
    return nativeAuthAvailable();
  }

  hasAccessToken(): boolean {
    return this.accessToken !== '';
  }

  clearSession(): void {
    this.accessToken = '';
    clearNativeRefreshToken();
  }

  private async rawRequest<T>(path: string, opts: RequestOptions): Promise<T> {
    const server = this.getServer();
    if (!server) {
      throw new ApiError('Alamat server belum diatur. Isi dulu di Akun & sync.');
    }
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (opts.auth && this.accessToken) {
      headers.authorization = `Bearer ${this.accessToken}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);
    let response: Response;
    try {
      response = await this.fetchFn(`${server}${path}`, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        credentials: opts.cookie && !this.isApk() ? 'include' : 'omit',
        signal: controller.signal,
      });
    } catch {
      throw new ApiError(
        'Tidak bisa terhubung ke server. Periksa alamat server dan koneksi internet, lalu coba lagi.',
        { network: true },
      );
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text().catch(() => '');
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      const serverMessage =
        data && typeof data === 'object'
          ? ((data as { message?: unknown }).message ??
            (data as { error?: unknown }).error)
          : undefined;
      const fallback =
        response.status === 401
          ? 'Email atau password salah, atau sesi sudah berakhir. Masuk lagi.'
          : response.status === 403
            ? 'Akun ini tidak punya izin untuk aksi itu.'
            : response.status === 409
              ? 'Data itu sudah terdaftar di server.'
              : `Server menolak permintaan (kode ${response.status}). Coba lagi.`;
      throw new ApiError(
        typeof serverMessage === 'string' && serverMessage ? serverMessage : fallback,
        { status: response.status },
      );
    }
    return data as T;
  }

  private async request<T>(path: string, opts: RequestOptions): Promise<T> {
    try {
      return await this.rawRequest<T>(path, opts);
    } catch (err) {
      if (opts.auth && err instanceof ApiError && err.status === 401) {
        // Access token kedaluwarsa: refresh sekali, lalu ulangi permintaan.
        await this.refresh();
        return this.rawRequest<T>(path, opts);
      }
      throw err;
    }
  }

  private applyAuth(auth: AuthResponse): AuthResponse {
    this.accessToken = auth.accessToken;
    if (this.isApk() && auth.refreshToken) {
      saveNativeRefreshToken(auth.refreshToken);
    }
    this.onAuth?.(auth);
    return auth;
  }

  private apkHeaders(): Record<string, string> {
    return this.isApk() ? { 'x-kasir-client': 'apk' } : {};
  }

  async setupStatus(): Promise<{ needsSetup: boolean }> {
    return this.rawRequest('/auth/setup-status', { timeoutMs: 15000 });
  }

  async setupOwner(input: {
    shopName: string;
    fullName: string;
    email: string;
    password: string;
  }): Promise<AuthResponse> {
    const auth = await this.rawRequest<AuthResponse>('/auth/setup-owner', {
      method: 'POST',
      body: input,
      cookie: true,
      headers: this.apkHeaders(),
    });
    return this.applyAuth(auth);
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    const auth = await this.rawRequest<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
      cookie: true,
      headers: this.apkHeaders(),
    });
    return this.applyAuth(auth);
  }

  async refresh(): Promise<AuthResponse> {
    const headers = this.apkHeaders();
    if (this.isApk()) {
      const token = getNativeRefreshToken();
      if (!token) {
        throw new ApiError('Belum masuk. Masuk dulu di Akun & sync.', { status: 401 });
      }
      headers['x-refresh-token'] = token;
    }
    const auth = await this.rawRequest<AuthResponse>('/auth/refresh', {
      method: 'POST',
      cookie: true,
      headers,
      timeoutMs: 15000,
    });
    return this.applyAuth(auth);
  }

  async logout(): Promise<void> {
    const headers = this.apkHeaders();
    if (this.isApk()) {
      const token = getNativeRefreshToken();
      if (token) headers['x-refresh-token'] = token;
    }
    try {
      await this.rawRequest('/auth/logout', {
        method: 'POST',
        cookie: true,
        headers,
        timeoutMs: 15000,
      });
    } finally {
      this.clearSession();
    }
  }

  async push(body: PushBody): Promise<PushResponse> {
    return this.request<PushResponse>('/sync/push', {
      method: 'POST',
      body,
      auth: true,
    });
  }

  async pull(since: number, limit: number): Promise<PullResponse> {
    return this.request<PullResponse>(
      `/sync/pull?since=${encodeURIComponent(since)}&limit=${encodeURIComponent(limit)}`,
      { auth: true },
    );
  }
}
