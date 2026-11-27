import type {
  Bet,
  Bookmaker,
  MonthlyEvolutionPoint,
  PerformanceMetrics,
  WalletSummary,
  WalletTransaction,
} from '../types/cota';
import { safeDivide } from './format';

export const DEFAULT_BOOKMAKERS: Bookmaker[] = [
  { id: 'bk-betplay', name: 'BetPlay', current_balance: 540000, is_active: true, sort_order: 1 },
  { id: 'bk-rushbet', name: 'RushBet', current_balance: 380000, is_active: true, sort_order: 2 },
  { id: 'bk-betano', name: 'Betano', current_balance: 320000, is_active: true, sort_order: 3 },
];

export const INITIAL_BETS: Bet[] = [
  {
    id: 'bet-live-1',
    bookmaker_id: 'bk-betplay',
    bookmaker_name: 'BetPlay',
    status: 'live',
    is_freebet: false,
    stake: 100000,
    total_odds: 4.85,
    potential_payout: 485000,
    actual_payout: 0,
    share_token: '11111111-1111-4111-8111-111111111111',
    is_shared: true,
    placed_at: '2026-11-27T18:30:00Z',
    legs: [
      {
        id: 'leg-1',
        bet_id: 'bet-live-1',
        sport: 'nba',
        league: 'NBA',
        match_external_id: '0022600301',
        match_name: 'Lakers vs. Mavericks',
        player_name: 'Luka Doncic',
        market_type: 'Puntos',
        operator: '>=',
        target_value: 30,
        current_value: 31,
        leg_odds: 1.85,
        status: 'won',
      },
      {
        id: 'leg-2',
        bet_id: 'bet-live-1',
        sport: 'nba',
        league: 'NBA',
        match_external_id: '0022600301',
        match_name: 'Lakers vs. Mavericks',
        player_name: 'LeBron James',
        market_type: 'Asistencias',
        operator: '>=',
        target_value: 8,
        current_value: 6,
        leg_odds: 1.72,
        status: 'live',
      },
      {
        id: 'leg-3',
        bet_id: 'bet-live-1',
        sport: 'football',
        league: 'Premier League',
        match_external_id: '401662201',
        match_name: 'Arsenal vs. Liverpool',
        market_type: 'Ambos anotan',
        operator: '=',
        target_value: 1,
        current_value: 1,
        leg_odds: 1.52,
        status: 'won',
      },
    ],
  },
  {
    id: 'bet-won-1',
    bookmaker_id: 'bk-rushbet',
    bookmaker_name: 'RushBet',
    status: 'won',
    is_freebet: false,
    stake: 80000,
    total_odds: 3.4,
    potential_payout: 272000,
    actual_payout: 272000,
    share_token: '22222222-2222-4222-8222-222222222222',
    is_shared: false,
    placed_at: '2026-11-24T20:00:00Z',
    settled_at: '2026-11-24T23:15:00Z',
    legs: [
      {
        id: 'leg-4',
        bet_id: 'bet-won-1',
        sport: 'football',
        league: 'LaLiga',
        match_name: 'Real Madrid vs. Girona',
        market_type: 'Ganador (1X2)',
        operator: '=',
        target_value: 1,
        current_value: 1,
        leg_odds: 1.65,
        status: 'won',
      },
      {
        id: 'leg-5',
        bet_id: 'bet-won-1',
        sport: 'nba',
        league: 'NBA',
        match_name: 'Celtics vs. Knicks',
        player_name: 'Jayson Tatum',
        market_type: 'Triples',
        operator: '>=',
        target_value: 3,
        current_value: 4,
        leg_odds: 2.06,
        status: 'won',
      },
    ],
  },
];

export const INITIAL_TRANSACTIONS: WalletTransaction[] = [
  {
    id: 'tx-1',
    bookmaker_id: 'bk-betplay',
    bookmaker_name: 'BetPlay',
    type: 'deposit',
    amount: 500000,
    created_at: '2026-01-05T10:00:00Z',
  },
  {
    id: 'tx-2',
    bookmaker_id: 'bk-rushbet',
    bookmaker_name: 'RushBet',
    type: 'deposit',
    amount: 300000,
    created_at: '2026-01-12T14:20:00Z',
  },
  {
    id: 'tx-3',
    bookmaker_id: 'bk-betano',
    bookmaker_name: 'Betano',
    type: 'deposit',
    amount: 320000,
    created_at: '2026-02-02T09:15:00Z',
  },
];

export function computeWalletSummary(
  bookmakers: Bookmaker[],
  transactions: WalletTransaction[],
  bets: Bet[]
): WalletSummary {
  const available_balance = bookmakers
    .filter((b) => b.is_active)
    .reduce((sum, b) => sum + b.current_balance, 0);
  const deposits = transactions
    .filter((t) => t.type === 'deposit')
    .reduce((sum, t) => sum + t.amount, 0);
  const withdrawals = transactions
    .filter((t) => t.type === 'withdrawal')
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);

  const settled = bets.filter((b) => ['won', 'lost', 'cashout', 'void'].includes(b.status));
  const actualPayout = settled.reduce((sum, b) => sum + b.actual_payout, 0);
  const realStake = settled
    .filter((b) => !b.is_freebet)
    .reduce((sum, b) => sum + b.stake, 0);

  return {
    available_balance,
    by_bookmaker: [...bookmakers].sort((a, b) => a.sort_order - b.sort_order),
    deposits,
    withdrawals,
    year_balance: available_balance + withdrawals - deposits,
    net_in_play: actualPayout - realStake,
  };
}

