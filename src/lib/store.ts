import type {
  Bet,
  Bookmaker,
  MonthlyEvolutionPoint,
  PerformanceMetrics,
  PeriodFilter,
  SportBreakdown,
  SportType,
  TicketSizeStats,
  WalletSummary,
  WalletTransaction,
} from '../types/cota';
import { safeDivide } from './format';

export const DEFAULT_BOOKMAKERS: Bookmaker[] = [
  { id: 'bk-betplay', name: 'BetPlay', current_balance: 0, is_active: true, sort_order: 1 },
  { id: 'bk-rushbet', name: 'RushBet', current_balance: 0, is_active: true, sort_order: 2 },
  { id: 'bk-betano', name: 'Betano', current_balance: 0, is_active: true, sort_order: 3 },
];

export const INITIAL_BETS: Bet[] = [];

export const INITIAL_TRANSACTIONS: WalletTransaction[] = [];

export function filterBetsByPeriod(
  bets: Bet[],
  period: PeriodFilter,
  now = new Date()
): Bet[] {
  if (period === 'all') return bets;
  const start = new Date(now);
  if (period === '7d') {
    start.setDate(start.getDate() - 7);
  } else if (period === '30d') {
    start.setDate(start.getDate() - 30);
  } else if (period === 'year') {
    start.setMonth(0, 1);
    start.setHours(0, 0, 0, 0);
  }
  const cutoff = start.getTime();
  return bets.filter((b) => {
    const t = Date.parse(b.placed_at);
    return Number.isNaN(t) || t >= cutoff;
  });
}

export function isExecutedBet(b: Bet): boolean {
  return (b.execution_status ?? 'executed') === 'executed' && b.status !== 'draft' && b.status !== 'cancelled';
}

export function computeWeeklyNet(bets: Bet[], now = new Date()): number {
  const startOfWeek = new Date(now);
  const day = startOfWeek.getDay(); // 0 = Sunday, 1 = Monday
  const diffToMonday = day === 0 ? 6 : day - 1;
  startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
  startOfWeek.setHours(0, 0, 0, 0);
  const cutoff = startOfWeek.getTime();

  return bets
    .filter((b) => {
      if (!isExecutedBet(b)) return false;
      if (!['won', 'lost', 'cashout', 'void'].includes(b.status)) return false;
      const t = Date.parse(b.placed_at);
      return !Number.isNaN(t) && t >= cutoff;
    })
    .reduce((sum, b) => sum + b.actual_payout - (b.is_freebet ? 0 : b.stake), 0);
}

