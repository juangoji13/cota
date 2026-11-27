import { describe, expect, it, vi } from 'vitest';
import { clearLiveCache, runLiveCycle, type LiveLegInput } from './live-engine.js';
import { formatHumanizedPushMessage, sendWebPush } from './push.js';

describe('Live Worker & Web Push (Gate 3)', () => {
  it('stays in sleep mode with 0 network requests when there are no active legs', async () => {
    const mockFetch = vi.fn();
    const updates = await runLiveCycle([], mockFetch as unknown as typeof fetch);
    expect(updates).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('validates NBA CDN & ESPN Football responses with Zod and evaluates leg wins', async () => {
    clearLiveCache();
    const mockFetch = vi.fn(async (url: string) => {
      if (url.includes('cdn.nba.com')) {
        return {
          ok: true,
          json: async () => ({
            game: {
              gameId: '0022600301',
              gameStatus: 2,
              homeTeam: {
                teamName: 'Lakers',
                score: 98,
                players: [
                  {
                    name: 'Luka Doncic',
                    statistics: {
                      points: 31,
                      reboundsTotal: 8,
                      assists: 7,
                      threePointersMade: 4,
                    },
                  },
                ],
              },
              awayTeam: { teamName: 'Mavericks', score: 95, players: [] },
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
        match_external_id: '0022600301',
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
    expect(updates[0]).toEqual({ legId: 'leg-1', currentValue: 31, newStatus: 'won' });
    expect(updates[1]).toEqual({ legId: 'leg-2', currentValue: 1, newStatus: 'live' });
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
        game: {
          gameId: '0022600302',
          gameStatus: 2,
          homeTeam: {
            teamName: 'Nuggets',
            score: 88,
            players: [
              {
                name: 'Nikola Jokić',
                statistics: { points: 28, reboundsTotal: 11, assists: 9, threePointersMade: 2 },
              },
            ],
          },
          awayTeam: { teamName: 'Suns', score: 85, players: [] },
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
          match_external_id: '0022600302',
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

    expect(updates).toEqual([{ legId: 'leg-accent', currentValue: 28, newStatus: 'lost' }]);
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

    expect(updates).toEqual([{ legId: 'leg-corners', currentValue: 11, newStatus: 'won' }]);
  });
});
