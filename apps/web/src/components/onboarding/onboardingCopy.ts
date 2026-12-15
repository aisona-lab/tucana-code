/* oxlint-disable tucana/no-untranslated-copy -- bilingual ES/EN onboarding dictionary selected dynamically by user language */
import type {
  AgentConnectionMode,
  ApiKeyProvider,
  LocalModelRuntime,
  OnboardingLanguage,
} from "../../state/tucanaOnboardingStore";
import type { LocalCurrency, TucanaSecurityModeKey } from "../../state/tucanaStatusStore";

export const WIZARD_CURRENCIES = ["USD", "CLP", "MXN", "EUR", "ARS", "COP"] as const;
export type WizardCurrency = (typeof WIZARD_CURRENCIES)[number];

export const WIZARD_USD_PRESETS = [2, 5, 10, 25] as const;
export const DEFAULT_WIZARD_CAP_USD = 5;

export interface WizardCurrencyMeta {
  readonly code: WizardCurrency;
  readonly symbol: string;
  readonly ratePerUsd: number;
  readonly decimals: 0 | 2;
  readonly name: Record<OnboardingLanguage, string>;
}

export const WIZARD_CURRENCY_META: Readonly<Record<WizardCurrency, WizardCurrencyMeta>> = {
  USD: {
    code: "USD",
    symbol: "$",
    ratePerUsd: 1,
    decimals: 2,
    name: { es: "Dólar estadounidense", en: "US Dollar" },
  },
  CLP: {
    code: "CLP",
    symbol: "CLP$",
    ratePerUsd: 975,
    decimals: 0,
    name: { es: "Peso chileno", en: "Chilean Peso" },
  },
  MXN: {
    code: "MXN",
    symbol: "MX$",
    ratePerUsd: 20.1,
    decimals: 2,
    name: { es: "Peso mexicano", en: "Mexican Peso" },
  },
  EUR: {
    code: "EUR",
    symbol: "€",
    ratePerUsd: 0.92,
    decimals: 2,
    name: { es: "Euro", en: "Euro" },
  },
  ARS: {
    code: "ARS",
    symbol: "ARS$",
    ratePerUsd: 1015,
    decimals: 0,
    name: { es: "Peso argentino", en: "Argentine Peso" },
  },
  COP: {
    code: "COP",
    symbol: "COL$",
    ratePerUsd: 4380,
    decimals: 0,
    name: { es: "Peso colombiano", en: "Colombian Peso" },
  },
};

export function isWizardCurrency(value: unknown): value is WizardCurrency {
  return typeof value === "string" && (WIZARD_CURRENCIES as ReadonlyArray<string>).includes(value);
}

export function resolveWizardCurrency(currency: LocalCurrency | null | undefined): WizardCurrency {
  return isWizardCurrency(currency) ? currency : "USD";
}

export function formatWizardLocalAmount(usdAmount: number, currency: WizardCurrency): string {
  const safeUsd = Number.isFinite(usdAmount) && usdAmount >= 0 ? usdAmount : 0;
  const meta = WIZARD_CURRENCY_META[currency];
  const converted = safeUsd * meta.ratePerUsd;
  const formattedNumber = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(converted);
  return `${meta.symbol}${formattedNumber}`;
}

export function formatWizardUsdAmount(usdAmount: number): string {
  const safeUsd = Number.isFinite(usdAmount) && usdAmount >= 0 ? usdAmount : 0;
  const decimals = Number.isInteger(safeUsd) ? 0 : 2;
  return `$${safeUsd.toFixed(decimals)}`;
}

export function formatWizardDualPreview(usdAmount: number, currency: WizardCurrency): string {
  const localFormatted = formatWizardLocalAmount(usdAmount, currency);
  if (currency === "USD") {
    return `${localFormatted} USD`;
  }
  return `≈ ${localFormatted}`;
}

export const CLI_INSTALL_COMMAND = "npm i -g @anthropic-ai/claude-code && claude login";
export const OLLAMA_PULL_COMMAND = "ollama pull qwen2.5-coder";
export const LMSTUDIO_CONNECT_COMMAND = "tucana-code system1 set --lmstudio";

