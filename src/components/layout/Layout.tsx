import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ClipboardList, History, House, Settings } from 'lucide-react';
import { useUi, type Page } from '../../store/store';
import { formatRupiah } from '../../utils/format';
import OrderPanel, { useOrderTotals } from '../order/OrderPanel';
import { BlurFade } from '../common/common';
import { SYNC_STATUS_DOT, SYNC_STATUS_LABEL } from '../../sync/AccountSync';
import { useSyncStore } from '../../sync/store';

/** Indikator sync kecil, hanya tampil saat login. */
function SyncIndicator({ variant }: { variant: 'rail' | 'pill' }) {
  const user = useSyncStore((s) => s.user);
  const status = useSyncStore((s) => s.status);
  if (!user) return null;
  const label = SYNC_STATUS_LABEL[status];
  if (variant === 'rail') {
    return (
      <div
        role="status"
        aria-label={`Status sync: ${label}`}
        title={`Sync: ${label}`}
        className="flex flex-col items-center gap-1 px-1 text-center"
      >
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${SYNC_STATUS_DOT[status]}`} />
        <span className="text-[10px] font-semibold leading-tight text-tinta/65">{label}</span>
      </div>
    );
  }
  return (
    <div
      role="status"
      aria-label={`Status sync: ${label}`}
      className="pointer-events-none fixed right-3 top-3 z-40 flex items-center gap-1.5 rounded-full border border-garis bg-kertas px-2.5 py-1 text-[11px] font-semibold text-tinta/65 shadow-panel sm:hidden"
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${SYNC_STATUS_DOT[status]}`} />
      {label}
    </div>
  );
}

// Tiga tab saja: Home, Riwayat, Pengaturan. Adj stock ada di dalam
// Pengaturan karena mengubah stok terlalu riskan untuk tab utama.
const NAV: { page: Page; label: string; icon: typeof House }[] = [
  { page: 'home', label: 'Home', icon: House },
  { page: 'riwayat', label: 'Riwayat', icon: History },
];

const PENGATURAN = { page: 'pengaturan' as Page, label: 'Pengaturan', icon: Settings };

/**
 * Indikator tab aktif "liquid bulge": blob pill di belakang tab aktif yang
 * meluncur dengan pegas (spring) saat tab berpindah. Kecepatan gerak diubah
 * jadi squash-and-stretch: makin cepat meluncur, blob makin memanjang ke arah
 * gerak dan makin pipih di sumbu tegaknya, lalu membal elastis saat tiba.
 * Posisi diukur dari elemen tab asli, jadi akurat di lebar layar berapa pun.
 * Tap beruntun aman: target diganti di tengah jalan, kecepatan dipertahankan.
 */
