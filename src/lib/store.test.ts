import { describe, expect, it } from 'vitest';
import type { Bet, Bookmaker, WalletTransaction } from '../types/cota';
import { computePerformanceMetrics, computeWalletSummary, computeWeeklyNet, filterBetsByPeriod } from './store';

const BOOKMAKERS: Bookmaker[] = [
  { id: 'bk-1', name: 'BetPlay', current_balance: 50000, is_active: true, sort_order: 1 },
  { id: 'bk-2', name: 'Betano', current_balance: 0, is_active: true, sort_order: 2 },
];

describe('store analytics & wallet summary', () => {
  it('filters deposits and withdrawals by the current calendar year', () => {
    const currentYear = new Date().getFullYear();
    const txs: WalletTransaction[] = [
      {
        id: 'tx-old',
        bookmaker_id: 'bk-1',
        type: 'deposit',
        amount: 999999,
        created_at: `${currentYear - 1}-12-20T12:00:00Z`,
      },
      {
        id: 'tx-cur',
        bookmaker_id: 'bk-1',
        type: 'deposit',
        amount: 100000,
        created_at: `${currentYear}-03-10T12:00:00Z`,
      },
      {
        id: 'tx-w',
        bookmaker_id: 'bk-1',
        type: 'withdrawal',
        amount: 20000,
        created_at: `${currentYear}-04-10T12:00:00Z`,
      },
    ];

    const summary = computeWalletSummary(BOOKMAKERS, txs, []);
    expect(summary.deposits).toBe(100000);
    expect(summary.withdrawals).toBe(20000);
    expect(summary.year_balance).toBe(50000 + 20000 - 100000);
  });

  it('computes sport breakdown including baseball, ticket size buckets, and in-play risk', () => {
    const now = new Date().toISOString();
    const bets: Bet[] = [
      {
        id: 'b-1',
        bookmaker_id: 'bk-1',
        status: 'won',
        is_freebet: false,
        stake: 20000,
        total_odds: 2.0,
        potential_payout: 40000,
        actual_payout: 40000,
        share_token: 't1',
        is_shared: false,
        placed_at: now,
        legs: [
          {
            id: 'l-1',
            bet_id: 'b-1',
            sport: 'baseball',
            league: 'MLB',
            match_name: 'Yankees vs Red Sox',
            market_type: 'Ponches',
            operator: '>=',
            target_value: 6,
            current_value: 8,
            leg_odds: 2.0,
            status: 'won',
          },
        ],
      },
      {
        id: 'b-2',
        bookmaker_id: 'bk-2',
        status: 'lost',
        is_freebet: false,
        stake: 10000,
        total_odds: 8.5,
        potential_payout: 85000,
        actual_payout: 0,
        share_token: 't2',
        is_shared: false,
        placed_at: now,
        legs: [
          {
            id: 'l-2',
            bet_id: 'b-2',
            sport: 'nba',
            league: 'NBA',
            match_name: 'A vs B',
            market_type: 'Puntos',
            operator: '>=',
            target_value: 20,
            current_value: 22,
            leg_odds: 1.8,
            status: 'won',
          },
          {
            id: 'l-3',
            bet_id: 'b-2',
            sport: 'football',
            league: 'EPL',
            match_name: 'C vs D',
            market_type: 'Goles',
            operator: '>=',
            target_value: 2.5,
            current_value: 1,
            leg_odds: 2.1,
            status: 'lost',
          },
          {
            id: 'l-4',
            bet_id: 'b-2',
            sport: 'nba',
            league: 'NBA',
            match_name: 'E vs F',
            market_type: 'Puntos',
            operator: '>=',
            target_value: 15,
            current_value: 18,
            leg_odds: 1.5,
            status: 'won',
          },
          {
            id: 'l-5',
            bet_id: 'b-2',
            sport: 'nba',
            league: 'NBA',
            match_name: 'G vs H',
            market_type: 'Puntos',
            operator: '>=',
            target_value: 10,
            current_value: 12,
            leg_odds: 1.5,
            status: 'won',
          },
        ],
      },
      {
        id: 'b-3',
        bookmaker_id: 'bk-1',
        status: 'live',
        is_freebet: false,
        stake: 15000,
        total_odds: 3.0,
        potential_payout: 45000,
        actual_payout: 0,
        share_token: 't3',
        is_shared: false,
        placed_at: now,
        legs: [
          {
            id: 'l-6',
            bet_id: 'b-3',
            sport: 'football',
            league: 'UCL',
            match_name: 'Real Madrid vs Bayern',
            market_type: 'Ganador',
            operator: '=',
            target_value: 1,
            current_value: 0,
            leg_odds: 3.0,
            status: 'live',
          },
        ],
      },
    ];

    const metrics = computePerformanceMetrics(BOOKMAKERS, [], bets);
    expect(metrics.total_staked).toBe(30000);
    expect(metrics.net_profit).toBe(10000);
    expect(metrics.avg_stake).toBe(15000);
    expect(metrics.in_play_count).toBe(1);
    expect(metrics.in_play_stake).toBe(15000);
    expect(metrics.in_play_potential).toBe(45000);
    expect(metrics.baseball_hit_rate_pct).toBe(100);
    expect(metrics.nba_hit_rate_pct).toBe(100);
    expect(metrics.football_hit_rate_pct).toBe(0);
    expect(metrics.best_market?.market_type).toBe('Puntos');

    const singles = metrics.ticket_size_breakdown.find((b) => b.bucket === 'single');
    const longs = metrics.ticket_size_breakdown.find((b) => b.bucket === 'long');
    expect(singles?.net_profit).toBe(20000);
    expect(longs?.net_profit).toBe(-10000);
    expect(metrics.best_market?.net_pct).toBeGreaterThan(0);
  });

  it('filters bets by period and computes weekly net balance', () => {
    const now = new Date('2026-12-02T18:00:00Z'); // Wednesday
    const mondayBet: Bet = {
      id: 'w-1',
      bookmaker_id: 'bk-1',
      status: 'lost',
      is_freebet: false,
      stake: 25000,
      total_odds: 2.0,
      potential_payout: 50000,
      actual_payout: 0,
      share_token: 'w1',
      is_shared: false,
      placed_at: '2026-11-30T15:00:00Z', // Monday same week
      legs: [],
    };
    const oldBet: Bet = {
      ...mondayBet,
      id: 'old-1',
      placed_at: '2026-10-15T15:00:00Z',
    };

    expect(filterBetsByPeriod([mondayBet, oldBet], '7d', now)).toHaveLength(1);
    expect(filterBetsByPeriod([mondayBet, oldBet], '30d', now)).toHaveLength(1);
    expect(filterBetsByPeriod([mondayBet, oldBet], 'all', now)).toHaveLength(2);
    expect(computeWeeklyNet([mondayBet, oldBet], now)).toBe(-25000);
  });

  it('excludes draft and non-executed predictions from wallet and performance metrics', () => {
    const now = new Date().toISOString();
    const draftPrediction: Bet = {
      id: 'draft-1',
      bookmaker_id: null,
      status: 'draft',
      source: 'nba_analytics',
      execution_status: 'draft',
      prediction_status: 'active',
      is_freebet: false,
      stake: 50000,
      total_odds: 3.5,
      potential_payout: 175000,
      actual_payout: 175000,
      share_token: 'd1',
      is_shared: false,
      placed_at: now,
      legs: [
        {
          id: 'dl-1',
          bet_id: 'draft-1',
          sport: 'nba',
          league: 'NBA',
          match_name: 'LAL vs BOS',
          market_type: 'Puntos',
          operator: '>=',
          target_value: 25,
          current_value: 30,
          leg_odds: 3.5,
          status: 'won',
        },
      ],
    };

    const wallet = computeWalletSummary(BOOKMAKERS, [], [draftPrediction]);
    const perf = computePerformanceMetrics(BOOKMAKERS, [], [draftPrediction]);
    expect(wallet.net_in_play).toBe(0);
    expect(perf.won_count).toBe(0);
    expect(perf.yield_pct).toBe(0);
    expect(perf.in_play_stake).toBe(0);
    expect(computeWeeklyNet([draftPrediction])).toBe(0);
  });
});