export const LOCAL_RUNTIME_DEFAULT_ENDPOINTS: Readonly<Record<LocalModelRuntime, string>> = {
  ollama: "http://localhost:11434",
  lmstudio: "http://localhost:1234/v1",
};

export interface OnboardingCopy {
  readonly brandName: string;
  readonly wizardAriaLabel: string;
  readonly stepCounterPrefix: string;
  readonly steps: {
    readonly 1: { readonly code: string; readonly shortLabel: string };
    readonly 2: { readonly code: string; readonly shortLabel: string };
    readonly 3: { readonly code: string; readonly shortLabel: string };
    readonly 4: { readonly code: string; readonly shortLabel: string };
  };
  readonly nav: {
    readonly back: string;
    readonly continue: string;
    readonly saving: string;
    readonly launch: string;
    readonly launching: string;
  };
  readonly step1: {
    readonly eyebrow: string;
    readonly title: string;
    readonly subtitle: string;
    readonly languageLabel: string;
    readonly languageEs: string;
    readonly languageEn: string;
    readonly currencyLabel: string;
    readonly currencyHint: string;
    readonly budgetLabel: string;
    readonly presetsLabel: string;
    readonly customUsdLabel: string;
    readonly usdInputSuffix: string;
    readonly localPreviewLabel: string;
    readonly killSwitchNotice: string;
    readonly invalidCapError: string;
  };
  readonly step2: {
    readonly eyebrow: string;
    readonly title: string;
    readonly subtitle: string;
    readonly recommendedBadge: string;
    readonly copyLabel: string;
    readonly copiedLabel: string;
    readonly cli: {
      readonly title: string;
      readonly description: string;
      readonly providers: {
        readonly claudeAgent: string;
        readonly codex: string;
        readonly opencode: string;
        readonly gemini: string;
      };
      readonly statusReady: string;
      readonly statusAuthRequired: string;
      readonly statusNotDetected: string;
      readonly statusDisabled: string;
      readonly noneDetectedTitle: string;
      readonly noneDetectedHint: string;
    };
    readonly apiKey: {
      readonly title: string;
      readonly description: string;
      readonly providerLabel: string;
      readonly providers: Readonly<Record<ApiKeyProvider, string>>;
      readonly keyInputLabel: string;
      readonly keyInputPlaceholder: string;
      readonly showKey: string;
      readonly hideKey: string;
      readonly zeroTelemetryNotice: string;
    };
    readonly local: {
      readonly title: string;
      readonly description: string;
      readonly runtimeLabel: string;
      readonly runtimes: Readonly<Record<LocalModelRuntime, string>>;
      readonly endpointLabel: string;
      readonly pullLabel: string;
      readonly lmstudioLabel: string;
    };
  };
  readonly step3: {
    readonly eyebrow: string;
    readonly title: string;
    readonly subtitle: string;
    readonly latencyBadge: string;
    readonly modes: Readonly<
      Record<
        TucanaSecurityModeKey,
        {
          readonly title: string;
          readonly badge?: string;
          readonly description: string;
          readonly detail: string;
        }
      >
    >;
  };
  readonly step4: {
    readonly eyebrow: string;
    readonly title: string;
    readonly subtitle: string;
    readonly checks: {
      readonly engineConnected: string;
      readonly engineOnlineNote: string;
      readonly engineOfflineNote: string;
      readonly configReady: string;
      readonly armedTitle: string;
    };
    readonly modeLabels: Readonly<Record<AgentConnectionMode, string>>;
    readonly system0Labels: Readonly<Record<TucanaSecurityModeKey, string>>;
    readonly budgetSummaryTemplate: (formattedCap: string, currency: WizardCurrency) => string;
    readonly configLineTemplate: (agentLabel: string, budgetLabel: string) => string;
    readonly armedLineTemplate: (modeLabel: string, budgetLabel: string) => string;
    readonly readyFootnote: string;
  };
}

