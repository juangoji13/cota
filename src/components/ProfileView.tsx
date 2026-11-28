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

  return (
    <section className="pt-4 space-y-8">
      <div className="flex items-start justify-between border-b border-[var(--cota-border)] pb-5">
        <div>
          <p className="text-xs text-[var(--cota-muted)]">Rendimiento</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">
            {formatPercent(metrics.yield_pct)}
          </p>
          <p className="mt-1.5 text-xs text-[var(--cota-muted)]">
            Por cada 100 que juegas, te quedan {yieldRounded} de ganancia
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

      <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Crecimiento sobre depósitos</span>
          <span className="font-medium tabular-nums">
            {formatPercent(metrics.deposit_growth_pct)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Acierto de parlays</span>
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
          <span className="text-[var(--cota-muted)]">Cuota promedio ganada</span>
          <span className="font-medium tabular-nums">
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
          <span className="text-[var(--cota-muted)]">Cash Out recuperado ({metrics.cashout_count})</span>
          <span className="font-medium tabular-nums">
            {formatAmount(metrics.cashout_recovered, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Tu fuerte (NBA vs. Fútbol)</span>
          <span className="font-medium tabular-nums">
            NBA {formatPercent(metrics.nba_hit_rate_pct)} · Fútbol{' '}
            {formatPercent(metrics.football_hit_rate_pct)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Tu mejor mercado</span>
          <span className="font-medium">
            {metrics.best_market
              ? `${metrics.best_market.market_type} (${formatPercent(metrics.best_market.hit_rate)})`
              : '—'}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Tu punto débil</span>
          <span className="font-medium">
            {metrics.weak_market
              ? `${metrics.weak_market.market_type} (${formatPercent(metrics.weak_market.hit_rate)})`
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
          <span className="text-[var(--cota-muted)]">Mejor golpe del año</span>
          <span className="font-medium tabular-nums">
            {metrics.best_hit
              ? `${formatAmount(metrics.best_hit.net_profit, privacyMode)} (x${formatOdds(metrics.best_hit.total_odds)})`
              : '—'}
          </span>
        </li>
      </ul>

      <div>
        <h2 className="text-xs text-[var(--cota-muted)] mb-3">Donde mejor te va</h2>
        <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
          {metrics.bookmaker_ranking.map((row) => (
            <li key={row.name} className="py-3 flex items-center justify-between text-sm">
              <span>{row.name}</span>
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
                <span>{pt.month}</span>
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
