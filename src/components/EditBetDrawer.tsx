import { Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { calculatePotentialPayout } from '../lib/finance';
import { formatAmount, parseColombianMoneyInput, parseOddsInput } from '../lib/format';
import type { Bet } from '../types/cota';

interface EditBetDrawerProps {
  bet: Bet | null;
  onOpenChange: (open: boolean) => void;
  onSaveEdit: (updated: Bet, stakeDelta: number) => void;
}

export function EditBetDrawer({ bet, onOpenChange, onSaveEdit }: EditBetDrawerProps) {
  const [stake, setStake] = useState('0');
  const [totalOdds, setTotalOdds] = useState('1.00');
  const [legs, setLegs] = useState<Bet['legs']>([]);

  useEffect(() => {
    if (!bet) return;
    setStake(String(bet.stake));
    setTotalOdds(String(bet.total_odds));
    setLegs(bet.legs);
  }, [bet]);

  if (!bet) return null;

  const numericStake = Math.max(0, parseColombianMoneyInput(stake));
  const numericOdds = parseOddsInput(totalOdds);
  const potential = calculatePotentialPayout(numericStake, numericOdds, bet.is_freebet);

  function handleRemoveLeg(legId: string) {
    if (legs.length <= 1) {
      toast.error('Un ticket debe tener al menos 1 selección');
      return;
    }
    setLegs((prev) => prev.filter((l) => l.id !== legId));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!bet) return;
    if (numericStake <= 0) {
      toast.error('Ingresa un monto válido');
      return;
    }
    const stakeDelta = bet.is_freebet ? 0 : numericStake - bet.stake;
    const updated: Bet = {
      ...bet,
      stake: numericStake,
      total_odds: numericOdds,
      potential_payout: potential,
      actual_payout: bet.status === 'won' ? potential : bet.actual_payout,
      legs,
    };
    onSaveEdit(updated, stakeDelta);
    onOpenChange(false);
    toast.success('Ticket actualizado');
  }

  return (
    <Drawer.Root open={Boolean(bet)} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/35 z-50" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 bg-[var(--cota-bg)] rounded-t-3xl max-h-[88dvh] flex flex-col max-w-md mx-auto">
          <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-[var(--cota-border)]" />
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--cota-border)]">
            <Drawer.Title className="text-base font-semibold">Editar ticket</Drawer.Title>
            <button type="button" onClick={() => onOpenChange(false)} aria-label="Cerrar">
              <X className="w-5 h-5 text-[var(--cota-muted)]" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-5 space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Monto jugado</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={stake}
                  onChange={(e) => setStake(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-base tabular-nums bg-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Cuota total</label>
                <input
                  type="number"
                  step="0.01"
                  value={totalOdds}
                  onChange={(e) => setTotalOdds(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--cota-border)] border-t border-b border-[var(--cota-border)]">
              {legs.map((leg) => (
                <div key={leg.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-[var(--cota-muted)] truncate">{leg.match_name}</p>
                    <p className="text-sm font-medium truncate">
                      {leg.player_name ? `${leg.player_name} · ` : ''}
                      {leg.market_type} {leg.operator} {leg.target_value}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveLeg(leg.id)}
                    aria-label="Eliminar selección"
                    className="p-1.5 text-[var(--cota-subtle)] hover:text-[#EF4444]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--cota-muted)]">Retorno estimado</span>
              <span className="font-semibold tabular-nums">{formatAmount(potential)}</span>
            </div>

            <button
              type="submit"
              className="w-full bg-[var(--cota-ink)] text-[var(--cota-bg)] py-3.5 rounded-full text-sm font-medium"
            >
              Guardar cambios
            </button>
          </form>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
