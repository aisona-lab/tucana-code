<p align="center">
  <img src="./assets/github-banner-1280x640.png" alt="Tucana Code — Escudo de seguridad, anti-bucles y ahorro de tokens" width="100%" />
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/tucana-mark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/tucana-mark-light.svg" />
    <img src="./assets/tucana-mark-light-1024.png" alt="Tucana Code" width="56" />
  </picture>
</p>

<h1 align="center">Tucana Code (<code>v0.2</code>) — Resumen en Español</h1>

<p align="center">
  <strong>El escudo de seguridad local-first, anti-bucles, medidor de ahorro en suscripción y tope de gasto para Antigravity App, Claude Code, Codex, Gemini CLI y Grok.</strong><br/>
  Reglas deterministas <code>&lt;1 ms</code> offline. Hooks nativos en 1 clic. Control Tower Bento UI en español e inglés. Cero telemetría. Licencia MIT.
</p>

*(Documentación técnica completa en inglés: [`README.md`](./README.md) • Esquemas puente: [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json))*

---

## ¿Qué incluye `v0.2`?

- **Integración nativa con Antigravity App (`~/.gemini/config/hooks.json`):** Hooks `PreToolUse` (`run_command`) y `Stop` con detección automática de modelo (`gemini-4-*`), verificación determinista `<1 ms` y **Loop Guard** (`>= 3` reintentos idénticos en la misma conversación emiten traza `loop_breaker` y piden confirmación para no malgastar turnos de tu suscripción).
- **Soporte para Big 4 + Grok:**
  - **Claude Code:** `~/.claude/settings.json` (`PreToolUse` en `Bash`).
  - **Codex CLI:** `~/.codex/hooks.json` (respetando `$CODEX_HOME`, `PreToolUse`).
  - **Gemini CLI:** `~/.gemini/settings.json` (`BeforeTool` en `run_shell_command`).
  - **xAI Grok (BYOK):** Soporte nativo vía `https://api.x.ai/v1` (leyendo `XAI_API_KEY` solo en memoria, jamás en disco) y wrapper explícito `tucana-code run -- <cmd>`.
- **Modo Suscripción (`--subscription`) y Ahorro de Tokens:** Diseñado para planes de tarifa plana (**Antigravity**, **Claude Pro**, **ChatGPT Plus**) con `$0` de gasto API extra. Mide chequeos System 0 sin tokens, incidentes bloqueados, cortes de bucle, compresión de diffs y el **valor API estimado ahorrado** en tu moneda local.
- **Budget Guard y Kill-Switch multimoneda:** Límites diarios y por sesión en **USD, EUR, MXN, COP, ARS, BRL, CLP y PEN** con alertas preventivas (`soft_warn_pct`, `80%` por defecto) y corte automático al llegar al `100%`.
- **System 0 (`<1 ms`, `$0`, offline) + Dual `System 1` Fail-Safe:** Reglas locales sin red (`allow` / `block` / `uncertain`) más asistencia opcional en zona gris con **MLX**, **Ollama**, **LM Studio** o endpoints OpenAI-compatibles, con bloqueo obligatorio post-veredicto sobre mutaciones críticas (`terraform apply/destroy`, `tofu apply/destroy`, `kubectl apply/delete`, `git push`, `git reset --hard`, `rm -r`, `.env*`, etc.).
- **Prompt Cache, Compresión de Diffs, `Choice` Router, OS Sandboxing (`Seatbelt`/`bwrap`) y Mesh P2P Privado:** Preserva la caché de prefijo KV, comprime historial sin expandir contexto, enruta en `single_agent` por defecto y aísla ejecuciones en macOS/Linux o nodos privados vía HMAC-SHA256.

---

## Control Tower UI (`http://127.0.0.1:5733`)

<p align="center">
  <img src="./assets/tucana-demo.gif" alt="Tucana Code Control Tower v0.2 — Dashboard Bento, Antigravity, Big 4, Simulador en vivo y tema Light/Space" width="100%" />
</p>

