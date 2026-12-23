import initSqlJs, { Database, SqlValue } from 'sql.js';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import {
  AnnouncementDisplayType,
  AnnouncementItem,
  CHARACTERS,
  COSMETICS,
  CharacterId,
  STARTER_CHARACTER_IDS,
  STARTER_COSMETIC_IDS,
  SystemConfig,
  LlmBotProfile,
  PublicLlmBotProfile,
  MahjongCheatConfig,
  MahjongCheatDealTier,
  MahjongCheatFanRoute,
} from '@guobiao/shared';

const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '../../data');
const DB_PATH = path.join(DATA_DIR, 'mahjong.sqlite');

let db: Database;

export function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function saveDb(): void {
  if (!db) return;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const data = db.export();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data));
  fs.renameSync(tmpPath, DB_PATH);
}

export function queryAll<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): T[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

export function queryOne<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function runSql(sql: string, params: SqlValue[] = [], persist = true): void {
  db.run(sql, params);
  if (persist) saveDb();
}

export function getRankName(coins: number, totalWins: number): string {
  if (coins >= 100000 || totalWins >= 100) return '帝爱雀神';
  if (coins >= 50000 || totalWins >= 50) return '绝命雀圣';
  if (coins >= 25000 || totalWins >= 25) return '雀豪三段';
  if (coins >= 12000 || totalWins >= 10) return '雀豪一段';
  if (coins >= 5000 || totalWins >= 3) return '雀士二段';
  return '地下新秀';
}

export async function initDatabase(): Promise<void> {
  const SQL = await initSqlJs();
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    const fileBuf = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuf);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      nickname TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'player',
      coins INTEGER NOT NULL DEFAULT 3000,
      pachinko_balls INTEGER NOT NULL DEFAULT 0,
      banned INTEGER NOT NULL DEFAULT 0,
      equipped_character TEXT NOT NULL DEFAULT 'kaiji',
      equipped_table_mat TEXT NOT NULL DEFAULT 'mat_emerald_noir',
      equipped_tile_back TEXT NOT NULL DEFAULT 'back_jade_classic',
      equipped_avatar_frame TEXT NOT NULL DEFAULT 'frame_steel_edge',
      total_games INTEGER NOT NULL DEFAULT 0,
      total_wins INTEGER NOT NULL DEFAULT 0,
      self_draw_wins INTEGER NOT NULL DEFAULT 0,
      highest_fan INTEGER NOT NULL DEFAULT 0,
      highest_fan_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_unlocks (
      user_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      item_id TEXT NOT NULL,
      unlocked_at TEXT NOT NULL,
      PRIMARY KEY (user_id, item_type, item_id)
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bankruptcy_claims (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      claim_date TEXT NOT NULL,
      amount INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_checkins (
      user_id TEXT NOT NULL,
      checkin_date TEXT NOT NULL,
      reward INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, checkin_date)
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      hand_number INTEGER NOT NULL,
      round_wind INTEGER NOT NULL,
      is_draw INTEGER NOT NULL DEFAULT 0,
      winner_user_id TEXT,
      winner_nickname TEXT,
      winner_character TEXT,
      win_type TEXT NOT NULL,
      total_fan INTEGER NOT NULL DEFAULT 0,
      fans_json TEXT NOT NULL,
      base_bet INTEGER NOT NULL,
      replay_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS match_players (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      user_id TEXT,
      seat_index INTEGER NOT NULL,
      nickname TEXT NOT NULL,
      is_bot INTEGER NOT NULL DEFAULT 0,
      ai_difficulty TEXT,
      character_id TEXT NOT NULL,
      coin_delta INTEGER NOT NULL,
      score_delta INTEGER NOT NULL,
      is_winner INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      display_types_json TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      popup_frequency TEXT NOT NULL DEFAULT 'once',
      marquee_repeat INTEGER NOT NULL DEFAULT 2,
      start_at TEXT,
      end_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcement_reads (
      user_id TEXT NOT NULL,
      announcement_id TEXT NOT NULL,
      read_date TEXT NOT NULL,
      PRIMARY KEY (user_id, announcement_id, read_date)
    );

    CREATE TABLE IF NOT EXISTS pachinko_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      balls_delta INTEGER NOT NULL,
      coins_delta INTEGER NOT NULL,
      outcome TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friends (
      user_id TEXT NOT NULL,
      friend_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY,
      from_user_id TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_gift_notifications (
      id TEXT PRIMARY KEY,
      to_user_id TEXT NOT NULL,
      from_user_id TEXT NOT NULL,
      from_nickname TEXT NOT NULL,
      from_character_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      delivered INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS dice_match_records (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      round_number INTEGER NOT NULL,
      max_bet INTEGER NOT NULL,
      dealer_nickname TEXT NOT NULL,
      player_count INTEGER NOT NULL,
      participant_ids TEXT NOT NULL,
      replay_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS llm_bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      avatar_url TEXT NOT NULL DEFAULT '',
      portrait_url TEXT NOT NULL DEFAULT '',
      base_url TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      model_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      admin_username TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  try { db.run('ALTER TABLE matches ADD COLUMN replay_json TEXT'); } catch {}


  // Safe migration for existing DBs
  try {
    db.run('ALTER TABLE users ADD COLUMN pachinko_balls INTEGER NOT NULL DEFAULT 0');
  } catch {
    // column already exists
  }
  try {
    db.run('ALTER TABLE users ADD COLUMN pachinko_jackpot INTEGER NOT NULL DEFAULT 100000');
  } catch {
    // column already exists
  }
  try {
    db.run("ALTER TABLE users ADD COLUMN pachinko_jackpot_date TEXT NOT NULL DEFAULT ''");
  } catch {
    // column already exists
  }
  try {
    db.run('ALTER TABLE users ADD COLUMN cheat_enabled INTEGER NOT NULL DEFAULT 0');
  } catch {
    // column already exists
  }
  try {
    db.run("ALTER TABLE users ADD COLUMN cheat_config_json TEXT NOT NULL DEFAULT '{}'");
  } catch {
    // column already exists
  }

  // Seed default system config if absent
  const defaultPrices: Record<string, number> = {};
  for (const c of CHARACTERS) defaultPrices[c.id] = c.price;

  const defaults: Record<string, string> = {
    initialCoins: '3000',
    dailyBankruptcyAmount: '1500',
    dailyBankruptcyLimit: '3',
    dailyCheckinReward: '500',
    allowRegistration: 'true',
    maintenanceMode: 'false',
    maintenanceMessage: '帝爱地下雀庄正在紧急升级维护，请稍后再试。',
    pachinkoJackpot: '68500',
    characterPrices: JSON.stringify(defaultPrices),
  };

  for (const [k, v] of Object.entries(defaults)) {
    const existing = queryOne('SELECT key FROM system_config WHERE key = ?', [k]);
    if (!existing) {
      runSql('INSERT INTO system_config (key, value) VALUES (?, ?)', [k, v], false);
    }
  }

  // Seed default admin account if absent (admin / admin123)
  const adminExists = queryOne('SELECT id FROM users WHERE username = ?', ['admin']);
  if (!adminExists) {
    const adminId = uuidv4();
    const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'admin123', 10);
    const now = new Date().toISOString();
    runSql(
      `INSERT INTO users (id, username, password_hash, nickname, role, coins, equipped_character, created_at)
       VALUES (?, ?, ?, ?, 'admin', 99999, 'hyoudou', ?)`,
      [adminId, 'admin', hash, '帝爱总管', now],
      false
    );
    // Unlock all characters & cosmetics for admin
    for (const c of CHARACTERS) {
      runSql(
        'INSERT OR IGNORE INTO user_unlocks (user_id, item_type, item_id, unlocked_at) VALUES (?, ?, ?, ?)',
        [adminId, 'character', c.id, now],
        false
      );
    }
    for (const cid of STARTER_COSMETIC_IDS) {
      runSql(
        'INSERT OR IGNORE INTO user_unlocks (user_id, item_type, item_id, unlocked_at) VALUES (?, ?, ?, ?)',
        [adminId, 'cosmetic', cid, now],
        false
      );
    }
  }

  // Seed a welcome player account for testing/demo if absent (kaiji_demo / 123456)
  const demoExists = queryOne('SELECT id FROM users WHERE username = ?', ['kaiji_demo']);
  if (!demoExists) {
    const uid = uuidv4();
    const hash = bcrypt.hashSync('123456', 10);
    const now = new Date().toISOString();
    runSql(
      `INSERT INTO users (id, username, password_hash, nickname, role, coins, equipped_character, created_at)
       VALUES (?, ?, ?, ?, 'player', 6000, 'kaiji', ?)`,
      [uid, 'kaiji_demo', hash, '伊藤开司', now],
      false
    );
    grantStarterUnlocks(uid, now);
  }

  // Seed initial welcome announcement if none exist
  const annCount = queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM announcements');
  if (!annCount || annCount.cnt === 0) {
    runSql(
      `INSERT INTO announcements (id, title, content, display_types_json, priority, pinned, popup_frequency, marquee_repeat, active, created_at)
       VALUES (?, ?, ?, ?, 10, 1, 'once', 2, 1, ?)`,
      [
        uuidv4(),
        '欢迎踏入《绝命雀局》国标麻将地下雀庄',
        '1. 本服采用完整 144 张国标 81 番规则（8 番起胡，含 8 张花牌）。\n2. 初始免费赠送【伊藤开司】与【远藤勇次】两位角色，其余原著角色可通过赢取金币解锁。\n3. 金币输至负数时，系统将自动发放每日破产补助，助你绝境逆转！',
        JSON.stringify(['center', 'marquee', 'popup']),
        new Date().toISOString(),
      ],
      false
    );
  }

  saveDb();
}

export function grantStarterUnlocks(userId: string, now = new Date().toISOString()): void {
  for (const cid of STARTER_CHARACTER_IDS) {
    runSql(
      'INSERT OR IGNORE INTO user_unlocks (user_id, item_type, item_id, unlocked_at) VALUES (?, ?, ?, ?)',
      [userId, 'character', cid, now],
      false
    );
  }
  for (const cosId of STARTER_COSMETIC_IDS) {
    runSql(
      'INSERT OR IGNORE INTO user_unlocks (user_id, item_type, item_id, unlocked_at) VALUES (?, ?, ?, ?)',
      [userId, 'cosmetic', cosId, now],
      false
    );
  }
}

export function getSystemConfig(): SystemConfig {
  const rows = queryAll<{ key: string; value: string }>('SELECT key, value FROM system_config');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const defaultCharPrices: Record<string, number> = {};
  const defaultCharDiscounts: Record<string, number> = {};
  for (const c of CHARACTERS) {
    defaultCharPrices[c.id] = c.price;
    defaultCharDiscounts[c.id] = 100;
  }
  const defaultCosPrices: Record<string, number> = {};
  const defaultCosDiscounts: Record<string, number> = {};
  for (const cos of COSMETICS) {
    defaultCosPrices[cos.id] = cos.price;
    defaultCosDiscounts[cos.id] = 100;
  }

  const parseRecord = (raw: string | undefined, defaults: Record<string, number>) => {
    try {
      const parsed = JSON.parse(raw || '{}');
      return { ...defaults, ...parsed };
    } catch {
      return { ...defaults };
    }
  };

  const characterPrices = parseRecord(map.get('characterPrices'), defaultCharPrices) as Record<CharacterId, number>;
  const characterDiscounts = parseRecord(map.get('characterDiscounts'), defaultCharDiscounts) as Record<CharacterId, number>;
  const cosmeticPrices = parseRecord(map.get('cosmeticPrices'), defaultCosPrices) as Record<string, number>;
  const cosmeticDiscounts = parseRecord(map.get('cosmeticDiscounts'), defaultCosDiscounts) as Record<string, number>;

  return {
    initialCoins: Number(map.get('initialCoins') ?? 3000),
    dailyBankruptcyAmount: Number(map.get('dailyBankruptcyAmount') ?? 1500),
    dailyBankruptcyLimit: Number(map.get('dailyBankruptcyLimit') ?? 3),
    dailyCheckinReward: Number(map.get('dailyCheckinReward') ?? 500),
    pachinkoRtp: (() => {
      const raw = Number(map.get('pachinkoRtp') ?? 1.2);
      return Number.isFinite(raw) && raw >= 0.01 ? Math.min(100, raw) : 1.2;
    })(),
    allowRegistration: map.get('allowRegistration') !== 'false',
    maintenanceMode: map.get('maintenanceMode') === 'true',
    maintenanceMessage: map.get('maintenanceMessage') || '系统维护中，请稍后再试。',
    characterPrices,
    characterDiscounts,
    cosmeticPrices,
    cosmeticDiscounts,
    livekitUrl: (map.get('livekitUrl') || '').trim(),
    livekitApiKey: (map.get('livekitApiKey') || '').trim(),
    livekitApiSecret: (map.get('livekitApiSecret') || '').trim(),
  };
}

export function updateSystemConfig(patch: Partial<SystemConfig>): SystemConfig {
  const entries: [string, string][] = [];
  if (patch.initialCoins !== undefined) entries.push(['initialCoins', String(Math.max(0, Math.floor(patch.initialCoins)))]);
  if (patch.dailyBankruptcyAmount !== undefined) entries.push(['dailyBankruptcyAmount', String(Math.max(0, Math.floor(patch.dailyBankruptcyAmount)))]);
  if (patch.dailyBankruptcyLimit !== undefined) entries.push(['dailyBankruptcyLimit', String(Math.max(0, Math.floor(patch.dailyBankruptcyLimit)))]);
  if (patch.dailyCheckinReward !== undefined) entries.push(['dailyCheckinReward', String(Math.max(0, Math.floor(patch.dailyCheckinReward)))]);
  if (patch.pachinkoRtp !== undefined) {
    const rtp = Number(patch.pachinkoRtp);
    if (Number.isFinite(rtp)) {
      entries.push(['pachinkoRtp', String(Math.max(0.01, Math.min(100, rtp)))]);
    }
  }
  if (patch.allowRegistration !== undefined) entries.push(['allowRegistration', patch.allowRegistration ? 'true' : 'false']);
  if (patch.maintenanceMode !== undefined) entries.push(['maintenanceMode', patch.maintenanceMode ? 'true' : 'false']);
  if (patch.maintenanceMessage !== undefined) entries.push(['maintenanceMessage', String(patch.maintenanceMessage)]);
  const clampDiscountMap = (m: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(m)) {
      const n = Math.floor(Number(v));
      out[k] = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 100;
    }
    return out;
  };
  const clampPriceMap = (m: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(m)) {
      const n = Math.floor(Number(v));
      out[k] = Number.isFinite(n) ? Math.max(0, n) : 0;
    }
    return out;
  };
  if (patch.characterPrices !== undefined) entries.push(['characterPrices', JSON.stringify(clampPriceMap(patch.characterPrices))]);
  if (patch.characterDiscounts !== undefined) entries.push(['characterDiscounts', JSON.stringify(clampDiscountMap(patch.characterDiscounts))]);
  if (patch.cosmeticPrices !== undefined) entries.push(['cosmeticPrices', JSON.stringify(clampPriceMap(patch.cosmeticPrices))]);
  if (patch.cosmeticDiscounts !== undefined) entries.push(['cosmeticDiscounts', JSON.stringify(clampDiscountMap(patch.cosmeticDiscounts))]);
  if (patch.livekitUrl !== undefined) entries.push(['livekitUrl', String(patch.livekitUrl).trim()]);
  if (patch.livekitApiKey !== undefined) entries.push(['livekitApiKey', String(patch.livekitApiKey).trim()]);
  if (patch.livekitApiSecret !== undefined) entries.push(['livekitApiSecret', String(patch.livekitApiSecret).trim()]);

  for (const [k, v] of entries) {
    runSql(
      'INSERT INTO system_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [k, v],
      false
    );
  }
  saveDb();
  return getSystemConfig();
}

export function getBankruptcyUsedToday(userId: string): number {
  const row = queryOne<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM bankruptcy_claims WHERE user_id = ? AND claim_date = ?',
    [userId, getTodayStr()]
  );
  return row ? Number(row.cnt) : 0;
}

export function tryTriggerBankruptcySubsidy(userId: string): {
  triggered: boolean;
  amount: number;
  newCoins: number;
  remainingToday: number;
} {
  const user = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [userId]);
  if (!user) return { triggered: false, amount: 0, newCoins: 0, remainingToday: 0 };
  if (user.coins >= 0) {
    const cfg = getSystemConfig();
    const used = getBankruptcyUsedToday(userId);
    return {
      triggered: false,
      amount: 0,
      newCoins: user.coins,
      remainingToday: Math.max(0, cfg.dailyBankruptcyLimit - used),
    };
  }

  const cfg = getSystemConfig();
  const used = getBankruptcyUsedToday(userId);
  if (used >= cfg.dailyBankruptcyLimit || cfg.dailyBankruptcyAmount <= 0) {
    return { triggered: false, amount: 0, newCoins: user.coins, remainingToday: 0 };
  }

  // Reset negative debt to 0 and grant daily subsidy
  const newCoins = cfg.dailyBankruptcyAmount;
  const now = new Date().toISOString();
  runSql('UPDATE users SET coins = ? WHERE id = ?', [newCoins, userId], false);
  runSql(
    'INSERT INTO bankruptcy_claims (id, user_id, claim_date, amount, created_at) VALUES (?, ?, ?, ?, ?)',
    [uuidv4(), userId, getTodayStr(), cfg.dailyBankruptcyAmount, now],
    true
  );

  return {
    triggered: true,
    amount: cfg.dailyBankruptcyAmount,
    newCoins,
    remainingToday: Math.max(0, cfg.dailyBankruptcyLimit - (used + 1)),
  };
}

export function getActiveAnnouncements(userId?: string): AnnouncementItem[] {
  const now = new Date().toISOString();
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
  }>(
    `SELECT * FROM announcements
     WHERE active = 1
       AND (start_at IS NULL OR start_at = '' OR start_at <= ?)
       AND (end_at IS NULL OR end_at = '' OR end_at >= ?)
     ORDER BY pinned DESC, priority DESC, created_at DESC`,
    [now, now]
  );

  const readSet = new Set<string>();
  const readTodaySet = new Set<string>();
  if (userId) {
    const today = getTodayStr();
    const reads = queryAll<{ announcement_id: string; read_date: string }>(
      'SELECT announcement_id, read_date FROM announcement_reads WHERE user_id = ?',
      [userId]
    );
    for (const r of reads) {
      readSet.add(r.announcement_id);
      if (r.read_date === today) readTodaySet.add(r.announcement_id);
    }
  }

  return rows.map((r) => {
    let displayTypes: AnnouncementDisplayType[] = ['center'];
    try {
      displayTypes = JSON.parse(r.display_types_json);
    } catch {
      displayTypes = ['center'];
    }
    const freq = r.popup_frequency === 'daily' ? 'daily' : 'once';
    const isRead = freq === 'daily' ? readTodaySet.has(r.id) : readSet.has(r.id);
    return {
      id: r.id,
      title: r.title,
      content: r.content,
      displayTypes,
      priority: r.priority,
      pinned: r.pinned === 1,
      popupFrequency: freq,
      marqueeRepeat: r.marquee_repeat,
      startAt: r.start_at,
      endAt: r.end_at,
      active: r.active === 1,
      createdAt: r.created_at,
      isRead,
    };
  });
}

