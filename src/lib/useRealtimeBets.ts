import { useEffect } from 'react';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * Subscribes to Supabase Realtime updates on bets and bet_legs
 * so live score changes reflect immediately in the PWA.
 */
export function useRealtimeBets(onUpdate: () => void) {
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    const channel = supabase
      .channel('cota-live-bets')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bets' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bet_legs' }, onUpdate)
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [onUpdate]);
}
