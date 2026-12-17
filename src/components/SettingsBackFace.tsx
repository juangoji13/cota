import {
  ArrowLeft,
  Bell,
  Copy,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  ScanFace,
  Send,
} from 'lucide-react';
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

function withTimeout<T>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error(errorMessage)), ms);
    promise.then(
      (val) => {
        clearTimeout(id);
        resolve(val);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      }
    );
  });
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  ms: number,
  timeoutMessage: string
): Promise<Response> {
  const controller = new AbortController();
  const id = window.setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(timeoutMessage);
    }
    throw err;
  } finally {
    clearTimeout(id);
  }
}

async function ensureActiveServiceWorker(): Promise<ServiceWorkerRegistration> {
  let reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg) {
    reg = await withTimeout(
      navigator.serviceWorker.register('/sw.js', { scope: '/' }),
      8000,
      'No se pudo registrar el Service Worker'
    );
  }
  if (reg.active) return reg;

  const worker = reg.installing || reg.waiting;
  if (worker) {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        if (worker.state === 'activated') {
          resolve();
          return;
        }
        const onState = () => {
          if (worker.state === 'activated') {
            worker.removeEventListener('statechange', onState);
            resolve();
          } else if (worker.state === 'redundant') {
            worker.removeEventListener('statechange', onState);
            reject(new Error('El Service Worker falló al instalarse'));
          }
        };
        worker.addEventListener('statechange', onState);
      }),
      8000,
      'El Service Worker tardó demasiado en activarse'
    );
    if (reg.active) return reg;
  }

  return await withTimeout(
    navigator.serviceWorker.ready,
    8000,
    'Service Worker no está listo. Cierra y vuelve a abrir la app.'
  );
}

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  label: string;
}

