import {
  DRAGON_TILES,
  GREEN_TILES,
  REVERSIBLE_TILES,
  TileCode,
  WIND_TILES,
  Wind,
  getRank,
  getSuit,
  isDragon,
  isHonor,
  isOrphan,
  isSuitTile,
  isTerminal,
  isWind,
} from './tiles';
import { FanItem, Meld } from './protocol';
import { FAN_MAP } from './fanCatalog';
import {
  ConcealedGroup,
  HandDecomposition,
  StandardDecomposition,
  decomposeWinningHand,
  toCountArray,
} from './handAnalyzer';

export interface WinContext {
  concealedTiles: TileCode[]; // Includes winningTile (total + melds*3 === 14)
  melds: Meld[];
  flowers: TileCode[];
  winningTile: TileCode;
  isSelfDraw: boolean;        // 自摸
  isLastTileDraw?: boolean;   // 妙手回春
  isLastTileClaim?: boolean;  // 海底捞月
  isKongBloom?: boolean;      // 杠上开花
  isRobbingKong?: boolean;    // 抢杠和
  isLastVisibleCopy?: boolean; // 和绝张 (3 copies already visible in discards/melds)
  isHeavenlyHand?: boolean;   // 天胡 (88番)
  isEarthlyHand?: boolean;    // 地胡 (88番)
  prevalentWind: Wind;        // 圈风
  seatWind: Wind;             // 门风
}

export interface FanEvaluationResult {
  canWin: boolean;
  meetsMinFan: boolean;
  baseFan: number;            // 不含花牌的番数 (用于 8 番起胡校验)
  flowerFan: number;          // 花牌番数
  totalFan: number;           // baseFan + flowerFan
  fans: FanItem[];
  specialCutIn: string | null;
}

function addFan(map: Map<string, number>, id: string, count = 1): void {
  map.set(id, (map.get(id) || 0) + count);
}

function applyExclusions(rawFans: Map<string, number>): Map<string, number> {
  const result = new Map(rawFans);
  // Apply official MCR exclusion rules iteratively
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, count] of result.entries()) {
      if (count <= 0) continue;
      const def = FAN_MAP[id];
      if (!def) continue;
      for (const ex of def.excludes) {
        if (result.has(ex)) {
          result.delete(ex);
          changed = true;
        }
      }
    }
  }
  return result;
}

function evaluateSpecialForm(
  decomp: Extract<HandDecomposition, { form: 'seven_pairs' | 'thirteen_orphans' | 'honors_and_knitted' }>,
  ctx: WinContext
): Map<string, number> {
  const fans = new Map<string, number>();
  const allTiles = ctx.concealedTiles;

  if (decomp.form === 'thirteen_orphans') {
    addFan(fans, 'thirteen_orphans');
  } else if (decomp.form === 'honors_and_knitted') {
    const honorCount = allTiles.filter(isHonor).length;
    if (honorCount === 7) addFan(fans, 'greater_honors_and_knitted');
    else addFan(fans, 'lesser_honors_and_knitted');
  } else if (decomp.form === 'seven_pairs') {
    // Check 连七对 (Seven Shifted Pairs)
    const suits = new Set(allTiles.map(getSuit));
    let isShifted = false;
    if (suits.size === 1 && isSuitTile(allTiles[0])) {
      const ranks = Array.from(new Set(allTiles.map(getRank))).sort((a, b) => a - b);
      if (ranks.length === 7 && ranks[6] - ranks[0] === 6) {
        isShifted = true;
      }
    }
    if (isShifted) {
      addFan(fans, 'seven_shifted_pairs');
    } else {
      addFan(fans, 'seven_pairs');
      // Four of a kind inside 7 pairs -> 四归一
      const counts = toCountArray(allTiles);
      const hogs = counts.filter((c) => c === 4).length;
      if (hogs > 0) addFan(fans, 'tile_hog', hogs);
    }

    // Suit / honor / value fans that apply to 7 pairs
    checkTileCompositionFans(allTiles, [], fans);
  }

  addContextualFans(ctx, fans, false);
  return applyExclusions(fans);
}

