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

<h1 align="center">Tucana Code (<code>v0.3</code>) — Resumen en Español</h1>

<p align="center">
  <strong>Deja de vigilar cada comando de tus agentes.</strong><br/>
  <em>La <strong>Autonomy Layer</strong> neutral y local-first para Antigravity, Claude Code, Gemini CLI, Codex y Grok: aprueba comandos seguros en <code>&lt;1 ms</code>, bloquea acciones destructivas, aprende con seguridad mediante un Safety Ratchet asimétrico y registra cada decisión en un ledger SHA-256. 100% local, cero telemetría.</em>
</p>

*(Documentación técnica completa en inglés: [`README.md`](./README.md) • Seguridad: [`SECURITY.md`](./SECURITY.md) • Guía `srt`: [`docs/srt-integration.md`](./docs/srt-integration.md) • Atribuciones: [`NOTICE`](./NOTICE) • Esquemas puente: [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json))*

- **Capa de Autonomía neutral multi-agente:** Gobierna herramientas shell y escrituras de archivos en **Antigravity App**, **Claude Code**, **Codex CLI**, **Gemini CLI** y **xAI Grok / Shell**, y se complementa limpiamente con sandboxes de SO como Anthropic [`srt`](./docs/srt-integration.md), macOS Seatbelt o Linux `bwrap`.
- **Escudo determinista `<1 ms` + Safety Ratchet Asimétrico:** System 0 con parser quote-aware, cadenas `&&` seguras sin redirecciones, exclusión de archivos sensibles (`.env*`, `~/.ssh/*`, `~/.aws/*`, `*.pem`, `*.key`, `*credentials*`), captura implícita de resoluciones `force_ask` en `feedback.jsonl`, promoción exacta por repositorio tras 3 aprobaciones (o **`Permitir siempre`** en 1 clic), lista de exclusión permanente en 5 categorías, veto inmediato ante rechazo, TTL opcional de 30 días y Undo/Rollback en 1 clic.
- **Escalado fail-safe en zona gris:** Asistente local **`Tucana Zeta`** (`LM Studio`, `Ollama`, `MLX` o BYOK) / fallback humano — sin auto-aprobar mutaciones riesgosas (`force_ask` / `ask` en `balanced`, `block` en `strict`).
- **Ledger de auditoría SHA-256 verificable:** Cadena hash append-only con bloqueo atómico verificable offline con `tucana-code trace verify`.
- **Control Tower en vivo (`localhost:5733`):** Telemetría real de caché del transcript (`Tokens en caché` / `Valor en caché`), topes multimoneda y rutas absolutas seguras para apps GUI.

```bash
npm install -g tucana-code
tucana-code init --auto
tucana-code
```

*(Instalación alternativa: `curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash`)*

---

## ¿Qué incluye `v0.3`?

- **Core de hooks unificado y multi-agente (`hookCore.ts`):** Hooks `PreToolUse`, `PostToolUse` y `Stop` normalizados para **Antigravity App**, **Claude Code**, **Codex CLI**, **Gemini CLI** y **xAI Grok / Shell**, con guardia de escritura en rutas sensibles (`.env*`, `~/.ssh/*`, `*hooks.json`), **Loop Guard** (`>=3x` reintentos, errores repetidos `repeated_error_signature` y oscilación `A→B→A→B`), ingestión incremental de `transcriptPath` y resolución de rutas absolutas (`<abs-node> <abs-bin.mjs>`) compatible con apps GUI (`nvm`/`fnm`/`volta`/Homebrew).
- **Ledger SHA-256 inmutable y verificable (`tucana-code trace verify`):** Cada traza escribe `metadata.prev_sha256` / `metadata.entry_sha256` + `metadata.judge_model_id` bajo un lockfile atómico (`O_CREAT | O_EXCL`), manteniendo paridad byte-a-byte `v0.1.0` (`7/7`) con `tucana-lab`.
- **Modo Suscripción y Telemetría Real de Caché:** Diseñado para planes de tarifa plana (**Antigravity**, **Claude Pro**, **ChatGPT Plus**) con `$0` de gasto API extra. Agrega **`Tokens en caché`** y **`Valor en caché`** medidos desde el transcript (`source: "actual"`) junto con las estimaciones del escudo.
- **Budget Guard y Kill-Switch multimoneda:** Límites diarios y por sesión en **USD, EUR, MXN, COP, ARS, BRL, CLP y PEN** con alertas preventivas (`soft_warn_pct`, `80%` por defecto) y corte automático al llegar al `100%`.
- **System 0 (`<1 ms`, `$0`, offline) + `Tucana Zeta` Fail-Safe:** Parser quote-aware de System 0 + diagnósticos read-only (`doctor`, `status`, `trace verify`, `ps` acotado, `lsof` con `-i`), mensajes de escalado **`Tucana Zeta`** en español e inglés y bloqueo obligatorio post-veredicto sobre mutaciones críticas (`terraform/tofu/kubectl`, `git push`, `rm -r`, `.env*`, etc.).
- **Prompt Cache, Compresión de Diffs, `Choice` Router, OS Sandboxing (`Seatbelt`/`bwrap`) y Mesh P2P Privado:** Preserva la caché de prefijo KV, comprime historial sin expandir contexto, enruta en `single_agent` por defecto y aísla ejecuciones en macOS/Linux o nodos privados vía HMAC-SHA256.
- **Safety Ratchet Asimétrico sin UI (`tucana-code policy`):** Captura implícitamente las resoluciones `force_ask` / `ask` en `feedback.jsonl` sin mutar `decision-trace.jsonl`, promueve comandos exactos por repositorio tras **3 aprobaciones** (aislados por raíz `.git`, Repo A nunca filtra a Repo B) o mediante 1 clic en **`Permitir siempre`**, impide permanentemente la promoción de 5 categorías de alto riesgo (`destructive_fs_or_privilege`, `network_or_remote_exec`, `shell_injection_or_inline_eval`, `secrets_or_env_exposure`, `mutating_git_infra_or_db`), aplica veto y revocación inmediata ante un rechazo, expira reglas `allow` a los **30 días** por defecto, conserva hasta 20 snapshots para **Undo / Rollback** instantáneo, solo endurece umbrales Noul automáticamente (la relajación exige `>= 50` muestras limpias, `ECE <= 0.04`, `0` falsos positivos y confirmación explícita) y soporta modo Enterprise **`calibration_mode: "shadow"`** (`policy-calibration.shadow.json`).

