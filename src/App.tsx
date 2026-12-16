import { useEffect, useState } from 'react';
import { ensureSeed } from './db/db';
import { useUi } from './store/store';
import Layout from './components/layout/Layout';
import { ConfirmDialog, Toasts } from './components/common/common';
import Home from './pages/Home';
import History from './pages/History';
import SettingsPage from './pages/Settings';
import { PaymentModal, SuccessModal } from './pages/Payment';
import { AuthGate } from './sync/AccountSync';
import { useSyncStore } from './sync/store';

export default function App() {
  const page = useUi((s) => s.page);
  const gate = useSyncStore((s) => s.gate);
  const initSync = useSyncStore((s) => s.init);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    ensureSeed()
      .then(async () => {
        setReady(true);
        await initSync();
      })
      .catch(() =>
        setError(
          'Data tidak bisa dibuka di browser ini. Coba muat ulang, atau pakai browser lain.',
        ),
      );
  }, [initSync]);

  if (error) {
    return (
      <div className="flex h-dvh items-center justify-center bg-es px-6 text-center">
        <p className="max-w-sm font-semibold">{error}</p>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="flex h-dvh items-center justify-center bg-es">
        <p className="text-tinta/65">Memuat kasir</p>
      </div>
    );
  }

  if (gate === 'checking') {
    return (
      <div className="flex h-dvh items-center justify-center bg-es">
        <p className="text-tinta/65">Memeriksa akun</p>
      </div>
    );
  }

  if (gate === 'show') {
    return (
      <>
        <AuthGate />
        <Toasts />
      </>
    );
  }

  return (
    <>
      <Layout>
        {page === 'home' && <Home />}
        {page === 'riwayat' && <History />}
        {page === 'pengaturan' && <SettingsPage />}
      </Layout>
      <PaymentModal />
      <SuccessModal />
      <ConfirmDialog />
      <Toasts />
    </>
  );
}