function useLiquidBlob(axis: 'x' | 'y', activePage: Page) {
  const containerRef = useRef<HTMLElement | null>(null);
  const blobRef = useRef<HTMLSpanElement | null>(null);
  const itemRefs = useRef(new Map<Page, HTMLButtonElement>());
  const state = useRef({
    pos: null as number | null, // posisi blob di sumbu gerak
    vel: 0,
    target: 0,
    size: 0, // ukuran blob di sumbu gerak
    crossPos: 0, // posisi di sumbu tegak
    crossSize: 0,
    raf: 0,
    lastTime: 0,
  });

  const register = (page: Page) => (el: HTMLButtonElement | null) => {
    if (el) itemRefs.current.set(page, el);
    else itemRefs.current.delete(page);
  };

  useLayoutEffect(() => {
    const container = containerRef.current;
    const blob = blobRef.current;
    if (!container || !blob) return;
    const s = state.current;

    const measure = (page: Page) => {
      const el = itemRefs.current.get(page);
      if (!el || el.offsetWidth === 0 || el.offsetHeight === 0) return null;
      if (axis === 'x') {
        return {
          pos: el.offsetLeft + 6,
          size: el.offsetWidth - 12,
          crossPos: el.offsetTop + 5,
          crossSize: el.offsetHeight - 10,
        };
      }
      return {
        pos: el.offsetTop + 2,
        size: el.offsetHeight - 4,
        crossPos: el.offsetLeft + 2,
        crossSize: el.offsetWidth - 4,
      };
    };

    const apply = () => {
      if (s.pos === null) {
        blob.style.opacity = '0';
        return;
      }
      blob.style.opacity = '1';
      const speed = Math.abs(s.vel);
      const stretch = 1 + Math.min(speed / 1200, 0.38);
      const squash = 1 - Math.min(speed / 3600, 0.14);
      const scaleX = axis === 'x' ? stretch : squash;
      const scaleY = axis === 'x' ? squash : stretch;
      const x = axis === 'x' ? s.pos : s.crossPos;
      const y = axis === 'x' ? s.crossPos : s.pos;
      blob.style.width = `${axis === 'x' ? s.size : s.crossSize}px`;
      blob.style.height = `${axis === 'x' ? s.crossSize : s.size}px`;
      blob.style.transform = `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY})`;
    };

    const stop = () => {
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.vel = 0;
    };

    const snap = (page: Page) => {
      stop();
      const m = measure(page);
      if (!m) {
        s.pos = null;
        apply();
        return;
      }
      s.pos = m.pos;
      s.target = m.pos;
      s.size = m.size;
      s.crossPos = m.crossPos;
      s.crossSize = m.crossSize;
      apply();
    };

    const step = (time: number) => {
      const dt = Math.min((time - s.lastTime) / 1000, 0.032);
      s.lastTime = time;
      if (s.pos === null) return;
      // Pegas kurang redam: overshoot kecil saat tiba, terasa membal.
      const stiffness = 340;
      const damping = 22;
      const accel = stiffness * (s.target - s.pos) - damping * s.vel;
      s.vel += accel * dt;
      s.pos += s.vel * dt;
      if (Math.abs(s.target - s.pos) < 0.15 && Math.abs(s.vel) < 6) {
        s.pos = s.target;
        s.vel = 0;
        s.raf = 0;
        apply();
        return;
      }
      apply();
      s.raf = requestAnimationFrame(step);
    };

    const moveTo = (page: Page) => {
      const m = measure(page);
      if (!m) {
        snap(page);
        return;
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      s.size = m.size;
      s.crossPos = m.crossPos;
      s.crossSize = m.crossSize;
      s.target = m.pos;
      if (reduced || s.pos === null) {
        snap(page);
        return;
      }
      if (!s.raf) {
        s.lastTime = performance.now();
        s.raf = requestAnimationFrame(step);
      }
    };

    moveTo(activePage);

    // Layar berubah ukuran / bar baru tampil: posisikan ulang tanpa animasi.
    // Callback pertama ResizeObserver adalah laporan ukuran awal, lewati
    // supaya tidak membatalkan animasi yang baru dimulai moveTo di atas.
    let firstReport = true;
    const observer = new ResizeObserver(() => {
      if (firstReport) {
        firstReport = false;
        return;
      }
      snap(activePage);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [axis, activePage]);

  return { containerRef, blobRef, register };
}

function NavButton({
  page,
  label,
  icon: Icon,
  variant,
  buttonRef,
}: {
  page: Page;
  label: string;
  icon: typeof House;
  variant: 'rail' | 'bottom';
  buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
  const current = useUi((s) => s.page);
  const setPage = useUi((s) => s.setPage);
  const active = current === page;
  const iconLift = `transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] ${
    active ? '-translate-y-[2px] scale-110' : 'scale-100'
  }`;
  if (variant === 'rail') {
    return (
      <button
        ref={buttonRef}
        type="button"
        title={label}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        onClick={() => setPage(page)}
        className={`relative z-10 flex h-12 w-12 items-center justify-center rounded-tombol ${
          active ? 'text-daun' : 'text-tinta/65'
        }`}
      >
        <span className={iconLift}>
          <Icon size={24} strokeWidth={1.75} />
        </span>
      </button>
    );
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      onClick={() => setPage(page)}
      className={`relative z-10 flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${
        active ? 'text-daun' : 'text-tinta/65'
      }`}
    >
      <span className={iconLift}>
        <Icon size={22} strokeWidth={1.75} />
      </span>
      {label}
    </button>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const drawerOpen = useUi((s) => s.orderDrawerOpen);
  const setDrawerOpen = useUi((s) => s.setOrderDrawerOpen);
  const page = useUi((s) => s.page);
  const { itemCount, total } = useOrderTotals();
  const railBlob = useLiquidBlob('y', page);
  const bottomBlob = useLiquidBlob('x', page);

  return (
    <div className="flex h-dvh bg-es">
      <SyncIndicator variant="pill" />
      {/* Rail ikon kiri, tablet ke atas */}
      <nav
        ref={railBlob.containerRef}
        aria-label="Menu utama"
        className="relative hidden w-[72px] shrink-0 flex-col items-center border-r border-garis bg-kertas py-4 sm:flex"
      >
        <span
          ref={railBlob.blobRef}
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 rounded-full bg-es opacity-0 will-change-transform"
        />
        <div
          aria-hidden="true"
          className="flex h-11 w-11 items-center justify-center rounded-tombol bg-daun text-xl font-bold text-kertas"
        >
          E
        </div>
        <div className="mt-6 flex flex-col gap-2">
          {NAV.map((item) => (
            <NavButton key={item.page} {...item} variant="rail" buttonRef={railBlob.register(item.page)} />
          ))}
        </div>
        <div className="mt-auto flex flex-col items-center gap-3">
          <SyncIndicator variant="rail" />
          <NavButton {...PENGATURAN} variant="rail" buttonRef={railBlob.register(PENGATURAN.page)} />
        </div>
      </nav>

      {/* Konten tengah: blur fade tiap pindah tab, tab bar tetap jernih */}
      <main className="min-w-0 flex-1 overflow-y-auto">
        <BlurFade transitionKey={page}>{children}</BlurFade>
      </main>

      {/* Panel Pesanan, desktop */}
      <aside className="hidden w-[360px] shrink-0 shadow-panel lg:flex lg:flex-col xl:w-[380px]" aria-label="Pesanan">
        <OrderPanel />
      </aside>

      {/* Tombol melayang pesanan, tablet portrait */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label={`Buka pesanan, ${itemCount} item`}
        className="fixed bottom-6 right-6 z-40 hidden min-h-[52px] items-center gap-2 rounded-full bg-daun px-5 font-bold text-kertas shadow-panel sm:flex lg:hidden"
      >
        <ClipboardList size={20} strokeWidth={1.75} />
        Pesanan
        {itemCount > 0 && (
          <span className="uang flex h-7 min-w-7 items-center justify-center rounded-full bg-kertas px-1.5 text-sm font-bold text-daun">
            {itemCount}
          </span>
        )}
      </button>

      {/* Drawer pesanan dari kanan, tablet portrait */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 hidden sm:block lg:hidden">
          <button
            type="button"
            aria-label="Tutup pesanan"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 h-full w-full bg-tinta/50"
          />
          <div className="drawer-masuk absolute inset-y-0 right-0 flex w-[380px] max-w-[92vw] flex-col shadow-panel">
            <OrderPanel onClose={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      {/* Bottom sheet pesanan, HP */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 sm:hidden">
          <button
            type="button"
            aria-label="Tutup pesanan"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 h-full w-full bg-tinta/50"
          />
          <div className="sheet-masuk sheet-pesanan absolute inset-x-0 bottom-0 flex flex-col overflow-hidden rounded-t-panel shadow-panel">
            <OrderPanel onClose={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      {/* Bar pesanan + bottom bar, HP */}
      <div className="fixed inset-x-0 bottom-0 z-40 sm:hidden">
        {itemCount > 0 && (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="uang flex min-h-[52px] w-full items-center justify-between bg-daun px-5 font-bold text-kertas"
          >
            <span>{itemCount} item</span>
            <span>{formatRupiah(total)}</span>
          </button>
        )}
        <nav
          ref={bottomBlob.containerRef}
          aria-label="Menu utama"
          className="relative flex border-t border-garis bg-kertas pb-[env(safe-area-inset-bottom)]"
        >
          <span
            ref={bottomBlob.blobRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 rounded-full bg-es opacity-0 will-change-transform"
          />
          {NAV.map((item) => (
            <NavButton key={item.page} {...item} variant="bottom" buttonRef={bottomBlob.register(item.page)} />
          ))}
          <NavButton {...PENGATURAN} variant="bottom" buttonRef={bottomBlob.register(PENGATURAN.page)} />
        </nav>
      </div>
    </div>
  );
}