function ToggleSwitch({ checked, onChange, label }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-[#10B981]' : 'bg-[var(--cota-border)]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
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
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [testingPush, setTestingPush] = useState(false);
  const [faceIdEnabled, setFaceIdEnabled] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem('cota:faceid-cred-id:v1'));
    } catch {
      return false;
    }
  });
  const [inviteCodes, setInviteCodes] = useState<string[]>([]);
  const [creatingInvite, setCreatingInvite] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function checkExistingPush() {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
      if (Notification.permission !== 'granted') return;
      try {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const sub = await reg?.pushManager.getSubscription();
        if (!cancelled && sub) {
          setPushEnabled(true);
        }
      } catch {
        // Ignore
      }
    }
    checkExistingPush();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    supabase
      .from('invite_codes')
      .select('code')
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(5)
      .then(({ data }) => {
        if (data) setInviteCodes(data.map((d) => d.code));
      });
  }, []);

  async function handleCreateInviteCode() {
    if (creatingInvite || !isSupabaseConfigured || !supabase) return;
    setCreatingInvite(true);
    try {
      const { data, error } = await supabase.rpc('create_invite_code');
      if (error) throw new Error(error.message);
      if (typeof data === 'string' && data) {
        setInviteCodes((prev) => [data, ...prev]);
        navigator.clipboard?.writeText(data).catch(() => {});
        toast.success(`Código ${data} creado y copiado`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo generar código');
    } finally {
      setCreatingInvite(false);
    }
  }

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

  async function resolveVapidKey(workerUrl: string): Promise<string> {
    const envKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();
    if (envKey && !envKey.includes('your-vapid-public-key')) {
      return envKey;
    }
    const res = await fetchWithTimeout(
      `${workerUrl}/api/push/vapid-key`,
      undefined,
      8000,
      'El servidor de alertas no respondió a tiempo'
    );
    if (!res.ok) throw new Error('El servidor no tiene clave VAPID configurada');
    const data = (await res.json()) as { publicKey?: string };
    if (!data.publicKey) throw new Error('Clave VAPID vacía en servidor');
    return data.publicKey;
  }

  async function handleEnablePush() {
    if (pushBusy) return;
    setPushError(null);
    if (!('Notification' in window) || !('PushManager' in window)) {
      const msg = 'En iPhone, instala COTA en tu Pantalla de inicio para activar Push';
      setPushError(msg);
      toast.error(msg);
      return;
    }
    if (!('serviceWorker' in navigator)) {
      const msg = 'Service Worker no disponible en este navegador';
      setPushError(msg);
      toast.error(msg);
      return;
    }

    setPushBusy(true);
    try {
      const perm = await withTimeout(
        Notification.requestPermission(),
        15000,
        'No se respondió el permiso de notificaciones'
      );
      if (perm !== 'granted') {
        throw new Error('Permiso de notificaciones denegado en el sistema');
      }

      const readyReg = await ensureActiveServiceWorker();
      const workerUrl =
        (import.meta.env.VITE_WORKER_URL as string | undefined) || 'http://localhost:8787';
      const vapidPublicKey = await resolveVapidKey(workerUrl);

      const existing = await readyReg.pushManager.getSubscription();
      const sub =
        existing ||
        (await withTimeout(
          readyReg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
          }),
          10000,
          'El navegador tardó demasiado en crear la suscripción Push'
        ));

      if (isSupabaseConfigured && supabase) {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        const userId = sessionData.session?.user.id;
        if (!token || !userId) {
          throw new Error('Inicia sesión nuevamente para registrar el dispositivo');
        }
        const res = await fetchWithTimeout(
          `${workerUrl}/api/push/subscribe`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ subscription: sub.toJSON() }),
          },
          8000,
          'El servidor tardó demasiado guardando la suscripción'
        );
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || 'Error guardando suscripción en servidor');
        }
      }

      setPushEnabled(true);
      toast.success('Notificaciones Push activadas y sincronizadas');
    } catch (err) {
      setPushEnabled(false);
      const msg = err instanceof Error ? err.message : 'No se pudieron activar las notificaciones';
      setPushError(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  }

  async function handleTestPush() {
    if (testingPush || !isSupabaseConfigured || !supabase) return;
    setTestingPush(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Sesión no encontrada');

      const workerUrl =
        (import.meta.env.VITE_WORKER_URL as string | undefined) || 'http://localhost:8787';
      const res = await fetchWithTimeout(
        `${workerUrl}/api/push/test`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        },
        8000,
        'El servidor tardó demasiado enviando la prueba'
      );
      const body = (await res.json().catch(() => ({}))) as { error?: string; sent?: number };
      if (!res.ok) {
        throw new Error(body.error || 'Error enviando notificación de prueba');
      }
      toast.success(`Prueba enviada (${body.sent ?? 1} dispositivo)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falló la prueba Push');
    } finally {
      setTestingPush(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--cota-bg)] text-[var(--cota-ink)] px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] max-w-md mx-auto flex flex-col justify-between">
      <div>
        <header className="flex items-center justify-between pb-5 border-b border-[var(--cota-border)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 text-sm text-[var(--cota-muted)] hover:text-[var(--cota-ink)] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver</span>
          </button>
          <span className="text-xs font-medium tracking-[0.16em] uppercase text-[var(--cota-subtle)]">
            Configuración
          </span>
        </header>

        <div className="mt-6 space-y-6">
          {/* Push Notifications Card */}
          <section className="space-y-2.5">
            <h2 className="text-[11px] font-medium uppercase tracking-wider text-[var(--cota-subtle)] px-1">
              Alertas en vivo
            </h2>
            <div className="rounded-2xl bg-[var(--cota-surface)] border border-[var(--cota-border)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[var(--cota-bg)] border border-[var(--cota-border)] flex items-center justify-center text-[#10B981]">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Notificaciones Push</p>
                    <p className="text-xs text-[var(--cota-muted)]">
                      {pushEnabled ? 'Dispositivo suscrito' : 'Aviso al acertar o ganar'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={handleEnablePush}
                  className={`text-xs font-semibold px-3.5 py-1.5 rounded-full transition-colors ${
                    pushEnabled
                      ? 'bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30'
                      : 'bg-[var(--cota-ink)] text-[var(--cota-bg)]'
                  }`}
                >
                  {pushBusy ? 'Activando...' : pushEnabled ? 'Activas' : 'Activar'}
                </button>
              </div>

              {pushError && <p className="text-xs text-[#EF4444] pt-1">{pushError}</p>}

              {pushEnabled && (
                <div className="pt-2.5 border-t border-[var(--cota-border)] flex items-center justify-between">
                  <span className="text-xs text-[var(--cota-muted)]">
                    Verificar entrega en este equipo
                  </span>
                  <button
                    type="button"
                    disabled={testingPush}
                    onClick={handleTestPush}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--cota-ink)] hover:opacity-80"
                  >
                    <Send className="w-3 h-3" />
                    <span>{testingPush ? 'Enviando...' : 'Probar alerta'}</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Preferences Card */}
          <section className="space-y-2.5">
            <h2 className="text-[11px] font-medium uppercase tracking-wider text-[var(--cota-subtle)] px-1">
              Apariencia y seguridad
            </h2>
            <div className="rounded-2xl bg-[var(--cota-surface)] border border-[var(--cota-border)] divide-y divide-[var(--cota-border)]">
              <div className="px-4 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Moon className="w-4 h-4 text-[var(--cota-muted)]" />
                  <span className="text-sm">Modo oscuro</span>
                </div>
                <ToggleSwitch checked={darkMode} onChange={onToggleDarkMode} label="Modo oscuro" />
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <EyeOff className="w-4 h-4 text-[var(--cota-muted)]" />
                  <span className="text-sm">Ocultar montos por defecto</span>
                </div>
                <ToggleSwitch
                  checked={privacyDefault}
                  onChange={onTogglePrivacyDefault}
                  label="Ocultar montos por defecto"
                />
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <ScanFace className="w-4 h-4 text-[var(--cota-muted)]" />
                  <div>
                    <p className="text-sm">Face ID</p>
                    <p className="text-[11px] text-[var(--cota-muted)]">Acceso rápido local</p>
                  </div>
                </div>
                <ToggleSwitch
                  checked={faceIdEnabled}
                  onChange={handleToggleFaceId}
                  label="Desbloqueo con Face ID"
                />
              </div>
            </div>
          </section>

          {/* Bookmakers Card */}
          <section className="space-y-2.5">
            <h2 className="text-[11px] font-medium uppercase tracking-wider text-[var(--cota-subtle)] px-1">
              Casas activas
            </h2>
            <div className="rounded-2xl bg-[var(--cota-surface)] border border-[var(--cota-border)] divide-y divide-[var(--cota-border)]">
              {bookmakers.map((bk) => (
                <div key={bk.id} className="px-4 py-3.5 flex items-center justify-between">
                  <span className="text-sm">{bk.name}</span>
                  <ToggleSwitch
                    checked={bk.is_active}
                    onChange={() => onToggleBookmaker(bk.id)}
                    label={`Activar ${bk.name}`}
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Invite Code Card */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[11px] font-medium uppercase tracking-wider text-[var(--cota-subtle)]">
                Invitación ({inviteCodes.length}/5)
              </h2>
              <button
                type="button"
                disabled={creatingInvite || inviteCodes.length >= 5}
                onClick={handleCreateInviteCode}
                className="text-[11px] font-medium text-[var(--cota-ink)] underline underline-offset-4 disabled:opacity-40"
              >
                {creatingInvite ? 'Generando...' : 'Generar código'}
              </button>
            </div>
            <div className="rounded-2xl bg-[var(--cota-surface)] border border-[var(--cota-border)] divide-y divide-[var(--cota-border)]">
              {inviteCodes.length === 0 ? (
                <div className="px-4 py-3.5 flex items-center gap-3">
                  <KeyRound className="w-4 h-4 text-[var(--cota-muted)]" />
                  <span className="font-mono text-xs text-[var(--cota-muted)]">
                    Sin códigos disponibles
                  </span>
                </div>
              ) : (
                inviteCodes.map((code) => (
                  <div key={code} className="px-4 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <KeyRound className="w-4 h-4 text-[var(--cota-muted)]" />
                      <span className="font-mono text-xs text-[var(--cota-ink)]">{code}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(code).catch(() => {});
                        toast.success('Código copiado');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--cota-ink)] hover:opacity-80"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      <div className="pt-8">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full py-3.5 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/20 text-sm text-[#EF4444] font-medium inline-flex items-center justify-center gap-2 hover:bg-[#EF4444]/15 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Cerrar sesión</span>
        </button>
      </div>
    </div>
  );
}
