export interface TrialResult {
  itemId: string;
  repetition: number;
  passed: boolean;
  score: number;
}

export interface ExperimentSummaryMetrics {
  itemCount: number;
  trialCount: number;
  passRate: number;
  avgScore: number;
  passAtK: number;
  passPowerK: number;
  k: number;
}

function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const r = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= r; i++) {
    res = (res * (n - r + i)) / i;
  }
  return res;
}

/**
 * Unbiased pass@k estimator: 1 - C(n - c, k) / C(n, k)
 */
export function computePassAtK(n: number, c: number, k: number): number {
  if (n <= 0 || k <= 0) return 0;
  const effectiveK = Math.min(k, n);
  if (n - c < effectiveK) return 1;
  const denom = combinations(n, effectiveK);
  if (denom === 0) return 0;
  return Number((1 - combinations(n - c, effectiveK) / denom).toFixed(4));
}

/**
 * Consistency pass^k metric: (c / n)^k
 */
export function computePassPowerK(n: number, c: number, k: number): number {
  if (n <= 0 || k <= 0) return 0;
  const rate = Math.max(0, Math.min(1, c / n));
  return Number(Math.pow(rate, k).toFixed(4));
}

export function aggregateExperimentMetrics(
  trials: TrialResult[],
  k = 1,
): ExperimentSummaryMetrics {
  if (trials.length === 0) {
    return {
      itemCount: 0,
      trialCount: 0,
      passRate: 0,
      avgScore: 0,
      passAtK: 0,
      passPowerK: 0,
      k,
    };
  }

  const byItem = new Map<string, TrialResult[]>();
  let totalPassed = 0;
  let totalScore = 0;

  for (const t of trials) {
    const arr = byItem.get(t.itemId) ?? [];
    arr.push(t);
    byItem.set(t.itemId, arr);
    if (t.passed) totalPassed += 1;
    totalScore += t.score;
  }

  let passAtKSum = 0;
  let passPowerKSum = 0;
  for (const itemTrials of byItem.values()) {
    const n = itemTrials.length;
    const c = itemTrials.filter((t) => t.passed).length;
    passAtKSum += computePassAtK(n, c, k);
    passPowerKSum += computePassPowerK(n, c, k);
  }

  const itemCount = byItem.size;
  return {
    itemCount,
    trialCount: trials.length,
    passRate: Number((totalPassed / trials.length).toFixed(4)),
    avgScore: Number((totalScore / trials.length).toFixed(4)),
    passAtK: Number((passAtKSum / itemCount).toFixed(4)),
    passPowerK: Number((passPowerKSum / itemCount).toFixed(4)),
    k,
  };
}
