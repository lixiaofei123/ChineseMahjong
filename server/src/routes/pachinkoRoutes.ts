import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { AuthedRequest, requireAuth } from '../auth';
import { getSystemConfig, getTodayStr, queryOne, runSql, saveDb } from '../db';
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
const DAILY_JACKPOT_INITIAL = 100000;
const ALLOWED_BATCH_COUNTS = new Set([1, 5, 10, 20, 50]);

// Fixed payout table (probability-only scaling for RTP 0.01 ~ 100)
const REWARD_T1 = 10;
const REWARD_T2 = 50;
const REWARD_T3_SIDE = 200;
const REWARD_T3_JACKPOT = 267;

// Base win weights (total P0 = 0.085, E0 = 0.60 + 0.85 + 1.00 + 0.801 = 3.251, avgWin = 38.247)
const BASE_W1 = 0.060;
const BASE_W2 = 0.017;
const BASE_W3 = 0.005;
const BASE_W4 = 0.003;
const BASE_P0 = BASE_W1 + BASE_W2 + BASE_W3 + BASE_W4; // 0.085
const BASE_E0 = BASE_W1 * REWARD_T1 + BASE_W2 * REWARD_T2 + BASE_W3 * REWARD_T3_SIDE + BASE_W4 * REWARD_T3_JACKPOT; // 3.251
const MAX_PROPORTIONAL_RTP = BASE_E0 / BASE_P0; // ~38.247

function getTargetRtp(): number {
  const val = Number(getSystemConfig().pachinkoRtp ?? 1.2);
  if (!Number.isFinite(val)) return 1.2;
  return Math.max(0.01, Math.min(100, val));
}

function getUserJackpot(userId: string): number {
  const today = getTodayStr();
  const row = queryOne<{ pachinko_jackpot: number; pachinko_jackpot_date: string }>(
    'SELECT pachinko_jackpot, pachinko_jackpot_date FROM users WHERE id = ?',
    [userId]
  );
  if (!row) return DAILY_JACKPOT_INITIAL;
  if (row.pachinko_jackpot_date !== today) {
    runSql(
      'UPDATE users SET pachinko_jackpot = ?, pachinko_jackpot_date = ? WHERE id = ?',
      [DAILY_JACKPOT_INITIAL, today, userId],
      false
    );
    return DAILY_JACKPOT_INITIAL;
  }
  return Math.max(0, Math.floor(row.pachinko_jackpot ?? DAILY_JACKPOT_INITIAL));
}

function setUserJackpot(userId: string, val: number): void {
  const today = getTodayStr();
  runSql(
    'UPDATE users SET pachinko_jackpot = ?, pachinko_jackpot_date = ? WHERE id = ?',
    [Math.max(0, Math.floor(val)), today, userId],
    false
  );
}

function rollPachinkoOutcome(targetRtp: number): { outcome: PachinkoOutcome; rewardBalls: number } {
  const r = Math.random();
  let p1: number;
  let p2: number;
  let p3: number;
  let p4: number;

  if (targetRtp <= MAX_PROPORTIONAL_RTP) {
    // 0.01 ~ 38.247: scale all 4 win probabilities proportionally, rewards stay strictly fixed.
    const s = targetRtp / BASE_E0;
    p1 = BASE_W1 * s;
    p2 = BASE_W2 * s;
    p3 = BASE_W3 * s;
    p4 = BASE_W4 * s;
  } else {
    // 38.247 ~ 100: 100% win rate; blend probability mass toward jackpot (267), rewards stay strictly fixed.
    const t = Math.min(1, (targetRtp - MAX_PROPORTIONAL_RTP) / (REWARD_T3_JACKPOT - MAX_PROPORTIONAL_RTP));
    p1 = (BASE_W1 / BASE_P0) * (1 - t);
    p2 = (BASE_W2 / BASE_P0) * (1 - t);
    p3 = (BASE_W3 / BASE_P0) * (1 - t);
    p4 = (BASE_W4 / BASE_P0) * (1 - t) + t;
  }

  if (r < p4) return { outcome: 'tier3_jackpot', rewardBalls: REWARD_T3_JACKPOT };
  if (r < p4 + p3) return { outcome: 'tier3_near_miss', rewardBalls: REWARD_T3_SIDE };
  if (r < p4 + p3 + p2) return { outcome: 'tier2_win', rewardBalls: REWARD_T2 };
  if (r < p4 + p3 + p2 + p1) return { outcome: 'tier1_bonus', rewardBalls: REWARD_T1 };

  const missR = Math.random();
  if (missR < 0.57) return { outcome: 'nail_miss', rewardBalls: 0 };
  if (missR < 0.81) return { outcome: 'gate_bounce', rewardBalls: 0 };
  if (missR < 0.96) return { outcome: 'tier1_fail', rewardBalls: 0 };
  return { outcome: 'tier2_fail', rewardBalls: 0 };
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
    jackpot: getUserJackpot(userId),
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
    jackpot: getUserJackpot(userId),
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

  let jackpot = getUserJackpot(userId);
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

  const targetRtp = getTargetRtp();
  for (let i = 0; i < batchCount; i++) {
    // Player's spent ball replenishes their daily pool
    jackpot += 1;
    const rolled = rollPachinkoOutcome(targetRtp);
    // Payout is strictly capped by remaining pool (can never go below 0)
    const rewardBalls = rolled.rewardBalls > 0 ? Math.min(rolled.rewardBalls, jackpot) : 0;
    const outcome: PachinkoOutcome =
      rolled.rewardBalls > 0 && rewardBalls === 0 ? 'tier1_fail' : rolled.outcome;
    jackpot -= rewardBalls;
    totalRewardBalls += rewardBalls;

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
  setUserJackpot(userId, jackpot);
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
