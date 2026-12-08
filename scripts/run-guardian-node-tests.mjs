#!/usr/bin/env node
/**
 * Zero-dependency Node 22 test runner for @tucana/guardian, packages/cli, and benchmarks/v0.2.
 * Uses Node's native Module.registerHooks + TypeScript strip-types + node:test/node:assert.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const __filename = NodeURL.fileURLToPath(import.meta.url);
const __dirname = NodePath.dirname(__filename);
const REPO_ROOT = NodePath.resolve(__dirname, "..");

const WORKSPACE_SPECIFIERS = new Map([
  [
    "@tucana/jev-core",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/jev-core/src/index.ts")).href,
  ],
  [
    "@tucana/jev-core/jsonl",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/jev-core/src/jsonl.ts")).href,
  ],
  [
    "@tucana/jev-core/types",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/jev-core/src/types.ts")).href,
  ],
  [
    "@tucana/guardian",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/guardian/src/index.ts")).href,
  ],
  [
    "@tucana/guardian/cli",
    NodeURL.pathToFileURL(NodePath.join(REPO_ROOT, "packages/guardian/src/cli.ts")).href,
  ],
]);

const VITEST_SHIM_SOURCE = `
import nodeTest from "node:test";
import assert from "node:assert/strict";

export const describe = Object.assign(nodeTest.describe, {
  skip: nodeTest.describe.skip,
  only: nodeTest.describe.only,
});

export const it = Object.assign(nodeTest.it, {
  skip: nodeTest.skip,
  only: nodeTest.only,
  skipIf(condition) {
    return condition ? nodeTest.skip : nodeTest.it;
  },
});

export const test = it;
export const beforeEach = nodeTest.beforeEach;
export const afterEach = nodeTest.afterEach;
export const beforeAll = nodeTest.before;
export const afterAll = nodeTest.after;

const activeSpies = [];

function createMockFn(initialImpl) {
  let impl = initialImpl;
  const mock = {
    calls: [],
    results: [],
  };
  const fn = function (...args) {
    mock.calls.push(args);
    try {
      const value = impl ? impl.apply(this, args) : undefined;
      mock.results.push({ type: "return", value });
      return value;
    } catch (error) {
      mock.results.push({ type: "throw", value: error });
      throw error;
    }
  };
  fn.mock = mock;
  fn.mockImplementation = (nextImpl) => {
    impl = nextImpl;
    return fn;
  };
  fn.mockImplementationOnce = (nextImpl) => {
    const prev = impl;
    impl = function (...args) {
      impl = prev;
      return nextImpl.apply(this, args);
    };
    return fn;
  };
  fn.mockReturnValue = (val) => {
    impl = () => val;
    return fn;
  };
  fn.mockResolvedValue = (val) => {
    impl = async () => val;
    return fn;
  };
  fn.mockRejectedValue = (err) => {
    impl = async () => {
      throw err;
    };
    return fn;
  };
  fn.mockClear = () => {
    mock.calls.length = 0;
    mock.results.length = 0;
    return fn;
  };
  fn.mockReset = () => {
    fn.mockClear();
    impl = initialImpl;
    return fn;
  };
  return fn;
}

export const vi = {
  fn(impl) {
    return createMockFn(impl);
  },
  spyOn(target, propertyKey) {
    const hadOwn = Object.prototype.hasOwnProperty.call(target, propertyKey);
    const originalDescriptor = Object.getOwnPropertyDescriptor(target, propertyKey);
    const originalValue = target[propertyKey];
    const spy = createMockFn(
      typeof originalValue === "function"
        ? (...args) => originalValue.apply(target, args)
        : undefined,
    );
    let restored = false;
    spy.mockRestore = () => {
      if (restored) return;
      restored = true;
      if (hadOwn && originalDescriptor) {
        Object.defineProperty(target, propertyKey, originalDescriptor);
      } else {
        delete target[propertyKey];
      }
    };
    Object.defineProperty(target, propertyKey, {
      configurable: true,
      writable: true,
      enumerable: originalDescriptor ? originalDescriptor.enumerable : true,
      value: spy,
    });
    activeSpies.push(spy);
    return spy;
  },
  restoreAllMocks() {
    while (activeSpies.length > 0) {
      const spy = activeSpies.pop();
      spy.mockRestore();
    }
  },
  clearAllMocks() {
    for (const spy of activeSpies) {
      spy.mockClear();
    }
  },
};

function stripUndefinedProps(value, seen = new WeakMap()) {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const arr = [];
    seen.set(value, arr);
    for (const item of value) arr.push(stripUndefinedProps(item, seen));
    return arr;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out = {};
  seen.set(value, out);
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) {
      out[k] = stripUndefinedProps(v, seen);
    }
  }
  return out;
}

function matchesExpectedError(err, expected) {
  if (expected === undefined) return true;
  const message = err instanceof Error ? err.message : String(err);
  if (typeof expected === "string") return message.includes(expected);
  if (expected instanceof RegExp) return expected.test(message);
  if (typeof expected === "function") return err instanceof expected;
  return true;
}

function makeMatchers(actual, negated = false) {
  const verify = (passed, message) => {
    if (negated ? passed : !passed) {
      assert.fail(message);
    }
  };

  return {
    get not() {
      return makeMatchers(actual, !negated);
    },
    get resolves() {
      return new Proxy(
        {},
        {
          get(_target, prop) {
            return async (...args) => {
              const resolved = await actual;
              const inner = negated ? makeMatchers(resolved, true) : makeMatchers(resolved, false);
              return inner[prop](...args);
            };
          },
        },
      );
    },
    get rejects() {
      return {
        async toThrow(expected) {
          let threw = false;
          let caught;
          try {
            await actual;
          } catch (err) {
            threw = true;
            caught = err;
          }
          if (negated) {
            verify(threw, "Expected promise not to reject");
          } else {
            verify(threw, "Expected promise to reject");
            if (expected !== undefined) {
              verify(
                matchesExpectedError(caught, expected),
                \`Expected rejection error to match \${String(expected)}, got \${String(caught)}\`,
              );
            }
          }
        },
      };
    },
    toBe(expected) {
      if (negated) assert.notStrictEqual(actual, expected);
      else assert.strictEqual(actual, expected);
    },
    toStrictEqual(expected) {
      if (negated) assert.notDeepStrictEqual(actual, expected);
      else assert.deepStrictEqual(actual, expected);
    },
    toEqual(expected) {
      const a = stripUndefinedProps(actual);
      const b = stripUndefinedProps(expected);
      if (negated) assert.notDeepStrictEqual(a, b);
      else assert.deepStrictEqual(a, b);
    },
    toMatchObject(subset) {
      const checkSubset = (a, b) => {
        if (b === null || typeof b !== "object") return Object.is(a, b);
        if (a === null || typeof a !== "object") return false;
        if (Array.isArray(b)) {
          return Array.isArray(a) && a.length === b.length && b.every((item, i) => checkSubset(a[i], item));
        }
        return Object.entries(b).every(([k, v]) => checkSubset(a[k], v));
      };
      verify(checkSubset(actual, subset), \`Expected \${JSON.stringify(actual)} to match object \${JSON.stringify(subset)}\`);
    },
    toBeGreaterThan(n) {
      verify(typeof actual === "number" && actual > n, \`Expected \${actual} > \${n}\`);
    },
    toBeGreaterThanOrEqual(n) {
      verify(typeof actual === "number" && actual >= n, \`Expected \${actual} >= \${n}\`);
    },
    toBeLessThan(n) {
      verify(typeof actual === "number" && actual < n, \`Expected \${actual} < \${n}\`);
    },
    toBeLessThanOrEqual(n) {
      verify(typeof actual === "number" && actual <= n, \`Expected \${actual} <= \${n}\`);
    },
    toBeCloseTo(expected, numDigits = 2) {
      const tolerance = Math.pow(10, -numDigits) / 2;
      verify(
        typeof actual === "number" && Math.abs(actual - expected) < tolerance,
        \`Expected \${actual} to be close to \${expected} (precision \${numDigits})\`,
      );
    },
    toContain(sub) {
      if (Array.isArray(actual) || actual instanceof Set) {
        const list = Array.isArray(actual) ? actual : Array.from(actual);
        verify(list.includes(sub), \`Expected collection to contain \${String(sub)}\`);
      } else {
        verify(String(actual).includes(String(sub)), \`Expected \${String(actual)} to contain \${String(sub)}\`);
      }
    },
    toHaveLength(len) {
      const actualLen = actual?.length ?? actual?.size;
      verify(actualLen === len, \`Expected length \${len}, got \${actualLen}\`);
    },
    toMatch(pattern) {
      const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern));
      verify(re.test(String(actual)), \`Expected \${String(actual)} to match \${String(pattern)}\`);
    },
    toBeNull() {
      verify(actual === null, \`Expected null, got \${String(actual)}\`);
    },
    toBeUndefined() {
      verify(actual === undefined, \`Expected undefined, got \${String(actual)}\`);
    },
    toBeDefined() {
      verify(actual !== undefined, "Expected value to be defined");
    },
    toBeTruthy() {
      verify(Boolean(actual), \`Expected truthy value, got \${String(actual)}\`);
    },
    toBeFalsy() {
      verify(!actual, \`Expected falsy value, got \${String(actual)}\`);
    },
    toBeInstanceOf(ctor) {
      verify(actual instanceof ctor, \`Expected instance of \${ctor?.name ?? String(ctor)}\`);
    },
    toThrow(expected) {
      assert.strictEqual(typeof actual, "function", "expect(...).toThrow() requires a function");
      let threw = false;
      let caught;
      try {
        actual();
      } catch (err) {
        threw = true;
        caught = err;
      }
      if (negated) {
        verify(threw, \`Expected function not to throw, but it threw: \${String(caught)}\`);
      } else {
        verify(threw, "Expected function to throw, but it did not throw");
        if (expected !== undefined) {
          verify(
            matchesExpectedError(caught, expected),
            \`Expected thrown error to match \${String(expected)}, got \${String(caught)}\`,
          );
        }
      }
    },
    toHaveBeenCalled() {
      const calls = actual?.mock?.calls ?? [];
      verify(calls.length > 0, "Expected mock function to have been called");
    },
    toHaveBeenCalledTimes(count) {
      const calls = actual?.mock?.calls ?? [];
      verify(calls.length === count, \`Expected \${count} calls, got \${calls.length}\`);
    },
    toHaveBeenCalledWith(...expectedArgs) {
      const calls = actual?.mock?.calls ?? [];
      const matched = calls.some((callArgs) => {
        try {
          assert.deepStrictEqual(stripUndefinedProps(callArgs), stripUndefinedProps(expectedArgs));
          return true;
        } catch {
          return false;
        }
      });
      verify(matched, \`Expected mock to be called with \${JSON.stringify(expectedArgs)}\`);
    },
  };
}

export function expect(actual) {
  return makeMatchers(actual, false);
}

expect.poll = (fn, options = {}) => ({
  async toBe(expected) {
    const timeoutMs = options.timeout ?? 2000;
    const intervalMs = options.interval ?? 25;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await fn();
      if (Object.is(value, expected)) return;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    assert.strictEqual(await fn(), expected);
  },
});
`;

function registerWorkspaceHooks() {
  NodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "vite-plus/test") {
        return { url: "tucana:vitest-shim", shortCircuit: true };
      }
      const mapped = WORKSPACE_SPECIFIERS.get(specifier);
      if (mapped) {
        return { url: mapped, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === "tucana:vitest-shim") {
        return { format: "module", source: VITEST_SHIM_SOURCE, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

function collectTestFiles(dirPath, out = []) {
  if (!NodeFS.existsSync(dirPath)) return out;
  const entries = NodeFS.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = NodePath.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectTestFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      out.push(fullPath);
    }
  }
  return out;
}

if (process.env.TUCANA_NODE_TEST_WORKER === "1") {
  registerWorkspaceHooks();
} else {
  const cliFilters = process.argv.slice(2);
  let testFiles = [
    ...collectTestFiles(NodePath.join(REPO_ROOT, "packages/guardian/src")),
    NodePath.join(REPO_ROOT, "packages/cli/src/cli.test.ts"),
    NodePath.join(REPO_ROOT, "benchmarks/v0.2/benchmark.test.ts"),
  ].filter((filePath) => NodeFS.existsSync(filePath));

  if (cliFilters.length > 0) {
    testFiles = testFiles.filter((filePath) =>
      cliFilters.some((filter) => filePath.includes(filter)),
    );
  }

  if (testFiles.length === 0) {
    console.error("No matching test files found.");
    process.exit(1);
  }

  const selfUrl = NodeURL.pathToFileURL(__filename).href;
  let totalTests = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  const failedFiles = [];

  for (const filePath of testFiles) {
    const rel = NodePath.relative(REPO_ROOT, filePath);
    const res = NodeChildProcess.spawnSync(
      process.execPath,
      ["--test-reporter=tap", "--import", selfUrl, filePath],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env: { ...process.env, TUCANA_NODE_TEST_WORKER: "1" },
      },
    );

    const stdout = res.stdout ?? "";
    const stderr = res.stderr ?? "";
    const readTapMetric = (name) => {
      const m = new RegExp(`^# ${name}\\s+(\\d+)$`, "m").exec(stdout);
      return m ? Number(m[1]) : 0;
    };

    const fileTests = readTapMetric("tests");
    const filePassed = readTapMetric("pass");
    const fileFailed = readTapMetric("fail");
    const fileSkipped = readTapMetric("skipped");

    totalTests += fileTests;
    totalPassed += filePassed;
    totalFailed += fileFailed;
    totalSkipped += fileSkipped;

    const ok = res.status === 0 && fileFailed === 0;
    console.log(
      `${ok ? "PASS" : "FAIL"} ${rel} (${filePassed} passed, ${fileFailed} failed, ${fileSkipped} skipped)`,
    );
    if (!ok) {
      failedFiles.push(rel);
      if (stdout.trim()) console.error(stdout.trim());
      if (stderr.trim()) console.error(stderr.trim());
    }
  }

  console.log(
    `\nSummary: ${testFiles.length} file(s), ${totalTests} test(s): ${totalPassed} passed, ${totalFailed} failed, ${totalSkipped} skipped.`,
  );
  if (failedFiles.length > 0) {
    console.error(`Failed files: ${failedFiles.join(", ")}`);
    process.exit(1);
  }
}
