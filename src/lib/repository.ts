import {
  DEFAULT_BOOKMAKERS,
  INITIAL_BETS,
  INITIAL_TRANSACTIONS,
} from './store';
import { isSupabaseConfigured, supabase } from './supabase';
import type { Bet, Bookmaker, WalletTransaction } from '../types/cota';

const LOCAL_STORAGE_KEY = 'cota:local-state:v2';

export interface AppDataState {
  bookmakers: Bookmaker[];
  bets: Bet[];
  transactions: WalletTransaction[];
  privacyMode: boolean;
  weeklyLossLimit?: number;
}

export function loadLocalAppState(): AppDataState {
  if (isSupabaseConfigured) {
    return {
      bookmakers: [],
      bets: [],
      transactions: [],
      privacyMode: false,
      weeklyLossLimit: 0,
    };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppDataState>;
      return {
        bookmakers: parsed.bookmakers ?? DEFAULT_BOOKMAKERS,
        bets: parsed.bets ?? INITIAL_BETS,
        transactions: parsed.transactions ?? INITIAL_TRANSACTIONS,
        privacyMode: Boolean(parsed.privacyMode),
        weeklyLossLimit: Number(parsed.weeklyLossLimit) || 0,
      };
    }
  } catch {
    // Fallback to initial defaults
  }
  return {
    bookmakers: DEFAULT_BOOKMAKERS,
    bets: INITIAL_BETS,
    transactions: INITIAL_TRANSACTIONS,
    privacyMode: false,
    weeklyLossLimit: 0,
  };
}

export function saveLocalAppState(state: AppDataState) {
  if (isSupabaseConfigured) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchRemoteAppState(): Promise<AppDataState | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return null;

  const [bkRes, betsRes, txRes, profRes] = await Promise.all([
    supabase.from('bookmakers').select('*').order('sort_order', { ascending: true }),
    supabase
      .from('bets')
      .select('*, bet_legs(*), bet_groups(*)')
      .order('placed_at', { ascending: false }),
    supabase
      .from('wallet_transactions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase.from('profiles').select('privacy_mode, weekly_loss_limit').eq('id', userRes.user.id).single(),
  ]);

  let bookmakers = (bkRes.data ?? []) as Bookmaker[];
  if (bookmakers.length === 0) {
    await supabase
      .from('profiles')
      .upsert({ id: userRes.user.id, display_name: 'Jugador' }, { onConflict: 'id', ignoreDuplicates: true });
    await supabase.from('bookmakers').insert([
      { user_id: userRes.user.id, name: 'BetPlay', sort_order: 1 },
      { user_id: userRes.user.id, name: 'RushBet', sort_order: 2 },
      { user_id: userRes.user.id, name: 'Betano', sort_order: 3 },
    ]);
    const retryBk = await supabase
      .from('bookmakers')
      .select('*')
      .order('sort_order', { ascending: true });
    bookmakers = (retryBk.data ?? []) as Bookmaker[];
  }
  const bkNameMap = new Map(bookmakers.map((b) => [b.id, b.name]));

  const bets: Bet[] = (betsRes.data ?? []).map((row: Record<string, unknown>) => ({
    ...(row as unknown as Bet),
    bookmaker_name: bkNameMap.get(String(row.bookmaker_id)) ?? 'Casa',
    legs: ((row.bet_legs as Bet['legs']) ?? []),
    groups: ((row.bet_groups as Bet['groups']) ?? []),
  }));

  const transactions: WalletTransaction[] = (txRes.data ?? []).map(
    (tx: Record<string, unknown>) => ({
      ...(tx as unknown as WalletTransaction),
      bookmaker_name: bkNameMap.get(String(tx.bookmaker_id)) ?? 'Casa',
    })
  );

  return {
    bookmakers,
    bets,
    transactions,
    privacyMode: Boolean(profRes.data?.privacy_mode),
    weeklyLossLimit: Number((profRes.data as { weekly_loss_limit?: number } | null)?.weekly_loss_limit) || 0,
  };
}

export async function placeBetRemote(bet: Bet): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data, error } = await supabase.rpc('place_bet', {
    p_bookmaker_id: bet.bookmaker_id,
    p_status: bet.status,
    p_is_freebet: bet.is_freebet,
    p_stake: bet.stake,
    p_total_odds: bet.total_odds,
    p_potential_payout: bet.potential_payout,
    p_actual_payout: bet.actual_payout,
    p_legs: bet.legs,
    p_groups: bet.groups ?? [],
  });
  if (error) throw new Error(error.message);
  return typeof data === 'string' ? data : null;
}

export async function cashoutBetRemote(betId: string, amount: number): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.rpc('cashout_bet', { p_bet_id: betId, p_amount: amount });
  if (error) throw new Error(error.message);
}

