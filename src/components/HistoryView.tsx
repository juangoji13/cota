import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { formatAmount, formatOdds } from '../lib/format';
import type { Bet } from '../types/cota';

interface HistoryViewProps {
  bets: Bet[];
  privacyMode: boolean;
}

const STATUS_FILTERS: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'Todos' },
  { key: 'won', label: 'Ganados' },
  { key: 'lost', label: 'Perdidos' },
  { key: 'cashout', label: 'Cash Out' },
];

export function HistoryView({ bets, privacyMode }: HistoryViewProps) {
  const [filter, setFilter] = useState('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const filtered = bets.filter((b) => {
    if (filter === 'all') return true;
    return b.status === filter;
  });

  function toggleExpand(betId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(betId)) next.delete(betId);
      else next.add(betId);
      return next;
    });
  }

  return (
    <section className="pt-4 space-y-6">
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
                  <ul className="mt-3 pt-2 border-t border-[var(--cota-border)] divide-y divide-[var(--cota-border)]">
                    {bet.legs.map((leg) => {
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
                          <span className="text-xs font-semibold tabular-nums shrink-0 text-[var(--cota-ink)]">
                            {formatOdds(leg.leg_odds)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
