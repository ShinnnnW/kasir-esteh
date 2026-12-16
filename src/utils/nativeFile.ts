/**
 * Jembatan pemilih file native Android (APK).
 *
 * Di dalam APK, ketukan tombol unggah tidak lagi bergantung pada pemilih
 * file bawaan WebView (onShowFileChooser) yang di sebagian HP tidak
 * memunculkan apa pun. Sebagai gantinya halaman memanggil
 * window.KasirAndroid.pickImage/pickBackupFile, Android membuka pemilih
 * sistem, membaca file terpilih, lalu mengembalikannya sebagai base64
 * lewat window.__kasirFileResult. Di browser biasa (Chrome) jembatan ini
 * tidak ada dan pemanggil memakai <input type="file"> seperti semula.
 */

export type NativePickKind = 'image' | 'backup';

interface KasirAndroidBridge {
  pickImage: (callbackId: string) => void;
  pickBackupFile: (callbackId: string) => void;
  /**
   * Penyimpanan refresh token sync di SharedPreferences privat Android.
   * APK lama belum punya fungsi ini; pemanggil harus mengecek dulu lewat
   * nativeAuthAvailable() dan menganggapnya web bila tidak ada.
   */
  saveRefreshToken?: (token: string) => void;
  getRefreshToken?: () => string;
  clearRefreshToken?: () => void;
}

interface NativePickResult {
  id: string;
  status: 'ok' | 'cancel' | 'error' | 'too_large';
  name?: string;
  mime?: string;
  base64?: string;
  message?: string;
}

declare global {
  interface Window {
    KasirAndroid?: KasirAndroidBridge;
    __kasirFileResult?: (json: string) => void;
  }
}

/** Batas ukuran file dari jembatan native, selaras dengan sisi Android. */
export const NATIVE_PICK_MAX_BYTES: Record<NativePickKind, number> = {
  image: 15 * 1024 * 1024,
  backup: 20 * 1024 * 1024,
};

export function nativePickerAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.KasirAndroid?.pickImage === 'function' &&
    typeof window.KasirAndroid?.pickBackupFile === 'function'
  );
}

/** Ubah base64 menjadi File supaya handler lama (kompresi, impor) tetap jalan. */
export function base64ToFile(base64: string, name: string, mime: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name || 'file', { type: mime || 'application/octet-stream' });
}

type PendingPick = {
  resolve: (file: File | undefined) => void;
  reject: (error: Error) => void;
};

const pending = new Map<string, PendingPick>();
let counter = 0;

function installResultHandler() {
  if (window.__kasirFileResult) return;
  window.__kasirFileResult = (json: string) => {
    let result: NativePickResult;
    try {
      result = JSON.parse(json) as NativePickResult;
    } catch {
      return;
    }
    const entry = pending.get(result.id);
    if (!entry) return; // hasil basi, abaikan
    pending.delete(result.id);
    if (result.status === 'cancel') {
      entry.resolve(undefined);
    } else if (result.status === 'ok' && result.base64) {
      try {
        entry.resolve(base64ToFile(result.base64, result.name ?? 'file', result.mime ?? ''));
      } catch {
        entry.reject(new Error('File tidak bisa dibaca. Coba file lain.'));
      }
    } else if (result.status === 'too_large') {
      entry.reject(
        new Error(result.message || 'File terlalu besar. Pilih file yang lebih kecil.'),
      );
    } else {
      entry.reject(new Error(result.message || 'File tidak bisa dibuka. Coba lagi.'));
    }
  };
}

/**
 * Minta Android membuka pemilih sistem. Resolve File terpilih, undefined
 * bila user membatalkan, reject dengan pesan siap tampil bila gagal.
 */
export function pickFileNative(kind: NativePickKind): Promise<File | undefined> {
  const bridge = window.KasirAndroid;
  if (!bridge) return Promise.reject(new Error('Pemilih file tidak tersedia.'));
  installResultHandler();
  counter += 1;
  const id = `pick-${Date.now()}-${counter}`;
  return new Promise<File | undefined>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      if (kind === 'backup') bridge.pickBackupFile(id);
      else bridge.pickImage(id);
    } catch {
      pending.delete(id);
      reject(new Error('Pemilih file tidak bisa dibuka. Coba lagi.'));
    }
  });
}

/** True bila jembatan APK punya penyimpanan refresh token (APK baru). */
export function nativeAuthAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.KasirAndroid?.saveRefreshToken === 'function' &&
    typeof window.KasirAndroid?.getRefreshToken === 'function' &&
    typeof window.KasirAndroid?.clearRefreshToken === 'function'
  );
}

export function saveNativeRefreshToken(token: string): void {
  try {
    window.KasirAndroid?.saveRefreshToken?.(token);
  } catch {
    // Jembatan gagal: sesi hanya bertahan selama aplikasi terbuka.
  }
}

export function getNativeRefreshToken(): string {
  try {
    return window.KasirAndroid?.getRefreshToken?.() ?? '';
  } catch {
    return '';
  }
}

export function clearNativeRefreshToken(): void {
  try {
    window.KasirAndroid?.clearRefreshToken?.();
  } catch {
    // Abaikan, token access di memori tetap dibersihkan pemanggil.
  }
}