---

## Control Tower UI (`http://127.0.0.1:5733`)

<p align="center">
  <img src="./assets/tucana-demo.gif" alt="Tucana Code Control Tower — Dashboard Bento, Antigravity, Big 4, Simulador en vivo y tema Light/Space" width="100%" />
</p>

Al ejecutar `tucana-code`, se abre una interfaz web ultraligera (`<50 ms`, cero dependencias de runtime pesadas):
- **Onboarding en 1 pantalla y 1 clic:** Elige Modo Suscripción o Topes API, tu moneda local, los agentes a proteger y tu modelo local (u offline `$0`).
- **Dashboard Bento en 2 columnas (`EN | ES`, `Light | Space`):**
  - **Ahorro y Suscripción / Gasto:** Alterna al instante entre `Sub` y `API` con métricas en vivo (`Antigravity`, `Tokens en caché`, `Valor en caché`, `Permitidos`, `Bloqueados`, `Cortes Bucle`).
  - **Agentes Conectados (`Activo | Estricto | Observar`):** Estado en vivo de Antigravity App, Claude Code, Codex CLI, Gemini CLI y Grok con resincronización en 1 clic.
  - **Actividad Reciente y Promoción Exacta:** Botón **`Permitir siempre`** visible únicamente en filas `ESCALATE`, etiqueta **`Telemetría caché`** limpia en filas `HIT` y expansión en 2 clics sobre comandos largos.
  - **Simulador Seguro:** Prueba `git status`, `rm -rf /` o cualquier comando en `<1 ms` **sin ejecutarlo** y copia el snippet `tucana-code run -- <cmd>`.
- **Trazabilidad inmutable y revisión separada:** `decision-trace.jsonl` jamás se modifica; los botones **Aprobar / Corregir** escriben únicamente en `feedback.jsonl`.

---

## Inicio Rápido (`CLI`)

```bash
# Instalar CLI global (requiere Node.js >= 22.16.0)
npm install -g tucana-code

# Auto-detectar moneda, hooks GUI-safe y IA local, y abrir Control Tower en http://127.0.0.1:5733
tucana-code init --auto
tucana-code

# Verificar ledger SHA-256, hooks y latencia <1 ms
tucana-code trace verify
tucana-code doctor

# Consultar estado, probar/ejecutar un comando seguro, pausar o reactivar
tucana-code status
tucana-code run -- git status
tucana-code pause
tucana-code resume

# Safety Ratchet Asimétrico por repositorio, modo shadow Enterprise y Undo/Rollback
tucana-code policy status
tucana-code policy calibrate --shadow
tucana-code policy undo --command "npm run build"
tucana-code policy rollback
```

> **Defensa en profundidad con Anthropic `srt`:** Combina Tucana Code con aislamiento de sistema de archivos y red a nivel de SO (`@anthropic-ai/sandbox-runtime`) siguiendo [`docs/srt-integration.md`](./docs/srt-integration.md), y consulta [`SECURITY.md`](./SECURITY.md) y [`NOTICE`](./NOTICE).

> **Modo del IDE / Agente:** Después de ejecutar `tucana-code init`, cambia tu IDE o agente de revisión manual (**Request Review**) a modo **Auto / Turbo** para que Tucana gobierne las ejecuciones sin prompts manuales duplicados.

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
