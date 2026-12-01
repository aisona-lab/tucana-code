export type JevMode = "api" | "local";

export type JevAdapterKind = "local-ollama" | "local-openai-compat" | "jev-api";

export type JevPrimitive = "noul" | "choice" | "score" | "box";

export type TraceSource = "tucana-code" | "tucana-lab";

export type FeedbackStatus = "approved" | "overridden" | "corrected_label";

export interface NoulResult {
  readonly primitive: "noul";
  readonly value: boolean;
  readonly probability: number;
  readonly confidence: number;
}

export interface ChoiceResult<TLabel extends string = string> {
  readonly primitive: "choice";
  readonly value: TLabel;
  readonly probabilities: Readonly<Record<TLabel, number>>;
  readonly confidence: number;
}

export interface ScoreResult {
  readonly primitive: "score";
  readonly value: number;
  readonly probabilities: Readonly<Record<string, number>> | number;
  readonly confidence?: number;
}

export interface BoundingBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly label?: string;
}

export interface BoxResult {
  readonly primitive: "box";
  readonly value: ReadonlyArray<BoundingBox>;
  readonly probabilities: Readonly<Record<string, number>> | number;
  readonly confidence?: number;
}

export type JevPrimitiveResult = NoulResult | ChoiceResult | ScoreResult | BoxResult;

export interface HumanFeedback {
  readonly status: FeedbackStatus;
  readonly corrected_label?: unknown;
  readonly notes?: string;
  readonly reviewed_at?: string;
}

/**
 * Shared contract matching `schemas/feedback.schema.json` (version 0.1.0).
 */
export interface FeedbackRecord {
  readonly schema_version: "0.1.0";
  readonly trace_id: string;
  readonly status: FeedbackStatus;
  readonly corrected_label?: unknown;
  readonly notes?: string;
  readonly reviewed_at: string;
}

/**
 * Deterministic System 0 rule candidate exported from policy calibration.
 */
export interface System0RuleCandidate {
  readonly id: string;
  readonly action: "allow" | "block";
  readonly match_type: "exact";
  readonly command: string;
  readonly approved: boolean;
  readonly support_count: number;
  readonly source_trace_ids: ReadonlyArray<string>;
  readonly reason: string;
}

export interface PolicyCalibrationMetrics {
  readonly reviewed_count: number;
  readonly ece: number;
  readonly brier_score: number;
  readonly accuracy: number;
}

export interface RecommendedNoulThresholds {
  readonly auto_allow_min: number;
  readonly auto_block_max: number;
}

/**
 * Shared contract matching `schemas/policy-calibration.schema.json` (version 0.1.0).
 */
export interface PolicyCalibration {
  readonly schema_version: "0.1.0";
  readonly generated_at: string;
  readonly source_trace_file?: string;
  readonly metrics: PolicyCalibrationMetrics;
  readonly recommended_noul_thresholds: RecommendedNoulThresholds;
  readonly system0_rule_candidates: ReadonlyArray<System0RuleCandidate>;
}

export interface DecisionTracePrediction {
  readonly value: unknown;
  readonly probabilities: Readonly<Record<string, number>> | number;
  readonly confidence?: number;
}

export interface DecisionTraceMetadata {
  readonly thread_id?: string;
  readonly experiment_id?: string;
  readonly worktree_branch?: string;
  readonly tags?: ReadonlyArray<string>;
  readonly [key: string]: unknown;
}

/**
 * Shared contract matching `schemas/decision-trace.schema.json` (version 0.1.0).
 */
export interface DecisionTraceRecord {
  readonly schema_version: "0.1.0";
  readonly trace_id: string;
  readonly timestamp: string;
  readonly source: TraceSource;
  readonly model: string;
  readonly model_mode?: JevMode;
  readonly latency_ms: number;
  readonly cost_usd: number;
  readonly primitive: JevPrimitive;
  readonly schema_name: string;
  readonly input_state: Readonly<Record<string, unknown>>;
  readonly prediction: DecisionTracePrediction;
  readonly human_feedback: HumanFeedback | null;
  readonly metadata?: DecisionTraceMetadata;
}

export interface JevClientConfig {
  readonly mode?: JevMode;
  readonly adapter?: JevAdapterKind;
  readonly model: string;
  readonly apiKey?: string;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export interface ResolvedJevClientConfig extends JevClientConfig {
  readonly mode: JevMode;
  readonly adapter: JevAdapterKind;
  readonly baseUrl: string;
  readonly timeoutMs: number;
}

export interface JevClient {
  readonly config: ResolvedJevClientConfig;
  noul(input: {
    readonly schemaName: string;
    readonly prompt: string;
    readonly state: Readonly<Record<string, unknown>>;
  }): Promise<NoulResult>;
  choice<TLabel extends string>(input: {
    readonly schemaName: string;
    readonly prompt: string;
    readonly options: ReadonlyArray<TLabel>;
    readonly state: Readonly<Record<string, unknown>>;
  }): Promise<ChoiceResult<TLabel>>;
  score(input: {
    readonly schemaName: string;
    readonly prompt: string;
    readonly min: number;
    readonly max: number;
    readonly state: Readonly<Record<string, unknown>>;
  }): Promise<ScoreResult>;
  box(input: {
    readonly schemaName: string;
    readonly prompt: string;
    readonly state: Readonly<Record<string, unknown>>;
  }): Promise<BoxResult>;
}
