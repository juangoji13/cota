import { describe, expect, it, vi } from 'vitest';
import {
  clearLiveCache,
  resolveMatchExternalId,
  runLiveCycle,
  type LiveLegInput,
} from './live-engine.js';
import { formatHumanizedPushMessage, sendWebPush } from './push.js';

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
});
