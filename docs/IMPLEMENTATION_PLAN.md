# Plan de Implementación Futura — COTA (Post-v1.0.1)

Ideas y mejoras arquitectónicas identificadas durante la auditoría multi-skill para iteraciones futuras:

## 1. Base de Datos y Seguridad (Supabase / PostgreSQL)
- **RPCs transaccionales de apuestas (`place_bet`, `settle_bet`, `cashout_bet`):** Encapsular en `SECURITY DEFINER` la creación atómica de `bets` + `bet_groups` + `bet_legs` + `wallet_transactions ('stake')` y su liquidación (`'payout'`/`'cashout'`/`'void_refund'`).
- **Validación cruzada `bet_groups` vs `bet_legs`:** Trigger o `CHECK` compuesto `(bet_id, id)` para garantizar que `bet_legs.group_id` pertenezca al mismo `bet_id`.
- **Rachas en SQL:** Calcular `current_streak` y `best_streak` con *window functions* dentro de `get_performance_metrics` para paridad completa con `src/lib/store.ts`.
- **Balance por período real:** Separar `all_time_balance` de `period_balance` usando `settled_at >= p_from` o snapshot inicial en `wallet_transactions`.

## 2. Backend Worker y Motores en Vivo
- **Mercados avanzados de Fútbol:** Integrar endpoints de boxscore/play-by-play de ESPN/FotMob para resolver automáticamente córners, tarjetas, remates totales, remates al arco y player props de fútbol.
- **Rate-limiting y Auth JWT en Worker:** Validar el JWT de Supabase en `POST /api/scan` y `POST /api/push/subscribe`, con límite de peticiones por usuario y *circuit breaker* por proveedor externo (NBA CDN / ESPN).

## 3. Frontend PWA, UI y UX
- **Capa de repositorio unificada (`src/lib/repository.ts`):** Abstraer lectura/escritura entre `localStorage` y Supabase (fetch inicial, RPCs de métricas y sincronización con `useRealtimeBets`).
- **Edición de tickets y Bet Builders:** Permitir editar `stake`, `total_odds`, `group_odds` (cuando una selección en Bet Builder pasa a `void`) y eliminar selecciones desde un `EditBetDrawer`.
- **Suscripción Web Push iOS completa:** Conectar `SettingsBackFace` con `navigator.serviceWorker.ready.then(reg => reg.pushManager.subscribe(...))` enviando la suscripción al endpoint `POST /api/push/subscribe` del worker.
- **Íconos PNG y Splash Screens iOS:** Generar variantes PNG (`180x180`, `192x192`, `512x512`) para `apple-touch-icon` y manifest PWA en Safari iOS.
