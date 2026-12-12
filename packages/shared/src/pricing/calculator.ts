import type { ModelPricing } from "../schemas/pricing.js";

const SCALE_DIGITS = 12;
const SCALE_FACTOR = 10n ** BigInt(SCALE_DIGITS);

/**
 * Parses a decimal string or number into 10^-12 scaled BigInt units (picodollars)
 * so USD cost arithmetic never suffers from IEEE-754 floating-point drift.
 */
export function parseDecimal12ToNano(value: string | number): bigint {
  const str = typeof value === "number" ? value.toFixed(SCALE_DIGITS) : value.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match) {
    throw new Error(`Invalid decimal(12) value: "${str}"`);
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = BigInt(match[2] ?? "0");
  const fracRaw = match[3] ?? "";
  const fracPadded = fracRaw.slice(0, SCALE_DIGITS).padEnd(SCALE_DIGITS, "0");
  const fracPart = BigInt(fracPadded);
  return sign * (intPart * SCALE_FACTOR + fracPart);
}

/**
 * Formats a 10^-12 scaled BigInt back into a fixed 12-decimal string (e.g. "0.000084000000").
 */
export function formatNanoToDecimal12(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const intPart = abs / SCALE_FACTOR;
  const fracPart = (abs % SCALE_FACTOR).toString().padStart(SCALE_DIGITS, "0");
  return `${negative ? "-" : ""}${intPart.toString()}.${fracPart}`;
}

function toTimestampMs(value: string | Date | undefined): number {
  if (!value) return 0;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/**
 * Matches an incoming `modelName` against `model_pricing` rows using regex `match_pattern`.
 * Precedence:
 *   1. Project-specific override (`project_id === projectId`) over global default (`project_id == null`).
 *   2. Lowest `priority` integer first.
 *   3. Most recent `effective_from` timestamp first.
 */
export function matchModelPricing(
  pricingRows: readonly ModelPricing[],
  modelName: string | null | undefined,
  projectId: string,
): ModelPricing | null {
  if (!modelName) return null;

  const eligible = pricingRows.filter(
    (row) => row.project_id === null || row.project_id === undefined || row.project_id === projectId,
  );

  const sorted = [...eligible].sort((a, b) => {
    const aIsProject = a.project_id === projectId ? 0 : 1;
    const bIsProject = b.project_id === projectId ? 0 : 1;
    if (aIsProject !== bIsProject) return aIsProject - bIsProject;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return toTimestampMs(b.effective_from) - toTimestampMs(a.effective_from);
  });

  for (const row of sorted) {
    try {
      const regex = new RegExp(row.match_pattern);
      if (regex.test(modelName)) {
        return row;
      }
    } catch {
      // Skip malformed regex patterns without crashing ingestion.
      continue;
    }
  }

  return null;
}

export interface CalculateSpanCostInput {
  projectId: string;
  modelName?: string | null;
  promptTokens?: number;
  completionTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  usageDetails?: Record<string, number>;
  pricingRows: readonly ModelPricing[];
}

export interface CalculatedSpanCost {
  matchedPricing: ModelPricing | null;
  costDetails: Record<string, string>;
  totalCostUsd: string;
}

function nonNegativeInt(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Computes deterministic fixed-point USD costs for a span using `model_pricing` rules.
 */
export function calculateSpanCost(input: CalculateSpanCostInput): CalculatedSpanCost {
  const matched = matchModelPricing(input.pricingRows, input.modelName, input.projectId);
  if (!matched) {
    return {
      matchedPricing: null,
      costDetails: {},
      totalCostUsd: formatNanoToDecimal12(0n),
    };
  }

  const details = input.usageDetails ?? {};
  const promptTokens = nonNegativeInt(input.promptTokens ?? details["input"]);
  const completionTokens = nonNegativeInt(input.completionTokens ?? details["output"]);
  const cacheReadTokens = nonNegativeInt(
    input.cacheReadTokens ??
      details["cache_read"] ??
      details["cache_read_input_tokens"] ??
      details["input_cached_tokens"],
  );
  const cacheWriteTokens = nonNegativeInt(
    input.cacheWriteTokens ??
      details["cache_write"] ??
      details["cache_creation_input_tokens"],
  );

  const inputRate = parseDecimal12ToNano(matched.input_cost_per_token);
  const outputRate = parseDecimal12ToNano(matched.output_cost_per_token);
  const cacheReadRate = parseDecimal12ToNano(matched.cache_read_cost_per_token);
  const cacheWriteRate = parseDecimal12ToNano(matched.cache_write_cost_per_token);

  const inputCost = BigInt(promptTokens) * inputRate;
  const outputCost = BigInt(completionTokens) * outputRate;
  const cacheReadCost = BigInt(cacheReadTokens) * cacheReadRate;
  const cacheWriteCost = BigInt(cacheWriteTokens) * cacheWriteRate;
  const totalCost = inputCost + outputCost + cacheReadCost + cacheWriteCost;

  const costDetails: Record<string, string> = {};
  if (promptTokens > 0 || inputCost > 0n) {
    costDetails["input"] = formatNanoToDecimal12(inputCost);
  }
  if (completionTokens > 0 || outputCost > 0n) {
    costDetails["output"] = formatNanoToDecimal12(outputCost);
  }
  if (cacheReadTokens > 0) {
    costDetails["cache_read"] = formatNanoToDecimal12(cacheReadCost);
  }
  if (cacheWriteTokens > 0) {
    costDetails["cache_write"] = formatNanoToDecimal12(cacheWriteCost);
  }

  return {
    matchedPricing: matched,
    costDetails,
    totalCostUsd: formatNanoToDecimal12(totalCost),
  };
}
