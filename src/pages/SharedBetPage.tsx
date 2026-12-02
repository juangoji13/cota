import { useEffect, useState } from 'react';
import { CotaLogo } from '../components/CotaLogo';
import { formatOdds } from '../lib/format';
import { INITIAL_BETS } from '../lib/store';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { SharedBetPublic } from '../types/cota';

interface SharedBetPageProps {
  token: string;
  initialData?: SharedBetPublic | null;
}

/**
 * Public shared bet route (/p/:token).
 * Security invariant: NEVER renders stake, potential_payout, actual_payout, or user_id.
 */
export function SharedBetPage({ token, initialData = null }: SharedBetPageProps) {
  const [bet, setBet] = useState<SharedBetPublic | null>(initialData);
  const [loading, setLoading] = useState(!initialData);

  useEffect(() => {
    if (initialData) return;

    async function load() {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('get_shared_bet', { p_token: token });
        if (!error && data) {
          setBet(data as SharedBetPublic);
          setLoading(false);
          return;
        }
      }

      const fallback = INITIAL_BETS.find((b) => b.share_token === token && b.is_shared);
      if (fallback) {
        setBet({
          id: fallback.id,
          status: fallback.status,
          is_freebet: fallback.is_freebet,
          total_odds: fallback.total_odds,
          placed_at: fallback.placed_at,
          settled_at: fallback.settled_at,
          bookmaker_name: fallback.bookmaker_name ?? 'BetPlay',
          legs: fallback.legs.map((l) => ({
            id: l.id,
            sport: l.sport,
            league: l.league,
            match_name: l.match_name,
            player_name: l.player_name,
            market_type: l.market_type,
            operator: l.operator,
            target_value: l.target_value,
            current_value: l.current_value,
            leg_odds: l.leg_odds,
            status: l.status,
          })),
        });
      }
      setLoading(false);
    }

    load();
  }, [token, initialData]);

  return (
    <div className="min-h-dvh bg-[var(--cota-bg)] text-[var(--cota-ink)] px-5 py-8 max-w-md mx-auto">
      <header className="flex items-center justify-between pb-6 border-b border-[#EAEAEA]">
        <CotaLogo />
        <span className="text-xs text-[#666666]">Ticket compartido</span>
      </header>

      {loading ? (
        <div className="py-16 text-sm text-[#666666]">Cargando selecciones...</div>
      ) : !bet ? (
        <div className="py-16 text-sm text-[#666666]">
          Este ticket no existe o dejó de estar compartido.
        </div>
      ) : (
        <main className="mt-6">
          <div className="flex items-baseline justify-between pb-4 border-b border-[#EAEAEA]">
            <div>
              <p className="text-xs text-[#666666]">{bet.bookmaker_name}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                Cuota {formatOdds(bet.total_odds)}
              </p>
            </div>
            <span
              className={`text-xs font-medium ${
                bet.status === 'won'
                  ? 'text-[#10B981]'
                  : bet.status === 'lost'
                    ? 'text-[#EF4444]'
                    : 'text-[#111111]'
              }`}
            >
              {bet.status === 'won'
                ? 'Ganado'
                : bet.status === 'lost'
                  ? 'Perdido'
                  : bet.status === 'cashout'
                    ? 'Cash Out'
                    : bet.status === 'void'
                      ? 'Nulo'
                      : bet.status === 'live'
                        ? 'En juego'
                        : 'Pendiente'}
            </span>
          </div>

          <ul className="divide-y divide-[#EAEAEA]">
            {bet.legs.map((leg) => (
              <li key={leg.id} className="py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs text-[#666666] truncate">
                    {leg.league} · {leg.match_name}
                  </p>
                  <p className="mt-1 text-sm font-medium text-[#111111]">
                    {leg.player_name ? `${leg.player_name} · ` : ''}
                    {leg.market_type} {leg.operator} {leg.target_value}
                  </p>
                  <p className="mt-0.5 text-xs text-[#666666] tabular-nums">
                    Actual: {leg.current_value} / {leg.target_value}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`block text-sm font-medium tabular-nums ${
                      leg.status === 'won'
                        ? 'text-[#10B981]'
                        : leg.status === 'lost'
                          ? 'text-[#EF4444]'
                          : 'text-[#111111]'
                    }`}
                  >
                    {formatOdds(leg.leg_odds)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </main>
      )}
    </div>
  );
}
