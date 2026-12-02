import NumberFlow from '@number-flow/react';
import { useGesture } from '@use-gesture/react';
import { Pencil } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { formatAmount, formatSignedAmount } from '../lib/format';
import type { WalletSummary, WalletTransaction, WalletTxType } from '../types/cota';

interface WalletViewProps {
  summary: WalletSummary;
  transactions: WalletTransaction[];
  privacyMode: boolean;
  onTogglePrivacy: () => void;
  onOpenMoveMoney: () => void;
  onAdjustBalance: (bookmakerId: string, targetBalance: number) => void;
}

const TX_LABELS: Record<WalletTxType, string> = {
  deposit: 'Depósito',
  withdrawal: 'Retiro',
  stake: 'Apuesta',
  payout: 'Pago ganado',
  cashout: 'Cash Out',
  void_refund: 'Reembolso nulo',
};

function formatTxDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WalletView({
  summary,
  transactions,
  privacyMode,
  onTogglePrivacy,
  onOpenMoveMoney,
  onAdjustBalance,
}: WalletViewProps) {
  const holdTimer = useRef<number | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [adjustInput, setAdjustInput] = useState('');
  const [showAllTx, setShowAllTx] = useState(false);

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

  function startAdjust(id: string, currentBalance: number) {
    setAdjustingId(id);
    setAdjustInput(String(Math.round(currentBalance)));
  }

  function confirmAdjust(id: string) {
    const val = Number(adjustInput);
    if (!Number.isFinite(val) || val < 0) {
      toast.error('Ingresa un saldo válido (0 o mayor)');
      return;
    }
    onAdjustBalance(id, val);
    setAdjustingId(null);
  }

  const visibleTransactions = showAllTx ? transactions.slice(0, 40) : transactions.slice(0, 10);

  return (
    <section className="pt-4 space-y-8 pb-8">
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
            Registrar retiro / depósito
          </button>
        </div>
        <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
          {summary.by_bookmaker
            .filter((b) => b.is_active)
            .map((bk) => {
              const isAdjusting = adjustingId === bk.id;
              return (
                <li key={bk.id} className="py-3.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{bk.name}</span>
                    <div className="flex items-center gap-2.5">
                      <span className="tabular-nums font-semibold">
                        {formatAmount(bk.current_balance, privacyMode)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          isAdjusting
                            ? setAdjustingId(null)
                            : startAdjust(bk.id, bk.current_balance)
                        }
                        aria-label={`Ajustar saldo de ${bk.name}`}
                        className="p-1 text-[var(--cota-subtle)] hover:text-[var(--cota-ink)] transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {isAdjusting && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={adjustInput}
                        onChange={(e) => setAdjustInput(e.target.value)}
                        placeholder="Saldo real en la casa"
                        className="flex-1 bg-[var(--cota-surface)] border border-[var(--cota-border)] rounded px-2.5 py-1.5 text-sm tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => confirmAdjust(bk.id)}
                        className="px-3 py-1.5 rounded bg-[var(--cota-ink)] text-[var(--cota-bg)] text-xs font-medium"
                      >
                        Ajustar
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjustingId(null)}
                        className="px-2 py-1.5 text-xs text-[var(--cota-muted)]"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
        </ul>
      </div>

      <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Depósitos del año</span>
          <span className="tabular-nums font-medium">
            {formatAmount(summary.deposits, privacyMode)}
          </span>
        </li>
        <li className="py-3.5 flex items-center justify-between text-sm">
          <span className="text-[var(--cota-muted)]">Retiros del año</span>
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

      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-medium text-[var(--cota-muted)]">Movimientos recientes</h2>
          {transactions.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllTx((v) => !v)}
              className="text-xs text-[var(--cota-ink)] underline underline-offset-4"
            >
              {showAllTx ? 'Ver menos' : `Ver más (${Math.min(transactions.length, 40)})`}
            </button>
          )}
        </div>
        {visibleTransactions.length === 0 ? (
          <p className="text-xs text-[var(--cota-muted)] py-4 border-t border-b border-[var(--cota-border)]">
            Sin movimientos registrados aún.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
            {visibleTransactions.map((tx) => {
              const isCredit =
                tx.type === 'deposit' ||
                tx.type === 'payout' ||
                tx.type === 'cashout' ||
                tx.type === 'void_refund';
              const signed = isCredit ? tx.amount : -Math.abs(tx.amount);
              return (
                <li key={tx.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium">{TX_LABELS[tx.type] ?? tx.type}</p>
                    <p className="text-xs text-[var(--cota-muted)]">
                      {tx.bookmaker_name ?? 'Casa'}
                      {tx.created_at ? ` · ${formatTxDate(tx.created_at)}` : ''}
                    </p>
                  </div>
                  <span
                    className={`tabular-nums font-medium ${
                      tx.type === 'deposit' || tx.type === 'payout' || tx.type === 'cashout'
                        ? 'text-[#10B981]'
                        : tx.type === 'withdrawal'
                          ? 'text-[#EF4444]'
                          : 'text-[var(--cota-ink)]'
                    }`}
                  >
                    {formatSignedAmount(signed, privacyMode)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
