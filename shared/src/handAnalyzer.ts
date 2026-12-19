import {
  ALL_34_TILES,
  IDX_TO_TILE,
  ORPHAN_TILES,
  TILE_TO_IDX,
  TileCode,
  getRank,
  getSuit,
  isHonor,
  isSuitTile,
} from './tiles';
import { Meld } from './protocol';

export interface ConcealedGroup {
  kind: 'chow' | 'pung';
  tiles: [TileCode, TileCode, TileCode];
  concealed: boolean;
}

export interface StandardDecomposition {
  form: 'standard';
  groups: ConcealedGroup[]; // 4 total (including melds mapped to ConcealedGroup)
  pair: TileCode;
  knitted?: boolean; // true if 3 groups form a knitted straight
}

export interface SpecialDecomposition {
  form: 'seven_pairs' | 'thirteen_orphans' | 'honors_and_knitted';
  tiles: TileCode[];
  knittedSuitOrder?: ['W' | 'T' | 'B', 'W' | 'T' | 'B', 'W' | 'T' | 'B'];
}

export type HandDecomposition = StandardDecomposition | SpecialDecomposition;

export function toCountArray(tiles: TileCode[]): number[] {
  const counts = new Array<number>(34).fill(0);
  for (const t of tiles) {
    const idx = TILE_TO_IDX[t];
    if (idx !== undefined) counts[idx]++;
  }
  return counts;
}

/** Check Thirteen Orphans (十三幺 / 国士无双): 14 tiles, 0 melds */
export function isThirteenOrphans(tiles: TileCode[], melds: Meld[]): boolean {
  if (melds.length > 0 || tiles.length !== 14) return false;
  const counts = new Map<TileCode, number>();
  for (const t of tiles) {
    if (!ORPHAN_TILES.has(t)) return false;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  if (counts.size !== 13) return false;
  let pairs = 0;
  for (const c of counts.values()) {
    if (c === 2) pairs++;
    else if (c !== 1) return false;
  }
  return pairs === 1;
}

/** Check Seven Pairs (七对): 14 tiles, 0 melds (in MCR 4 of a kind counts as 2 pairs) */
export function isSevenPairs(tiles: TileCode[], melds: Meld[]): boolean {
  if (melds.length > 0 || tiles.length !== 14) return false;
  const counts = toCountArray(tiles);
  let pairs = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 2) pairs += 1;
    else if (counts[i] === 4) pairs += 2;
    else if (counts[i] !== 0) return false;
  }
  return pairs === 7;
}

const SUIT_PERMS: ['W' | 'T' | 'B', 'W' | 'T' | 'B', 'W' | 'T' | 'B'][] = [
  ['W', 'T', 'B'],
  ['W', 'B', 'T'],
  ['T', 'W', 'B'],
  ['T', 'B', 'W'],
  ['B', 'W', 'T'],
  ['B', 'T', 'W'],
];

/** Check Honors & Knitted Tiles (全不靠 / 七星不靠): 14 distinct tiles, 0 melds */
export function checkHonorsAndKnitted(
  tiles: TileCode[],
  melds: Meld[]
): ['W' | 'T' | 'B', 'W' | 'T' | 'B', 'W' | 'T' | 'B'] | null {
  if (melds.length > 0 || tiles.length !== 14) return null;
  const set = new Set(tiles);
  if (set.size !== 14) return null; // all 14 must be unique

  for (const [s147, s258, s369] of SUIT_PERMS) {
    let ok = true;
    for (const t of tiles) {
      if (isHonor(t)) continue;
      const s = getSuit(t);
      const r = getRank(t);
      if (s === s147 && (r === 1 || r === 4 || r === 7)) continue;
      if (s === s258 && (r === 2 || r === 5 || r === 8)) continue;
      if (s === s369 && (r === 3 || r === 6 || r === 9)) continue;
      ok = false;
      break;
    }
    if (ok) return [s147, s258, s369];
  }
  return null;
}

