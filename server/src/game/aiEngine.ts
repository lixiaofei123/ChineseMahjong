import {
  ALL_34_TILES,
  AiDifficulty,
  Meld,
  PendingClaimOption,
  TileCode,
  Wind,
  calculateShanten,
  evaluateMcrHand,
  findWaitingTiles,
  getRank,
  getSuit,
  isDragon,
  isHonor,
  isSuitTile,
  isTerminal,
} from '@guobiao/shared';

export interface AiDecisionContext {
  difficulty: AiDifficulty;
  hand: TileCode[];
  melds: Meld[];
  flowers: TileCode[];
  visibleDiscards: TileCode[]; // all discards on table across all players
  opponentMeldCounts: number[];
  prevalentWind: Wind;
  seatWind: Wind;
  minFan: number;
}

/** Count how many copies of each tile are still unseen (max 4 - visible - self) */
function buildRemainingMap(hand: TileCode[], melds: Meld[], visibleDiscards: TileCode[]): Map<TileCode, number> {
  const map = new Map<TileCode, number>();
  for (const t of ALL_34_TILES) map.set(t, 4);
  for (const t of hand) map.set(t, Math.max(0, (map.get(t) || 0) - 1));
  for (const m of melds) {
    for (const t of m.tiles) map.set(t, Math.max(0, (map.get(t) || 0) - 1));
  }
  for (const t of visibleDiscards) map.set(t, Math.max(0, (map.get(t) || 0) - 1));
  return map;
}

/** Estimate how strongly a hand aligns with 8+ fan MCR routes (flush, all-pungs, honors, simples) */
function estimateFanPotential(hand: TileCode[], melds: Meld[]): number {
  const all = [...hand, ...melds.flatMap((m) => m.tiles)];
  const suitCounts: Record<string, number> = { W: 0, T: 0, B: 0 };
  let honorCount = 0;
  let pairOrTripletCount = 0;
  let simpleCount = 0;
  const freq = new Map<TileCode, number>();

  for (const t of all) {
    freq.set(t, (freq.get(t) || 0) + 1);
    if (isSuitTile(t)) {
      suitCounts[getSuit(t)]++;
      const r = getRank(t);
      if (r >= 2 && r <= 8) simpleCount++;
    } else if (isHonor(t)) {
      honorCount++;
    }
  }
  for (const c of freq.values()) {
    if (c >= 2) pairOrTripletCount++;
  }

  const maxSuit = Math.max(suitCounts.W, suitCounts.T, suitCounts.B);
  let bonus = 0;
  if (maxSuit >= 9) bonus += 4; // 清一色 / 混一色路线
  if (maxSuit + honorCount >= 11) bonus += 3;
  if (pairOrTripletCount >= 5) bonus += 2.5; // 碰碰和 / 七对路线
  if (simpleCount === all.length) bonus += 1.5; // 断幺路线
  return bonus;
}

