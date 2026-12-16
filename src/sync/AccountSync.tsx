import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CloudUpload, LogOut, RefreshCw, TriangleAlert } from 'lucide-react';
import { db, SETTINGS_ID } from '../db/db';
import { useUi } from '../store/store';
import { inputClass, labelClass } from '../components/common/common';
import { formatTanggalJam } from '../utils/format';
import { useSyncStore } from './store';
import type { SyncStatus } from './types';

export const SYNC_STATUS_LABEL: Record<SyncStatus, string> = {
  tersinkron: 'Tersinkron',
  menunggu: 'Menunggu sync',
  offline: 'Offline',
  gagal: 'Sync gagal',
  'belum-login': 'Belum masuk',
};

export const SYNC_STATUS_DOT: Record<SyncStatus, string> = {
  tersinkron: 'bg-daun',
  menunggu: 'bg-seduhan',
  offline: 'bg-tinta/40',
  gagal: 'bg-gulamerah',
  'belum-login': 'bg-tinta/40',
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Terjadi kesalahan. Coba lagi.';
}

/** Form masuk + buat akun pemilik pertama, dipakai layar awal dan Pengaturan. */
function AuthForms() {
  const needsSetup = useSyncStore((s) => s.needsSetup);
  const login = useSyncStore((s) => s.login);
  const setupOwner = useSyncStore((s) => s.setupOwner);
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [], undefined);
  const toast = useUi((s) => s.toast);

  const [mode, setMode] = useState<'masuk' | 'buat'>('masuk');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shopName, setShopName] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (needsSetup) setMode('buat');
  }, [needsSetup]);

  useEffect(() => {
    if (settings?.shopName && !shopName) setShopName(settings.shopName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.shopName]);

  const submit = async () => {
    if (busy) return;
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError('Email belum benar. Contoh: pemilik@tokoku.id.');
      return;
    }
    if (!password) {
      setError('Password wajib diisi.');
      return;
    }
    if (mode === 'buat' && (!shopName.trim() || !fullName.trim())) {
      setError('Nama toko dan nama pemilik wajib diisi.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'buat') {
        await setupOwner({ shopName, fullName, email, password });
        toast('Akun pemilik dibuat, data mulai tersinkron');
      } else {
        await login(email, password);
        toast('Sudah masuk, data mulai tersinkron');
      }
      setPassword('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {needsSetup === null && (
        <p className="rounded-tombol bg-es px-4 py-3 text-sm text-tinta/65">
          Cek koneksi server dulu untuk tahu apakah akun pemilik pertama perlu
          dibuat atau cukup masuk.
        </p>
      )}
      {needsSetup && mode === 'masuk' && (
        <p className="rounded-tombol bg-es px-4 py-3 text-sm text-tinta/65">
          Server ini belum punya akun pemilik. Buat akun pemilik pertama di
          bawah, sesudah itu kasir lain bisa dibuatkan akun oleh pemilik.
        </p>
      )}

      <div className="mt-4 flex gap-2" role="tablist" aria-label="Masuk atau buat akun">
        <button
          type="button"
          aria-pressed={mode === 'masuk'}
          onClick={() => setMode('masuk')}
          className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
            mode === 'masuk' ? 'bg-daun text-kertas' : 'border border-garis bg-kertas'
          }`}
        >
          Masuk
        </button>
        {needsSetup && (
          <button
            type="button"
            aria-pressed={mode === 'buat'}
            onClick={() => setMode('buat')}
            className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${
              mode === 'buat' ? 'bg-daun text-kertas' : 'border border-garis bg-kertas'
            }`}
          >
            Buat akun pemilik pertama
          </button>
        )}
      </div>

      <div className="mt-4 grid gap-3">
        {mode === 'buat' && (
          <>
            <div>
              <label className={labelClass} htmlFor="akun-nama-toko">
                Nama toko
              </label>
              <input
                id="akun-nama-toko"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className={inputClass}
                autoComplete="organization"
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="akun-nama-pemilik">
                Nama pemilik
              </label>
              <input
                id="akun-nama-pemilik"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClass}
                autoComplete="name"
              />
            </div>
          </>
        )}
        <div>
          <label className={labelClass} htmlFor="akun-email">
            Email
          </label>
          <input
            id="akun-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="pemilik@tokoku.id"
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="akun-password">
            Password
          </label>
          <input
            id="akun-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            autoComplete={mode === 'buat' ? 'new-password' : 'current-password'}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-gulamerah">
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={() => void submit()}
        className="mt-4 min-h-[52px] w-full rounded-tombol bg-daun px-5 font-bold text-kertas disabled:opacity-60"
      >
        {busy
          ? 'Memproses'
          : mode === 'buat'
            ? 'Buat akun pemilik dan mulai sync'
            : 'Masuk dan mulai sync'}
      </button>
    </div>
  );
}


