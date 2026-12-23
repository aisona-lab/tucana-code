<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/tucana-mark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/tucana-mark-light.svg" />
    <img src="./assets/tucana-mark-light-1024.png" alt="Tucana Code" width="72" />
  </picture>
</p>

<h1 align="center">Tucana Code — Resumen en Español</h1>

<p align="center">
  <strong>Deja de vigilar a tus agentes de código IA.</strong><br/>
  <em>Modo Turbo seguro que aprende tu repositorio en Antigravity, Claude Code, Codex, Gemini CLI y Grok. 100% local, MIT y cero telemetría.</em>
</p>

*(Documentación técnica completa en inglés: [`README.md`](./README.md) • Seguridad: [`SECURITY.md`](./SECURITY.md) • Guía `srt`: [`docs/srt-integration.md`](./docs/srt-integration.md) • Atribuciones: [`NOTICE`](./NOTICE) • Esquemas puente: [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json))*

**Piensa en Tucana Code como el cinturón de seguridad para tus agentes de código IA.**

Hoy tienes dos malas opciones:

1. **Modo manual:** Hacer clic en *"Aprobar"* 50 veces por hora para comandos seguros como `git status` o tus tests.
2. **Modo Turbo a ciegas:** Quitar las confirmaciones y cruzar los dedos para que el agente no borre archivos, filtre `.env`/claves SSH, haga `push --force` o se quede en bucle gastando tokens.

**Tucana te da Modo Turbo seguro — como un semáforo simple:**

- **Verde (Seguro):** Comandos de solo lectura y los que tu repo ya aprobó corren solos en **`<1 ms`** (offline, `$0`).
- **Rojo (Peligroso):** Comandos destructivos (`rm -rf /`, `git push --force`, `curl | sh`, leer `.env`/`~/.ssh`), bucles atascados y excesos de presupuesto se **bloquean solos**.
- **Amarillo (Pregunta a un humano):** Los cambios riesgosos se pausan y te preguntan. Aprueba un comando seguro **3 veces** en el mismo repo (o haz clic en **Permitir siempre**) y Tucana lo recuerda solo para ese repo — con **Deshacer en 1 clic** y un **recibo verificable** de cada decisión.

```bash
npm install -g tucana-code
tucana-code init --auto
tucana-code
```

*(Instalación alternativa: `curl -fsSL https://raw.githubusercontent.com/aisona-lab/tucana-code/main/install.sh | bash`)*

- **Cómo se conecta:** Ejecuta `tucana-code init --auto` **una sola vez**. Tucana se conecta automáticamente por hooks nativos a **Antigravity App, Claude Code, Codex CLI y Gemini CLI** — sigues usando tus agentes igual que siempre (sin envolver comandos a mano). Para terminal libre o **xAI Grok**, puedes usar `tucana-code run -- <cmd>`.
- **Precio y planes:** Tucana Code es **100% gratis y MIT** (sin suscripción ni cuenta de Tucana). Funciona tanto con **tu suscripción actual** (Antigravity, Claude Pro, ChatGPT Plus — *Modo Suscripción*) como con **API keys de pago por uso** (*Topes de gasto API*).

---

## Por qué Tucana

| Qué obtienes | Por qué importa |
| :--- | :--- |
| **Funciona con cualquier agente (Neutral)** | Una sola política de seguridad, anti-bucles y presupuesto entre **Antigravity**, **Claude Code**, **Codex**, **Gemini CLI** y **Grok**, sin atarte a un solo proveedor. |
| **Aprende tu repo con seguridad** | Recuerda comandos seguros aprobados repetidamente por repositorio (expiran en 30 días, Deshacer en 1 clic). Nunca auto-aprueba comandos destructivos, de red, de secretos o de infra mutante; un solo rechazo lo revoca al instante. |
| **Ahorra tokens y corta bucles** | Detecta reintentos repetidos (`>=3x`), mide ahorro real de caché o topes en moneda local (`USD`, `EUR`, LATAM) y evita turnos desperdiciados. |
| **100% local y auditable** | Cero telemetría, cero cuentas en la nube, licencia MIT y registro SHA-256 verificable offline (`tucana-code trace verify`). Se combina *encima* de sandboxes de SO como Anthropic [`srt`](./docs/srt-integration.md). |

---

## Detalle Técnico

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

---

## En Desarrollo: Tucana Lab y Tucana Zeta

- **[Tucana Lab](https://github.com/aisona-lab/tucana-lab)** *(acompañante bajo demanda)* — Entorno local opcional de calibración y evaluación con gráficas de `ECE` / `Brier`, cola de revisión *Active Learning*, benchmark de 50 tareas y exportación SFT sanitizada. `tucana-code` funciona 100% solo, sin depender de Python.
- **Tucana Zeta** *(en desarrollo activo)* — Nuestro próximo modelo local pequeño de seguridad (`0.8B–1.5B`, Apple Silicon MLX / GGUF), entrenado únicamente con trazas locales verificadas y sanitizadas (cero telemetría) para evaluar comandos en zona gris más rápido y offline. Solo se publicará cuando supere nuestras compuertas abiertas (`>=500–1,000` ejemplos verificados, `ECE <= 0.05`, `0%` rechazos, `<250 ms` local y `0` escapes críticos con System 0 debajo).
