import { z } from 'zod';

export const NbaPlayerStatsSchema = z.object({
  name: z.string(),
  statistics: z.object({
    points: z.number().default(0),
    reboundsTotal: z.number().default(0),
    assists: z.number().default(0),
    threePointersMade: z.number().default(0),
  }),
});

export const NbaBoxscoreSchema = z.object({
  game: z.object({
    gameId: z.string(),
    gameStatus: z.number(), // 1=scheduled, 2=live, 3=final
    homeTeam: z.object({
      teamName: z.string(),
      score: z.number().default(0),
      players: z.array(NbaPlayerStatsSchema).default([]),
    }),
    awayTeam: z.object({
      teamName: z.string(),
      score: z.number().default(0),
      players: z.array(NbaPlayerStatsSchema).default([]),
    }),
  }),
});

export const FootballSummarySchema = z.object({
  header: z.object({
    id: z.string(),
    competitions: z.array(
      z.object({
        status: z.object({
          type: z.object({
            state: z.enum(['pre', 'in', 'post']),
          }),
        }),
        competitors: z.array(
          z.object({
            homeAway: z.enum(['home', 'away']),
            score: z.string().default('0'),
            team: z.object({ displayName: z.string() }),
          })
        ),
      })
    ),
  }),
  boxscore: z
    .object({
      teams: z
        .array(
          z.object({
            statistics: z
              .array(
                z.object({
                  name: z.string(),
                  displayValue: z.string().default('0'),
                })
              )
              .default([]),
          })
        )
        .default([]),
    })
    .optional(),
});

export type NbaBoxscore = z.infer<typeof NbaBoxscoreSchema>;
export type FootballSummary = z.infer<typeof FootballSummarySchema>;

export const FOOTBALL_LEAGUE_SLUGS: Record<string, string> = {
  'Premier League': 'eng.1',
  LaLiga: 'esp.1',
  'Serie A': 'ita.1',
  Bundesliga: 'ger.1',
  'Ligue 1': 'fra.1',
  'Primeira Liga': 'por.1',
};

export interface LiveLegInput {
  id: string;
  bet_id: string;
  sport: 'nba' | 'football';
  league: string;
  match_external_id?: string | null;
  player_name?: string | null;
  market_type: string;
  operator: '>=' | '<=' | '=';
  target_value: number;
  current_value: number;
  status: 'pending' | 'live' | 'won' | 'lost' | 'void';
}

export interface LiveCacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const MAX_CACHE_ENTRIES = 200;
const memoryCache = new Map<string, LiveCacheEntry<unknown>>();

export function clearLiveCache() {
  memoryCache.clear();
}

export function getLiveCacheSize(): number {
  return memoryCache.size;
}

export async function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 35_000
): Promise<T> {
  const now = Date.now();
  const existing = memoryCache.get(key) as LiveCacheEntry<T> | undefined;
  if (existing && now - existing.fetchedAt < ttlMs) {
    return existing.data;
  }

  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    for (const [k, entry] of memoryCache.entries()) {
      if (now - entry.fetchedAt >= ttlMs) {
        memoryCache.delete(k);
      }
    }
    if (memoryCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey) memoryCache.delete(oldestKey);
    }
  }

  const data = await fetcher();
  memoryCache.set(key, { data, fetchedAt: now });
  return data;
}

export function normalizePlayerName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(jr|sr|ii|iii|iv)\.?$/i, '')
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function matchPlayer(candidate: string, target: string): boolean {
  const a = normalizePlayerName(candidate);
  const b = normalizePlayerName(target);
  if (!a || !b) return false;
  if (a === b) return true;

  const partsA = a.split(' ');
  const partsB = b.split(' ');
  const lastA = partsA[partsA.length - 1];
  const lastB = partsB[partsB.length - 1];
  return lastA === lastB && partsA[0]?.[0] === partsB[0]?.[0];
}

export function extractNbaStat(
  boxscore: NbaBoxscore,
  playerName: string | null | undefined,
  marketType: string
): { currentValue: number; isStarted: boolean; isFinal: boolean; found: boolean } {
  const isStarted = boxscore.game.gameStatus >= 2;
  const isFinal = boxscore.game.gameStatus === 3;
  const normalizedMarket = marketType.toLowerCase();

  if (!playerName) {
    const totalPoints = boxscore.game.homeTeam.score + boxscore.game.awayTeam.score;
    if (normalizedMarket.includes('total')) {
      return { currentValue: totalPoints, isStarted, isFinal, found: true };
    }
    return {
      currentValue: boxscore.game.homeTeam.score - boxscore.game.awayTeam.score,
      isStarted,
      isFinal,
      found: true,
    };
  }

  const allPlayers = [...boxscore.game.homeTeam.players, ...boxscore.game.awayTeam.players];
  const player = allPlayers.find((p) => matchPlayer(p.name, playerName));
  if (!player) return { currentValue: 0, isStarted, isFinal, found: false };

  const s = player.statistics;
  if (normalizedMarket.includes('p+r+a')) {
    return {
      currentValue: s.points + s.reboundsTotal + s.assists,
      isStarted,
      isFinal,
      found: true,
    };
  }
  if (normalizedMarket.includes('rebote')) {
    return { currentValue: s.reboundsTotal, isStarted, isFinal, found: true };
  }
  if (normalizedMarket.includes('asist')) {
    return { currentValue: s.assists, isStarted, isFinal, found: true };
  }
  if (normalizedMarket.includes('triple')) {
    return { currentValue: s.threePointersMade, isStarted, isFinal, found: true };
  }
  return { currentValue: s.points, isStarted, isFinal, found: true };
}