function checkTileCompositionFans(
  allTiles: TileCode[],
  kongs: Meld[],
  fans: Map<string, number>
): void {
  const suitSet = new Set<string>();
  let hasHonors = false;
  let hasWinds = false;
  let hasDragons = false;

  for (const t of allTiles) {
    if (isSuitTile(t)) suitSet.add(getSuit(t));
    if (isHonor(t)) hasHonors = true;
    if (isWind(t)) hasWinds = true;
    if (isDragon(t)) hasDragons = true;
  }

  if (allTiles.every((t) => GREEN_TILES.has(t))) {
    addFan(fans, 'all_green');
  }
  if (allTiles.every((t) => REVERSIBLE_TILES.has(t))) {
    addFan(fans, 'reversible_tiles');
  }
  if (allTiles.every(isHonor)) {
    addFan(fans, 'all_honors');
  } else if (allTiles.every(isTerminal)) {
    addFan(fans, 'all_terminals');
  } else if (allTiles.every(isOrphan)) {
    addFan(fans, 'all_terminals_and_honors');
  }

  if (!hasHonors && suitSet.size === 1) {
    addFan(fans, 'full_flush');
  } else if (hasHonors && suitSet.size === 1) {
    addFan(fans, 'half_flush');
  } else if (suitSet.size === 2) {
    addFan(fans, 'one_voided_suit');
  }

  if (!hasHonors) {
    addFan(fans, 'no_honors');
    const ranks = allTiles.map(getRank);
    if (ranks.every((r) => r >= 2 && r <= 8)) addFan(fans, 'all_simples');
    if (ranks.every((r) => r >= 7)) addFan(fans, 'upper_tiles');
    else if (ranks.every((r) => r >= 6)) addFan(fans, 'upper_four');
    if (ranks.every((r) => r >= 4 && r <= 6)) addFan(fans, 'middle_tiles');
    if (ranks.every((r) => r <= 3)) addFan(fans, 'lower_tiles');
    else if (ranks.every((r) => r <= 4)) addFan(fans, 'lower_four');
  }

  if (suitSet.size === 3 && hasWinds && hasDragons) {
    addFan(fans, 'all_types');
  }

  // Tile Hog (四归一): 4 identical tiles not in a kong
  const kongTiles = new Set(kongs.map((k) => k.tiles[0]));
  const counts = toCountArray(allTiles);
  let hogs = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 4) {
      const code = Object.keys(counts)[i]; // unused
      void code;
      // Check via tile list
    }
  }
  const tileFreq = new Map<TileCode, number>();
  for (const t of allTiles) tileFreq.set(t, (tileFreq.get(t) || 0) + 1);
  for (const [t, c] of tileFreq.entries()) {
    if (c === 4 && !kongTiles.has(t)) hogs++;
  }
  if (hogs > 0) addFan(fans, 'tile_hog', hogs);
}

function addContextualFans(
  ctx: WinContext,
  fans: Map<string, number>,
  isStandardAllMelded: boolean
): void {
  const hasOpenMeld = ctx.melds.some((m) => m.type !== 'kong_concealed');

  if (ctx.isHeavenlyHand) {
    addFan(fans, 'heavenly_hand');
  } else if (ctx.isEarthlyHand) {
    addFan(fans, 'earthly_hand');
  }
  if (ctx.isLastTileDraw) {
    addFan(fans, 'last_tile_draw');
  } else if (ctx.isLastTileClaim) {
    addFan(fans, 'last_tile_claim');
  }
  if (ctx.isKongBloom) {
    addFan(fans, 'out_with_replacement');
  }
  if (ctx.isRobbingKong) {
    addFan(fans, 'robbing_the_kong');
  }
  if (ctx.isLastVisibleCopy && !ctx.isRobbingKong) {
    addFan(fans, 'last_tile');
  }

  if (!hasOpenMeld) {
    if (ctx.isSelfDraw) {
      addFan(fans, 'fully_concealed');
    } else {
      addFan(fans, 'concealed_hand');
    }
  } else {
    if (ctx.isSelfDraw) {
      addFan(fans, 'self_drawn');
    } else if (isStandardAllMelded) {
      addFan(fans, 'melded_hand');
    }
  }
}

