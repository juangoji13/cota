import webpush from 'web-push';

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

let vapidConfiguredKey = '';

export function formatHumanizedPushMessage(params: {
  event: 'leg_won' | 'leg_lost' | 'bet_won';
  subjectName?: string | null;
  targetValue?: number;
  marketLabel?: string;
  remainingLegs?: number;
}): { title: string; body: string } {
  if (params.event === 'bet_won') {
    return {
      title: 'COTA',
      body: '¡Parlay adentro! Se cumplieron todas las líneas',
    };
  }

  const subject = params.subjectName || 'La selección';
  const target = params.targetValue ?? 0;
  const market = params.marketLabel || 'línea';

  if (params.event === 'leg_lost') {
    return {
      title: 'COTA',
      body: `Se cayó el ticket en ${market} de ${subject} (${target})`,
    };
  }

  const remaining = params.remainingLegs ?? 0;
  if (remaining <= 0) {
    return {
      title: 'COTA',
      body: `${subject} cumplió los ${target} ${market}. ¡Todas las líneas cumplidas!`,
    };
  }
  const suffix =
    remaining === 1 ? 'Falta 1 línea' : `Faltan ${remaining} líneas`;
  return {
    title: 'COTA',
    body: `${subject} cumplió los ${target} ${market}. ${suffix}`,
  };
}

function extractPhaseToken(clock: string | null | undefined, sport: string): string {
  const c = (clock ?? '').trim();
  if (!c) return '';
  if (/halftime|\bht\b/i.test(c)) return 'HT';
  if (/end of 1st/i.test(c)) return 'END_1';
  if (/end of 2nd/i.test(c)) return 'END_2';
  if (/end of 3rd/i.test(c)) return 'END_3';
  if (/end of 4th/i.test(c)) return 'END_4';
  if (/\bOT\b|overtime|\bET\b/i.test(c)) return 'OT';
  if (sport === 'nba') {
    if (/-\s*1st|\b1st\b/i.test(c)) return 'Q1';
    if (/-\s*2nd|\b2nd\b/i.test(c)) return 'Q2';
    if (/-\s*3rd|\b3rd\b/i.test(c)) return 'Q3';
    if (/-\s*4th|\b4th\b/i.test(c)) return 'Q4';
  }
  if (sport === 'football') {
    if (/\b2H\b/i.test(c)) return '2H';
    if (/\b1H\b/i.test(c)) return '1H';
    const minMatch = c.match(/^(\d{1,3})'/);
    if (minMatch) {
      const min = Number(minMatch[1]);
      return min > 45 ? '2H' : '1H';
    }
  }
  return '';
}

export function detectMatchPhasePush(params: {
  sport: 'nba' | 'football' | 'baseball';
  matchName: string;
  prevStatus: string;
  newStatus: string;
  prevClock?: string | null;
  newClock?: string | null;
  matchScore?: string | null;
}): { key: string; title: string; body: string } | null {
  const score = params.matchScore ? ` (${params.matchScore})` : '';

  if (params.prevStatus === 'pending' && params.newStatus === 'live') {
    return {
      key: 'START',
      title: 'COTA · Partido en juego',
      body: `Comenzó ${params.matchName}${score}`,
    };
  }

  const prevPhase = extractPhaseToken(params.prevClock, params.sport);
  const nextPhase = extractPhaseToken(params.newClock, params.sport);
  if (!nextPhase || prevPhase === nextPhase) return null;

  const labels: Record<string, string> = {
    END_1: `Fin del 1er cuarto · ${params.matchName}${score}`,
    END_2: `Medio tiempo · ${params.matchName}${score}`,
    END_3: `Fin del 3er cuarto · ${params.matchName}${score}`,
    END_4: `Fin del 4to cuarto · ${params.matchName}${score}`,
    HT: `Entretiempo · ${params.matchName}${score}`,
    Q2: `Inició el 2do cuarto · ${params.matchName}${score}`,
    Q3: `Volvieron al 3er cuarto · ${params.matchName}${score}`,
    Q4: `Inició el 4to cuarto · ${params.matchName}${score}`,
    '2H': `Volvieron al 2do tiempo · ${params.matchName}${score}`,
    OT: `Tiempo extra · ${params.matchName}${score}`,
  };

  const body = labels[nextPhase];
  if (!body) return null;
  return {
    key: nextPhase,
    title: 'COTA · En vivo',
    body,
  };
}

export async function sendWebPush(
  subscription: PushSubscriptionRecord,
  payload: { title: string; body: string; url?: string },
  sender: typeof webpush = webpush
): Promise<{ sent: boolean; gone?: boolean }> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@cota.app';

  if (!publicKey || !privateKey || publicKey === 'your-vapid-public-key') {
    return { sent: false };
  }

  const keySig = `${subject}:${publicKey}:${privateKey}`;
  if (vapidConfiguredKey !== keySig || sender !== webpush) {
    sender.setVapidDetails(subject, publicKey, privateKey);
    if (sender === webpush) {
      vapidConfiguredKey = keySig;
    }
  }

  try {
    await sender.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify(payload),
      { TTL: 3600, urgency: 'high' }
    );
    return { sent: true };
  } catch (err: unknown) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode: unknown }).statusCode)
        : 0;
    if (statusCode === 404 || statusCode === 410) {
      return { sent: false, gone: true };
    }
    if (process.env.NODE_ENV !== 'test') {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'web_push_failed',
          statusCode,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
    return { sent: false, gone: false };
  }
}
