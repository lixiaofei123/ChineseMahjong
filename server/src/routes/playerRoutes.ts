import { Router } from 'express';
import { CHARACTERS, CHARACTER_MAP, COSMETICS, CharacterId, MatchReplayData, Wind } from '@guobiao/shared';
import { AuthedRequest, requireAuth } from '../auth';
import {
  getActiveAnnouncements,
  getRankName,
  getSystemConfig,
  getTodayStr,
  getUserCheatState,
  listEnabledPublicLlmBots,
  normalizeMahjongCheatConfig,
  queryAll,
  queryOne,
  runSql,
  saveDb,
} from '../db';
import { buildUserProfile } from './authRoutes';

export const playerRouter = Router();

playerRouter.use(requireAuth);

playerRouter.get('/stats', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const user = queryOne<{
    total_games: number;
    total_wins: number;
    self_draw_wins: number;
    highest_fan: number;
    highest_fan_name: string;
    coins: number;
  }>(
    'SELECT total_games, total_wins, self_draw_wins, highest_fan, highest_fan_name, coins FROM users WHERE id = ?',
    [userId]
  );
  if (!user) {
    res.status(404).json({ error: '用户不存在' });
    return;
  }

  const recent = queryAll<{ is_winner: number; coin_delta: number; created_at: string }>(
    'SELECT is_winner, coin_delta, created_at FROM match_players WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
    [userId]
  ).reverse();

  const winRate = user.total_games > 0 ? Number(((user.total_wins / user.total_games) * 100).toFixed(1)) : 0;
  const selfDrawRate = user.total_wins > 0 ? Number(((user.self_draw_wins / user.total_wins) * 100).toFixed(1)) : 0;

  res.json({
    totalGames: user.total_games,
    totalWins: user.total_wins,
    selfDrawWins: user.self_draw_wins,
    winRate,
    selfDrawRate,
    highestFan: user.highest_fan,
    highestFanName: user.highest_fan_name || '暂无',
    coins: user.coins,
    rankName: getRankName(user.coins, user.total_wins),
    recentTrend: recent.map((r, idx) => ({
      index: idx + 1,
      won: r.is_winner === 1,
      coinDelta: r.coin_delta,
    })),
  });
});

playerRouter.get('/profile/:userId', (req: AuthedRequest, res) => {
  const targetId = String(req.params.userId || '').trim();
  if (!targetId || targetId.startsWith('bot_')) {
    res.status(404).json({ error: '仅支持查看真人玩家数据' });
    return;
  }
  const u = queryOne<{
    id: string;
    nickname: string;
    coins: number;
    total_games: number;
    total_wins: number;
    self_draw_wins: number;
    highest_fan: number;
    highest_fan_name: string | null;
    equipped_character: CharacterId;
    created_at: string;
  }>(
    `SELECT id, nickname, coins, total_games, total_wins, self_draw_wins,
            highest_fan, highest_fan_name, equipped_character, created_at
     FROM users
     WHERE id = ? AND banned = 0`,
    [targetId]
  );
  if (!u) {
    res.status(404).json({ error: '未找到该玩家档案' });
    return;
  }
  const winRate = u.total_games > 0 ? Number(((u.total_wins / u.total_games) * 100).toFixed(1)) : 0;
  const selfDrawRate = u.total_wins > 0 ? Number(((u.self_draw_wins / u.total_wins) * 100).toFixed(1)) : 0;

  res.json({
    profile: {
      userId: u.id,
      nickname: u.nickname,
      characterId: u.equipped_character || 'kaiji',
      rankName: getRankName(u.coins, u.total_wins),
      coins: u.coins,
      totalGames: u.total_games,
      totalWins: u.total_wins,
      selfDrawWins: u.self_draw_wins,
      winRate,
      selfDrawRate,
      highestFan: u.highest_fan,
      highestFanName: u.highest_fan_name || '暂无',
      createdAt: u.created_at,
    },
  });
});

playerRouter.get('/history', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const rows = queryAll<{
    match_id: string;
    coin_delta: number;
    score_delta: number;
    is_winner: number;
    created_at: string;
    room_code: string;
    total_fan: number;
    fans_json: string;
    win_type: string;
    is_draw: number;
    winner_nickname: string | null;
    has_replay: number;
  }>(
    `SELECT mp.match_id, mp.coin_delta, mp.score_delta, mp.is_winner, mp.created_at,
            m.room_code, m.total_fan, m.fans_json, m.win_type, m.is_draw, m.winner_nickname,
            CASE WHEN m.replay_json IS NOT NULL AND m.replay_json != '' THEN 1 ELSE 0 END AS has_replay
     FROM match_players mp
     JOIN matches m ON mp.match_id = m.id
     WHERE mp.user_id = ?
     ORDER BY mp.created_at DESC
     LIMIT 30`,
    [userId]
  );

  res.json({
    history: rows.map((r) => {
      let fans: { name: string; points: number; count: number }[] = [];
      try {
        fans = JSON.parse(r.fans_json);
      } catch {
        fans = [];
      }
      return {
        matchId: r.match_id,
        roomCode: r.room_code,
        isDraw: r.is_draw === 1,
        isWinner: r.is_winner === 1,
        winnerNickname: r.winner_nickname,
        winType: r.win_type,
        totalFan: r.total_fan,
        fans,
        coinDelta: r.coin_delta,
        scoreDelta: r.score_delta,
        createdAt: r.created_at,
        hasReplay: r.has_replay === 1,
      };
    }),
  });
});