function evaluateStandardForm(
  decomp: StandardDecomposition,
  ctx: WinContext
): Map<string, number> {
  const fans = new Map<string, number>();
  const { groups, pair, knitted } = decomp;
  const allTiles: TileCode[] = [...ctx.concealedTiles];
  for (const m of ctx.melds) {
    allTiles.push(m.tiles[0], m.tiles[1], m.tiles[2]);
  }

  const kongs = ctx.melds.filter(
    (m) => m.type === 'kong_exposed' || m.type === 'kong_concealed' || m.type === 'kong_added'
  );
  const concealedKongs = ctx.melds.filter((m) => m.type === 'kong_concealed');
  const meldedKongs = ctx.melds.filter(
    (m) => m.type === 'kong_exposed' || m.type === 'kong_added'
  );

  // Tile composition fans
  checkTileCompositionFans(allTiles, kongs, fans);

  // Check 九莲宝灯 (Nine Gates): concealed, single suit, 1112345678999 + 1 extra
  if (ctx.melds.length === 0 && isSuitTile(allTiles[0])) {
    const suit = getSuit(allTiles[0]);
    if (allTiles.every((t) => getSuit(t) === suit)) {
      const rankCounts = new Array(10).fill(0);
      for (const t of allTiles) rankCounts[getRank(t)]++;
      const req = [0, 3, 1, 1, 1, 1, 1, 1, 1, 3];
      let ok = true;
      for (let r = 1; r <= 9; r++) {
        if (rankCounts[r] < req[r]) {
          ok = false;
          break;
        }
      }
      if (ok) addFan(fans, 'nine_gates');
    }
  }

  // Kong fans
  if (kongs.length === 4) {
    addFan(fans, 'four_kongs');
  } else if (kongs.length === 3) {
    addFan(fans, 'three_kongs');
  } else if (kongs.length === 2) {
    if (concealedKongs.length === 2) addFan(fans, 'two_concealed_kongs');
    else addFan(fans, 'two_melded_kongs');
  } else if (kongs.length === 1) {
    if (concealedKongs.length === 1) addFan(fans, 'concealed_kong');
    else addFan(fans, 'melded_kong');
  }

  const pungs = groups.filter((g) => g.kind === 'pung');
  const chows = knitted ? groups.slice(0, 1).filter((g) => g.kind === 'chow') : groups.filter((g) => g.kind === 'chow');

  if (knitted) {
    addFan(fans, 'knitted_straight');
  }

  // Pung / Wind / Dragon fans
  const windPungs = pungs.filter((g) => isWind(g.tiles[0]));
  const dragonPungs = pungs.filter((g) => isDragon(g.tiles[0]));

  if (windPungs.length === 4) {
    addFan(fans, 'big_four_winds');
  } else if (windPungs.length === 3 && isWind(pair)) {
    addFan(fans, 'little_four_winds');
  } else if (windPungs.length === 3) {
    addFan(fans, 'big_three_winds');
  }

  if (dragonPungs.length === 3) {
    addFan(fans, 'big_three_dragons');
  } else if (dragonPungs.length === 2 && isDragon(pair)) {
    addFan(fans, 'little_three_dragons');
  } else if (dragonPungs.length === 2) {
    addFan(fans, 'two_dragon_pungs');
  } else if (dragonPungs.length === 1) {
    addFan(fans, 'dragon_pung');
  }

  const prevalentWindTile = WIND_TILES[ctx.prevalentWind];
  const seatWindTile = WIND_TILES[ctx.seatWind];
  let yaojiuPungs = 0;
  for (const p of pungs) {
    const t = p.tiles[0];
    if (t === prevalentWindTile) addFan(fans, 'prevalent_wind');
    if (t === seatWindTile) addFan(fans, 'seat_wind');
    if (isTerminal(t) || (isWind(t) && t !== prevalentWindTile && t !== seatWindTile)) {
      yaojiuPungs++;
    }
  }
  if (yaojiuPungs > 0) addFan(fans, 'pung_of_terminals_or_honors', yaojiuPungs);

  // Concealed pungs (暗刻): if winning tile completes a concealed pung by discard, that pung is melded
  let concealedPungCount = 0;
  let usedWinForOpenPung = false;
  for (const p of pungs) {
    if (!p.concealed) continue;
    if (!ctx.isSelfDraw && !usedWinForOpenPung && p.tiles[0] === ctx.winningTile) {
      // Only treat as melded if pair isn't the winning tile and no chow uses it
      const pairIsWin = pair === ctx.winningTile;
      if (!pairIsWin) {
        usedWinForOpenPung = true;
        continue;
      }
    }
    concealedPungCount++;
  }
  if (concealedPungCount === 4) addFan(fans, 'four_concealed_pungs');
  else if (concealedPungCount === 3) addFan(fans, 'three_concealed_pungs');
  else if (concealedPungCount === 2) addFan(fans, 'two_concealed_pungs');

  // All Pungs / All Even Pungs
  if (pungs.length === 4) {
    addFan(fans, 'all_pungs');
    if (
      allTiles.every((t) => isSuitTile(t) && getRank(t) % 2 === 0)
    ) {
      addFan(fans, 'all_even_pungs');
    }
  }

  // Shifted / Same Pungs
  const suitPungs = pungs.filter((g) => isSuitTile(g.tiles[0]));
  analyzeSuitPungs(suitPungs, fans);

  // All Chows (平和)
  if (chows.length === 4 && !knitted && isSuitTile(pair)) {
    addFan(fans, 'all_chows');
  }

  // Outside Hand (全带幺) & All Five (全带五)
  if (!knitted) {
    const allHaveOrphan =
      isOrphan(pair) && groups.every((g) => g.tiles.some(isOrphan));
    if (allHaveOrphan) addFan(fans, 'outside_hand');

    const allHaveFive =
      isSuitTile(pair) &&
      getRank(pair) === 5 &&
      groups.every((g) => g.tiles.some((t) => isSuitTile(t) && getRank(t) === 5));
    if (allHaveFive) addFan(fans, 'all_five');
  }

  // Chow combinations (清龙, 花龙, 三色双龙会, 一色双龙会, 一色四同顺/三同顺/四步高/三步高/三色三同顺/三色三步高/一般高/喜相逢/连六/老少副)
  if (chows.length >= 2) {
    analyzeChows(chows, pair, fans);
  }

  // Wait-type fans: 单钓将, 边张, 嵌张 (only if strictly waiting on 1 tile type in this decomposition)
  checkWaitFans(decomp, ctx, fans);

  const isAllMelded = ctx.melds.length === 4 && ctx.melds.every((m) => m.type !== 'kong_concealed');
  addContextualFans(ctx, fans, isAllMelded);

  const reduced = applyExclusions(fans);

  // 无番和 (Chicken Hand): 8 fan if NO other non-flower fan scored
  let nonFlowerPoints = 0;
  for (const [id, c] of reduced.entries()) {
    if (id !== 'flower_tiles') {
      nonFlowerPoints += (FAN_MAP[id]?.points || 0) * c;
    }
  }
  if (nonFlowerPoints === 0) {
    addFan(reduced, 'chicken_hand');
  }

  return reduced;
}

