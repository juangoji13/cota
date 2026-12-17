import NumberFlow from '@number-flow/react';
import { ChevronDown, ChevronUp, MoreHorizontal, Share2 } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { triggerEditorialConfetti } from '../lib/confetti';
import { groupBetLegs } from '../lib/finance';
import { formatAmount, formatOdds, parseColombianMoneyInput } from '../lib/format';
import type { Bet, BetLeg } from '../types/cota';

interface LiveViewProps {
  bets: Bet[];
  activeBookmakers: string[];
  selectedBookmaker: string;
  onSelectBookmaker: (name: string) => void;
  privacyMode: boolean;
  onMarkLegWon: (betId: string, legId: string) => void;
  onMarkLegLost: (betId: string, legId: string) => void;
  onVoidLeg: (betId: string, legId: string) => void;
  onCashOut: (betId: string, amount: number) => void;
  onWinParlay: (betId: string) => void;
  onLoseParlay: (betId: string) => void;
  onEditBet: (bet: Bet) => void;
  onShareBet?: (betId: string) => void;
  onExecuteDraft?: (
    betId: string,
    bookmakerName: string,
    stake: number,
    totalOdds: number
  ) => void;
  onDiscardDraft?: (betId: string) => void;
}

export function LiveView({
  bets,
  activeBookmakers,
  selectedBookmaker,
  onSelectBookmaker,
  privacyMode,
  onMarkLegWon,
  onMarkLegLost,
  onVoidLeg,
  onCashOut,
  onWinParlay,
  onLoseParlay,
  onEditBet,
  onShareBet,
  onExecuteDraft,
  onDiscardDraft,
}: LiveViewProps) {
  const prefersReduced = useReducedMotion();
  const [flyingBetId, setFlyingBetId] = useState<string | null>(null);
  const [recoilingBetId, setRecoilingBetId] = useState<string | null>(null);
  const [processingBetId, setProcessingBetId] = useState<string | null>(null);
  const [cashoutPromptId, setCashoutPromptId] = useState<string | null>(null);
  const [cashoutInput, setCashoutInput] = useState('');
  const [executingDraftId, setExecutingDraftId] = useState<string | null>(null);
  const [draftBookmaker, setDraftBookmaker] = useState(activeBookmakers[0] ?? 'Betano');
  const [draftStakeInput, setDraftStakeInput] = useState('20000');
  const [draftOddsInput, setDraftOddsInput] = useState('1.85');
  const [justWonLegIds, setJustWonLegIds] = useState<Set<string>>(() => new Set());
  const [collapsedBetIds, setCollapsedBetIds] = useState<Set<string>>(() => new Set());
  const [selectedLegId, setSelectedLegId] = useState<string | null>(null);
  const [menuBetId, setMenuBetId] = useState<string | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => clearTimeout(id));
    };
  }, []);

  const bookmakerFilters = ['Todas', ...activeBookmakers];

  const activeBets = bets.filter((b) => {
    const isActive = b.status === 'live' || b.status === 'pending';
    if (!isActive) return false;
    return selectedBookmaker === 'Todas' || b.bookmaker_name === selectedBookmaker;
  });

  const draftBets = bets.filter(
    (b) => b.status === 'draft' && (b.execution_status ?? 'draft') === 'draft'
  );

  const totalPotential = activeBets.reduce((s, b) => s + b.potential_payout, 0);

  function toggleCollapse(betId: string) {
    setCollapsedBetIds((prev) => {
      const next = new Set(prev);
      if (next.has(betId)) next.delete(betId);
      else next.add(betId);
      return next;
    });
  }

  function openCashOutPrompt(bet: Bet) {
    setMenuBetId(null);
    setCashoutPromptId(bet.id);
    setCashoutInput(String(Math.round(bet.stake * 1.45)));
  }

  function handleConfirmCashOut(bet: Bet) {
    if (processingBetId) return;
    const amount = parseColombianMoneyInput(cashoutInput);
    if (!Number.isFinite(amount) || amount < 0 || cashoutInput.trim() === '') {
      toast.error('Ingresa un monto de Cash Out válido');
      return;
    }
    setProcessingBetId(bet.id);
    setCashoutPromptId(null);
    setFlyingBetId(bet.id);
    const id = window.setTimeout(() => {
      onCashOut(bet.id, amount);
      setFlyingBetId(null);
      setProcessingBetId(null);
      toast.success('Cash Out abonado a billetera');
    }, prefersReduced ? 10 : 380);
    timersRef.current.push(id);
  }

  function handleWinClick(bet: Bet) {
    if (processingBetId) return;
    setMenuBetId(null);
    setProcessingBetId(bet.id);
    setRecoilingBetId(bet.id);
    triggerEditorialConfetti();
    const id = window.setTimeout(() => {
      onWinParlay(bet.id);
      setRecoilingBetId(null);
      setProcessingBetId(null);
      toast.success('¡Parlay adentro!');
    }, prefersReduced ? 10 : 320);
    timersRef.current.push(id);
  }

  function handleLegWonClick(betId: string, legId: string) {
    setJustWonLegIds((prev) => new Set(prev).add(legId));
    setSelectedLegId(null);
    onMarkLegWon(betId, legId);
  }

  function handleShare(bet: Bet) {
    onShareBet?.(bet.id);
    const url = `${window.location.origin}/p/${bet.share_token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    toast.success('Enlace compartido copiado');
  }

  function renderLegRow(bet: Bet, leg: BetLeg, hideOdds = false) {
    const isWon = leg.status === 'won';
    const isLive = leg.status === 'live';
    const isLost = leg.status === 'lost';
    const isVoid = leg.status === 'void';
    const shouldFlip = justWonLegIds.has(leg.id) && isWon && !prefersReduced;
    const isSelected = selectedLegId === leg.id;
    const mLower = leg.market_type.toLowerCase();
    const isHandicap =
      mLower.includes('hándicap') || mLower.includes('handicap') || mLower.includes('run line');
    const handicapDiff = isHandicap ? leg.current_value + leg.target_value : 0;
    const handicapActive = isHandicap && (isLive || isWon || isLost);
    const handicapValueColor = !handicapActive
      ? 'text-[var(--cota-muted)]'
      : handicapDiff > 0
        ? 'text-[#10B981] font-semibold'
        : handicapDiff < 0
          ? 'text-[#EF4444] font-semibold'
          : 'text-[var(--cota-muted)]';

    const legPct = isHandicap
      ? !handicapActive
        ? 0
        : handicapDiff === 0
          ? 50
          : 100
      : leg.operator !== '=' && leg.target_value > 0
        ? Math.min(100, Math.round((leg.current_value / leg.target_value) * 100))
        : isWon
          ? 100
          : 0;

    return (
      <motion.li
        key={leg.id}
        animate={shouldFlip ? { rotateX: [0, 360] } : { rotateX: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="py-2.5"
      >
        <button
          type="button"
          onClick={() => setSelectedLegId((cur) => (cur === leg.id ? null : leg.id))}
          className="w-full text-left flex items-center justify-between gap-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--cota-muted)] truncate">
              {isLive && (
                <span className="inline-flex items-center gap-1 text-[#10B981] font-medium shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                  {leg.match_clock || 'En vivo'}
                </span>
              )}
              {!isLive && leg.match_clock && <span className="shrink-0">{leg.match_clock}</span>}
              {!isLive && !leg.match_clock && (
                <span className="shrink-0">
                  {isWon ? 'Cumplida' : isLost ? 'Perdida' : isVoid ? 'Nula' : 'Por iniciar'}
                </span>
              )}
              <span>·</span>
              <span className="truncate">{leg.match_name}</span>
            </div>

            <p
              className={`mt-0.5 text-sm font-medium leading-snug ${
                isWon
                  ? 'text-[#10B981]'
                  : isLost
                    ? 'text-[#EF4444]'
                    : isVoid
                      ? 'text-[var(--cota-subtle)] line-through'
                      : 'text-[var(--cota-ink)]'
              }`}
            >
              {leg.player_name ? `${leg.player_name} · ` : ''}
              {leg.market_type}{' '}
              {leg.operator === '=' ? '' : `${leg.operator} ${leg.target_value}`}
            </p>

            {leg.operator !== '=' ? (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 h-1 bg-[var(--cota-surface)] rounded-full overflow-hidden max-w-[140px]">
                  <div
                    className={`h-full transition-all duration-300 ${
                      isHandicap && handicapActive
                        ? handicapDiff > 0
                          ? 'bg-[#10B981]'
                          : handicapDiff < 0
                            ? 'bg-[#EF4444]'
                            : 'bg-[var(--cota-muted)]'
                        : isWon
                          ? 'bg-[#10B981]'
                          : isLost
                            ? 'bg-[#EF4444]'
                            : 'bg-[var(--cota-ink)]'
                    }`}
                    style={{ width: `${legPct}%` }}
                  />
                </div>
                <span className="text-[11px] text-[var(--cota-muted)] tabular-nums shrink-0">
                  <span className={isHandicap ? handicapValueColor : ''}>{leg.current_value}</span> /{' '}
                  {leg.target_value}
                  {leg.match_score ? ` · ${leg.match_score}` : ''}
                </span>
              </div>
            ) : (
              <p className="mt-0.5 text-[11px] text-[var(--cota-muted)] tabular-nums">
                {leg.match_score
                  ? leg.match_score
                  : isWon
                    ? 'Logro cumplido'
                    : isLive
                      ? 'En disputa'
                      : 'Esperando inicio'}
              </p>
            )}
          </div>

          {!hideOdds && (
            <span className="text-sm tabular-nums font-semibold shrink-0">
              {formatOdds(leg.leg_odds)}
            </span>
          )}
        </button>

        {isSelected && !isWon && !isVoid && !isLost && (
          <div className="mt-2 pt-2 border-t border-[var(--cota-surface)] flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => handleLegWonClick(bet.id, leg.id)}
              className="font-medium text-[#10B981]"
            >
              Marcar cumplida
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedLegId(null);
                onMarkLegLost(bet.id, leg.id);
              }}
              className="font-medium text-[#EF4444]"
            >
              Marcar perdida
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedLegId(null);
                onVoidLeg(bet.id, leg.id);
              }}
              className="text-[var(--cota-subtle)] hover:text-[var(--cota-ink)]"
            >
              Marcar nula
            </button>
          </div>
        )}
      </motion.li>
    );
  }

  return (
    <section className="space-y-4">
      {/* Sticky plain typographic bookmaker filter — ZERO pills or filled chips */}
      <div className="sticky top-0 z-10 bg-[var(--cota-bg)] flex items-center gap-6 border-b border-[var(--cota-border)] pt-3 pb-2.5">
        {bookmakerFilters.map((name) => {
          const active = selectedBookmaker === name;
          return (
            <button
              key={name}
              type="button"
              onClick={() => onSelectBookmaker(name)}
              className={`text-sm whitespace-nowrap transition-colors ${
                active
                  ? 'font-semibold text-[var(--cota-ink)] underline underline-offset-8 decoration-2'
                  : 'text-[var(--cota-subtle)] hover:text-[var(--cota-ink)]'
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>

      {/* Perspective roller container on bookmaker switch */}
      <div className="perspective-1200">
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedBookmaker}
            initial={prefersReduced ? false : { rotateX: -14, opacity: 0 }}
            animate={{ rotateX: 0, opacity: 1 }}
            exit={prefersReduced ? undefined : { rotateX: 14, opacity: 0 }}
            transition={{ duration: 0.24, ease: 'easeOut' }}
            className="space-y-4"
          >
            {/* Subtle editorial summary surface */}
            <div className="bg-[var(--cota-surface)] rounded-2xl px-4 py-3.5 flex items-baseline justify-between">
              <div>
                <p className="text-xs text-[var(--cota-muted)]">Retorno potencial en juego</p>
                <div className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight">
                  {privacyMode ? (
                    <span>••••••</span>
                  ) : (
                    <NumberFlow value={Math.round(totalPotential)} locales="es-CO" />
                  )}
                </div>
              </div>
              <span className="text-xs font-medium text-[var(--cota-muted)] tabular-nums">
                {activeBets.length} {activeBets.length === 1 ? 'ticket' : 'tickets'}
              </span>
            </div>

            {activeBets.length === 0 ? (
              <div className="py-10 text-sm text-[var(--cota-muted)]">
                No tienes tickets activos en {selectedBookmaker}.
              </div>
            ) : (
              <div className="divide-y divide-[var(--cota-border)]">
                {activeBets.map((bet) => {
                  const isFlying = flyingBetId === bet.id;
                  const isRecoiling = recoilingBetId === bet.id;
                  const isProcessing = processingBetId === bet.id;
                  const showingCashout = cashoutPromptId === bet.id;
                  const isCollapsed = collapsedBetIds.has(bet.id);
                  const menuOpen = menuBetId === bet.id;

                  const wonLegsCount = bet.legs.filter((l) => l.status === 'won').length;
                  const liveLegsCount = bet.legs.filter((l) => l.status === 'live').length;
                  const pendingLegsCount = bet.legs.filter((l) => l.status === 'pending').length;
                  const progressPct =
                    bet.legs.length > 0 ? Math.round((wonLegsCount / bet.legs.length) * 100) : 0;

                  return (
                    <motion.article
                      key={bet.id}
                      animate={
                        isFlying
                          ? { scale: 0.72, y: 180, x: 40, rotateX: 18, opacity: 0 }
                          : isRecoiling
                            ? { scale: [1, 0.96, 1.02, 1] }
                            : { scale: 1, y: 0, x: 0, rotateX: 0, opacity: 1 }
                      }
                      transition={{ duration: 0.36, ease: 'easeInOut' }}
                      className="py-4 space-y-3"
                    >
                      {/* Collapsible 1-line header */}
                      <button
                        type="button"
                        onClick={() => toggleCollapse(bet.id)}
                        aria-expanded={!isCollapsed}
                        className="w-full text-left flex items-center justify-between gap-2 group"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs text-[var(--cota-muted)]">
                            <span className="font-semibold text-[var(--cota-ink)]">
                              {bet.bookmaker_name}
                            </span>
                            <span>·</span>
                            <span>{bet.legs.length} líneas</span>
                            {liveLegsCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-[#10B981] font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                                  {liveLegsCount} en vivo
                                </span>
                              </>
                            )}
                            {bet.is_freebet && <span>· Freebet</span>}
                          </div>

                          <div className="mt-1 flex items-baseline justify-between pr-2">
                            <p className="text-base font-semibold tabular-nums">
                              Cuota {formatOdds(bet.total_odds)}
                            </p>
                            <p className="text-xs text-[var(--cota-muted)] tabular-nums">
                              {formatAmount(bet.stake, privacyMode)} →{' '}
                              <span className="font-semibold text-[var(--cota-ink)]">
                                {formatAmount(bet.potential_payout, privacyMode)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <span className="p-1 text-[var(--cota-subtle)] group-hover:text-[var(--cota-ink)] shrink-0">
                          {isCollapsed ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronUp className="w-4 h-4" />
                          )}
                        </span>
                      </button>

                      {/* Progress bar */}
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1 bg-[var(--cota-surface)] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#10B981] transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] text-[var(--cota-muted)] tabular-nums">
                          {wonLegsCount}/{bet.legs.length}
                          {pendingLegsCount > 0 ? ` · ${pendingLegsCount} por iniciar` : ''}
                        </span>
                      </div>

                      {!isCollapsed && (
                        <>
                          <ul className="divide-y divide-[var(--cota-border)] border-t border-[var(--cota-border)] perspective-1200">
                            {groupBetLegs(bet).map((item) => {
                              if (item.type === 'single') {
                                return renderLegRow(bet, item.leg, false);
                              }
                              return (
                                <li key={item.id} className="py-2.5 space-y-1">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-[var(--cota-ink)] truncate">
                                      Bet Builder · {item.matchName}
                                    </span>
                                    <span className="text-sm tabular-nums font-semibold shrink-0">
                                      {formatOdds(item.groupOdds)}
                                    </span>
                                  </div>
                                  <ul className="pl-3 border-l-2 border-[var(--cota-border)] divide-y divide-[var(--cota-border)]">
                                    {item.legs.map((leg) => renderLegRow(bet, leg, true))}
                                  </ul>
                                </li>
                              );
                            })}
                          </ul>

                          {showingCashout && (
                            <div className="flex flex-wrap items-center gap-2.5 pt-1">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={cashoutInput}
                                onChange={(e) => setCashoutInput(e.target.value)}
                                aria-label="Monto Cash Out"
                                className="w-36 border-b border-[var(--cota-ink)] bg-transparent py-1 text-base tabular-nums outline-none"
                              />
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleConfirmCashOut(bet)}
                                className="text-xs font-medium text-[var(--cota-ink)] underline underline-offset-4"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setCashoutPromptId(null)}
                                className="text-xs text-[var(--cota-subtle)]"
                              >
                                Cancelar
                              </button>
                            </div>
                          )}

                          {/* Clean editorial action footer */}
                          <div className="pt-2 border-t border-[var(--cota-border)] flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => openCashOutPrompt(bet)}
                                className="px-3.5 py-1.5 text-xs font-medium border border-[var(--cota-border)] rounded-full text-[var(--cota-ink)] hover:border-[var(--cota-ink)] transition-colors disabled:opacity-40"
                              >
                                Cash Out
                              </button>
                              <button
                                type="button"
                                onClick={() => handleShare(bet)}
                                aria-label="Compartir ticket"
                                className="p-1.5 text-[var(--cota-muted)] hover:text-[var(--cota-ink)] transition-colors"
                              >
                                <Share2 className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="relative">
                              <button
                                type="button"
                                aria-label="Más opciones del ticket"
                                onClick={() => setMenuBetId((cur) => (cur === bet.id ? null : bet.id))}
                                className="p-1.5 text-[var(--cota-muted)] hover:text-[var(--cota-ink)] transition-colors"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>

                              {menuOpen && (
                                <div className="absolute right-0 bottom-8 z-20 bg-[var(--cota-bg)] border border-[var(--cota-border)] rounded-xl shadow-md py-1.5 min-w-[148px] text-xs">
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => handleWinClick(bet)}
                                    className="w-full text-left px-3.5 py-2 font-medium text-[#10B981] hover:bg-[var(--cota-surface)]"
                                  >
                                    Cerrar ganado
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isProcessing}
                                    onClick={() => {
                                      setMenuBetId(null);
                                      onLoseParlay(bet.id);
                                    }}
                                    className="w-full text-left px-3.5 py-2 font-medium text-[#EF4444] hover:bg-[var(--cota-surface)]"
                                  >
                                    Cerrar perdido
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMenuBetId(null);
                                      onEditBet(bet);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-[var(--cota-ink)] hover:bg-[var(--cota-surface)]"
                                  >
                                    Editar ticket
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </motion.article>
                  );
                })}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {draftBets.length > 0 && (
        <div className="pt-8 mt-8 border-t border-[var(--cota-border)] space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-medium text-[var(--cota-ink)]">
              Pronósticos recibidos
            </h2>
            <span className="text-xs tabular-nums text-[var(--cota-subtle)]">
              {draftBets.length}
            </span>
          </div>

          <div className="space-y-4">
            {draftBets.map((draft) => {
              const isPrompting = executingDraftId === draft.id;
              return (
                <article
                  key={draft.id}
                  className="rounded-2xl border border-[var(--cota-border)] bg-[var(--cota-surface)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs text-[var(--cota-subtle)]">
                    <span>{draft.bookmaker_name ?? 'Sin casa'} · Borrador</span>
                    <span className="tabular-nums font-semibold text-[var(--cota-ink)]">
                      {formatOdds(draft.total_odds)}
                    </span>
                  </div>

                  <ul className="space-y-1.5 text-sm">
                    {draft.legs.map((leg) => (
                      <li key={leg.id} className="text-[var(--cota-ink)]">
                        {leg.selection_label ??
                          `${leg.player_name ?? leg.match_name} ${leg.operator} ${leg.target_value} ${leg.market_type}`}
                      </li>
                    ))}
                  </ul>

                  {isPrompting ? (
                    <div className="pt-2 border-t border-[var(--cota-border)] space-y-2.5">
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <select
                          value={draftBookmaker}
                          onChange={(e) => setDraftBookmaker(e.target.value)}
                          className="rounded-lg border border-[var(--cota-border)] bg-[var(--cota-bg)] px-2 py-1.5 text-[var(--cota-ink)]"
                        >
                          {(activeBookmakers.length > 0 ? activeBookmakers : ['Betano']).map((bk) => (
                            <option key={bk} value={bk}>
                              {bk}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draftStakeInput}
                          onChange={(e) => setDraftStakeInput(e.target.value)}
                          placeholder="Monto"
                          className="tabular-nums rounded-lg border border-[var(--cota-border)] bg-[var(--cota-bg)] px-2 py-1.5 text-[var(--cota-ink)]"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={draftOddsInput}
                          onChange={(e) => setDraftOddsInput(e.target.value)}
                          placeholder="Cuota"
                          className="tabular-nums rounded-lg border border-[var(--cota-border)] bg-[var(--cota-bg)] px-2 py-1.5 text-[var(--cota-ink)]"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const stakeVal = parseColombianMoneyInput(draftStakeInput);
                            const oddsVal = Number(draftOddsInput);
                            if (!Number.isFinite(stakeVal) || stakeVal <= 0 || !Number.isFinite(oddsVal) || oddsVal < 1) {
                              toast.error('Ingresa monto y cuota válidos');
                              return;
                            }
                            onExecuteDraft?.(draft.id, draftBookmaker, stakeVal, oddsVal);
                            setExecutingDraftId(null);
                          }}
                          className="flex-1 min-h-[44px] rounded-xl bg-[var(--cota-ink)] text-[var(--cota-bg)] py-2.5 text-xs font-medium"
                        >
                          Confirmar ejecución
                        </button>
                        <button
                          type="button"
                          onClick={() => setExecutingDraftId(null)}
                          className="min-h-[44px] rounded-xl border border-[var(--cota-border)] px-3.5 py-2.5 text-xs text-[var(--cota-subtle)]"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftBookmaker(draft.bookmaker_name ?? activeBookmakers[0] ?? 'Betano');
                          setDraftOddsInput(String(draft.total_odds || 1.85));
                          setExecutingDraftId(draft.id);
                        }}
                        className="flex-1 min-h-[44px] rounded-xl bg-[var(--cota-ink)] text-[var(--cota-bg)] py-2.5 text-xs font-medium"
                      >
                        Ejecutar apuesta
                      </button>
                      <button
                        type="button"
                        onClick={() => onDiscardDraft?.(draft.id)}
                        className="min-h-[44px] rounded-xl border border-[var(--cota-border)] px-3.5 py-2.5 text-xs text-[var(--cota-subtle)] hover:text-[#EF4444]"
                      >
                        Descartar
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
