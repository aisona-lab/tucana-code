# SPEC.md — Tucana Code (`MVP v0.1` Alcance Congelado)

> **Contrato de alcance para `/Users/carlos/Tucana/tucana-code`**. Ninguna funcionalidad fuera de la sección **IN** puede agregarse antes de completar y verificar `v0.1`.

---

## 1. Definición del Producto

Plano de control open-source, privado y local-first para orquestar agentes de programación, potenciado con **Jev (Sistema 1)** para reducir costes de tokens en LATAM y automatizar la seguridad.

* **Licencia:** MIT desde el commit 0.
* **Coste de infraestructura para el creador:** \$0 (local-first, SQLite local, sin backend cloud obligatorio).
* **Contrato puente compartido:** [`schemas/decision-trace.schema.json`](./schemas/decision-trace.schema.json) (`schema_version: "0.1.0"`).

---

## 2. ✅ IN — Entra en MVP v0.1

| # | Módulo | Qué hace exactamente | Criterio de "Terminado" |
| :--- | :--- | :--- | :--- |
| **1** | **Núcleo Limpio Tucana** | `apps/server` + `apps/web` (Web/PWA) con Git Worktrees, diffs en línea y PR en 1 clic. Sin PostHog, sin Axiom, sin marcas T3. | Levanta en local en `<10s` y verifica 0 peticiones salientes no autorizadas. |
| **2** | **Onboarding 60s (3 Perfiles LATAM)** | Asistente ES/EN para conectar: **Gratis** (Ollama / Gemini Free / OpenRouter Free), **Ahorro** (DeepSeek / Qwen / GLM vía OpenCode/OpenRouter) o **Pro BYOS** (Claude Code / Codex). | Un usuario nuevo corre su primer hilo sin editar JSON a mano. |
| **3** | **`jev-guardian` (Cerebro Sistema 1)** | 3 funciones sobre `packages/jev-core`: **(a)** Auto-router (`Choice`: modelo barato vs. frontera), **(b)** Guardrail de comandos (`Noul`: auto-aprueba si confianza `>0.95`, frena si `<0.85`), **(c)** Detector de bucles (`Noul`). | Decisiones y probabilidades calibradas visibles en tiempo real en cada hilo. |
| **4** | **Monitor en Moneda Local + Kill Switch** | Estima y muestra coste por hilo/día en **USD, MXN, COP, ARS, BRL, CLP, PEN** y pausa el agente al llegar al tope configurado. | El agente se detiene automáticamente al alcanzar el límite configurado. |
| **5** | **Control Remoto Telegram BYOB** | Conector opcional con token de `@BotFather`: alertas de comandos bloqueados/diffs y botones aprobar/rechazar. | Flujo completo: agente bloqueado → notificación Telegram → aprobación remota. |
| **6** | **Exportador de Trazas + Recetas** | Exporta decisiones de `jev-guardian` a `decision-trace.jsonl` (para `tucana-lab`) + carga plantillas `AGENTS.md` curadas desde JSON local/GitHub. | Archivo `.jsonl` válido contra `schemas/decision-trace.schema.json`. |

---

## 3. ❌ OUT — Prohibido en MVP v0.1

* Apps nativas iOS / Android (`apps/mobile`).
* Relay cloud propio tipo `T3 Connect` (para acceso remoto completo se documenta Tailscale/LAN + Telegram BYOB).
* Instaladores Electron firmados para macOS/Windows (`v0.1` sale como CLI + Web local; Electron pasa a `v0.2`).
* Cuentas de usuario, login, pasarelas de pago o modo B2B multi-tenant.
* Más de 3 proveedores de agentes (solo OpenCode/API + Claude Code + Codex en `v0.1`).
