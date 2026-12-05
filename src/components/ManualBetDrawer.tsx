import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { calculatePotentialPayout } from '../lib/finance';
import { formatAmount, parseColombianMoneyInput, parseOddsInput } from '../lib/format';
import type { Bet, Bookmaker, SportType } from '../types/cota';

interface ManualBetDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookmakers: Bookmaker[];
  onSaveBet: (bet: Bet) => void;
}

export function ManualBetDrawer({
  open,
  onOpenChange,
  bookmakers,
  onSaveBet,
}: ManualBetDrawerProps) {
  const [bookmakerId, setBookmakerId] = useState(bookmakers[0]?.id ?? '');
  const [sport, setSport] = useState<SportType>('nba');
  const [matchName, setMatchName] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [marketType, setMarketType] = useState('Puntos');
  const [targetValue, setTargetValue] = useState('25');
  const [stake, setStake] = useState('50000');
  const [odds, setOdds] = useState('1.90');
  const [isFreebet, setIsFreebet] = useState(false);

  useEffect(() => {
    if (!open || bookmakers.length === 0) return;
    if (!bookmakers.some((b) => b.id === bookmakerId)) {
      setBookmakerId(bookmakers[0].id);
    }
  }, [open, bookmakers, bookmakerId]);

  const numericStake = parseColombianMoneyInput(stake);
  const numericOdds = parseOddsInput(odds);
  const potential = calculatePotentialPayout(numericStake, numericOdds, isFreebet);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!matchName.trim()) {
      toast.error('Ingresa el partido');
      return;
    }
    const targetNum = Number(targetValue);
    if (!Number.isFinite(targetNum) || targetNum <= 0) {
      toast.error('Ingresa una línea válida');
      return;
    }
    if (!Number.isFinite(numericStake) || numericStake <= 0) {
      toast.error('Ingresa un monto válido');
      return;
    }
    if (!Number.isFinite(numericOdds) || numericOdds < 1) {
      toast.error('La cuota debe ser mayor o igual a 1.00');
      return;
    }
    const bk = bookmakers.find((b) => b.id === bookmakerId) ?? bookmakers[0];
    if (!bk) {
      toast.error('No hay casas de apuestas disponibles');
      return;
    }
    const betId = `bet-${Date.now()}`;
    const bet: Bet = {
      id: betId,
      bookmaker_id: bk.id,
      bookmaker_name: bk.name,
      status: 'pending',
      is_freebet: isFreebet,
      stake: numericStake,
      total_odds: numericOdds,
      potential_payout: potential,
      actual_payout: 0,
      share_token: crypto.randomUUID(),
      is_shared: false,
      placed_at: new Date().toISOString(),
      legs: [
        {
          id: `${betId}-leg-1`,
          bet_id: betId,
          sport,
          league: sport === 'nba' ? 'NBA' : sport === 'baseball' ? 'MLB' : 'Fútbol',
          match_name: matchName.trim(),
          player_name: playerName.trim() || null,
          market_type: marketType,
          operator: '>=',
          target_value: Number(targetValue) || 1,
          current_value: 0,
          leg_odds: numericOdds,
          status: 'pending',
        },
      ],
    };

    onSaveBet(bet);
    onOpenChange(false);
    setMatchName('');
    setPlayerName('');
    toast.success('Ticket anotado');
  }

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/35 z-50" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 bg-[var(--cota-bg)] rounded-t-3xl max-h-[88dvh] flex flex-col max-w-md mx-auto">
          <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-[var(--cota-border)]" />
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--cota-border)]">
            <Drawer.Title className="text-base font-semibold">Anotar a mano</Drawer.Title>
            <button type="button" onClick={() => onOpenChange(false)} aria-label="Cerrar">
              <X className="w-5 h-5 text-[var(--cota-muted)]" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-5 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Casa</label>
                <select
                  value={bookmakerId}
                  onChange={(e) => setBookmakerId(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm bg-transparent outline-none"
                >
                  {bookmakers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Deporte</label>
                <select
                  value={sport}
                  onChange={(e) => setSport(e.target.value as SportType)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm bg-transparent outline-none"
                >
                  <option value="nba">NBA</option>
                  <option value="football">Fútbol</option>
                  <option value="baseball">Béisbol (MLB)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[var(--cota-muted)] mb-1">Partido</label>
              <input
                type="text"
                value={matchName}
                onChange={(e) => setMatchName(e.target.value)}
                placeholder="Lakers vs. Mavericks"
                className="w-full border-b border-[var(--cota-border)] py-2 text-sm outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Jugador (opcional)</label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Luka Doncic"
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Mercado</label>
                <input
                  type="text"
                  value={marketType}
                  onChange={(e) => setMarketType(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Línea</label>
                <input
                  type="number"
                  step="0.5"
                  value={targetValue}
                  onChange={(e) => setTargetValue(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Monto</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={stake}
                  onChange={(e) => setStake(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-base tabular-nums bg-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--cota-muted)] mb-1">Cuota</label>
                <input
                  type="number"
                  step="0.01"
                  value={odds}
                  onChange={(e) => setOdds(e.target.value)}
                  className="w-full border-b border-[var(--cota-border)] py-2 text-sm tabular-nums outline-none"
                />
              </div>
            </div>

            <label className="flex items-center justify-between py-2 border-b border-[var(--cota-border)] text-sm">
              <span>Apuesta gratis (Freebet)</span>
              <input
                type="checkbox"
                checked={isFreebet}
                onChange={(e) => setIsFreebet(e.target.checked)}
                className="accent-[#111111] w-4 h-4"
              />
            </label>

            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--cota-muted)]">Retorno potencial</span>
              <span className="font-semibold tabular-nums">{formatAmount(potential)}</span>
            </div>

            <button
              type="submit"
              className="w-full bg-[var(--cota-ink)] text-[var(--cota-bg)] py-3.5 rounded-full text-sm font-medium"
            >
              Guardar ticket
            </button>
          </form>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
