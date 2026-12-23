import { verifyLiveKitConnection } from '../voice/livekitToken';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { AnnouncementDisplayType, AnnouncementItem } from '@guobiao/shared';
import { AuthedRequest, requireAdmin } from '../auth';
import {
  createLlmBot,
  deleteLlmBot,
  getSystemConfig,
  listLlmBots,
  normalizeMahjongCheatConfig,
  updateLlmBot,
  getTodayStr,
  logAdminAudit,
  queryAll,
  queryOne,
  runSql,
  updateSystemConfig,
} from '../db';
import { RoomManager } from '../game/roomManager';

export interface AdminHooks {
  roomManager: RoomManager;
  getOnlineCount: () => number;
  disconnectUser: (userId: string, reason: string) => void;
  broadcastAnnouncement: (ann: AnnouncementItem) => void;
}

export function createAdminRouter(hooks: AdminHooks): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get('/overview', (_req, res) => {
    const today = getTodayStr();
    const roomStats = hooks.roomManager.getStats();
    const totalUsers = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users WHERE role = ?', ['player'])?.cnt || 0;
    const todayMatches =
      queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM matches WHERE created_at >= ?', [`${today}T00:00:00`])
        ?.cnt || 0;
    const totalMatches = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM matches')?.cnt || 0;
    const todayBankruptcies =
      queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM bankruptcy_claims WHERE claim_date = ?', [today])?.cnt || 0;

    // Top winning fans distribution from last 200 matches
    const recentMatches = queryAll<{ fans_json: string }>(
      'SELECT fans_json FROM matches WHERE is_draw = 0 ORDER BY created_at DESC LIMIT 200'
    );
    const fanFreq = new Map<string, number>();
    for (const m of recentMatches) {
      try {
        const fans = JSON.parse(m.fans_json) as { name: string }[];
        if (fans.length > 0) {
          const top = fans[0].name;
          fanFreq.set(top, (fanFreq.get(top) || 0) + 1);
        }
      } catch {
        // ignore
      }
    }
    const topFans = Array.from(fanFreq.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    res.json({
      onlinePlayers: hooks.getOnlineCount(),
      activeTables: roomStats.activeTables,
      aiTables: roomStats.aiTables,
      aiRatio: roomStats.activeTables > 0 ? Math.round((roomStats.aiTables / roomStats.activeTables) * 100) : 0,
      totalUsers,
      todayMatches,
      totalMatches,
      todayBankruptcies,
      topFans,
    });
  });

  router.get('/rooms', (_req, res) => {
    res.json({ rooms: hooks.roomManager.listActiveRooms() });
  });

  router.post('/rooms/:roomId/dissolve', (req: AuthedRequest, res) => {
    const { roomId } = req.params;
    const reason = String(req.body?.reason || '管理员已强制解散该房间');
    const ok = hooks.roomManager.dissolveRoom(roomId, reason);
    if (!ok) {
      res.status(404).json({ error: '房间不存在' });
      return;
    }
    logAdminAudit(req.auth!.userId, req.auth!.username, 'DISSOLVE_ROOM', roomId, reason);
    res.json({ ok: true });
  });

  router.post('/rooms/:roomId/kick', (req: AuthedRequest, res) => {
    const { roomId } = req.params;
    const { userId } = req.body || {};
    if (!userId) {
      res.status(400).json({ error: '缺少 userId' });
      return;
    }
    const ok = hooks.roomManager.kickUserFromRoom(roomId, String(userId));
    if (!ok) {
      res.status(404).json({ error: '房间或玩家不存在' });
      return;
    }
    logAdminAudit(req.auth!.userId, req.auth!.username, 'KICK_PLAYER', `${roomId}:${userId}`, '强制踢出房间');
    res.json({ ok: true });
  });

  router.get('/users', (req, res) => {
    const q = String(req.query.q || '').trim();
    const rows = q
      ? queryAll(
          `SELECT id, username, nickname, role, coins, banned, equipped_character, total_games, total_wins, highest_fan, cheat_enabled, cheat_config_json, created_at
           FROM users WHERE username LIKE ? OR nickname LIKE ? ORDER BY created_at DESC LIMIT 100`,
          [`%${q}%`, `%${q}%`]
        )
      : queryAll(
          `SELECT id, username, nickname, role, coins, banned, equipped_character, total_games, total_wins, highest_fan, cheat_enabled, cheat_config_json, created_at
           FROM users ORDER BY created_at DESC LIMIT 100`
        );
    res.json({ users: rows });
  });

  router.post('/users/:userId/ban', (req: AuthedRequest, res) => {
    const { userId } = req.params;
    const banned = Boolean(req.body?.banned);
    const target = queryOne<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', [userId]);
    if (!target) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    if (target.role === 'admin') {
      res.status(400).json({ error: '不能封禁管理员账号' });
      return;
    }
    runSql('UPDATE users SET banned = ? WHERE id = ?', [banned ? 1 : 0, userId]);
    if (banned) {
      hooks.roomManager.leaveCurrentRoom(userId);
      hooks.disconnectUser(userId, '账号已被管理员封禁');
    }
    logAdminAudit(req.auth!.userId, req.auth!.username, banned ? 'BAN_USER' : 'UNBAN_USER', target.username, `banned=${banned}`);
    res.json({ ok: true });
  });

  router.post('/users/:userId/coins', (req: AuthedRequest, res) => {
    const { userId } = req.params;
    const { delta, setCoins, reason } = req.body || {};
    const target = queryOne<{ username: string; coins: number }>('SELECT username, coins FROM users WHERE id = ?', [userId]);
    if (!target) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    let nextCoins = target.coins;
    if (typeof setCoins === 'number' && Number.isFinite(setCoins)) {
      nextCoins = Math.floor(setCoins);
    } else if (typeof delta === 'number' && Number.isFinite(delta)) {
      nextCoins = target.coins + Math.floor(delta);
    } else {
      res.status(400).json({ error: '请提供合法的金币数值' });
      return;
    }
    runSql('UPDATE users SET coins = ? WHERE id = ?', [nextCoins, userId]);
    logAdminAudit(
      req.auth!.userId,
      req.auth!.username,
      'ADJUST_COINS',
      target.username,
      `${target.coins} -> ${nextCoins} (${String(reason || '后台调整')})`
    );
    res.json({ ok: true, coins: nextCoins });
  });

  router.post('/users/:userId/reset-password', (req: AuthedRequest, res) => {
    const { userId } = req.params;
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: '新密码至少 6 位' });
      return;
    }
    const target = queryOne<{ username: string }>('SELECT username FROM users WHERE id = ?', [userId]);
    if (!target) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    const hash = bcrypt.hashSync(newPassword, 10);
    runSql('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId]);
    logAdminAudit(req.auth!.userId, req.auth!.username, 'RESET_PASSWORD', target.username, '重置登录密码');
    res.json({ ok: true });
  });

  // ---- Admin Account Management ----
  router.get('/admins', (req: AuthedRequest, res) => {
    const rows = queryAll(
      `SELECT id, username, nickname, banned, created_at
       FROM users WHERE role = 'admin' ORDER BY created_at ASC`
    );
    res.json({ admins: rows, currentAdminId: req.auth!.userId });
  });

  router.post('/admins', (req: AuthedRequest, res) => {
    const username = String(req.body?.username || '').trim();
    const nickname = String(req.body?.nickname || '').trim() || username;
    const password = String(req.body?.password || '');

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
      res.status(400).json({ error: '管理员用户名需为 3~32 位字母/数字/下划线' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: '初始密码至少 6 位' });
      return;
    }
    const existing = queryOne('SELECT id FROM users WHERE username = ?', [username]);
    if (existing) {
      res.status(400).json({ error: `用户名「${username}」已存在` });
      return;
    }

    const id = uuidv4();
    const hash = bcrypt.hashSync(password, 10);
    const now = new Date().toISOString();
    runSql(
      `INSERT INTO users (id, username, password_hash, nickname, role, coins, equipped_character, banned, created_at)
       VALUES (?, ?, ?, ?, 'admin', 0, 'hyoudou', 0, ?)`,
      [id, username, hash, nickname, now]
    );
    logAdminAudit(req.auth!.userId, req.auth!.username, 'CREATE_ADMIN', username, `新增管理员 (${nickname})`);
    res.json({ ok: true, admin: { id, username, nickname, banned: 0, created_at: now } });
  });

  router.post('/admins/:userId/reset-password', (req: AuthedRequest, res) => {
    const { userId } = req.params;
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: '新密码至少 6 位' });
      return;
    }
    const target = queryOne<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', [userId]);
    if (!target || target.role !== 'admin') {
      res.status(404).json({ error: '管理员账号不存在' });
      return;
    }
    const hash = bcrypt.hashSync(newPassword, 10);
    runSql('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId]);
    const isSelf = userId === req.auth!.userId;
    logAdminAudit(
      req.auth!.userId,
      req.auth!.username,
      'RESET_ADMIN_PASSWORD',
      target.username,
      isSelf ? '修改本人管理员密码' : '重置其他管理员密码'
    );
    res.json({ ok: true });
  });

  router.post('/admins/:userId/ban', (req: AuthedRequest, res) => {
    const { userId } = req.params;
    const banned = Boolean(req.body?.banned);
    if (userId === req.auth!.userId) {
      res.status(400).json({ error: '不能禁用当前登录的管理员账号' });
      return;
    }
    const target = queryOne<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', [userId]);
    if (!target || target.role !== 'admin') {
      res.status(404).json({ error: '管理员账号不存在' });
      return;
    }
    runSql('UPDATE users SET banned = ? WHERE id = ?', [banned ? 1 : 0, userId]);
    if (banned) {
      hooks.disconnectUser(userId, '管理员账号已被禁用');
    }
    logAdminAudit(
      req.auth!.userId,
      req.auth!.username,
      banned ? 'BAN_ADMIN' : 'UNBAN_ADMIN',
      target.username,
      `banned=${banned}`
    );
    res.json({ ok: true });
  });

  router.get('/matches', (_req, res) => {
    const matches = queryAll<{
      id: string;
      room_code: string;
      hand_number: number;
      round_wind: number;
      is_draw: number;
      winner_nickname: string | null;
      winner_character: string | null;
      win_type: string;
      total_fan: number;
      fans_json: string;
      base_bet: number;
      created_at: string;
    }>('SELECT * FROM matches ORDER BY created_at DESC LIMIT 60');

    res.json({
      matches: matches.map((m) => ({
        ...m,
        isDraw: m.is_draw === 1,
        fans: (() => {
          try {
            return JSON.parse(m.fans_json);
          } catch {
            return [];
          }
        })(),
      })),
    });
  });

  router.get('/config', (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.json({ config: getSystemConfig() });
  });

  router.put('/config', async (req: AuthedRequest, res) => {
    const body = req.body || {};
    const cur = getSystemConfig();
    const touchesLiveKit =
      body.livekitUrl !== undefined ||
      body.livekitApiKey !== undefined ||
      body.livekitApiSecret !== undefined;

    if (touchesLiveKit) {
      const nextUrl = String(body.livekitUrl !== undefined ? body.livekitUrl : cur.livekitUrl).trim();
      const nextKey = String(body.livekitApiKey !== undefined ? body.livekitApiKey : cur.livekitApiKey).trim();
      const nextSecret = String(body.livekitApiSecret !== undefined ? body.livekitApiSecret : cur.livekitApiSecret).trim();

      const anyFilled = Boolean(nextUrl || nextKey || nextSecret);
      const allFilled = Boolean(nextUrl && nextKey && nextSecret);

      if (anyFilled && !allFilled) {
        res.status(400).json({ error: '请完整填写 LiveKit 地址、API Key 和 API Secret，或全部留空以关闭语音功能' });
        return;
      }

      if (allFilled) {
        const check = await verifyLiveKitConnection(nextUrl, nextKey, nextSecret);
        if (!check.ok) {
          res.status(400).json({ error: `${check.error}，配置未保存` });
          return;
        }
      }
    }

    const updated = updateSystemConfig(body);
    // Mask secret in audit log
    const auditBody = { ...body };
    if (auditBody.livekitApiSecret) auditBody.livekitApiSecret = '***';
    logAdminAudit(req.auth!.userId, req.auth!.username, 'UPDATE_CONFIG', 'system_config', JSON.stringify(auditBody));
    res.json({ config: updated });
  });

  router.get('/announcements', (_req, res) => {
    const rows = queryAll<{
      id: string;
      title: string;
      content: string;
      display_types_json: string;
      priority: number;
      pinned: number;
      popup_frequency: string;
      marquee_repeat: number;
      start_at: string | null;
      end_at: string | null;
      active: number;
      created_at: string;
    }>('SELECT * FROM announcements ORDER BY pinned DESC, priority DESC, created_at DESC');

    res.json({
      announcements: rows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        displayTypes: JSON.parse(r.display_types_json) as AnnouncementDisplayType[],
        priority: r.priority,
        pinned: r.pinned === 1,
        popupFrequency: r.popup_frequency,
        marqueeRepeat: r.marquee_repeat,
        startAt: r.start_at,
        endAt: r.end_at,
        active: r.active === 1,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/announcements', (req: AuthedRequest, res) => {
    const {
      title,
      content,
      displayTypes = ['center', 'marquee'],
      priority = 0,
      pinned = false,
      popupFrequency = 'once',
      marqueeRepeat = 2,
      startAt = null,
      endAt = null,
      active = true,
    } = req.body || {};

    if (!String(title || '').trim() || !String(content || '').trim()) {
      res.status(400).json({ error: '公告标题和正文不能为空' });
      return;
    }

    const id = uuidv4();
    const now = new Date().toISOString();
    const cleanTypes: AnnouncementDisplayType[] = Array.isArray(displayTypes) && displayTypes.length > 0
      ? displayTypes
      : ['center'];

    runSql(
      `INSERT INTO announcements (id, title, content, display_types_json, priority, pinned, popup_frequency, marquee_repeat, start_at, end_at, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        String(title).trim(),
        String(content).trim(),
        JSON.stringify(cleanTypes),
        Number(priority) || 0,
        pinned ? 1 : 0,
        popupFrequency === 'daily' ? 'daily' : 'once',
        Math.max(1, Math.min(5, Number(marqueeRepeat) || 2)),
        startAt || null,
        endAt || null,
        active ? 1 : 0,
        now,
      ]
    );

    const ann: AnnouncementItem = {
      id,
      title: String(title).trim(),
      content: String(content).trim(),
      displayTypes: cleanTypes,
      priority: Number(priority) || 0,
      pinned: Boolean(pinned),
      popupFrequency: popupFrequency === 'daily' ? 'daily' : 'once',
      marqueeRepeat: Math.max(1, Math.min(5, Number(marqueeRepeat) || 2)),
      startAt: startAt || null,
      endAt: endAt || null,
      active: Boolean(active),
      createdAt: now,
      isRead: false,
    };

    logAdminAudit(req.auth!.userId, req.auth!.username, 'CREATE_ANNOUNCEMENT', ann.title, JSON.stringify(cleanTypes));
    if (ann.active) {
      hooks.broadcastAnnouncement(ann);
    }
    res.status(201).json({ announcement: ann });
  });

  router.put('/announcements/:id', (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = queryOne<{ id: string }>('SELECT id FROM announcements WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({ error: '公告不存在' });
      return;
    }
    const { title, content, displayTypes, priority, pinned, popupFrequency, marqueeRepeat, startAt, endAt, active } =
      req.body || {};
    if (title !== undefined) runSql('UPDATE announcements SET title = ? WHERE id = ?', [String(title).trim(), id], false);
    if (content !== undefined) runSql('UPDATE announcements SET content = ? WHERE id = ?', [String(content).trim(), id], false);
    if (displayTypes !== undefined)
      runSql('UPDATE announcements SET display_types_json = ? WHERE id = ?', [JSON.stringify(displayTypes), id], false);
    if (priority !== undefined) runSql('UPDATE announcements SET priority = ? WHERE id = ?', [Number(priority), id], false);
    if (pinned !== undefined) runSql('UPDATE announcements SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, id], false);
    if (popupFrequency !== undefined)
      runSql('UPDATE announcements SET popup_frequency = ? WHERE id = ?', [popupFrequency, id], false);
    if (marqueeRepeat !== undefined)
      runSql('UPDATE announcements SET marquee_repeat = ? WHERE id = ?', [Number(marqueeRepeat), id], false);
    if (startAt !== undefined) runSql('UPDATE announcements SET start_at = ? WHERE id = ?', [startAt || null, id], false);
    if (endAt !== undefined) runSql('UPDATE announcements SET end_at = ? WHERE id = ?', [endAt || null, id], false);
    if (active !== undefined) runSql('UPDATE announcements SET active = ? WHERE id = ?', [active ? 1 : 0, id], true);

    logAdminAudit(req.auth!.userId, req.auth!.username, 'UPDATE_ANNOUNCEMENT', id, JSON.stringify(req.body || {}));
    res.json({ ok: true });
  });

  router.delete('/announcements/:id', (req: AuthedRequest, res) => {
    const { id } = req.params;
    runSql('DELETE FROM announcements WHERE id = ?', [id]);
    logAdminAudit(req.auth!.userId, req.auth!.username, 'DELETE_ANNOUNCEMENT', id, '删除公告');
    res.json({ ok: true });
  });

  router.get('/audit-logs', (_req, res) => {
    const logs = queryAll('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100');
    res.json({ logs });
  });

  router.post('/users/:id/cheat', (req: AuthedRequest, res) => {
    const targetId = String(req.params.id || '');
    const target = queryOne<{ id: string; username: string }>('SELECT id, username FROM users WHERE id = ?', [targetId]);
    if (!target) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    const enabled = Boolean(req.body?.cheatEnabled);
    const config = normalizeMahjongCheatConfig(req.body?.cheatConfig);
    runSql(
      'UPDATE users SET cheat_enabled = ?, cheat_config_json = ? WHERE id = ?',
      [enabled ? 1 : 0, JSON.stringify(config), targetId],
      true
    );
    logAdminAudit(req.auth!.userId, req.auth!.username, 'SET_USER_CHEAT', target.username, `enabled=${enabled}`);
    res.json({ ok: true, cheatEnabled: enabled, cheatConfig: config });
  });

  // ==================== LLM AI Bot Management ====================
  router.post('/llm-bots/fetch-models', async (req: AuthedRequest, res) => {
    const rawBase = String(req.body?.baseUrl || '').trim();
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!rawBase) {
      res.status(400).json({ error: '请先填写 Base URL' });
      return;
    }
    const clean = rawBase.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
    const modelsUrl = clean.endsWith('/models') ? clean : `${clean}/models`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
      const r = await fetch(modelsUrl, { headers, signal: controller.signal });
      if (!r.ok) {
        res.status(400).json({ error: `拉取失败 (HTTP ${r.status})` });
        return;
      }
      const data = (await r.json()) as { data?: Array<{ id?: string }>; models?: Array<{ id?: string; name?: string }> };
      const ids = new Set<string>();
      if (Array.isArray(data?.data)) {
        for (const item of data.data) {
          if (typeof item?.id === 'string' && item.id.trim()) ids.add(item.id.trim());
        }
      } else if (Array.isArray(data?.models)) {
        for (const item of data.models) {
          const val = item?.id || item?.name;
          if (typeof val === 'string' && val.trim()) ids.add(val.trim());
        }
      }
      const models = Array.from(ids).sort();
      res.json({ models });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '拉取模型列表失败' });
    } finally {
      clearTimeout(timer);
    }
  });

  router.post('/llm-bots/test', async (req: AuthedRequest, res) => {
    const rawBase = String(req.body?.baseUrl || '').trim();
    const apiKey = String(req.body?.apiKey || '').trim();
    const modelName = String(req.body?.modelName || '').trim();
    if (!rawBase || !modelName) {
      res.status(400).json({ ok: false, error: '请先填写 Base URL 和模型名称' });
      return;
    }
    const clean = rawBase.replace(/\/+$/, '').replace(/\/models$/i, '');
    const chatUrl = clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const start = Date.now();
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
      const r = await fetch(chatUrl, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: modelName,
          max_tokens: 12,
          temperature: 0,
          messages: [{ role: 'user', content: 'ping, reply OK' }],
        }),
      });
      const latencyMs = Date.now() - start;
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        res.status(400).json({ ok: false, error: `测试失败 (HTTP ${r.status}) ${text.slice(0, 120)}` });
        return;
      }
      const data = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const reply = String(data?.choices?.[0]?.message?.content || 'OK').trim().slice(0, 40);
      res.json({ ok: true, latencyMs, reply });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : '连接测试失败' });
    } finally {
      clearTimeout(timer);
    }
  });

  router.post('/llm-bots/upload-image', (req: AuthedRequest, res) => {
    const dataUrl = String(req.body?.dataUrl || '');
    const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) {
      res.status(400).json({ error: '无效的图片格式（仅支持 PNG/JPG/WebP）' });
      return;
    }
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: '图片大小不能超过 4MB' });
      return;
    }
    const dataDir = process.env.DATA_DIR || path.resolve(__dirname, '../../../data');
    const dir = path.join(dataDir, 'uploads', 'llm-bots');
    fs.mkdirSync(dir, { recursive: true });
    const filename = `${uuidv4()}.${ext}`;
    fs.writeFileSync(path.join(dir, filename), buf);
    res.json({ ok: true, url: `/uploads/llm-bots/${filename}` });
  });

  router.get('/llm-bots', (_req, res) => {
    res.json({ bots: listLlmBots() });
  });

  router.post('/llm-bots', (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: '角色名称必填' });
      return;
    }
    const bot = createLlmBot({
      name,
      enabled: req.body?.enabled !== false,
      avatarUrl: String(req.body?.avatarUrl || ''),
      portraitUrl: String(req.body?.portraitUrl || ''),
      baseUrl: String(req.body?.baseUrl || ''),
      apiKey: String(req.body?.apiKey || ''),
      modelName: String(req.body?.modelName || ''),
    });
    logAdminAudit(req.auth!.userId, req.auth!.username, 'CREATE_LLM_BOT', bot.name, `model=${bot.modelName}`);
    res.json({ ok: true, bot });
  });

  router.put('/llm-bots/:id', (req: AuthedRequest, res) => {
    const id = String(req.params.id || '');
    if (req.body?.name !== undefined && !String(req.body.name).trim()) {
      res.status(400).json({ error: '角色名称不能为空' });
      return;
    }
    const bot = updateLlmBot(id, {
      name: req.body?.name !== undefined ? String(req.body.name) : undefined,
      enabled: req.body?.enabled !== undefined ? Boolean(req.body.enabled) : undefined,
      avatarUrl: req.body?.avatarUrl !== undefined ? String(req.body.avatarUrl) : undefined,
      portraitUrl: req.body?.portraitUrl !== undefined ? String(req.body.portraitUrl) : undefined,
      baseUrl: req.body?.baseUrl !== undefined ? String(req.body.baseUrl) : undefined,
      apiKey: req.body?.apiKey !== undefined ? String(req.body.apiKey) : undefined,
      modelName: req.body?.modelName !== undefined ? String(req.body.modelName) : undefined,
    });
    if (!bot) {
      res.status(404).json({ error: '大模型AI角色不存在' });
      return;
    }
    logAdminAudit(req.auth!.userId, req.auth!.username, 'UPDATE_LLM_BOT', bot.name, `enabled=${bot.enabled}`);
    res.json({ ok: true, bot });
  });

  router.delete('/llm-bots/:id', (req: AuthedRequest, res) => {
    const id = String(req.params.id || '');
    const ok = deleteLlmBot(id);
    if (!ok) {
      res.status(404).json({ error: '大模型AI角色不存在' });
      return;
    }
    logAdminAudit(req.auth!.userId, req.auth!.username, 'DELETE_LLM_BOT', id, '');
    res.json({ ok: true });
  });

  return router;
}
