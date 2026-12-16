import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import cors from 'cors';
import express from 'express';
import { z } from 'zod';
import { getLiveCacheSize, runLiveCycle, type LiveLegInput } from './live-engine.js';
import { detectMatchPhasePush, formatHumanizedPushMessage, sendWebPush } from './push.js';

function recalculateEffectiveWin(
  legs: Array<{ status: string; leg_odds: number; group_id: string | null }>,
  groups: Array<{ id: string; is_bet_builder: boolean; group_odds: number }>,
  stake: number,
  isFreebet: boolean
): { effectiveOdds: number; effectivePayout: number } {
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const usedGroups = new Set<string>();
  let total = 1;
  for (const leg of legs) {
    if (leg.group_id && groupMap.has(leg.group_id)) {
      const grp = groupMap.get(leg.group_id)!;
      if (grp.is_bet_builder) {
        if (!usedGroups.has(grp.id)) {
          usedGroups.add(grp.id);
          const grpLegs = legs.filter((l) => l.group_id === grp.id);
          const allVoid = grpLegs.length > 0 && grpLegs.every((l) => l.status === 'void');
          total *= allVoid ? 1 : Math.max(1, grp.group_odds);
        }
        continue;
      }
    }
    total *= leg.status === 'void' ? 1 : Math.max(1, leg.leg_odds);
  }
  const effectiveOdds = Number(total.toFixed(4));
  const effectivePayout = isFreebet
    ? Math.max(0, Math.round(stake * effectiveOdds - stake))
    : Math.round(stake * effectiveOdds);
  return { effectiveOdds, effectivePayout };
}
import { ScannerConfigError, scanTicketImages } from './scanner.js';

const app = express();
const startedAt = Date.now();
let lastCycleAt: string | null = null;

const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors(
    allowedOrigins.length > 0
      ? { origin: allowedOrigins }
      : process.env.NODE_ENV === 'production'
        ? { origin: false }
        : { origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }
  )
);
app.use(express.json({ limit: '8mb' }));

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAdmin =
  supabaseUrl && serviceRoleKey && !supabaseUrl.includes('your-project.supabase.co')
    ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
    : null;

const PushSubscribeSchema = z.object({
  userId: z.string().uuid().optional(),
  subscription: z.object({
    endpoint: z
      .string()
      .url()
      .refine((url) => url.startsWith('https://'), 'Endpoint push debe usar HTTPS'),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

const LiveSyncLegSchema = z.object({
  id: z.string().min(1),
  sport: z.enum(['nba', 'football', 'baseball']),
  league: z.string().default(''),
  match_external_id: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .nullable()
    .optional(),
  match_name: z.string().min(1),
  player_name: z.string().nullable().optional(),
  market_type: z.string().min(1),
  operator: z.enum(['>=', '<=', '=']),
  target_value: z.number(),
  current_value: z.number(),
  status: z.enum(['pending', 'live', 'won', 'lost', 'void']),
});

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(maxRequests = 30, windowMs = 60_000): express.RequestHandler {
  return (req, res, next) => {
    const key = req.ip || 'global';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Demasiadas solicitudes, intenta en un minuto' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Servicio de autenticación no configurado en el worker' });
    return;
  }
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ error: 'Token de sesión requerido' });
    return;
  }
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) {
    res.status(401).json({ error: 'Sesión inválida' });
    return;
  }
  (req as express.Request & { userId?: string }).userId = data.user.id;
  next();
}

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

app.post('/api/scan', rateLimit(20, 60_000), requireAuth, async (req, res) => {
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
    const message = err instanceof Error ? err.message : 'Error procesando capturas';
    const isOverloaded = /503|429|UNAVAILABLE|high demand|RESOURCE_EXHAUSTED/i.test(message);
    const statusCode = err instanceof ScannerConfigError ? err.statusCode : isOverloaded ? 503 : 400;
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'scan_error',
        statusCode,
        error: message,
      })
    );
    res.status(statusCode).json({
      error: isOverloaded
        ? 'El escáner IA está temporalmente saturado. Intenta de nuevo en unos segundos.'
        : message,
    });
  }
});

