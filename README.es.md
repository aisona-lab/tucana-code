# Tucana Code (`v0.2`) — Resumen en Español

> **El escudo de seguridad y tope de gasto local-first para Claude, Codex, Gemini y Grok.**  
> Reglas `<1 ms` offline. Límites de gasto en moneda local. Hooks nativos + Control Tower en 1 clic. Cero telemetría. Licencia MIT.

*(Documentación técnica completa en inglés: [`README.md`](./README.md) • Arquitectura Option B: [`docs/architecture-option-b.md`](./docs/architecture-option-b.md))*

---

## ¿Qué incluye `v0.2`?

- **System 0 (`<1 ms`, `$0`, offline):** Reglas deterministas (`allow` / `block` / `uncertain`) + reglas aprobadas por humanos en `~/.tucana-code/policy-calibration.json`.
- **Budget Guard y Kill-Switch multimoneda:** Límites por hilo y diarios en **USD, EUR, MXN, COP, ARS, BRL, CLP y PEN**.
- **Prompt Cache Preservation & Diff Compaction:** `PromptCacheTracker` limpia campos volátiles del prefijo para estabilizar `prefixHash`; `compactDiffContext` comprime historial antiguo sin romper la caché de prefijo.
- **`Noul` Loop Breaker:** Detecta `repeated_error_signature`, `no_state_progress`, `command_oscillation` (`A->B->A->B`) y `budget_burn_stall`.
- **`Choice` Task Router:** Clasifica tareas (`local` / `economy` / `frontier`) usando **`single_agent` por defecto estricto**; solo usa `orchestrator_worker` si hay `>=2` subtareas independientes con archivos disjuntos.
- **Dual `tucana-guard-s1` Fail-Safe:** Soporta **MLX** (Apple Silicon cuando cabe en RAM sin swap), **Ollama**, **LM Studio** y `jev-api`, con bloqueo post-veredicto obligatorio para acciones sensibles/destructivas (`terraform apply/destroy`, `tofu apply/destroy`, `kubectl apply/delete`, `git push`, `git reset --hard`, `rm -r`, etc.).
- **OS Sandboxing y Mesh P2P Privado:** `Seatbelt` (`sandbox-exec`) en macOS, `bubblewrap` (`bwrap`) en Linux, `git worktree` aislado, y `TucanaMeshHub + tucana-node` restringidos estrictamente a loopback, Tailscale/Headscale e IPs privadas RFC1918 con HMAC-SHA256.
- **Control Tower UI (`localhost:5733`) y Trazabilidad Separada:** Tema `Light | Space`, métricas reales locales y escritura de `feedback.jsonl` separada sin mutar jamás `decision-trace.jsonl`.

---

## Cómo ejecutar el Benchmark Reproducible de 50 Tareas (sin API keys)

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
