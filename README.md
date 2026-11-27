# Tucana Code

> **Plano de control open-source, privado y local-first para orquestar agentes de programación, potenciado con Jev (Sistema 1) para reducir costes de tokens y automatizar la seguridad.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Telemetry: Zero](https://img.shields.io/badge/Telemetry-Zero-brightgreen.svg)](#transparencia-y-cero-telemetría)

---

## Transparencia y Cero Telemetría

* **Proyecto independiente:** **Tucana Code** es una distribución open-source bajo licencia **MIT**, no afiliada ni respaldada por *T3 Tools, Inc.* (ver [NOTICE](./NOTICE) y [LICENSE](./LICENSE)).
* **Auditado sin telemetría:** Se eliminó el 100% de ingesta analítica (PostHog), trazas cloud (Axiom / T3 Connect), cuentas alojadas (Clerk) y marcas/activos visuales externos. Ningún dato de uso sale de tu máquina.

---

## Arquitectura en la Suite Tucana

```text
tucana-code (Agentes de Código + jev-guardian)
    │
    ▼  exporta decisiones y correcciones (decision-trace.jsonl)
schemas/decision-trace.schema.json
    │
    ▼  importa para calibrar, evaluar y curar datasets
tucana-lab (ML Control Plane Sistema 1: Jev / kev)
```

---

## Pilares MVP v0.1

1. **Núcleo Limpio Tucana (`apps/server` + `apps/web`):** Control plane local-first con SQLite, Git Worktrees, diffs en línea y PR en 1 clic.
2. **Onboarding 60s (3 Perfiles LATAM):** Gratis (Ollama / Gemini Free / OpenRouter Free), Ahorro (DeepSeek / Qwen / GLM) o Pro BYOS (Claude Code / Codex).
3. **`jev-guardian` (`packages/jev-core`):** Auto-router de complejidad (`Choice`), guardrail de comandos de terminal (`Noul`) y detector de bucles infinitos (`Noul`).
4. **Monitor en Moneda Local + Kill Switch:** Seguimiento de coste en USD, MXN, COP, ARS, BRL, CLP y PEN con pausa automática al alcanzar el límite.
5. **Control Remoto Telegram BYOB:** Conector opcional con tu propio bot (`@BotFather`) para aprobar o rechazar acciones desde el móvil.
6. **Exportador de Trazas + Recetas:** Exporta decisiones a `decision-trace.jsonl` (validado contra [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json)) y carga plantillas `AGENTS.md`.

---

## Arranque Local en 60s

Requisitos: Node.js `>=22.16.0` y `corepack` (para `pnpm@12.14.0`).

```bash
cd /Users/carlos/Tucana/tucana-code
corepack pnpm install
corepack pnpm run typecheck
corepack pnpm run build
corepack pnpm run dev
```

Estado local por defecto: `~/.tucana-code` (o `.tucana-code/` en Git worktrees).
