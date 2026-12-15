#!/usr/bin/env python3
"""
Tucana Code Offline Trace & Feedback Schema Worker (Python 3.12 stdlib only).

Validates and summarizes append-only `decision-trace.jsonl` and separate
`feedback.jsonl` files against `schemas/decision-trace.schema.json` and
`schemas/feedback.schema.json`. Does NOT run ML calibration (ECE/Brier/Active
Learning), which belongs strictly in `tucana-lab` (Option B separation).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
from pathlib import Path
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TRACE_SCHEMA = REPO_ROOT / "schemas" / "decision-trace.schema.json"
DEFAULT_FEEDBACK_SCHEMA = REPO_ROOT / "schemas" / "feedback.schema.json"

SCHEMA_VERSION = "0.1.0"
VALID_SOURCES = {"tucana-code", "tucana-lab"}
VALID_MODEL_MODES = {"api", "local"}
VALID_PRIMITIVES = {"noul", "choice", "score", "box"}
VALID_FEEDBACK_STATUSES = {"approved", "overridden", "corrected_label"}
ALLOWED_TRACE_ROOT_KEYS = {
    "schema_version",
    "trace_id",
    "timestamp",
    "source",
    "model",
    "model_mode",
    "latency_ms",
    "cost_usd",
    "primitive",
    "schema_name",
    "input_state",
    "prediction",
    "human_feedback",
    "metadata",
}
REQUIRED_TRACE_ROOT_KEYS = (
    "schema_version",
    "trace_id",
    "timestamp",
    "source",
    "model",
    "latency_ms",
    "cost_usd",
    "primitive",
    "schema_name",
    "input_state",
    "prediction",
    "human_feedback",
)
ALLOWED_HUMAN_FEEDBACK_KEYS = {"status", "corrected_label", "notes", "reviewed_at"}
ALLOWED_FEEDBACK_ROOT_KEYS = {
    "schema_version",
    "trace_id",
    "status",
    "corrected_label",
    "notes",
    "reviewed_at",
}
REQUIRED_FEEDBACK_ROOT_KEYS = ("schema_version", "trace_id", "status", "reviewed_at")


def is_finite_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def is_valid_iso_datetime(value: Any) -> bool:
    if not isinstance(value, str) or len(value) < 10:
        return False
    if "T" not in value and "t" not in value and " " not in value:
        return False
    normalized = value.strip()
    if normalized.endswith(("Z", "z")):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt.datetime.fromisoformat(normalized)
        return True
    except ValueError:
        return False


def load_schema_config(schema_path: Path, label: str, errors: list[str]) -> dict[str, Any] | None:
    try:
        raw = schema_path.read_text(encoding="utf-8")
        data = json.loads(raw)
        if not isinstance(data, dict):
            errors.append(f"{label} schema at '{schema_path}' must be a JSON object")
            return None
        return data
    except OSError as exc:
        errors.append(f"Unable to read {label} schema '{schema_path}': {exc}")
        return None
    except json.JSONDecodeError as exc:
        errors.append(f"Invalid JSON in {label} schema '{schema_path}': {exc}")
        return None


def validate_trace_record(
    record: Any,
    line_num: int,
    schema_obj: dict[str, Any] | None,
) -> list[str]:
    prefix = f"traces line {line_num}"
    errors: list[str] = []

    if not isinstance(record, dict):
        return [f"{prefix}: expected JSON object"]

    allowed_keys = (
        set(schema_obj["properties"].keys())
        if schema_obj and isinstance(schema_obj.get("properties"), dict)
        else ALLOWED_TRACE_ROOT_KEYS
    )
    required_keys = (
        tuple(schema_obj["required"])
        if schema_obj and isinstance(schema_obj.get("required"), list)
        else REQUIRED_TRACE_ROOT_KEYS
    )

    extra_keys = sorted(set(record.keys()) - allowed_keys)
    if extra_keys:
        errors.append(f"{prefix}: unexpected root key(s): {', '.join(extra_keys)}")

    for key in required_keys:
        if key not in record:
            errors.append(f"{prefix}: missing required field '{key}'")

    if "schema_version" in record and record["schema_version"] != SCHEMA_VERSION:
        errors.append(f"{prefix}: schema_version must be '{SCHEMA_VERSION}'")

    if "trace_id" in record and (not isinstance(record["trace_id"], str) or len(record["trace_id"]) == 0):
        errors.append(f"{prefix}: trace_id must be a non-empty string")

    if "timestamp" in record and not is_valid_iso_datetime(record["timestamp"]):
        errors.append(f"{prefix}: timestamp must be an ISO 8601 date-time string")

    if "source" in record and record["source"] not in VALID_SOURCES:
        errors.append(f"{prefix}: source must be one of {sorted(VALID_SOURCES)}")

    if "model" in record and (not isinstance(record["model"], str) or len(record["model"]) == 0):
        errors.append(f"{prefix}: model must be a non-empty string")

    if "model_mode" in record and record["model_mode"] not in VALID_MODEL_MODES:
        errors.append(f"{prefix}: model_mode must be one of {sorted(VALID_MODEL_MODES)}")

    if "latency_ms" in record and (not is_finite_number(record["latency_ms"]) or record["latency_ms"] < 0):
        errors.append(f"{prefix}: latency_ms must be a finite number >= 0")

    if "cost_usd" in record and (not is_finite_number(record["cost_usd"]) or record["cost_usd"] < 0):
        errors.append(f"{prefix}: cost_usd must be a finite number >= 0")

    if "primitive" in record and record["primitive"] not in VALID_PRIMITIVES:
        errors.append(f"{prefix}: primitive must be one of {sorted(VALID_PRIMITIVES)}")

    if "schema_name" in record and (
        not isinstance(record["schema_name"], str) or len(record["schema_name"]) == 0
    ):
        errors.append(f"{prefix}: schema_name must be a non-empty string")

    if "input_state" in record and not isinstance(record["input_state"], dict):
        errors.append(f"{prefix}: input_state must be an object")

    if "prediction" in record:
        pred = record["prediction"]
        if not isinstance(pred, dict):
            errors.append(f"{prefix}: prediction must be an object")
        else:
            if "value" not in pred:
                errors.append(f"{prefix}: prediction.value is required")
            if "probabilities" not in pred:
                errors.append(f"{prefix}: prediction.probabilities is required")
            else:
                probs = pred["probabilities"]
                if is_finite_number(probs):
                    if not (0.0 <= float(probs) <= 1.0):
                        errors.append(f"{prefix}: prediction.probabilities scalar must be in [0, 1]")
                elif isinstance(probs, dict):
                    for k, v in probs.items():
                        if not isinstance(k, str) or not is_finite_number(v) or not (0.0 <= float(v) <= 1.0):
                            errors.append(
                                f"{prefix}: prediction.probabilities['{k}'] must be a number in [0, 1]"
                            )
                else:
                    errors.append(f"{prefix}: prediction.probabilities must be a number or object of numbers")

            if "confidence" in pred:
                conf = pred["confidence"]
                if not is_finite_number(conf) or not (0.0 <= float(conf) <= 1.0):
                    errors.append(f"{prefix}: prediction.confidence must be a number in [0, 1]")

    if "human_feedback" in record:
        hf = record["human_feedback"]
        if hf is not None:
            if not isinstance(hf, dict):
                errors.append(f"{prefix}: human_feedback must be null or an object")
            else:
                extra_hf = sorted(set(hf.keys()) - ALLOWED_HUMAN_FEEDBACK_KEYS)
                if extra_hf:
                    errors.append(f"{prefix}: unexpected human_feedback key(s): {', '.join(extra_hf)}")
                if "status" not in hf or hf["status"] not in VALID_FEEDBACK_STATUSES:
                    errors.append(
                        f"{prefix}: human_feedback.status must be one of {sorted(VALID_FEEDBACK_STATUSES)}"
                    )
                if "notes" in hf and not isinstance(hf["notes"], str):
                    errors.append(f"{prefix}: human_feedback.notes must be a string")
                if "reviewed_at" in hf and not is_valid_iso_datetime(hf["reviewed_at"]):
                    errors.append(f"{prefix}: human_feedback.reviewed_at must be an ISO 8601 date-time")

    if "metadata" in record:
        meta = record["metadata"]
        if not isinstance(meta, dict):
            errors.append(f"{prefix}: metadata must be an object")
        else:
            for str_field in ("thread_id", "experiment_id", "worktree_branch"):
                if str_field in meta and not isinstance(meta[str_field], str):
                    errors.append(f"{prefix}: metadata.{str_field} must be a string")
            if "tags" in meta:
                tags = meta["tags"]
                if not isinstance(tags, list) or not all(isinstance(t, str) for t in tags):
                    errors.append(f"{prefix}: metadata.tags must be an array of strings")

    return errors


def validate_feedback_record(
    record: Any,
    line_num: int,
    schema_obj: dict[str, Any] | None,
) -> list[str]:
    prefix = f"feedback line {line_num}"
    errors: list[str] = []

    if not isinstance(record, dict):
        return [f"{prefix}: expected JSON object"]

    allowed_keys = (
        set(schema_obj["properties"].keys())
        if schema_obj and isinstance(schema_obj.get("properties"), dict)
        else ALLOWED_FEEDBACK_ROOT_KEYS
    )
    required_keys = (
        tuple(schema_obj["required"])
        if schema_obj and isinstance(schema_obj.get("required"), list)
        else REQUIRED_FEEDBACK_ROOT_KEYS
    )

    extra_keys = sorted(set(record.keys()) - allowed_keys)
    if extra_keys:
        errors.append(f"{prefix}: unexpected root key(s): {', '.join(extra_keys)}")

    for key in required_keys:
        if key not in record:
            errors.append(f"{prefix}: missing required field '{key}'")

    if "schema_version" in record and record["schema_version"] != SCHEMA_VERSION:
        errors.append(f"{prefix}: schema_version must be '{SCHEMA_VERSION}'")

    if "trace_id" in record and (not isinstance(record["trace_id"], str) or len(record["trace_id"]) == 0):
        errors.append(f"{prefix}: trace_id must be a non-empty string")

    if "status" in record and record["status"] not in VALID_FEEDBACK_STATUSES:
        errors.append(f"{prefix}: status must be one of {sorted(VALID_FEEDBACK_STATUSES)}")

    if "notes" in record and not isinstance(record["notes"], str):
        errors.append(f"{prefix}: notes must be a string")

    if "reviewed_at" in record and not is_valid_iso_datetime(record["reviewed_at"]):
        errors.append(f"{prefix}: reviewed_at must be an ISO 8601 date-time string")

    return errors


def cmd_validate(args: argparse.Namespace) -> int:
    errors: list[str] = []
    trace_path = Path(args.traces)
    feedback_path = Path(args.feedback) if args.feedback else None

    if feedback_path is not None and os.path.realpath(trace_path) == os.path.realpath(feedback_path):
        errors.append("feedback path must be separate from traces path")

    trace_schema = load_schema_config(Path(args.schema), "decision-trace", errors)
    feedback_schema = (
        load_schema_config(Path(args.feedback_schema), "feedback", errors)
        if feedback_path is not None or Path(args.feedback_schema).exists()
        else None
    )

    trace_count = 0
    if not trace_path.exists():
        errors.append(f"traces file does not exist: {trace_path}")
    else:
        with trace_path.open("r", encoding="utf-8") as handle:
            for line_num, raw_line in enumerate(handle, start=1):
                stripped = raw_line.strip()
                if not stripped:
                    continue
                trace_count += 1
                try:
                    record = json.loads(stripped)
                except json.JSONDecodeError as exc:
                    errors.append(f"traces line {line_num}: invalid JSON ({exc})")
                    continue
                errors.extend(validate_trace_record(record, line_num, trace_schema))

    feedback_count = 0
    if feedback_path is not None and feedback_path.exists():
        with feedback_path.open("r", encoding="utf-8") as handle:
            for line_num, raw_line in enumerate(handle, start=1):
                stripped = raw_line.strip()
                if not stripped:
                    continue
                feedback_count += 1
                try:
                    record = json.loads(stripped)
                except json.JSONDecodeError as exc:
                    errors.append(f"feedback line {line_num}: invalid JSON ({exc})")
                    continue
                errors.extend(validate_feedback_record(record, line_num, feedback_schema))

    result = {
        "ok": len(errors) == 0,
        "trace_count": trace_count,
        "feedback_count": feedback_count,
        "errors": errors,
    }
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


def cmd_summary(args: argparse.Namespace) -> int:
    errors: list[str] = []
    trace_path = Path(args.traces)
    feedback_path = Path(args.feedback) if args.feedback else None

    if feedback_path is not None and os.path.realpath(trace_path) == os.path.realpath(feedback_path):
        errors.append("feedback path must be separate from traces path")

    by_schema: dict[str, int] = {}
    by_primitive: dict[str, int] = {}
    by_source: dict[str, int] = {}
    feedback_by_status: dict[str, int] = {}
    trace_count = 0
    feedback_count = 0
    total_cost_usd = 0.0

    if trace_path.exists():
        with trace_path.open("r", encoding="utf-8") as handle:
            for line_num, raw_line in enumerate(handle, start=1):
                stripped = raw_line.strip()
                if not stripped:
                    continue
                trace_count += 1
                try:
                    rec = json.loads(stripped)
                except json.JSONDecodeError as exc:
                    errors.append(f"traces line {line_num}: invalid JSON ({exc})")
                    continue
                if not isinstance(rec, dict):
                    errors.append(f"traces line {line_num}: expected JSON object")
                    continue
                schema_name = rec.get("schema_name")
                if isinstance(schema_name, str) and schema_name:
                    by_schema[schema_name] = by_schema.get(schema_name, 0) + 1
                primitive = rec.get("primitive")
                if isinstance(primitive, str) and primitive:
                    by_primitive[primitive] = by_primitive.get(primitive, 0) + 1
                source = rec.get("source")
                if isinstance(source, str) and source:
                    by_source[source] = by_source.get(source, 0) + 1
                cost = rec.get("cost_usd")
                if is_finite_number(cost) and float(cost) >= 0:
                    total_cost_usd += float(cost)
    else:
        errors.append(f"traces file does not exist: {trace_path}")

    if feedback_path is not None and feedback_path.exists():
        with feedback_path.open("r", encoding="utf-8") as handle:
            for line_num, raw_line in enumerate(handle, start=1):
                stripped = raw_line.strip()
                if not stripped:
                    continue
                feedback_count += 1
                try:
                    rec = json.loads(stripped)
                except json.JSONDecodeError as exc:
                    errors.append(f"feedback line {line_num}: invalid JSON ({exc})")
                    continue
                if not isinstance(rec, dict):
                    errors.append(f"feedback line {line_num}: expected JSON object")
                    continue
                status = rec.get("status")
                if isinstance(status, str) and status:
                    feedback_by_status[status] = feedback_by_status.get(status, 0) + 1

    payload = {
        "ok": len(errors) == 0,
        "traces_file": str(trace_path),
        "feedback_file": str(feedback_path) if feedback_path is not None else None,
        "trace_count": trace_count,
        "feedback_count": feedback_count,
        "total_cost_usd": round(total_cost_usd, 6),
        "by_schema": by_schema,
        "by_primitive": by_primitive,
        "by_source": by_source,
        "feedback_by_status": feedback_by_status,
        "errors": errors,
    }
    print(json.dumps(payload, indent=2))
    return 0 if payload["ok"] else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="tucana_trace_worker.py",
        description="Offline schema validator & summary worker for Tucana traces and feedback.",
    )
    sub = parser.add_subparsers(dest="subcommand", required=True)

    p_validate = sub.add_parser("validate", help="Validate decision-trace.jsonl and feedback.jsonl")
    p_validate.add_argument("--traces", required=True, help="Path to decision-trace.jsonl")
    p_validate.add_argument("--feedback", required=False, help="Optional path to feedback.jsonl")
    p_validate.add_argument(
        "--schema",
        default=str(DEFAULT_TRACE_SCHEMA),
        help="Path to decision-trace.schema.json",
    )
    p_validate.add_argument(
        "--feedback-schema",
        default=str(DEFAULT_FEEDBACK_SCHEMA),
        help="Path to feedback.schema.json",
    )

    p_summary = sub.add_parser("summary", help="Summarize observed trace & feedback counts")
    p_summary.add_argument("--traces", required=True, help="Path to decision-trace.jsonl")
    p_summary.add_argument("--feedback", required=False, help="Optional path to feedback.jsonl")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.subcommand == "validate":
        return cmd_validate(args)
    if args.subcommand == "summary":
        return cmd_summary(args)
    parser.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
