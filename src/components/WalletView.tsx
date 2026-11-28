import NumberFlow from '@number-flow/react';
import { useGesture } from '@use-gesture/react';
import { useRef } from 'react';
import { formatAmount, formatSignedAmount } from '../lib/format';
import type { WalletSummary } from '../types/cota';

interface WalletViewProps {
  summary: WalletSummary;
  privacyMode: boolean;
  onTogglePrivacy: () => void;
  onOpenMoveMoney: () => void;
}

export function WalletView({
  summary,
  privacyMode,
  onTogglePrivacy,
  onOpenMoveMoney,
}: WalletViewProps) {
  const holdTimer = useRef<number | null>(null);

  const bindBalanceGestures = useGesture({
    onPointerDown: () => {
      holdTimer.current = window.setTimeout(() => {
        onTogglePrivacy();
      }, 450);
    },
    onPointerUp: () => {
      if (holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
    },
    onPointerCancel: () => {
      if (holdTimer.current) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
    },
  });

  return (
    <section className="pt-4 space-y-8">
      <div
        {...bindBalanceGestures()}
        onDoubleClick={onTogglePrivacy}
        className="border-b border-[var(--cota-border)] pb-6 select-none cursor-pointer"
        title="Doble toque o mantener presionado para ocultar"
      >
        <p className="text-xs text-[var(--cota-muted)]">Saldo disponible</p>
        <div className="mt-1.5 text-4xl font-semibold tabular-nums tracking-tight">
          {privacyMode ? (
            <span>••••••</span>
          ) : (
            <NumberFlow value={Math.round(summary.available_balance)} locales="es-CO" />
          )}
        </div>
        <div className="mt-4 flex items-center justify-between text-xs text-[var(--cota-muted)]">
          <span>Balance del año</span>
          <span
            className={`font-semibold tabular-nums ${
              summary.year_balance > 0
                ? 'text-[#10B981]'
                : summary.year_balance < 0
                  ? 'text-[#EF4444]'
                  : 'text-[var(--cota-ink)]'
            }`}
          >
            {formatSignedAmount(summary.year_balance, privacyMode)}
          </span>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-medium text-[var(--cota-muted)]">Saldo por casa</h2>
          <button
            type="button"
            onClick={onOpenMoveMoney}
            className="text-xs font-medium text-[var(--cota-ink)] underline underline-offset-4"
          >
            Mover dinero
          </button>
        </div>
        <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
          {summary.by_bookmaker
            .filter((b) => b.is_active)
            .map((bk) => (
              <li key={bk.id} className="py-3.5 flex items-center justify-between text-sm">
                <span className="font-medium">{bk.name}</span>
                <span className="tabular-nums font-semibold">
                  {formatAmount(bk.current_balance, privacyMode)}
                </span>
              </li>
            ))}
        </ul>
      </div>

      <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Depósitos desde enero</span>
          <span className="tabular-nums font-medium">
            {formatAmount(summary.deposits, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Retiros desde enero</span>
          <span className="tabular-nums font-medium">
            {formatAmount(summary.withdrawals, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Flujo neto en juego</span>
          <span
            className={`tabular-nums font-semibold ${
              summary.net_in_play > 0
                ? 'text-[#10B981]'
                : summary.net_in_play < 0
                  ? 'text-[#EF4444]'
                  : 'text-[var(--cota-ink)]'
            }`}
          >
            {formatSignedAmount(summary.net_in_play, privacyMode)}
          </span>
        </li>
      </ul>
    </section>
  );
}