export async function settleBetWonRemote(betId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.rpc('settle_bet_won', { p_bet_id: betId });
  if (error) throw new Error(error.message);
}

export async function moveMoneyRemote(
  bookmakerId: string,
  type: 'deposit' | 'withdrawal',
  amount: number
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) throw new Error('Sesión expirada');
  const { error } = await supabase.from('wallet_transactions').insert({
    user_id: userRes.user.id,
    bookmaker_id: bookmakerId,
    type,
    amount,
  });
  if (error) throw new Error(error.message);
}

export async function shareBetRemote(betId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.from('bets').update({ is_shared: true }).eq('id', betId);
}

export async function updateLegStatusRemote(
  legId: string,
  status: 'pending' | 'live' | 'won' | 'lost' | 'void',
  currentValue?: number
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const patch: Record<string, unknown> = { status };
  if (typeof currentValue === 'number') patch.current_value = currentValue;
  if (status === 'void') patch.leg_odds = 1;
  const { error } = await supabase.from('bet_legs').update(patch).eq('id', legId);
  if (error) throw new Error(error.message);
}

export async function settleBetLostRemote(betId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase
    .from('bets')
    .update({ status: 'lost', actual_payout: 0, settled_at: new Date().toISOString() })
    .eq('id', betId);
  if (error) throw new Error(error.message);
}

export async function voidBetRemote(betId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.rpc('void_bet_refund', { p_bet_id: betId });
  if (error) throw new Error(error.message);
}

export async function executePredictionDraftRemote(params: {
  betId: string;
  bookmakerId: string;
  stake: number;
  totalOdds: number;
  isFreebet?: boolean;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.rpc('execute_prediction_draft', {
    p_bet_id: params.betId,
    p_bookmaker_id: params.bookmakerId,
    p_stake: params.stake,
    p_total_odds: params.totalOdds,
    p_is_freebet: params.isFreebet ?? false,
  });
  if (error) throw new Error(error.message);
}

export async function discardPredictionDraftRemote(betId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase
    .from('bets')
    .update({ status: 'cancelled', prediction_status: 'discarded' })
    .eq('id', betId)
    .eq('execution_status', 'draft');
  if (error) throw new Error(error.message);
}

export async function updateBetRemote(bet: Bet): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.rpc('update_bet_details', {
    p_bet_id: bet.id,
    p_stake: bet.stake,
    p_total_odds: bet.total_odds,
    p_potential_payout: bet.potential_payout,
    p_status: bet.status,
    p_actual_payout: bet.actual_payout,
    p_settled_at: bet.settled_at ?? null,
  });
  if (error) throw new Error(error.message);

  // Sync removed legs if any were deleted in EditBetDrawer
  const keepIds = bet.legs.map((l) => l.id).filter(Boolean);
  if (keepIds.length > 0) {
    const { data: existingLegs } = await supabase
      .from('bet_legs')
      .select('id')
      .eq('bet_id', bet.id);
    const toDelete = (existingLegs ?? [])
      .map((r: { id: string }) => r.id)
      .filter((id) => !keepIds.includes(id));
    if (toDelete.length > 0) {
      await supabase.from('bet_legs').delete().in('id', toDelete);
    }
  }
}

export async function toggleBookmakerRemote(bookmakerId: string, isActive: boolean): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.from('bookmakers').update({ is_active: isActive }).eq('id', bookmakerId);
  if (error) throw new Error(error.message);
}

export async function updatePrivacyRemote(privacyMode: boolean): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return;
  await supabase.from('profiles').update({ privacy_mode: privacyMode }).eq('id', userRes.user.id);
}

export async function updateWeeklyLossLimitRemote(weeklyLossLimit: number): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return;
  await supabase
    .from('profiles')
    .update({ weekly_loss_limit: Math.max(0, weeklyLossLimit) })
    .eq('id', userRes.user.id);
}

export async function adjustBookmakerBalanceRemote(
  bookmakerId: string,
  targetBalance: number
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.rpc('adjust_bookmaker_balance', {
    p_bookmaker_id: bookmakerId,
    p_target_balance: targetBalance,
  });
  if (error) throw new Error(error.message);
}

export async function deleteBetRemote(betId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.from('wallet_transactions').delete().eq('bet_id', betId);
  const { error } = await supabase.from('bets').delete().eq('id', betId);
  if (error) throw new Error(error.message);
}

export async function triggerLiveWorkerCycleRemote(): Promise<void> {
  const workerUrl = import.meta.env.VITE_WORKER_URL as string | undefined;
  if (!workerUrl || !isSupabaseConfigured || !supabase) return;
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return;
  await fetch(`${workerUrl}/api/live/trigger`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}