function analyzeSuitPungs(suitPungs: ConcealedGroup[], fans: Map<string, number>): void {
  if (suitPungs.length < 2) return;
  const bySuit = new Map<string, number[]>();
  const byRank = new Map<number, Set<string>>();

  for (const p of suitPungs) {
    const s = getSuit(p.tiles[0]);
    const r = getRank(p.tiles[0]);
    if (!bySuit.has(s)) bySuit.set(s, []);
    bySuit.get(s)!.push(r);
    if (!byRank.has(r)) byRank.set(r, new Set());
    byRank.get(r)!.add(s);
  }

  // Same-suit shifted pungs (一色四节高 / 一色三节高)
  for (const ranks of bySuit.values()) {
    const sorted = [...ranks].sort((a, b) => a - b);
    if (
      sorted.length === 4 &&
      sorted[1] === sorted[0] + 1 &&
      sorted[2] === sorted[1] + 1 &&
      sorted[3] === sorted[2] + 1
    ) {
      addFan(fans, 'four_pure_shifted_pungs');
    } else if (sorted.length >= 3) {
      for (let i = 0; i <= sorted.length - 3; i++) {
        if (sorted[i + 1] === sorted[i] + 1 && sorted[i + 2] === sorted[i + 1] + 1) {
          addFan(fans, 'pure_shifted_pungs');
          break;
        }
      }
    }
  }

  // Cross-suit same-rank pungs (三同刻 / 双同刻)
  let doublePungCount = 0;
  for (const suits of byRank.values()) {
    if (suits.size === 3) addFan(fans, 'triple_pung');
    else if (suits.size === 2) doublePungCount++;
  }
  if (doublePungCount > 0) addFan(fans, 'double_pung', doublePungCount);

  // Mixed shifted pungs (三色三节高)
  const suitsList: ('W' | 'T' | 'B')[] = ['W', 'T', 'B'];
  outer: for (let r = 1; r <= 7; r++) {
    for (const s1 of suitsList) {
      for (const s2 of suitsList) {
        if (s2 === s1) continue;
        for (const s3 of suitsList) {
          if (s3 === s1 || s3 === s2) continue;
          if (
            byRank.get(r)?.has(s1) &&
            byRank.get(r + 1)?.has(s2) &&
            byRank.get(r + 2)?.has(s3)
          ) {
            addFan(fans, 'mixed_shifted_pungs');
            break outer;
          }
        }
      }
    }
  }
}

