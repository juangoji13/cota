# PRD-COTA.md — Especificación Maestra, Flujo Git y Orquestador Autónomo

> **INSTRUCCIÓN DE ARRANQUE AUTÓNOMO (LEER PRIMERO)**
> Al recibir este archivo, actúa de inmediato como **`cota-autonomous-conductor`**:
> 1. **Auto-instalación de Skills del Proyecto:** Crea automáticamente:
>    - `.agent/skills/cota-autonomous-conductor/SKILL.md` (reglas de la Sección 10).
>    - `.agent/skills/git-flow-guardian/SKILL.md` (reglas de la Sección 9).
>    - Verifica y activa `Engram` junto con el stack de skills: `postgres-best-practices` (Supabase), `Superpowers` (TDD), `Ponytail`, `Handoff`, `Caveman`, `anti-slop-design`, `Frontend Design`, `Design Engineering / Motion`, `Humanizer`, `zod-strict-schemas` y `pwa-offline-sync`.
> 2. **Inicialización Git:** Antes de escribir código de aplicación, inicializa el repositorio con la rama base `main`, crea la rama de integración `develop`, y trabaja cada fase en su rama correspondiente (`chore/*`, `feature/*`, `release/*`) aplicando commits atómicos en formato Conventional Commits.
> 3. **Memoria Engram:** Ejecuta `engram_briefing` al iniciar y guarda un `engram_checkpoint` al aprobar cada fase.
> 4. **Ejecución en Un Solo Intento:** No te detengas a pedir confirmación entre fases. Ejecuta **Setup Git → Fase 1 → Fase 2 → Fase 3 → Fase 4 → Release v1.0.0** de corrido. Solo detente si falta una variable de entorno crítica en `.env` o si un Quality Gate falla tras 3 intentos de autocorrección.

---

## 1. Visión del Producto e Identidad

* **Nombre:** `COTA`
* **Objetivo:** PWA móvil personal (extensible a usuarios por invitación) para seguir en vivo cada línea de parlays deportivos, escanear tickets desde una o varias capturas de pantalla y llevar contabilidad exacta por casa de apuestas y pozo general.
* **Fecha objetivo de uso real:** 1 de enero.
* **Regla de moneda:** Interna (`COP` en base de datos, preparada para multimoneda futura). **PROHIBIDO** mostrar `COP`, `USD` ni texto de divisa en la interfaz. Usar únicamente separador de miles (ej. `1.240.000`).
* **Logo en código (`src/components/CotaLogo.tsx`):** SVG vectorial minimalista en código (sin PNG ni JPG): 3 barras horizontales animadas con física *spring* en `motion/react`, punto verde `#10B981` en la primera línea cumplida y wordmark `COTA` en mayúsculas (`tracking-[0.18em]`), usando `currentColor` para personalización total.

---

## 2. Sistema Visual y Reglas Anti-Slop (Estrictas)

* **Paleta Editorial:**
  * Fondo principal: `#FFFFFF` (blanco puro).
  * Superficies sutiles / barras base: `#F5F5F5` y divisores `1px solid #EAEAEA`.
  * Primario / tipografía / botones: `#111111` (negro profundo).
  * Color estrictamente funcional: `#10B981` (verde esmeralda, solo línea/parlay cumplido), `#EF4444` (rojo, solo perdido definitivo).
* **Patrones PROHIBIDOS (Falla el Quality Gate si aparecen):**
  * Cero *pills*, etiquetas o chips con fondo relleno en filtros (los filtros son texto plano tipográfico).
  * Cero tarjetas pesadas con bordes/sombras repetitivas (usar listas editoriales limpias separadas por líneas de `1px`).
  * Cero gradientes neón, cero emojis en UI, cero textos técnicos como *"Actualizado hace Xs"*, *"ROI"* o *"Yield"*.
* **Navegación y Acciones:**
  * **Dock inferior flotante (cápsula negra):** 4 secciones exclusivas (`En juego`, `Historial`, `Billetera`, `Perfil`), solo íconos sin etiquetas de texto.
  * **Botón de Acción Flotante (`+` FAB):** Círculo negro independiente en la esquina inferior derecha (fuera del dock). Despliega 3 acciones rápidas: `Subir capturas`, `Anotar a mano`, `Mover dinero`.
  * **Modo Privacidad Global:** Ícono de ojo discreto en el encabezado + gesto de mantener presionado / doble toque sobre el saldo principal para ocultar todos los montos (`••••••`).

---

## 3. Sistema de Animaciones 3D (GPU 60/120fps)

