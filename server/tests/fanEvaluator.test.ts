import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAN_CATALOG,
  evaluateMcrHand,
  calculateShanten,
  findWaitingTiles,
  TileCode,
} from '@guobiao/shared';

test('FAN_CATALOG contains 83 fan entries (81 official MCR + 天胡 + 地胡)', () => {
  assert.equal(FAN_CATALOG.length, 83);
  assert.ok(FAN_CATALOG.some((f) => f.id === 'heavenly_hand' && f.points === 88));
  assert.ok(FAN_CATALOG.some((f) => f.id === 'earthly_hand' && f.points === 88));
});

test('十三幺 (国士无双) scores 88 fan and triggers specialCutIn', () => {
  const hand: TileCode[] = [
    'W1','W9','T1','T9','B1','B9',
    'F1','F2','F3','F4','J1','J2','J3','J1',
  ];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: ['H1', 'H2'],
    winningTile: 'J1',
    isSelfDraw: true,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(res.canWin, true);
  assert.equal(res.meetsMinFan, true);
  assert.equal(res.baseFan, 88);
  assert.equal(res.flowerFan, 2);
  assert.equal(res.totalFan, 90);
  assert.ok(res.specialCutIn?.includes('十三幺'));
});

test('大四喜 scores 88 fan + excludes 圈风/门风/三风/碰碰和', () => {
  const hand: TileCode[] = ['F1','F1','F1','F2','F2','F2','F3','F3','F3','F4','F4','F4','W5','W5'];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: [],
    winningTile: 'W5',
    isSelfDraw: true,
    prevalentWind: 0,
    seatWind: 1,
  });
  assert.equal(res.canWin, true);
  assert.ok(res.fans.some((f) => f.id === 'big_four_winds'));
  assert.ok(!res.fans.some((f) => f.id === 'all_pungs'));
  assert.ok(res.baseFan >= 88);
  assert.ok(res.specialCutIn?.includes('大四喜'));
});

test('大三元 + 混一色 + 花牌', () => {
  const hand: TileCode[] = ['J1','J1','J1','J2','J2','J2','J3','J3','J3','W2','W3','W4','W5','W5'];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: ['H3'],
    winningTile: 'W5',
    isSelfDraw: false,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(res.canWin, true);
  assert.ok(res.fans.some((f) => f.id === 'big_three_dragons'));
  assert.ok(res.fans.some((f) => f.id === 'half_flush'));
  assert.equal(res.flowerFan, 1);
  assert.ok(res.baseFan >= 94);
});

test('绿一色 scores 88 fan', () => {
  const hand: TileCode[] = ['T2','T3','T4','T2','T3','T4','T6','T6','T6','T8','T8','T8','J2','J2'];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: [],
    winningTile: 'J2',
    isSelfDraw: true,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(res.canWin, true);
  assert.ok(res.fans.some((f) => f.id === 'all_green'));
  assert.ok(res.baseFan >= 88);
});

test('九莲宝灯 scores 88 fan', () => {
  const hand: TileCode[] = ['W1','W1','W1','W2','W3','W4','W5','W6','W7','W8','W9','W9','W9','W5'];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: [],
    winningTile: 'W5',
    isSelfDraw: false,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(res.canWin, true);
  assert.ok(res.fans.some((f) => f.id === 'nine_gates'));
  assert.ok(res.baseFan >= 88);
});

test('花牌 does not count toward 8-fan minimum', () => {
  // Hand with only 平和(2) + 门前清(2) = 4 base fan + 6 flowers = 10 total, must NOT meet 8-fan min!
  const hand: TileCode[] = ['W1','W2','W3','T2','T3','T4','B5','B6','B7','W6','W7','W8','T9','T9'];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: ['H1','H2','H3','H4','H5','H6'],
    winningTile: 'W6',
    isSelfDraw: false,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(res.canWin, true);
  assert.equal(res.baseFan, 4);
  assert.equal(res.flowerFan, 6);
  assert.equal(res.meetsMinFan, false);
});

test('海底捞月 triggers 8 fan & specialCutIn', () => {
  const hand: TileCode[] = ['W1','W2','W3','T2','T3','T4','B5','B6','B7','W6','W7','W8','T9','T9'];
  const res = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: [],
    winningTile: 'W6',
    isSelfDraw: false,
    isLastTileClaim: true,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(res.canWin, true);
  assert.equal(res.meetsMinFan, true);
  assert.ok(res.fans.some((f) => f.id === 'last_tile_claim'));
  assert.ok(res.specialCutIn?.includes('海底捞月'));
});

test('天胡 and 地胡 score 88 fan and trigger specialCutIn', () => {
  const hand: TileCode[] = ['W1','W2','W3','T2','T3','T4','B5','B6','B7','W6','W7','W8','T9','T9'];
  const tianhu = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: [],
    winningTile: 'T9',
    isSelfDraw: true,
    isHeavenlyHand: true,
    prevalentWind: 0,
    seatWind: 0,
  });
  assert.equal(tianhu.canWin, true);
  assert.ok(tianhu.fans.some((f) => f.id === 'heavenly_hand'));
  assert.ok(tianhu.baseFan >= 88);
  assert.ok(tianhu.specialCutIn?.includes('天胡'));

  const dihu = evaluateMcrHand({
    concealedTiles: hand,
    melds: [],
    flowers: [],
    winningTile: 'T9',
    isSelfDraw: true,
    isEarthlyHand: true,
    prevalentWind: 0,
    seatWind: 1,
  });
  assert.equal(dihu.canWin, true);
  assert.ok(dihu.fans.some((f) => f.id === 'earthly_hand'));
  assert.ok(dihu.baseFan >= 88);
  assert.ok(dihu.specialCutIn?.includes('地胡'));
});

test('Shanten and Tenpai calculation work accurately', () => {
  const tenpaiHand: TileCode[] = ['W1','W2','W3','T4','T5','T6','B7','B8','B9','J1','J1','J1','W5'];
  assert.equal(calculateShanten(tenpaiHand, []), 0);
  const waits = findWaitingTiles(tenpaiHand, []);
  assert.deepEqual(waits, ['W5']);
});