export function logAdminAudit(
  adminId: string,
  adminUsername: string,
  action: string,
  target: string,
  details: string
): void {
  runSql(
    'INSERT INTO admin_audit_logs (id, admin_id, admin_username, action, target, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [uuidv4(), adminId, adminUsername, action, target, details, new Date().toISOString()]
  );
}

export function areFriends(userA: string, userB: string): boolean {
  const row = queryOne<{ c: number }>(
    'SELECT 1 as c FROM friends WHERE user_id = ? AND friend_id = ?',
    [userA, userB]
  );
  return Boolean(row);
}

export function getFriendIds(userId: string): string[] {
  return queryAll<{ friend_id: string }>(
    'SELECT friend_id FROM friends WHERE user_id = ? ORDER BY created_at DESC',
    [userId]
  ).map((r) => r.friend_id);
}

export function addFriendship(userA: string, userB: string): void {
  const now = new Date().toISOString();
  runSql(
    'INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)',
    [userA, userB, now],
    false
  );
  runSql(
    'INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)',
    [userB, userA, now],
    false
  );
  saveDb();
}

export function removeFriendship(userA: string, userB: string): void {
  runSql('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', [
    userA, userB, userB, userA,
  ]);
}

export const DEFAULT_MAHJONG_CHEAT_CONFIG: MahjongCheatConfig = {
  dealTier: 'off',
  dealBoostPct: 100,
  drawBoostPct: 0,
  fanRoute: 'off',
  noDealIn: false,
  xrayHands: false,
};