playerRouter.get('/replay/:matchId', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const matchId = req.params.matchId;

  const match = queryOne<{
    id: string;
    room_code: string;
    round_wind: number;
    hand_number: number;
    win_type: string;
    total_fan: number;
    fans_json: string;
    is_draw: number;
    replay_json: string | null;
    created_at: string;
  }>(
    `SELECT id, room_code, round_wind, hand_number, win_type, total_fan, fans_json, is_draw, replay_json, created_at
     FROM matches WHERE id = ?`,
    [matchId]
  );

  if (!match) {
    res.status(404).json({ error: '对局记录不存在' });
    return;
  }

  const participant = queryOne<{ seat_index: number }>(
    `SELECT seat_index FROM match_players WHERE match_id = ? AND user_id = ?`,
    [matchId, userId]
  );

  if (!participant && req.auth!.role !== 'admin') {
    res.status(403).json({ error: '无权查看该对局回放' });
    return;
  }

  if (!match.replay_json) {
    res.status(404).json({ error: '该对局暂无回放数据' });
    return;
  }

  let parsedReplay: { dealerSeat?: number; winnerSeat?: number | null; frames?: MatchReplayData['frames'] };
  try {
    parsedReplay = JSON.parse(match.replay_json);
  } catch {
    res.status(500).json({ error: '回放数据解析失败' });
    return;
  }

  let fans: { name: string; points: number; count: number }[] = [];
  try {
    fans = JSON.parse(match.fans_json);
  } catch {
    fans = [];
  }

  const replay: MatchReplayData = {
    matchId: match.id,
    roomCode: match.room_code,
    handNumber: match.hand_number,
    roundWind: ((match.round_wind ?? 0) as Wind),
    dealerSeat: parsedReplay.dealerSeat ?? 0,
    mySeat: participant ? participant.seat_index : 0,
    isDraw: match.is_draw === 1,
    winnerSeat: parsedReplay.winnerSeat ?? null,
    winType: match.win_type,
    totalFan: match.total_fan,
    fans,
    createdAt: match.created_at,
    frames: parsedReplay.frames || [],
  };

  res.json({ replay });
});

playerRouter.get('/leaderboard', (req, res) => {
  const sortRaw = String(req.query.sort || 'winRate');
  const orderBy =
    sortRaw === 'totalGames'
      ? 'total_games DESC, total_wins DESC, highest_fan DESC'
      : sortRaw === 'highestFan'
      ? 'highest_fan DESC, total_wins DESC, total_games DESC'
      : 'CASE WHEN total_games > 0 THEN CAST(total_wins AS REAL) / total_games ELSE -1 END DESC, total_wins DESC, total_games DESC';

  const rows = queryAll<{
    id: string;
    nickname: string;
    coins: number;
    total_games: number;
    total_wins: number;
    highest_fan: number;
    highest_fan_name: string | null;
    equipped_character: CharacterId;
  }>(
    `SELECT id, nickname, coins, total_games, total_wins, highest_fan, highest_fan_name, equipped_character
     FROM users
     WHERE banned = 0 AND role = 'player'
     ORDER BY ${orderBy}
     LIMIT 50`
  );

  res.json({
    sort: sortRaw === 'totalGames' || sortRaw === 'highestFan' ? sortRaw : 'winRate',
    leaderboard: rows.map((r, idx) => ({
      rank: idx + 1,
      userId: r.id,
      nickname: r.nickname,
      coins: r.coins,
      totalGames: r.total_games,
      totalWins: r.total_wins,
      winRate: r.total_games > 0 ? Number(((r.total_wins / r.total_games) * 100).toFixed(1)) : 0,
      highestFan: r.highest_fan,
      highestFanName: r.highest_fan_name || '',
      characterId: r.equipped_character,
      rankName: getRankName(r.coins, r.total_wins),
    })),
  });
});

playerRouter.get('/shop', (req: AuthedRequest, res) => {
  const cfg = getSystemConfig();
  const profile = buildUserProfile(req.auth!.userId);
  const ownedChars = new Set(profile?.unlockedCharacters || []);
  const ownedCos = new Set(profile?.unlockedCosmetics || []);

  const calcDiscounted = (orig: number, discRaw: number | undefined) => {
    const disc = Math.max(0, Math.min(100, Math.floor(discRaw ?? 100)));
    return {
      originalPrice: orig,
      discount: disc,
      price: Math.floor((orig * disc) / 100),
    };
  };

  res.json({
    characters: CHARACTERS.map((c) => {
      const orig = cfg.characterPrices[c.id] ?? c.price;
      const pricing = calcDiscounted(orig, cfg.characterDiscounts?.[c.id]);
      return { ...c, ...pricing, owned: ownedChars.has(c.id) };
    }),
    cosmetics: COSMETICS.map((cos) => {
      const orig = cfg.cosmeticPrices?.[cos.id] ?? cos.price;
      const pricing = calcDiscounted(orig, cfg.cosmeticDiscounts?.[cos.id]);
      return { ...cos, ...pricing, owned: ownedCos.has(cos.id) };
    }),
  });
});

