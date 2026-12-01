# AGENTS.md — Reglas para Agentes de Desarrollo (`tucana-code`)

Este repositorio (`/Users/carlos/Tucana/tucana-code`) implementa **Tucana Code**: *the local-first safety & cost layer for Claude Code and Codex.*

---

## 1. Reglas de Alcance (Anti-Scope Creep)

1. **Contrato congelado (`v0.1`):** Antes de implementar o restaurar cualquier código, verifica que pertenezca a los **4 módulos IN** de [`SPEC.md`](./SPEC.md). Rechaza apps móviles, Electron, Telegram BYOB (diferido a `v0.2`), Auto-Router `Choice` (diferido a `v0.1.1`), y los 16 paquetes podados en Fase 2 (`cursor`/`fx`/`grok`/`kiro`/`muse`/`pi`, `jira`/`linear`, forjas distintas a GitHub, `1Password`).
2. **Separación de dominios:** No agregues UI/workers de calibración ML (`ECE`, *Brier*, *Active Learning*) ni fine-tuning aquí; eso vive en [`tucana-lab`](../tucana-lab) (Opción B limpia) y se conecta exclusivamente por `decision-trace.jsonl`.

---

## 2. Invariantes de Seguridad, Privacidad y Offline-First

1. **Invariante Sistema 0 → Sistema 1 (Nunca se niega a correr):**
   * Toda decisión de comando terminal pasa primero por **Sistema 0** determinista (`<1 ms`, `$0`, offline) en `@tucana/guardian`.
   * **Sistema 1** (`kev` local / Ollama o `jev-latest` API) solo evalúa zona gris (`uncertain`). Si no está configurado o falla la red/timeout, `@tucana/guardian` hace fallback graceful a `escalate` (confirmación humana) y registra la traza igualmente.
2. **Cero Telemetría (Invariante Estricto):**
   * Prohibido reintroducir PostHog, Axiom, Sentry o cualquier ingesta externa.
   * `apps/server/src/telemetry/AnalyticsService.ts` y `apps/server/src/telemetry/Identify.ts` deben mantenerse como *no-ops* locales sin red niTimers.
   * Las trazas de `@tucana/guardian` se escriben únicamente en disco local (`~/.tucana-code/traces/decision-trace.jsonl` o `TUCANA_TRACE_FILE`).
3. **CLI Fast-Paths sin Effect pesado:**
   * `@tucana/guardian` y `@tucana/jev-core` son **TypeScript/Node puro (cero dependencias de `effect`)** para que `apps/server/src/binMain.ts` despache `guard`, `hook`, `budget` y `trace` sin cargar el grafo de `binCli.ts`.
4. **Higiene de Marca y Licencia (MIT):**
   * Conserva intactos [`LICENSE`](./LICENSE) y [`NOTICE`](./NOTICE).
   * Prohibido usar marcas o scopes de `T3 Code` / `T3 Connect` / `@t3tools/*`. Usa `@tucana/*` y `Tucana Code`.

---

## 3. Arquitectura y Paquetes Clave

* `packages/guardian` (`@tucana/guardian`): Sistema 0 (`src/system0.ts`), Sistema 1 con fallback offline (`src/system1.ts`), monitor multi-moneda + kill-switch (`src/budget.ts`), orquestador + trazas (`src/guardian.ts`) y CLI (`src/cli.ts`).
* `packages/jev-core` (`@tucana/jev-core`): Tipos tipados (`Noul`, `Choice`, `Score`, `Box`) y escritor JSONL (`@tucana/jev-core/jsonl`).
* `apps/server` (`@tucana/server`, bin `tucana-code`): Fast-path CLI en `src/binMain.ts` + Control plane Node/Effect-TS + SQLite + Git Worktrees (solo Claude, Codex, OpenCode y GitHub).
* `apps/web` (`@tucana/web`): UI React 19 + Vite ligera para worktrees y diffs.
* `schemas/decision-trace.schema.json`: Contrato puente compartido (`schema_version: "0.1.0"`). **Debe permanecer idéntico byte-a-byte con `tucana-lab/schemas/decision-trace.schema.json`.**

---

## 4. Verificación Obligatoria

```bash
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm run build
```
