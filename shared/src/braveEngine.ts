export type BraveTierKey = 'low' | 'mid' | 'high';

export interface BraveTierSpec {
  key: BraveTierKey;
  name: string;
  badge: string;
  fee: number;
  steps: number;
  countdownSec: number;
  startZone: number; // 0..1 fraction of bar width
  endZone: number;   // 0..1 fraction of bar width
  baseSpeed: number; // bar-widths per second
  maxSpeed: number;
  windCount: number;
}

export const BRAVE_TIERS: Record<BraveTierKey, BraveTierSpec> = {
  low: {
    key: 'low',
    name: '初级钢梁',
    badge: '入门 · 30s 冲线',
    fee: 50,
    steps: 10,
    countdownSec: 30,
    startZone: 0.32,
    endZone: 0.14,
    baseSpeed: 0.72,
    maxSpeed: 1.28,
    windCount: 1,
  },
  mid: {
    key: 'mid',
    name: '中级钢梁',
    badge: '1.5× 距离 · 60s 冲线',
    fee: 500,
    steps: 15,
    countdownSec: 60,
    startZone: 0.24,
    endZone: 0.10,
    baseSpeed: 0.88,
    maxSpeed: 1.58,
    windCount: 2,
  },
  high: {
    key: 'high',
    name: '高级钢梁',
    badge: '2.25× 距离 · 90s 冲线',
    fee: 2000,
    steps: 23,
    countdownSec: 90,
    startZone: 0.18,
    endZone: 0.07,
    baseSpeed: 1.04,
    maxSpeed: 1.92,
    windCount: 3,
  },
};

export const BRAVE_TIER_LIST: BraveTierSpec[] = [BRAVE_TIERS.low, BRAVE_TIERS.mid, BRAVE_TIERS.high];

export const BRAVE_RANK_FACTORS = [1.0, 0.75, 0.6, 0.45, 0.35, 0.25] as const;

/**
 * Final payout = fee * 10 * (1 + 0.10 * (N - 1)) * R(rank)
 * - 1-player 1st place = 10.0x
 * - 6-player 1st place = 15.0x
 * - 6-player 6th place = 3.75x
 */
export function calcBravePayout(fee: number, playerCount: number, rank: number): number {
  if (rank < 1 || rank > 6) return 0;
  const n = Math.max(1, Math.min(6, Math.floor(playerCount)));
  const playerBonus = 1 + 0.1 * (n - 1);
  const rankFactor = BRAVE_RANK_FACTORS[rank - 1] ?? 0;
  return Math.round(fee * 10 * playerBonus * rankFactor);
}

/** Deterministic Mulberry32 PRNG */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mix seed + step + subIndex into a deterministic 32-bit hash */
function hashSeed(seed: number, step: number, subIndex: number): number {
  let h = (seed ^ Math.imul(step + 1, 0x9e3779b1) ^ Math.imul(subIndex + 17, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

/** Deterministically pick which steps trigger a Strong Wind QTE */
export function getBraveWindSteps(seed: number, tierKey: BraveTierKey): number[] {
  const tier = BRAVE_TIERS[tierKey];
  const rng = mulberry32(hashSeed(seed, 999, 7));
  const candidates: number[] = [];
  for (let s = Math.max(2, Math.floor(tier.steps * 0.25)); s <= tier.steps - 2; s++) {
    candidates.push(s);
  }
  const chosen: number[] = [];
  while (chosen.length < tier.windCount && candidates.length > 0) {
    const idx = Math.floor(rng() * candidates.length);
    const val = candidates.splice(idx, 1)[0];
    if (chosen.every((c) => Math.abs(c - val) >= 3)) {
      chosen.push(val);
    }
  }
  return chosen.sort((a, b) => a - b);
}

export interface BraveStepConfig {
  zoneWidth: number;  // 0..1
  zoneCenter: number; // 0..1, guaranteed [zoneLeft, zoneRight] subset of [0.25, 0.75]
  zoneLeft: number;
  zoneRight: number;
  speed: number;      // bar-widths/sec
}

/**
 * Compute deterministic safe zone & pointer speed for a given step & attempt/subIndex.
 * Safe zone is strictly clamped inside [0.25, 0.75] of the bar!
 */
export function getBraveStepConfig(
  seed: number,
  tierKey: BraveTierKey,
  step: number,
  isWind = false,
  windHitIndex = 0
): BraveStepConfig {
  const tier = BRAVE_TIERS[tierKey];
  const ratio = Math.max(0, Math.min(1, step / Math.max(1, tier.steps - 1)));
  const rawWidth = tier.startZone - (tier.startZone - tier.endZone) * ratio;
  const rawSpeed = tier.baseSpeed + (tier.maxSpeed - tier.baseSpeed) * ratio;

  const zoneWidth = isWind ? Math.min(0.46, Math.max(0.12, rawWidth * 1.05)) : rawWidth;
  const speed = isWind ? rawSpeed * 1.18 : rawSpeed;

  const minCenter = 0.25 + zoneWidth / 2;
  const maxCenter = 0.75 - zoneWidth / 2;
  const rng = mulberry32(hashSeed(seed, step, isWind ? 100 + windHitIndex : 0));
  const zoneCenter =
    maxCenter <= minCenter ? 0.5 : minCenter + rng() * (maxCenter - minCenter);

  return {
    zoneWidth,
    zoneCenter,
    zoneLeft: zoneCenter - zoneWidth / 2,
    zoneRight: zoneCenter + zoneWidth / 2,
    speed,
  };
}

/**
 * Pure time-based ping-pong triangle wave in [0, 1].
 * Completely frame-rate independent so client and server compute identical positions.
 */
export function getBravePointerPos(dtMs: number, speed: number, startPos = 0.05): number {
  const safeDt = Math.max(0, dtMs);
  const raw = startPos + (safeDt / 1000) * speed;
  const period = 2;
  const mod = ((raw % period) + period) % period;
  return mod <= 1 ? mod : 2 - mod;
}

/** Check if pointer position is inside safe zone (with tiny timing tolerance for network/ms rounding) */
export function isBravePointerHit(pos: number, cfg: BraveStepConfig, tolerance = 0.008): boolean {
  return pos >= cfg.zoneLeft - tolerance && pos <= cfg.zoneRight + tolerance;
}
