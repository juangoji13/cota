export type BookmakerName = 'BetPlay' | 'RushBet' | 'Betano' | string;

export type BetStatus = 'pending' | 'live' | 'won' | 'lost' | 'cashout' | 'void';
export type LegStatus = 'pending' | 'live' | 'won' | 'lost' | 'void';
export type SportType = 'nba' | 'football' | 'baseball';
export type MarketOperator = '>=' | '<=' | '=';

export interface Bookmaker {
  id: string;
  user_id?: string;
  name: BookmakerName;
  current_balance: number;
  is_active: boolean;
  sort_order: number;
}

export interface BetLeg {
  id: string;
  bet_id: string;
  group_id?: string | null;
  sport: SportType;
  league: string;
  match_external_id?: string | null;
  match_name: string;
  player_name?: string | null;
  market_type: string;
  operator: MarketOperator;
  target_value: number;
  current_value: number;
  leg_odds: number;
  status: LegStatus;
  match_clock?: string | null;
  match_score?: string | null;
  notified_at?: string | null;
}

export interface BetGroup {
  id: string;
  bet_id: string;
  is_bet_builder: boolean;
  group_odds: number;
  match_external_id?: string | null;
  match_name: string;
}

export interface Bet {
  id: string;
  user_id?: string;
  bookmaker_id: string;
  bookmaker_name?: string;
  status: BetStatus;
  is_freebet: boolean;
  stake: number;
  total_odds: number;
  potential_payout: number;
  actual_payout: number;
  share_token: string;
  is_shared: boolean;
  placed_at: string;
  settled_at?: string | null;
  groups?: BetGroup[];
  legs: BetLeg[];
}

export type WalletTxType =
  | 'deposit'
  | 'withdrawal'
  | 'stake'
  | 'payout'
  | 'cashout'
  | 'void_refund';

export interface WalletTransaction {
  id: string;
  bookmaker_id: string;
  bookmaker_name?: string;
  bet_id?: string | null;
  type: WalletTxType;
  amount: number;
  created_at: string;
}

export interface WalletSummary {
  available_balance: number;
  by_bookmaker: Bookmaker[];
  deposits: number;
  withdrawals: number;
  year_balance: number;
  net_in_play: number;
}

export interface PerformanceMetrics {
  yield_pct: number;
  deposit_growth_pct: number;
  avg_won_odds: number;
  won_count: number;
  lost_count: number;
  cashout_count: number;
  cashout_recovered: number;
  win_rate_pct: number;
  legs_hit_rate_pct: number;
  avg_won_legs: number;
  nba_hit_rate_pct: number;
  football_hit_rate_pct: number;
  best_market: { market_type: string; hit_rate: number; total: number } | null;
  weak_market: { market_type: string; hit_rate: number; total: number } | null;
  bookmaker_ranking: Array<{ name: string; net_profit: number; total_bets: number }>;
  freebet_profit: number;
  current_streak?: number;
  best_streak?: number;
  best_hit: { id: string; total_odds: number; net_profit: number; placed_at: string } | null;
}

export interface MonthlyEvolutionPoint {
  month: string;
  net_balance: number;
  total_bets: number;
}

export interface SharedBetPublic {
  id: string;
  status: BetStatus;
  is_freebet: boolean;
  total_odds: number;
  placed_at: string;
  settled_at?: string | null;
  bookmaker_name: string;
  legs: Array<{
    id: string;
    sport: SportType;
    league: string;
    match_name: string;
    player_name?: string | null;
    market_type: string;
    operator: MarketOperator;
    target_value: number;
    current_value: number;
    leg_odds: number;
    status: LegStatus;
  }>;
}
