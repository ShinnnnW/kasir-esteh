import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useUi } from '../../store/store';
import type { Product } from '../../types';
import {
  nativePickerAvailable,
  pickFileNative,
  type NativePickKind,
} from '../../utils/nativeFile';

/**
 * Transisi blur fade untuk konten halaman: setiap transitionKey berubah,
 * konten baru masuk dari blur + transparan jadi jernih selama 320ms.
 * Memakai Web Animations API supaya tap tab beruntun memulai ulang animasi
 * bersih (yang lama dibatalkan) tanpa me-remount halaman, dan filter
 * otomatis hilang begitu animasi selesai. Sentuhan tidak pernah diblokir.
 */
export function BlurFade({
  transitionKey,
  animateOnMount = true,
  children,
}: {
  transitionKey: string;
  animateOnMount?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const animation = useRef<Animation | null>(null);
  const first = useRef(true);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (first.current) {
      first.current = false;
      if (!animateOnMount) return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    animation.current?.cancel();
    animation.current = el.animate(
      [
        { opacity: 0, filter: 'blur(10px)', transform: 'translateY(4px)' },
        { opacity: 1, filter: 'blur(0px)', transform: 'translateY(0px)' },
      ],
      { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [transitionKey, animateOnMount]);

  useEffect(() => () => animation.current?.cancel(), []);

  return <div ref={ref}>{children}</div>;
}

/**
 * Area ketuk untuk memilih file (unggah QRIS, foto produk, impor backup).
 *
 * Di dalam APK dipakai jembatan native Android (window.KasirAndroid):
 * ketukan tombol membuka pemilih sistem Android langsung, tanpa bergantung
 * pada pemilih file WebView yang di sebagian HP tidak memunculkan apa pun.
 * Di browser biasa (Chrome) dipakai <input type="file"> transparan.
 *
 * PENTING untuk jalur input: input TIDAK boleh dibungkus <label>. Satu
 * ketukan pada label yang membungkus input memicu klik input dua kali
 * (ketukan langsung + aktivasi label) dan pemilih yang baru terbuka
 * langsung dibatalkan oleh klik kedua. Di sini ketukan mengenai input-nya
 * langsung, tepat satu kali. Elemen visual di dalamnya diberi
 * pointer-events-none lewat CSS .file-pick supaya tidak menutupi input.
 */
export function FilePickArea({
  accept,
  ariaLabel,
  onFile,
  onError,
  kind,
  className = '',
  children,
}: {
  accept: string;
  ariaLabel: string;
  onFile: (file: File | undefined) => void;
  onError?: (message: string) => void;
  kind?: NativePickKind;
  className?: string;
  children: ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  const pickKind: NativePickKind =
    kind ?? (accept.includes('json') ? 'backup' : 'image');

  if (nativePickerAvailable()) {
    return (
      <button
        type="button"
        aria-label={ariaLabel}
        disabled={picking}
        className={`file-pick relative cursor-pointer select-none disabled:opacity-60 ${className}`}
        onClick={async () => {
          if (picking) return;
          setPicking(true);
          try {
            onFile(await pickFileNative(pickKind));
          } catch (err) {
            onError?.(
              err instanceof Error ? err.message : 'File tidak bisa dibuka. Coba lagi.',
            );
          } finally {
            setPicking(false);
          }
        }}
      >
        {children}
      </button>
    );
  }

  return (
    <div className={`file-pick relative cursor-pointer select-none ${className}`}>
      <input
        type="file"
        accept={accept}
        aria-label={ariaLabel}
        className="absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none opacity-0"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {children}
    </div>
  );
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    // pointer-events-none di semua lapis: toast tidak boleh menahan tap
    // berikutnya (mis. tap + berkali-kali di kartu yang sama).
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-8">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`toast-masuk pointer-events-none flex max-w-[85vw] items-center rounded-full px-3 py-1.5 text-xs font-semibold text-kertas shadow-modal ${
            t.tone === 'error' ? 'bg-gulamerah' : 'bg-tinta'
          }`}
        >
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}

export function ConfirmDialog() {
  const confirm = useUi((s) => s.confirm);
  const close = useUi((s) => s.closeConfirm);
  if (!confirm) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-tinta/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={confirm.title}>
      <div className="w-full max-w-sm rounded-panel bg-kertas p-5 shadow-modal">
        <h2 className="text-xl font-semibold">{confirm.title}</h2>
        <p className="mt-2 text-sm text-tinta/65">{confirm.message}</p>
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={close}
            className="min-h-[44px] flex-1 rounded-tombol border border-garis bg-kertas px-4 font-semibold"
          >
            Kembali
          </button>
          <button
            type="button"
            onClick={async () => {
              close();
              await confirm.onConfirm();
            }}
            className={`min-h-[44px] flex-1 rounded-tombol px-4 font-semibold text-kertas ${
              confirm.danger ? 'bg-gulamerah' : 'bg-daun'
            }`}
          >
            {confirm.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center text-tinta/65">
      {children}
    </div>
  );
}

export function Chip({
  active,
  disabled,
  onClick,
  children,
  ariaLabel,
}: {
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${
        active
          ? 'bg-daun text-kertas'
          : 'border border-garis bg-kertas text-tinta'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      {children}
    </button>
  );
}

/** Foto produk, atau blok warna produk + huruf awal nama. */
export function ProductThumb({
  product,
  className = '',
  letterClassName = 'text-4xl',
}: {
  product: Pick<Product, 'name' | 'color' | 'imageData'>;
  className?: string;
  letterClassName?: string;
}) {
  if (product.imageData) {
    return (
      <img
        src={product.imageData}
        alt={product.name}
        loading="lazy"
        className={`object-cover ${className}`}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`flex items-center justify-center font-bold text-kertas ${letterClassName} ${className}`}
      style={{ backgroundColor: product.color }}
    >
      {product.name.trim().charAt(0).toUpperCase()}
    </div>
  );
}

export const inputClass =
  'min-h-[44px] w-full rounded-input border border-garis bg-kertas px-3 text-base text-tinta placeholder:text-tinta/40';

export const labelClass = 'mb-1.5 block text-sm font-semibold';

export interface DropdownOption {
  value: string;
  label: string;
}

/**
 * Dropdown buatan sendiri: pilihan turun dari tabelnya, bukan popup
 * bawaan Android yang menutupi layar.
 */
export function DropdownSelect({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-input border border-garis bg-kertas px-3 text-left text-base"
      >
        <span className="truncate">{selected?.label}</span>
        <ChevronDown
          size={18}
          strokeWidth={1.75}
          className={`shrink-0 text-tinta/65 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Tutup pilihan"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 cursor-default"
          />
          <ul className="absolute inset-x-0 top-[48px] z-40 max-h-64 overflow-y-auto rounded-panel border border-garis bg-kertas p-1.5 shadow-panel">
            {options.map((option) => {
              const active = option.value === value;
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-tombol px-3 text-left ${
                      active ? 'bg-es font-semibold text-daun' : ''
                    }`}
                  >
                    <span className="truncate">{option.label}</span>
                    {active && <Check size={18} strokeWidth={2} className="shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
