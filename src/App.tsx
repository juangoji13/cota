import { Eye, EyeOff } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { BottomDock, type TabKey } from './components/BottomDock';
import { CotaLogo } from './components/CotaLogo';
import { EditBetDrawer } from './components/EditBetDrawer';
import { HistoryView } from './components/HistoryView';
import { LiveView } from './components/LiveView';
import { ManualBetDrawer } from './components/ManualBetDrawer';
import { MoveMoneyDrawer } from './components/MoveMoneyDrawer';
import { ProfileView } from './components/ProfileView';
import { ScannerDrawer } from './components/ScannerDrawer';
import { SettingsBackFace } from './components/SettingsBackFace';
import { WalletView } from './components/WalletView';
import { applyCashOut, applyVoidToLeg, calculatePotentialPayout } from './lib/finance';
import {
  adjustBookmakerBalanceRemote,
  cashoutBetRemote,
  deleteBetRemote,
  discardPredictionDraftRemote,
  executePredictionDraftRemote,
  fetchRemoteAppState,
  loadLocalAppState,
  moveMoneyRemote,
  placeBetRemote,
  saveLocalAppState,
  settleBetLostRemote,
  settleBetWonRemote,
  shareBetRemote,
  toggleBookmakerRemote,
  triggerLiveWorkerCycleRemote,
  updateBetRemote,
  updateLegStatusRemote,
  updatePrivacyRemote,
  updateWeeklyLossLimitRemote,
  voidBetRemote,
} from './lib/repository';
import {
  computeMonthlyEvolution,
  computePerformanceMetrics,
  computeWalletSummary,
  computeWeeklyNet,
  filterBetsByPeriod,
} from './lib/store';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { useRealtimeBets } from './lib/useRealtimeBets';
import { AuthPage } from './pages/AuthPage';
import { SharedBetPage } from './pages/SharedBetPage';
import type { Bet, Bookmaker, PeriodFilter, WalletTransaction } from './types/cota';

const TAB_ORDER: TabKey[] = ['live', 'history', 'wallet', 'profile'];

