export type BookmakerName = 'BetPlay' | 'RushBet' | 'Betano' | string;

export type PeriodFilter = '7d' | '30d' | 'year' | 'all';

export type BetStatus =
  | 'draft'
  | 'pending'
  | 'live'
  | 'won'
  | 'lost'
  | 'cashout'
  | 'void'
  | 'cancelled';
export type BetSource = 'manual' | 'scanner' | 'nba_analytics';
export type ExecutionStatus = 'draft' | 'executed' | 'voided';
export type PredictionStatus = 'active' | 'converted' | 'discarded' | 'expired';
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
  selection_label?: string | null;
  player_id?: string | null;
  team_id?: string | null;
  odds_source?: string | null;
  odds_timestamp?: string | null;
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
  bookmaker_id: string | null;
  bookmaker_name?: string;
  status: BetStatus;
  source?: BetSource;
  external_reference?: string | null;
  execution_status?: ExecutionStatus;
  prediction_status?: PredictionStatus | null;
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

export interface SportBreakdown {
  sport: SportType;
  label: string;
  hit_rate_pct: number;
  won_legs: number;
  total_legs: number;
}

export interface TicketSizeStats {
  bucket: 'single' | 'combo' | 'long';
  label: string;
  total: number;
  won: number;
  win_rate_pct: number;
  net_profit: number;
}

export interface PerformanceMetrics {
  yield_pct: number;
  net_profit: number;
  total_staked: number;
  avg_stake: number;
  deposit_growth_pct: number;
  avg_played_odds: number;
  avg_won_odds: number;
  won_count: number;
  lost_count: number;
  cashout_count: number;
  cashout_recovered: number;
  win_rate_pct: number;
  legs_hit_rate_pct: number;
  avg_won_legs: number;
  in_play_count: number;
  in_play_stake: number;
  in_play_potential: number;
  nba_hit_rate_pct: number;
  football_hit_rate_pct: number;
  baseball_hit_rate_pct: number;
  sport_breakdown: SportBreakdown[];
  ticket_size_breakdown: TicketSizeStats[];
  best_market: { market_type: string; hit_rate: number; total: number; net_pct: number } | null;
  weak_market: { market_type: string; hit_rate: number; total: number; net_pct: number } | null;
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
