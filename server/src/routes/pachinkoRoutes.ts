import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { AuthedRequest, requireAuth } from '../auth';
import { queryOne, runSql, saveDb } from '../db';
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
const TARGET_RTP = 1.2;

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

function rollPachinkoOutcome(): { outcome: PachinkoOutcome; rewardBalls: number } {
  const r = Math.random();
  if (r < 0.520) return { outcome: 'nail_miss', rewardBalls: 0 };
  if (r < 0.740) return { outcome: 'gate_bounce', rewardBalls: 0 };
  if (r < 0.880) return { outcome: 'tier1_fail', rewardBalls: 0 };
  if (r < 0.940) return { outcome: 'tier1_bonus', rewardBalls: 2 };
  if (r < 0.975) return { outcome: 'tier2_fail', rewardBalls: 0 };
  if (r < 0.992) return { outcome: 'tier2_win', rewardBalls: 15 };
  if (r < 0.997) return { outcome: 'tier3_near_miss', rewardBalls: 5 };
  return { outcome: 'tier3_jackpot', rewardBalls: 267 };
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
    rtp: TARGET_RTP,
    jackpot: getJackpot(),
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

  const row = queryOne<{ coins: number; pachinko_balls: number }>(
    'SELECT coins, pachinko_balls FROM users WHERE id = ?',
    [userId]
  );
  if (!row) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  const currentBalls = row.pachinko_balls || 0;
  if (currentBalls < 1) {
    res.status(400).json({ error: '弹珠不足，请先使用金币兑换弹珠' });
    return;
  }

  // Authoritative server-side outcome roll (1.20x overall ball payout)
  const { outcome, rewardBalls } = rollPachinkoOutcome();
  const nextBalls = currentBalls - 1 + rewardBalls;

  let jackpot = getJackpot();
  if (outcome === 'tier3_jackpot') {
    jackpot = Math.max(50000, jackpot - 267);
  } else if (rewardBalls === 0) {
    jackpot += 1;
  }
  setJackpot(jackpot);

  runSql('UPDATE users SET pachinko_balls = ? WHERE id = ?', [nextBalls, userId], false);
  runSql(
    'INSERT INTO pachinko_logs (id, user_id, action, balls_delta, coins_delta, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [uuidv4(), userId, 'SHOOT', rewardBalls - 1, 0, outcome, new Date().toISOString()],
    true
  );

  // Generate wide-dispersion randomized physics parameters so balls spread naturally across the nail forest
  const spreadSign = Math.random() < 0.5 ? -1 : 1;
  const trajectoryParams = {
    seed: Math.floor(Math.random() * 1e9),
    power,
    // Wide dispersion across the top arc (-0.85 .. +0.85 normalized width)
    entrySpread: spreadSign * (0.15 + Math.random() * 0.72),
    vxJitter: (Math.random() - 0.5) * 3.8,
    restitution: 0.52 + Math.random() * 0.2,
    tier1Spins: 1.5 + Math.random() * 1.4,
    tier2Spins: 1.8 + Math.random() * 1.6,
    tier3Spins: outcome === 'tier3_jackpot' || outcome === 'tier3_near_miss' ? 2.6 + Math.random() * 1.5 : 1.2,
  };

  res.json({
    ok: true,
    outcome,
    rewardBalls,
    balls: nextBalls,
    coins: row.coins,
    jackpot,
    trajectoryParams,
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