playerRouter.post('/shop/buy', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const { itemType, itemId } = req.body || {};

  if (itemType !== 'character' && itemType !== 'cosmetic') {
    res.status(400).json({ error: '无效的商品类型' });
    return;
  }

  const already = queryOne(
    'SELECT 1 FROM user_unlocks WHERE user_id = ? AND item_type = ? AND item_id = ?',
    [userId, itemType, String(itemId)]
  );
  if (already) {
    res.status(400).json({ error: '你已拥有该物品' });
    return;
  }

  const cfg = getSystemConfig();
  let price = 0;
  if (itemType === 'character') {
    const def = CHARACTER_MAP[itemId as CharacterId];
    if (!def) {
      res.status(404).json({ error: '角色不存在' });
      return;
    }
    const orig = cfg.characterPrices[def.id] ?? def.price;
    const disc = Math.max(0, Math.min(100, Math.floor(cfg.characterDiscounts?.[def.id] ?? 100)));
    price = Math.floor((orig * disc) / 100);
  } else {
    const cos = COSMETICS.find((c) => c.id === itemId);
    if (!cos) {
      res.status(404).json({ error: '装扮不存在' });
      return;
    }
    const orig = cfg.cosmeticPrices?.[cos.id] ?? cos.price;
    const disc = Math.max(0, Math.min(100, Math.floor(cfg.cosmeticDiscounts?.[cos.id] ?? 100)));
    price = Math.floor((orig * disc) / 100);
  }

  const user = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [userId]);
  if (!user || user.coins < price) {
    res.status(400).json({ error: `金币不足，需要 ${price} 金币` });
    return;
  }

  runSql('UPDATE users SET coins = coins - ? WHERE id = ?', [price, userId], false);
  runSql(
    'INSERT INTO user_unlocks (user_id, item_type, item_id, unlocked_at) VALUES (?, ?, ?, ?)',
    [userId, itemType, String(itemId), new Date().toISOString()],
    false
  );
  saveDb();

  res.json({ ok: true, user: buildUserProfile(userId) });
});

playerRouter.post('/equip', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const { characterId, tableMat, tileBack, avatarFrame } = req.body || {};
  if (!characterId && !tableMat && !tileBack && !avatarFrame) {
    res.status(400).json({ error: '请提供要装配的角色或装扮参数' });
    return;
  }

  if (characterId) {
    const owned = queryOne(
      'SELECT 1 FROM user_unlocks WHERE user_id = ? AND item_type = ? AND item_id = ?',
      [userId, 'character', String(characterId)]
    );
    if (!owned) {
      res.status(403).json({ error: '尚未解锁该角色，请先使用金币购买' });
      return;
    }
    runSql('UPDATE users SET equipped_character = ? WHERE id = ?', [String(characterId), userId], false);
  }

  const cosUpdates: [string, string | undefined][] = [
    ['equipped_table_mat', tableMat],
    ['equipped_tile_back', tileBack],
    ['equipped_avatar_frame', avatarFrame],
  ];

  for (const [col, val] of cosUpdates) {
    if (!val) continue;
    const owned = queryOne(
      'SELECT 1 FROM user_unlocks WHERE user_id = ? AND item_type = ? AND item_id = ?',
      [userId, 'cosmetic', String(val)]
    );
    if (!owned) {
      res.status(403).json({ error: '尚未解锁该装扮' });
      return;
    }
    runSql(`UPDATE users SET ${col} = ? WHERE id = ?`, [String(val), userId], false);
  }

  saveDb();
  res.json({ ok: true, user: buildUserProfile(userId) });
});

playerRouter.get('/announcements', (req: AuthedRequest, res) => {
  const announcements = getActiveAnnouncements(req.auth!.userId);
  res.json({ announcements });
});

playerRouter.post('/announcements/:id/read', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const annId = req.params.id;
  runSql(
    'INSERT OR IGNORE INTO announcement_reads (user_id, announcement_id, read_date) VALUES (?, ?, ?)',
    [userId, annId, getTodayStr()]
  );
  res.json({ ok: true });
});

playerRouter.post('/cheat-config', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const cur = getUserCheatState(userId);
  if (!cur.enabled) {
    res.status(403).json({ error: '未开通该权限' });
    return;
  }
  const nextCfg = normalizeMahjongCheatConfig(req.body || {});
  runSql('UPDATE users SET cheat_config_json = ? WHERE id = ?', [JSON.stringify(nextCfg), userId], true);
  res.json({ ok: true, cheatEnabled: true, cheatConfig: nextCfg });
});


playerRouter.get('/llm-bots', (_req, res) => {
  res.json({ bots: listEnabledPublicLlmBots() });
});
