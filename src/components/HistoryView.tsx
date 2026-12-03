import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { groupBetLegs } from '../lib/finance';
import { formatAmount, formatOdds, formatSignedAmount } from '../lib/format';
import { filterBetsByPeriod } from '../lib/store';
import type { Bet, BetLeg, PeriodFilter } from '../types/cota';

interface HistoryViewProps {
  bets: Bet[];
  activeBookmakers: string[];
  privacyMode: boolean;
  onEditBet: (bet: Bet) => void;
  onDeleteBet: (betId: string) => void;
}

const STATUS_FILTERS: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'Todos' },
  { key: 'won', label: 'Ganados' },
  { key: 'lost', label: 'Perdidos' },
  { key: 'cashout', label: 'Cash Out' },
];

const PERIOD_FILTERS: Array<{ key: PeriodFilter; label: string }> = [
  { key: '7d', label: '7 días' },
  { key: '30d', label: '30 días' },
  { key: 'year', label: 'Año' },
  { key: 'all', label: 'Todo' },
];

export function HistoryView({
  bets,
  activeBookmakers,
  privacyMode,
  onEditBet,
  onDeleteBet,
}: HistoryViewProps) {
  const [filter, setFilter] = useState('all');
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [bookmaker, setBookmaker] = useState('Todas');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const periodBets = filterBetsByPeriod(bets, period);
  const filtered = periodBets.filter((b) => {
    const matchStatus = filter === 'all' || b.status === filter;
    const matchBk = bookmaker === 'Todas' || b.bookmaker_name === bookmaker;
    return matchStatus && matchBk;
  });

  const settledFiltered = filtered.filter((b) =>
    ['won', 'lost', 'cashout', 'void'].includes(b.status)
  );
  const filteredNet = settledFiltered.reduce(
    (sum, b) => sum + b.actual_payout - (b.is_freebet ? 0 : b.stake),
    0
  );

  function toggleExpand(betId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(betId)) next.delete(betId);
      else next.add(betId);
      return next;
    });
  }

  return (
    <section className="pt-4 space-y-4 pb-8">
      <div className="flex items-center gap-5 border-b border-[var(--cota-border)] pb-3">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`text-sm transition-colors ${
              filter === f.key
                ? 'font-semibold text-[var(--cota-ink)] underline underline-offset-8 decoration-2'
                : 'text-[var(--cota-subtle)]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          {PERIOD_FILTERS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={
                period === p.key
                  ? 'font-semibold text-[var(--cota-ink)]'
                  : 'text-[var(--cota-muted)]'
              }
            >
              {p.label}
            </button>
          ))}
        </div>
        <select
          aria-label="Filtrar por casa"
          value={bookmaker}
          onChange={(e) => setBookmaker(e.target.value)}
          className="bg-transparent text-xs text-[var(--cota-ink)] border border-[var(--cota-border)] rounded px-2 py-1"
        >
          <option value="Todas">Todas las casas</option>
          {activeBookmakers.map((bk) => (
            <option key={bk} value={bk}>
              {bk}
            </option>
          ))}
        </select>
      </div>

      {settledFiltered.length > 0 && (
        <div className="flex items-center justify-between text-xs text-[var(--cota-muted)] border-b border-[var(--cota-border)] pb-2.5">
          <span>
            {filtered.length} {filtered.length === 1 ? 'ticket' : 'tickets'}
          </span>
          <span
            className={`font-semibold tabular-nums ${
              filteredNet > 0
                ? 'text-[#10B981]'
                : filteredNet < 0
                  ? 'text-[#EF4444]'
                  : 'text-[var(--cota-ink)]'
            }`}
          >
            Balance: {formatSignedAmount(filteredNet, privacyMode)}
          </span>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-12 text-sm text-[var(--cota-muted)]">Sin tickets en esta vista.</div>
      ) : (
        <ul className="divide-y divide-[var(--cota-border)]">
          {filtered.map((bet) => {
            const isWon = bet.status === 'won';
            const isLost = bet.status === 'lost';
            const isLive = bet.status === 'live';
            const isPending = bet.status === 'pending';
            const isExpanded = expandedIds.has(bet.id);
            const displayAmount =
              isLive || isPending ? bet.potential_payout : bet.actual_payout;

            return (
              <li key={bet.id} className="py-4">
                <button
                  type="button"
                  onClick={() => toggleExpand(bet.id)}
                  aria-expanded={isExpanded}
                  className="w-full text-left flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[var(--cota-muted)]">
                      {bet.bookmaker_name} · {bet.legs.length}{' '}
                      {bet.legs.length === 1 ? 'línea' : 'líneas'}
                      {bet.is_freebet ? ' · Freebet' : ''}
                    </p>
                    <p className="mt-1 text-sm font-medium truncate text-[var(--cota-ink)]">
                      {bet.legs.map((l) => l.player_name || l.match_name).join(', ')}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--cota-muted)] tabular-nums">
                      Cuota {formatOdds(bet.total_odds)} · Jugado{' '}
                      {formatAmount(bet.stake, privacyMode)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p
                        className={`text-sm font-semibold tabular-nums ${
                          isWon
                            ? 'text-[#10B981]'
                            : isLost
                              ? 'text-[#EF4444]'
                              : 'text-[var(--cota-ink)]'
                        }`}
                      >
                        {isLost
                          ? `-${formatAmount(bet.is_freebet ? 0 : bet.stake, privacyMode)}`
                          : formatAmount(displayAmount, privacyMode)}
                      </p>
                      <p
                        className={`text-xs ${
                          isLive
                            ? 'text-[#10B981] font-medium'
                            : isLost
                              ? 'text-[#EF4444]'
                              : 'text-[var(--cota-muted)]'
                        }`}
                      >
                        {isWon
                          ? 'Ganado'
                          : isLost
                            ? 'Perdido'
                            : bet.status === 'cashout'
                              ? 'Cash Out'
                              : bet.status === 'void'
                                ? 'Nulo'
                                : isLive
                                  ? 'En vivo'
                                  : 'Pendiente'}
                      </p>
                    </div>
                    <span className="text-[var(--cota-subtle)]">
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="mt-3 pt-2 border-t border-[var(--cota-border)]">
                    <ul className="divide-y divide-[var(--cota-border)]">
                      {groupBetLegs(bet).map((item) => {
                        const renderHistoryLeg = (leg: BetLeg, hideOdds = false) => {
                          const legWon = leg.status === 'won';
                          const legLost = leg.status === 'lost';
                          const legVoid = leg.status === 'void';
                          return (
                            <li
                              key={leg.id}
                              className="py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="text-[var(--cota-muted)] truncate">
                                  {leg.match_name}
                                  {leg.match_clock ? ` · ${leg.match_clock}` : ''}
                                  {leg.match_score ? ` · ${leg.match_score}` : ''}
                                </p>
                                <p
                                  className={`mt-0.5 text-sm font-medium ${
                                    legWon
                                      ? 'text-[#10B981]'
                                      : legLost
                                        ? 'text-[#EF4444]'
                                        : legVoid
                                          ? 'text-[var(--cota-subtle)] line-through'
                                          : 'text-[var(--cota-ink)]'
                                  }`}
                                >
                                  {leg.player_name ? `${leg.player_name} · ` : ''}
                                  {leg.market_type}{' '}
                                  {leg.operator === '=' ? '' : `${leg.operator} ${leg.target_value}`}
                                </p>
                                {leg.operator !== '=' && (
                                  <p className="text-[11px] text-[var(--cota-muted)] tabular-nums">
                                    {leg.current_value} / {leg.target_value}
                                  </p>
                                )}
                              </div>
                              {!hideOdds && (
                                <span className="text-xs font-semibold tabular-nums shrink-0 text-[var(--cota-ink)]">
                                  {formatOdds(leg.leg_odds)}
                                </span>
                              )}
                            </li>
                          );
                        };

                        if (item.type === 'single') {
                          return renderHistoryLeg(item.leg, false);
                        }

                        return (
                          <li key={item.id} className="py-2 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[var(--cota-ink)] truncate">
                                Bet Builder · {item.matchName}
                              </span>
                              <span className="text-xs font-semibold tabular-nums shrink-0 text-[var(--cota-ink)]">
                                {formatOdds(item.groupOdds)}
                              </span>
                            </div>
                            <ul className="pl-3 border-l-2 border-[var(--cota-border)] divide-y divide-[var(--cota-border)]">
                              {item.legs.map((leg) => renderHistoryLeg(leg, true))}
                            </ul>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="mt-2 pt-2 border-t border-[var(--cota-border)] flex items-center justify-end gap-4 text-xs">
                      <button
                        type="button"
                        onClick={() => onEditBet(bet)}
                        className="inline-flex items-center gap-1 text-[var(--cota-muted)] hover:text-[var(--cota-ink)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      {confirmDeleteId === bet.id ? (
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteBet(bet.id);
                              setConfirmDeleteId(null);
                            }}
                            className="font-semibold text-[#EF4444]"
                          >
                            Confirmar eliminar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[var(--cota-muted)]"
                          >
                            Cancelar
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(bet.id)}
                          className="inline-flex items-center gap-1 text-[#EF4444] hover:opacity-80"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
