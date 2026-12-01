# Tucana Code

> **The local-first safety & cost layer for Claude Code and Codex. Same agents. Less money. Fewer risks.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Telemetry: Zero](https://img.shields.io/badge/Telemetry-Zero-brightgreen.svg)](#transparencia-y-cero-telemetría)

---

## Qué hace en `v0.1`

1. **Guardrail CLI & Hook (`@tucana/guardian`, Sistema 0 → Sistema 1):** Evalúa comandos bash antes de ejecutarse (`tucana-code guard check` o hook `PreToolUse` de Claude Code). Reglas deterministas (`<1 ms`, `$0`, offline) resuelven comandos seguros de lectura/tests y bloquean destructivos; la zona gris consulta `kev` local / `jev-latest` o escala gracefully sin negarse a correr nunca.
2. **Monitor de Gasto en Moneda Local + Kill-Switch:** Presupuesto por hilo y diario en **USD, MXN, COP, ARS, BRL, CLP, PEN** para usuarios pay-as-you-go (OpenRouter, DeepSeek, Anthropic/OpenAI API, Ollama), deteniendo el agente al cruzar el tope configurado.
3. **Exportador Local `decision-trace.jsonl`:** Registra cada decisión en `~/.tucana-code/traces/decision-trace.jsonl` siguiendo [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json) (`0.1.0`), listo para calibrar en [`tucana-lab`](../tucana-lab).
4. **Control Plane Podado:** Worktrees, diffs en línea y sesión local-first centrada en **Claude Code**, **Codex**, **OpenCode** y **GitHub**.

---

## Transparencia y Cero Telemetría

* **Proyecto independiente:** **Tucana Code** es MIT open-source, no afiliado ni respaldado por *T3 Tools, Inc.* (ver [NOTICE](./NOTICE) y [LICENSE](./LICENSE)).
* **Cero telemetría:** 100% libre de PostHog, Axiom, Clerk y relay cloud. Todas las trazas y límites viven localmente en `~/.tucana-code/`.

---

## Arranque Rápido (CLI + Hook + Build)

Requisitos: Node.js `>=22.16.0` y `corepack` (`pnpm@12.14.0`).

```bash
cd /Users/carlos/Tucana/tucana-code
corepack pnpm install
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm run build

# Fast-path CLI sin arrancar UI pesada
node apps/server/dist/bin.mjs guard check "git status --short"
node apps/server/dist/bin.mjs budget set --currency MXN --thread-limit 0.15 --daily-limit 2.00
node apps/server/dist/bin.mjs budget status --currency MXN
node apps/server/dist/bin.mjs trace summary
```

### Integración como Hook `PreToolUse` en Claude Code (`.claude/settings.json`)

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "node /Users/carlos/Tucana/tucana-code/apps/server/dist/bin.mjs hook claude-pretool"
          }
        ]
      }
    ]
  }
}
```