export function computePerformanceMetrics(
  bookmakers: Bookmaker[],
  transactions: WalletTransaction[],
  bets: Bet[]
): PerformanceMetrics {
  const wallet = computeWalletSummary(bookmakers, transactions, bets);
  const settled = bets.filter((b) => ['won', 'lost', 'cashout', 'void'].includes(b.status));
  const realStaked = settled.filter((b) => !b.is_freebet).reduce((s, b) => s + b.stake, 0);
  const wonBets = settled.filter((b) => b.status === 'won');
  const lostBets = settled.filter((b) => b.status === 'lost');
  const cashoutBets = settled.filter((b) => b.status === 'cashout');

  const allLegs = bets.flatMap((b) => b.legs);
  const resolvedLegs = allLegs.filter((l) => l.status === 'won' || l.status === 'lost');
  const wonLegs = resolvedLegs.filter((l) => l.status === 'won');

  const nbaLegs = resolvedLegs.filter((l) => l.sport === 'nba');
  const footballLegs = resolvedLegs.filter((l) => l.sport === 'football');

  const marketMap = new Map<string, { won: number; total: number }>();
  for (const leg of resolvedLegs) {
    const entry = marketMap.get(leg.market_type) ?? { won: 0, total: 0 };
    entry.total += 1;
    if (leg.status === 'won') entry.won += 1;
    marketMap.set(leg.market_type, entry);
  }

  const eligibleMarkets = Array.from(marketMap.entries())
    .filter(([, v]) => v.total >= 5)
    .map(([market_type, v]) => ({
      market_type,
      hit_rate: safeDivide(v.won * 100, v.total),
      total: v.total,
    }))
    .sort((a, b) => b.hit_rate - a.hit_rate);

  const bookmakerRanking = bookmakers
    .map((bk) => {
      const bkBets = settled.filter((b) => b.bookmaker_id === bk.id);
      const payout = bkBets.reduce((s, b) => s + b.actual_payout, 0);
      const stake = bkBets.filter((b) => !b.is_freebet).reduce((s, b) => s + b.stake, 0);
      return { name: bk.name, net_profit: payout - stake, total_bets: bkBets.length };
    })
    .sort((a, b) => b.net_profit - a.net_profit);

  const bestHitBet = [...wonBets].sort((a, b) => {
    const profitA = a.is_freebet ? a.actual_payout : a.actual_payout - a.stake;
    const profitB = b.is_freebet ? b.actual_payout : b.actual_payout - b.stake;
    return profitB - profitA;
  })[0];

  // Current & best streak
  let currentStreak = 0;
  let bestStreak = 0;
  let running = 0;
  const ordered = [...settled]
    .filter((b) => b.status === 'won' || b.status === 'lost')
    .sort((a, b) => Date.parse(a.placed_at) - Date.parse(b.placed_at));
  for (const b of ordered) {
    if (b.status === 'won') {
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }
  }
  currentStreak = running;

  return {
    yield_pct: safeDivide(wallet.net_in_play * 100, realStaked),
    deposit_growth_pct: safeDivide(wallet.year_balance * 100, wallet.deposits),
    avg_won_odds: safeDivide(
      wonBets.reduce((s, b) => s + b.total_odds, 0),
      wonBets.length
    ),
    won_count: wonBets.length,
    lost_count: lostBets.length,
    cashout_count: cashoutBets.length,
    cashout_recovered: cashoutBets.reduce((s, b) => s + b.actual_payout, 0),
    win_rate_pct: safeDivide(wonBets.length * 100, wonBets.length + lostBets.length),
    legs_hit_rate_pct: safeDivide(wonLegs.length * 100, resolvedLegs.length),
    avg_won_legs: safeDivide(
      wonBets.reduce((s, b) => s + b.legs.length, 0),
      wonBets.length
    ),
    nba_hit_rate_pct: safeDivide(
      nbaLegs.filter((l) => l.status === 'won').length * 100,
      nbaLegs.length
    ),
    football_hit_rate_pct: safeDivide(
      footballLegs.filter((l) => l.status === 'won').length * 100,
      footballLegs.length
    ),
    best_market: eligibleMarkets[0] ?? null,
    weak_market: eligibleMarkets.length > 0 ? eligibleMarkets[eligibleMarkets.length - 1] : null,
    bookmaker_ranking: bookmakerRanking,
    freebet_profit: settled
      .filter((b) => b.is_freebet && (b.status === 'won' || b.status === 'cashout'))
      .reduce((s, b) => s + b.actual_payout, 0),
    current_streak: currentStreak,
    best_streak: bestStreak,
    best_hit: bestHitBet
      ? {
          id: bestHitBet.id,
          total_odds: bestHitBet.total_odds,
          net_profit: bestHitBet.is_freebet
            ? bestHitBet.actual_payout
            : bestHitBet.actual_payout - bestHitBet.stake,
          placed_at: bestHitBet.placed_at,
        }
      : null,
  };
}

export function computeMonthlyEvolution(bets: Bet[]): MonthlyEvolutionPoint[] {
  const map = new Map<string, { net_balance: number; total_bets: number }>();
  for (const b of bets) {
    if (!['won', 'lost', 'cashout', 'void'].includes(b.status)) continue;
    const month = b.placed_at.slice(0, 7);
    const entry = map.get(month) ?? { net_balance: 0, total_bets: 0 };
    entry.net_balance += b.actual_payout - (b.is_freebet ? 0 : b.stake);
    entry.total_bets += 1;
    map.set(month, entry);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, ...v }));
}
