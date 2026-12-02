import { Settings } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { formatAmount, formatOdds, formatPercent, formatSignedAmount } from '../lib/format';
import type { MonthlyEvolutionPoint, PerformanceMetrics, PeriodFilter } from '../types/cota';

interface ProfileViewProps {
  metrics: PerformanceMetrics;
  evolution: MonthlyEvolutionPoint[];
  period: PeriodFilter;
  onChangePeriod: (p: PeriodFilter) => void;
  weeklyNet: number;
  weeklyLossLimit: number;
  onUpdateWeeklyLossLimit: (limit: number) => void;
  privacyMode: boolean;
  onOpenSettings: () => void;
}

const PERIOD_OPTIONS: Array<{ key: PeriodFilter; label: string }> = [
  { key: '7d', label: '7 días' },
  { key: '30d', label: '30 días' },
  { key: 'year', label: 'Año' },
  { key: 'all', label: 'Todo' },
];

export function ProfileView({
  metrics,
  evolution,
  period,
  onChangePeriod,
  weeklyNet,
  weeklyLossLimit,
  onUpdateWeeklyLossLimit,
  privacyMode,
  onOpenSettings,
}: ProfileViewProps) {
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitInput, setLimitInput] = useState(
    weeklyLossLimit > 0 ? String(Math.round(weeklyLossLimit)) : ''
  );

  const yieldRounded = Math.round(metrics.yield_pct);
  const yieldColor =
    metrics.yield_pct > 0
      ? 'text-[#10B981]'
      : metrics.yield_pct < 0
        ? 'text-[#EF4444]'
        : 'text-[var(--cota-ink)]';

  const activeSports = metrics.sport_breakdown.filter((s) => s.total_legs > 0);
  const activeTicketSizes = metrics.ticket_size_breakdown.filter((t) => t.total > 0);

  const weeklyLossUsed = weeklyNet < 0 ? Math.abs(weeklyNet) : 0;
  const limitRatio =
    weeklyLossLimit > 0 ? Math.min(100, (weeklyLossUsed / weeklyLossLimit) * 100) : 0;
  const limitBarColor =
    limitRatio >= 100 ? 'bg-[#EF4444]' : limitRatio >= 75 ? 'bg-amber-500' : 'bg-[#10B981]';

  function handleSaveLimit() {
    const val = limitInput.trim() === '' ? 0 : Number(limitInput);
    if (!Number.isFinite(val) || val < 0) {
      toast.error('Ingresa un monto válido (0 para desactivar)');
      return;
    }
    onUpdateWeeklyLossLimit(Math.round(val));
    setEditingLimit(false);
    toast.success(val > 0 ? 'Tope semanal actualizado' : 'Tope semanal desactivado');
  }

  return (
    <section className="pt-4 space-y-7 pb-8">
      <div className="flex items-center justify-between border-b border-[var(--cota-border)] pb-3">
        <div className="flex items-center gap-4 text-xs">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => onChangePeriod(opt.key)}
              className={
                period === opt.key
                  ? 'font-semibold text-[var(--cota-ink)] underline underline-offset-8 decoration-2'
                  : 'text-[var(--cota-muted)]'
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Configuración"
          className="p-1.5 text-[var(--cota-ink)] hover:opacity-70 transition-opacity"
        >
          <Settings className="w-5 h-5 stroke-[1.8]" />
        </button>
      </div>

      <div className="border-b border-[var(--cota-border)] pb-5">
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

      {/* Weekly stop-loss control */}
      <div className="border border-[var(--cota-border)] rounded-lg px-4 py-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--cota-ink)]">Control semanal de pérdida</span>
          <button
            type="button"
            onClick={() => {
              setLimitInput(weeklyLossLimit > 0 ? String(Math.round(weeklyLossLimit)) : '');
              setEditingLimit((v) => !v);
            }}
            className="text-[var(--cota-muted)] underline underline-offset-4 hover:text-[var(--cota-ink)]"
          >
            {editingLimit ? 'Cerrar' : weeklyLossLimit > 0 ? 'Editar tope' : 'Definir tope'}
          </button>
        </div>

        {weeklyLossLimit > 0 ? (
          <>
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className="text-[var(--cota-muted)]">
                Pérdida esta semana: {formatAmount(weeklyLossUsed, privacyMode)}
              </span>
              <span className="font-medium">
                Tope: {formatAmount(weeklyLossLimit, privacyMode)}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--cota-border)] overflow-hidden">
              <div
                className={`h-full transition-all ${limitBarColor}`}
                style={{ width: `${limitRatio}%` }}
              />
            </div>
            {limitRatio >= 100 && (
              <p className="text-[11px] font-medium text-[#EF4444]">
                Alcanzaste tu tope semanal de pérdida. Recomendado pausar esta semana.
              </p>
            )}
          </>
        ) : (
          <p className="text-xs text-[var(--cota-muted)]">
            Balance semanal actual:{' '}
            <span
              className={`font-semibold tabular-nums ${
                weeklyNet > 0
                  ? 'text-[#10B981]'
                  : weeklyNet < 0
                    ? 'text-[#EF4444]'
                    : 'text-[var(--cota-ink)]'
              }`}
            >
              {formatSignedAmount(weeklyNet, privacyMode)}
            </span>
          </p>
        )}

        {editingLimit && (
          <div className="pt-1 flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              placeholder="Ej: 100000 (0 = sin tope)"
              className="flex-1 bg-[var(--cota-surface)] border border-[var(--cota-border)] rounded px-2.5 py-1.5 text-sm tabular-nums"
            />
            <button
              type="button"
              onClick={handleSaveLimit}
              className="px-3 py-1.5 rounded bg-[var(--cota-ink)] text-[var(--cota-bg)] text-xs font-medium"
            >
              Guardar
            </button>
          </div>
        )}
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
          <span className="text-[var(--cota-muted)]">
            Cash Out recuperado ({metrics.cashout_count})
          </span>
          <span className="font-medium tabular-nums">
            {formatAmount(metrics.cashout_recovered, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Mercado más rentable</span>
          <span className="font-medium text-right tabular-nums">
            {metrics.best_market
              ? `${metrics.best_market.market_type} (${formatPercent(metrics.best_market.net_pct)} · ${metrics.best_market.total})`
              : '—'}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Mercado menos rentable</span>
          <span className="font-medium text-right tabular-nums">
            {metrics.weak_market
              ? `${metrics.weak_market.market_type} (${formatPercent(metrics.weak_market.net_pct)} · ${metrics.weak_market.total})`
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
