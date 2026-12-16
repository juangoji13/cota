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
            team: z
              .object({
                displayName: z.string().optional(),
                shortDisplayName: z.string().optional(),
              })
              .optional(),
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
  'Champions League': 'uefa.champions',
  'Europa League': 'uefa.europa',
  'Conference League': 'uefa.europa.conf',
  'Liga BetPlay': 'col.1',
  'Primera A': 'col.1',
  'Copa Libertadores': 'conmebol.libertadores',
  'Copa Sudamericana': 'conmebol.sudamericana',
  MLS: 'usa.1',
  'Liga MX': 'mex.1',
  Brasileirao: 'bra.1',
  Eredivisie: 'ned.1',
  'FA Cup': 'eng.fa',
  'Copa del Rey': 'esp.copa_del_rey',
  'Coppa Italia': 'ita.coppa_italia',
  'Serie B': 'ita.2',
  Championship: 'eng.2',
  Segunda: 'esp.2',
};

export function resolveFootballLeagueSlug(league: string): string {
  if (FOOTBALL_LEAGUE_SLUGS[league]) return FOOTBALL_LEAGUE_SLUGS[league];
  const low = league.toLowerCase();
  if (low.includes('champions')) return 'uefa.champions';
  if (low.includes('europa') && low.includes('conf')) return 'uefa.europa.conf';
  if (low.includes('europa')) return 'uefa.europa';
  if (low.includes('betplay') || low.includes('colombia')) return 'col.1';
  if (low.includes('libertadores')) return 'conmebol.libertadores';
  if (low.includes('sudamericana')) return 'conmebol.sudamericana';
  if (low.includes('premier')) return 'eng.1';
  if (low.includes('laliga') || low.includes('la liga')) return 'esp.1';
  if (low.includes('serie a')) return 'ita.1';
  if (low.includes('bundesliga')) return 'ger.1';
  if (low.includes('ligue 1')) return 'fra.1';
  if (low.includes('primeira')) return 'por.1';
  if (low.includes('mls')) return 'usa.1';
  if (low.includes('mx')) return 'mex.1';
  if (low.includes('brasil')) return 'bra.1';
  if (low.includes('eredivisie')) return 'ned.1';
  return 'eng.1';
}