export function computeWalletSummary(
  bookmakers: Bookmaker[],
  transactions: WalletTransaction[],
  bets: Bet[]
): WalletSummary {
  const currentYear = new Date().getFullYear();
  const isCurrentYear = (iso: string) => {
    const year = new Date(iso).getFullYear();
    return Number.isNaN(year) || year === currentYear;
  };

  const available_balance = bookmakers
    .filter((b) => b.is_active)
    .reduce((sum, b) => sum + b.current_balance, 0);
  const deposits = transactions
    .filter((t) => t.type === 'deposit' && isCurrentYear(t.created_at))
    .reduce((sum, t) => sum + t.amount, 0);
  const withdrawals = transactions
    .filter((t) => t.type === 'withdrawal' && isCurrentYear(t.created_at))
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);

  const settled = bets.filter((b) => isExecutedBet(b) && ['won', 'lost', 'cashout', 'void'].includes(b.status));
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
  const executedBets = bets.filter(isExecutedBet);
  const wallet = computeWalletSummary(bookmakers, transactions, executedBets);
  const settled = executedBets.filter((b) => ['won', 'lost', 'cashout', 'void'].includes(b.status));
  const activeBets = executedBets.filter((b) => b.status === 'pending' || b.status === 'live');
  const settledReal = settled.filter((b) => !b.is_freebet);
  const realStaked = settledReal.reduce((s, b) => s + b.stake, 0);
  const wonBets = settled.filter((b) => b.status === 'won');
  const lostBets = settled.filter((b) => b.status === 'lost');
  const cashoutBets = settled.filter((b) => b.status === 'cashout');

  const allLegs = executedBets.flatMap((b) => b.legs);
  const resolvedLegs = allLegs.filter((l) => l.status === 'won' || l.status === 'lost');
  const wonLegs = resolvedLegs.filter((l) => l.status === 'won');

  const sportLabels: Array<{ sport: SportType; label: string }> = [
    { sport: 'nba', label: 'NBA' },
    { sport: 'football', label: 'Fútbol' },
    { sport: 'baseball', label: 'Béisbol' },
  ];

  const sportBreakdown: SportBreakdown[] = sportLabels.map(({ sport, label }) => {
    const legs = resolvedLegs.filter((l) => l.sport === sport);
    const won = legs.filter((l) => l.status === 'won').length;
    return {
      sport,
      label,
      hit_rate_pct: safeDivide(won * 100, legs.length),
      won_legs: won,
      total_legs: legs.length,
    };
  });

  const nbaHitRate = sportBreakdown.find((s) => s.sport === 'nba')?.hit_rate_pct ?? 0;
  const footballHitRate = sportBreakdown.find((s) => s.sport === 'football')?.hit_rate_pct ?? 0;
  const baseballHitRate = sportBreakdown.find((s) => s.sport === 'baseball')?.hit_rate_pct ?? 0;

  const ticketBuckets: Array<{
    bucket: TicketSizeStats['bucket'];
    label: string;
    match: (len: number) => boolean;
  }> = [
    { bucket: 'single', label: 'Simples (1 línea)', match: (len) => len <= 1 },
    { bucket: 'combo', label: 'Combinadas (2–3)', match: (len) => len >= 2 && len <= 3 },
    { bucket: 'long', label: 'Parlays (4+)', match: (len) => len >= 4 },
  ];

  const ticketSizeBreakdown: TicketSizeStats[] = ticketBuckets.map(({ bucket, label, match }) => {
    const groupBets = settled.filter((b) => match(b.legs.length));
    const won = groupBets.filter((b) => b.status === 'won').length;
    const decisive = groupBets.filter((b) => b.status === 'won' || b.status === 'lost').length;
    const payout = groupBets.reduce((s, b) => s + b.actual_payout, 0);
    const stake = groupBets.filter((b) => !b.is_freebet).reduce((s, b) => s + b.stake, 0);
    return {
      bucket,
      label,
      total: groupBets.length,
      won,
      win_rate_pct: safeDivide(won * 100, decisive),
      net_profit: payout - stake,
    };
  });

  const marketMap = new Map<string, { won: number; total: number; unitProfit: number }>();
  for (const leg of resolvedLegs) {
    const entry = marketMap.get(leg.market_type) ?? { won: 0, total: 0, unitProfit: 0 };
    entry.total += 1;
    if (leg.status === 'won') {
      entry.won += 1;
      entry.unitProfit += Math.max(0, (leg.leg_odds || 1) - 1);
    } else {
      entry.unitProfit -= 1;
    }
    marketMap.set(leg.market_type, entry);
  }

  const eligibleMarkets = Array.from(marketMap.entries())
    .filter(([, v]) => v.total >= 3)
    .map(([market_type, v]) => ({
      market_type,
      hit_rate: safeDivide(v.won * 100, v.total),
      total: v.total,
      net_pct: safeDivide(v.unitProfit * 100, v.total),
    }))
    .sort((a, b) => b.net_pct - a.net_pct || b.total - a.total);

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
    net_profit: wallet.net_in_play,
    total_staked: realStaked,
    avg_stake: safeDivide(realStaked, settledReal.length),
    deposit_growth_pct: safeDivide(wallet.year_balance * 100, wallet.deposits),
    avg_played_odds: safeDivide(
      settled.reduce((s, b) => s + b.total_odds, 0),
      settled.length
    ),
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
    in_play_count: activeBets.length,
    in_play_stake: activeBets.filter((b) => !b.is_freebet).reduce((s, b) => s + b.stake, 0),
    in_play_potential: activeBets.reduce((s, b) => s + b.potential_payout, 0),
    nba_hit_rate_pct: nbaHitRate,
    football_hit_rate_pct: footballHitRate,
    baseball_hit_rate_pct: baseballHitRate,
    sport_breakdown: sportBreakdown,
    ticket_size_breakdown: ticketSizeBreakdown,
    best_market: eligibleMarkets[0] ?? null,
    weak_market: eligibleMarkets.length >= 2 ? eligibleMarkets[eligibleMarkets.length - 1] : null,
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
    if (!isExecutedBet(b) || !['won', 'lost', 'cashout', 'void'].includes(b.status)) continue;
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
