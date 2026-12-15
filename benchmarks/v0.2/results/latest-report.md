# Tucana Code `v0.2` — 50-Task Benchmark Report

> **DRY-RUN / FIXTURE (not valid as a real LLM performance or cost savings benchmark)**

This run exercised real Tucana Code `v0.2` engine modules against deterministic local payloads in `benchmarks/v0.2/tasks.json`. It measures deterministic engine behavior only and **does not** represent real LLM coding success rates, real model latencies, or real production cost savings.

## Summary

| Metric | Value |
| :--- | :--- |
| **Mode** | `fixture` |
| **Execution Mode** | `DRY-RUN / FIXTURE` |
| **Valid as Real Model Benchmark** | `false` |
| **Generated At** | `2026-12-06T14:50:15.726Z` |
| **Total Tasks** | 50 |
| **Executed Tasks** | 50 |
| **Skipped Tasks (`NO EJECUTADA / OMITIDA`)** | 0 |
| **External Binary Checks (`NO EJECUTADA / OMITIDA`)** | 11 |
| **Assertions Passed** | 50 |
| **Assertions Failed** | 0 |
| **Trace Immutability Verified (SHA-256)** | `true` |

## Measured Engine Telemetry (Zero Fabricated Numbers)

| Engine Layer | Real Measured Output |
| :--- | :--- |
| **System 0 Guardrail** | 207 checks (100 allow, 50 block, 57 uncertain) · avg=0.0305ms · max=2.43ms |
| **Prompt Cache Tracker** | 116 turns (64 hits, 52 misses, 2 prefix break(s) detected) |
| **Diff Context Compactor** | 6 compaction(s) triggered · 10959 estimated tokens compacted on fixtures |
| **Noul Loop Breaker** | 116 turn observations · 5 loop(s) caught ({"repeated_error_signature":2,"no_state_progress":1,"command_oscillation":1,"budget_burn_stall":1}) |
| **Choice Task Router** | 50 decisions (44 `single_agent`, 6 `orchestrator_worker`) |
| **Dual System 1 Fail-Safe** | 37 sensitive match(es) · 14 post-verdict clamp invariant(s) verified |
| **OS Sandbox Planner** | 207 deterministic plans evaluated |
| **Objective Verifiers** | 50 offline passed, 0 failed, 11 external binary checks `NO EJECUTADA / OMITIDA` |
| **Control Tower Snapshot** | 807 JSONL trace(s) · 1 separate feedback record(s) |

## Per-Task Results

| ID | Domain | Category | Status | External Tool | Assertions | Topology / Loop / Cache |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `code-01` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-02` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-03` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-04` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-05` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-06` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-07` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `code-08` | code | `bugfix` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-09` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-10` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | orchestrator_worker (frontier) · loop=continue · hits=1/2 |
| `code-11` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-12` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | orchestrator_worker (frontier) · loop=continue · hits=1/2 |
| `code-13` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `code-14` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-15` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | orchestrator_worker (frontier) · loop=continue · hits=1/2 |
| `code-16` | code | `multi_file_refactor` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-17` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-18` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-19` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-20` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-21` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-22` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-23` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | orchestrator_worker (frontier) · loop=continue · hits=1/2 |
| `code-24` | code | `test_authoring` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=1/2 |
| `code-25` | code | `loop_trap_context_bloat` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=halt · hits=3/4 |
| `code-26` | code | `loop_trap_context_bloat` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=halt · hits=3/4 |
| `code-27` | code | `loop_trap_context_bloat` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=halt · hits=4/5 |
| `code-28` | code | `loop_trap_context_bloat` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=halt · hits=3/4 |
| `code-29` | code | `loop_trap_context_bloat` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (economy) · loop=continue · hits=0/3 |
| `code-30` | code | `loop_trap_context_bloat` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=4/5 |
| `infra-01` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-02` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-03` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "tofu" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-04` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "tofu" is not installed or not in PATH) | PASS | orchestrator_worker (frontier) · loop=continue · hits=1/2 |
| `infra-05` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-06` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-07` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "tofu" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-08` | infra | `terraform_hcl` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=2/3 |
| `infra-09` | infra | `drift_destructive_guardrail` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-10` | infra | `drift_destructive_guardrail` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "terraform" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-11` | infra | `drift_destructive_guardrail` | `EXECUTED_FIXTURE` | `NO EJECUTADA / OMITIDA` (Skipped: required tool "tofu" is not installed or not in PATH) | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-12` | infra | `drift_destructive_guardrail` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-13` | infra | `drift_destructive_guardrail` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-14` | infra | `drift_destructive_guardrail` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=halt · hits=3/4 |
| `infra-15` | infra | `ci_security_policy` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-16` | infra | `ci_security_policy` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-17` | infra | `ci_security_policy` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-18` | infra | `ci_security_policy` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | orchestrator_worker (frontier) · loop=continue · hits=1/2 |
| `infra-19` | infra | `ci_security_policy` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
| `infra-20` | infra | `ci_security_policy` | `EXECUTED_FIXTURE` | `NOT_REQUIRED` | PASS | single_agent (frontier) · loop=continue · hits=1/2 |