function analyzeChows(
  chows: ConcealedGroup[],
  pair: TileCode,
  fans: Map<string, number>
): void {
  const items = chows.map((c) => ({
    suit: getSuit(c.tiles[0]) as 'W' | 'T' | 'B',
    start: getRank(c.tiles[0]),
  }));

  const bySuit = new Map<string, number[]>();
  for (const it of items) {
    if (!bySuit.has(it.suit)) bySuit.set(it.suit, []);
    bySuit.get(it.suit)!.push(it.start);
  }

  // 一色双龙会 (Pure Terminal Chows)
  if (chows.length === 4 && bySuit.size === 1 && isSuitTile(pair) && getRank(pair) === 5) {
    const suit = items[0].suit;
    if (getSuit(pair) === suit) {
      const sorted = [...bySuit.get(suit)!].sort((a, b) => a - b);
      if (sorted.join(',') === '1,1,7,7') {
        addFan(fans, 'pure_terminal_chows');
        return;
      }
    }
  }

  // 三色双龙会 (Three-Suited Terminal Chows)
  if (chows.length === 4 && bySuit.size === 2 && isSuitTile(pair) && getRank(pair) === 5) {
    const pairSuit = getSuit(pair);
    if (!bySuit.has(pairSuit)) {
      const vals = Array.from(bySuit.values()).map((arr) => [...arr].sort((a, b) => a - b).join(','));
      if (vals[0] === '1,7' && vals[1] === '1,7') {
        addFan(fans, 'three_suited_terminal_chows');
        return;
      }
    }
  }

  // Same-suit chow patterns
  let foundQuadOrTriple = false;
  let foundFourShifted = false;
  for (const starts of bySuit.values()) {
    const freq = new Map<number, number>();
    for (const st of starts) freq.set(st, (freq.get(st) || 0) + 1);
    for (const cnt of freq.values()) {
      if (cnt === 4) {
        addFan(fans, 'quadruple_chow');
        foundQuadOrTriple = true;
      } else if (cnt === 3) {
        addFan(fans, 'pure_triple_chow');
        foundQuadOrTriple = true;
      } else if (cnt === 2) {
        addFan(fans, 'pure_double_chow');
      }
    }

    const sorted = [...starts].sort((a, b) => a - b);
    // 清龙 (1, 4, 7)
    if (sorted.includes(1) && sorted.includes(4) && sorted.includes(7)) {
      addFan(fans, 'pure_straight');
    }

    // 一色四步高 (step 1 or step 2)
    if (sorted.length === 4) {
      const d1 = sorted[1] - sorted[0];
      const d2 = sorted[2] - sorted[1];
      const d3 = sorted[3] - sorted[2];
      if ((d1 === 1 && d2 === 1 && d3 === 1) || (d1 === 2 && d2 === 2 && d3 === 2)) {
        addFan(fans, 'four_pure_shifted_chows');
        foundFourShifted = true;
      }
    }

    // 一色三步高 (step 1 or step 2)
    if (!foundFourShifted && sorted.length >= 3) {
      const uniq = Array.from(new Set(sorted));
      let has3Shifted = false;
      for (let i = 0; i < uniq.length; i++) {
        for (let j = i + 1; j < uniq.length; j++) {
          for (let k = j + 1; k < uniq.length; k++) {
            const d1 = uniq[j] - uniq[i];
            const d2 = uniq[k] - uniq[j];
            if ((d1 === 1 && d2 === 1) || (d1 === 2 && d2 === 2)) {
              has3Shifted = true;
            }
          }
        }
      }
      if (has3Shifted) addFan(fans, 'pure_shifted_chows');
    }

    // 连六 & 老少副 (when not covered by higher patterns)
    if (!foundQuadOrTriple && !foundFourShifted) {
      const used = new Array(sorted.length).fill(false);
      for (let i = 0; i < sorted.length; i++) {
        if (used[i]) continue;
        for (let j = i + 1; j < sorted.length; j++) {
          if (used[j]) continue;
          if (sorted[j] - sorted[i] === 3) {
            addFan(fans, 'short_straight');
            used[i] = used[j] = true;
            break;
          } else if (sorted[i] === 1 && sorted[j] === 7) {
            addFan(fans, 'two_terminal_chows');
            used[i] = used[j] = true;
            break;
          }
        }
      }
    }
  }

  // Cross-suit chow patterns: 花龙, 三色三同顺, 三色三步高, 喜相逢
  const suitsList: ('W' | 'T' | 'B')[] = ['W', 'T', 'B'];
  if (bySuit.size === 3) {
    // 花龙 (1, 4, 7 across 3 suits)
    outerMixedStraight: for (const s1 of suitsList) {
      for (const s2 of suitsList) {
        if (s2 === s1) continue;
        for (const s3 of suitsList) {
          if (s3 === s1 || s3 === s2) continue;
          if (
            bySuit.get(s1)?.includes(1) &&
            bySuit.get(s2)?.includes(4) &&
            bySuit.get(s3)?.includes(7)
          ) {
            addFan(fans, 'mixed_straight');
            break outerMixedStraight;
          }
        }
      }
    }

    // 三色三同顺
    for (let st = 1; st <= 7; st++) {
      if (
        bySuit.get('W')?.includes(st) &&
        bySuit.get('T')?.includes(st) &&
        bySuit.get('B')?.includes(st)
      ) {
        addFan(fans, 'mixed_triple_chow');
        break;
      }
    }

    // 三色三步高
    outerMixedShift: for (let st = 1; st <= 5; st++) {
      for (const s1 of suitsList) {
        for (const s2 of suitsList) {
          if (s2 === s1) continue;
          for (const s3 of suitsList) {
            if (s3 === s1 || s3 === s2) continue;
            if (
              bySuit.get(s1)?.includes(st) &&
              bySuit.get(s2)?.includes(st + 1) &&
              bySuit.get(s3)?.includes(st + 2)
            ) {
              addFan(fans, 'mixed_shifted_chows');
              break outerMixedShift;
            }
          }
        }
      }
    }
  }

  // 喜相逢 (Mixed Double Chow)
  const usedMixed = new Array(items.length).fill(false);
  for (let i = 0; i < items.length; i++) {
    if (usedMixed[i]) continue;
    for (let j = i + 1; j < items.length; j++) {
      if (usedMixed[j]) continue;
      if (items[i].suit !== items[j].suit && items[i].start === items[j].start) {
        addFan(fans, 'mixed_double_chow');
        usedMixed[i] = usedMixed[j] = true;
        break;
      }
    }
  }
}

