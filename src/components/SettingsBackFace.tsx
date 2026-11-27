import { ArrowLeft, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { Bookmaker } from '../types/cota';

interface SettingsBackFaceProps {
  bookmakers: Bookmaker[];
  privacyDefault: boolean;
  onTogglePrivacyDefault: () => void;
  onToggleBookmaker: (id: string) => void;
  onSignOut: () => void;
  onClose: () => void;
}

export function SettingsBackFace({
  bookmakers,
  privacyDefault,
  onTogglePrivacyDefault,
  onToggleBookmaker,
  onSignOut,
  onClose,
}: SettingsBackFaceProps) {
  const [pushEnabled, setPushEnabled] = useState(false);
  const [inviteCode] = useState('COTA-2026-INV1');

  async function handleEnablePush() {
    if (!('Notification' in window)) {
      toast.error('Este navegador no soporta alertas Push');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setPushEnabled(true);
      toast.success('Alertas Push activadas');
    } else {
      toast.error('Permiso de notificaciones denegado');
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
            <h2 className="text-xs text-white/50">Privacidad</h2>
            <label className="flex items-center justify-between py-3 border-b border-white/15 text-sm">
              <span>Ocultar montos por defecto</span>
              <input
                type="checkbox"
                checked={privacyDefault}
                onChange={onTogglePrivacyDefault}
                className="accent-[#10B981] w-4 h-4"
              />
            </label>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs text-white/50">Códigos de invitación</h2>
            <div className="flex items-center justify-between py-3 border-b border-white/15 text-sm">
              <span className="font-mono text-xs">{inviteCode}</span>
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