export function App() {
  const prefersReduced = useReducedMotion();
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [authenticated, setAuthenticated] = useState(false);

  const initial = useMemo(() => loadLocalAppState(), []);
  const [activeTab, setActiveTab] = useState<TabKey>('live');
  const [tabDirection, setTabDirection] = useState(1);
  const [isSettingsFlipped, setIsSettingsFlipped] = useState(false);

  const [privacyMode, setPrivacyMode] = useState(initial.privacyMode);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return window.localStorage.getItem('cota:dark-mode:v1') === '1';
    } catch {
      return false;
    }
  });
  const [selectedBookmaker, setSelectedBookmaker] = useState('Todas');

  useEffect(() => {
    const bg = darkMode ? '#0B0B0C' : '#FFFFFF';
    document.documentElement.classList.toggle('dark', darkMode);
    document.documentElement.style.backgroundColor = bg;
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light';
    document.body.style.backgroundColor = bg;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
    const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (bar) bar.setAttribute('content', darkMode ? 'black-translucent' : 'default');
    try {
      window.localStorage.setItem('cota:dark-mode:v1', darkMode ? '1' : '0');
    } catch {
      // Ignore
    }
  }, [darkMode]);
  const [walletImpactKey, setWalletImpactKey] = useState(0);

  const [bookmakers, setBookmakers] = useState<Bookmaker[]>(initial.bookmakers);
  const [bets, setBets] = useState<Bet[]>(initial.bets);
  const [transactions, setTransactions] = useState<WalletTransaction[]>(initial.transactions);
  const [weeklyLossLimit, setWeeklyLossLimit] = useState<number>(initial.weeklyLossLimit ?? 0);
  const [statsPeriod, setStatsPeriod] = useState<PeriodFilter>('all');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [moveMoneyOpen, setMoveMoneyOpen] = useState(false);
  const [editingBet, setEditingBet] = useState<Bet | null>(null);
  const [liveCountdown, setLiveCountdown] = useState(15);

  useEffect(() => {
    saveLocalAppState({ bookmakers, bets, transactions, privacyMode, weeklyLossLimit });
  }, [bookmakers, bets, transactions, privacyMode, weeklyLossLimit]);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;
    const hasFaceIdLock = (() => {
      try {
        return Boolean(window.localStorage.getItem('cota:faceid-cred-id:v1'));
      } catch {
        return false;
      }
    })();

    if (!hasFaceIdLock) {
      supabase.auth.getSession().then(({ data }) => {
        if (active && data.session) {
          setAuthenticated(true);
        }
      });
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setAuthenticated(false);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const refreshFromBackend = useCallback(async () => {
    const remote = await fetchRemoteAppState();
    if (!remote) return;
    setBookmakers(remote.bookmakers);
    setBets(remote.bets);
    setTransactions(remote.transactions);
    setPrivacyMode(remote.privacyMode);
    if (typeof remote.weeklyLossLimit === 'number') {
      setWeeklyLossLimit(remote.weeklyLossLimit);
    }
  }, []);

  useEffect(() => {
    if (authenticated && isSupabaseConfigured) {
      refreshFromBackend();
      triggerLiveWorkerCycleRemote()
        .then(() => refreshFromBackend())
        .catch(() => {});
    }
  }, [authenticated, refreshFromBackend]);

  const hasActiveBets = useMemo(
    () => bets.some((b) => b.status === 'live' || b.status === 'pending'),
    [bets]
  );

  useEffect(() => {
    if (!authenticated || !hasActiveBets) return;
    const id = window.setInterval(() => {
      setLiveCountdown((c) => {
        if (c <= 1) {
          if (isSupabaseConfigured) {
            refreshFromBackend();
          }
          return 15;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [authenticated, hasActiveBets, refreshFromBackend]);

  useRealtimeBets(refreshFromBackend);

  const walletSummary = useMemo(
    () => computeWalletSummary(bookmakers, transactions, bets),
    [bookmakers, transactions, bets]
  );

  const statsBets = useMemo(
    () => filterBetsByPeriod(bets, statsPeriod),
    [bets, statsPeriod]
  );

  const performanceMetrics = useMemo(
    () => computePerformanceMetrics(bookmakers, transactions, statsBets),
    [bookmakers, transactions, statsBets]
  );

  const monthlyEvolution = useMemo(() => computeMonthlyEvolution(statsBets), [statsBets]);
  const weeklyNet = useMemo(() => computeWeeklyNet(bets), [bets]);

  const activeBookmakerNames = useMemo(
    () => bookmakers.filter((b) => b.is_active).map((b) => b.name),
    [bookmakers]
  );

  function handleSelectTab(next: TabKey) {
    const prevIdx = TAB_ORDER.indexOf(activeTab);
    const nextIdx = TAB_ORDER.indexOf(next);
    setTabDirection(nextIdx >= prevIdx ? 1 : -1);
    setActiveTab(next);
  }

  function handleSaveBet(newBet: Bet) {
    setBets((prev) => [newBet, ...prev]);

    const settledCredit =
      newBet.status === 'won' || newBet.status === 'cashout' ? newBet.actual_payout : 0;
    const stakeDeduction = newBet.is_freebet ? 0 : newBet.stake;
    const targetBookmaker = bookmakers.find((bk) => bk.id === newBet.bookmaker_id);
    const currentBkBalance = targetBookmaker?.current_balance ?? 0;
    const autoDeposit =
      !newBet.is_freebet && newBet.stake > 0 && currentBkBalance < newBet.stake
        ? Math.round((newBet.stake - currentBkBalance) * 100) / 100
        : 0;
    const netDelta = autoDeposit + settledCredit - stakeDeduction;

    if (netDelta !== 0) {
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === newBet.bookmaker_id
            ? { ...bk, current_balance: bk.current_balance + netDelta }
            : bk
        )
      );
    }

    const newTxs: WalletTransaction[] = [];
    if (newBet.bookmaker_id) {
      if (autoDeposit > 0) {
        newTxs.push({
          id: `tx-autodep-${Date.now()}`,
          bookmaker_id: newBet.bookmaker_id,
          bookmaker_name: newBet.bookmaker_name,
          type: 'deposit',
          amount: autoDeposit,
          created_at: new Date().toISOString(),
        });
      }
      if (!newBet.is_freebet && newBet.stake > 0) {
        newTxs.push({
          id: `tx-stake-${Date.now() + 1}`,
          bookmaker_id: newBet.bookmaker_id,
          bookmaker_name: newBet.bookmaker_name,
          bet_id: newBet.id,
          type: 'stake',
          amount: newBet.stake,
          created_at: new Date().toISOString(),
        });
      }
      if (settledCredit > 0) {
        newTxs.push({
          id: `tx-payout-${Date.now() + 2}`,
          bookmaker_id: newBet.bookmaker_id,
          bookmaker_name: newBet.bookmaker_name,
          bet_id: newBet.id,
          type: newBet.status === 'cashout' ? 'cashout' : 'payout',
          amount: settledCredit,
          created_at: new Date().toISOString(),
        });
      }
    }
    if (newTxs.length > 0) {
      setTransactions((prev) => [...newTxs, ...prev]);
    }
    placeBetRemote(newBet)
      .then((remoteId) => {
        if (remoteId) {
          refreshFromBackend();
          setTimeout(() => {
            triggerLiveWorkerCycleRemote()
              .then(() => refreshFromBackend())
              .catch(() => {});
          }, 1200);
        }
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error guardando ticket en Supabase');
        refreshFromBackend();
      });
  }

  function handleSaveEditBet(updated: Bet, stakeDelta: number) {
    setBets((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    if (stakeDelta !== 0) {
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === updated.bookmaker_id
            ? { ...bk, current_balance: bk.current_balance - stakeDelta }
            : bk
        )
      );
    }
    updateBetRemote(updated)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error actualizando ticket');
        refreshFromBackend();
      });
  }

  function handleAdjustBalance(bookmakerId: string, targetBalance: number) {
    const bk = bookmakers.find((b) => b.id === bookmakerId);
    if (!bk) return;
    const delta = Math.round((targetBalance - bk.current_balance) * 100) / 100;
    if (delta === 0) return;

    setBookmakers((prev) =>
      prev.map((b) => (b.id === bookmakerId ? { ...b, current_balance: targetBalance } : b))
    );
    setTransactions((prev) => [
      {
        id: `tx-adj-${Date.now()}`,
        bookmaker_id: bookmakerId,
        bookmaker_name: bk.name,
        type: delta > 0 ? 'deposit' : 'withdrawal',
        amount: Math.abs(delta),
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    adjustBookmakerBalanceRemote(bookmakerId, targetBalance)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error ajustando saldo');
      });
    toast.success(`Saldo de ${bk.name} ajustado`);
  }

  function handleDeleteBet(betId: string) {
    const target = bets.find((b) => b.id === betId);
    if (!target) return;

    const stakeBack = target.is_freebet ? 0 : target.stake;
    const payoutBack =
      target.status === 'won' || target.status === 'cashout' || target.status === 'void'
        ? target.actual_payout
        : 0;
    const balanceDelta = stakeBack - payoutBack;

    setBets((prev) => prev.filter((b) => b.id !== betId));
    setTransactions((prev) => prev.filter((tx) => tx.bet_id !== betId));
    if (balanceDelta !== 0) {
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === target.bookmaker_id
            ? { ...bk, current_balance: bk.current_balance + balanceDelta }
            : bk
        )
      );
    }
    deleteBetRemote(betId)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error eliminando ticket');
      });
    toast.success('Ticket eliminado');
  }

  function handleUpdateWeeklyLossLimit(limit: number) {
    setWeeklyLossLimit(limit);
    updateWeeklyLossLimitRemote(limit).catch(() => {});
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
    moveMoneyRemote(bookmakerId, type, amount)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error registrando movimiento');
        refreshFromBackend();
      });
  }

  function handleMarkLegWon(betId: string, legId: string) {
    const target = bets.find((b) => b.id === betId);
    const leg = target?.legs.find((l) => l.id === legId);
    const willAllWin =
      target &&
      target.legs.length > 0 &&
      target.legs.every((l) => l.id === legId || l.status === 'won' || l.status === 'void');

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
    updateLegStatusRemote(legId, 'won', leg?.target_value)
      .then(() => {
        if (willAllWin) {
          handleWinParlay(betId);
        }
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error actualizando línea');
        refreshFromBackend();
      });
  }

  function handleMarkLegLost(betId: string, legId: string) {
    setBets((prev) =>
      prev.map((b) =>
        b.id === betId
          ? {
              ...b,
              status: 'lost',
              actual_payout: 0,
              settled_at: new Date().toISOString(),
              legs: b.legs.map((l) => (l.id === legId ? { ...l, status: 'lost' } : l)),
            }
          : b
      )
    );
    Promise.all([updateLegStatusRemote(legId, 'lost'), settleBetLostRemote(betId)])
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error cerrando línea');
        refreshFromBackend();
      });
    toast.error('Línea marcada como perdida');
  }

  function handleLoseParlay(betId: string) {
    setBets((prev) =>
      prev.map((b) =>
        b.id === betId
          ? {
              ...b,
              status: 'lost',
              actual_payout: 0,
              settled_at: new Date().toISOString(),
            }
          : b
      )
    );
    settleBetLostRemote(betId)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error cerrando ticket');
        refreshFromBackend();
      });
    toast.error('Ticket cerrado como perdido');
  }

  function handleVoidLeg(betId: string, legId: string) {
    const target = bets.find((b) => b.id === betId);
    if (!target) return;
    const updated = applyVoidToLeg(target, legId);

    setBets((prev) => prev.map((b) => (b.id === betId ? updated : b)));
    updateLegStatusRemote(legId, 'void').catch(() => {});

    if (updated.status === 'void') {
      voidBetRemote(betId)
        .then(() => refreshFromBackend())
        .catch(() => {});
    } else {
      updateBetRemote(updated)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error actualizando ticket');
        refreshFromBackend();
      });
    }

    if (updated.status === 'void' && !updated.is_freebet && updated.stake > 0 && updated.bookmaker_id) {
      const bkId = updated.bookmaker_id;
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === bkId
            ? { ...bk, current_balance: bk.current_balance + updated.stake }
            : bk
        )
      );
      setTransactions((prev) => [
        {
          id: `tx-void-${Date.now()}`,
          bookmaker_id: bkId,
          bookmaker_name: updated.bookmaker_name,
          bet_id: updated.id,
          type: 'void_refund',
          amount: updated.stake,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      toast.success('Ticket anulado y saldo reembolsado');
      return;
    }

    toast.success('Línea anulada y cuota recalculada');
  }

  function handleCashOut(betId: string, amount: number) {
    const target = bets.find((b) => b.id === betId);
    if (!target) return;
    setBets((prev) => prev.map((b) => (b.id === betId ? applyCashOut(b, amount) : b)));
    if (target.bookmaker_id) {
      const bkId = target.bookmaker_id;
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === bkId
            ? { ...bk, current_balance: bk.current_balance + amount }
            : bk
        )
      );
      setTransactions((prev) => [
        {
          id: `tx-cashout-${Date.now()}`,
          bookmaker_id: bkId,
          bookmaker_name: target.bookmaker_name,
          bet_id: target.id,
          type: 'cashout',
          amount,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
    setWalletImpactKey((k) => k + 1);
    cashoutBetRemote(betId, amount)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error registrando Cash Out');
        refreshFromBackend();
      });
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
    if (target.bookmaker_id) {
      const bkId = target.bookmaker_id;
      setBookmakers((prev) =>
        prev.map((bk) =>
          bk.id === bkId
            ? { ...bk, current_balance: bk.current_balance + target.potential_payout }
            : bk
        )
      );
      setTransactions((prev) => [
        {
          id: `tx-payout-${Date.now()}`,
          bookmaker_id: bkId,
          bookmaker_name: target.bookmaker_name,
          bet_id: target.id,
          type: 'payout',
          amount: target.potential_payout,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
    setWalletImpactKey((k) => k + 1);
    settleBetWonRemote(betId)
      .then(() => refreshFromBackend())
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error liquidando ticket ganado');
        refreshFromBackend();
      });
  }

  function handleExecuteDraft(
    betId: string,
    bookmakerName: string,
    stake: number,
    totalOdds: number
  ) {
    const bk = bookmakers.find((b) => b.name === bookmakerName) ?? bookmakers[0];
    if (!bk) {
      toast.error('No hay casa de apuestas activa');
      return;
    }
    const potential = calculatePotentialPayout(stake, totalOdds, false);
    const shortfall = stake > bk.current_balance ? Math.round(stake - bk.current_balance) : 0;
    const nowIso = new Date().toISOString();

    setBets((prev) =>
      prev.map((b) =>
        b.id === betId
          ? {
              ...b,
              bookmaker_id: bk.id,
              bookmaker_name: bk.name,
              status: 'pending',
              execution_status: 'executed',
              prediction_status: 'converted',
              stake,
              total_odds: totalOdds,
              potential_payout: potential,
              placed_at: nowIso,
            }
          : b
      )
    );
    setBookmakers((prev) =>
      prev.map((item) =>
        item.id === bk.id
          ? { ...item, current_balance: item.current_balance + shortfall - stake }
          : item
      )
    );
    const optimisticTxs: WalletTransaction[] = [];
    if (shortfall > 0) {
      optimisticTxs.push({
        id: `tx-autodep-draft-${Date.now()}`,
        bookmaker_id: bk.id,
        bookmaker_name: bk.name,
        type: 'deposit',
        amount: shortfall,
        created_at: nowIso,
      });
    }
    if (stake > 0) {
      optimisticTxs.push({
        id: `tx-stake-draft-${Date.now() + 1}`,
        bookmaker_id: bk.id,
        bookmaker_name: bk.name,
        bet_id: betId,
        type: 'stake',
        amount: stake,
        created_at: nowIso,
      });
    }
    if (optimisticTxs.length > 0) {
      setTransactions((prev) => [...optimisticTxs, ...prev]);
    }
    executePredictionDraftRemote({
      betId,
      bookmakerId: bk.id,
      stake,
      totalOdds,
      isFreebet: false,
    })
      .then(() => {
        toast.success('Pronóstico ejecutado');
        refreshFromBackend();
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error ejecutando pronóstico');
        refreshFromBackend();
      });
  }

  function handleDiscardDraft(betId: string) {
    setBets((prev) => prev.filter((b) => b.id !== betId));
    discardPredictionDraftRemote(betId)
      .then(() => toast.success('Pronóstico descartado'))
      .catch(() => refreshFromBackend());
  }

  if (pathname.startsWith('/p/')) {
    const token = pathname.slice(3).split('/')[0] ?? '';
    return <SharedBetPage token={token} />;
  }

  if (!authenticated) {
    return (
      <>
        <Toaster position="top-center" theme={darkMode ? 'dark' : 'light'} />
        <AuthPage onAuthenticated={() => setAuthenticated(true)} />
      </>
    );
  }

  return (
    <div className="h-dvh bg-[var(--cota-bg)] text-[var(--cota-ink)] perspective-1200 overflow-hidden flex flex-col">
      <Toaster position="top-center" theme={darkMode ? 'dark' : 'light'} />

      {/* 180° Full-App 3D Flip for Cara B Settings */}
      <motion.div
        animate={{ rotateY: isSettingsFlipped ? 180 : 0 }}
        transition={
          prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 220, damping: 26 }
        }
        className="preserve-3d relative flex-1 min-h-0 flex flex-col"
      >
        {/* Front Face */}
        <div
          aria-hidden={isSettingsFlipped}
          className={`backface-hidden flex-1 min-h-0 flex flex-col ${
            isSettingsFlipped ? 'pointer-events-none' : ''
          }`}
        >
          <header className="w-full max-w-md mx-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-3.5 flex items-center justify-between border-b border-[var(--cota-border)] shrink-0 bg-[var(--cota-bg)]">
            <CotaLogo />
            <div className="flex items-center gap-3">
              {hasActiveBets && (
                <span className="inline-flex items-center gap-1.5 text-[11px] tabular-nums text-[var(--cota-subtle)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                  {liveCountdown}s
                </span>
              )}
              <button
                type="button"
                onClick={() => setPrivacyMode((v) => !v)}
                aria-label={privacyMode ? 'Mostrar montos' : 'Ocultar montos'}
                className="p-1.5 text-[var(--cota-ink)] hover:opacity-70 transition-opacity"
              >
                {privacyMode ? (
                  <EyeOff className="w-4 h-4 stroke-[1.8]" />
                ) : (
                  <Eye className="w-4 h-4 stroke-[1.8]" />
                )}
              </button>
            </div>
          </header>

          {/* 3D Cube Turn between Dock Tabs — internal scroll so BottomDock never leaves viewport */}
          <main className="w-full max-w-md mx-auto px-5 pb-28 flex-1 min-h-0 overflow-y-auto perspective-1200">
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
                    activeBookmakers={activeBookmakerNames}
                    selectedBookmaker={selectedBookmaker}
                    onSelectBookmaker={setSelectedBookmaker}
                    privacyMode={privacyMode}
                    onMarkLegWon={handleMarkLegWon}
                    onMarkLegLost={handleMarkLegLost}
                    onVoidLeg={handleVoidLeg}
                    onCashOut={handleCashOut}
                    onWinParlay={handleWinParlay}
                    onLoseParlay={handleLoseParlay}
                    onEditBet={setEditingBet}
                    onExecuteDraft={handleExecuteDraft}
                    onDiscardDraft={handleDiscardDraft}
                    onShareBet={(betId) => {
                      setBets((prev) =>
                        prev.map((b) => (b.id === betId ? { ...b, is_shared: true } : b))
                      );
                      shareBetRemote(betId).catch(() => {});
                    }}
                  />
                )}
                {activeTab === 'history' && (
                  <HistoryView
                    bets={bets}
                    activeBookmakers={activeBookmakerNames}
                    privacyMode={privacyMode}
                    onEditBet={setEditingBet}
                    onDeleteBet={handleDeleteBet}
                  />
                )}
                {activeTab === 'wallet' && (
                  <WalletView
                    summary={walletSummary}
                    transactions={transactions}
                    privacyMode={privacyMode}
                    onTogglePrivacy={() => setPrivacyMode((v) => !v)}
                    onOpenMoveMoney={() => setMoveMoneyOpen(true)}
                    onAdjustBalance={handleAdjustBalance}
                  />
                )}
                {activeTab === 'profile' && (
                  <ProfileView
                    metrics={performanceMetrics}
                    evolution={monthlyEvolution}
                    period={statsPeriod}
                    onChangePeriod={setStatsPeriod}
                    weeklyNet={weeklyNet}
                    weeklyLossLimit={weeklyLossLimit}
                    onUpdateWeeklyLossLimit={handleUpdateWeeklyLossLimit}
                    privacyMode={privacyMode}
                    onOpenSettings={() => setIsSettingsFlipped(true)}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        {/* Back Face (Cara B: Configuración) */}
        <div
          aria-hidden={!isSettingsFlipped}
          className={`backface-hidden fixed inset-0 overflow-y-auto bg-[var(--cota-bg)] text-[var(--cota-ink)] ${
            !isSettingsFlipped ? 'pointer-events-none' : ''
          }`}
          style={{ transform: 'rotateY(180deg)' }}
        >
          <SettingsBackFace
            bookmakers={bookmakers}
            privacyDefault={privacyMode}
            darkMode={darkMode}
            onTogglePrivacyDefault={() => {
              const next = !privacyMode;
              setPrivacyMode(next);
              updatePrivacyRemote(next).catch(() => {});
            }}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onToggleBookmaker={(id) => {
              const target = bookmakers.find((b) => b.id === id);
              if (!target) return;
              const nextActive = !target.is_active;
              setBookmakers((prev) =>
                prev.map((b) => (b.id === id ? { ...b, is_active: nextActive } : b))
              );
              toggleBookmakerRemote(id, nextActive).catch(() => {});
            }}
            onSignOut={async () => {
              if (supabase) await supabase.auth.signOut();
              setIsSettingsFlipped(false);
              setAuthenticated(false);
            }}
            onClose={() => setIsSettingsFlipped(false)}
          />
        </div>
      </motion.div>

      {/* BottomDock outside preserve-3d so position:fixed anchors to viewport */}
      {!isSettingsFlipped && (
        <BottomDock
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onActionScan={() => setScannerOpen(true)}
          onActionManual={() => setManualOpen(true)}
          onActionMoveMoney={() => setMoveMoneyOpen(true)}
          walletImpactKey={walletImpactKey}
        />
      )}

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
      <EditBetDrawer
        bet={editingBet}
        onOpenChange={(open) => {
          if (!open) setEditingBet(null);
        }}
        onSaveEdit={handleSaveEditBet}
      />
    </div>
  );
}

export default App;