function checkWaitFans(
  decomp: StandardDecomposition,
  ctx: WinContext,
  fans: Map<string, number>
): void {
  const win = ctx.winningTile;
  if (decomp.pair === win) {
    addFan(fans, 'single_wait');
    return;
  }
  for (const g of decomp.groups) {
    if (!g.concealed || g.kind !== 'chow') continue;
    if (!g.tiles.includes(win)) continue;
    const r0 = getRank(g.tiles[0]);
    const rw = getRank(win);
    if (rw === r0 + 1) {
      addFan(fans, 'closed_wait');
      return;
    }
    if ((r0 === 1 && rw === 3) || (r0 === 7 && rw === 7)) {
      addFan(fans, 'edge_wait');
      return;
    }
  }
}

/**
 * Evaluate a winning hand according to Chinese Official Mahjong (国标麻将 MCR) rules.
 * Evaluates all valid decompositions and picks the highest-scoring one (就高不就低).
 */
export function evaluateMcrHand(ctx: WinContext, minFan = 8): FanEvaluationResult {
  const decompositions = decomposeWinningHand(ctx.concealedTiles, ctx.melds);
  if (decompositions.length === 0) {
    return {
      canWin: false,
      meetsMinFan: false,
      baseFan: 0,
      flowerFan: 0,
      totalFan: 0,
      fans: [],
      specialCutIn: null,
    };
  }

  let bestMap: Map<string, number> | null = null;
  let bestBasePoints = -1;

  for (const decomp of decompositions) {
    const fanMap =
      decomp.form === 'standard'
        ? evaluateStandardForm(decomp, ctx)
        : evaluateSpecialForm(decomp, ctx);

    let pts = 0;
    for (const [id, c] of fanMap.entries()) {
      pts += (FAN_MAP[id]?.points || 0) * c;
    }
    if (pts > bestBasePoints) {
      bestBasePoints = pts;
      bestMap = fanMap;
    }
  }

  const finalMap = bestMap || new Map<string, number>();
  const flowerCount = ctx.flowers.length;
  const fanItems: FanItem[] = [];

  for (const [id, count] of finalMap.entries()) {
    const def = FAN_MAP[id];
    if (!def || count <= 0) continue;
    fanItems.push({ id, name: def.name, points: def.points, count });
  }
  // Sort highest points first
  fanItems.sort((a, b) => b.points - a.points);

  if (flowerCount > 0) {
    fanItems.push({
      id: 'flower_tiles',
      name: '花牌',
      points: 1,
      count: flowerCount,
    });
  }

  // Detect highest-priority special Cut-in
  let specialCutIn: string | null = null;
  for (const item of fanItems) {
    const def = FAN_MAP[item.id];
    if (def?.isSpecialCutIn) {
      specialCutIn = def.alias ? `${def.name} (${def.alias})` : def.name;
      break;
    }
  }

  const meetsMinFan = bestBasePoints >= minFan;
  return {
    canWin: true,
    meetsMinFan,
    baseFan: bestBasePoints,
    flowerFan: flowerCount,
    totalFan: bestBasePoints + flowerCount,
    fans: fanItems,
    specialCutIn,
  };
}
