export type DiceHandKind =
  | 'pinzoro'  // 1-1-1 (5x)
  | 'arashi'   // 222..666 (3x)
  | 'shigoro'  // 4-5-6 (2x)
  | 'point'    // pair + single 1..6 (1x)
  | 'menashi'  // no valid hand after 3 rolls (0)
  | 'shonben'  // out of bowl foul (loss 1x)
  | 'hifumi';  // 1-2-3 (loss 2x)

export interface DiceHandResult {
  kind: DiceHandKind;
  dice: [number, number, number];
  point: number;       // 1..6 for 'point' or 'arashi', 0 otherwise
  rank: number;        // comparable strength
  winMult: number;     // multiplier when this hand wins (1, 2, 3, 5)
  loseMult: number;    // multiplier when this hand loses (1 or 2 for hifumi)
  label: string;       // short display label
  stamp: string;       // plaque stamp text
  isSpecialVfx: boolean; // triggers full-screen Mahjong V3 character VFX
}

export const DICE_BET_OPTIONS = [100, 500, 2000, 5000, 20000] as const;
export const DICE_MAX_BET_CHOICES = [2000, 5000, 20000] as const;
export const DICE_DANGER_SPAN_DEG = 18; // 5% of 360° circle (red out-of-bowl danger arc)
export const DICE_GREEN_SPAN_DEG_NORMAL = 7.2; // 2% of 360° circle (short green lucky high-roll arc)
export const DICE_GREEN_SPAN_DEG_HYOUDOU = 10.8; // 3% of 360° circle (Hyoudou passive: 1.5x green arc!)

export function getDiceGreenSpanDeg(characterId: string): number {
  return characterId === 'hyoudou' ? DICE_GREEN_SPAN_DEG_HYOUDOU : DICE_GREEN_SPAN_DEG_NORMAL;
}

/** Pick a random green arc start angle with at least 40° clearance from the red danger arc */
export function pickNonOverlappingGreenStart(dangerStartDeg: number, greenSpanDeg: number): number {
  const minGap = 40;
  const usableSpan = 360 - DICE_DANGER_SPAN_DEG - greenSpanDeg - minGap * 2;
  const offset = minGap + Math.floor(Math.random() * Math.max(1, usableSpan));
  return Math.floor((dangerStartDeg + DICE_DANGER_SPAN_DEG + offset) % 360);
}

/** Roll 3 dice; if greenBoost is true, roll two independent sets and take the stronger hand */
export function rollChinchirorinDice(greenBoost: boolean): [number, number, number] {
  const randOne = (): [number, number, number] => [
    1 + Math.floor(Math.random() * 6),
    1 + Math.floor(Math.random() * 6),
    1 + Math.floor(Math.random() * 6),
  ];
  const a = randOne();
  if (!greenBoost) return a;
  const b = randOne();
  return evaluateChinchirorin(b, false).rank > evaluateChinchirorin(a, false).rank ? b : a;
}