app.post('/api/live/sync', rateLimit(30, 60_000), requireAuth, async (req, res) => {
  try {
    const legs = z.array(LiveSyncLegSchema).max(50).parse(req.body?.legs ?? []) as LiveLegInput[];
    const updates = await runLiveCycle(legs);
    res.json({ updates });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error consultando marcadores';
    res.status(400).json({ error: message });
  }
});

app.post('/api/live/trigger', rateLimit(20, 60_000), requireAuth, async (_req, res) => {
  try {
    await executeWorkerCycle();
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error ejecutando ciclo en vivo';
    res.status(500).json({ error: message });
  }
});

app.get('/api/push/vapid-key', (_req, res) => {
  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  if (!publicKey || publicKey === 'your-vapid-public-key') {
    res.status(503).json({ error: 'VAPID no configurado en el servidor' });
    return;
  }
  res.json({ publicKey });
});

app.post('/api/push/subscribe', rateLimit(20, 60_000), requireAuth, async (req, res) => {
  try {
    const parsed = PushSubscribeSchema.parse(req.body);
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase no configurado en worker' });
      return;
    }
    const userId = (req as express.Request & { userId?: string }).userId;
    if (!userId) {
      res.status(401).json({ error: 'Usuario no identificado' });
      return;
    }

    const { data: existing } = await supabaseAdmin
      .from('push_subscriptions')
      .select('user_id')
      .eq('endpoint', parsed.subscription.endpoint)
      .maybeSingle();

    if (existing && existing.user_id !== userId) {
      res.status(403).json({ error: 'Endpoint push registrado por otro usuario' });
      return;
    }

    const { error } = await supabaseAdmin.from('push_subscriptions').upsert(
      {
        user_id: userId,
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

app.post('/api/push/test', rateLimit(10, 60_000), requireAuth, async (req, res) => {
  try {
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase no configurado en worker' });
      return;
    }
    const userId = (req as express.Request & { userId?: string }).userId;
    if (!userId) {
      res.status(401).json({ error: 'Usuario no identificado' });
      return;
    }

    const { data: subs, error } = await supabaseAdmin
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', userId);

    if (error) throw error;
    if (!subs || subs.length === 0) {
      res.status(404).json({ error: 'No hay dispositivos suscritos para este usuario' });
      return;
    }

    let sent = 0;
    let failed = 0;
    const payload = {
      title: 'COTA · Alerta de prueba',
      body: 'Las notificaciones en vivo están funcionando correctamente.',
      url: '/',
    };

    for (const sub of subs) {
      const result = await sendWebPush(sub, payload);
      if (result.sent) {
        sent += 1;
      } else {
        failed += 1;
        if (result.gone) {
          await supabaseAdmin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        }
      }
    }

    if (sent === 0) {
      res.status(502).json({ error: 'No se pudo entregar la notificación push', sent, failed });
      return;
    }
    res.json({ ok: true, sent, failed });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error enviando prueba push';
    res.status(500).json({ error: message });
  }
});

const sentMatchPhaseEvents = new Map<string, number>();

function markMatchPhaseSent(key: string): boolean {
  const now = Date.now();
  // Prune entries older than 12 hours
  for (const [k, ts] of sentMatchPhaseEvents.entries()) {
    if (now - ts > 12 * 60 * 60 * 1000) sentMatchPhaseEvents.delete(k);
  }
  if (sentMatchPhaseEvents.has(key)) return false;
  sentMatchPhaseEvents.set(key, now);
  return true;
}

let isCycleRunning = false;

async function executeWorkerCycle() {
  if (isCycleRunning) return;
  isCycleRunning = true;
  try {
    lastCycleAt = new Date().toISOString();
    if (!supabaseAdmin) {
      await runLiveCycle([]);
      return;
    }

    const { data: activeLegs, error } = await supabaseAdmin
      .from('bet_legs')
      .select('id, bet_id, sport, league, match_external_id, match_name, player_name, market_type, operator, target_value, current_value, status, match_clock, bets!inner(status, execution_status)')
      .in('status', ['pending', 'live'])
      .in('bets.status', ['pending', 'live'])
      .eq('bets.execution_status', 'executed');

    if (error || !activeLegs || activeLegs.length === 0) {
      await runLiveCycle([]);
      return;
    }

  type LegWithClock = LiveLegInput & { match_clock?: string | null };
  const updates = await runLiveCycle(activeLegs as LegWithClock[]);
  const affectedBetIds = new Set<string>();

  for (const upd of updates) {
    const prev = (activeLegs as LegWithClock[]).find((l) => l.id === upd.legId);
    if (!prev) continue;

    await supabaseAdmin
      .from('bet_legs')
      .update({
        current_value: upd.currentValue,
        status: upd.newStatus,
        ...(upd.matchExternalId ? { match_external_id: upd.matchExternalId } : {}),
        ...(upd.matchClock ? { match_clock: upd.matchClock } : {}),
        ...(upd.matchScore ? { match_score: upd.matchScore } : {}),
        ...(upd.newStatus === 'won' || upd.newStatus === 'lost'
          ? { notified_at: new Date().toISOString() }
          : {}),
      })
      .eq('id', upd.legId);

    const { data: betRow } = await supabaseAdmin
      .from('bets')
      .select('user_id')
      .eq('id', prev.bet_id)
      .single();
    if (!betRow) continue;

    // 1. Match phase transition notification (start, halftime, quarter break/resume)
    const phasePush = detectMatchPhasePush({
      sport: prev.sport,
      matchName: prev.match_name || 'Partido',
      prevStatus: prev.status,
      newStatus: upd.newStatus,
      prevClock: prev.match_clock,
      newClock: upd.matchClock,
      matchScore: upd.matchScore,
    });
    if (phasePush) {
      const matchKey = upd.matchExternalId || prev.match_external_id || prev.match_name;
      const dedupeKey = `${betRow.user_id}:${matchKey}:${phasePush.key}`;
      if (markMatchPhaseSent(dedupeKey)) {
        const { data: subs } = await supabaseAdmin
          .from('push_subscriptions')
          .select('endpoint, p256dh, auth')
          .eq('user_id', betRow.user_id);
        for (const sub of subs ?? []) {
          const res = await sendWebPush(sub, { title: phasePush.title, body: phasePush.body });
          if (res.gone) {
            await supabaseAdmin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
          }
        }
      }
    }

    // 2. Leg won / lost notification with accurate remainingLegs
    if (prev.status !== upd.newStatus && (upd.newStatus === 'won' || upd.newStatus === 'lost')) {
      affectedBetIds.add(prev.bet_id);

      const { count: remainingCount } = await supabaseAdmin
        .from('bet_legs')
        .select('id', { count: 'exact', head: true })
        .eq('bet_id', prev.bet_id)
        .in('status', ['pending', 'live']);

      const remainingLegs = remainingCount ?? 0;

      // Skip leg_won push if 0 remaining because bet_won sends the celebration push right below
      if (upd.newStatus === 'won' && remainingLegs === 0) {
        continue;
      }

      const { data: subs } = await supabaseAdmin
        .from('push_subscriptions')
        .select('endpoint, p256dh, auth')
        .eq('user_id', betRow.user_id);

      const payload = formatHumanizedPushMessage({
        event: upd.newStatus === 'won' ? 'leg_won' : 'leg_lost',
        subjectName: prev.player_name,
        targetValue: prev.target_value,
        marketLabel: prev.market_type.toLowerCase(),
        remainingLegs,
      });

      for (const sub of subs ?? []) {
        const res = await sendWebPush(sub, payload);
        if (res.gone) {
          await supabaseAdmin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        }
      }
    }
  }

  for (const betId of affectedBetIds) {
    const { data: betRow } = await supabaseAdmin
      .from('bets')
      .select('id, user_id, bookmaker_id, status, execution_status, is_freebet, stake, total_odds, potential_payout')
      .eq('id', betId)
      .single();
    if (!betRow || betRow.execution_status !== 'executed' || !['pending', 'live'].includes(betRow.status)) continue;

    const [{ data: allLegs }, { data: betGroups }] = await Promise.all([
      supabaseAdmin.from('bet_legs').select('status, leg_odds, group_id').eq('bet_id', betId),
      supabaseAdmin.from('bet_groups').select('id, is_bet_builder, group_odds').eq('bet_id', betId),
    ]);
    if (!allLegs || allLegs.length === 0) continue;

    const hasLost = allLegs.some((l) => l.status === 'lost');
    const allVoid = allLegs.every((l) => l.status === 'void');
    const allResolvedWin = !allVoid && allLegs.every((l) => l.status === 'won' || l.status === 'void');

    if (hasLost) {
      await supabaseAdmin
        .from('bets')
        .update({ status: 'lost', actual_payout: 0, settled_at: new Date().toISOString() })
        .eq('id', betId)
        .in('status', ['pending', 'live']);
    } else if (allVoid) {
      const stakeNum = Number(betRow.stake) || 0;
      const refundAmount = betRow.is_freebet ? 0 : stakeNum;
      const { data: transitioned } = await supabaseAdmin
        .from('bets')
        .update({
          status: 'void',
          total_odds: 1,
          potential_payout: refundAmount,
          actual_payout: refundAmount,
          settled_at: new Date().toISOString(),
        })
        .eq('id', betId)
        .in('status', ['pending', 'live'])
        .select('id');

      if (transitioned && transitioned.length > 0 && refundAmount > 0) {
        await supabaseAdmin.from('wallet_transactions').insert({
          user_id: betRow.user_id,
          bookmaker_id: betRow.bookmaker_id,
          bet_id: betId,
          type: 'void_refund',
          amount: refundAmount,
        });
      }
    } else if (allResolvedWin) {
      const hasAnyVoid = allLegs.some((l) => l.status === 'void');
      const recalc = hasAnyVoid
        ? recalculateEffectiveWin(
            allLegs.map((l) => ({
              status: l.status as string,
              leg_odds: Number(l.leg_odds) || 1,
              group_id: l.group_id as string | null,
            })),
            (betGroups ?? []).map((g) => ({
              id: g.id as string,
              is_bet_builder: Boolean(g.is_bet_builder),
              group_odds: Number(g.group_odds) || 1,
            })),
            Number(betRow.stake) || 0,
            Boolean(betRow.is_freebet)
          )
        : {
            effectiveOdds: Number(betRow.total_odds),
            effectivePayout: Number(betRow.potential_payout),
          };
      const { effectiveOdds, effectivePayout } = recalc;

      const { data: transitioned } = await supabaseAdmin
        .from('bets')
        .update({
          status: 'won',
          total_odds: effectiveOdds,
          potential_payout: effectivePayout,
          actual_payout: effectivePayout,
          settled_at: new Date().toISOString(),
        })
        .eq('id', betId)
        .in('status', ['pending', 'live'])
        .select('id');

      if (!transitioned || transitioned.length === 0) continue;

      if (effectivePayout > 0) {
        await supabaseAdmin.from('wallet_transactions').insert({
          user_id: betRow.user_id,
          bookmaker_id: betRow.bookmaker_id,
          bet_id: betId,
          type: 'payout',
          amount: effectivePayout,
        });
      }

      const { data: subs } = await supabaseAdmin
        .from('push_subscriptions')
        .select('endpoint, p256dh, auth')
        .eq('user_id', betRow.user_id);

      const wonPayload = formatHumanizedPushMessage({ event: 'bet_won' });
      for (const sub of subs ?? []) {
        const res = await sendWebPush(sub, wonPayload);
        if (res.gone) {
          await supabaseAdmin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        }
      }
    }
  }
  } finally {
    isCycleRunning = false;
  }
}

const port = Number(process.env.WORKER_PORT || 8787);
const pollIntervalMs = Math.max(15_000, Number(process.env.LIVE_POLL_INTERVAL_MS || 15_000));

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