const VALID_DEAL_TIERS: MahjongCheatDealTier[] = ['off', 'good', 'tenpai', 'tianhu'];
const VALID_FAN_ROUTES: MahjongCheatFanRoute[] = [
  'off',
  'thirteen_orphans',
  'nine_gates',
  'big_four_winds',
  'big_three_dragons',
  'all_green',
  'seven_shifted_pairs',
  'all_terminals',
  'all_honors',
  'little_four_winds',
  'little_three_dragons',
  'full_flush',
  'seven_pairs',
  'all_pungs',
];

export function normalizeMahjongCheatConfig(raw: unknown): MahjongCheatConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const dealTier = VALID_DEAL_TIERS.includes(obj.dealTier as MahjongCheatDealTier)
    ? (obj.dealTier as MahjongCheatDealTier)
    : 'off';
  const fanRoute = VALID_FAN_ROUTES.includes(obj.fanRoute as MahjongCheatFanRoute)
    ? (obj.fanRoute as MahjongCheatFanRoute)
    : 'off';
  const dealPctNum = obj.dealBoostPct === undefined ? 100 : Number(obj.dealBoostPct);
  const dealBoostPct = Number.isFinite(dealPctNum) ? Math.max(0, Math.min(100, Math.round(dealPctNum))) : 100;
  const pctNum = Number(obj.drawBoostPct);
  const drawBoostPct = Number.isFinite(pctNum) ? Math.max(0, Math.min(100, Math.round(pctNum))) : 0;
  return {
    dealTier,
    dealBoostPct,
    drawBoostPct,
    fanRoute,
    noDealIn: Boolean(obj.noDealIn),
    xrayHands: Boolean(obj.xrayHands),
  };
}

