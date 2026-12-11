import { AlertTriangle, ClipboardPaste, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Drawer } from 'vaul';
import { calculatePotentialPayout } from '../lib/finance';
import { formatAmount, formatOdds, parseColombianMoneyInput } from '../lib/format';
import { compressImageToWebP } from '../lib/image-compress';
import {
  deduplicateLegs,
  detectDuplicateTicket,
  type ScannedTicket,
} from '../lib/scanner-schema';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { Bet, BetGroup, Bookmaker } from '../types/cota';

interface ScannerDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookmakers: Bookmaker[];
  existingBets: Bet[];
  onSaveBet: (bet: Bet) => void;
}

export function ScannerDrawer({
  open,
  onOpenChange,
  bookmakers,
  existingBets,
  onSaveBet,
}: ScannerDrawerProps) {
  const [previews, setPreviews] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [draft, setDraft] = useState<ScannedTicket | null>(null);
  const [isDuplicate, setIsDuplicate] = useState(false);

  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0 || scanning) return;
      const selected = Array.from(files).slice(0, 3);
      setScanning(true);

      try {
        const compressed = await Promise.all(selected.map((f) => compressImageToWebP(f, 1080)));
        setPreviews(compressed.map((c) => c.previewUrl));

        const workerUrl = import.meta.env.VITE_WORKER_URL || 'http://localhost:8787';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (isSupabaseConfigured && supabase) {
          const { data: sessionData } = await supabase.auth.getSession();
          if (sessionData.session?.access_token) {
            headers.Authorization = `Bearer ${sessionData.session.access_token}`;
          }
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 35000);
        let res: Response;
        try {
          res = await fetch(`${workerUrl}/api/scan`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              images: compressed.map((c) => ({ mimeType: c.mimeType, base64: c.base64 })),
            }),
            signal: controller.signal,
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw new Error('El escáner tardó demasiado. Intenta de nuevo o anota a mano.');
          }
          throw err;
        } finally {
          clearTimeout(timeoutId);
        }

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          const msg =
            typeof errBody.error === 'string' && !errBody.error.trim().startsWith('[')
              ? errBody.error
              : 'No pudimos leer la captura con claridad. Intenta con otra imagen.';
          throw new Error(msg);
        }

        const data = (await res.json()) as ScannedTicket;
        const dedupedLegs = deduplicateLegs(data.legs);
        const uniqueMatches = new Set(dedupedLegs.map((l) => l.match_name.trim().toLowerCase()));
        const isSingleMatchBB =
          dedupedLegs.length >= 2 &&
          uniqueMatches.size === 1 &&
          dedupedLegs.every((l) => l.is_bet_builder || l.leg_odds <= 1.01);

        const fixStake = (val: number) => {
          if (!Number.isInteger(val) && val > 0 && val < 1000) {
            const dec = val.toString().split('.')[1] ?? '';
            if (dec.length === 3) return Math.round(val * 1000);
          }
          return Math.round(val);
        };

        const cleanDraft: ScannedTicket = {
          ...data,
          stake: fixStake(data.stake),
          actual_payout: fixStake(data.actual_payout),
          legs: isSingleMatchBB
            ? dedupedLegs.map((l) => ({
                ...l,
                is_bet_builder: true,
                group_odds: l.group_odds ?? data.total_odds,
              }))
            : dedupedLegs,
        };
        setDraft(cleanDraft);
        setIsDuplicate(detectDuplicateTicket(cleanDraft, existingBets));
      } catch (err) {
        setPreviews([]);
        setDraft(null);
        toast.error(
          err instanceof Error
            ? err.message
            : 'No se pudo conectar con el escáner IA. Usa "Anotar a mano".'
        );
      } finally {
        setScanning(false);
      }
    },
    [existingBets, scanning]
  );

  useEffect(() => {
    if (!open || draft || scanning) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        handleFiles(imageFiles);
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [open, draft, scanning, handleFiles]);

  async function handlePasteFromClipboard() {
    if (scanning) return;
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      toast.error('Mantén presionado el campo o usa Ctrl+V para pegar la imagen');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      const imageFiles: File[] = [];
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          imageFiles.push(
            new File([blob], `captura-${Date.now()}.${ext}`, { type: imageType })
          );
        }
      }
      if (imageFiles.length === 0) {
        toast.error('No hay ninguna imagen copiada en el portapapeles');
        return;
      }
      await handleFiles(imageFiles);
    } catch {
      toast.error('Permite pegar o copia primero una captura de pantalla');
    }
  }

  function handleConfirmSave() {
    if (!draft) return;
    if (draft.stake <= 0) {
      toast.error('Ingresa un monto jugado válido');
      return;
    }
    if (draft.legs.length === 0) {
      toast.error('El ticket debe tener al menos una selección');
      return;
    }
    const bookmaker = bookmakers.find((b) => b.name === draft.bookmaker) ?? bookmakers[0];
    if (!bookmaker) {
      toast.error('No se encontraron casas de apuestas activas. Recarga la app.');
      return;
    }
    const betId = `bet-${Date.now()}`;
    const potential = calculatePotentialPayout(draft.stake, draft.total_odds, draft.is_freebet);

    const groupMap = new Map<string, BetGroup>();
    const mappedLegs = draft.legs.map((l, idx) => {
      let groupId: string | null = null;
      if (l.is_bet_builder) {
        const key = l.match_name.trim().toLowerCase();
        let grp = groupMap.get(key);
        if (!grp) {
          grp = {
            id: `${betId}-grp-${groupMap.size}`,
            bet_id: betId,
            is_bet_builder: true,
            group_odds: l.group_odds ?? draft.total_odds,
            match_name: l.match_name,
          };
          groupMap.set(key, grp);
        }
        groupId = grp.id;
      }
      return {
        id: `${betId}-leg-${idx}`,
        bet_id: betId,
        group_id: groupId,
        sport: l.sport,
        league: l.league,
        match_name: l.match_name,
        player_name: l.player_name ?? null,
        market_type: l.market_type,
        operator: l.operator,
        target_value: l.target_value,
        current_value: l.status === 'won' ? l.target_value : 0,
        leg_odds: l.leg_odds,
        status: l.status,
      };
    });

    const newBet: Bet = {
      id: betId,
      bookmaker_id: bookmaker.id,
      bookmaker_name: bookmaker.name,
      status: draft.status,
      is_freebet: draft.is_freebet,
      stake: draft.stake,
      total_odds: draft.total_odds,
      potential_payout: potential,
      actual_payout: draft.status === 'won' ? potential : draft.actual_payout,
      share_token: crypto.randomUUID(),
      is_shared: false,
      placed_at: draft.placed_at ?? new Date().toISOString(),
      settled_at:
        draft.status === 'won' || draft.status === 'lost' || draft.status === 'cashout'
          ? draft.settled_at ?? new Date().toISOString()
          : null,
      groups: Array.from(groupMap.values()),
      legs: mappedLegs,
    };

    onSaveBet(newBet);
    setDraft(null);
    setPreviews([]);
    onOpenChange(false);
    toast.success('Ticket guardado');
  }

  function handleDrawerOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setDraft(null);
      setPreviews([]);
      setIsDuplicate(false);
    }
    onOpenChange(nextOpen);
  }

  return (
    <Drawer.Root open={open} onOpenChange={handleDrawerOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/35 z-50" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 bg-[var(--cota-bg)] rounded-t-3xl max-h-[88dvh] w-full overflow-x-hidden flex flex-col max-w-md mx-auto">
          <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-[var(--cota-border)]" />
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--cota-border)]">
            <Drawer.Title className="text-base font-semibold">
              {draft ? 'Revisar y guardar' : 'Subir capturas'}
            </Drawer.Title>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Cerrar"
              className="p-1 text-[var(--cota-muted)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="overflow-y-auto px-5 py-5 space-y-5">
            {!draft ? (
              <div className="space-y-3">
                <label className="flex flex-col items-center justify-center border border-dashed border-[var(--cota-border)] rounded-2xl py-10 px-6 cursor-pointer hover:border-[var(--cota-ink)] transition-colors">
                  <Upload className="w-6 h-6 text-[var(--cota-ink)]" />
                  <span className="mt-3 text-sm font-medium">
                    {scanning ? 'Analizando capturas...' : 'Selecciona 1 a 3 capturas'}
                  </span>
                  <span className="mt-1 text-xs text-[var(--cota-muted)]">
                    BetPlay, RushBet o Betano
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handleFiles(e.target.files)}
                  />
                </label>

                <button
                  type="button"
                  disabled={scanning}
                  onClick={handlePasteFromClipboard}
                  className="w-full py-3.5 px-4 rounded-2xl bg-[var(--cota-surface)] border border-[var(--cota-border)] text-sm font-medium inline-flex items-center justify-center gap-2 hover:border-[var(--cota-ink)] transition-colors disabled:opacity-50"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  <span>{scanning ? 'Procesando...' : 'Pegar captura copiada'}</span>
                </button>
              </div>
            ) : (
              <>
                {isDuplicate && (
                  <div className="flex items-center gap-2.5 text-xs text-[#EF4444] border-b border-[var(--cota-border)] pb-3">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Posible ticket duplicado detectado en tu historial.</span>
                  </div>
                )}

                {previews.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {previews.map((src, i) => (
                      <img
                        key={i}
                        src={src}
                        alt={`Captura ${i + 1}`}
                        className="h-16 w-12 object-cover rounded border border-[var(--cota-border)]"
                      />
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[var(--cota-muted)] mb-1">Casa</label>
                    <select
                      value={draft.bookmaker}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          bookmaker: e.target.value as ScannedTicket['bookmaker'],
                        })
                      }
                      className="w-full border-b border-[var(--cota-border)] py-2 text-sm bg-transparent outline-none"
                    >
                      <option value="BetPlay">BetPlay</option>
                      <option value="RushBet">RushBet</option>
                      <option value="Betano">Betano</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--cota-muted)] mb-1">Estado</label>
                    <select
                      value={draft.status}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          status: e.target.value as ScannedTicket['status'],
                        })
                      }
                      className="w-full border-b border-[var(--cota-border)] py-2 text-sm bg-transparent outline-none"
                    >
                      <option value="pending">Pendiente</option>
                      <option value="live">En juego</option>
                      <option value="won">Ya ganado</option>
                      <option value="lost">Ya perdido</option>
                      <option value="cashout">Cash Out</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[var(--cota-muted)] mb-1">Monto jugado</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={draft.stake > 0 ? formatAmount(draft.stake) : ''}
                      onChange={(e) =>
                        setDraft({ ...draft, stake: parseColombianMoneyInput(e.target.value) })
                      }
                      className="w-full border-b border-[var(--cota-border)] py-2 text-base tabular-nums bg-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--cota-muted)] mb-1">Cuota total</label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.total_odds}
                      onChange={(e) =>
                        setDraft({ ...draft, total_odds: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="w-full border-b border-[var(--cota-border)] py-2 text-base tabular-nums bg-transparent outline-none"
                    />
                  </div>
                </div>

                {draft.status === 'cashout' && (
                  <div>
                    <label className="block text-xs text-[var(--cota-muted)] mb-1">
                      Monto recibido (Cash Out)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={draft.actual_payout > 0 ? formatAmount(draft.actual_payout) : ''}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          actual_payout: parseColombianMoneyInput(e.target.value),
                        })
                      }
                      className="w-full border-b border-[var(--cota-border)] py-2 text-base tabular-nums bg-transparent outline-none"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between py-2 border-b border-[var(--cota-border)] text-sm">
                  <span>Apuesta gratis (Freebet)</span>
                  <input
                    type="checkbox"
                    checked={draft.is_freebet}
                    onChange={(e) => setDraft({ ...draft, is_freebet: e.target.checked })}
                    className="accent-[#111111] w-4 h-4"
                  />
                </label>

                <div className="divide-y divide-[var(--cota-border)]">
                  {draft.legs.map((leg, idx) => (
                    <div key={idx} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-[var(--cota-muted)] truncate">
                          {leg.league} · {leg.match_name}
                          {leg.is_bet_builder ? ' · Bet Builder' : ''}
                        </p>
                        <p className="text-sm font-medium truncate">
                          {leg.player_name ? `${leg.player_name} · ` : ''}
                          {leg.market_type} {leg.operator} {leg.target_value}
                        </p>
                      </div>
                      <span className="text-sm tabular-nums shrink-0 text-[var(--cota-muted)]">
                        {leg.is_bet_builder && leg.leg_odds <= 1.01 ? 'BB' : formatOdds(leg.leg_odds)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2 text-sm">
                  <span className="text-[var(--cota-muted)]">Retorno estimado</span>
                  <span className="font-semibold tabular-nums">
                    {formatAmount(
                      calculatePotentialPayout(draft.stake, draft.total_odds, draft.is_freebet)
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmSave}
                  className="w-full bg-[#111111] text-white py-3.5 rounded-full text-sm font-medium"
                >
                  Guardar ticket
                </button>
              </>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
