# AGENTS.md — Reglas para Agentes de Desarrollo (`tucana-code`)

Este repositorio (`tucana-code`) implementa **Tucana Code**: *the local-first safety shield, loop guard, subscription savings tracker, and spend cap for Antigravity App, Claude Code, Codex, Gemini CLI, and Grok.*

---

## 1. Reglas de Alcance

1. **Separación de dominios:** No agregues UI/workers de calibración ML (`ECE`, *Brier*, *Active Learning*) ni fine-tuning aquí; eso vive en `tucana-lab` y se conecta exclusivamente mediante contratos JSONL versionados (`decision-trace.jsonl`, `feedback.jsonl`, `policy-calibration.json`).
2. **Higiene del repositorio:** Mantén fuera del repositorio specs de sprints pasados, decisiones internas de arquitectura y rutas personales locales (`/Users/...`).

---

## 2. Invariantes de Seguridad, Privacidad y Offline-First

1. **Invariante Sistema 0 → Sistema 1 (Nunca se niega a correr):**
   * Toda decisión de comando terminal pasa primero por **Sistema 0** determinista (`<1 ms`, `$0`, offline) en `@tucana/guardian`.
   * **Sistema 1** (`MLX`, `Ollama`, `LM Studio` o BYOK) solo evalúa zona gris (`uncertain`). Si no está configurado o falla la red/timeout, `@tucana/guardian` hace fallback graceful a `escalate` (confirmación humana) y registra la traza igualmente.
2. **Cero Telemetría (Invariante Estricto):**
   * Prohibido introducir PostHog, Axiom, Sentry o cualquier ingesta externa.
   * `apps/server/src/telemetry/AnalyticsService.ts` y `apps/server/src/telemetry/Identify.ts` deben mantenerse como *no-ops* locales sin red ni timers.
   * Las trazas de `@tucana/guardian` se escriben únicamente en disco local (`~/.tucana-code/traces/decision-trace.jsonl` o `TUCANA_TRACE_FILE`).
3. **CLI Fast-Paths sin Effect pesado:**
   * `@tucana/guardian`, `@tucana/jev-core` y `packages/cli` son **TypeScript/Node puro (cero dependencias de `effect`)** para que la CLI y la Control Tower (`localhost:5733`) arranquen sin cargar el grafo de `apps/server`.
4. **Higiene de Marca y Licencia (MIT):**
   * Conserva intacto [`LICENSE`](./LICENSE).
   * Todo el código, documentación y scopes de paquetes usan exclusivamente `@tucana/*` y `Tucana Code`.

---

## 3. Arquitectura y Paquetes Clave

* `packages/cli` (`tucana-code`): CLI pública y Control Tower Bento UI en `src/standaloneServer.ts` / `src/controlTowerHtml.ts`.
* `packages/guardian` (`@tucana/guardian`): Sistema 0 (`src/system0.ts`), Sistema 1 con fail-safe (`src/system1.ts`), monitor multi-moneda + Subscription Mode (`src/budget.ts`), hooks nativos (`src/hooks.ts`) y orquestador (`src/guardian.ts`).
* `packages/jev-core` (`@tucana/jev-core`): Tipos tipados (`Noul`, `Choice`, `Score`, `Box`) y escritor JSONL (`@tucana/jev-core/jsonl`).
* `apps/server` (`@tucana/server`) y `apps/web` (`@tucana/web`): Control plane opcional (`--workspace`) y UI ligera de worktrees.
* `schemas/decision-trace.schema.json`: Contrato puente compartido (`schema_version: "0.1.0"`). **Debe permanecer idéntico byte-a-byte con `tucana-lab/schemas/decision-trace.schema.json`.**

---

## 4. Verificación Obligatoria

```bash
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm run build
```
