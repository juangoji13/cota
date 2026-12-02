import { z } from 'zod';

export const NbaEspnSummarySchema = z.object({
  header: z.object({
    id: z.string(),
    competitions: z.array(
      z.object({
        status: z.object({
          type: z.object({
            state: z.enum(['pre', 'in', 'post']),
            shortDetail: z.string().optional(),
          }),
        }),
        competitors: z.array(
          z.object({
            homeAway: z.enum(['home', 'away']),
            score: z.string().default('0'),
            team: z.object({
              displayName: z.string(),
              abbreviation: z.string().optional(),
            }),
          })
        ),
      })
    ),
  }),
  boxscore: z
    .object({
      players: z
        .array(
          z.object({
            statistics: z
              .array(
                z.object({
                  labels: z.array(z.string()).default([]),
                  athletes: z
                    .array(
                      z.object({
                        athlete: z.object({ displayName: z.string() }),
                        stats: z.array(z.string()).default([]),
                      })
                    )
                    .default([]),
                })
              )
              .default([]),
          })
        )
        .default([]),
    })
    .optional(),
});

export const FootballSummarySchema = z.object({
  header: z.object({
    id: z.string(),
    competitions: z.array(
      z.object({
        status: z.object({
          type: z.object({
            state: z.enum(['pre', 'in', 'post']),
            shortDetail: z.string().optional(),
          }),
        }),
        competitors: z.array(
          z.object({
            homeAway: z.enum(['home', 'away']),
            score: z.string().default('0'),
            team: z.object({
              displayName: z.string(),
              abbreviation: z.string().optional(),
            }),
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
  rosters: z
    .array(
      z.object({
        roster: z
          .array(
            z.object({
              athlete: z.object({ displayName: z.string() }),
              stats: z
                .array(
                  z.object({
                    name: z.string(),
                    value: z.number().default(0),
                  })
                )
                .default([]),
            })
          )
          .default([]),
      })
    )
    .optional(),
});

export const EspnScoreboardSchema = z.object({
  events: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        shortName: z.string().optional(),
      })
    )
    .default([]),
});

export type NbaEspnSummary = z.infer<typeof NbaEspnSummarySchema>;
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
  match_name?: string;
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
  ttlMs = 12_000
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

export async function resolveMatchExternalId(
  sport: 'nba' | 'football',
  league: string,
  matchName: string | undefined,
  fetchFn: typeof fetch = fetch
): Promise<string | null> {
  if (!matchName || !matchName.trim()) return null;

  const url =
    sport === 'nba'
      ? 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard'
      : `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${FOOTBALL_LEAGUE_SLUGS[league] ?? 'eng.1'}/scoreboard`;

  const raw = await fetchWithCache(
    `scoreboard:${sport}:${league}`,
    async () => {
      const res = await fetchFn(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`ESPN scoreboard ${res.status}`);
      return res.json();
    },
    60_000
  );

  const scoreboard = EspnScoreboardSchema.parse(raw);
  const teams = matchName
    .split(/\s+(?:vs\.?|at|@|-)\s+/i)
    .map((t) => normalizePlayerName(t))
    .filter(Boolean);

  if (teams.length < 2) return null;

  for (const ev of scoreboard.events) {
    const evNorm = normalizePlayerName(ev.name);
    const matchesAll = teams.every((team) => {
      const words = team.split(' ').filter((w) => w.length > 2);
      const lastWord = words[words.length - 1] ?? team;
      return evNorm.includes(lastWord);
    });
    if (matchesAll) return ev.id;
  }

  return null;
}

export function extractNbaStat(
  summary: NbaEspnSummary,
  playerName: string | null | undefined,
  marketType: string
): { currentValue: number; isStarted: boolean; isFinal: boolean; found: boolean } {
  const comp = summary.header.competitions[0];
  const state = comp?.status.type.state ?? 'pre';
  const isStarted = state !== 'pre';
  const isFinal = state === 'post';
  const home = comp?.competitors.find((c) => c.homeAway === 'home');
  const away = comp?.competitors.find((c) => c.homeAway === 'away');
  const homeScore = Number(home?.score ?? 0);
  const awayScore = Number(away?.score ?? 0);
  const normalizedMarket = marketType.toLowerCase();

  if (normalizedMarket.includes('hándicap') || normalizedMarket.includes('handicap')) {
    if (playerName) {
      const targetNorm = normalizePlayerName(playerName);
      const homeNorm = normalizePlayerName(home?.team.displayName ?? '');
      const awayNorm = normalizePlayerName(away?.team.displayName ?? '');
      if (awayNorm.includes(targetNorm) || targetNorm.includes(awayNorm)) {
        return { currentValue: awayScore - homeScore, isStarted, isFinal, found: true };
      }
    }
    return { currentValue: homeScore - awayScore, isStarted, isFinal, found: true };
  }

  if (normalizedMarket.includes('ganador') || normalizedMarket.includes('moneyline')) {
    if (playerName) {
      const targetNorm = normalizePlayerName(playerName);
      const homeNorm = normalizePlayerName(home?.team.displayName ?? '');
      const awayNorm = normalizePlayerName(away?.team.displayName ?? '');
      if (homeNorm.includes(targetNorm) || targetNorm.includes(homeNorm)) {
        return { currentValue: homeScore > awayScore ? 1 : 0, isStarted, isFinal, found: true };
      }
      if (awayNorm.includes(targetNorm) || targetNorm.includes(awayNorm)) {
        return { currentValue: awayScore > homeScore ? 1 : 0, isStarted, isFinal, found: true };
      }
    }
    return { currentValue: homeScore > awayScore ? 1 : 0, isStarted, isFinal, found: true };
  }

  if (!playerName) {
    const totalPoints = homeScore + awayScore;
    if (normalizedMarket.includes('total')) {
      return { currentValue: totalPoints, isStarted, isFinal, found: true };
    }
    return { currentValue: homeScore - awayScore, isStarted, isFinal, found: true };
  }

  const teamPlayers = summary.boxscore?.players ?? [];
  for (const teamBlock of teamPlayers) {
    const statBlock = teamBlock.statistics[0];
    if (!statBlock) continue;
    const labels = statBlock.labels;
    const athlete = statBlock.athletes.find((a) => matchPlayer(a.athlete.displayName, playerName));
    if (!athlete) continue;

    const getNum = (label: string) => {
      const idx = labels.indexOf(label);
      if (idx === -1) return 0;
      const val = athlete.stats[idx] ?? '0';
      if (label === '3PT') return Number(val.split('-')[0] ?? 0);
      return Number(val) || 0;
    };

    const pts = getNum('PTS');
    const reb = getNum('REB');
    const ast = getNum('AST');
    const threes = getNum('3PT');

    if (normalizedMarket.includes('p+r+a')) {
      return { currentValue: pts + reb + ast, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('rebote')) {
      return { currentValue: reb, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('asist')) {
      return { currentValue: ast, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('triple')) {
      return { currentValue: threes, isStarted, isFinal, found: true };
    }
    return { currentValue: pts, isStarted, isFinal, found: true };
  }

  return { currentValue: 0, isStarted, isFinal, found: false };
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
  marketType: string,
  playerName?: string | null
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

  if (playerName && summary.rosters) {
    const cleanTarget = normalizePlayerName(playerName).replace(/\bdibu\b/, 'emiliano');
    for (const side of summary.rosters) {
      for (const entry of side.roster) {
        if (!matchPlayer(entry.athlete.displayName, cleanTarget) && !matchPlayer(entry.athlete.displayName, playerName)) {
          continue;
        }
        const getVal = (statName: string) =>
          entry.stats.find((s) => s.name === statName)?.value ?? 0;

        if (market.includes('atajada') || market.includes('parada') || market.includes('save')) {
          return { currentValue: getVal('saves'), isStarted, isFinal };
        }
        if (market.includes('arco')) {
          return { currentValue: getVal('shotsOnTarget'), isStarted, isFinal };
        }
        if (market.includes('remate') || market.includes('tiro')) {
          return { currentValue: getVal('totalShots'), isStarted, isFinal };
        }
        if (market.includes('asist')) {
          return { currentValue: getVal('goalAssists'), isStarted, isFinal };
        }
        if (market.includes('gol')) {
          return { currentValue: getVal('totalGoals'), isStarted, isFinal };
        }
      }
    }
  }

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

  const m = leg.market_type.toLowerCase();
  if (m.includes('hándicap') || m.includes('handicap')) {
    if (!isFinal) return 'live';
    return currentValue + leg.target_value > 0 ? 'won' : 'lost';
  }

  if (leg.operator === '>=' && currentValue >= leg.target_value) {
    return 'won';
  }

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

function formatMatchScore(
  competitors: Array<{ homeAway: 'home' | 'away'; score: string; team: { displayName: string; abbreviation?: string } }>
): string | undefined {
  const home = competitors.find((c) => c.homeAway === 'home');
  const away = competitors.find((c) => c.homeAway === 'away');
  if (!home || !away) return undefined;
  const hLabel = home.team.abbreviation || home.team.displayName.slice(0, 3).toUpperCase();
  const aLabel = away.team.abbreviation || away.team.displayName.slice(0, 3).toUpperCase();
  return `${aLabel} ${away.score} - ${hLabel} ${home.score}`;
}

export async function runLiveCycle(
  activeLegs: LiveLegInput[],
  fetchFn: typeof fetch = fetch
): Promise<
  Array<{
    legId: string;
    matchExternalId?: string;
    currentValue: number;
    newStatus: LiveLegInput['status'];
    matchClock?: string;
    matchScore?: string;
  }>
> {
  // Sleep mode: 0 external requests when no active legs
  if (activeLegs.length === 0) {
    return [];
  }

  const updates: Array<{
    legId: string;
    matchExternalId?: string;
    currentValue: number;
    newStatus: LiveLegInput['status'];
    matchClock?: string;
    matchScore?: string;
  }> = [];

  for (const leg of activeLegs) {
    try {
      let matchId = leg.match_external_id ?? null;
      if (!matchId && leg.match_name) {
        matchId = await resolveMatchExternalId(leg.sport, leg.league, leg.match_name, fetchFn);
      }
      if (!matchId) continue;

      if (leg.sport === 'nba') {
        const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${matchId}`;
        const raw = await fetchWithCache(`nba:${matchId}`, async () => {
          const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) throw new Error(`ESPN NBA ${res.status}`);
          return res.json();
        });
        const parsed = NbaEspnSummarySchema.parse(raw);
        const comp = parsed.header.competitions[0];
        const matchClock = comp?.status.type.shortDetail;
        const matchScore = comp ? formatMatchScore(comp.competitors) : undefined;
        const { currentValue, isStarted, isFinal, found } = extractNbaStat(
          parsed,
          leg.player_name,
          leg.market_type
        );
        if (!found && leg.player_name && isStarted) continue;
        const newStatus = evaluateLegStatus(leg, currentValue, isFinal, isStarted);
        updates.push({
          legId: leg.id,
          matchExternalId: !leg.match_external_id ? matchId : undefined,
          currentValue,
          newStatus,
          matchClock,
          matchScore,
        });
      } else {
        const slug = FOOTBALL_LEAGUE_SLUGS[leg.league] ?? 'eng.1';
        const url = `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${matchId}`;
        const raw = await fetchWithCache(`football:${slug}:${matchId}`, async () => {
          const res = await fetchFn(url, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) throw new Error(`ESPN ${res.status}`);
          return res.json();
        });
        const parsed = FootballSummarySchema.parse(raw);
        const comp = parsed.header.competitions[0];
        const matchClock = comp?.status.type.shortDetail;
        const matchScore = comp ? formatMatchScore(comp.competitors) : undefined;
        const { currentValue, isStarted, isFinal } = extractFootballStat(
          parsed,
          leg.market_type,
          leg.player_name
        );
        const newStatus = evaluateLegStatus(leg, currentValue, isFinal, isStarted);
        updates.push({
          legId: leg.id,
          matchExternalId: !leg.match_external_id ? matchId : undefined,
          currentValue,
          newStatus,
          matchClock,
          matchScore,
        });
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