export function evaluateChinchirorin(
  dice: [number, number, number],
  isOutOfBowl = false
): DiceHandResult {
  if (isOutOfBowl) {
    return {
      kind: 'shonben',
      dice,
      point: 0,
      rank: 40,
      winMult: 1,
      loseMult: 1,
      label: '出碗 · 判负',
      stamp: '犯规',
      isSpecialVfx: false,
    };
  }

  const s = [...dice].sort((a, b) => a - b) as [number, number, number];
  const [a, b, c] = s;

  if (a === 1 && b === 1 && c === 1) {
    return {
      kind: 'pinzoro',
      dice,
      point: 1,
      rank: 900,
      winMult: 5,
      loseMult: 1,
      label: '三连一 · 5倍绝杀!',
      stamp: '5×',
      isSpecialVfx: true,
    };
  }

  if (a === b && b === c) {
    const cn = ['', '一', '二', '三', '四', '五', '六'][a] || String(a);
    return {
      kind: 'arashi',
      dice,
      point: a,
      rank: 800 + a,
      winMult: 3,
      loseMult: 1,
      label: `${cn}豹子 · 3倍!`,
      stamp: '3×',
      isSpecialVfx: true,
    };
  }

  if (a === 4 && b === 5 && c === 6) {
    return {
      kind: 'shigoro',
      dice,
      point: 6,
      rank: 700,
      winMult: 2,
      loseMult: 1,
      label: '四五六 · 2倍!',
      stamp: '2×',
      isSpecialVfx: true,
    };
  }

  if (a === 1 && b === 2 && c === 3) {
    return {
      kind: 'hifumi',
      dice,
      point: 0,
      rank: 10,
      winMult: 1,
      loseMult: 2,
      label: '一二三 · 惨赔2倍!',
      stamp: '赔 2×',
      isSpecialVfx: true,
    };
  }

  if (a === b || b === c) {
    const single = a === b ? c : a;
    const cn = ['', '一', '二', '三', '四', '五', '六'][single] || String(single);
    return {
      kind: 'point',
      dice,
      point: single,
      rank: 100 + single,
      winMult: 1,
      loseMult: 1,
      label: single === 6 ? '六点 · 压顶' : `${cn}点`,
      stamp: single === 6 ? '压顶' : '1×',
      isSpecialVfx: false,
    };
  }

  return {
    kind: 'menashi',
    dice,
    point: 0,
    rank: 50,
    winMult: 1,
    loseMult: 1,
    label: '无目',
    stamp: '没点',
    isSpecialVfx: false,
  };
}

/**
 * Canon Kaiji Underground rule:
 * Dealer must serve 2 consecutive rounds UNLESS Round 1 roll is 1-point, menashi, hifumi, or shonben.
 */
export function shouldDealerEndAfterRound1(dealerHand: DiceHandResult): boolean {
  if (
    dealerHand.kind === 'hifumi' ||
    dealerHand.kind === 'menashi' ||
    dealerHand.kind === 'shonben'
  ) {
    return true;
  }
  return dealerHand.kind === 'point' && dealerHand.point === 1;
}

/**
 * Canon Kaiji Underground settlement between 1 player and the dealer.
 * Positive delta = player wins from dealer; Negative delta = player pays dealer.
 */
export function settlePlayerVsDealer(
  dealerHand: DiceHandResult,
  playerHand: DiceHandResult,
  bet: number
): { playerDelta: number; mult: number; isReversal: boolean } {
  const isBad = (k: DiceHandKind) => k === 'menashi' || k === 'shonben';

  // Both hifumi -> draw
  if (dealerHand.kind === 'hifumi' && playerHand.kind === 'hifumi') {
    return { playerDelta: 0, mult: 0, isReversal: false };
  }
  // Player hifumi -> loses 2x (or dealer's higher winMult if dealer rolled 3x/5x!)
  if (playerHand.kind === 'hifumi') {
    const m = Math.max(2, dealerHand.winMult);
    return { playerDelta: -bet * m, mult: -m, isReversal: false };
  }
  // Dealer hifumi -> dealer pays 2x (or player's higher winMult if player rolled 3x/5x!)
  if (dealerHand.kind === 'hifumi') {
    if (isBad(playerHand.kind)) {
      return { playerDelta: bet * 2, mult: 2, isReversal: false };
    }
    const m = Math.max(2, playerHand.winMult);
    return { playerDelta: bet * m, mult: m, isReversal: false };
  }

  // Both menashi/shonben -> draw
  if (isBad(dealerHand.kind) && isBad(playerHand.kind)) {
    return { playerDelta: 0, mult: 0, isReversal: false };
  }
  // Player menashi/shonben -> pays dealer's winMult
  if (isBad(playerHand.kind)) {
    return { playerDelta: -bet * dealerHand.winMult, mult: -dealerHand.winMult, isReversal: false };
  }
  // Dealer menashi/shonben -> pays player's winMult
  if (isBad(dealerHand.kind)) {
    return { playerDelta: bet * playerHand.winMult, mult: playerHand.winMult, isReversal: false };
  }

  // Both have valid hands (point / shigoro / arashi / pinzoro)
  if (playerHand.rank > dealerHand.rank) {
    const isReversal = dealerHand.rank >= 106; // Dealer had 6-point, 4-5-6, or Arashi and got beaten!
    return { playerDelta: bet * playerHand.winMult, mult: playerHand.winMult, isReversal };
  }
  if (playerHand.rank < dealerHand.rank) {
    return { playerDelta: -bet * dealerHand.winMult, mult: -dealerHand.winMult, isReversal: false };
  }
  return { playerDelta: 0, mult: 0, isReversal: false };
}

