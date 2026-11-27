import { describe, expect, it } from 'vitest';
import type { Bet } from '../types/cota';
import {
  applyCashOut,
  applyVoidToLeg,
  calculatePotentialPayout,
  calculateRealStakeSum,
  calculateTotalOdds,
  calculateYieldPct,
} from './finance';

const baseBet: Bet = {
  id: 'b-1',
  bookmaker_id: 'bk-1',
  status: 'live',
  is_freebet: false,
  stake: 100000,
  total_odds: 4,
  potential_payout: 400000,
  actual_payout: 0,
  share_token: 'tok-1',
  is_shared: false,
  placed_at: '2026-11-27T18:00:00Z',
  legs: [
    {
      id: 'l-1',
      bet_id: 'b-1',
      sport: 'nba',
      league: 'NBA',
      match_name: 'Lakers vs. Mavs',
      market_type: 'Puntos',
      operator: '>=',
      target_value: 30,
      current_value: 15,
      leg_odds: 2,
      status: 'live',
    },
    {
      id: 'l-2',
      bet_id: 'b-1',
      sport: 'football',
      league: 'LaLiga',
      match_name: 'Real Madrid vs. Girona',
      market_type: 'Ganador (1X2)',
      operator: '=',
      target_value: 1,
      current_value: 0,
      leg_odds: 2,
      status: 'pending',
    },
  ],
};

describe('Financial Math Rules (Gate 2 TDD)', () => {
  it('calculates Freebet net profit as (stake * total_odds) - stake and excludes from real stake sum', () => {
    const netProfit = calculatePotentialPayout(50000, 3.5, true);
    expect(netProfit).toBe(125000);

    const realStaked = calculateRealStakeSum([
      { is_freebet: true, stake: 50000 },
      { is_freebet: false, stake: 100000 },
    ]);
    expect(realStaked).toBe(100000);
  });

  it('sets void leg odds to 1.00 and recalculates total_odds and potential_payout', () => {
    const updated = applyVoidToLeg(baseBet, 'l-1');
    expect(updated.legs[0].status).toBe('void');
    expect(updated.legs[0].leg_odds).toBe(1);
    expect(updated.total_odds).toBe(2);
    expect(updated.potential_payout).toBe(200000);
  });

  it('supports adjusting Bet Builder group_odds when a leg inside the group is voided', () => {
    const betBuilderBet: Bet = {
      ...baseBet,
      groups: [
        {
          id: 'g-1',
          bet_id: 'b-1',
          is_bet_builder: true,
          group_odds: 3.2,
          match_name: 'Lakers vs. Mavs',
        },
      ],
      legs: [
        { ...baseBet.legs[0], group_id: 'g-1' },
        { ...baseBet.legs[1], group_id: 'g-1' },
      ],
    };

    const updated = applyVoidToLeg(betBuilderBet, 'l-1', 1.85);
    expect(updated.total_odds).toBe(1.85);
    expect(updated.potential_payout).toBe(185000);
  });

  it('handles Cash Out Total by closing the ticket and saving actual_payout', () => {
    const cashedOut = applyCashOut(baseBet, 175000);
    expect(cashedOut.status).toBe('cashout');
    expect(cashedOut.actual_payout).toBe(175000);
    expect(cashedOut.settled_at).toBeTruthy();
  });

  it('handles division by zero safely without NaN or Infinity', () => {
    const yieldPct = calculateYieldPct(50000, 0);
    expect(yieldPct).toBe(0);
    expect(Number.isNaN(yieldPct)).toBe(false);
    expect(Number.isFinite(yieldPct)).toBe(true);
    expect(calculateTotalOdds([])).toBe(1);
  });
});
