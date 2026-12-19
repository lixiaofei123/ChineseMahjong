import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { AuthedRequest, requireAuth } from '../auth';
import { queryOne, runSql, saveDb } from '../db';
import { buildUserProfile } from './authRoutes';

export const braveRouter = Router();
braveRouter.use(requireAuth);

export type BraveTierKey = 'low' | 'mid' | 'high';

interface BraveTierConfig {
  key: BraveTierKey;
  label: string;
  fee: number;
  prize: number;
  steps: number;
}

const BRAVE_TIERS: Record<BraveTierKey, BraveTierConfig> = {
  low: { key: 'low', label: '初级钢梁', fee: 50, prize: 500, steps: 10 },
  mid: { key: 'mid', label: '中级钢梁', fee: 500, prize: 5000, steps: 15 },
  high: { key: 'high', label: '高级钢梁', fee: 2000, prize: 20000, steps: 23 },
};

interface ActiveBraveSession {
  sessionId: string;
  userId: string;
  tier: BraveTierKey;
  fee: number;
  prize: number;
  steps: number;
  startedAt: number;
}

// One active session per user; abandoning/restarting forfeits any previous unfinished session
const activeSessionsByUser = new Map<string, ActiveBraveSession>();

braveRouter.post('/start', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const tierKey = String(req.body?.tier || '') as BraveTierKey;
  const tier = BRAVE_TIERS[tierKey];
  if (!tier) {
    res.status(400).json({ error: '无效的挑战档位' });
    return;
  }

  const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [userId]);
  if (!row) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  if (row.coins < tier.fee) {
    res.status(400).json({ error: `金币不足，需要 ${tier.fee.toLocaleString()} 金币入场` });
    return;
  }

  // Deduct entry fee immediately (mid-game exit forfeits entry fee)
  runSql('UPDATE users SET coins = coins - ? WHERE id = ?', [tier.fee, userId], false);
  saveDb();

  const session: ActiveBraveSession = {
    sessionId: uuidv4(),
    userId,
    tier: tier.key,
    fee: tier.fee,
    prize: tier.prize,
    steps: tier.steps,
    startedAt: Date.now(),
  };
  activeSessionsByUser.set(userId, session);

  const user = buildUserProfile(userId);
  res.json({
    sessionId: session.sessionId,
    tier: tier.key,
    fee: tier.fee,
    prize: tier.prize,
    steps: tier.steps,
    user,
  });
});

braveRouter.post('/complete', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const sessionId = String(req.body?.sessionId || '');
  const session = activeSessionsByUser.get(userId);

  if (!session || session.sessionId !== sessionId) {
    res.status(400).json({ error: '挑战会话已失效或已结算' });
    return;
  }

  // Basic anti-cheat sanity check (must take at least 120ms per step)
  const elapsed = Date.now() - session.startedAt;
  if (elapsed < session.steps * 120) {
    activeSessionsByUser.delete(userId);
    res.status(400).json({ error: '异常通关时长，结算被拒绝' });
    return;
  }

  activeSessionsByUser.delete(userId);

  runSql('UPDATE users SET coins = coins + ? WHERE id = ?', [session.prize, userId], false);
  saveDb();

  const user = buildUserProfile(userId);
  res.json({
    ok: true,
    prize: session.prize,
    user,
  });
});

braveRouter.post('/fail', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const sessionId = String(req.body?.sessionId || '');
  const session = activeSessionsByUser.get(userId);
  if (session && (!sessionId || session.sessionId === sessionId)) {
    activeSessionsByUser.delete(userId);
  }
  const user = buildUserProfile(userId);
  res.json({ ok: true, user });
});
