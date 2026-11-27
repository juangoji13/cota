import { Eye, EyeOff } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { BottomDock, type TabKey } from './components/BottomDock';
import { CotaLogo } from './components/CotaLogo';
import { HistoryView } from './components/HistoryView';
import { LiveView } from './components/LiveView';
import { ManualBetDrawer } from './components/ManualBetDrawer';
import { MoveMoneyDrawer } from './components/MoveMoneyDrawer';
import { ProfileView } from './components/ProfileView';
import { ScannerDrawer } from './components/ScannerDrawer';
import { SettingsBackFace } from './components/SettingsBackFace';
import { WalletView } from './components/WalletView';
import { applyCashOut, applyVoidToLeg } from './lib/finance';
import {
  computeMonthlyEvolution,
  computePerformanceMetrics,
  computeWalletSummary,
  DEFAULT_BOOKMAKERS,
  INITIAL_BETS,
  INITIAL_TRANSACTIONS,
} from './lib/store';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { useRealtimeBets } from './lib/useRealtimeBets';
import { AuthPage } from './pages/AuthPage';
import { SharedBetPage } from './pages/SharedBetPage';
import type { Bet, Bookmaker, WalletTransaction } from './types/cota';

const TAB_ORDER: TabKey[] = ['live', 'history', 'wallet', 'profile'];

