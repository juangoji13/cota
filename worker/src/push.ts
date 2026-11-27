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
      body: `Se cayó el parlay en los ${target} ${market} de ${subject}`,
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
      JSON.stringify(payload)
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
    throw err;
  }
}