export function getUserCheatState(userId: string): { enabled: boolean; config: MahjongCheatConfig } {
  const row = queryOne<{ cheat_enabled: number; cheat_config_json: string }>(
    'SELECT cheat_enabled, cheat_config_json FROM users WHERE id = ?',
    [userId]
  );
  if (!row || row.cheat_enabled !== 1) {
    return { enabled: false, config: { ...DEFAULT_MAHJONG_CHEAT_CONFIG } };
  }
  try {
    return {
      enabled: true,
      config: normalizeMahjongCheatConfig(JSON.parse(row.cheat_config_json || '{}')),
    };
  } catch {
    return { enabled: true, config: { ...DEFAULT_MAHJONG_CHEAT_CONFIG } };
  }
}


// ==================== LLM AI Bot Profiles ====================
interface LlmBotDbRow {
  id: string;
  name: string;
  enabled: number;
  avatar_url: string;
  portrait_url: string;
  base_url: string;
  api_key: string;
  model_name: string;
  created_at: string;
}

function mapLlmBotRow(r: LlmBotDbRow): LlmBotProfile {
  return {
    id: r.id,
    name: r.name,
    enabled: r.enabled === 1,
    avatarUrl: r.avatar_url || '',
    portraitUrl: r.portrait_url || '',
    baseUrl: r.base_url || '',
    apiKey: r.api_key || '',
    modelName: r.model_name || '',
    createdAt: r.created_at,
  };
}

