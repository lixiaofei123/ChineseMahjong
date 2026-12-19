import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { AuthedRequest, requireAuth } from '../auth';
import { getSystemConfig, queryOne, runSql, saveDb } from '../db';
import { buildUserProfile } from './authRoutes';

export const pachinkoRouter = Router();
pachinkoRouter.use(requireAuth);

export type PachinkoOutcome =
  | 'nail_miss'       // 52.0% -> 0 balls
  | 'gate_bounce'     // 22.0% -> 0 balls
  | 'tier1_fail'      // 14.0% -> 0 balls
  | 'tier1_bonus'     //  6.0% -> 2 balls   (EV = 0.120)
  | 'tier2_fail'      //  3.5% -> 0 balls
  | 'tier2_win'       //  1.7% -> 15 balls  (EV = 0.255)
  | 'tier3_near_miss' //  0.5% -> 5 balls   (EV = 0.025)
  | 'tier3_jackpot';  //  0.3% -> 267 balls (EV = 0.801) => Total Expected Payout = 1.201x (1.2 RTP)

const CASHOUT_RATE = 0.9;
const BASE_EV = 1.201; // 0.060*2 + 0.017*15 + 0.005*5 + 0.003*267

function getTargetRtp(): number {
  const val = Number(getSystemConfig().pachinkoRtp ?? 1.2);
  return Number.isFinite(val) && val >= 0.01 ? val : 1.2;
}

function stochasticRound(x: number): number {
  const base = Math.floor(x);
  return base + (Math.random() < x - base ? 1 : 0);
}
const ALLOWED_BATCH_COUNTS = new Set([1, 5, 10, 20, 50]);

function getJackpot(): number {
  const row = queryOne<{ value: string }>('SELECT value FROM system_config WHERE key = ?', ['pachinkoJackpot']);
  return row ? Number(row.value) : 68500;
}

function setJackpot(val: number): void {
  runSql(
    'INSERT INTO system_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ['pachinkoJackpot', String(Math.max(5000, Math.floor(val)))],
    false
  );
}

function rollPachinkoOutcome(targetRtp: number): { outcome: PachinkoOutcome; rewardBalls: number } {
  const r = Math.random();
  const scale = targetRtp / BASE_EV;

  if (targetRtp < BASE_EV) {
    // Low RTP (< 1.201): keep authentic payout sizes, scale win probabilities proportionally.
    const p1 = 0.060 * scale;
    const p2 = 0.017 * scale;
    const p3 = 0.005 * scale;
    const p4 = 0.003 * scale;
    if (r < p4) return { outcome: 'tier3_jackpot', rewardBalls: 267 };
    if (r < p4 + p3) return { outcome: 'tier3_near_miss', rewardBalls: 5 };
    if (r < p4 + p3 + p2) return { outcome: 'tier2_win', rewardBalls: 15 };
    if (r < p4 + p3 + p2 + p1) return { outcome: 'tier1_bonus', rewardBalls: 2 };
    const missR = Math.random();
    if (missR < 0.57) return { outcome: 'nail_miss', rewardBalls: 0 };
    if (missR < 0.81) return { outcome: 'gate_bounce', rewardBalls: 0 };
    if (missR < 0.96) return { outcome: 'tier1_fail', rewardBalls: 0 };
    return { outcome: 'tier2_fail', rewardBalls: 0 };
  }

  // Normal/High RTP (>= 1.201, no upper cap): keep classic drop rates, scale payouts proportionally.
  if (r < 0.520) return { outcome: 'nail_miss', rewardBalls: 0 };
  if (r < 0.740) return { outcome: 'gate_bounce', rewardBalls: 0 };
  if (r < 0.880) return { outcome: 'tier1_fail', rewardBalls: 0 };
  if (r < 0.940) return { outcome: 'tier1_bonus', rewardBalls: stochasticRound(2 * scale) };
  if (r < 0.975) return { outcome: 'tier2_fail', rewardBalls: 0 };
  if (r < 0.992) return { outcome: 'tier2_win', rewardBalls: stochasticRound(15 * scale) };
  if (r < 0.997) return { outcome: 'tier3_near_miss', rewardBalls: stochasticRound(5 * scale) };
  return { outcome: 'tier3_jackpot', rewardBalls: stochasticRound(267 * scale) };
}

pachinkoRouter.get('/state', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const row = queryOne<{ coins: number; pachinko_balls: number }>(
    'SELECT coins, pachinko_balls FROM users WHERE id = ?',
    [userId]
  );
  if (!row) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  res.json({
    coins: row.coins,
    balls: row.pachinko_balls || 0,
    ballPriceCoins: 1,
    cashoutRate: CASHOUT_RATE,
    rtp: getTargetRtp(),
    jackpot: getJackpot(),
    allowedBatchCounts: [1, 5, 10, 20, 50],
  });
});

pachinkoRouter.post('/buy', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const count = Math.floor(Number(req.body?.count || 0));
  if (!Number.isFinite(count) || count < 10 || count > 50000) {
    res.status(400).json({ error: '单次兑换弹珠数量需在 10 ~ 50,000 之间' });
    return;
  }

  const row = queryOne<{ coins: number; pachinko_balls: number }>(
    'SELECT coins, pachinko_balls FROM users WHERE id = ?',
    [userId]
  );
  if (!row) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  if (row.coins < count) {
    res.status(400).json({ error: `金币不足，需要 ${count} 金币` });
    return;
  }

  const nextCoins = row.coins - count;
  const nextBalls = (row.pachinko_balls || 0) + count;
  runSql(
    'UPDATE users SET coins = ?, pachinko_balls = ? WHERE id = ?',
    [nextCoins, nextBalls, userId],
    false
  );
  runSql(
    'INSERT INTO pachinko_logs (id, user_id, action, balls_delta, coins_delta, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [uuidv4(), userId, 'BUY', count, -count, 'buy_balls', new Date().toISOString()],
    true
  );

  res.json({
    ok: true,
    boughtBalls: count,
    coins: nextCoins,
    balls: nextBalls,
    jackpot: getJackpot(),
    user: buildUserProfile(userId),
  });
});