/** Check Knitted Straight (组合龙) + 1 meld + 1 pair */
function findKnittedStraightDecompositions(
  concealedTiles: TileCode[],
  melds: Meld[]
): StandardDecomposition[] {
  if (melds.length > 1) return [];
  const counts = toCountArray(concealedTiles);
  const results: StandardDecomposition[] = [];

  for (const [s147, s258, s369] of SUIT_PERMS) {
    const req: TileCode[] = [
      `${s147}1` as TileCode, `${s147}4` as TileCode, `${s147}7` as TileCode,
      `${s258}2` as TileCode, `${s258}5` as TileCode, `${s258}8` as TileCode,
      `${s369}3` as TileCode, `${s369}6` as TileCode, `${s369}9` as TileCode,
    ];
    let hasAll = true;
    for (const r of req) {
      if (counts[TILE_TO_IDX[r]] < 1) {
        hasAll = false;
        break;
      }
    }
    if (!hasAll) continue;

    const rem = [...counts];
    for (const r of req) rem[TILE_TO_IDX[r]]--;

    const meldGroups: ConcealedGroup[] = melds.map((m) => ({
      kind: m.type === 'chi' ? 'chow' : 'pung',
      tiles: [m.tiles[0], m.tiles[1], m.tiles[2]],
      concealed: m.type === 'kong_concealed',
    }));

    // Remaining tiles must form (1 - melds.length) groups + 1 pair
    const neededGroups = 1 - melds.length;
    for (let pairIdx = 0; pairIdx < 34; pairIdx++) {
      if (rem[pairIdx] < 2) continue;
      rem[pairIdx] -= 2;
      const found: ConcealedGroup[][] = [];
      extractGroups(rem, neededGroups, 0, [], found);
      for (const gs of found) {
        const knittedGroups: ConcealedGroup[] = [
          { kind: 'chow', tiles: [req[0], req[1], req[2]], concealed: true },
          { kind: 'chow', tiles: [req[3], req[4], req[5]], concealed: true },
          { kind: 'chow', tiles: [req[6], req[7], req[8]], concealed: true },
        ];
        results.push({
          form: 'standard',
          groups: [...meldGroups, ...gs, ...knittedGroups],
          pair: IDX_TO_TILE[pairIdx],
          knitted: true,
        });
      }
      rem[pairIdx] += 2;
    }
  }
  return results;
}

function extractGroups(
  counts: number[],
  needed: number,
  startIdx: number,
  current: ConcealedGroup[],
  results: ConcealedGroup[][]
): void {
  if (needed === 0) {
    results.push([...current]);
    return;
  }
  let idx = startIdx;
  while (idx < 34 && counts[idx] === 0) idx++;
  if (idx >= 34) return;

  // Try pung
  if (counts[idx] >= 3) {
    counts[idx] -= 3;
    const t = IDX_TO_TILE[idx];
    current.push({ kind: 'pung', tiles: [t, t, t], concealed: true });
    extractGroups(counts, needed - 1, idx, current, results);
    current.pop();
    counts[idx] += 3;
  }

  // Try chow (suited tiles only, rank 1..7)
  if (idx < 27 && idx % 9 <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
    counts[idx]--;
    counts[idx + 1]--;
    counts[idx + 2]--;
    current.push({
      kind: 'chow',
      tiles: [IDX_TO_TILE[idx], IDX_TO_TILE[idx + 1], IDX_TO_TILE[idx + 2]],
      concealed: true,
    });
    extractGroups(counts, needed - 1, idx, current, results);
    current.pop();
    counts[idx]++;
    counts[idx + 1]++;
    counts[idx + 2]++;
  }
}

/**
 * Find ALL valid winning decompositions of a 14-tile hand (concealedTiles + melds).
 * Note: concealedTiles includes the winning tile; melds length is 0..4; concealedTiles.length === 14 - melds.length * 3.
 */
export function decomposeWinningHand(
  concealedTiles: TileCode[],
  melds: Meld[]
): HandDecomposition[] {
  if (concealedTiles.length + melds.length * 3 !== 14) return [];
  const results: HandDecomposition[] = [];

  if (isThirteenOrphans(concealedTiles, melds)) {
    results.push({ form: 'thirteen_orphans', tiles: [...concealedTiles] });
  }
  if (isSevenPairs(concealedTiles, melds)) {
    results.push({ form: 'seven_pairs', tiles: [...concealedTiles] });
  }
  const hk = checkHonorsAndKnitted(concealedTiles, melds);
  if (hk) {
    results.push({
      form: 'honors_and_knitted',
      tiles: [...concealedTiles],
      knittedSuitOrder: hk,
    });
  }

  // Standard 4 melds + 1 pair
  const counts = toCountArray(concealedTiles);
  const meldGroups: ConcealedGroup[] = melds.map((m) => ({
    kind: m.type === 'chi' ? 'chow' : 'pung',
    tiles: [m.tiles[0], m.tiles[1], m.tiles[2]],
    concealed: m.type === 'kong_concealed',
  }));
  const needed = 4 - melds.length;

  for (let pairIdx = 0; pairIdx < 34; pairIdx++) {
    if (counts[pairIdx] < 2) continue;
    counts[pairIdx] -= 2;
    const found: ConcealedGroup[][] = [];
    extractGroups(counts, needed, 0, [], found);
    for (const gs of found) {
      results.push({
        form: 'standard',
        groups: [...meldGroups, ...gs],
        pair: IDX_TO_TILE[pairIdx],
      });
    }
    counts[pairIdx] += 2;
  }

  // Knitted straight + 1 group + 1 pair
  const knittedRes = findKnittedStraightDecompositions(concealedTiles, melds);
  results.push(...knittedRes);

  return results;
}

