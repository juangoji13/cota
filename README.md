# COTA

PWA móvil personal (extensible por invitación) para seguir en vivo cada línea de parlays deportivos, escanear tickets desde capturas de pantalla con IA y llevar contabilidad exacta por casa de apuestas (`BetPlay`, `RushBet`, `Betano`).

## Requisitos

- Node.js 22+
- Proyecto Supabase (PostgreSQL + Auth + Realtime)
- Clave de Gemini API (`GEMINI_API_KEY`) para el escáner multi-imagen
- Claves VAPID (`npx web-push generate-vapid-keys`) para Web Push iOS

## Configuración Rápida

1. Copia `.env.example` a `.env` y completa tus credenciales.
2. Ejecuta las migraciones en `supabase/migrations/0001_initial_schema.sql` y `supabase/migrations/0002_rpcs.sql`.
3. Instala dependencias y ejecuta pruebas:

```bash
npm install
npm run test
npm run build
npm run worker:build
```

4. Inicia frontend y worker en desarrollo:

```bash
npm run dev
npm run worker:dev
```