/** Check if release angle (0..360) hits the 5% (18°) red out-of-bowl danger arc */
export function isChargeInDangerZone(
  angleDeg: number,
  dangerStartDeg: number,
  spanDeg = DICE_DANGER_SPAN_DEG
): boolean {
  const norm = ((angleDeg % 360) + 360) % 360;
  const start = ((dangerStartDeg % 360) + 360) % 360;
  const diff = ((norm - start) % 360 + 360) % 360;
  return diff >= 0 && diff <= spanDeg;
}

export interface DiceVoiceCallout {
  key: string;
  clipKey: string;
  text: string;
  rate: number;
  pitch: number;
}

/** 19+ distinct studio-recorded Chinese voice callouts tailored to each hand & emotional tone */
export function getDiceVoiceCallout(
  hand: DiceHandResult,
  opts?: { isFinalMiss?: boolean; isOhtsukiSkill?: boolean; isReversal?: boolean }
): DiceVoiceCallout {
  if (opts?.isOhtsukiSkill) {
    return { key: 'ohtsuki_456', clipKey: 'dice_ohtsuki_456', text: '呵呵，四五六骰子！', rate: 1.05, pitch: 0.92 };
  }
  switch (hand.kind) {
    case 'pinzoro':
      return { key: 'pinzoro', clipKey: 'dice_pinzoro', text: '三连一！五倍绝杀！', rate: 1.14, pitch: 1.18 };
    case 'arashi': {
      const map: Record<number, string> = {
        6: '六豹子！三倍！',
        5: '五豹子！三倍！',
        4: '四豹子！三倍！',
        3: '三豹子！三倍！',
        2: '二豹子！三倍！',
      };
      const pt = hand.point >= 2 && hand.point <= 6 ? hand.point : 6;
      return { key: `arashi_${pt}`, clipKey: `dice_arashi_${pt}`, text: map[pt] || '豹子！三倍！', rate: 1.1, pitch: 1.12 };
    }
    case 'shigoro':
      return { key: 'shigoro', clipKey: 'dice_shigoro', text: '四五六！两倍！', rate: 1.1, pitch: 1.1 };
    case 'point': {
      const map: Record<number, { text: string; rate: number; pitch: number }> = {
        6: { text: '六点！压顶！', rate: 1.08, pitch: 1.08 },
        5: { text: '五点！稳了！', rate: 1.04, pitch: 1.03 },
        4: { text: '四点。', rate: 1.02, pitch: 1.0 },
        3: { text: '三点。', rate: 1.0, pitch: 0.98 },
        2: { text: '两点……有点悬。', rate: 0.96, pitch: 0.92 },
        1: { text: '一点……完了！', rate: 0.88, pitch: 0.82 },
      };
      const pt = hand.point >= 1 && hand.point <= 6 ? hand.point : 4;
      const entry = map[pt] || { text: `${pt}点`, rate: 1, pitch: 1 };
      return { key: `point_${pt}`, clipKey: `dice_point_${pt}`, ...entry };
    }
    case 'shonben':
      if (opts?.isFinalMiss) {
        return { key: 'shonben_final', clipKey: 'dice_shonben_final', text: '出碗了！犯规判负！', rate: 1.02, pitch: 0.86 };
      }
      return { key: 'shonben_retry', clipKey: 'dice_shonben_retry', text: '出碗了！不算，重扔！', rate: 1.1, pitch: 1.02 };
    case 'hifumi':
      return { key: 'hifumi', clipKey: 'dice_hifumi', text: '一二三！惨赔两倍！', rate: 1.08, pitch: 0.84 };
    case 'menashi':
    default:
      if (opts?.isFinalMiss) {
        return { key: 'menashi_final', clipKey: 'dice_menashi_final', text: '没点，判负！', rate: 0.92, pitch: 0.82 };
      }
      return { key: 'menashi_retry', clipKey: 'dice_menashi_retry', text: '没点，重扔！', rate: 1.12, pitch: 1.02 };
  }
}
