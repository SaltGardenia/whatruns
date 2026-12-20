import type { FileSource } from "./source.ts";
import type { Finding, ScanReport } from "./types.ts";
import { asString, isRecord } from "./util/parse.ts";
import { VERSION } from "./version.ts";

/** Default baseline file, read from the repository root. */
export const BASELINE_FILE = ".whatruns-baseline.json";

export interface BaselineEntry {
  ruleId: string;
  file: string;
  message: string;
  executionId?: string;
  /** How many findings share this identity (omitted when 1). */
  count?: number;
}

export interface Baseline {
  /** File the baseline was loaded from. */
  file?: string;
  entries: BaselineEntry[];
}

export class BaselineError extends Error {}

/**
 * Identity of a finding that ignores line numbers, so moved code still matches.
 * Shared by `diff` and baselines.
 */
export function findingIdentity(f: Pick<Finding, "ruleId" | "file" | "message" | "executionId">): string {
  return `${f.ruleId}\0${f.file}\0${f.message}\0${f.executionId ?? ""}`;
}

/** Build a baseline from a report's (unsuppressed) findings. */
export function createBaseline(report: ScanReport): Baseline {
  const counts = new Map<string, { entry: BaselineEntry; n: number }>();
  for (const f of report.findings) {
    const key = findingIdentity(f);
    const seen = counts.get(key);
    if (seen) seen.n++;
    else {
      const entry: BaselineEntry = { ruleId: f.ruleId, file: f.file, message: f.message };
      if (f.executionId) entry.executionId = f.executionId;
      counts.set(key, { entry, n: 1 });
    }
  }
  const entries = [...counts.values()].map(({ entry, n }) => (n > 1 ? { ...entry, count: n } : entry));
  entries.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.message.localeCompare(b.message) ||
      (a.executionId ?? "").localeCompare(b.executionId ?? ""),
  );
  return { entries };
}

/** Serialize without timestamps, so re-running on an unchanged repo gives an identical file. */
export function serializeBaseline(baseline: Baseline): string {
  return `${JSON.stringify(
    {
      whatrunsBaseline: 1,
      generatedBy: `whatruns ${VERSION}`,
      note: "Findings recorded here are reported as suppressed. Regenerate with `whatruns --write-baseline`.",
      findings: baseline.entries,
    },
    null,
    2,
  )}\n`;
}

export function parseBaseline(text: string, file: string): Baseline {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new BaselineError(`${file}: not valid JSON (${(err as Error).message})`);
  }
  if (!isRecord(raw) || raw.whatrunsBaseline !== 1 || !Array.isArray(raw.findings)) {
    throw new BaselineError(`${file}: not a whatruns baseline (expected "whatrunsBaseline": 1 and a findings list)`);
  }
  const entries: BaselineEntry[] = [];
  for (const item of raw.findings) {
    if (!isRecord(item)) throw new BaselineError(`${file}: each finding must be an object`);
    const ruleId = asString(item.ruleId);
    const path = asString(item.file);
    const message = asString(item.message);
    if (!ruleId || !path || message === undefined) {
      throw new BaselineError(`${file}: each finding needs ruleId, file and message`);
    }
    const entry: BaselineEntry = { ruleId, file: path, message };
    const executionId = asString(item.executionId);
    if (executionId) entry.executionId = executionId;
    if (item.count !== undefined) {
      if (typeof item.count !== "number" || !Number.isInteger(item.count) || item.count < 1) {
        throw new BaselineError(`${file}: count must be a positive integer`);
      }
      if (item.count > 1) entry.count = item.count;
    }
    entries.push(entry);
  }
  return { file, entries };
}

/** Load the repository's baseline from a source (so `diff` can read it from the base ref). */
export function loadBaseline(source: FileSource, file = BASELINE_FILE): Baseline | undefined {
  const text = source.read(file);
  return text === undefined ? undefined : parseBaseline(text, file);
}

/** A consumable view of a baseline: each entry suppresses at most `count` findings. */
export function baselineMatcher(baseline: Baseline): (f: Finding) => boolean {
  const remaining = new Map<string, number>();
  for (const e of baseline.entries) {
    const key = findingIdentity(e);
    remaining.set(key, (remaining.get(key) ?? 0) + (e.count ?? 1));
  }
  return (f) => {
    const key = findingIdentity(f);
    const left = remaining.get(key) ?? 0;
    if (left <= 0) return false;
    remaining.set(key, left - 1);
    return true;
  };
}