function sumFootballTeamStat(summary: FootballSummary, statNames: string[]): number {
  const teams = summary.boxscore?.teams ?? [];
  let total = 0;
  for (const team of teams) {
    for (const st of team.statistics) {
      if (statNames.includes(st.name)) {
        const num = Number(st.displayValue);
        if (Number.isFinite(num)) total += num;
      }
    }
  }
  return total;
}

export function extractFootballStat(
  summary: FootballSummary,
  marketType: string
): { currentValue: number; isStarted: boolean; isFinal: boolean } {
  const comp = summary.header.competitions[0];
  const state = comp?.status.type.state ?? 'pre';
  const isStarted = state !== 'pre';
  const isFinal = state === 'post';
  const home = comp?.competitors.find((c) => c.homeAway === 'home');
  const away = comp?.competitors.find((c) => c.homeAway === 'away');
  const homeGoals = Number(home?.score ?? 0);
  const awayGoals = Number(away?.score ?? 0);
  const market = marketType.toLowerCase();

  if (market.includes('ambos') || market.includes('btts')) {
    return { currentValue: homeGoals > 0 && awayGoals > 0 ? 1 : 0, isStarted, isFinal };
  }
  if (market.includes('córner') || market.includes('corner')) {
    return { currentValue: sumFootballTeamStat(summary, ['wonCorners']), isStarted, isFinal };
  }
  if (market.includes('tarjeta')) {
    return {
      currentValue: sumFootballTeamStat(summary, ['yellowCards', 'redCards']),
      isStarted,
      isFinal,
    };
  }
  if (market.includes('arco')) {
    return { currentValue: sumFootballTeamStat(summary, ['shotsOnTarget']), isStarted, isFinal };
  }
  if (market.includes('remate')) {
    return { currentValue: sumFootballTeamStat(summary, ['totalShots']), isStarted, isFinal };
  }
  if (market.includes('ganador') || market.includes('1x2')) {
    const winnerCode = homeGoals > awayGoals ? 1 : awayGoals > homeGoals ? 2 : 0;
    return { currentValue: winnerCode, isStarted, isFinal };
  }
  return { currentValue: homeGoals + awayGoals, isStarted, isFinal };
}

export function evaluateLegStatus(
  leg: LiveLegInput,
  currentValue: number,
  isFinal: boolean,
  isStarted = true
): 'pending' | 'live' | 'won' | 'lost' {
  if (!isStarted && !isFinal) {
    return 'pending';
  }

  if (leg.operator === '>=' && currentValue >= leg.target_value) {
    return 'won';
  }

  // Monotonic increasing stats cannot decrease once over target_value
  if (leg.operator === '<=' && currentValue > leg.target_value) {
    return 'lost';
  }

  const met =
    leg.operator === '>='
      ? currentValue >= leg.target_value
      : leg.operator === '<='
        ? isFinal && currentValue <= leg.target_value
        : isFinal && currentValue === leg.target_value;

  if (isFinal) {
    return met ? 'won' : 'lost';
  }
  return 'live';
}

export async function runLiveCycle(
  activeLegs: LiveLegInput[],
  fetchFn: typeof fetch = fetch
): Promise<Array<{ legId: string; currentValue: number; newStatus: LiveLegInput['status'] }>> {
  // Sleep mode: 0 external requests when no active legs
  if (activeLegs.length === 0) {
    return [];
  }

  const updates: Array<{
    legId: string;
    currentValue: number;
    newStatus: LiveLegInput['status'];
  }> = [];

  for (const leg of activeLegs) {
    if (!leg.match_external_id) continue;

    try {
      if (leg.sport === 'nba') {
        const url = `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${leg.match_external_id}.json`;
        const raw = await fetchWithCache(`nba:${leg.match_external_id}`, async () => {
          const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) throw new Error(`NBA CDN ${res.status}`);
          return res.json();
        });
        const parsed = NbaBoxscoreSchema.parse(raw);
        const { currentValue, isStarted, isFinal, found } = extractNbaStat(
          parsed,
          leg.player_name,
          leg.market_type
        );
        if (!found && leg.player_name) continue;
        const newStatus = evaluateLegStatus(leg, currentValue, isFinal, isStarted);
        updates.push({ legId: leg.id, currentValue, newStatus });
      } else {
        const slug = FOOTBALL_LEAGUE_SLUGS[leg.league] ?? 'eng.1';
        const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${leg.match_external_id}`;
        const raw = await fetchWithCache(`football:${slug}:${leg.match_external_id}`, async () => {
          const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) throw new Error(`ESPN ${res.status}`);
          return res.json();
        });
        const parsed = FootballSummarySchema.parse(raw);
        const { currentValue, isStarted, isFinal } = extractFootballStat(parsed, leg.market_type);
        const newStatus = evaluateLegStatus(leg, currentValue, isFinal, isStarted);
        updates.push({ legId: leg.id, currentValue, newStatus });
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'live_leg_error',
          legId: leg.id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return updates;
}