/**
 * Default alamat server di web Vercel: API jalan satu domain di /api,
 * jadi kolomnya terisi origin sendiri + /api dan user tinggal simpan.
 * Di APK (file://) dan localhost tidak ada default; APK diisi manual
 * https://kasir-es-teh-github.vercel.app/api.
 */
function defaultServerText(): string {
  try {
    const { protocol, hostname, origin } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.vercel.app')) {
      return `${origin}/api`;
    }
  } catch {
    // abaikan, tanpa default
  }
  return '';
}

/** Panel Pengaturan > Akun & sync. */
export function AccountSyncPanel() {
  const server = useSyncStore((s) => s.server);
  const user = useSyncStore((s) => s.user);
  const shop = useSyncStore((s) => s.shop);
  const status = useSyncStore((s) => s.status);
  const message = useSyncStore((s) => s.message);
  const lastSyncAt = useSyncStore((s) => s.lastSyncAt);
  const warnings = useSyncStore((s) => s.warnings);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const syncing = useSyncStore((s) => s.syncing);
  const saveServer = useSyncStore((s) => s.saveServer);
  const syncNow = useSyncStore((s) => s.syncNow);
  const logout = useSyncStore((s) => s.logout);
  const chooseLocalMode = useSyncStore((s) => s.chooseLocalMode);
  const toast = useUi((s) => s.toast);
  const askConfirm = useUi((s) => s.askConfirm);

  const [serverText, setServerText] = useState(server || defaultServerText());
  const [checking, setChecking] = useState(false);
  const [serverMessage, setServerMessage] = useState('');

  useEffect(() => setServerText(server || defaultServerText()), [server]);

  const handleSaveServer = async () => {
    if (checking) return;
    setChecking(true);
    setServerMessage('');
    try {
      const result = await saveServer(serverText);
      setServerMessage(result);
      toast('Alamat server disimpan');
    } catch (err) {
      setServerMessage(errorText(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="mt-5 rounded-panel border border-garis bg-kertas p-5">
      <h2 className="text-xl font-semibold">Akun &amp; sync</h2>
      <p className="mt-1 text-sm text-tinta/65">
        Dengan akun, menu, stok, dan riwayat order tersinkron antar device
        lewat server toko. Tanpa akun, kasir tetap jalan dan data hanya
        tersimpan di device ini.
      </p>

      <div className="mt-4">
        <label className={labelClass} htmlFor="akun-server">
          Alamat server
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="akun-server"
            value={serverText}
            onChange={(e) => setServerText(e.target.value)}
            placeholder="kasir-es-teh-github.vercel.app/api"
            autoCapitalize="none"
            autoCorrect="off"
            inputMode="url"
            className={`${inputClass} min-w-[220px] flex-1`}
          />
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleSaveServer()}
            className="min-h-[44px] shrink-0 rounded-tombol bg-daun px-5 font-semibold text-kertas disabled:opacity-60"
          >
            {checking ? 'Mengecek' : 'Simpan dan cek koneksi'}
          </button>
        </div>
        <p className="mt-1.5 text-sm text-tinta/65">
          Di web Vercel alamatnya sudah terisi sendiri, tinggal simpan. Di
          APK isi https://kasir-es-teh-github.vercel.app/api. Kosongkan
          untuk mematikan sync.
        </p>
        {serverMessage && (
          <p className="mt-2 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-daun">
            {serverMessage}
          </p>
        )}
      </div>

      {user ? (
        <div className="mt-5 border-t border-garis pt-4">
          <p className="font-semibold">{user.fullName}</p>
          <p className="text-sm text-tinta/65">
            {user.email} · {user.role === 'OWNER' ? 'Pemilik' : 'Kasir'}
            {shop ? ` · ${shop.name}` : ''}
          </p>
          {user.mustChangePassword && (
            <p className="mt-2 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-seduhan">
              Akun ini memakai password sementara dari pemilik.
            </p>
          )}
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${SYNC_STATUS_DOT[status]}`} />
            {SYNC_STATUS_LABEL[status]}
            {pendingCount > 0 && (
              <span className="uang font-normal text-tinta/65">
                {pendingCount} perubahan menunggu
              </span>
            )}
          </p>
          <p className="mt-1 text-sm text-tinta/65">{message}</p>
          {lastSyncAt && (
            <p className="uang mt-1 text-sm text-tinta/65">
              Sync terakhir {formatTanggalJam(lastSyncAt)}
            </p>
          )}
          {warnings.length > 0 && (
            <ul className="mt-3 grid gap-2">
              {warnings.map((warning) => (
                <li
                  key={warning}
                  className="flex items-start gap-2 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-seduhan"
                >
                  <TriangleAlert size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void syncNow()}
              className="flex min-h-[48px] items-center gap-2 rounded-tombol bg-daun px-5 font-bold text-kertas disabled:opacity-60"
            >
              <RefreshCw size={18} strokeWidth={1.75} />
              {syncing ? 'Menyinkronkan' : 'Sync sekarang'}
            </button>
            <button
              type="button"
              onClick={() =>
                askConfirm({
                  title: 'Keluar dari akun?',
                  message:
                    'Sync berhenti di device ini. Data lokal tidak dihapus, order tetap bisa dibuat tanpa akun.',
                  confirmLabel: 'Keluar',
                  onConfirm: async () => {
                    await logout();
                    toast('Sudah keluar, data lokal tetap ada');
                  },
                })
              }
              className="flex min-h-[48px] items-center gap-2 rounded-tombol border border-garis px-5 font-semibold text-gulamerah"
            >
              <LogOut size={18} strokeWidth={1.75} />
              Keluar
            </button>
          </div>
          <p className="mt-2 text-sm text-tinta/65">
            Keluar tidak menghapus data lokal di device ini.
          </p>
        </div>
      ) : server ? (
        <div className="mt-5 border-t border-garis pt-4">
          <AuthForms />
          <button
            type="button"
            onClick={() => {
              chooseLocalMode();
              toast('Pakai tanpa akun, data hanya di device ini');
            }}
            className="mt-3 min-h-[48px] w-full rounded-tombol border border-garis px-5 font-semibold"
          >
            Pakai tanpa akun (data hanya di device ini)
          </button>
        </div>
      ) : (
        <p className="mt-4 flex items-start gap-2 rounded-tombol bg-es px-4 py-3 text-sm text-tinta/65">
          <CloudUpload size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-daun" />
          Belum ada alamat server, jadi kasir berjalan lokal. Isi alamat
          server toko di atas bila mau sync antar device.
        </p>
      )}
    </section>
  );
}

/**
 * Layar awal bila alamat server sudah diatur tapi belum login dan user
 * belum memilih mode lokal. Tanpa alamat server layar ini tidak pernah
 * tampil, kasir langsung terbuka seperti biasa.
 */
export function AuthGate() {
  const server = useSyncStore((s) => s.server);
  const message = useSyncStore((s) => s.message);
  const chooseLocalMode = useSyncStore((s) => s.chooseLocalMode);
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [], undefined);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-es px-4 py-8">
      <main className="w-full max-w-md rounded-panel border border-garis bg-kertas p-6 shadow-panel">
        <div
          aria-hidden="true"
          className="flex h-11 w-11 items-center justify-center rounded-tombol bg-daun text-xl font-bold text-kertas"
        >
          E
        </div>
        <h1 className="mt-4 text-[28px] font-bold leading-tight">
          {settings?.shopName || 'Kasir Es Teh'}
        </h1>
        <p className="mt-1 text-sm text-tinta/65">
          Masuk supaya menu, stok, dan riwayat tersinkron dengan device lain
          lewat {server}. Atau pakai tanpa akun, data hanya di device ini.
        </p>
        {message && message !== 'Belum masuk. Data hanya tersimpan di device ini.' && (
          <p className="mt-3 rounded-tombol bg-es px-4 py-3 text-sm font-semibold text-seduhan">
            {message}
          </p>
        )}
        <div className="mt-2">
          <AuthForms />
        </div>
        <button
          type="button"
          onClick={chooseLocalMode}
          className="mt-3 min-h-[52px] w-full rounded-tombol border border-garis px-5 font-semibold"
        >
          Pakai tanpa akun (data hanya di device ini)
        </button>
      </main>
    </div>
  );
}