/** Choose which tile to discard from a 14-tile (or 14 - melds*3) hand */
export function chooseAiDiscard(ctx: AiDecisionContext): TileCode {
  const { difficulty, hand, melds, visibleDiscards } = ctx;
  if (hand.length === 0) return 'W1';

  const uniqueCandidates = Array.from(new Set(hand));
  if (uniqueCandidates.length === 1) return uniqueCandidates[0];

  // Beginner: mostly shanten-greedy with 25% slight randomness to feel approachable
  if (difficulty === 'beginner') {
    const scored = uniqueCandidates.map((tile) => {
      const nextHand = removeOne(hand, tile);
      const sh = calculateShanten(nextHand, melds);
      const noise = Math.random() * 1.1;
      const keepHonorPenalty = isHonor(tile) ? -0.3 : 0;
      return { tile, score: -sh * 10 + keepHonorPenalty + noise };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].tile;
  }

  const remaining = buildRemainingMap(hand, melds, visibleDiscards);
  const dangerMode =
    difficulty === 'master' &&
    (visibleDiscards.length >= 36 || ctx.opponentMeldCounts.some((c) => c >= 2));

  const scored = uniqueCandidates.map((tile) => {
    const nextHand = removeOne(hand, tile);
    const sh = calculateShanten(nextHand, melds);

    // Calculate Ukeire (effective tile acceptance count) when shanten <= 2
    let ukeire = 0;
    let validMcrTenpaiBonus = 0;

    if (sh === 0) {
      const waits = findWaitingTiles(nextHand, melds);
      for (const w of waits) {
        const rem = remaining.get(w) || 0;
        ukeire += rem;
        // Check if this wait actually reaches >= minFan!
        const evalRes = evaluateMcrHand(
          {
            concealedTiles: [...nextHand, w],
            melds,
            flowers: ctx.flowers,
            winningTile: w,
            isSelfDraw: true,
            prevalentWind: ctx.prevalentWind,
            seatWind: ctx.seatWind,
          },
          ctx.minFan
        );
        if (evalRes.meetsMinFan) {
          validMcrTenpaiBonus += 18 + evalRes.baseFan * 0.4;
        }
      }
    } else if (sh <= 2) {
      // Sample useful draws
      for (const t of ALL_34_TILES) {
        const rem = remaining.get(t) || 0;
        if (rem <= 0) continue;
        // Quick heuristic: only test tiles adjacent/identical to hand tiles
        if (isNearHand(t, nextHand)) {
          if (calculateShanten([...nextHand, t], melds) < sh) {
            ukeire += rem;
          }
        }
      }
    }

    let score = -sh * 25 + ukeire * 1.4 + validMcrTenpaiBonus;

    // Fan potential bonus (intermediate & master pursue 8-fan routes)
    score += estimateFanPotential(nextHand, melds) * (difficulty === 'master' ? 2.2 : 1.4);

    // Master defense: when opponents look dangerous and our own hand is far from tenpai, prefer safe discards (already discarded tiles)
    if (dangerMode && sh >= 2) {
      const discardFreq = visibleDiscards.filter((d) => d === tile).length;
      if (discardFreq >= 2) score += 16; // Safe genbutsu
      else if (discardFreq === 1) score += 8;
      if (isHonor(tile) && discardFreq >= 1) score += 5;
      if (isTerminal(tile)) score += 2;
    }

    // Slight tie-breaker: prefer discarding isolated honors/terminals early
    if (isHonor(tile) && hand.filter((x) => x === tile).length === 1) score += 1.5;
    if (isDragon(tile) && hand.filter((x) => x === tile).length >= 2) score -= 4;

    return { tile, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].tile;
}

/** Choose whether AI should claim (hu / kong / pong / chi / pass) */
export function chooseAiClaim(
  ctx: AiDecisionContext,
  options: PendingClaimOption[]
): PendingClaimOption {
  const passOpt: PendingClaimOption = { type: 'pass' };

  // Always Hu if legal (already verified >= minFan by room engine)
  const huOpt = options.find((o) => o.type === 'hu');
  if (huOpt) return huOpt;

  const currentSh = calculateShanten(ctx.hand, ctx.melds);

  // Beginner: frequently takes pong/kong, occasionally chi
  if (ctx.difficulty === 'beginner') {
    const kong = options.find((o) => o.type === 'kong');
    if (kong && Math.random() < 0.7) return kong;
    const pong = options.find((o) => o.type === 'pong');
    if (pong && Math.random() < 0.65) return pong;
    const chi = options.find((o) => o.type === 'chi');
    if (chi && Math.random() < 0.35) return chi;
    return passOpt;
  }

  // Intermediate & Master: only meld if it improves shanten AND preserves a viable 8-fan path (or wins a dragon/wind pung)
  const kongOpt = options.find((o) => o.type === 'kong');
  if (kongOpt && kongOpt.tiles?.[0]) {
    if (ctx.difficulty === 'intermediate' || isHonor(kongOpt.tiles[0]) || currentSh <= 1) {
      return kongOpt;
    }
  }

  const pongOpt = options.find((o) => o.type === 'pong');
  if (pongOpt && pongOpt.tiles?.[0]) {
    const tile = pongOpt.tiles[0];
    const nextHand = removeOne(removeOne(ctx.hand, tile), tile);
    const nextMelds: Meld[] = [...ctx.melds, { type: 'pong', tiles: [tile, tile, tile] }];
    const nextSh = calculateShanten(nextHand, nextMelds);
    const isValuableHonor = isDragon(tile) || tile === `F${ctx.prevalentWind + 1}` || tile === `F${ctx.seatWind + 1}`;
    if (isValuableHonor || (nextSh < currentSh && estimateFanPotential(nextHand, nextMelds) >= 3.5)) {
      return pongOpt;
    }
  }

  const chiOpts = options.filter((o) => o.type === 'chi' && o.tiles && o.tiles.length === 2);
  if (chiOpts.length > 0 && currentSh <= 2) {
    let bestChi: PendingClaimOption | null = null;
    let bestGain = 0;
    for (const c of chiOpts) {
      let nextHand = removeOne(ctx.hand, c.tiles![0]);
      nextHand = removeOne(nextHand, c.tiles![1]);
      const nextMelds: Meld[] = [...ctx.melds, { type: 'chi', tiles: [c.tiles![0], c.tiles![1], c.tiles![0]] }];
      const nextSh = calculateShanten(nextHand, nextMelds);
      const fanPot = estimateFanPotential(nextHand, nextMelds);
      if (nextSh < currentSh && fanPot >= 4) {
        const gain = (currentSh - nextSh) * 5 + fanPot;
        if (gain > bestGain) {
          bestGain = gain;
          bestChi = c;
        }
      }
    }
    if (bestChi) return bestChi;
  }

  return passOpt;
}

function removeOne(arr: TileCode[], target: TileCode): TileCode[] {
  const idx = arr.indexOf(target);
  if (idx === -1) return [...arr];
  return [...arr.slice(0, idx), ...arr.slice(idx + 1)];
}

function isNearHand(tile: TileCode, hand: TileCode[]): boolean {
  if (hand.includes(tile)) return true;
  if (!isSuitTile(tile)) return false;
  const s = getSuit(tile);
  const r = getRank(tile);
  return hand.some((h) => isSuitTile(h) && getSuit(h) === s && Math.abs(getRank(h) - r) <= 2);
}
