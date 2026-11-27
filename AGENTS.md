# AGENTS.md — Reglas para Agentes de Desarrollo (`tucana-code`)

Este repositorio (`/Users/carlos/Tucana/tucana-code`) implementa **Tucana Code**, un plano de control local-first para agentes de programación con **Sistema 1 (`jev-core`)**.

---

## 1. Reglas de Alcance (Anti-Scope Creep)

1. **Contrato congelado:** Antes de implementar una feature, verifica que pertenezca a los **6 módulos IN** de [`SPEC.md`](./SPEC.md). Si cae en la sección **OUT** (apps móviles nativas, Electron, relay cloud propio, login/pagos, nuevos proveedores fuera de v0.1), **recházala**.
2. **Separación de dominios:** No agregues herramientas de entrenamiento ML, cálculo de ECE/Brier ni bandeja de Active Learning aquí; eso vive en `tucana-lab` y se comunica únicamente mediante archivos `decision-trace.jsonl`.

---

## 2. Invariantes de Seguridad, Privacidad y Marca

1. **Cero Telemetría (Invariante Estricto):**
   * Prohibido reintroducir PostHog, Axiom, Sentry, endpoints de ingesta externos o envío de analíticas de uso.
   * `apps/server/src/telemetry/AnalyticsService.ts` y `apps/server/src/telemetry/Identify.ts` deben permanecer como *no-ops* sin red ni escritura de IDs de instalación.
   * Las trazas de decisiones de `jev-guardian` se guardan **únicamente en disco local** (`decision-trace.jsonl`).
2. **Higiene de Marca y Licencia (MIT):**
   * Conserva intactos [`LICENSE`](./LICENSE) y [`NOTICE`](./NOTICE) (incluyendo la atribución upstream a *T3 Tools Inc.*).
   * Prohibido usar nombres, logos, SVGs, favicons o dominios de `T3 Code`, `T3 Connect`, `t3.codes`, `T3Wordmark` o `@t3tools/*`. Usa el scope `@tucana/*` y la marca `Tucana Code`.

---

## 3. Arquitectura y Paquetes Clave

* `apps/server` (`@tucana/server`, binario `tucana-code`): Servidor Node/Effect-TS + SQLite + Git Worktrees + WebSocket/HTTP RPC.
* `apps/web` (`@tucana/web`): Frontend React 19 + Vite + Tailwind + TanStack Router.
* `packages/jev-core` (`@tucana/jev-core`): Adaptador Sistema 1 (`Noul`, `Choice`, `Score`, `Box`) en modo API (`@typesafe-ai/sdk`) y modo Local \$0 (`kev`/Ollama), más escritor JSONL local (`@tucana/jev-core/jsonl`).
* `schemas/decision-trace.schema.json`: Contrato puente compartido con `tucana-lab`. **Cualquier cambio en este esquema debe mantenerse idéntico byte-a-byte en ambos repositorios.**

---

## 4. Verificación Obligatoria Antes de Cerrar Tareas

```bash
corepack pnpm run typecheck
corepack pnpm run build
```

Y verificar que el grep de telemetría/marcas siga devolviendo 0 coincidencias en código de producción (`apps/`, `packages/`, `scripts/`).
