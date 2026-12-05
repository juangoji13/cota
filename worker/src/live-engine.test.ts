import { describe, expect, it, vi } from 'vitest';
import {
  clearLiveCache,
  evaluateLegStatus,
  resolveMatchExternalId,
  runLiveCycle,
  type LiveLegInput,
} from './live-engine.js';
import { detectMatchPhasePush, formatHumanizedPushMessage, sendWebPush } from './push.js';

describe('Live Worker & Web Push (Gate 3)', () => {
  it('stays in sleep mode with 0 network requests when there are no active legs', async () => {
    const mockFetch = vi.fn();
    const updates = await runLiveCycle([], mockFetch as unknown as typeof fetch);
    expect(updates).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('validates ESPN NBA & Football responses with Zod and evaluates leg wins', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('basketball/nba/summary')) {
        return {
          ok: true,
          json: async () => ({
            header: {
              id: '401909326',
              competitions: [
                {
                  status: { type: { state: 'in' } },
                  competitors: [
                    { homeAway: 'home', score: '98', team: { displayName: 'Lakers' } },
                    { homeAway: 'away', score: '95', team: { displayName: 'Mavericks' } },
                  ],
                },
              ],
            },
            boxscore: {
              players: [
                {
                  statistics: [
                    {
                      labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST'],
                      athletes: [
                        {
                          athlete: { displayName: 'Luka Doncic' },
                          stats: ['32', '31', '10-20', '4-9', '7-8', '8', '7'],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          header: {
            id: '401662201',
            competitions: [
              {
                status: { type: { state: 'in' } },
                competitors: [
                  { homeAway: 'home', score: '1', team: { displayName: 'Arsenal' } },
                  { homeAway: 'away', score: '1', team: { displayName: 'Liverpool' } },
                ],
              },
            ],
          },
        }),
      };
    });

    const legs: LiveLegInput[] = [
      {
        id: 'leg-1',
        bet_id: 'bet-1',
        sport: 'nba',
        league: 'NBA',
        match_external_id: '401909326',
        player_name: 'Luka Doncic',
        market_type: 'Puntos',
        operator: '>=',
        target_value: 30,
        current_value: 20,
        status: 'live',
      },
      {
        id: 'leg-2',
        bet_id: 'bet-1',
        sport: 'football',
        league: 'Premier League',
        match_external_id: '401662201',
        market_type: 'Ambos anotan',
        operator: '=',
        target_value: 1,
        current_value: 0,
        status: 'live',
      },
    ];

    const updates = await runLiveCycle(legs, mockFetch as unknown as typeof fetch);
    expect(updates).toHaveLength(2);
    expect(updates[0]).toMatchObject({
      legId: 'leg-1',
      currentValue: 31,
      newStatus: 'won',
      matchScore: 'MAV 95 - LAK 98',
    });
    expect(updates[1]).toMatchObject({
      legId: 'leg-2',
      currentValue: 1,
      newStatus: 'live',
      matchScore: 'LIV 1 - ARS 1',
    });
  });

  it('auto-resolves match_external_id from ESPN scoreboard by team names', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [
          { id: '401909326', name: 'Miami Heat at New York Knicks' },
          { id: '401909327', name: 'Toronto Raptors at Brooklyn Nets' },
        ],
      }),
    }));

    const resolved = await resolveMatchExternalId(
      'nba',
      'NBA',
      'New York Knicks vs. Miami Heat',
      mockFetch as unknown as typeof fetch
    );
    expect(resolved).toBe('401909326');
  });

  it('formats humanized push notifications and dispatches via web-push', async () => {
    const legWonMsg = formatHumanizedPushMessage({
      event: 'leg_won',
      subjectName: 'Luka Doncic',
      targetValue: 30,
      marketLabel: 'puntos',
      remainingLegs: 3,
    });
    expect(legWonMsg.body).toBe('Luka Doncic cumplió los 30 puntos. Faltan 3 líneas');

    const parlayWonMsg = formatHumanizedPushMessage({ event: 'bet_won' });
    expect(parlayWonMsg.body).toBe('¡Parlay adentro! Se cumplieron todas las líneas');

    process.env.VAPID_PUBLIC_KEY = 'test-pub';
    process.env.VAPID_PRIVATE_KEY = 'test-priv';
    const mockSender = {
      setVapidDetails: vi.fn(),
      sendNotification: vi.fn().mockResolvedValue({ statusCode: 201 }),
    };

    const result = await sendWebPush(
      { endpoint: 'https://push.example/sub', p256dh: 'p256', auth: 'auth' },
      legWonMsg,
      mockSender as never
    );

    expect(result.sent).toBe(true);
    expect(mockSender.sendNotification).toHaveBeenCalledTimes(1);
  });

  it('normalizes accented player names and marks monotonic <= legs lost immediately when exceeded', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        header: {
          id: '401909330',
          competitions: [
            {
              status: { type: { state: 'in' } },
              competitors: [
                { homeAway: 'home', score: '88', team: { displayName: 'Nuggets' } },
                { homeAway: 'away', score: '85', team: { displayName: 'Suns' } },
              ],
            },
          ],
        },
        boxscore: {
          players: [
            {
              statistics: [
                {
                  labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST'],
                  athletes: [
                    {
                      athlete: { displayName: 'Nikola Jokić' },
                      stats: ['30', '28', '11-18', '2-4', '4-4', '11', '9'],
                    },
                  ],
                },
              ],
            },
          ],
        },
      }),
    }));

    const updates = await runLiveCycle(
      [
        {
          id: 'leg-accent',
          bet_id: 'bet-2',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401909330',
          player_name: 'N. Jokic',
          market_type: 'Puntos',
          operator: '<=',
          target_value: 25,
          current_value: 20,
          status: 'live',
        },
      ],
      mockFetch as unknown as typeof fetch
    );

    expect(updates).toMatchObject([
      { legId: 'leg-accent', currentValue: 28, newStatus: 'lost' },
    ]);
  });

  it('extracts advanced football markets (corners, shots on target, cards) from ESPN boxscore', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        header: {
          id: '401662299',
          competitions: [
            {
              status: { type: { state: 'in' } },
              competitors: [
                { homeAway: 'home', score: '2', team: { displayName: 'Barcelona' } },
                { homeAway: 'away', score: '1', team: { displayName: 'Sevilla' } },
              ],
            },
          ],
        },
        boxscore: {
          teams: [
            {
              statistics: [
                { name: 'wonCorners', displayValue: '7' },
                { name: 'shotsOnTarget', displayValue: '6' },
              ],
            },
            {
              statistics: [
                { name: 'wonCorners', displayValue: '4' },
                { name: 'shotsOnTarget', displayValue: '3' },
              ],
            },
          ],
        },
      }),
    }));

    const updates = await runLiveCycle(
      [
        {
          id: 'leg-corners',
          bet_id: 'bet-3',
          sport: 'football',
          league: 'LaLiga',
          match_external_id: '401662299',
          market_type: 'Córners',
          operator: '>=',
          target_value: 10,
          current_value: 5,
          status: 'live',
        },
      ],
      mockFetch as unknown as typeof fetch
    );

    expect(updates).toMatchObject([
      { legId: 'leg-corners', currentValue: 11, newStatus: 'won' },
    ]);
  });

  it('evaluates NBA Handicap and Football goalkeeper saves (Atajadas)', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('basketball/nba/summary')) {
        return {
          ok: true,
          json: async () => ({
            header: {
              id: '401910100',
              competitions: [
                {
                  status: { type: { state: 'post', shortDetail: 'Final' } },
                  competitors: [
                    { homeAway: 'home', score: '115', team: { displayName: 'New York Knicks', abbreviation: 'NY' } },
                    { homeAway: 'away', score: '105', team: { displayName: 'Milwaukee Bucks', abbreviation: 'MIL' } },
                  ],
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          header: {
            id: '401879222',
            competitions: [
              {
                status: { type: { state: 'post', shortDetail: 'FT' } },
                competitors: [
                  { homeAway: 'home', score: '1', team: { displayName: 'Chelsea' } },
                  { homeAway: 'away', score: '1', team: { displayName: 'Crystal Palace' } },
                ],
              },
            ],
          },
          rosters: [
            {
              roster: [
                {
                  athlete: { displayName: 'Emiliano Martínez' },
                  stats: [{ name: 'saves', value: 4 }],
                },
              ],
            },
          ],
        }),
      };
    });

    const updates = await runLiveCycle(
      [
        {
          id: 'leg-hcap',
          bet_id: 'bet-h',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401910100',
          player_name: 'New York Knicks',
          market_type: 'Hándicap',
          operator: '>=',
          target_value: -4.5,
          current_value: 0,
          status: 'pending',
        },
        {
          id: 'leg-saves',
          bet_id: 'bet-f',
          sport: 'football',
          league: 'Premier League',
          match_external_id: '401879222',
          player_name: 'Dibu Martinez',
          market_type: 'Atajadas',
          operator: '>=',
          target_value: 3,
          current_value: 0,
          status: 'live',
        },
      ],
      mockFetch as unknown as typeof fetch
    );

    expect(updates[0]).toMatchObject({ legId: 'leg-hcap', currentValue: 10, newStatus: 'won' });
    expect(updates[1]).toMatchObject({ legId: 'leg-saves', currentValue: 4, newStatus: 'won' });
  });

  it('evaluates extended NBA (P+R, Doble-Doble), Football (Doble oportunidad, Gol o Asistencia), and MLB (Run Line, Ponches)', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('basketball/nba/summary')) {
        return {
          ok: true,
          json: async () => ({
            header: {
              id: '401910200',
              competitions: [
                {
                  status: { type: { state: 'in', shortDetail: 'Q4 2:10' } },
                  competitors: [
                    { homeAway: 'home', score: '104', team: { displayName: 'Denver Nuggets' } },
                    { homeAway: 'away', score: '99', team: { displayName: 'Miami Heat' } },
                  ],
                },
              ],
            },
            boxscore: {
              players: [
                {
                  statistics: [
                    {
                      labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK'],
                      athletes: [
                        {
                          athlete: { displayName: 'Nikola Jokic' },
                          stats: ['35', '28', '11-18', '2-4', '4-4', '14', '9', '3', '2', '1'],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        };
      }
      if (url.includes('baseball/mlb/summary')) {
        return {
          ok: true,
          json: async () => ({
            header: {
              id: '401800001',
              competitions: [
                {
                  status: { type: { state: 'post', shortDetail: 'Final' } },
                  competitors: [
                    { homeAway: 'home', score: '6', team: { displayName: 'Los Angeles Dodgers', abbreviation: 'LAD' } },
                    { homeAway: 'away', score: '3', team: { displayName: 'San Diego Padres', abbreviation: 'SD' } },
                  ],
                },
              ],
            },
            boxscore: {
              players: [
                {
                  statistics: [
                    {
                      labels: ['IP', 'H', 'R', 'ER', 'BB', 'K'],
                      athletes: [
                        {
                          athlete: { displayName: 'Yoshinobu Yamamoto' },
                          stats: ['6.0', '4', '2', '2', '1', '8'],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          header: {
            id: '401879300',
            competitions: [
              {
                status: { type: { state: 'post', shortDetail: 'FT' } },
                competitors: [
                  { homeAway: 'home', score: '2', team: { displayName: 'Real Madrid' } },
                  { homeAway: 'away', score: '2', team: { displayName: 'Barcelona' } },
                ],
              },
            ],
          },
          rosters: [
            {
              roster: [
                {
                  athlete: { displayName: 'Vinicius Junior' },
                  stats: [
                    { name: 'totalGoals', value: 0 },
                    { name: 'goalAssists', value: 1 },
                    { name: 'yellowCards', value: 1 },
                    { name: 'redCards', value: 0 },
                  ],
                },
              ],
            },
          ],
        }),
      };
    });

    const updates = await runLiveCycle(
      [
        {
          id: 'leg-nba-dd',
          bet_id: 'b1',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401910200',
          player_name: 'Nikola Jokic',
          market_type: 'Doble-Doble',
          operator: '>=',
          target_value: 2,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-nba-pr',
          bet_id: 'b1',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401910200',
          player_name: 'Nikola Jokic',
          market_type: 'P+R',
          operator: '>=',
          target_value: 40,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-fut-dc',
          bet_id: 'b2',
          sport: 'football',
          league: 'LaLiga',
          match_external_id: '401879300',
          player_name: '1X',
          market_type: 'Doble oportunidad',
          operator: '=',
          target_value: 1,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-fut-ga',
          bet_id: 'b2',
          sport: 'football',
          league: 'LaLiga',
          match_external_id: '401879300',
          player_name: 'Vinicius Junior',
          market_type: 'Gol o Asistencia',
          operator: '>=',
          target_value: 1,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-mlb-rl',
          bet_id: 'b3',
          sport: 'baseball',
          league: 'MLB',
          match_external_id: '401800001',
          player_name: 'Los Angeles Dodgers',
          market_type: 'Run Line',
          operator: '>=',
          target_value: -1.5,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-mlb-k',
          bet_id: 'b3',
          sport: 'baseball',
          league: 'MLB',
          match_external_id: '401800001',
          player_name: 'Yoshinobu Yamamoto',
          market_type: 'Ponches',
          operator: '>=',
          target_value: 7,
          current_value: 0,
          status: 'live',
        },
      ],
      mockFetch as unknown as typeof fetch
    );

    expect(updates[0]).toMatchObject({ legId: 'leg-nba-dd', currentValue: 2, newStatus: 'won' });
    expect(updates[1]).toMatchObject({ legId: 'leg-nba-pr', currentValue: 42, newStatus: 'won' });
    expect(updates[2]).toMatchObject({ legId: 'leg-fut-dc', currentValue: 1, newStatus: 'won' });
    expect(updates[3]).toMatchObject({ legId: 'leg-fut-ga', currentValue: 1, newStatus: 'won' });
    expect(updates[4]).toMatchObject({ legId: 'leg-mlb-rl', currentValue: 3, newStatus: 'won' });
    expect(updates[5]).toMatchObject({ legId: 'leg-mlb-k', currentValue: 8, newStatus: 'won' });
  });

  it('detects match start, breaks, and period resumptions and formats remainingLegs accurately', () => {
    const startPush = detectMatchPhasePush({
      sport: 'nba',
      matchName: 'Clippers vs. Timberwolves',
      prevStatus: 'pending',
      newStatus: 'live',
      prevClock: null,
      newClock: '11:45 - 1st',
      matchScore: 'LAC 2 - MIN 0',
    });
    expect(startPush?.key).toBe('START');
    expect(startPush?.body).toContain('Comenzó Clippers vs. Timberwolves');

    const htPush = detectMatchPhasePush({
      sport: 'nba',
      matchName: 'Clippers vs. Timberwolves',
      prevStatus: 'live',
      newStatus: 'live',
      prevClock: '0:04 - 2nd',
      newClock: 'Halftime',
      matchScore: 'LAC 54 - MIN 51',
    });
    expect(htPush?.key).toBe('HT');
    expect(htPush?.body).toContain('Entretiempo');

    const q3Push = detectMatchPhasePush({
      sport: 'nba',
      matchName: 'Clippers vs. Timberwolves',
      prevStatus: 'live',
      newStatus: 'live',
      prevClock: 'Halftime',
      newClock: '11:30 - 3rd',
      matchScore: 'LAC 56 - MIN 51',
    });
    expect(q3Push?.key).toBe('Q3');
    expect(q3Push?.body).toContain('Volvieron al 3er cuarto');

    const secondHalfPush = detectMatchPhasePush({
      sport: 'football',
      matchName: 'Liverpool vs. Chelsea',
      prevStatus: 'live',
      newStatus: 'live',
      prevClock: 'HT',
      newClock: "46'",
      matchScore: 'LIV 1 - CHE 0',
    });
    expect(secondHalfPush?.key).toBe('2H');
    expect(secondHalfPush?.body).toContain('Volvieron al 2do tiempo');

    const msgWithRemaining = formatHumanizedPushMessage({
      event: 'leg_won',
      subjectName: 'Darius Garland',
      targetValue: 2,
      marketLabel: 'triples',
      remainingLegs: 3,
    });
    expect(msgWithRemaining.body).toContain('Faltan 3 líneas');
    expect(msgWithRemaining.body).not.toContain('Todas las líneas');
  });

  it('evaluates NBA 2PM (not PTS), FTM vs FTA, and Football fouls drawn / team corners / team double chance', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('basketball/nba/summary')) {
        return {
          ok: true,
          json: async () => ({
            header: {
              id: '401999111',
              competitions: [
                {
                  status: { type: { state: 'in', shortDetail: 'Q2 4:00' } },
                  competitors: [
                    { homeAway: 'home', score: '55', team: { displayName: 'Philadelphia 76ers' } },
                    { homeAway: 'away', score: '52', team: { displayName: 'Atlanta Hawks' } },
                  ],
                },
              ],
            },
            boxscore: {
              players: [
                {
                  statistics: [
                    {
                      labels: ['PTS', 'REB', 'OREB', 'AST', 'FG', '3PT', 'FT', 'PF'],
                      // 10 PTS, 4 FG made (1 three + 3 two-pointers = 3 2PM), 5-6 FT (5 made, 6 attempted)
                      athletes: [
                        {
                          athlete: { displayName: 'Aaron Wiggins' },
                          stats: ['10', '3', '1', '2', '4-9', '1-3', '5-6', '2'],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          header: {
            id: '401999222',
            competitions: [
              {
                status: { type: { state: 'post', shortDetail: 'FT' } },
                competitors: [
                  { homeAway: 'home', score: '1', team: { displayName: 'Chelsea FC' } },
                  { homeAway: 'away', score: '1', team: { displayName: 'Liverpool FC' } },
                ],
              },
            ],
          },
          boxscore: {
            teams: [
              {
                team: { displayName: 'Chelsea FC' },
                statistics: [{ name: 'wonCorners', displayValue: '5' }],
              },
              {
                team: { displayName: 'Liverpool FC' },
                statistics: [{ name: 'wonCorners', displayValue: '7' }],
              },
            ],
          },
          rosters: [
            {
              roster: [
                {
                  athlete: { displayName: 'Bradley Barcola' },
                  stats: [
                    { name: 'foulsSuffered', value: 2 },
                    { name: 'foulsCommitted', value: 1 },
                  ],
                },
              ],
            },
          ],
        }),
      };
    });

    const updates = await runLiveCycle(
      [
        {
          id: 'leg-2pm',
          bet_id: 'b-nba',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401999111',
          player_name: 'Aaron Wiggins',
          market_type: 'Tiros de 2 puntos',
          operator: '>=',
          target_value: 3.5,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-ftm',
          bet_id: 'b-nba',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401999111',
          player_name: 'Aaron Wiggins',
          market_type: 'Tiros libres',
          operator: '>=',
          target_value: 5.5,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-fta',
          bet_id: 'b-nba',
          sport: 'nba',
          league: 'NBA',
          match_external_id: '401999111',
          player_name: 'Aaron Wiggins',
          market_type: 'Tiros libres intentados',
          operator: '>=',
          target_value: 6,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-fd',
          bet_id: 'b-fut',
          sport: 'football',
          league: 'Premier League',
          match_external_id: '401999222',
          player_name: 'Bradley Barcola',
          market_type: 'Faltas ganadas',
          operator: '>=',
          target_value: 1,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-chelsea-corners',
          bet_id: 'b-fut',
          sport: 'football',
          league: 'Premier League',
          match_external_id: '401999222',
          player_name: 'Chelsea FC',
          market_type: 'Córners',
          operator: '>=',
          target_value: 3.5,
          current_value: 0,
          status: 'live',
        },
        {
          id: 'leg-liv-dc',
          bet_id: 'b-fut',
          sport: 'football',
          league: 'Premier League',
          match_external_id: '401999222',
          player_name: 'Liverpool FC o Empate',
          market_type: 'Doble oportunidad',
          operator: '=',
          target_value: 1,
          current_value: 0,
          status: 'live',
        },
      ],
      mockFetch as unknown as typeof fetch
    );

    // 2PM is 3 (NOT 10 PTS!), so >= 3.5 stays live
    expect(updates[0]).toMatchObject({ legId: 'leg-2pm', currentValue: 3, newStatus: 'live' });
    // FTM is 5 (NOT 6 FTA!), so >= 5.5 stays live
    expect(updates[1]).toMatchObject({ legId: 'leg-ftm', currentValue: 5, newStatus: 'live' });
    // FTA is 6, so >= 6 is won
    expect(updates[2]).toMatchObject({ legId: 'leg-fta', currentValue: 6, newStatus: 'won' });
    // Fouls drawn is 2 -> won
    expect(updates[3]).toMatchObject({ legId: 'leg-fd', currentValue: 2, newStatus: 'won' });
    // Chelsea corners only (5, not 12) -> won
    expect(updates[4]).toMatchObject({ legId: 'leg-chelsea-corners', currentValue: 5, newStatus: 'won' });
    // Liverpool or Draw (1-1) -> won
    expect(updates[5]).toMatchObject({ legId: 'leg-liv-dc', currentValue: 1, newStatus: 'won' });
  });

  it('never settles Doble oportunidad or Ganador before full time even with operator >=', () => {
    const legDc: LiveLegInput = {
      id: 'leg-dc-live',
      bet_id: 'b-dc',
      sport: 'football',
      league: 'Premier League',
      player_name: 'X2',
      market_type: 'Doble oportunidad',
      operator: '>=',
      target_value: 1,
      current_value: 0,
      status: 'live',
    };
    // Minute 1 at 0-0 -> currentValue is 1, but NOT final -> MUST stay live!
    expect(evaluateLegStatus(legDc, 1, false, true)).toBe('live');
    // Full time LIV 0 - CHE 3 -> currentValue is 0 -> MUST be lost!
    expect(evaluateLegStatus(legDc, 0, true, true)).toBe('lost');
  });
});
