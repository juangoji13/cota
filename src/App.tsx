import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { BottomDock, type TabKey } from './components/BottomDock';
import { CotaLogo } from './components/CotaLogo';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { AuthPage } from './pages/AuthPage';
import { SharedBetPage } from './pages/SharedBetPage';

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [authenticated, setAuthenticated] = useState(!isSupabaseConfigured);
  const [activeTab, setActiveTab] = useState<TabKey>('live');

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setAuthenticated(Boolean(data.session));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthenticated(Boolean(session));
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (pathname.startsWith('/p/')) {
    const token = pathname.slice(3).split('/')[0] ?? '';
    return <SharedBetPage token={token} />;
  }

  if (!authenticated) {
    return (
      <>
        <Toaster position="top-center" />
        <AuthPage onAuthenticated={() => setAuthenticated(true)} />
      </>
    );
  }

  return (
    <div className="min-h-dvh bg-white text-[#111111] pb-28">
      <Toaster position="top-center" />
      <header className="max-w-md mx-auto px-5 pt-6 pb-4 flex items-center justify-between border-b border-[#EAEAEA]">
        <CotaLogo />
      </header>
      <main className="max-w-md mx-auto px-5 py-6">
        <p className="text-sm text-[#666666]">Sección: {activeTab}</p>
      </main>
      <BottomDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onActionScan={() => {}}
        onActionManual={() => {}}
        onActionMoveMoney={() => {}}
      />
    </div>
  );
}

export default App;
