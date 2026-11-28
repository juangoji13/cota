import { useState } from 'react';
import { toast } from 'sonner';
import { CotaLogo } from '../components/CotaLogo';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthPageProps {
  onAuthenticated: () => void;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);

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
          const { data: redeemed, error: rpcErr } = await supabase.rpc('redeem_invite_code', {
            p_code: inviteCode.trim(),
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
    <div className="min-h-dvh bg-white text-[#111111] flex flex-col justify-between px-6 py-12 max-w-md mx-auto">
      <div className="pt-8">
        <CotaLogo />
        <h1 className="mt-10 text-2xl font-semibold tracking-tight">
          {mode === 'login' ? 'Entrar a tu cuenta' : 'Activar invitación'}
        </h1>
        <p className="mt-2 text-sm text-[#666666]">
          Seguimiento en vivo de parlays y contabilidad exacta por casa.
        </p>

        <div className="mt-8 flex gap-6 border-b border-[#EAEAEA] pb-3 text-sm">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={mode === 'login' ? 'font-semibold text-[#111111]' : 'text-[#888888]'}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={mode === 'register' ? 'font-semibold text-[#111111]' : 'text-[#888888]'}
          >
            Tengo invitación
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs text-[#666666] mb-1.5">Código de invitación</label>
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="COTA-2026-XXXX"
                  className="w-full border-b border-[#EAEAEA] focus:border-[#111111] py-2.5 text-sm outline-none bg-transparent"
                />
              </div>
              <div>
                <label className="block text-xs text-[#666666] mb-1.5">Nombre</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Tu nombre"
                  className="w-full border-b border-[#EAEAEA] focus:border-[#111111] py-2.5 text-sm outline-none bg-transparent"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs text-[#666666] mb-1.5">Correo</label>
            <input
              type="email"
              required={isSupabaseConfigured}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="w-full border-b border-[#EAEAEA] focus:border-[#111111] py-2.5 text-sm outline-none bg-transparent"
            />
          </div>

          <div>
            <label className="block text-xs text-[#666666] mb-1.5">Contraseña</label>
            <input
              type="password"
              required={isSupabaseConfigured}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full border-b border-[#EAEAEA] focus:border-[#111111] py-2.5 text-sm outline-none bg-transparent"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-4 bg-[#111111] text-white py-3.5 text-sm font-medium rounded-full active:scale-[0.99] transition-transform disabled:opacity-50"
          >
            {loading
              ? 'Verificando...'
              : mode === 'login'
                ? 'Entrar'
                : 'Crear cuenta'}
          </button>
        </form>
      </div>

      {import.meta.env.DEV && !isSupabaseConfigured && (
        <div className="pt-8 border-t border-[#EAEAEA]">
          <button
            type="button"
            onClick={onAuthenticated}
            className="w-full py-3 text-sm font-medium text-[#111111] border border-[#EAEAEA] rounded-full"
          >
            Entrar en modo local
          </button>
        </div>
      )}
    </div>
  );
}
