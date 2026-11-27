export type JevMode = "api" | "local";

export type JevPrimitive = "noul" | "choice" | "score" | "box";

export type TraceSource = "tucana-code" | "tucana-lab";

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
  readonly status: "approved" | "overridden" | "corrected_label";
  readonly corrected_label?: unknown;
  readonly notes?: string;
  readonly reviewed_at?: string;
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
  readonly mode: JevMode;
  readonly model: string;
  readonly apiKey?: string;
  readonly baseUrl?: string;
}

export interface JevClient {
  readonly config: JevClientConfig;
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
