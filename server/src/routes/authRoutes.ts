import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { CharacterId, UserProfile } from '@guobiao/shared';
import {
  getActiveAnnouncements,
  getBankruptcyUsedToday,
  getRankName,
  getSystemConfig,
  getTodayStr,
  getUserCheatState,
  grantStarterUnlocks,
  queryAll,
  queryOne,
  runSql,
  saveDb,
} from '../db';
import { AuthedRequest, requireAuth, signToken } from '../auth';

export const authRouter = Router();

export function buildUserProfile(userId: string): UserProfile | null {
  const row = queryOne<{
    id: string;
    username: string;
    nickname: string;
    role: 'player' | 'admin';
    coins: number;
    equipped_character: CharacterId;
    equipped_table_mat: string;
    equipped_tile_back: string;
    equipped_avatar_frame: string;
    total_wins: number;
  }>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!row) return null;

  const unlocks = queryAll<{ item_type: string; item_id: string }>(
    'SELECT item_type, item_id FROM user_unlocks WHERE user_id = ?',
    [userId]
  );
  const unlockedCharacters = unlocks
    .filter((u) => u.item_type === 'character')
    .map((u) => u.item_id as CharacterId);
  const unlockedCosmetics = unlocks
    .filter((u) => u.item_type === 'cosmetic')
    .map((u) => u.item_id);

  const today = getTodayStr();
  const checkedIn = !!queryOne(
    'SELECT 1 FROM daily_checkins WHERE user_id = ? AND checkin_date = ?',
    [userId, today]
  );
  const cfg = getSystemConfig();
  const usedBankruptcy = getBankruptcyUsedToday(userId);

  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    role: row.role,
    coins: row.coins,
    rankName: getRankName(row.coins, row.total_wins),
    equippedCharacter: row.equipped_character,
    equippedTableMat: row.equipped_table_mat,
    equippedTileBack: row.equipped_tile_back,
    equippedAvatarFrame: row.equipped_avatar_frame,
    unlockedCharacters,
    unlockedCosmetics,
    checkedInToday: checkedIn,
    bankruptcyRemainingToday: Math.max(0, cfg.dailyBankruptcyLimit - usedBankruptcy),
    ...( (() => {
      const ch = getUserCheatState(userId);
      return ch.enabled ? { cheatEnabled: true, cheatConfig: ch.config } : {};
    })() ),
  };
}

authRouter.get('/public/status', (_req, res) => {
  const cfg = getSystemConfig();
  const announcements = getActiveAnnouncements().filter((a) =>
    a.displayTypes.includes('maintenance') || a.displayTypes.includes('marquee')
  );
  res.json({
    allowRegistration: cfg.allowRegistration,
    maintenanceMode: cfg.maintenanceMode,
    maintenanceMessage: cfg.maintenanceMessage,
    announcements,
  });
});

authRouter.post('/auth/register', (req, res) => {
  const cfgCheck = getSystemConfig();
  if (!cfgCheck.allowRegistration) {
    res.status(403).json({ error: '当前暂未开放新用户注册，请联系管理员' });
    return;
  }
  const { username, password, nickname } = req.body || {};
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  const cleanNick = String(nickname || cleanUser).trim().slice(0, 16);

  if (cleanUser.length < 3 || cleanUser.length > 24 || !/^[a-zA-Z0-9_]+$/.test(cleanUser)) {
    res.status(400).json({ error: '用户名需为 3~24 位字母、数字或下划线' });
    return;
  }
  if (cleanPass.length < 6 || cleanPass.length > 64) {
    res.status(400).json({ error: '密码长度需在 6~64 位之间' });
    return;
  }

  const existing = queryOne('SELECT id FROM users WHERE username = ?', [cleanUser]);
  if (existing) {
    res.status(409).json({ error: '该用户名已被注册' });
    return;
  }

  const cfg = getSystemConfig();
  const userId = uuidv4();
  const hash = bcrypt.hashSync(cleanPass, 10);
  const now = new Date().toISOString();

  runSql(
    `INSERT INTO users (id, username, password_hash, nickname, role, coins, equipped_character, created_at)
     VALUES (?, ?, ?, ?, 'player', ?, 'kaiji', ?)`,
    [userId, cleanUser, hash, cleanNick || cleanUser, cfg.initialCoins, now],
    false
  );
  grantStarterUnlocks(userId, now);
  saveDb();

  const token = signToken({ userId, username: cleanUser, role: 'player' });
  const profile = buildUserProfile(userId);
  res.status(201).json({ token, user: profile });
});

authRouter.post('/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');

  const row = queryOne<{
    id: string;
    username: string;
    password_hash: string;
    role: 'player' | 'admin';
    banned: number;
  }>('SELECT id, username, password_hash, role, banned FROM users WHERE username = ?', [cleanUser]);

  if (!row || !bcrypt.compareSync(cleanPass, row.password_hash)) {
    res.status(401).json({ error: '用户名或密码错误' });
    return;
  }
  if (row.banned === 1) {
    res.status(403).json({ error: '该账号已被封禁，请联系管理员' });
    return;
  }

  const cfg = getSystemConfig();
  if (cfg.maintenanceMode && row.role !== 'admin') {
    res.status(503).json({ error: cfg.maintenanceMessage || '服务器维护中，暂不可登录' });
    return;
  }

  const token = signToken({ userId: row.id, username: row.username, role: row.role });
  const profile = buildUserProfile(row.id);
  res.json({ token, user: profile });
});

authRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const profile = buildUserProfile(req.auth!.userId);
  if (!profile) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }
  res.json({ user: profile });
});

authRouter.post('/auth/checkin', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const today = getTodayStr();
  const existing = queryOne(
    'SELECT 1 FROM daily_checkins WHERE user_id = ? AND checkin_date = ?',
    [userId, today]
  );
  if (existing) {
    res.status(400).json({ error: '今日已完成签到，明天再来吧' });
    return;
  }
  const cfg = getSystemConfig();
  const reward = cfg.dailyCheckinReward;
  runSql('UPDATE users SET coins = coins + ? WHERE id = ?', [reward, userId], false);
  runSql(
    'INSERT INTO daily_checkins (user_id, checkin_date, reward, created_at) VALUES (?, ?, ?, ?)',
    [userId, today, reward, new Date().toISOString()],
    true
  );
  res.json({ reward, user: buildUserProfile(userId) });
});
