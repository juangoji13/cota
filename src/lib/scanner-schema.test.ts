import { describe, expect, it } from 'vitest';
import {
  deduplicateLegs,
  detectDuplicateTicket,
  ScannedTicketSchema,
  type ScannedLeg,
} from './scanner-schema';

describe('AI Scanner Zod Schema & Deduplication (Gate 2)', () => {
  it('deduplicates overlapping scrolled legs across 2+ screenshots', () => {
    const legs: ScannedLeg[] = [
      {
        sport: 'nba',
        league: 'NBA',
        match_name: 'Lakers vs. Mavericks',
        player_name: 'Luka Doncic',
        market_type: 'Puntos',
        operator: '>=',
        target_value: 30,
        leg_odds: 1.85,
        status: 'pending',
        is_bet_builder: false,
      },
      {
        sport: 'nba',
        league: 'NBA',
        match_name: 'Lakers vs. Mavericks',
        player_name: 'Luka Doncic',
        market_type: 'Puntos',
        operator: '>=',
        target_value: 30,
        leg_odds: 1.85,
        status: 'pending',
        is_bet_builder: false,
      },
      {
        sport: 'football',
        league: 'Premier League',
        match_name: 'Arsenal vs. Liverpool',
        market_type: 'Ambos anotan',
        operator: '=',
        target_value: 1,
        leg_odds: 1.62,
        status: 'pending',
        is_bet_builder: false,
      },
    ];

    const deduped = deduplicateLegs(legs);
    expect(deduped).toHaveLength(2);
  });

  it('validates settled freebet ticket and detects duplicates', () => {
    const ticket = ScannedTicketSchema.parse({
      bookmaker: 'BetPlay',
      status: 'won',
      is_freebet: true,
      stake: 50000,
      total_odds: 3.4,
      actual_payout: 120000,
      legs: [
        {
          sport: 'football',
          league: 'LaLiga',
          match_name: 'Real Madrid vs. Girona',
          market_type: 'Ganador (1X2)',
          operator: '=',
          target_value: 1,
          leg_odds: 3.4,
          status: 'won',
          is_bet_builder: false,
        },
      ],
    });

    expect(ticket.is_freebet).toBe(true);
    expect(ticket.status).toBe('won');

    const isDup = detectDuplicateTicket(ticket, [
      {
        bookmaker_name: 'BetPlay',
        stake: 50000,
        total_odds: 3.4,
        legs: [{ match_name: 'Real Madrid vs. Girona', market_type: 'Ganador (1X2)', target_value: 1 }],
      },
    ]);
    expect(isDup).toBe(true);
  });
});