export interface LiveLegInput {
  id: string;
  bet_id: string;
  sport: 'nba' | 'football' | 'baseball';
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
  sport: 'nba' | 'football' | 'baseball',
  league: string,
  matchName: string | undefined,
  fetchFn: typeof fetch = fetch
): Promise<string | null> {
  if (!matchName || !matchName.trim()) return null;

  const primarySlug = resolveFootballLeagueSlug(league);
  const slugsToTry =
    sport === 'football'
      ? primarySlug === 'ita.1'
        ? ['ita.1', 'ita.2', 'ita.coppa_italia']
        : primarySlug === 'eng.1'
          ? ['eng.1', 'eng.2', 'eng.fa']
          : primarySlug === 'esp.1'
            ? ['esp.1', 'esp.2', 'esp.copa_del_rey']
            : [primarySlug]
      : [primarySlug];

  const teams = matchName
    .split(/\s+(?:vs\.?|at|@|-)\s+/i)
    .map((t) => normalizePlayerName(t))
    .filter(Boolean);

  if (teams.length < 2) return null;

  for (const slug of slugsToTry) {
    const url =
      sport === 'nba'
        ? 'https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard'
        : sport === 'baseball'
          ? 'https://site.web.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard'
          : `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`;

    let raw: unknown;
    try {
      raw = await fetchWithCache(
        `scoreboard:${sport}:${slug}`,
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
    } catch (err) {
      if (slug === slugsToTry[slugsToTry.length - 1]) throw err;
      continue;
    }

    const scoreboard = EspnScoreboardSchema.parse(raw);

    for (const ev of scoreboard.events) {
      const evNorm = normalizePlayerName(ev.name);
      const matchesAll = teams.every((team) => {
        const words = team.split(' ').filter((w) => w.length > 2);
        const lastWord = words[words.length - 1] ?? team;
        return evNorm.includes(lastWord);
      });
      if (matchesAll) return ev.id;
    }
  }

  return null;
}

function getTeamMargin(
  competitors: Array<{ homeAway: 'home' | 'away'; score: string; team: { displayName: string } }>,
  teamChoice: string | null | undefined
): { margin: number; homeScore: number; awayScore: number } {
  const home = competitors.find((c) => c.homeAway === 'home');
  const away = competitors.find((c) => c.homeAway === 'away');
  const homeScore = Number(home?.score ?? 0);
  const awayScore = Number(away?.score ?? 0);

  if (teamChoice) {
    const targetNorm = normalizePlayerName(teamChoice);
    const awayNorm = normalizePlayerName(away?.team.displayName ?? '');
    if (awayNorm.includes(targetNorm) || targetNorm.includes(awayNorm)) {
      return { margin: awayScore - homeScore, homeScore, awayScore };
    }
  }
  return { margin: homeScore - awayScore, homeScore, awayScore };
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
  const competitors = comp?.competitors ?? [];
  const { margin, homeScore, awayScore } = getTeamMargin(competitors, playerName);
  const normalizedMarket = marketType.toLowerCase();

  if (normalizedMarket.includes('hándicap') || normalizedMarket.includes('handicap')) {
    return { currentValue: margin, isStarted, isFinal, found: true };
  }

  if (normalizedMarket.includes('ganador') || normalizedMarket.includes('moneyline')) {
    return { currentValue: margin > 0 ? 1 : 0, isStarted, isFinal, found: true };
  }

  if (!playerName) {
    const totalPoints = homeScore + awayScore;
    if (normalizedMarket.includes('total')) {
      return { currentValue: totalPoints, isStarted, isFinal, found: true };
    }
    return { currentValue: margin, isStarted, isFinal, found: true };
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
      if (label === '3PT' || label === 'FG' || label === 'FT') {
        return Number(val.split('-')[0] ?? 0) || 0;
      }
      return Number(val) || 0;
    };

    const getAttempted = (label: string) => {
      const idx = labels.indexOf(label);
      if (idx === -1) return 0;
      const val = athlete.stats[idx] ?? '0';
      const parts = val.split('-');
      return Number(parts[1] ?? 0) || 0;
    };

    const pts = getNum('PTS');
    const reb = getNum('REB');
    const oreb = getNum('OREB');
    const dreb = getNum('DREB');
    const ast = getNum('AST');
    const fgm = getNum('FG');
    const fga = getAttempted('FG');
    const threes = getNum('3PT');
    const threesAtt = getAttempted('3PT');
    const ftm = getNum('FT');
    const fta = getAttempted('FT');
    const twoPm = Math.max(0, fgm - threes);
    const twoPa = Math.max(0, fga - threesAtt);
    const stl = getNum('STL');
    const blk = getNum('BLK');
    const tov = getNum('TO');
    const pf = getNum('PF');

    if (normalizedMarket.includes('triple-doble') || normalizedMarket.includes('triple doble')) {
      const cats = [pts, reb, ast, stl, blk].filter((v) => v >= 10).length;
      return { currentValue: cats, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('doble-doble') || normalizedMarket.includes('doble doble')) {
      const cats = [pts, reb, ast, stl, blk].filter((v) => v >= 10).length;
      return { currentValue: cats, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('p+r+a')) return { currentValue: pts + reb + ast, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('p+r')) return { currentValue: pts + reb, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('p+a')) return { currentValue: pts + ast, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('r+a')) return { currentValue: reb + ast, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('robo') && normalizedMarket.includes('tap')) {
      return { currentValue: stl + blk, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('robo')) return { currentValue: stl, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('tap')) return { currentValue: blk, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('pérdida') || normalizedMarket.includes('perdida')) {
      return { currentValue: tov, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('tiros libres') && normalizedMarket.includes('intent')) {
      return { currentValue: fta, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('tiros libres') || normalizedMarket.includes('tiro libre')) {
      return { currentValue: ftm, isStarted, isFinal, found: true };
    }
    if ((normalizedMarket.includes('2 puntos') || normalizedMarket.includes('dobles')) && normalizedMarket.includes('intent')) {
      return { currentValue: twoPa, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('2 puntos') || normalizedMarket.includes('dobles')) {
      return { currentValue: twoPm, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('tiros de campo') && normalizedMarket.includes('intent')) {
      return { currentValue: fga, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('tiros de campo')) {
      return { currentValue: fgm, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('triple') && normalizedMarket.includes('intent')) {
      return { currentValue: threesAtt, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('triple')) return { currentValue: threes, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('rebote') && normalizedMarket.includes('ofens')) {
      return { currentValue: oreb, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('rebote') && normalizedMarket.includes('defens')) {
      return { currentValue: dreb, isStarted, isFinal, found: true };
    }
    if (normalizedMarket.includes('rebote')) return { currentValue: reb, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('asist')) return { currentValue: ast, isStarted, isFinal, found: true };
    if (normalizedMarket.includes('falta')) return { currentValue: pf, isStarted, isFinal, found: true };
    return { currentValue: pts, isStarted, isFinal, found: true };
  }

  return { currentValue: 0, isStarted, isFinal, found: false };
}

export function extractBaseballStat(
  summary: NbaEspnSummary,
  playerName: string | null | undefined,
  marketType: string
): { currentValue: number; isStarted: boolean; isFinal: boolean; found: boolean } {
  const comp = summary.header.competitions[0];
  const state = comp?.status.type.state ?? 'pre';
  const isStarted = state !== 'pre';
  const isFinal = state === 'post';
  const competitors = comp?.competitors ?? [];
  const { margin, homeScore, awayScore } = getTeamMargin(competitors, playerName);
  const market = marketType.toLowerCase();

  if (market.includes('run line') || market.includes('hándicap') || market.includes('handicap')) {
    return { currentValue: margin, isStarted, isFinal, found: true };
  }
  if (market.includes('ganador') || market.includes('moneyline')) {
    return { currentValue: margin > 0 ? 1 : 0, isStarted, isFinal, found: true };
  }
  if (!playerName || market.includes('total')) {
    return { currentValue: homeScore + awayScore, isStarted, isFinal, found: true };
  }

  const teamPlayers = summary.boxscore?.players ?? [];
  for (const teamBlock of teamPlayers) {
    for (const statBlock of teamBlock.statistics) {
      const labels = statBlock.labels.map((l) => l.toUpperCase());
      const athlete = statBlock.athletes.find((a) => matchPlayer(a.athlete.displayName, playerName));
      if (!athlete) continue;

      const getVal = (candidates: string[]) => {
        for (const c of candidates) {
          const idx = labels.indexOf(c);
          if (idx !== -1) return Number(athlete.stats[idx] ?? 0) || 0;
        }
        return 0;
      };

      if (market.includes('ponche') || market.includes('strikeout') || market === 'k') {
        return { currentValue: getVal(['K', 'SO']), isStarted, isFinal, found: true };
      }
      if (market.includes('home run') || market.includes('jonr')) {
        return { currentValue: getVal(['HR']), isStarted, isFinal, found: true };
      }
      if (market.includes('rbi') || market.includes('impuls')) {
        return { currentValue: getVal(['RBI']), isStarted, isFinal, found: true };
      }
      if (market.includes('carrera')) {
        return { currentValue: getVal(['R']), isStarted, isFinal, found: true };
      }
      if (market.includes('hit')) {
        return { currentValue: getVal(['H']), isStarted, isFinal, found: true };
      }
    }
  }

  return { currentValue: 0, isStarted, isFinal, found: false };
}

function sumFootballTeamStat(
  summary: FootballSummary,
  statNames: string[],
  teamFilter?: string | null
): number {
  const teams = summary.boxscore?.teams ?? [];
  const normFilter = teamFilter ? normalizePlayerName(teamFilter) : '';
  let total = 0;
  for (let i = 0; i < teams.length; i++) {
    const team = teams[i];
    if (normFilter) {
      const teamLabel = normalizePlayerName(
        team.team?.displayName ||
          team.team?.shortDisplayName ||
          summary.header.competitions[0]?.competitors[i]?.team.displayName ||
          ''
      );
      if (
        !teamLabel ||
        (!teamLabel.includes(normFilter) && !normFilter.includes(teamLabel))
      ) {
        continue;
      }
    }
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
  const competitors = comp?.competitors ?? [];
  const home = competitors.find((c) => c.homeAway === 'home');
  const away = competitors.find((c) => c.homeAway === 'away');
  const homeGoals = Number(home?.score ?? 0);
  const awayGoals = Number(away?.score ?? 0);
  const market = marketType.toLowerCase();

  if (market.includes('doble oportunidad')) {
    const choice = (playerName ?? '').toUpperCase();
    let ok = false;
    if (choice === '1X') ok = homeGoals >= awayGoals;
    else if (choice === 'X2') ok = awayGoals >= homeGoals;
    else if (choice === '12') ok = homeGoals !== awayGoals;
    else if (playerName) {
      const normChoice = normalizePlayerName(playerName);
      const homeName = normalizePlayerName(home?.team.displayName ?? '');
      const awayName = normalizePlayerName(away?.team.displayName ?? '');
      const matchesHome = homeName && normChoice.includes(homeName);
      const matchesAway = awayName && normChoice.includes(awayName);
      if (matchesHome && !matchesAway) ok = homeGoals >= awayGoals;
      else if (matchesAway && !matchesHome) ok = awayGoals >= homeGoals;
      else ok = homeGoals !== awayGoals;
    } else {
      ok = homeGoals >= awayGoals;
    }
    return { currentValue: ok ? 1 : 0, isStarted, isFinal };
  }

  if (market.includes('hándicap') || market.includes('handicap')) {
    const { margin } = getTeamMargin(competitors, playerName);
    return { currentValue: margin, isStarted, isFinal };
  }

  if (market.includes('empate no acción') || market.includes('dnb')) {
    const { margin } = getTeamMargin(competitors, playerName);
    return { currentValue: margin > 0 ? 1 : 0, isStarted, isFinal };
  }

  if (playerName && summary.rosters) {
    const cleanTarget = normalizePlayerName(playerName).replace(/\bdibu\b/, 'emiliano');
    for (const side of summary.rosters) {
      for (const entry of side.roster) {
        if (
          !matchPlayer(entry.athlete.displayName, cleanTarget) &&
          !matchPlayer(entry.athlete.displayName, playerName)
        ) {
          continue;
        }
        const getVal = (statName: string) =>
          entry.stats.find((s) => s.name === statName)?.value ?? 0;

        if (market.includes('atajada') || market.includes('parada') || market.includes('save')) {
          return { currentValue: getVal('saves'), isStarted, isFinal };
        }
        if (market.includes('falta') && (market.includes('ganad') || market.includes('recib') || market.includes('sufr'))) {
          return {
            currentValue: getVal('foulsSuffered') || getVal('foulsDrawn'),
            isStarted,
            isFinal,
          };
        }
        if (market.includes('falta')) {
          return { currentValue: getVal('foulsCommitted'), isStarted, isFinal };
        }
        if (market.includes('fuera de juego') || market.includes('offside')) {
          return { currentValue: getVal('offsides'), isStarted, isFinal };
        }
        if (market.includes('entrada') || market.includes('tackle')) {
          return { currentValue: getVal('totalTackles') || getVal('tackles'), isStarted, isFinal };
        }
        if (market.includes('intercep')) {
          return { currentValue: getVal('interceptions'), isStarted, isFinal };
        }
        if (market.includes('gol o asistencia')) {
          return {
            currentValue: getVal('totalGoals') + getVal('goalAssists'),
            isStarted,
            isFinal,
          };
        }
        if (market.includes('tarjeta')) {
          return {
            currentValue: getVal('yellowCards') + getVal('redCards'),
            isStarted,
            isFinal,
          };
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
  if (market.includes('córner') || market.includes('corner') || market.includes('esquina')) {
    return { currentValue: sumFootballTeamStat(summary, ['wonCorners'], playerName), isStarted, isFinal };
  }
  if (market.includes('tarjeta')) {
    return {
      currentValue: sumFootballTeamStat(summary, ['yellowCards', 'redCards'], playerName),
      isStarted,
      isFinal,
    };
  }
  if (market.includes('falta')) {
    return {
      currentValue: sumFootballTeamStat(summary, ['foulsCommitted'], playerName),
      isStarted,
      isFinal,
    };
  }
  if (market.includes('arco')) {
    return { currentValue: sumFootballTeamStat(summary, ['shotsOnTarget'], playerName), isStarted, isFinal };
  }
  if (market.includes('remate')) {
    return { currentValue: sumFootballTeamStat(summary, ['totalShots'], playerName), isStarted, isFinal };
  }
  if (market.includes('ganador') || market.includes('1x2')) {
    const cleanP = (playerName ?? '').trim().toLowerCase();
    if (cleanP && !['1', '2', '0', 'x', 'empate', 'draw'].includes(cleanP)) {
      const { margin } = getTeamMargin(competitors, playerName);
      return { currentValue: margin > 0 ? 1 : 0, isStarted, isFinal };
    }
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
  const isFullTimeResultMarket =
    m.includes('hándicap') ||
    m.includes('handicap') ||
    m.includes('run line') ||
    m.includes('doble oportunidad') ||
    m.includes('empate no acción') ||
    m.includes('dnb') ||
    m.includes('ganador') ||
    m.includes('moneyline') ||
    m.includes('1x2');

  if (isFullTimeResultMarket) {
    if (!isFinal) return 'live';
    if (m.includes('hándicap') || m.includes('handicap') || m.includes('run line')) {
      return currentValue + leg.target_value > 0 ? 'won' : 'lost';
    }
    if (m.includes('doble oportunidad') || m.includes('empate no acción') || m.includes('dnb')) {
      return currentValue >= 1 ? 'won' : 'lost';
    }
    return currentValue === leg.target_value ? 'won' : 'lost';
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
  competitors: Array<{
    homeAway: 'home' | 'away';
    score: string;
    team: { displayName: string; abbreviation?: string };
  }>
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
      if (matchId && !/^[a-zA-Z0-9_-]+$/.test(matchId)) {
        matchId = null;
      }
      if (!matchId && leg.match_name) {
        matchId = await resolveMatchExternalId(leg.sport, leg.league, leg.match_name, fetchFn);
      }
      if (!matchId) continue;

      if (leg.sport === 'nba' || leg.sport === 'baseball') {
        const sportPath = leg.sport === 'nba' ? 'basketball/nba' : 'baseball/mlb';
        const url = `https://site.web.api.espn.com/apis/site/v2/sports/${sportPath}/summary?event=${matchId}`;
        const raw = await fetchWithCache(`${leg.sport}:${matchId}`, async () => {
          const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) throw new Error(`ESPN ${leg.sport} ${res.status}`);
          return res.json();
        });
        const parsed = NbaEspnSummarySchema.parse(raw);
        const comp = parsed.header.competitions[0];
        const matchClock = comp?.status.type.shortDetail;
        const matchScore = comp ? formatMatchScore(comp.competitors) : undefined;
        const { currentValue, isStarted, isFinal, found } =
          leg.sport === 'nba'
            ? extractNbaStat(parsed, leg.player_name, leg.market_type)
            : extractBaseballStat(parsed, leg.player_name, leg.market_type);
        if (!found && leg.player_name && isStarted) {
          updates.push({
            legId: leg.id,
            matchExternalId: !leg.match_external_id ? matchId : undefined,
            currentValue: leg.current_value,
            newStatus: isFinal ? evaluateLegStatus(leg, leg.current_value, true, true) : 'live',
            matchClock,
            matchScore,
          });
          continue;
        }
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
        const slug = resolveFootballLeagueSlug(leg.league);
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
