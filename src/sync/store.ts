import { create } from 'zustand';
import { uid } from '../utils/format';
import { ApiClient, ApiError, normalizeServerUrl } from './api';
import { dexieSyncStore } from './dexieStore';
import { SyncEngine } from './engine';
import type { AuthUser, Shop, SyncStatus } from './types';

/**
 * Store akun & sync.
 *
 * Alamat server, info user/toko, dan pilihan mode lokal disimpan di
 * localStorage. Access token hanya di memori (ApiClient), refresh token
 * web di cookie httpOnly, APK di SharedPreferences lewat jembatan native.
 * Password tidak pernah disimpan.
 */

const SERVER_KEY = 'kasir-sync-server';
const SESSION_KEY = 'kasir-sync-session';
const LOCAL_MODE_KEY = 'kasir-sync-local-mode';
const DEVICE_KEY = 'kasir-sync-device-id';

function storageGet(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function storageSet(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // localStorage tidak tersedia: sesi hanya selama aplikasi terbuka.
  }
}

function deviceId(): string {
  const existing = storageGet(DEVICE_KEY);
  if (existing) return existing;
  const created = uid();
  storageSet(DEVICE_KEY, created);
  return created;
}

export type GateState = 'none' | 'checking' | 'show';

interface SyncState {
  server: string;
  user: AuthUser | null;
  shop: Shop | null;
  status: SyncStatus;
  message: string;
  lastSyncAt: number | null;
  warnings: string[];
  pendingCount: number;
  syncing: boolean;
  needsSetup: boolean | null;
  gate: GateState;
  localMode: boolean;
  init: () => Promise<void>;
  saveServer: (raw: string) => Promise<string>;
  checkConnection: () => Promise<string>;
  login: (email: string, password: string) => Promise<void>;
  setupOwner: (input: {
    shopName: string;
    fullName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  chooseLocalMode: () => void;
  syncNow: () => Promise<void>;
  notifyOrderDone: () => void;
}

let api: ApiClient;
let engine: SyncEngine;
let initPromise: Promise<void> | null = null;
let syncRerun = false;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

function shopKeyOf(server: string, shop: Shop | null): string {
  return shop ? `${server}|${shop.id}` : '';
}

export const useSyncStore = create<SyncState>()((set, get) => {
  api = new ApiClient({
    getServer: () => get().server,
    onAuth: (auth) => {
      storageSet(
        SESSION_KEY,
        JSON.stringify({ user: auth.user, shop: auth.shop }),
      );
      set({ user: auth.user, shop: auth.shop });
    },
  });
  engine = new SyncEngine({ store: dexieSyncStore, api, deviceId: deviceId() });

  const refreshPending = async () => {
    const key = shopKeyOf(get().server, get().shop);
    if (!key) {
      set({ pendingCount: 0 });
      return 0;
    }
    const pending = await engine.pendingCount(key).catch(() => 0);
    set({ pendingCount: pending });
    return pending;
  };

  return {
    server: storageGet(SERVER_KEY),
    user: null,
    shop: null,
    status: 'belum-login',
    message: 'Belum masuk. Data hanya tersimpan di device ini.',
    lastSyncAt: null,
    warnings: [],
    pendingCount: 0,
    syncing: false,
    needsSetup: null,
    // Server sudah diatur dan belum memilih mode lokal: langsung layar
    // pemeriksaan akun, tanpa kedip kasir sebelum gate tampil.
    gate:
      storageGet(SERVER_KEY) && storageGet(LOCAL_MODE_KEY) !== '1'
        ? 'checking'
        : 'none',
    localMode: storageGet(LOCAL_MODE_KEY) === '1',

    init: () => {
      if (initPromise) return initPromise;
      initPromise = (async () => {
        // Sync berkala + saat kembali online, hanya bila sedang login.
        setInterval(() => {
          if (get().user) void get().syncNow();
        }, 60_000);
        window.addEventListener('online', () => {
          if (get().user) void get().syncNow();
        });

        const { server, localMode } = get();
        let storedSession: { user: AuthUser; shop: Shop } | null = null;
        try {
          const raw = storageGet(SESSION_KEY);
          if (raw) storedSession = JSON.parse(raw) as { user: AuthUser; shop: Shop };
        } catch {
          storedSession = null;
        }
        if (storedSession) {
          set({ user: storedSession.user, shop: storedSession.shop });
          const key = shopKeyOf(server, storedSession.shop);
          const last = await dexieSyncStore
            .getMeta(`lastSyncAt:${key}`)
            .catch(() => undefined);
          if (typeof last === 'number') set({ lastSyncAt: last });
          await refreshPending();
        }

        if (!server || localMode) {
          set({ gate: 'none' });
          return;
        }
        set({ gate: 'checking' });
        try {
          await api.refresh();
          set({ gate: 'none', localMode: false });
          storageSet(LOCAL_MODE_KEY, '');
          await get().syncNow();
        } catch (err) {
          if (err instanceof ApiError && err.network && storedSession) {
            // Pernah login dan server tidak terjangkau: kasir tetap jalan
            // offline dengan data lokal, sync menyusul saat online.
            set({
              gate: 'none',
              status: 'offline',
              message: 'Offline. Order tetap tercatat di device ini dan tersinkron saat online lagi.',
            });
            return;
          }
          if (err instanceof ApiError && err.status === 401) {
            storageSet(SESSION_KEY, '');
            set({ user: null, shop: null, status: 'belum-login' });
          }
          set({
            gate: 'show',
            message:
              err instanceof ApiError && err.network
                ? 'Tidak bisa terhubung ke server. Periksa koneksi, atau pakai tanpa akun dulu.'
                : get().message,
          });
          void get().checkConnection().catch(() => undefined);
        }
      })();
      return initPromise;
    },

    saveServer: async (raw) => {
      const normalized = normalizeServerUrl(raw);
      const previous = get().server;
      if (normalized !== previous && get().user) {
        // Token lama milik server lama, tidak dipakai di server baru.
        api.clearSession();
        storageSet(SESSION_KEY, '');
        set({ user: null, shop: null, status: 'belum-login', warnings: [] });
      }
      storageSet(SERVER_KEY, normalized);
      set({ server: normalized, needsSetup: null });
      if (!normalized) {
        set({
          gate: 'none',
          message: 'Alamat server dikosongkan. Data hanya tersimpan di device ini.',
        });
        return 'Alamat server dikosongkan. Kasir jalan lokal seperti biasa.';
      }
      return get().checkConnection();
    },

    checkConnection: async () => {
      if (!get().server) {
        throw new ApiError('Alamat server belum diatur. Isi dulu alamat servernya.');
      }
      const result = await api.setupStatus();
      set({ needsSetup: result.needsSetup });
      return result.needsSetup
        ? 'Terhubung ke server. Akun pemilik pertama belum dibuat, buat di bawah.'
        : 'Terhubung ke server. Masuk dengan akun yang sudah ada.';
    },

    login: async (email, password) => {
      await api.login(email.trim(), password);
      storageSet(LOCAL_MODE_KEY, '');
      set({ localMode: false, gate: 'none', needsSetup: false });
      await get().syncNow();
    },

    setupOwner: async (input) => {
      await api.setupOwner({
        shopName: input.shopName.trim(),
        fullName: input.fullName.trim(),
        email: input.email.trim(),
        password: input.password,
      });
      storageSet(LOCAL_MODE_KEY, '');
      set({ localMode: false, gate: 'none', needsSetup: false });
      await get().syncNow();
    },

    logout: async () => {
      try {
        await api.logout();
      } catch {
        api.clearSession();
      }
      storageSet(SESSION_KEY, '');
      storageSet(LOCAL_MODE_KEY, '');
      set({
        user: null,
        shop: null,
        status: 'belum-login',
        message: 'Sudah keluar. Data lokal di device ini tidak dihapus.',
        warnings: [],
        pendingCount: 0,
        localMode: false,
        gate: get().server ? 'show' : 'none',
      });
      if (get().server) void get().checkConnection().catch(() => undefined);
    },

    chooseLocalMode: () => {
      storageSet(LOCAL_MODE_KEY, '1');
      set({
        localMode: true,
        gate: 'none',
        status: 'belum-login',
        message: 'Pakai tanpa akun. Data hanya tersimpan di device ini.',
      });
    },

    syncNow: async () => {
      const { user, shop, server } = get();
      if (!user || !shop || !server) return;
      if (get().syncing) {
        syncRerun = true;
        return;
      }
      set({ syncing: true, status: 'menunggu', message: 'Menyinkronkan data ke server.' });
      try {
        const result = await engine.sync(shopKeyOf(server, shop), user.role);
        set({
          status: 'tersinkron',
          message: 'Semua data sudah tersinkron ke server.',
          lastSyncAt: Date.now(),
          warnings: result.warnings,
          pendingCount: 0,
        });
      } catch (err) {
        const pending = await refreshPending();
        if (err instanceof ApiError && err.status === 401) {
          set({
            status: 'belum-login',
            message: 'Sesi berakhir. Masuk lagi di Pengaturan, menu Akun & sync.',
          });
        } else if (err instanceof ApiError && err.network) {
          set({
            status: 'offline',
            message:
              pending > 0
                ? `Offline. ${pending} perubahan menunggu dan tersinkron saat online lagi. Kasir tetap bisa dipakai.`
                : 'Offline. Kasir tetap bisa dipakai, sync menyusul saat online lagi.',
          });
        } else {
          set({
            status: 'gagal',
            message:
              err instanceof Error
                ? `Sync gagal. ${err.message}`
                : 'Sync gagal. Coba lagi lewat tombol Sync sekarang.',
          });
        }
      } finally {
        set({ syncing: false });
        if (syncRerun) {
          syncRerun = false;
          void get().syncNow();
        }
      }
    },

    notifyOrderDone: () => {
      if (!get().user) return;
      if (notifyTimer) clearTimeout(notifyTimer);
      notifyTimer = setTimeout(() => {
        notifyTimer = null;
        void get().syncNow();
      }, 300);
    },
  };
});

/** Info kasir untuk order baru, kosong bila belum login. */
export function currentCashier(): { cashierId?: string; cashierName?: string } {
  const user = useSyncStore.getState().user;
  return user ? { cashierId: user.id, cashierName: user.fullName } : {};
}

export function notifyOrderDone(): void {
  useSyncStore.getState().notifyOrderDone();
}
