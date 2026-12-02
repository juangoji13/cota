import { Settings } from 'lucide-react';
import { formatAmount, formatOdds, formatPercent, formatSignedAmount } from '../lib/format';
import type { MonthlyEvolutionPoint, PerformanceMetrics } from '../types/cota';

interface ProfileViewProps {
  metrics: PerformanceMetrics;
  evolution: MonthlyEvolutionPoint[];
  privacyMode: boolean;
  onOpenSettings: () => void;
}

export function ProfileView({
  metrics,
  evolution,
  privacyMode,
  onOpenSettings,
}: ProfileViewProps) {
  const yieldRounded = Math.round(metrics.yield_pct);
  const yieldColor =
    metrics.yield_pct > 0
      ? 'text-[#10B981]'
      : metrics.yield_pct < 0
        ? 'text-[#EF4444]'
        : 'text-[var(--cota-ink)]';

  const activeSports = metrics.sport_breakdown.filter((s) => s.total_legs > 0);
  const activeTicketSizes = metrics.ticket_size_breakdown.filter((t) => t.total > 0);

  return (
    <section className="pt-4 space-y-8 pb-8">
      <div className="border-b border-[var(--cota-border)] pb-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs text-[var(--cota-muted)]">Rendimiento</p>
            <p className={`mt-1 text-3xl font-semibold tabular-nums ${yieldColor}`}>
              {formatPercent(metrics.yield_pct)}
            </p>
            <p className="mt-1.5 text-xs text-[var(--cota-muted)]">
              {yieldRounded >= 0
                ? `Por cada 100 jugados, ganas ${yieldRounded} netos`
                : `Por cada 100 jugados, pierdes ${Math.abs(yieldRounded)} netos`}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Configuración"
            className="p-2 text-[var(--cota-ink)] hover:opacity-70 transition-opacity"
          >
            <Settings className="w-5 h-5 stroke-[1.8]" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3 pt-4 border-t border-[var(--cota-border)]">
          <div>
            <p className="text-[11px] text-[var(--cota-muted)]">Balance neto</p>
            <p
              className={`mt-0.5 text-sm font-semibold tabular-nums ${
                metrics.net_profit > 0
                  ? 'text-[#10B981]'
                  : metrics.net_profit < 0
                    ? 'text-[#EF4444]'
                    : 'text-[var(--cota-ink)]'
              }`}
            >
              {formatSignedAmount(metrics.net_profit, privacyMode)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--cota-muted)]">Total jugado</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums">
              {formatAmount(metrics.total_staked, privacyMode)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--cota-muted)]">Ticket promedio</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums">
              {metrics.avg_stake > 0 ? formatAmount(metrics.avg_stake, privacyMode) : '—'}
            </p>
          </div>
        </div>
      </div>

      {metrics.in_play_count > 0 && (
        <div className="border border-[var(--cota-border)] rounded-lg px-4 py-3 flex items-center justify-between text-xs">
          <div>
            <p className="font-medium text-[var(--cota-ink)]">
              En juego ahora ({metrics.in_play_count})
            </p>
            <p className="text-[var(--cota-muted)] mt-0.5">
              Arriesgado: {formatAmount(metrics.in_play_stake, privacyMode)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[var(--cota-muted)]">Retorno potencial</p>
            <p className="font-semibold tabular-nums text-[#10B981] mt-0.5">
              {formatAmount(metrics.in_play_potential, privacyMode)}
            </p>
          </div>
        </div>
      )}

      <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Crecimiento sobre depósitos</span>
          <span
            className={`font-medium tabular-nums ${
              metrics.deposit_growth_pct > 0
                ? 'text-[#10B981]'
                : metrics.deposit_growth_pct < 0
                  ? 'text-[#EF4444]'
                  : 'text-[var(--cota-ink)]'
            }`}
          >
            {formatPercent(metrics.deposit_growth_pct)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Acierto de tickets</span>
          <span className="font-medium tabular-nums">
            {formatPercent(metrics.win_rate_pct)} ({metrics.won_count} /{' '}
            {metrics.won_count + metrics.lost_count})
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Líneas individuales</span>
          <span className="font-medium tabular-nums">
            {formatPercent(metrics.legs_hit_rate_pct)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Cuota promedio (jugada / ganada)</span>
          <span className="font-medium tabular-nums">
            {metrics.avg_played_odds > 0 ? formatOdds(metrics.avg_played_odds) : '—'} /{' '}
            {metrics.avg_won_odds > 0 ? formatOdds(metrics.avg_won_odds) : '—'}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Promedio de líneas ganadas</span>
          <span className="font-medium tabular-nums">
            {metrics.avg_won_legs > 0 ? metrics.avg_won_legs.toFixed(1) : '—'}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">
            Cash Out recuperado ({metrics.cashout_count})
          </span>
          <span className="font-medium tabular-nums">
            {formatAmount(metrics.cashout_recovered, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Tu mejor mercado</span>
          <span className="font-medium text-right">
            {metrics.best_market
              ? `${metrics.best_market.market_type} (${formatPercent(metrics.best_market.hit_rate)} · ${metrics.best_market.total})`
              : '—'}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Tu punto débil</span>
          <span className="font-medium text-right">
            {metrics.weak_market
              ? `${metrics.weak_market.market_type} (${formatPercent(metrics.weak_market.hit_rate)} · ${metrics.weak_market.total})`
              : '—'}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Ganancia con Freebets</span>
          <span className="font-medium tabular-nums text-[#10B981]">
            {formatAmount(metrics.freebet_profit, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Racha actual / mejor</span>
          <span className="font-medium tabular-nums">
            {metrics.current_streak ?? 0} / {metrics.best_streak ?? 0}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Mejor golpe</span>
          <span className="font-medium tabular-nums">
            {metrics.best_hit
              ? `${formatAmount(metrics.best_hit.net_profit, privacyMode)} (x${formatOdds(metrics.best_hit.total_odds)})`
              : '—'}
          </span>
        </li>
      </ul>

      {activeSports.length > 0 && (
        <div>
          <h2 className="text-xs text-[var(--cota-muted)] mb-3">Acierto por deporte</h2>
          <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
            {activeSports.map((sp) => (
              <li key={sp.sport} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span>{sp.label}</span>
                  <span className="tabular-nums font-medium">
                    {formatPercent(sp.hit_rate_pct)}{' '}
                    <span className="text-xs text-[var(--cota-muted)]">
                      ({sp.won_legs}/{sp.total_legs})
                    </span>
                  </span>
                </div>
                <div className="h-1 w-full rounded-full bg-[var(--cota-border)] overflow-hidden">
                  <div
                    className="h-full bg-[#10B981] transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, sp.hit_rate_pct))}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {activeTicketSizes.length > 0 && (
        <div>
          <h2 className="text-xs text-[var(--cota-muted)] mb-3">Por tipo de ticket</h2>
          <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
            {activeTicketSizes.map((row) => (
              <li key={row.bucket} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <span>{row.label}</span>
                  <p className="text-xs text-[var(--cota-muted)] tabular-nums">
                    {row.won}/{row.total} ganados ({formatPercent(row.win_rate_pct)})
                  </p>
                </div>
                <span
                  className={`tabular-nums font-medium ${
                    row.net_profit > 0
                      ? 'text-[#10B981]'
                      : row.net_profit < 0
                        ? 'text-[#EF4444]'
                        : 'text-[var(--cota-ink)]'
                  }`}
                >
                  {formatSignedAmount(row.net_profit, privacyMode)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h2 className="text-xs text-[var(--cota-muted)] mb-3">Donde mejor te va</h2>
        <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
          {metrics.bookmaker_ranking.map((row) => (
            <li key={row.name} className="py-3 flex items-center justify-between text-sm">
              <div>
                <span>{row.name}</span>
                <span className="ml-2 text-xs text-[var(--cota-muted)] tabular-nums">
                  ({row.total_bets})
                </span>
              </div>
              <span
                className={`tabular-nums font-medium ${
                  row.net_profit > 0
                    ? 'text-[#10B981]'
                    : row.net_profit < 0
                      ? 'text-[#EF4444]'
                      : 'text-[var(--cota-ink)]'
                }`}
              >
                {formatSignedAmount(row.net_profit, privacyMode)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {evolution.length > 0 && (
        <div>
          <h2 className="text-xs text-[var(--cota-muted)] mb-3">Evolución mensual</h2>
          <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
            {evolution.map((pt) => (
              <li key={pt.month} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <span>{pt.month}</span>
                  <span className="ml-2 text-xs text-[var(--cota-muted)] tabular-nums">
                    ({pt.total_bets} tickets)
                  </span>
                </div>
                <span
                  className={`tabular-nums font-medium ${
                    pt.net_balance > 0
                      ? 'text-[#10B981]'
                      : pt.net_balance < 0
                        ? 'text-[#EF4444]'
                        : 'text-[var(--cota-ink)]'
                  }`}
                >
                  {formatSignedAmount(pt.net_balance, privacyMode)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