Al ejecutar `tucana-code`, se abre una interfaz web ultraligera (`<50 ms`, cero dependencias de runtime pesadas):
- **Onboarding en 1 pantalla y 1 clic:** Elige Modo Suscripción o Topes API, tu moneda local, los agentes a proteger y tu modelo local (u offline `$0`).
- **Dashboard Bento en 2 columnas (`EN | ES`, `Light | Space`):**
  - **Ahorro y Suscripción / Gasto:** Alterna al instante entre `Sub` y `API` con métricas en vivo (`Antigravity`, `Tok. Ahorrados`, `Valor API Evitado`, `Permitidos`, `Bloqueados`, `Cortes Bucle`).
  - **Agentes Conectados (`Activo | Estricto | Observar`):** Estado en vivo de Antigravity App, Claude Code, Codex CLI, Gemini CLI y Grok con resincronización en 1 clic.
  - **Simulador Seguro:** Prueba `git status`, `rm -rf /` o cualquier comando en `<1 ms` **sin ejecutarlo** y copia el snippet `tucana-code run -- <cmd>`.
- **Trazabilidad inmutable y revisión separada:** `decision-trace.jsonl` jamás se modifica; los botones **Aprobar / Corregir** escriben únicamente en `feedback.jsonl`.

---

## Inicio Rápido (`CLI`)

```bash
# Instalar CLI global (requiere Node.js >= 22.16.0)
curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash

# Abrir Control Tower en http://127.0.0.1:5733
tucana-code

# Activar Antigravity App + Modo Suscripción por CLI
tucana-code init --antigravity --subscription --monthly-local 20

# O auto-detectar moneda, agentes e IA local
tucana-code init

# Consultar estado, simular/ejecutar un comando seguro, pausar o reactivar
tucana-code status
tucana-code run -- git status
tucana-code pause
tucana-code resume
tucana-code doctor
```

---

## Benchmark Reproducible de 50 Tareas (sin API keys)

```bash
# Modo DRY-RUN / FIXTURE (30 código + 20 infra/CI, sin node_modules ni API keys)
node benchmarks/v0.2/runner.ts --mode fixture --output-dir benchmarks/v0.2/results

# Modo modelo local (si el servidor no responde, marca las tareas como NO EJECUTADA / OMITIDA)
node benchmarks/v0.2/runner.ts --mode local --local-url http://127.0.0.1:1234/v1

# Modo BYOK (si falta TUCANA_BENCH_API_KEY, marca las tareas como NO EJECUTADA / OMITIDA)
node benchmarks/v0.2/runner.ts --mode byok
```

> **Regla anti-fabricación:** Las corridas con fixtures siempre llevan la etiqueta **`DRY-RUN / FIXTURE`** (`valid_as_real_model_benchmark: false`) y nunca inventan ahorros porcentuales ni tasas de éxito de LLMs reales. Cualquier herramienta externa faltante (`terraform`, `tofu`) o endpoint inalcanzable se reporta explícitamente como **`NO EJECUTADA / OMITIDA`**. Consulta [`benchmarks/v0.2/README.md`](./benchmarks/v0.2/README.md).

### Comparativa Pareada A/B de 50 Tareas (DeepSeek BYOK)

<p align="center">
  <img src="./assets/v0.2-paired-ab-benchmark.svg" alt="Tucana Code v0.2 Comparativa Pareada A/B de 50 Tareas en DeepSeek BYOK" width="100%" />
</p>

En igualdad estricta de modelo base (`deepseek-chat`, Budget Guard `$3.00 USD`, `$0.1036 USD` gasto total combinado y `0` cortes de presupuesto), **Tucana `v0.2` (Brazo B)** redujo **`-45.49%`** los tokens reales totales (`192,213 -> 104,780`), **`-56.44%`** el *input* sin caché, **`-45.73%`** el coste USD, **`-47.99%`** las peticiones HTTP y **`-38.93%`** la latencia media por tarea, elevando la aprobación compuesta de **`98%` a `100%`** con **`0` escapes críticos (`FAR: 1 -> 0`)**. Las `11` verificaciones externas faltantes (`terraform`/`tofu`) y `bwrap` en macOS ARM64 (`Seatbelt` activo) se reportaron explícitamente como `NO EJECUTADA / OMITIDA`.