export function App() {
  const prefersReduced = useReducedMotion();
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [authenticated, setAuthenticated] = useState(!isSupabaseConfigured);

  const [activeTab, setActiveTab] = useState<TabKey>('live');
  const [tabDirection, setTabDirection] = useState(1);
  const [isSettingsFlipped, setIsSettingsFlipped] = useState(false);

  const [privacyMode, setPrivacyMode] = useState(false);
  const [selectedBookmaker, setSelectedBookmaker] = useState('Todas');
  const [walletImpactKey, setWalletImpactKey] = useState(0);

  const [bookmakers, setBookmakers] = useState<Bookmaker[]>(DEFAULT_BOOKMAKERS);
  const [bets, setBets] = useState<Bet[]>(INITIAL_BETS);
  const [transactions, setTransactions] = useState<WalletTransaction[]>(INITIAL_TRANSACTIONS);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [moveMoneyOpen, setMoveMoneyOpen] = useState(false);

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

  const refreshFromBackend = useCallback(() => {
    // Hooked for Supabase Realtime updates
  }, []);

  useRealtimeBets(refreshFromBackend);

  const walletSummary = useMemo(
    () => computeWalletSummary(bookmakers, transactions, bets),
    [bookmakers, transactions, bets]
  );

  const performanceMetrics = useMemo(
    () => computePerformanceMetrics(bookmakers, transactions, bets),
    [bookmakers, transactions, bets]
  );

  const monthlyEvolution = useMemo(() => computeMonthlyEvolution(bets), [bets]);

  function handleSelectTab(next: TabKey) {
    const prevIdx = TAB_ORDER.indexOf(activeTab);
    const nextIdx = TAB_ORDER.indexOf(next);
    setTabDirection(nextIdx >= prevIdx ? 1 : -1);
    setActiveTab(next);
  }

  function handleSaveBet(newBet: Bet) {
    setBets((prev) => [newBet, ...prev]);
    if (!newBet.is_freebet) {
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === newBet.bookmaker_id
            ? { ...bk, current_balance: bk.current_balance - newBet.stake }
            : bk
        )
      );
      setTransactions((prev) => [
        {
          id: `tx-${Date.now()}`,
          bookmaker_id: newBet.bookmaker_id,
          bookmaker_name: newBet.bookmaker_name,
          bet_id: newBet.id,
          type: 'stake',
          amount: newBet.stake,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
  }

  function handleMoveMoney(bookmakerId: string, type: 'deposit' | 'withdrawal', amount: number) {
    const delta = type === 'deposit' ? amount : -amount;
    const bk = bookmakers.find((b) => b.id === bookmakerId);
    setBookmakers((prev) =>
      prev.map((b) => (b.id === bookmakerId ? { ...b, current_balance: b.current_balance + delta } : b))
    );
    setTransactions((prev) => [
      {
        id: `tx-${Date.now()}`,
        bookmaker_id: bookmakerId,
        bookmaker_name: bk?.name,
        type,
        amount,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
  }

  function handleMarkLegWon(betId: string, legId: string) {
    setBets((prev) =>
      prev.map((b) =>
        b.id === betId
          ? {
              ...b,
              legs: b.legs.map((l) =>
                l.id === legId ? { ...l, status: 'won', current_value: l.target_value } : l
              ),
            }
          : b
      )
    );
  }

  function handleVoidLeg(betId: string, legId: string) {
    setBets((prev) => prev.map((b) => (b.id === betId ? applyVoidToLeg(b, legId) : b)));
    toast.success('Línea anulada y cuota recalculada');
  }

  function handleCashOut(betId: string, amount: number) {
    const target = bets.find((b) => b.id === betId);
    if (!target) return;
    setBets((prev) => prev.map((b) => (b.id === betId ? applyCashOut(b, amount) : b)));
    setBookmakers((prev) =>
      prev.map((bk) =>
        bk.id === target.bookmaker_id
          ? { ...bk, current_balance: bk.current_balance + amount }
          : bk
      )
    );
    setWalletImpactKey((k) => k + 1);
  }

  function handleWinParlay(betId: string) {
    const target = bets.find((b) => b.id === betId);
    if (!target) return;
    setBets((prev) =>
      prev.map((b) =>
        b.id === betId
          ? {
              ...b,
              status: 'won',
              actual_payout: b.potential_payout,
              settled_at: new Date().toISOString(),
            }
          : b
      )
    );
    setBookmakers((prev) =>
      prev.map((bk) =>
        bk.id === target.bookmaker_id
          ? { ...bk, current_balance: bk.current_balance + target.potential_payout }
          : bk
      )
    );
    setWalletImpactKey((k) => k + 1);
  }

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
    <div className="min-h-dvh bg-white text-[#111111] perspective-1200 overflow-x-hidden">
      <Toaster position="top-center" />

      {/* 180° Full-App 3D Flip for Cara B Settings */}
      <motion.div
        animate={{ rotateY: isSettingsFlipped ? 180 : 0 }}
        transition={
          prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 220, damping: 26 }
        }
        className="preserve-3d relative min-h-dvh"
      >
        {/* Front Face */}
        <div
          className={`backface-hidden min-h-dvh pb-28 ${
            isSettingsFlipped ? 'pointer-events-none' : ''
          }`}
        >
          <header className="max-w-md mx-auto px-5 pt-6 pb-4 flex items-center justify-between border-b border-[#EAEAEA]">
            <CotaLogo />
            <button
              type="button"
              onClick={() => setPrivacyMode((v) => !v)}
              aria-label={privacyMode ? 'Mostrar montos' : 'Ocultar montos'}
              className="p-1.5 text-[#111111] hover:opacity-70 transition-opacity"
            >
              {privacyMode ? (
                <EyeOff className="w-4 h-4 stroke-[1.8]" />
              ) : (
                <Eye className="w-4 h-4 stroke-[1.8]" />
              )}
            </button>
          </header>

          {/* 3D Cube Turn between Dock Tabs */}
          <main className="max-w-md mx-auto px-5 py-6 perspective-1200">
            <AnimatePresence mode="wait" custom={tabDirection}>
              <motion.div
                key={activeTab}
                custom={tabDirection}
                initial={
                  prefersReduced
                    ? false
                    : { rotateY: tabDirection * 28, translateZ: -120, opacity: 0 }
                }
                animate={{ rotateY: 0, translateZ: 0, opacity: 1 }}
                exit={
                  prefersReduced
                    ? undefined
                    : { rotateY: tabDirection * -28, translateZ: -120, opacity: 0 }
                }
                transition={{ duration: 0.28, ease: 'easeOut' }}
              >
                {activeTab === 'live' && (
                  <LiveView
                    bets={bets}
                    selectedBookmaker={selectedBookmaker}
                    onSelectBookmaker={setSelectedBookmaker}
                    privacyMode={privacyMode}
                    onMarkLegWon={handleMarkLegWon}
                    onVoidLeg={handleVoidLeg}
                    onCashOut={handleCashOut}
                    onWinParlay={handleWinParlay}
                  />
                )}
                {activeTab === 'history' && <HistoryView bets={bets} privacyMode={privacyMode} />}
                {activeTab === 'wallet' && (
                  <WalletView
                    summary={walletSummary}
                    privacyMode={privacyMode}
                    onTogglePrivacy={() => setPrivacyMode((v) => !v)}
                    onOpenMoveMoney={() => setMoveMoneyOpen(true)}
                  />
                )}
                {activeTab === 'profile' && (
                  <ProfileView
                    metrics={performanceMetrics}
                    evolution={monthlyEvolution}
                    privacyMode={privacyMode}
                    onOpenSettings={() => setIsSettingsFlipped(true)}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>

          <BottomDock
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            onActionScan={() => setScannerOpen(true)}
            onActionManual={() => setManualOpen(true)}
            onActionMoveMoney={() => setMoveMoneyOpen(true)}
            walletImpactKey={walletImpactKey}
          />
        </div>

        {/* Back Face (Cara B: Configuración) */}
        <div
          className={`backface-hidden absolute inset-0 bg-[#111111] ${
            !isSettingsFlipped ? 'pointer-events-none' : ''
          }`}
          style={{ transform: 'rotateY(180deg)' }}
        >
          <SettingsBackFace
            bookmakers={bookmakers}
            privacyDefault={privacyMode}
            onTogglePrivacyDefault={() => setPrivacyMode((v) => !v)}
            onToggleBookmaker={(id) =>
              setBookmakers((prev) =>
                prev.map((b) => (b.id === id ? { ...b, is_active: !b.is_active } : b))
              )
            }
            onSignOut={async () => {
              if (supabase) await supabase.auth.signOut();
              setIsSettingsFlipped(false);
              setAuthenticated(false);
            }}
            onClose={() => setIsSettingsFlipped(false)}
          />
        </div>
      </motion.div>

      <ScannerDrawer
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        bookmakers={bookmakers}
        existingBets={bets}
        onSaveBet={handleSaveBet}
      />
      <ManualBetDrawer
        open={manualOpen}
        onOpenChange={setManualOpen}
        bookmakers={bookmakers}
        onSaveBet={handleSaveBet}
      />
      <MoveMoneyDrawer
        open={moveMoneyOpen}
        onOpenChange={setMoveMoneyOpen}
        bookmakers={bookmakers}
        privacyMode={privacyMode}
        onMoveMoney={handleMoveMoney}
      />
    </div>
  );
}

export default App;
