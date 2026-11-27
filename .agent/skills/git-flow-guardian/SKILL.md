---
name: git-flow-guardian
description: Reglas estrictas de ramificación Git Flow, Conventional Commits y seguridad de secretos para COTA.
---

# Git Flow Guardian

## Modelo de Ramas
| Rama | Propósito | Origen | Destino |
| :--- | :--- | :--- | :--- |
| `main` | Producción estable, etiquetada con SemVer (`v1.0.0`). Prohibido commitear directo. | `release/*`, `hotfix/*` | — |
| `develop` | Integración continua del proyecto. | `main` | `release/*` |
| `feature/*` | Nuevas funcionalidades (1 rama por fase/módulo). | `develop` | `develop` |
| `release/*` | Preparación, QA y congelación de nueva versión. | `develop` | `main` y `develop` |
| `hotfix/*` | Correcciones urgentes en producción. | `main` | `main` y `develop` |
| `bugfix/*` | Solución de errores detectados en desarrollo. | `develop` | `develop` |
| `chore/*` | Mantenimiento, dependencias, configuración y tooling. | `develop` | `develop` |
| `docs/*` | Cambios exclusivos en documentación (`README.md`, `prd_cota.md`). | `develop` | `develop` |

## Reglas Obligatorias
1. **Conventional Commits:** `<tipo>(<alcance>): <descripción corta en imperativo>` (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`).
2. **Merges limpios:** Integrar `feature/*`, `bugfix/*`, `chore/*` y `docs/*` a `develop` con `--no-ff`.
3. **Cero secretos en Git:** Verificar `git status` y `git diff --cached` antes de cada commit para impedir `.env`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` o claves VAPID privadas.
4. **CI en GitHub:** Mantener `.github/workflows/ci.yml` ejecutando `npm run test` y `npm run build` en push/PR a `develop` y `main`.
