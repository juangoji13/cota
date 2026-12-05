import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { formatAmount, parseColombianMoneyInput } from '../lib/format';
import type { Bookmaker } from '../types/cota';

interface MoveMoneyDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookmakers: Bookmaker[];
  privacyMode: boolean;
  onMoveMoney: (bookmakerId: string, type: 'deposit' | 'withdrawal', amount: number) => void;
}

export function MoveMoneyDrawer({
  open,
  onOpenChange,
  bookmakers,
  privacyMode,
  onMoveMoney,
}: MoveMoneyDrawerProps) {
  const [bookmakerId, setBookmakerId] = useState(bookmakers[0]?.id ?? '');
  const [type, setType] = useState<'deposit' | 'withdrawal'>('withdrawal');
  const [amount, setAmount] = useState('100000');

  useEffect(() => {
    if (!open || bookmakers.length === 0) return;
    const stillValid = bookmakers.some((b) => b.id === bookmakerId);
    if (!stillValid) {
      const withBalance = bookmakers.find((b) => b.is_active && b.current_balance > 0);
      setBookmakerId((withBalance ?? bookmakers[0]).id);
    }
  }, [open, bookmakers, bookmakerId]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const targetBookmaker = bookmakers.find((b) => b.id === bookmakerId) ?? bookmakers[0];
    if (!targetBookmaker) {
      toast.error('No hay casas de apuestas disponibles');
      return;
    }

    const num = parseColombianMoneyInput(amount);
    if (!Number.isFinite(num) || num <= 0) {
      toast.error('Ingresa un monto válido');
      return;
    }
    if (type === 'withdrawal' && num > targetBookmaker.current_balance) {
      toast.error('Saldo insuficiente en esta casa');
      return;
    }
    onMoveMoney(targetBookmaker.id, type, num);
    onOpenChange(false);
    toast.success(type === 'deposit' ? 'Depósito registrado' : 'Retiro registrado');
  }

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/35 z-50" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 bg-[var(--cota-bg)] text-[var(--cota-ink)] rounded-t-3xl max-w-md mx-auto">
          <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-[var(--cota-border)]" />
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--cota-border)]">
            <Drawer.Title className="text-base font-semibold">Mover dinero</Drawer.Title>
            <button type="button" onClick={() => onOpenChange(false)} aria-label="Cerrar">
              <X className="w-5 h-5 text-[var(--cota-muted)]" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="px-5 py-5 space-y-5">
            <div className="flex gap-6 border-b border-[var(--cota-border)] pb-3 text-sm">
              <button
                type="button"
                onClick={() => setType('deposit')}
                className={type === 'deposit' ? 'font-semibold text-[var(--cota-ink)]' : 'text-[var(--cota-subtle)]'}
              >
                Depósito
              </button>
              <button
                type="button"
                onClick={() => setType('withdrawal')}
                className={type === 'withdrawal' ? 'font-semibold text-[var(--cota-ink)]' : 'text-[var(--cota-subtle)]'}
              >
                Retiro
              </button>
            </div>

            <div>
              <label className="block text-xs text-[var(--cota-muted)] mb-1">Casa</label>
              <select
                value={bookmakerId}
                onChange={(e) => setBookmakerId(e.target.value)}
                className="w-full border-b border-[var(--cota-border)] py-2 text-base bg-transparent outline-none"
              >
                {bookmakers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatAmount(b.current_balance, privacyMode)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[var(--cota-muted)] mb-1">Monto</label>
              <input
                type="text"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full border-b border-[var(--cota-border)] py-2 text-lg font-semibold tabular-nums bg-transparent outline-none"
              />
            </div>

            <button
              type="submit"
              className="w-full bg-[var(--cota-ink)] text-[var(--cota-bg)] py-3.5 rounded-full text-sm font-medium"
            >
              Confirmar movimiento
            </button>
          </form>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
