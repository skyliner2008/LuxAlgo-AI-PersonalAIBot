import { utf8ByteLength } from "./pineLibrary.js";

/** Exact parity with `HEAVY_SOURCE_THRESHOLD_BYTES` in `packages/engines/pine/src/index.ts`. */
export const PINE_HEAVY_BYTES_THRESHOLD = 100_000;
export const PINE_MODERATE_BYTES_THRESHOLD = 25_000;

export type PineComplexityTier = "empty" | "light" | "moderate" | "heavy";

export interface PineComplexityReport {
  bytes: number;
  utf16Length: number;
  lines: number;
  nonEmptyLines: number;
  loops: number;
  securityCalls: number;
  arrayCalls: number;
  heavyMutexActive: boolean;
  tier: PineComplexityTier;
  score: number;
}

const LOOP_RE = /\b(?:for|while)\s+/g;
const SECURITY_RE = /\b(?:request\.security(?:_lower_tf)?|security)\s*\(/g;
const COLLECTION_NEW_RE = /\b(?:array|matrix|map)\.new(?:_[a-zA-Z0-9_]+)?\s*(?:<[^>]+>)?\s*\(/g;

function stripPineCommentsAndStrings(line: string): string {
  let out = "";
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    const next = line[i + 1];
    if (!inSingle && !inDouble && ch === "/" && next === "/") {
      break;
    }
    if (!inDouble && ch === "'" && line[i - 1] !== "\\") {
      inSingle = !inSingle;
      out += " ";
      continue;
    }
    if (!inSingle && ch === '"' && line[i - 1] !== "\\") {
      inDouble = !inDouble;
      out += " ";
      continue;
    }
    out += inSingle || inDouble ? " " : ch;
  }
  return out;
}

function countMatches(text: string, re: RegExp): number {
  re.lastIndex = 0;
  let count = 0;
  while (re.exec(text) !== null) count += 1;
  return count;
}

/**
 * Estimates Pine Script complexity prior to server execution so traders immediately see
 * loops, MTF `request.security` calls, collection allocations, and whether the ≥100KB
 * server-side heavy-run mutex will serialize the run to prevent V8 heap OOM.
 */
export function analyzePineComplexity(source: string): PineComplexityReport {
  const safe = typeof source === "string" ? source : "";
  if (safe.trim().length === 0) {
    return {
      bytes: 0,
      utf16Length: 0,
      lines: 0,
      nonEmptyLines: 0,
      loops: 0,
      securityCalls: 0,
      arrayCalls: 0,
      heavyMutexActive: false,
      tier: "empty",
      score: 0,
    };
  }

  const rawLines = safe.split(/\r?\n/);
  const utf16Length = safe.length;
  const bytes = utf8ByteLength(safe);
  let nonEmptyLines = 0;
  let loops = 0;
  let securityCalls = 0;
  let arrayCalls = 0;

  for (const line of rawLines) {
    if (line.trim().length > 0) nonEmptyLines += 1;
    const sanitized = stripPineCommentsAndStrings(line);
    if (sanitized.trim().length === 0) continue;
    loops += countMatches(sanitized, LOOP_RE);
    securityCalls += countMatches(sanitized, SECURITY_RE);
    arrayCalls += countMatches(sanitized, COLLECTION_NEW_RE);
  }

  const heavyMutexActive =
    bytes >= PINE_HEAVY_BYTES_THRESHOLD || utf16Length >= PINE_HEAVY_BYTES_THRESHOLD;
  const score = Math.min(
    100,
    Math.round(
      (bytes / PINE_HEAVY_BYTES_THRESHOLD) * 55 +
        Math.min(20, loops * 2) +
        Math.min(15, securityCalls * 5) +
        Math.min(10, arrayCalls * 1.5),
    ),
  );

  let tier: PineComplexityTier = "light";
  if (heavyMutexActive || score >= 75) tier = "heavy";
  else if (
    bytes >= PINE_MODERATE_BYTES_THRESHOLD ||
    rawLines.length >= 400 ||
    loops >= 6 ||
    securityCalls >= 3 ||
    score >= 35
  ) {
    tier = "moderate";
  }

  return {
    bytes,
    utf16Length,
    lines: rawLines.length,
    nonEmptyLines,
    loops,
    securityCalls,
    arrayCalls,
    heavyMutexActive,
    tier,
    score,
  };
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb.toFixed(kb >= 10 ? 0 : 1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
