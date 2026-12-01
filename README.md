# Tucana Code

> **The local-first safety & cost layer for Claude Code and Codex. Same agents. Less money. Fewer risks.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Telemetry: Zero](https://img.shields.io/badge/Telemetry-Zero-brightgreen.svg)](#transparencia-y-cero-telemetría)

---

## Qué hace en `v0.1`

1. **Guardrail CLI & Hook (`tucana-code` / `@tucana/guardian`, Sistema 0 → Sistema 1):** Evalúa comandos bash antes de ejecutarse (`tucana-code guard check` o hook `PreToolUse` de Claude Code). Reglas deterministas (`<1 ms`, `$0`, offline) resuelven comandos seguros de lectura/tests y bloquean destructivos; la zona gris consulta `kev` local / `jev-latest` o escala gracefully (`ask`) sin negarse a correr nunca.
2. **Monitor de Gasto en Moneda Local + Kill-Switch:** Presupuesto por hilo y diario en **USD (`$`), MXN (`MX$`), COP (`COL$`), ARS (`ARS$`), BRL (`R$`), CLP (`CLP$`), PEN (`S/`)** para usuarios pay-as-you-go (OpenRouter, DeepSeek, Anthropic/OpenAI API, Ollama), deteniendo el agente al cruzar el tope configurado.
3. **Exportador Local `decision-trace.jsonl`:** Registra cada decisión en `~/.tucana-code/traces/decision-trace.jsonl` siguiendo [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json) (`0.1.0`), listo para calibrar en [`tucana-lab`](../tucana-lab).
4. **Control Plane Podado:** Worktrees, diffs en línea y sesión local-first centrada en **Claude Code**, **Codex**, **OpenCode** y **GitHub**.

---

## Transparencia y Cero Telemetría

* **Proyecto independiente:** **Tucana Code** es MIT open-source, no afiliado ni respaldado por *T3 Tools, Inc.* (ver [NOTICE](./NOTICE) y [LICENSE](./LICENSE)).
* **Cero telemetría:** 100% libre de PostHog, Axiom, Clerk y relay cloud. Todas las trazas y límites viven localmente en `~/.tucana-code/`.

---

## Flujo Completo: `install → hook → budget → trace`

Requisitos: Node.js `>=22.16.0`.

### 1. `install` — CLI standalone sin dependencias (`npx tucana-code`)

La forma más rápida (cero dependencias de runtime) es usar [`tucana-code`](./packages/cli/README.md):

```bash
# Ejecutar directo sin instalación previa
npx tucana-code --help

# O instalar globalmente para tener el binario `tucana-code`
npm install -g tucana-code
tucana-code --help
```

Si trabajas desde el monorepo local:

```bash
cd ./tucana-code
corepack pnpm install
corepack pnpm --filter tucana-code build
node packages/cli/dist/bin.mjs --help
```

### 2. `init --dry-run`, `doctor` y `hook` — Conectar `PreToolUse` en Claude Code

Configura el hook automáticamente en modo observación (`--dry-run` respalda `settings.json`, preserva llaves previas y registra eventos sin bloquear) y verifica tu entorno local:

```bash
npx tucana-code init --dry-run --currency MXN
npx tucana-code doctor
```

Verifica primero las tres rutas (seguro `allow`, destructivo `block`, zona gris `escalate`):

```bash
npx tucana-code guard check "git status --short"
npx tucana-code guard check "rm -rf /"
npx tucana-code guard check "npm run deploy:staging" --json
```

O agrega manualmente el hook `PreToolUse` en `.claude/settings.json` (de tu proyecto o en `~/.claude/settings.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "tucana-code hook claude-pretool"
          }
        ]
      }
    ]
  }
}
```

> Usa `npx` solo para ejecución puntual o instalación (`npm install -g tucana-code`), nunca dentro del hook `PreToolUse` (añade 400 ms–2 s e intenta resolver caché/red). `tucana-code init` detecta automáticamente `tucana-code` en `PATH` o escribe `node <ruta-absoluta-a-bin.mjs> hook claude-pretool`.
> Opcionalmente configura Sistema 1 con `TUCANA_KEV_URL` / `OLLAMA_HOST` (local `$0`) o `JEV_API_KEY` (`jev-latest`). Sin red ni API keys, los comandos ambiguos escalan gracefully (`ask`).

### 3. `budget` — Moneda local LATAM + Kill-Switch

Monedas soportadas: `USD`, `MXN`, `COP`, `ARS`, `BRL`, `CLP`, `PEN`. Los topes `--thread-limit` y `--daily-limit` se configuran en USD y el CLI muestra los montos y cortes convertidos a tu moneda local en `~/.tucana-code/budget.json`:

```bash
# Configurar topes por hilo y diario (mostrados en MXN)
npx tucana-code budget set --currency MXN --thread-limit 0.15 --daily-limit 2.00

# Consultar estado actual del presupuesto
npx tucana-code budget status --currency MXN --thread-id session-1

# Registrar consumo de tokens de un modelo y disparar kill-switch si supera el tope
npx tucana-code budget record --model claude-sonnet-5-5 --input 100000 --output 20000 --thread-id session-1 --currency MXN
```

Cuando un hilo o el gasto diario cruza el tope, **incluso comandos seguros** quedan bloqueados hasta reiniciar o ampliar el límite:

```bash
# Con el tope excedido, `guard check` y `hook claude-pretool` devuelven block / deny:
npx tucana-code guard check "git status" --thread-id session-1 --currency MXN
# -> BLOCK (kill_switch, conf=1, 0ms): Kill-switch: thread spend MX$... reached limit MX$...

# Desactivar o ajustar límites cuando quieras reanudar:
npx tucana-code budget set --thread-limit none --daily-limit none
```

### 4. `trace` — Resumen local y calibración en `tucana-lab`

Cada decisión (incluidos los cortes de kill-switch) se guarda localmente en `~/.tucana-code/traces/decision-trace.jsonl` (configurable con `--trace-file` o `TUCANA_TRACE_FILE`):

```bash
npx tucana-code trace summary --currency MXN
```

Luego valida, etiqueta casos inciertos, mide calibración (ECE / Brier) y exporta datasets SFT en [`tucana-lab`](../tucana-lab):

```bash
# 1) Validar contrato y calcular métricas desde Python CLI (zero-deps)
python3 ../tucana-lab/python/tucana_lab_worker/cli.py validate-traces ~/.tucana-code/traces/decision-trace.jsonl
python3 ../tucana-lab/python/tucana_lab_worker/cli.py calibration-metrics ~/.tucana-code/traces/decision-trace.jsonl --bins 10
python3 ../tucana-lab/python/tucana_lab_worker/cli.py reliability-bins ~/.tucana-code/traces/decision-trace.jsonl --bins 10

# 2) Exportar trazas revisadas (Active Learning) a JSONL de fine-tuning
python3 ../tucana-lab/python/tucana_lab_worker/cli.py export-finetune ~/.tucana-code/traces/decision-trace.jsonl --only-reviewed --out finetune.jsonl

# 3) O abrir el workbench visual de tucana-lab (http://127.0.0.1:3774)
cd ../tucana-lab
corepack pnpm install && corepack pnpm run build && corepack pnpm run start
```

---

## Desarrollo del Monorepo Completo

```bash
cd ./tucana-code
corepack pnpm install
corepack pnpm run typecheck
corepack pnpm --filter @tucana/guardian test
corepack pnpm run build
```
