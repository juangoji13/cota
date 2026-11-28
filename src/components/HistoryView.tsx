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

  const filtered = bets.filter((b) => {
    if (filter === 'all') return true;
    return b.status === filter;
  });

  return (
    <section className="pt-4 space-y-6">
      <div className="flex items-center gap-5 border-b border-[#EAEAEA] pb-3">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`text-sm transition-colors ${
              filter === f.key
                ? 'font-semibold text-[#111111] underline underline-offset-8 decoration-2'
                : 'text-[#888888]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-sm text-[#666666]">Sin tickets en esta vista.</div>
      ) : (
        <ul className="divide-y divide-[#EAEAEA]">
          {filtered.map((bet) => {
            const isWon = bet.status === 'won';
            const isLost = bet.status === 'lost';
            const isLive = bet.status === 'live';
            const isPending = bet.status === 'pending';
            const displayAmount =
              isLive || isPending ? bet.potential_payout : bet.actual_payout;
            return (
              <li key={bet.id} className="py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs text-[#666666]">
                    {bet.bookmaker_name} · {bet.legs.length}{' '}
                    {bet.legs.length === 1 ? 'línea' : 'líneas'}
                    {bet.is_freebet ? ' · Freebet' : ''}
                  </p>
                  <p className="mt-1 text-sm font-medium truncate">
                    {bet.legs.map((l) => l.player_name || l.match_name).join(', ')}
                  </p>
                  <p className="mt-0.5 text-xs text-[#666666] tabular-nums">
                    Cuota {formatOdds(bet.total_odds)} · Jugado {formatAmount(bet.stake, privacyMode)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`text-sm font-semibold tabular-nums ${
                      isWon
                        ? 'text-[#10B981]'
                        : isLost
                          ? 'text-[#EF4444]'
                          : 'text-[#111111]'
                    }`}
                  >
                    {isLost
                      ? `-${formatAmount(bet.is_freebet ? 0 : bet.stake, privacyMode)}`
                      : formatAmount(displayAmount, privacyMode)}
                  </p>
                  <p
                    className={`text-xs ${
                      isLive ? 'text-[#10B981] font-medium' : 'text-[#666666]'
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
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
