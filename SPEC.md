# SPEC.md — Tucana Code (`MVP v0.1` Alcance Congelado)

> **The local-first safety & cost layer for Claude Code, Codex, and OpenCode. Same agents. Hard spend caps. Sub-millisecond guardrails.**
>
> **Contrato de alcance para `tucana-code`**. Ninguna funcionalidad fuera de la sección **IN** puede agregarse antes de completar y verificar `v0.1`.

---

## 1. Definición del Producto y ICP Día 1

Capa local-first de seguridad y control de gasto (CLI sidecar + hooks + UI ligera) para agentes de programación existentes (**Claude Code**, **Codex** y **OpenCode**).

* **ICP Día 1:** Desarrolladores que consumen modelos mediante **API pay-as-you-go** (OpenRouter, DeepSeek, Anthropic API, OpenAI API) o fallback gratuito con Ollama, donde el control presupuestario y el bloqueo temprano generan ahorro real en dinero.
* **Arquitectura de ejecución:** **Sistema 0 → Sistema 1**, nunca se niega a operar sin internet ni sin API keys externas:
  1. **Sistema 0 (`<1 ms`, `$0`, 100% offline):** Reglas deterministas para comandos seguros de solo lectura/validación (`allow`) y comandos destructivos/exfiltración (`block`).
  2. **Sistema 1 opcional (`kev` local / Ollama o `jev-latest` vía `@typesafe-ai/sdk`):** Se ejecuta únicamente sobre comandos en zona gris (`uncertain`). Si no hay motor Sistema 1 configurado o alcanzable, escala gracefully al usuario (`escalate`) y registra la traza igualmente.
* **Licencia:** MIT desde el commit 0 ([`LICENSE`](./LICENSE)).
* **Contrato puente compartido:** [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json) (`schema_version: "0.1.0"`).

---

## 2. ✅ IN — Entra en MVP v0.1 (Lanzamiento 7–10 días)

| # | Módulo | Qué hace exactamente | Criterio de "Terminado" |
| :--- | :--- | :--- | :--- |
| **1** | **Núcleo Limpio + CLI Sidecar** | Base `tucana-code` (Claude Code + Codex + OpenCode + GitHub + Worktrees/Diffs + Cockpit local, sin telemetría ni proveedores/forjas fuera de alcance) + fast-paths CLI (`guard`, `hook`, `budget`, `trace`) sin arrancar servidor pesado. | `typecheck` + `build` verdes; CLI responde en frío sin cargar UI/Effect pesado. |
| **2** | **`@tucana/guardian` (`Sistema 0 → Sistema 1`)** | Evalúa comandos bash antes de ejecutarse (`PreToolUse` hook de Claude Code o `guard check` wrapper): auto-aprueba seguros (`Sistema 0` o `Noul >= 0.95`), bloquea destructivos (`Sistema 0` o `Noul <= 0.25`) y escala zona gris offline/online sin negarse a correr. | 0 falsos auto-aprobados; fallback offline graceful verificado en tests y CLI. |
| **3** | **Monitor en Moneda Local + Kill Switch** | Calcula gasto por hilo y diario para modelos pay-as-you-go en **USD, MXN, COP, ARS, BRL, CLP, PEN**, persiste estado local (`~/.tucana-code/budget.json`) y detiene el agente al superar el límite (`guard`/`hook` devuelve `deny`). | Al superar `threadLimitUsd` o `dailyLimitUsd`, detiene ejecución mostrando moneda local. |
| **4** | **Exportador Local `decision-trace.jsonl`** | Registra cada decisión de guardrail y corte de kill-switch en `~/.tucana-code/traces/decision-trace.jsonl` (cero red) válido contra [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json) y resumible con `tucana-code trace summary`. | Archivo `.jsonl` validado con `tucana-lab-worker validate-traces` (`errors: []`). |

---

## 3. ❌ OUT — Prohibido en MVP v0.1 (Diferido o Eliminado)

* **Diferido a `v0.2` (antes `v0.1.1`):** Auto-Router de complejidad (`Choice`: barato vs. frontera) — se activa solo cuando existan trazas reales del primer lanzamiento (`v0.1.1` se reservó para el parche de instalación y compatibilidad con LM Studio).
* **Diferido a `v0.2`:** Conector Telegram BYOB, instaladores Electron firmados para macOS/Windows.
* **Eliminado en Poda Fase 2 (OUT permanente de v0.1):**
  * Apps nativas iOS / Android (`apps/mobile`), relay cloud remoto, cuentas/login/pagos.
  * Proveedores adicionales (`cursor`, `fx`, `grok`, `kiro`, `muse`, `pi`).
  * Forjas adicionales fuera de GitHub (`azure-devops`, `bitbucket`, `cursor-origin`, `forgejo`, `gitcafe`, `gitlab`, `tanstack-source`).
  * Trackers externos (`jira`, `linear`) y secretos `1Password`.
