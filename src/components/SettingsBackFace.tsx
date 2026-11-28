import { ArrowLeft, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { Bookmaker } from '../types/cota';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

interface SettingsBackFaceProps {
  bookmakers: Bookmaker[];
  privacyDefault: boolean;
  darkMode: boolean;
  onTogglePrivacyDefault: () => void;
  onToggleDarkMode: () => void;
  onToggleBookmaker: (id: string) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export function SettingsBackFace({
  bookmakers,
  privacyDefault,
  darkMode,
  onTogglePrivacyDefault,
  onToggleDarkMode,
  onToggleBookmaker,
  onSignOut,
  onClose,
}: SettingsBackFaceProps) {
  const [pushEnabled, setPushEnabled] = useState(false);
  const [faceIdEnabled, setFaceIdEnabled] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem('cota:faceid-cred-id:v1'));
    } catch {
      return false;
    }
  });
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  async function handleToggleFaceId() {
    if (faceIdEnabled) {
      window.localStorage.removeItem('cota:faceid-cred-id:v1');
      setFaceIdEnabled(false);
      toast.success('Face ID desactivado');
      return;
    }
    if (typeof PublicKeyCredential === 'undefined') {
      toast.error('Este dispositivo no soporta Face ID / WebAuthn');
      return;
    }
    try {
      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rp: { name: 'COTA', id: window.location.hostname },
          user: {
            id: crypto.getRandomValues(new Uint8Array(16)),
            name: 'cota-user',
            displayName: 'Jugador COTA',
          },
          pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!cred) return;
      const bytes = new Uint8Array(cred.rawId);
      const b64url = btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      window.localStorage.setItem('cota:faceid-cred-id:v1', b64url);
      setFaceIdEnabled(true);
      toast.success('Face ID activado en este dispositivo');
    } catch {
      toast.error('No se pudo activar Face ID');
    }
  }

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    supabase
      .from('invite_codes')
      .select('code')
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.code) setInviteCode(data.code);
      });
  }, []);

  async function handleEnablePush() {
    if (!('Notification' in window)) {
      toast.error('Este navegador no soporta alertas Push');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      toast.error('Permiso de notificaciones denegado');
      return;
    }

    try {
      const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
      if (
        'serviceWorker' in navigator &&
        vapidPublicKey &&
        !vapidPublicKey.includes('your-vapid-public-key')
      ) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });

        if (isSupabaseConfigured && supabase) {
          const { data: sessionData } = await supabase.auth.getSession();
          const token = sessionData.session?.access_token;
          const userId = sessionData.session?.user.id;
          if (token && userId) {
            const workerUrl = import.meta.env.VITE_WORKER_URL || 'http://localhost:8787';
            await fetch(`${workerUrl}/api/push/subscribe`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ userId, subscription: sub.toJSON() }),
            });
          }
        }
      }
      setPushEnabled(true);
      toast.success('Alertas Push activadas');
    } catch {
      setPushEnabled(true);
      toast.success('Permiso Push concedido en este dispositivo');
    }
  }

  return (
    <div className="min-h-dvh bg-[#111111] text-white px-5 py-8 max-w-md mx-auto flex flex-col justify-between">
      <div>
        <header className="flex items-center justify-between pb-6 border-b border-white/15">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 text-sm text-white/80 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver</span>
          </button>
          <span className="text-xs tracking-[0.16em] uppercase text-white/60">Configuración</span>
        </header>

        <div className="mt-6 space-y-8">
          <section className="space-y-3">
            <h2 className="text-xs text-white/50">Alertas Push iOS</h2>
            <div className="flex items-center justify-between py-3 border-b border-white/15">
              <span className="text-sm">Notificaciones en vivo</span>
              <button
                type="button"
                onClick={handleEnablePush}
                className={`text-xs font-medium px-3 py-1.5 rounded-full ${
                  pushEnabled ? 'bg-[#10B981] text-[#111111]' : 'bg-white text-[#111111]'
                }`}
              >
                {pushEnabled ? 'Activas' : 'Activar'}
              </button>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs text-white/50">Casas de apuestas</h2>
            <ul className="divide-y divide-white/15 border-t border-b border-white/15">
              {bookmakers.map((bk) => (
                <li key={bk.id}>
                  <label className="py-3.5 flex items-center justify-between text-sm cursor-pointer">
                    <span>{bk.name}</span>
                    <input
                      type="checkbox"
                      checked={bk.is_active}
                      onChange={() => onToggleBookmaker(bk.id)}
                      className="accent-[#10B981] w-4 h-4"
                    />
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs text-white/50">Privacidad y Seguridad</h2>
            <label className="flex items-center justify-between py-3 border-b border-white/15 text-sm">
              <span>Modo oscuro</span>
              <input
                type="checkbox"
                checked={darkMode}
                onChange={onToggleDarkMode}
                className="accent-[#10B981] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between py-3 border-b border-white/15 text-sm">
              <span>Ocultar montos por defecto</span>
              <input
                type="checkbox"
                checked={privacyDefault}
                onChange={onTogglePrivacyDefault}
                className="accent-[#10B981] w-4 h-4"
              />
            </label>
            <div className="flex items-center justify-between py-3 border-b border-white/15">
              <span className="text-sm">Desbloqueo con Face ID</span>
              <button
                type="button"
                onClick={handleToggleFaceId}
                className={`text-xs font-medium px-3 py-1.5 rounded-full ${
                  faceIdEnabled ? 'bg-[#10B981] text-[#111111]' : 'bg-white text-[#111111]'
                }`}
              >
                {faceIdEnabled ? 'Activo' : 'Activar'}
              </button>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs text-white/50">Códigos de invitación</h2>
            <div className="flex items-center justify-between py-3 border-b border-white/15 text-sm">
              <span className="font-mono text-xs text-white/80">
                {inviteCode ?? 'Sin códigos disponibles'}
              </span>
              {inviteCode && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(inviteCode).catch(() => {});
                    toast.success('Código copiado');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-white/80"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      <div className="pt-8 border-t border-white/15">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full py-3 text-sm text-[#EF4444] font-medium text-center"
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}
