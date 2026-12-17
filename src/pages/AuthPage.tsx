import { ScanFace } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CotaLogo } from '../components/CotaLogo';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthPageProps {
  onAuthenticated: () => void;
}

const FACE_ID_CRED_KEY = 'cota:faceid-cred-id:v1';

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return view;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasFaceId, setHasFaceId] = useState(false);

  useEffect(() => {
    try {
      const credId = window.localStorage.getItem(FACE_ID_CRED_KEY);
      if (credId && typeof PublicKeyCredential !== 'undefined') {
        setHasFaceId(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  async function handleFaceIdLogin() {
    try {
      const credId = window.localStorage.getItem(FACE_ID_CRED_KEY);
      if (!credId) return;
      setLoading(true);
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ id: fromBase64Url(credId), type: 'public-key' }],
          userVerification: 'required',
          timeout: 60000,
        },
      });
      if (!assertion) throw new Error('Verificación Face ID cancelada');

      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          onAuthenticated();
          return;
        }
        toast.info('Face ID verificado. Inicia sesión una vez para enlazar tu cuenta.');
      } else if (import.meta.env.DEV) {
        onAuthenticated();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo verificar Face ID');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured || !supabase) {
      if (import.meta.env.DEV) {
        onAuthenticated();
      } else {
        toast.error('Servicio de autenticación no configurado');
      }
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        onAuthenticated();
      } else {
        if (!inviteCode.trim()) {
          toast.error('Necesitas un código de invitación válido');
          return;
        }
        const { data: validCode, error: valErr } = await supabase.rpc('validate_invite_code', {
          p_code: inviteCode.trim(),
        });
        if (valErr || !validCode) {
          toast.error('Código de invitación inválido o ya utilizado');
          return;
        }
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (data.user) {
          if (!data.session) {
            toast.success('Cuenta creada. Confirma tu correo e inicia sesión para activar el código.');
            setMode('login');
            return;
          }
          const { data: redeemed, error: rpcErr } = await supabase.rpc('redeem_invite_code', {
            p_code: inviteCode.trim().toUpperCase(),
            p_display_name: displayName.trim() || 'Jugador',
          });
          if (rpcErr || !redeemed) {
            await supabase.auth.signOut();
            toast.error('No se pudo activar el código de invitación');
            return;
          }
          onAuthenticated();
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-[var(--cota-bg)] text-[var(--cota-ink)]">
      <div className="min-h-dvh w-full max-w-md mx-auto flex flex-col justify-between px-5 py-10">
        <div className="pt-4">
          <CotaLogo />
          <h1 className="mt-8 text-2xl font-semibold tracking-tight">
            {mode === 'login' ? 'Entrar a tu cuenta' : 'Activar invitación'}
          </h1>
          <p className="mt-2 text-sm text-[var(--cota-muted)]">
            Seguimiento en vivo de parlays y contabilidad exacta por casa.
          </p>

          <div className="mt-8 flex gap-6 border-b border-[var(--cota-border)] pb-3 text-sm">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={
                mode === 'login'
                  ? 'font-semibold text-[var(--cota-ink)]'
                  : 'text-[var(--cota-subtle)]'
              }
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={
                mode === 'register'
                  ? 'font-semibold text-[var(--cota-ink)]'
                  : 'text-[var(--cota-subtle)]'
              }
            >
              Tengo invitación
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs text-[var(--cota-muted)] mb-1.5">
                    Código de invitación
                  </label>
                  <input
                    type="text"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="COTA-2026-INIT1"
                    className="w-full border-b border-[var(--cota-border)] focus:border-[var(--cota-ink)] py-2.5 text-base outline-none bg-transparent rounded-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--cota-muted)] mb-1.5">Nombre</label>
                  <input
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Tu nombre"
                    className="w-full border-b border-[var(--cota-border)] focus:border-[var(--cota-ink)] py-2.5 text-base outline-none bg-transparent rounded-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs text-[var(--cota-muted)] mb-1.5">Correo</label>
              <input
                type="email"
                autoComplete="email"
                required={isSupabaseConfigured}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="w-full border-b border-[var(--cota-border)] focus:border-[var(--cota-ink)] py-2.5 text-base outline-none bg-transparent rounded-none"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--cota-muted)] mb-1.5">Contraseña</label>
              <input
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required={isSupabaseConfigured}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border-b border-[var(--cota-border)] focus:border-[var(--cota-ink)] py-2.5 text-base outline-none bg-transparent rounded-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-4 bg-[var(--cota-ink)] text-[var(--cota-bg)] py-3.5 text-sm font-medium rounded-full active:scale-[0.99] transition-transform disabled:opacity-50"
            >
              {loading
                ? 'Verificando...'
                : mode === 'login'
                  ? 'Entrar'
                  : 'Crear cuenta'}
            </button>

            {mode === 'login' && hasFaceId && (
              <button
                type="button"
                disabled={loading}
                onClick={handleFaceIdLogin}
                className="w-full py-3.5 text-sm font-medium text-[var(--cota-ink)] border border-[var(--cota-border)] rounded-full inline-flex items-center justify-center gap-2 hover:border-[var(--cota-ink)] transition-colors"
              >
                <ScanFace className="w-4 h-4" />
                <span>Entrar con Face ID</span>
              </button>
            )}
          </form>
        </div>

        {import.meta.env.DEV && !isSupabaseConfigured && (
          <div className="pt-8 border-t border-[var(--cota-border)]">
            <button
              type="button"
              onClick={onAuthenticated}
              className="w-full py-3 text-sm font-medium text-[var(--cota-ink)] border border-[var(--cota-border)] rounded-full"
            >
              Entrar en modo local
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