export const ONBOARDING_COPY: Readonly<Record<OnboardingLanguage, OnboardingCopy>> = {
  es: {
    brandName: "Tucana Code",
    wizardAriaLabel: "Asistente inicial de Tucana Code",
    stepCounterPrefix: "Paso",
    steps: {
      1: { code: "01", shortLabel: "Idioma y Límite" },
      2: { code: "02", shortLabel: "Agentes" },
      3: { code: "03", shortLabel: "System 0" },
      4: { code: "04", shortLabel: "Despegue" },
    },
    nav: {
      back: "Atrás",
      continue: "Continuar",
      saving: "Guardando...",
      launch: "Activar Autopilot →",
      launching: "Activando...",
    },
    step1: {
      eyebrow: "Paso 01 · Control Financiero",
      title: "Idioma y Budget Guard",
      subtitle:
        "Elige tu idioma de trabajo, moneda local de referencia y el tope duro que protege tu bolsillo en cada sesión.",
      languageLabel: "Idioma de la interfaz",
      languageEs: "Español",
      languageEn: "English",
      currencyLabel: "Moneda local de visualización",
      currencyHint: "Los gastos se contabilizan en USD y se muestran al tipo de cambio local.",
      budgetLabel: "Tope máximo por sesión y día (Budget Guard)",
      presetsLabel: "Montos rápidos",
      customUsdLabel: "Límite personalizado (USD)",
      usdInputSuffix: "USD",
      localPreviewLabel: "Equivalente local",
      killSwitchNotice:
        "El kill-switch detiene la ejecución automáticamente en cuanto el gasto alcanza este tope en tu moneda local.",
      invalidCapError: "Ingresa un monto válido igual o mayor a 0 USD.",
    },
    step2: {
      eyebrow: "Paso 02 · Motores de Agentes",
      title: "Conecta tus agentes",
      subtitle:
        "Usa tu suscripción CLI instalada en esta máquina, ingresa una API key local o trabaja 100% offline.",
      recommendedBadge: "Recomendado",
      copyLabel: "Copiar",
      copiedLabel: "Copiado",
      cli: {
        title: "Suscripción / CLI existente",
        description:
          "Detecta automáticamente Claude Code, Codex, OpenCode y Gemini CLI sin costo adicional de API.",
        providers: {
          claudeAgent: "Claude Code",
          codex: "Codex",
          opencode: "OpenCode",
          gemini: "Gemini CLI",
        },
        statusReady: "Listo",
        statusAuthRequired: "Requiere login",
        statusNotDetected: "No detectado",
        statusDisabled: "Desactivado",
        noneDetectedTitle: "No detectamos un CLI activo todavía",
        noneDetectedHint:
          "Puedes instalar e iniciar sesión ahora o continuar y conectarlo más tarde desde Configuración:",
      },
      apiKey: {
        title: "API Key directa",
        description:
          "Conecta directamente con Anthropic, OpenAI, Gemini u OpenRouter usando tu propia clave.",
        providerLabel: "Proveedor",
        providers: {
          anthropic: "Anthropic",
          openai: "OpenAI",
          gemini: "Gemini",
          openrouter: "OpenRouter",
        },
        keyInputLabel: "Clave API",
        keyInputPlaceholder: "sk-... o pega tu clave aquí",
        showKey: "Mostrar",
        hideKey: "Ocultar",
        zeroTelemetryNotice: "Se guarda únicamente en local. Cero telemetría.",
      },
      local: {
        title: "Modelo Local (100% Offline)",
        description:
          "Ejecuta modelos locales en tu equipo con privacidad total y cero costo por token.",
        runtimeLabel: "Motor local",
        runtimes: {
          ollama: "Ollama",
          lmstudio: "LM Studio",
        },
        endpointLabel: "URL del endpoint local",
        pullLabel: "Descarga un modelo recomendado:",
        lmstudioLabel: "Inicia el servidor local en LM Studio y conecta System 1:",
      },
    },
    step3: {
      eyebrow: "Paso 03 · Perímetro System 0",
      title: "System 0 Gate",
      subtitle:
        "Define qué tan estricto será el guardián local antes de aprobar comandos, escrituras o llamadas de red.",
      latencyBadge: "<1ms local",
      modes: {
        "dry-run": {
          title: "Dry-run (Explorar sin riesgo)",
          description:
            "Registra cada traza de decisión en System 0 sin bloquear comandos mientras conoces el flujo.",
          detail: "Ideal para auditoría inicial o entornos de prueba.",
        },
        active: {
          title: "Balanced",
          badge: "Recomendado",
          description:
            "Bloquea comandos destructivos y fugas de credenciales con verificaciones locales en menos de 1ms.",
          detail: "Equilibrio óptimo entre velocidad de desarrollo y seguridad real.",
        },
        strict: {
          title: "Strict",
          description:
            "Endurece las reglas del perímetro System 0 para repositorios sensibles o producción.",
          detail: "Exige confirmación explícita ante operaciones de mayor impacto.",
        },
      },
    },
    step4: {
      eyebrow: "Paso 04 · Preflight Check",
      title: "Preflight Check y Despegue",
      subtitle:
        "Todo verificado en local. Tus límites financieros y el perímetro System 0 están listos.",
      checks: {
        engineConnected: "Motor local conectado",
        engineOnlineNote: "Motor Tucana activo y respondiendo en local.",
        engineOfflineNote: "Motor local reconectando. Tu configuración quedó guardada localmente.",
        configReady: "Configuración lista",
        armedTitle: "System 0 & Budget Guard armados",
      },
      modeLabels: {
        cli: "Suscripción / CLI",
        "api-key": "API Key directa",
        local: "Modelo Local Offline",
      },
      system0Labels: {
        "dry-run": "System 0 · Dry-run",
        active: "System 0 · Balanced",
        strict: "System 0 · Strict",
      },
      budgetSummaryTemplate: (formattedCap, currency) => `${formattedCap} (${currency})`,
      configLineTemplate: (agentLabel, budgetLabel) => `${agentLabel} · Tope ${budgetLabel}`,
      armedLineTemplate: (modeLabel, budgetLabel) =>
        `${modeLabel} · Kill-switch armado en ${budgetLabel}`,
      readyFootnote: "Puedes volver a abrir este asistente cuando quieras desde Configuración.",
    },
  },
  en: {
    brandName: "Tucana Code",
    wizardAriaLabel: "Tucana Code initial setup wizard",
    stepCounterPrefix: "Step",
    steps: {
      1: { code: "01", shortLabel: "Language & Budget" },
      2: { code: "02", shortLabel: "Agents" },
      3: { code: "03", shortLabel: "System 0" },
      4: { code: "04", shortLabel: "Takeoff" },
    },
    nav: {
      back: "Back",
      continue: "Continue",
      saving: "Saving...",
      launch: "Engage Autopilot →",
      launching: "Launching...",
    },
    step1: {
      eyebrow: "Step 01 · Financial Guardrails",
      title: "Language & Budget Guard",
      subtitle:
        "Choose your workspace language, local display currency, and the hard spend cap protecting every session.",
      languageLabel: "Interface language",
      languageEs: "Español",
      languageEn: "English",
      currencyLabel: "Local display currency",
      currencyHint: "Spend is tracked in USD and rendered at your local reference FX rate.",
      budgetLabel: "Session & daily hard cap (Budget Guard)",
      presetsLabel: "Quick presets",
      customUsdLabel: "Custom cap (USD)",
      usdInputSuffix: "USD",
      localPreviewLabel: "Local equivalent",
      killSwitchNotice:
        "The kill-switch halts execution automatically as soon as spend reaches this cap in your local currency.",
      invalidCapError: "Enter a valid amount of 0 USD or higher.",
    },
    step2: {
      eyebrow: "Step 02 · Agent Runtimes",
      title: "Connect your agents",
      subtitle:
        "Use your existing CLI subscription on this machine, enter a local API key, or run 100% offline.",
      recommendedBadge: "Recommended",
      copyLabel: "Copy",
      copiedLabel: "Copied",
      cli: {
        title: "Existing Subscription / CLI",
        description:
          "Automatically detects Claude Code, Codex, OpenCode, and Gemini CLI with no extra API markup.",
        providers: {
          claudeAgent: "Claude Code",
          codex: "Codex",
          opencode: "OpenCode",
          gemini: "Gemini CLI",
        },
        statusReady: "Ready",
        statusAuthRequired: "Sign in needed",
        statusNotDetected: "Not detected",
        statusDisabled: "Disabled",
        noneDetectedTitle: "No active CLI detected yet",
        noneDetectedHint:
          "You can install and sign in now, or continue and configure it later in Settings:",
      },
      apiKey: {
        title: "Direct API Key",
        description:
          "Connect directly to Anthropic, OpenAI, Gemini, or OpenRouter with your own key.",
        providerLabel: "Provider",
        providers: {
          anthropic: "Anthropic",
          openai: "OpenAI",
          gemini: "Gemini",
          openrouter: "OpenRouter",
        },
        keyInputLabel: "API Key",
        keyInputPlaceholder: "sk-... or paste your key",
        showKey: "Show",
        hideKey: "Hide",
        zeroTelemetryNotice: "Stored locally only. Zero telemetry.",
      },
      local: {
        title: "Local Model (100% Offline)",
        description:
          "Run local models on your own hardware with total privacy and zero per-token cost.",
        runtimeLabel: "Local runtime",
        runtimes: {
          ollama: "Ollama",
          lmstudio: "LM Studio",
        },
        endpointLabel: "Local endpoint URL",
        pullLabel: "Pull a recommended coding model:",
        lmstudioLabel: "Start LM Studio Local Server and connect System 1:",
      },
    },
    step3: {
      eyebrow: "Step 03 · System 0 Perimeter",
      title: "System 0 Gate",
      subtitle:
        "Choose how strictly the local guardian inspects shell commands, file writes, and network calls.",
      latencyBadge: "<1ms local",
      modes: {
        "dry-run": {
          title: "Dry-run (Risk-free exploration)",
          description:
            "Logs every System 0 decision trace without blocking commands while you explore.",
          detail: "Great for initial auditing or sandboxed trial runs.",
        },
        active: {
          title: "Balanced",
          badge: "Recommended",
          description:
            "Blocks destructive commands and secret leaks with sub-millisecond local checks.",
          detail: "Best balance between coding velocity and active protection.",
        },
        strict: {
          title: "Strict",
          description:
            "Tightens System 0 perimeter guardrails for sensitive repositories and production code.",
          detail: "Requires explicit approval on higher-impact operations.",
        },
      },
    },
    step4: {
      eyebrow: "Step 04 · Preflight Check",
      title: "Preflight Check & Takeoff",
      subtitle:
        "Everything is verified locally. Your financial guardrails and System 0 perimeter are ready.",
      checks: {
        engineConnected: "Local engine connected",
        engineOnlineNote: "Tucana local engine is online and responding.",
        engineOfflineNote: "Local engine reconnecting. Your settings are saved locally and ready.",
        configReady: "Configuration ready",
        armedTitle: "System 0 & Budget Guard armed",
      },
      modeLabels: {
        cli: "Subscription / CLI",
        "api-key": "Direct API Key",
        local: "Local Offline Model",
      },
      system0Labels: {
        "dry-run": "System 0 · Dry-run",
        active: "System 0 · Balanced",
        strict: "System 0 · Strict",
      },
      budgetSummaryTemplate: (formattedCap, currency) => `${formattedCap} (${currency})`,
      configLineTemplate: (agentLabel, budgetLabel) => `${agentLabel} · Cap ${budgetLabel}`,
      armedLineTemplate: (modeLabel, budgetLabel) =>
        `${modeLabel} · Kill-switch armed at ${budgetLabel}`,
      readyFootnote: "You can reopen this setup wizard anytime from Settings.",
    },
  },
};
