import { useEffect, useRef } from 'react';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * Subscribes to Supabase Realtime updates on bets and bet_legs
 * with a 350ms debounce so batch worker updates trigger one refresh.
 */
export function useRealtimeBets(onUpdate: () => void) {
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    const scheduleRefresh = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        onUpdate();
      }, 350);
    };

    const channel = supabase
      .channel('cota-live-bets')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bets' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bet_legs' }, scheduleRefresh)
      .subscribe();

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      supabase?.removeChannel(channel);
    };
  }, [onUpdate]);
}
