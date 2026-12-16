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

Antes de hacer `commit` o `push` a `main`, verifica localmente todo el pipeline de [`ci.yml`](./.github/workflows/ci.yml):

```bash
corepack pnpm exec vp lint --report-unused-disable-directives <archivos-tocados>
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm exec vp test run packages/cli/src/releaseUpdater.test.ts packages/cli/src/cli.test.ts
node scripts/run-guardian-node-tests.mjs
corepack pnpm --filter tucana-code build
corepack pnpm run build
node scripts/verify-contract-parity.mjs   # cuando ../tucana-lab esté presente
```

---

## 5. Reglas de Git, CI/CD y Releases Limpias

1. **Historial público limpio y atómico:**
   * Usa *Conventional Commits* claros y orientados a producto (`feat:`, `fix:`, `docs:`, `chore:`).
   * Prohibido incluir jerga interna de planificación (*sprint*, *bloque*, *fase*), specs temporales, rutas personales locales o commits de relleno (`fix lint`, `fix ci`, `wip`) en `main`.
   * Mantén una única identidad de autor consistente en el repositorio.
2. **Cero ❌ rojos en `main` (Pre-Push Gate):**
   * Nunca hagas `push` a `main` sin haber pasado localmente lint, `typecheck`, tests de Guardian + CLI y ambos builds (`tucana-code` + `apps/*`).
   * Para cambios amplios o experimentales, trabaja en una rama temporal, integra con **squash merge** una vez CI esté en verde y elimina inmediatamente la rama remota tras integrar.
3. **Releases limpias sin runs fallidos ([`release.yml`](./.github/workflows/release.yml)):**
   * Prepara siempre versión (`packages/cli/package.json`, `packages/guardian/package.json`, `packages/cli/src/{bin,dispatch,standaloneServer,controlTowerHtml}.ts`) y `CHANGELOG.md` en el mismo commit antes de lanzar la release.
   * **Con `secrets.NPM_TOKEN` configurado en GitHub:** publica subiendo el commit a `main` y el tag anotado `vX.Y.Z`.
   * **Sin `secrets.NPM_TOKEN` configurado:** **NO** ejecutes `git push --tags` manualmente (el workflow fallará en el paso de npm dejando un ❌ rojo en `main`). Haz `push` solo a `main`, espera a que `CI` termine en verde y lanza la release mediante dispatch manual para que el propio workflow cree el tag, `SHA256SUMS.txt` y los artefactos en GitHub Releases:
     ```bash
     gh workflow run release.yml --ref main -f tag=vX.Y.Z -f skip_npm=true
     ```
4. **Higiene del árbol y artefactos temporales:**
   * Confirma `git status --short` limpio antes y después de cada tarea y verifica que no existan secretos, tokens ni archivos temporales en el repo.