Librerías obligatorias: `motion/react`, `@number-flow/react`, `vaul`, `@use-gesture/react`, `sonner` y `canvas-confetti` personalizado. Todas las animaciones corren exclusivamente sobre `transform` y `opacity` con `perspective: 1200px` y soporte a `prefers-reduced-motion`:

1. **Cambio de Pantalla (Dock) — Giro de Cubo 3D:** Rotación direccional sobre eje vertical (`rotateY: ±28deg`, `translateZ: -120px`) según el sentido de navegación. El dock inferior permanece fijo al frente.
2. **Cambio de Casa de Apuestas (`Todas`, `BetPlay`, `RushBet`, `Betano`) — Efecto Rodillo:** El contenido realiza un giro rápido en perspectiva (`rotateX`) revelando la casa seleccionada mientras las cifras ruedan con `NumberFlow`.
3. **Entrada a Configuración — Volteo Completo 180° (Cara B):** Al tocar Configuración, toda la app gira 180° en 3D revelando su cara trasera (Alertas Push iOS, orden/activación de casas, Privacidad por defecto, Códigos de invitación, Cuenta y seguridad).
4. **Eventos de Victoria y Cash Out:**
   * *Línea cumplida:* Giro mecánico de 360° en eje X (estilo tablero de aeropuerto) aterrizando en verde `#10B981`.
   * *Parlay ganado:* Micro-retroceso físico (*recoil*), `NumberFlow` rodando a alta velocidad y explosión 3D de piezas geométricas estrictamente en 3 colores (`#111111`, `#D4D4D4`, `#10B981`).
   * *Cash Out confirmado:* El ticket se inclina en 3D y vuela en curva hacia el ícono de Billetera en el dock, generando rebote al impactar.

---

## 4. Arquitectura Técnica (100% Gratuita y Ligera)

