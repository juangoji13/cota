import { z } from 'zod';

const normalizeBookmaker = (val: unknown) => {
  if (typeof val !== 'string') return val;
  const low = val.trim().toLowerCase();
  if (low.includes('betplay')) return 'BetPlay';
  if (low.includes('rushbet')) return 'RushBet';
  if (low.includes('betano')) return 'Betano';
  return val;
};

const normalizeSport = (val: unknown) => {
  if (typeof val !== 'string') return val;
  const low = val.trim().toLowerCase();
  if (low.includes('nba') || low.includes('baloncesto') || low.includes('basket')) return 'nba';
  if (low.includes('fut') || low.includes('foot') || low.includes('soccer')) return 'football';
  if (low.includes('base') || low.includes('beis') || low.includes('béis') || low.includes('mlb'))
    return 'baseball';
  return val;
};

const nullableNumber = (fallback: number) =>
  z.preprocess((v) => (v === null || v === undefined || v === '' ? fallback : Number(v)), z.number());

export const ScannedLegSchema = z.object({
  sport: z.preprocess(normalizeSport, z.enum(['nba', 'football', 'baseball'])),
  league: z.string().min(1).default('NBA'),
  match_name: z.string().min(1),
  player_name: z.string().nullable().optional(),
  market_type: z.string().min(1),
  operator: z.enum(['>=', '<=', '=']).default('>='),
  target_value: nullableNumber(1),
  leg_odds: z.preprocess((v) => Math.max(1, Number(v) || 1), z.number().min(1)),
  status: z.enum(['pending', 'live', 'won', 'lost', 'void']).default('pending'),
  is_bet_builder: z.preprocess((v) => Boolean(v), z.boolean()).default(false),
  group_odds: z.preprocess(
    (v) => (v === null || v === undefined ? undefined : Math.max(1, Number(v) || 1)),
    z.number().min(1).optional()
  ),
});

export const ScannedTicketSchema = z.object({
  bookmaker: z.preprocess(normalizeBookmaker, z.enum(['BetPlay', 'RushBet', 'Betano'])),
  status: z.enum(['pending', 'live', 'won', 'lost', 'cashout', 'void']).default('pending'),
  is_freebet: z.preprocess((v) => Boolean(v), z.boolean()).default(false),
  stake: z.preprocess((v) => Math.max(0, Number(v) || 0), z.number().nonnegative()),
  total_odds: z.preprocess((v) => Math.max(1, Number(v) || 1), z.number().min(1)),
  actual_payout: z.preprocess(
    (v) => (v === null || v === undefined ? 0 : Math.max(0, Number(v) || 0)),
    z.number().nonnegative()
  ).default(0),
  placed_at: z.string().nullable().optional(),
  settled_at: z.string().nullable().optional(),
  legs: z.array(ScannedLegSchema).min(1),
});

export const ScanRequestSchema = z.object({
  images: z
    .array(
      z.object({
        mimeType: z.enum(['image/webp', 'image/jpeg', 'image/png']),
        base64: z.string().min(10),
      })
    )
    .min(1)
    .max(3),
});

export type ScannedLeg = z.infer<typeof ScannedLegSchema>;
export type ScannedTicket = z.infer<typeof ScannedTicketSchema>;

/**
 * Deduplicates overlapping legs from scrolled multi-image captures.
 */
export function deduplicateLegs(legs: ScannedLeg[]): ScannedLeg[] {
  const seen = new Set<string>();
  const result: ScannedLeg[] = [];
  for (const leg of legs) {
    const key = [
      leg.match_name.trim().toLowerCase(),
      (leg.player_name ?? '').trim().toLowerCase(),
      leg.market_type.trim().toLowerCase(),
      leg.operator,
      leg.target_value,
    ].join('|');
    if (!seen.has(key)) {
      seen.add(key);
      result.push(leg);
    }
  }
  return result;
}

/**
 * Checks whether a scanned ticket closely matches an existing ticket (duplicate alert).
 */
export function detectDuplicateTicket(
  candidate: ScannedTicket,
  existing: Array<{
    bookmaker_name?: string;
    stake: number;
    total_odds: number;
    legs: Array<{ match_name: string; market_type: string; target_value: number }>;
  }>
): boolean {
  const candidateKeys = candidate.legs
    .map((l) => `${l.match_name.trim().toLowerCase()}|${l.market_type.trim().toLowerCase()}|${l.target_value}`)
    .sort();

  return existing.some((bet) => {
    const sameBookmaker = (bet.bookmaker_name ?? '').toLowerCase() === candidate.bookmaker.toLowerCase();
    const sameStake = Math.abs(bet.stake - candidate.stake) < 1;
    const sameOdds = Math.abs(bet.total_odds - candidate.total_odds) < 0.02;
    const sameLegsCount = bet.legs.length === candidate.legs.length;
    if (!sameBookmaker || !sameStake || !sameOdds || !sameLegsCount) return false;

    const existingKeys = bet.legs
      .map((l) => `${l.match_name.trim().toLowerCase()}|${l.market_type.trim().toLowerCase()}|${l.target_value}`)
      .sort();
    return candidateKeys.every((k, idx) => k === existingKeys[idx]);
  });
}
