import NumberFlow from '@number-flow/react';
import { Share2 } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { triggerEditorialConfetti } from '../lib/confetti';
import { formatAmount, formatOdds } from '../lib/format';
import type { Bet } from '../types/cota';

interface LiveViewProps {
  bets: Bet[];
  activeBookmakers: string[];
  selectedBookmaker: string;
  onSelectBookmaker: (name: string) => void;
  privacyMode: boolean;
  onMarkLegWon: (betId: string, legId: string) => void;
  onVoidLeg: (betId: string, legId: string) => void;
  onCashOut: (betId: string, amount: number) => void;
  onWinParlay: (betId: string) => void;
  onEditBet: (bet: Bet) => void;
}

export function LiveView({
  bets,
  activeBookmakers,
  selectedBookmaker,
  onSelectBookmaker,
  privacyMode,
  onMarkLegWon,
  onVoidLeg,
  onCashOut,
  onWinParlay,
  onEditBet,
}: LiveViewProps) {
  const prefersReduced = useReducedMotion();
  const [flyingBetId, setFlyingBetId] = useState<string | null>(null);
  const [recoilingBetId, setRecoilingBetId] = useState<string | null>(null);
  const [processingBetId, setProcessingBetId] = useState<string | null>(null);
  const [cashoutPromptId, setCashoutPromptId] = useState<string | null>(null);
  const [cashoutInput, setCashoutInput] = useState('');
  const [justWonLegIds, setJustWonLegIds] = useState<Set<string>>(() => new Set());
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => clearTimeout(id));
    };
  }, []);

  const bookmakerFilters = ['Todas', ...activeBookmakers];

  const activeBets = bets.filter(
    (b) =>
      (b.status === 'live' || b.status === 'pending') &&
      (selectedBookmaker === 'Todas' || b.bookmaker_name === selectedBookmaker)
  );

  const totalPotential = activeBets.reduce((s, b) => s + b.potential_payout, 0);

  function openCashOutPrompt(bet: Bet) {
    setCashoutPromptId(bet.id);
    setCashoutInput(String(Math.round(bet.stake * 1.45)));
  }

  function handleConfirmCashOut(bet: Bet) {
    if (processingBetId) return;
    const amount = Number(cashoutInput);
    if (!Number.isFinite(amount) || amount < 0) {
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
    onMarkLegWon(betId, legId);
  }

  function handleShare(bet: Bet) {
    const url = `${window.location.origin}/p/${bet.share_token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    toast.success('Enlace compartido copiado');
  }

  return (
    <section className="space-y-6">
      {/* Plain typographic bookmaker filter — ZERO pills or filled chips */}
      <div className="flex items-center gap-5 border-b border-[#EAEAEA] pb-3 overflow-x-auto">
        {bookmakerFilters.map((name) => {
          const active = selectedBookmaker === name;
          return (
            <button
              key={name}
              type="button"
              onClick={() => onSelectBookmaker(name)}
              className={`text-sm whitespace-nowrap transition-colors ${
                active
                  ? 'font-semibold text-[#111111] underline underline-offset-8 decoration-2'
                  : 'text-[#888888] hover:text-[#111111]'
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
            className="space-y-6"
          >
            <div className="flex items-baseline justify-between border-b border-[#EAEAEA] pb-4">
              <div>
                <p className="text-xs text-[#666666]">Retorno potencial en juego</p>
                <div className="mt-1 text-3xl font-semibold tabular-nums tracking-tight">
                  {privacyMode ? (
                    <span>••••••</span>
                  ) : (
                    <NumberFlow value={Math.round(totalPotential)} locales="es-CO" />
                  )}
                </div>
              </div>
              <span className="text-xs text-[#666666] tabular-nums">
                {activeBets.length} {activeBets.length === 1 ? 'ticket' : 'tickets'}
              </span>
            </div>

            {activeBets.length === 0 ? (
              <div className="py-12 text-sm text-[#666666]">
                No tienes tickets activos en {selectedBookmaker}.
              </div>
            ) : (
              <div className="divide-y divide-[#EAEAEA]">
                {activeBets.map((bet) => {
                  const isFlying = flyingBetId === bet.id;
                  const isRecoiling = recoilingBetId === bet.id;
                  const isProcessing = processingBetId === bet.id;
                  const showingCashout = cashoutPromptId === bet.id;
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
                      className="py-5 space-y-4"
                    >
                      <div className="flex items-baseline justify-between">
                        <div>
                          <span className="text-xs text-[#666666]">
                            {bet.bookmaker_name}
                            {bet.is_freebet ? ' · Freebet' : ''}
                          </span>
                          <p className="text-lg font-semibold tabular-nums">
                            Cuota {formatOdds(bet.total_odds)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-[#666666]">
                            Jugado {formatAmount(bet.stake, privacyMode)}
                          </p>
                          <p className="text-sm font-semibold tabular-nums">
                            Gana {formatAmount(bet.potential_payout, privacyMode)}
                          </p>
                        </div>
                      </div>

                      <ul className="divide-y divide-[#EAEAEA] border-t border-[#EAEAEA] perspective-1200">
                        {bet.legs.map((leg) => {
                          const isWon = leg.status === 'won';
                          const isVoid = leg.status === 'void';
                          const shouldFlip = justWonLegIds.has(leg.id) && isWon && !prefersReduced;
                          return (
                            <motion.li
                              key={leg.id}
                              animate={shouldFlip ? { rotateX: [0, 360] } : { rotateX: 0 }}
                              transition={{ duration: 0.45, ease: 'easeOut' }}
                              className="py-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-xs text-[#666666] truncate">
                                  {leg.league} · {leg.match_name}
                                </p>
                                <p
                                  className={`text-sm font-medium ${
                                    isWon
                                      ? 'text-[#10B981]'
                                      : leg.status === 'lost'
                                        ? 'text-[#EF4444]'
                                        : isVoid
                                          ? 'text-[#888888] line-through'
                                          : 'text-[#111111]'
                                  }`}
                                >
                                  {leg.player_name ? `${leg.player_name} · ` : ''}
                                  {leg.market_type} {leg.operator} {leg.target_value}
                                </p>
                                <p className="text-xs text-[#666666] tabular-nums">
                                  {leg.current_value} / {leg.target_value}
                                </p>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                {!isWon && !isVoid && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleLegWonClick(bet.id, leg.id)}
                                      className="text-xs text-[#10B981] font-medium"
                                    >
                                      Cumplida
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onVoidLeg(bet.id, leg.id)}
                                      className="text-xs text-[#888888]"
                                    >
                                      Nula
                                    </button>
                                  </>
                                )}
                                <span className="text-sm tabular-nums font-medium">
                                  {formatOdds(leg.leg_odds)}
                                </span>
                              </div>
                            </motion.li>
                          );
                        })}
                      </ul>

                      {showingCashout && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="number"
                            value={cashoutInput}
                            onChange={(e) => setCashoutInput(e.target.value)}
                            aria-label="Monto Cash Out"
                            className="w-32 border-b border-[#111111] py-1 text-sm tabular-nums outline-none"
                          />
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleConfirmCashOut(bet)}
                            className="text-xs font-medium text-[#111111] underline underline-offset-4"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setCashoutPromptId(null)}
                            className="text-xs text-[#888888]"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-1 text-xs">
                        <div className="flex items-center gap-4">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => openCashOutPrompt(bet)}
                            className="font-medium text-[#111111] underline underline-offset-4 disabled:opacity-40"
                          >
                            Cash Out
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleWinClick(bet)}
                            className="font-medium text-[#10B981] disabled:opacity-40"
                          >
                            Cerrar ganado
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditBet(bet)}
                            className="text-[#666666] hover:text-[#111111]"
                          >
                            Editar
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleShare(bet)}
                          aria-label="Compartir ticket"
                          className="inline-flex items-center gap-1 text-[#666666] hover:text-[#111111]"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Compartir</span>
                        </button>
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