export function listLlmBots(): LlmBotProfile[] {
  const rows = queryAll<LlmBotDbRow>('SELECT * FROM llm_bots ORDER BY created_at ASC');
  return rows.map(mapLlmBotRow);
}

export function listEnabledPublicLlmBots(): PublicLlmBotProfile[] {
  const rows = queryAll<LlmBotDbRow>(
    'SELECT id, name, avatar_url, portrait_url FROM llm_bots WHERE enabled = 1 ORDER BY created_at ASC'
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    avatarUrl: r.avatar_url || '',
    portraitUrl: r.portrait_url || '',
  }));
}

export function getLlmBotById(id: string): LlmBotProfile | null {
  const r = queryOne<LlmBotDbRow>('SELECT * FROM llm_bots WHERE id = ?', [id]);
  return r ? mapLlmBotRow(r) : null;
}

export function createLlmBot(input: {
  name: string;
  enabled?: boolean;
  avatarUrl?: string;
  portraitUrl?: string;
  baseUrl?: string;
  apiKey?: string;
  modelName?: string;
}): LlmBotProfile {
  const id = uuidv4();
  const createdAt = new Date().toISOString();
  runSql(
    `INSERT INTO llm_bots (id, name, enabled, avatar_url, portrait_url, base_url, api_key, model_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.name.trim(),
      input.enabled === false ? 0 : 1,
      (input.avatarUrl || '').trim(),
      (input.portraitUrl || '').trim(),
      (input.baseUrl || '').trim(),
      (input.apiKey || '').trim(),
      (input.modelName || '').trim(),
      createdAt,
    ],
    true
  );
  return getLlmBotById(id)!;
}

export function updateLlmBot(
  id: string,
  patch: Partial<{
    name: string;
    enabled: boolean;
    avatarUrl: string;
    portraitUrl: string;
    baseUrl: string;
    apiKey: string;
    modelName: string;
  }>
): LlmBotProfile | null {
  const existing = getLlmBotById(id);
  if (!existing) return null;
  runSql(
    `UPDATE llm_bots
     SET name = ?, enabled = ?, avatar_url = ?, portrait_url = ?, base_url = ?, api_key = ?, model_name = ?
     WHERE id = ?`,
    [
      patch.name !== undefined ? patch.name.trim() : existing.name,
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : (existing.enabled ? 1 : 0),
      patch.avatarUrl !== undefined ? patch.avatarUrl.trim() : (existing.avatarUrl || ''),
      patch.portraitUrl !== undefined ? patch.portraitUrl.trim() : (existing.portraitUrl || ''),
      patch.baseUrl !== undefined ? patch.baseUrl.trim() : existing.baseUrl,
      patch.apiKey !== undefined ? patch.apiKey.trim() : (existing.apiKey || ''),
      patch.modelName !== undefined ? patch.modelName.trim() : existing.modelName,
      id,
    ],
    true
  );
  return getLlmBotById(id);
}

export function deleteLlmBot(id: string): boolean {
  const existing = getLlmBotById(id);
  if (!existing) return false;
  runSql('DELETE FROM llm_bots WHERE id = ?', [id], true);
  return true;
}
