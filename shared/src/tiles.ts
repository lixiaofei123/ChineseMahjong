export type Suit = 'W' | 'T' | 'B' | 'F' | 'J' | 'H';

export type TileCode =
  | 'W1' | 'W2' | 'W3' | 'W4' | 'W5' | 'W6' | 'W7' | 'W8' | 'W9'
  | 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8' | 'T9'
  | 'B1' | 'B2' | 'B3' | 'B4' | 'B5' | 'B6' | 'B7' | 'B8' | 'B9'
  | 'F1' | 'F2' | 'F3' | 'F4'
  | 'J1' | 'J2' | 'J3'
  | 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6' | 'H7' | 'H8';

export type Wind = 0 | 1 | 2 | 3; // 0=东, 1=南, 2=西, 3=北
export const WIND_NAMES = ['东', '南', '西', '北'] as const;
export const WIND_TILES: TileCode[] = ['F1', 'F2', 'F3', 'F4'];
export const DRAGON_TILES: TileCode[] = ['J1', 'J2', 'J3'];
export const FLOWER_TILES: TileCode[] = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8'];

export const SUITED_TILES: TileCode[] = [
  'W1','W2','W3','W4','W5','W6','W7','W8','W9',
  'T1','T2','T3','T4','T5','T6','T7','T8','T9',
  'B1','B2','B3','B4','B5','B6','B7','B8','B9',
];

export const HONOR_TILES: TileCode[] = ['F1','F2','F3','F4','J1','J2','J3'];
export const ALL_34_TILES: TileCode[] = [...SUITED_TILES, ...HONOR_TILES];

export const TILE_TO_IDX: Record<string, number> = Object.fromEntries(
  ALL_34_TILES.map((t, i) => [t, i])
);
export const IDX_TO_TILE: TileCode[] = [...ALL_34_TILES];

export const GREEN_TILES = new Set<TileCode>(['T2', 'T3', 'T4', 'T6', 'T8', 'J2']);
export const REVERSIBLE_TILES = new Set<TileCode>([
  'B1', 'B2', 'B3', 'B4', 'B5', 'B8', 'B9',
  'T2', 'T4', 'T5', 'T6', 'T8', 'T9', 'J3',
]);
export const TERMINAL_TILES = new Set<TileCode>(['W1', 'W9', 'T1', 'T9', 'B1', 'B9']);
export const ORPHAN_TILES = new Set<TileCode>([
  'W1', 'W9', 'T1', 'T9', 'B1', 'B9',
  'F1', 'F2', 'F3', 'F4', 'J1', 'J2', 'J3',
]);

export function getSuit(code: TileCode): Suit {
  return code[0] as Suit;
}

export function getRank(code: TileCode): number {
  return Number(code[1]);
}

export function isFlower(code: TileCode): boolean {
  return code[0] === 'H';
}

export function isSuitTile(code: TileCode): boolean {
  const s = code[0];
  return s === 'W' || s === 'T' || s === 'B';
}

export function isHonor(code: TileCode): boolean {
  return code[0] === 'F' || code[0] === 'J';
}

export function isWind(code: TileCode): boolean {
  return code[0] === 'F';
}

export function isDragon(code: TileCode): boolean {
  return code[0] === 'J';
}

export function isTerminal(code: TileCode): boolean {
  return TERMINAL_TILES.has(code);
}

export function isOrphan(code: TileCode): boolean {
  return ORPHAN_TILES.has(code);
}

export function tileOrder(code: TileCode): number {
  const suitOrd: Record<Suit, number> = { W: 0, T: 10, B: 20, F: 30, J: 40, H: 50 };
  return suitOrd[getSuit(code)] + getRank(code);
}

export function sortTiles(tiles: TileCode[]): TileCode[] {
  return [...tiles].sort((a, b) => tileOrder(a) - tileOrder(b));
}

export function createFullDeck(includeFlowers = true): TileCode[] {
  const deck: TileCode[] = [];
  for (const t of ALL_34_TILES) {
    deck.push(t, t, t, t);
  }
  if (includeFlowers) {
    deck.push(...FLOWER_TILES);
  }
  return deck;
}

export function shuffleDeck<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const TILE_LABELS: Record<TileCode, string> = {
  W1: '一万', W2: '二万', W3: '三万', W4: '四万', W5: '五万', W6: '六万', W7: '七万', W8: '八万', W9: '九万',
  T1: '一条', T2: '二条', T3: '三条', T4: '四条', T5: '五条', T6: '六条', T7: '七条', T8: '八条', T9: '九条',
  B1: '一筒', B2: '二筒', B3: '三筒', B4: '四筒', B5: '五筒', B6: '六筒', B7: '七筒', B8: '八筒', B9: '九筒',
  F1: '东风', F2: '南风', F3: '西风', F4: '北风',
  J1: '红中', J2: '发财', J3: '白板',
  H1: '春', H2: '夏', H3: '秋', H4: '冬', H5: '梅', H6: '兰', H7: '竹', H8: '菊',
};