* **Frontend PWA:** React + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` (manifest iOS + Service Worker con soporte Web Push).
* **Base de Datos y Auth:** Supabase (PostgreSQL) auto-hospedado con Auth (correo + contraseña, registro bloqueado por código de invitación) y Supabase Realtime.
* **Backend Worker (Node.js + TypeScript en servidor propio):**
  * **Escáner Multi-Imagen IA:** Compresión en cliente a WebP (máx. 1080px) → envío de 1 a 3 capturas juntas a **Gemini Flash (tier gratuito)** con validación **Zod** estricta. Deduplica líneas solapadas por scroll, reconoce formatos de `BetPlay`, `RushBet` y `Betano`, agrupa **Bet Builders**, detecta **Freebets**, soporta tickets **ya liquidados** (para registros atrasados) y alerta posibles duplicados.
  * **Motor en Vivo (Modo Sueño):** 0 peticiones si no hay partidos activos. Cuando hay tickets `live`/`pending` en horario de partido, consulta cada **40-60 segundos** con caché compartido en memoria:
    * **NBA:** `cdn.nba.com/static/json/liveData/boxscore/...`
    * **Fútbol (6 ligas europeas):** Premier League, LaLiga, Serie A, Bundesliga, Ligue 1 y Primeira Liga vía endpoints públicos ESPN/FotMob cacheados.
  * **Web Push iOS:** Librería `web-push` con claves VAPID (sin Firebase). Textos 100% humanizados: *"Luka Doncic cumplió los 30 puntos. Faltan 3 líneas"*, *"Se cayó el parlay en los 30 pts de Doncic"*, *"¡Parlay adentro! Se cumplieron todas las líneas"*.

---

## 5. Mercados Soportados (v1)

* **NBA:** Ganador (Moneyline), Hándicap, Total de puntos del partido, Player Props (Puntos, Rebotes, Asistencias, Triples, P+R+A).
* **Fútbol (6 ligas principales de Europa):** Ganador (1X2), Doble oportunidad, Ambos anotan (BTTS), Más/Menos goles, Córners, Tarjetas, Player Props (Goles, Asistencias, Remates totales, Remates al arco).

---

## 6. Esquema de Base de Datos (PostgreSQL / Supabase)

### Tablas Obligatorias
1. `invite_codes` (`code PK`, `created_by`, `used_by`, `used_at`, `created_at`)
2. `profiles` (`id PK`, `display_name`, `currency_code DEFAULT 'COP'`, `privacy_mode DEFAULT FALSE`, `created_at`)
3. `bookmakers` (`id PK`, `user_id`, `name`, `current_balance NUMERIC(14,2) DEFAULT 0`, `created_at`)
4. `bets` (`id PK`, `user_id`, `bookmaker_id`, `status IN ('pending','live','won','lost','cashout','void')`, `is_freebet BOOLEAN`, `stake`, `total_odds`, `potential_payout`, `actual_payout`, `share_token UUID UNIQUE`, `is_shared BOOLEAN`, `placed_at`, `settled_at`)
5. `bet_groups` (`id PK`, `bet_id`, `is_bet_builder BOOLEAN`, `group_odds`, `match_external_id`, `match_name`)
6. `bet_legs` (`id PK`, `bet_id`, `group_id`, `sport IN ('nba','football')`, `league`, `match_external_id`, `match_name`, `player_name`, `market_type`, `operator IN ('>=','<=','=')`, `target_value`, `current_value`, `leg_odds`, `status`, `notified_at`)
7. `wallet_transactions` (`id PK`, `user_id`, `bookmaker_id`, `bet_id`, `type IN ('deposit','withdrawal','stake','payout','cashout','void_refund')`, `amount`, `created_at`)
8. `push_subscriptions` (`id PK`, `user_id`, `endpoint UNIQUE`, `p256dh`, `auth`, `created_at`)

### Seguridad y Triggers
* **RLS estricto** en todas las tablas (`auth.uid() = user_id`).
* **Triggers contables atómicos** en `wallet_transactions` para mantener sincronizado `bookmakers.current_balance`.
* **RPC Pública (`get_shared_bet(p_token UUID)`):** `SECURITY DEFINER`. Devuelve únicamente partidos, líneas, progreso y cuotas. **Jamás** expone `stake`, `potential_payout`, `actual_payout` ni `user_id`.

---

## 7. Reglas Financieras y Métricas Exactas (3 Vistas RPC)

### Reglas Matemáticas (TDD Obligatorio en Vitest + SQL)
* **Freebet:** No descuenta saldo real ni suma a `total_staked_real`. Ganancia neta = `(stake * total_odds) - stake`.
* **Línea Nula (Void):** Su cuota pasa a `1.00`, recalculando `total_odds` y `potential_payout` al instante. En Bet Builder permite ajustar la sub-cuota del grupo.
* **Cash Out Total:** Cierra el ticket, guarda `actual_payout` y abona el dinero a la billetera correspondiente.
* **División por cero:** Devolver `0` o `—`, nunca `NaN` ni `Infinity`.

### Métricas Obligatorias (Filtro por defecto: desde el 1 de enero)
1. **Dinero y Capital (`get_wallet_summary`):**
   * `Saldo disponible` (`SUM(current_balance)`)
   * `Saldo por casa` (`BetPlay`, `RushBet`, `Betano`)
   * `Depósitos` (`SUM(amount) WHERE type='deposit'`)
   * `Retiros` (`SUM(ABS(amount)) WHERE type='withdrawal'`)
   * `Balance del año` (`(Saldo disponible + Retiros) - Depósitos`)
   * `Flujo neto en juego` (`SUM(actual_payout) - SUM(stake WHERE is_freebet=false)`)
2. **Rendimiento y Resultados (`get_performance_metrics`):**
   * `Rendimiento`: `(Flujo neto en juego / SUM(stake real)) * 100` → *"Por cada 100 que juegas, te quedan X de ganancia"*.
   * `Crecimiento sobre depósitos`: `(Balance del año / Depósitos) * 100`.
   * `Cuota promedio ganada`: `AVG(total_odds) WHERE status='won'`.
   * `Total ganados` / `Total perdidos` / `Cash out` (cantidad + dinero recuperado).
   * `% de victoria`: Parlays ganados / parlays cerrados (`won` + `lost`).
   * `Líneas individuales`: % de acierto por selección individual.
   * `Promedio de líneas`: Media de selecciones en parlays ganados.
   * `Tu fuerte (Deporte)`: % de acierto NBA vs. Fútbol.
   * `Tu mejor mercado` y `Tu punto débil`: Top 1 y Bottom 1 por % de acierto (mínimo 5 líneas).
   * `Donde mejor te va`: Ranking real entre BetPlay, RushBet y Betano.
   * `Ganancia con Freebets`: Dinero limpio sacado de apuestas gratis.
   * `Racha actual y mejor racha` + `Mejor golpe del año` (mayor ganancia neta y cuota).
3. **Evolución (`get_monthly_evolution`):** Balance neto mes a mes desde enero.

---

## 8. Plan de Ejecución por Fases, Ramas Git y Quality Gates

* **Setup Inicial (`chore/project-bootstrap` → `develop`):**
  * Configurar `.gitignore` estricto (bloquear `.env`, llaves privadas VAPID, archivos locales de Engram y `node_modules`), `.env.example`, ramas `main` y `develop`, y crear las skills en `.agent/skills/`.
* **Fase 1 (`feature/db-auth-pwa` → `develop`):**
  * Migraciones SQL, RLS, triggers, RPCs, scaffold React/Vite/Tailwind/PWA, Auth por invitación, `CotaLogo.tsx`.
  * *Gate 1:* Migraciones válidas, RLS verificado sin fuga de montos en `/p/:token`, `npm run build` en verde.
* **Fase 2 (`feature/ai-scanner` → `develop`):**
  * Microservicio Node.js + Gemini Flash + Zod + compresión WebP + pantalla *Revisar y guardar* (incluyendo tickets ya liquidados y detección de duplicados).
  * *Gate 2:* Tests unitarios en Vitest pasando al 100% para Void, Freebet, Cash Out y división por cero.
* **Fase 3 (`feature/live-worker-push` → `develop`):**
  * Worker con modo sueño (NBA CDN + ESPN/FotMob 6 ligas), Supabase Realtime, Web Push VAPID con textos humanizados.
  * *Gate 3:* Validación Zod con mocks de NBA/Fútbol + verificación de disparo de alertas.
* **Fase 4 (`feature/wallet-metrics-3d` → `develop`):**
  * Conexión de las 3 RPCs, Modo Privacidad, Configuración Cara B (180°), giro de cubo en dock, rodillo por casa, impacto 3D + confeti editorial al ganar.
  * *Gate 4:* Auditoría `anti-slop-design` aprobada (0 pills, 0 moneda explícita, 0 textos técnicos), suite de tests y build final en verde.
* **Cierre de Versión (`release/v1.0.0` → `main` + `develop`):**
  * Verificación final de `README.md` (`docs/readme-setup`), tag `v1.0.0` en `main` y actualización sincronizada en `develop`.

---

## 9. Skill Guardiana de Git y GitHub (`git-flow-guardian`)

El agente debe crear `.agent/skills/git-flow-guardian/SKILL.md` aplicando estrictamente este modelo de ramas:

| Rama | Propósito | Origen | Destino |
| :--- | :--- | :--- | :--- |
| `main` | Producción estable, siempre desplegable, etiquetada con SemVer (`v1.0.0`). **Prohibido commitear directo.** | `release/*`, `hotfix/*` | — |
| `develop` | Integración continua del proyecto. | `main` | `release/*` |
| `feature/*` | Nuevas funcionalidades (1 rama por fase/módulo). | `develop` | `develop` |
| `release/*` | Preparación, QA y congelación de nueva versión. | `develop` | `main` y `develop` |
| `hotfix/*` | Correcciones urgentes en producción. | `main` | `main` y `develop` |
| `bugfix/*` | Solución de errores detectados en desarrollo. | `develop` | `develop` |
| `chore/*` | Mantenimiento, dependencias, configuración y tooling. | `develop` | `develop` |
| `docs/*` | Cambios exclusivos en documentación (`README.md`, `PRD-COTA.md`). | `develop` | `develop` |

### Reglas Obligatorias de Commits y Seguridad Git
1. **Conventional Commits:** Todo commit sigue `<tipo>(<alcance>): <descripción corta en imperativo>` (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`).
2. **Merges limpios:** Integrar `feature/*`, `bugfix/*`, `chore/*` y `docs/*` a `develop` con `--no-ff` para conservar trazabilidad clara del historial en GitHub.
3. **Cero secretos en Git:** Antes de cada commit verificar `git status` y `git diff --cached` para garantizar que nunca se suban `.env`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` ni claves VAPID privadas.
4. **Higiene de GitHub:** Incluir `.github/workflows/ci.yml` básico para correr `npm run test` y `npm run build` en cada push/PR a `develop` y `main`.

---

## 10. Protocolo del Orquestador (`cota-autonomous-conductor`)

1. **Auto-bootstrap:** Al leer este PRD, crea `.agent/skills/cota-autonomous-conductor/SKILL.md` y `.agent/skills/git-flow-guardian/SKILL.md` en la rama `chore/project-bootstrap`.
2. **Memoria Engram:** Usa `engram_briefing` al arrancar, `engram_recall` antes de cada fase y `engram_checkpoint` tras aprobar cada Quality Gate.
3. **Delegación disciplinada:** Aplica `postgres-best-practices` en Fase 1, `Superpowers` (TDD obligatorio en toda fórmula financiera) en todas las fases, `Ponytail` para evitar refactors destructivos, `anti-slop-design` + `Design Engineering / Motion` + `Humanizer` en UI/3D, y `Caveman` + `Handoff` para reportes internos compactos.
4. **Autonomía total:** Ejecuta desde el Setup Git hasta el tag `v1.0.0` en `main` sin detenerte entre fases, reportando al final el árbol de ramas/commits listos para `git push --all origin && git push --tags origin`.