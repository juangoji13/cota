import { Activity, Clock, Plus, User, Wallet } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';

export type TabKey = 'live' | 'history' | 'wallet' | 'profile';

interface BottomDockProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  onActionScan: () => void;
  onActionManual: () => void;
  onActionMoveMoney: () => void;
  walletImpactKey?: number;
}

const TABS: Array<{ key: TabKey; label: string; Icon: typeof Activity }> = [
  { key: 'live', label: 'En juego', Icon: Activity },
  { key: 'history', label: 'Historial', Icon: Clock },
  { key: 'wallet', label: 'Billetera', Icon: Wallet },
  { key: 'profile', label: 'Perfil', Icon: User },
];

export function BottomDock({
  activeTab,
  onSelectTab,
  onActionScan,
  onActionManual,
  onActionMoveMoney,
  walletImpactKey = 0,
}: BottomDockProps) {
  const [fabOpen, setFabOpen] = useState(false);

  useEffect(() => {
    if (!fabOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFabOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fabOpen]);

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 pointer-events-none pb-[max(1rem,env(safe-area-inset-bottom))] px-5">
      <div className="max-w-md mx-auto flex items-end justify-between gap-3">
        {/* Black capsule dock: 4 icons only, no text labels */}
        <nav
          aria-label="Navegación principal"
          className="pointer-events-auto flex items-center bg-[#111111] text-white rounded-full px-3 py-2 shadow-lg border border-white/15"
        >
          {TABS.map(({ key, label, Icon }) => {
            const isActive = activeTab === key;
            const isWallet = key === 'wallet';
            return (
              <motion.button
                key={key}
                type="button"
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  setFabOpen(false);
                  onSelectTab(key);
                }}
                animate={
                  isWallet && walletImpactKey > 0
                    ? { scale: [1, 1.28, 0.94, 1] }
                    : { scale: 1 }
                }
                transition={{ duration: 0.35 }}
                className={`relative p-3 rounded-full transition-opacity ${
                  isActive ? 'opacity-100' : 'opacity-45 hover:opacity-75'
                }`}
              >
                <Icon className="w-5 h-5 stroke-[1.8]" />
                {isActive && (
                  <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#10B981]" />
                )}
              </motion.button>
            );
          })}
        </nav>

        {/* Independent + FAB */}
        <div className="pointer-events-auto relative flex flex-col items-end">
          {fabOpen && (
            <div className="mb-3 flex flex-col items-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setFabOpen(false);
                  onActionScan();
                }}
                className="bg-[#111111] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-md"
              >
                Subir capturas
              </button>
              <button
                type="button"
                onClick={() => {
                  setFabOpen(false);
                  onActionManual();
                }}
                className="bg-[#111111] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-md"
              >
                Anotar a mano
              </button>
              <button
                type="button"
                onClick={() => {
                  setFabOpen(false);
                  onActionMoveMoney();
                }}
                className="bg-[#111111] text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-md"
              >
                Mover dinero
              </button>
            </div>
          )}

          <button
            type="button"
            aria-label="Acciones rápidas"
            aria-expanded={fabOpen}
            onClick={() => setFabOpen((v) => !v)}
            className="w-13 h-13 rounded-full bg-[#111111] text-white flex items-center justify-center shadow-lg border border-white/15 active:scale-95 transition-transform"
          >
            <motion.div
              animate={{ rotate: fabOpen ? 45 : 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
            >
              <Plus className="w-5 h-5 stroke-[2]" />
            </motion.div>
          </button>
        </div>
      </div>
    </div>
  );
}
