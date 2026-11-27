import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SharedBetPage } from './SharedBetPage';
import type { SharedBetPublic } from '../types/cota';

describe('SharedBetPage (/p/:token) security', () => {
  it('renders legs and odds without exposing stake, potential_payout, actual_payout, or user_id', () => {
    const publicBet: SharedBetPublic = {
      id: 'bet-1',
      status: 'live',
      is_freebet: false,
      total_odds: 4.85,
      placed_at: '2026-11-27T18:30:00Z',
      bookmaker_name: 'BetPlay',
      legs: [
        {
          id: 'leg-1',
          sport: 'nba',
          league: 'NBA',
          match_name: 'Lakers vs. Mavericks',
          player_name: 'Luka Doncic',
          market_type: 'Puntos',
          operator: '>=',
          target_value: 30,
          current_value: 31,
          leg_odds: 1.85,
          status: 'won',
        },
      ],
    };

    const { container } = render(
      <SharedBetPage token="11111111-1111-4111-8111-111111111111" initialData={publicBet} />
    );

    expect(screen.getByText(/Cuota 4\.85/i)).toBeTruthy();
    expect(screen.getByText(/Luka Doncic/i)).toBeTruthy();
    expect(container.textContent).not.toMatch(/100\.000|485\.000|stake|potential_payout|user_id/i);
  });
});
