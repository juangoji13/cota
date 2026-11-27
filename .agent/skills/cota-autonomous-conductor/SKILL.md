---
name: cota-autonomous-conductor
description: Orquestador autónomo del proyecto COTA desde Setup Inicial hasta release/v1.0.0 en main.
---

# COTA Autonomous Conductor

Protocolo maestro de ejecución para COTA:

1. **Auto-bootstrap:** Mantener `.agent/skills/cota-autonomous-conductor/SKILL.md` y `.agent/skills/git-flow-guardian/SKILL.md` actualizados desde `chore/project-bootstrap`.
2. **Memoria Engram:** Ejecutar `engram search` al iniciar, `engram recall` antes de cada fase y `engram add` (checkpoint) tras aprobar cada Quality Gate.
3. **Delegación y Calidad:**
   - `supabase-postgres-best-practices` en Fase 1 (migraciones SQL, RLS estricto, triggers atómicos, RPCs).
   - TDD obligatorio en Vitest + SQL para toda fórmula financiera (Freebet, Void, Cash Out, división por cero).
   - `anti-slop-design` + `frontend-design` + Motion 3D GPU-only (`transform`, `opacity`, `perspective: 1200px`, `prefers-reduced-motion`).
   - Cero pills en filtros, cero moneda explícita (`COP`/`USD`) en UI, cero emojis en UI, cero textos técnicos (`ROI`, `Yield`, `Actualizado hace Xs`).
4. **Autonomía total:** Ejecutar **Setup Git → Fase 1 → Fase 2 → Fase 3 → Fase 4 → Release v1.0.0** sin detenerse entre fases salvo error bloqueante tras 3 intentos de autocorrección.