pachinkoRouter.post('/shoot', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const power = Math.max(10, Math.min(100, Number(req.body?.power ?? 75)));
  const rawBatch = Number(req.body?.batchCount ?? 1);
  const batchCount = ALLOWED_BATCH_COUNTS.has(rawBatch) ? rawBatch : 1;

  const row = queryOne<{ coins: number; pachinko_balls: number }>(
    'SELECT coins, pachinko_balls FROM users WHERE id = ?',
    [userId]
  );
  if (!row) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  const currentBalls = row.pachinko_balls || 0;
  if (currentBalls < batchCount) {
    res.status(400).json({ error: `弹珠不足，需要至少 ${batchCount} 颗弹珠` });
    return;
  }

  let jackpot = getJackpot();
  let totalRewardBalls = 0;
  const shots: {
    outcome: PachinkoOutcome;
    rewardBalls: number;
    trajectoryParams: {
      seed: number;
      power: number;
      entrySpread: number;
      vxJitter: number;
      restitution: number;
      tier1Spins: number;
      tier2Spins: number;
      tier3Spins: number;
      launchDelayMs: number;
    };
  }[] = [];

  for (let i = 0; i < batchCount; i++) {
    const { outcome, rewardBalls } = rollPachinkoOutcome(getTargetRtp());
    totalRewardBalls += rewardBalls;
    if (outcome === 'tier3_jackpot') {
      jackpot = Math.max(50000, jackpot - 267);
    } else if (rewardBalls === 0) {
      jackpot += 1;
    }

    // Spread entry positions evenly + randomly across top opening (-0.82 .. +0.82)
    const baseBucket = batchCount > 1 ? ((i / (batchCount - 1)) * 2 - 1) * 0.72 : (Math.random() * 2 - 1) * 0.72;
    const entrySpread = Math.max(-0.85, Math.min(0.85, baseBucket + (Math.random() - 0.5) * 0.35));

    shots.push({
      outcome,
      rewardBalls,
      trajectoryParams: {
        seed: Math.floor(Math.random() * 1e9),
        power,
        entrySpread,
        vxJitter: (Math.random() - 0.5) * 4.2,
        restitution: 0.52 + Math.random() * 0.22,
        tier1Spins: 1.5 + Math.random() * 1.4,
        tier2Spins: 1.8 + Math.random() * 1.6,
        tier3Spins: outcome === 'tier3_jackpot' || outcome === 'tier3_near_miss' ? 2.6 + Math.random() * 1.5 : 1.2,
        launchDelayMs: Math.floor(i * (batchCount >= 20 ? 35 : 65)),
      },
    });
  }

  const nextBalls = currentBalls - batchCount + totalRewardBalls;
  setJackpot(jackpot);
  runSql('UPDATE users SET pachinko_balls = ? WHERE id = ?', [nextBalls, userId], false);
  runSql(
    'INSERT INTO pachinko_logs (id, user_id, action, balls_delta, coins_delta, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      uuidv4(),
      userId,
      batchCount > 1 ? `SHOOT_X${batchCount}` : 'SHOOT',
      totalRewardBalls - batchCount,
      0,
      shots[0].outcome,
      new Date().toISOString(),
    ],
    true
  );

  res.json({
    ok: true,
    batchCount,
    outcome: shots[0].outcome,
    rewardBalls: shots[0].rewardBalls,
    trajectoryParams: shots[0].trajectoryParams,
    totalRewardBalls,
    shots,
    balls: nextBalls,
    coins: row.coins,
    jackpot,
  });
});

pachinkoRouter.post('/cashout', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const row = queryOne<{ coins: number; pachinko_balls: number }>(
    'SELECT coins, pachinko_balls FROM users WHERE id = ?',
    [userId]
  );
  if (!row) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  const currentBalls = row.pachinko_balls || 0;
  if (currentBalls <= 0) {
    res.json({
      ok: true,
      cashedBalls: 0,
      receivedCoins: 0,
      cashoutRate: CASHOUT_RATE,
      coins: row.coins,
      balls: 0,
      user: buildUserProfile(userId),
    });
    return;
  }

  const receivedCoins = Math.floor(currentBalls * CASHOUT_RATE);
  const nextCoins = row.coins + receivedCoins;

  runSql(
    'UPDATE users SET coins = ?, pachinko_balls = 0 WHERE id = ?',
    [nextCoins, userId],
    false
  );
  runSql(
    'INSERT INTO pachinko_logs (id, user_id, action, balls_delta, coins_delta, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [uuidv4(), userId, 'CASHOUT', -currentBalls, receivedCoins, 'cashout_0.9', new Date().toISOString()],
    false
  );
  saveDb();

  res.json({
    ok: true,
    cashedBalls: currentBalls,
    receivedCoins,
    cashoutRate: CASHOUT_RATE,
    coins: nextCoins,
    balls: 0,
    user: buildUserProfile(userId),
  });
});
