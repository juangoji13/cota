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

const memoryCache = new Map<string, LiveCacheEntry<unknown>>();

export function clearLiveCache() {
  memoryCache.clear();
}

export async function fetchWithCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 35_000
): Promise<T> {
  const existing = memoryCache.get(key) as LiveCacheEntry<T> | undefined;
  if (existing && Date.now() - existing.fetchedAt < ttlMs) {
    return existing.data;
  }
  const data = await fetcher();
  memoryCache.set(key, { data, fetchedAt: Date.now() });
  return data;
}

export function extractNbaStat(
  boxscore: NbaBoxscore,
  playerName: string | null | undefined,
  marketType: string
): { currentValue: number; isFinal: boolean } {
  const isFinal = boxscore.game.gameStatus === 3;
  const normalizedMarket = marketType.toLowerCase();

  if (!playerName) {
    const totalPoints = boxscore.game.homeTeam.score + boxscore.game.awayTeam.score;
    if (normalizedMarket.includes('total')) {
      return { currentValue: totalPoints, isFinal };
    }
    return { currentValue: boxscore.game.homeTeam.score - boxscore.game.awayTeam.score, isFinal };
  }

  const allPlayers = [...boxscore.game.homeTeam.players, ...boxscore.game.awayTeam.players];
  const player = allPlayers.find(
    (p) => p.name.toLowerCase() === playerName.trim().toLowerCase()
  );
  if (!player) return { currentValue: 0, isFinal };

  const s = player.statistics;
  if (normalizedMarket.includes('p+r+a')) {
    return { currentValue: s.points + s.reboundsTotal + s.assists, isFinal };
  }
  if (normalizedMarket.includes('rebote')) return { currentValue: s.reboundsTotal, isFinal };
  if (normalizedMarket.includes('asist')) return { currentValue: s.assists, isFinal };
  if (normalizedMarket.includes('triple')) return { currentValue: s.threePointersMade, isFinal };
  return { currentValue: s.points, isFinal };
}

export function extractFootballStat(
  summary: FootballSummary,
  marketType: string
): { currentValue: number; isFinal: boolean } {
  const comp = summary.header.competitions[0];
  const isFinal = comp?.status.type.state === 'post';
  const home = comp?.competitors.find((c) => c.homeAway === 'home');
  const away = comp?.competitors.find((c) => c.homeAway === 'away');
  const homeGoals = Number(home?.score ?? 0);
  const awayGoals = Number(away?.score ?? 0);
  const market = marketType.toLowerCase();

  if (market.includes('ambos') || market.includes('btts')) {
    return { currentValue: homeGoals > 0 && awayGoals > 0 ? 1 : 0, isFinal };
  }
  return { currentValue: homeGoals + awayGoals, isFinal };
}

export function evaluateLegStatus(
  leg: LiveLegInput,
  currentValue: number,
  isFinal: boolean
): 'pending' | 'live' | 'won' | 'lost' {
  const met =
    leg.operator === '>='
      ? currentValue >= leg.target_value
      : leg.operator === '<='
        ? isFinal && currentValue <= leg.target_value
        : isFinal && currentValue === leg.target_value;

  if (leg.operator === '>=' && currentValue >= leg.target_value) {
    return 'won';
  }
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

    if (leg.sport === 'nba') {
      const url = `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${leg.match_external_id}.json`;
      const raw = await fetchWithCache(`nba:${leg.match_external_id}`, async () => {
        const res = await fetchFn(url);
        if (!res.ok) throw new Error(`NBA CDN ${res.status}`);
        return res.json();
      });
      const parsed = NbaBoxscoreSchema.parse(raw);
      const { currentValue, isFinal } = extractNbaStat(parsed, leg.player_name, leg.market_type);
      const newStatus = evaluateLegStatus(leg, currentValue, isFinal);
      updates.push({ legId: leg.id, currentValue, newStatus });
    } else {
      const slug = FOOTBALL_LEAGUE_SLUGS[leg.league] ?? 'eng.1';
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${leg.match_external_id}`;
      const raw = await fetchWithCache(`football:${slug}:${leg.match_external_id}`, async () => {
        const res = await fetchFn(url);
        if (!res.ok) throw new Error(`ESPN ${res.status}`);
        return res.json();
      });
      const parsed = FootballSummarySchema.parse(raw);
      const { currentValue, isFinal } = extractFootballStat(parsed, leg.market_type);
      const newStatus = evaluateLegStatus(leg, currentValue, isFinal);
      updates.push({ legId: leg.id, currentValue, newStatus });
    }
  }

  return updates;
}