/** Fast check if 14 tiles + melds form ANY valid mahjong winning shape */
export function isWinningShape(concealedTiles: TileCode[], melds: Meld[]): boolean {
  return decomposeWinningHand(concealedTiles, melds).length > 0;
}

/**
 * Compute Shanten number (向听数) for a 13-tile (or 13 - melds*3) hand.
 * -1 = already winning (14 tiles), 0 = tenpai (听牌), 1 = 1-shanten, etc.
 */
export function calculateShanten(concealedTiles: TileCode[], melds: Meld[]): number {
  const counts = toCountArray(concealedTiles);
  const fixedMelds = melds.length;
  let best = standardShanten(counts, fixedMelds);

  if (fixedMelds === 0) {
    // Seven pairs shanten
    let pairs = 0;
    let unique = 0;
    for (let i = 0; i < 34; i++) {
      if (counts[i] > 0) unique++;
      if (counts[i] >= 2) pairs++;
    }
    const spShanten = 6 - pairs + Math.max(0, 7 - unique);
    if (spShanten < best) best = spShanten;

    // Thirteen orphans shanten
    let orphanTypes = 0;
    let hasOrphanPair = false;
    for (const t of ORPHAN_TILES) {
      const c = counts[TILE_TO_IDX[t]];
      if (c >= 1) orphanTypes++;
      if (c >= 2) hasOrphanPair = true;
    }
    const toShanten = 13 - orphanTypes - (hasOrphanPair ? 1 : 0);
    if (toShanten < best) best = toShanten;
  }
  return best;
}

function standardShanten(counts: number[], fixedMelds: number): number {
  let minShanten = 8 - fixedMelds * 2;
  const maxGroups = 4 - fixedMelds;

  function dfs(idx: number, melds: number, taatsu: number, hasPair: boolean): void {
    const clampedTaatsu = Math.min(taatsu, maxGroups - melds);
    const sh = 8 - (melds + fixedMelds) * 2 - clampedTaatsu - (hasPair ? 1 : 0);
    if (sh < minShanten) minShanten = sh;
    if (minShanten <= -1) return;

    while (idx < 34 && counts[idx] === 0) idx++;
    if (idx >= 34) return;

    // 1. Complete pung
    if (counts[idx] >= 3) {
      counts[idx] -= 3;
      dfs(idx, melds + 1, taatsu, hasPair);
      counts[idx] += 3;
    }
    // 2. Complete chow
    if (idx < 27 && idx % 9 <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
      counts[idx]--;
      counts[idx + 1]--;
      counts[idx + 2]--;
      dfs(idx, melds + 1, taatsu, hasPair);
      counts[idx]++;
      counts[idx + 1]++;
      counts[idx + 2]++;
    }
    // 3. Pair (as head or taatsu)
    if (counts[idx] >= 2) {
      counts[idx] -= 2;
      if (!hasPair) dfs(idx, melds, taatsu, true);
      if (melds + taatsu < maxGroups) dfs(idx, melds, taatsu + 1, hasPair);
      counts[idx] += 2;
    }
    // 4. Proto-chow (adjacent or kanchan)
    if (idx < 27 && melds + taatsu < maxGroups) {
      const r = idx % 9;
      if (r <= 7 && counts[idx + 1] > 0) {
        counts[idx]--;
        counts[idx + 1]--;
        dfs(idx, melds, taatsu + 1, hasPair);
        counts[idx]++;
        counts[idx + 1]++;
      }
      if (r <= 6 && counts[idx + 2] > 0) {
        counts[idx]--;
        counts[idx + 2]--;
        dfs(idx, melds, taatsu + 1, hasPair);
        counts[idx]++;
        counts[idx + 2]++;
      }
    }
    // 5. Skip single tile
    dfs(idx + 1, melds, taatsu, hasPair);
  }

  dfs(0, 0, 0, false);
  return minShanten;
}

/** Find all winning tiles (听牌张) for a 13-tile (or 13 - melds*3) hand */
export function findWaitingTiles(concealedTiles: TileCode[], melds: Meld[]): TileCode[] {
  if (concealedTiles.length + melds.length * 3 !== 13) return [];
  const waits: TileCode[] = [];
  for (const t of ALL_34_TILES) {
    // Cannot wait on a 5th copy if already holding 4 in concealed + melds
    let held = 0;
    for (const x of concealedTiles) if (x === t) held++;
    for (const m of melds) for (const x of m.tiles) if (x === t) held++;
    if (held >= 4) continue;
    if (isWinningShape([...concealedTiles, t], melds)) {
      waits.push(t);
    }
  }
  return waits;
}

/** Check if a tile is part of a valid suit tile */
export function getSuitTile(suit: 'W' | 'T' | 'B', rank: number): TileCode | null {
  if (rank < 1 || rank > 9) return null;
  return `${suit}${rank}` as TileCode;
}
