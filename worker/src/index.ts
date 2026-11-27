import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import cors from 'cors';
import express from 'express';
import { z } from 'zod';
import { getLiveCacheSize, runLiveCycle, type LiveLegInput } from './live-engine.js';
import { formatHumanizedPushMessage, sendWebPush } from './push.js';
import { ScannerConfigError, scanTicketImages } from './scanner.js';

const app = express();
const startedAt = Date.now();
let lastCycleAt: string | null = null;

const allowedOrigin = process.env.ALLOWED_ORIGIN;
app.use(cors(allowedOrigin ? { origin: allowedOrigin } : undefined));
app.use(express.json({ limit: '8mb' }));

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAdmin =
  supabaseUrl && serviceRoleKey && !supabaseUrl.includes('your-project.supabase.co')
    ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
    : null;

const PushSubscribeSchema = z.object({
  userId: z.string().uuid(),
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'cota-worker',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    lastCycleAt,
    cacheSize: getLiveCacheSize(),
    supabaseConnected: Boolean(supabaseAdmin),
  });
});

app.post('/api/scan', async (req, res) => {
  const reqStart = Date.now();
  try {
    const ticket = await scanTicketImages(req.body);
    console.log(
      JSON.stringify({
        level: 'info',
        event: 'scan_success',
        latencyMs: Date.now() - reqStart,
        legsCount: ticket.legs.length,
      })
    );
    res.json(ticket);
  } catch (err) {
    const statusCode = err instanceof ScannerConfigError ? err.statusCode : 400;
    const message = err instanceof Error ? err.message : 'Error procesando capturas';
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'scan_error',
        statusCode,
        error: message,
      })
    );
    res.status(statusCode).json({ error: message });
  }
});

app.post('/api/push/subscribe', async (req, res) => {
  try {
    const parsed = PushSubscribeSchema.parse(req.body);
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase no configurado en worker' });
      return;
    }

    const { error } = await supabaseAdmin.from('push_subscriptions').upsert(
      {
        user_id: parsed.userId,
        endpoint: parsed.subscription.endpoint,
        p256dh: parsed.subscription.keys.p256dh,
        auth: parsed.subscription.keys.auth,
      },
      { onConflict: 'endpoint' }
    );

    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Suscripción inválida';
    res.status(400).json({ error: message });
  }
});

async function executeWorkerCycle() {
  lastCycleAt = new Date().toISOString();
  if (!supabaseAdmin) {
    await runLiveCycle([]);
    return;
  }

  const { data: activeLegs, error } = await supabaseAdmin
    .from('bet_legs')
    .select('id, bet_id, sport, league, match_external_id, player_name, market_type, operator, target_value, current_value, status')
    .in('status', ['pending', 'live'])
    .not('match_external_id', 'is', null);

  if (error || !activeLegs || activeLegs.length === 0) {
    await runLiveCycle([]);
    return;
  }

  const updates = await runLiveCycle(activeLegs as LiveLegInput[]);
  for (const upd of updates) {
    const prev = (activeLegs as LiveLegInput[]).find((l) => l.id === upd.legId);
    if (!prev) continue;

    await supabaseAdmin
      .from('bet_legs')
      .update({
        current_value: upd.currentValue,
        status: upd.newStatus,
        ...(upd.newStatus === 'won' || upd.newStatus === 'lost'
          ? { notified_at: new Date().toISOString() }
          : {}),
      })
      .eq('id', upd.legId);

    if (prev.status !== upd.newStatus && (upd.newStatus === 'won' || upd.newStatus === 'lost')) {
      const { data: betRow } = await supabaseAdmin
        .from('bets')
        .select('user_id')
        .eq('id', prev.bet_id)
        .single();
      if (!betRow) continue;

      const { data: subs } = await supabaseAdmin
        .from('push_subscriptions')
        .select('endpoint, p256dh, auth')
        .eq('user_id', betRow.user_id);

      const payload = formatHumanizedPushMessage({
        event: upd.newStatus === 'won' ? 'leg_won' : 'leg_lost',
        subjectName: prev.player_name,
        targetValue: prev.target_value,
        marketLabel: prev.market_type.toLowerCase(),
      });

      for (const sub of subs ?? []) {
        const res = await sendWebPush(sub, payload);
        if (res.gone) {
          await supabaseAdmin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        }
      }
    }
  }
}

const port = Number(process.env.WORKER_PORT || 8787);
const pollIntervalMs = Math.max(40_000, Number(process.env.LIVE_POLL_INTERVAL_MS || 45_000));

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    console.log(JSON.stringify({ level: 'info', event: 'worker_started', port }));
  });

  setInterval(() => {
    executeWorkerCycle().catch((err) => {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'live_cycle_failed',
          error: err instanceof Error ? err.message : String(err),
        })
      );
    });
  }, pollIntervalMs);
}

export { app, executeWorkerCycle };
