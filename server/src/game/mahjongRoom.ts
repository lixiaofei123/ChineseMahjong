import { isLiveKitConfigured } from '../voice/livekitToken';
import { v4 as uuidv4 } from 'uuid';
import {
  AI_DIFFICULTY_LABELS,
  AiDifficulty,
  BankruptcyEvent,
  CHARACTERS,
  CHARACTER_MAP,
  CharacterId,
  ClaimActionType,
  GameVfxEvent,
  MahjongCheatFanRoute,
  Meld,
  PendingClaimOption,
  PublicPlayerState,
  ReplayFrame,
  RoomRules,
  RoomHandHistoryItem,
  RoomStateSnapshot,
  RoundSettlement,
  SelfActionOption,
  TILE_LABELS,
  TileCode,
  WIND_NAMES,
  Wind,
  createFullDeck,
  evaluateMcrHand,
  findWaitingTiles,
  getRank,
  getSuit,
  isFlower,
  isSuitTile,
  shuffleDeck,
  sortTiles,
} from '@guobiao/shared';
import { chooseAiClaim, chooseAiDiscard } from './aiEngine';
import { askLlmClaim, askLlmDiscard, LlmDecisionContext } from './llmBotService';
import { getLlmBotById, queryOne, runSql, saveDb, tryTriggerBankruptcySubsidy, getUserCheatState } from '../db';

export interface SeatInternal {
  seatIndex: number;
  userId: string | null;
  isBot: boolean;
  aiDifficulty: AiDifficulty;
  llmBotId?: string;
  avatarUrl?: string;
  portraitUrl?: string;
  nickname: string;
  characterId: CharacterId;
  avatarFrame: string;
  coins: number;
  score: number;
  ready: boolean;
  connected: boolean;
  isAutoManaged: boolean;
  minimized: boolean;
  isTing: boolean;
  wind: Wind;
  hand: TileCode[];
  melds: Meld[];
  discards: TileCode[];
  flowers: TileCode[];
  lastDrawn: TileCode | null;
  disconnectTimer: NodeJS.Timeout | null;
}

export interface RoomBroadcaster {
  sendToUser: (userId: string, event: string, payload: unknown) => void;
  broadcastVfx: (roomId: string, vfx: GameVfxEvent) => void;
  broadcastChat: (roomId: string, msg: { seatIndex: number; nickname: string; characterId: CharacterId; text: string }) => void;
  broadcastGlobalMarquee: (title: string, content: string) => void;
}

const BOT_POOL: { characterId: CharacterId; nickname: string }[] = [
  { characterId: 'ohtsuki', nickname: '班长大槻' },
  { characterId: 'tonegawa', nickname: '利根川幸雄' },
  { characterId: 'ichijou', nickname: '一条圣也' },
  { characterId: 'hyoudou', nickname: '兵藤和尊' },
  { characterId: 'endou', nickname: '远藤勇次' },
  { characterId: 'kaiji', nickname: '伊藤开司' },
];

export class MahjongRoom {
  public readonly roomId: string;
  public readonly roomCode: string;
  public hostSeat = 0;
  public status: 'waiting' | 'ready_check' | 'playing' | 'round_end' | 'finished' = 'waiting';
  public rules: RoomRules;
  public roundWind: Wind = 0;
  public dealerSeat = 0;
  public handNumber = 0;
  public seats: SeatInternal[] = [];
  public wall: TileCode[] = [];
  public currentTurnSeat = 0;
  public turnDeadlineMs = 0;
  public lastDiscard: { seatIndex: number; tile: TileCode } | null = null;
  public settlement: RoundSettlement | null = null;
  public handHistory: RoomHandHistoryItem[] = [];
  public voiceSession: { mode: 'audio' | 'video'; hostUserId: string; hostNickname: string; participantIds: Set<string> } | null = null;
  public lastActivityAt = Date.now();

  private pendingClaimsBySeat = new Map<number, PendingClaimOption[]>();
  private chosenClaims = new Map<number, PendingClaimOption>();
  private pendingRobbingKong: {
    kongSeat: number;
    tile: TileCode;
    eligibleSeats: Map<number, PendingClaimOption[]>;
    chosen: Map<number, PendingClaimOption>;
  } | null = null;

  private turnTimer: NodeJS.Timeout | null = null;
  private claimTimer: NodeJS.Timeout | null = null;
  private nextRoundTimer: NodeJS.Timeout | null = null;
  private botTimer: NodeJS.Timeout | null = null;
  private llmTurnSeq = 0;
  private lastDrawWasKongReplacement = false;
  private totalDiscardsThisHand = 0;
  private anyMeldClaimedThisHand = false;
  private seatDrawCount = [0, 0, 0, 0];
  private pendingFlowerSeat: number | null = null;
  private replayFrames: ReplayFrame[] = [];

  constructor(
    roomCode: string,
    rules: RoomRules,
    private broadcaster: RoomBroadcaster
  ) {
    this.roomId = uuidv4();
    this.roomCode = roomCode;
    this.rules = { ...rules };
    for (let i = 0; i < 4; i++) {
      this.seats.push(this.createEmptySeat(i));
    }
  }

  private createEmptySeat(seatIndex: number): SeatInternal {
    return {
      seatIndex,
      userId: null,
      isBot: false,
      aiDifficulty: 'intermediate',
      nickname: '',
      characterId: 'kaiji',
      avatarFrame: 'frame_steel_edge',
      coins: 0,
      score: 0,
      ready: false,
      connected: false,
      isAutoManaged: false,
      minimized: false,
      isTing: false,
      wind: seatIndex as Wind,
      hand: [],
      melds: [],
      discards: [],
      flowers: [],
      lastDrawn: null,
      disconnectTimer: null,
    };
  }

  public get totalHands(): number {
    return this.rules.circles * 4;
  }

  public isEmptySeat(seatIndex: number): boolean {
    const s = this.seats[seatIndex];
    return !s.userId && !s.isBot;
  }

  public findSeatByUserId(userId: string): number {
    return this.seats.findIndex((s) => s.userId === userId);
  }

  public getHumanCount(): number {
    return this.seats.filter((s) => !s.isBot && s.userId !== null).length;
  }

  public getConnectedHumanCount(): number {
    return this.seats.filter((s) => !s.isBot && s.userId !== null && s.connected).length;
  }

  public joinPlayer(user: {
    id: string;
    nickname: string;
    characterId: CharacterId;
    avatarFrame: string;
    coins: number;
  }): { ok: boolean; seatIndex?: number; error?: string } {
    this.lastActivityAt = Date.now();
    // Rejoin if already seated
    const existing = this.findSeatByUserId(user.id);
    if (existing !== -1) {
      const s = this.seats[existing];
      s.connected = true;
      s.minimized = false;
      s.coins = user.coins;
      s.characterId = user.characterId;
      s.avatarFrame = user.avatarFrame;
      if (s.disconnectTimer) {
        clearTimeout(s.disconnectTimer);
        s.disconnectTimer = null;
      }
      this.syncAll();
      return { ok: true, seatIndex: existing };
    }

    if (this.status !== 'waiting') {
      return { ok: false, error: '该房间已开局，无法中途加入' };
    }

    if (this.rules.baseBet > 0 && user.coins < 0) {
      return { ok: false, error: '金币不足，请先领取补助或进入 0 底分练习房' };
    }

    const emptyIdx = this.seats.findIndex((_, i) => this.isEmptySeat(i));
    if (emptyIdx === -1) {
      return { ok: false, error: '房间已满' };
    }

    const hadHumans = this.getHumanCount() > 0;
    const seat = this.seats[emptyIdx];
    seat.userId = user.id;
    seat.isBot = false;
    seat.nickname = user.nickname;
    seat.characterId = user.characterId;
    seat.avatarFrame = user.avatarFrame;
    seat.coins = user.coins;
    seat.score = 0;
    seat.ready = true;
    seat.connected = true;
    seat.isAutoManaged = false;

    if (!hadHumans) this.hostSeat = emptyIdx;
    this.syncAll();
    return { ok: true, seatIndex: emptyIdx };
  }

  public addOrUpdateBot(
    requesterSeat: number,
    targetSeat: number,
    difficulty: AiDifficulty,
    llmBotId?: string
  ): { ok: boolean; error?: string } {
    if (this.status !== 'waiting') return { ok: false, error: '牌局已开始，无法调整AI' };
    if (requesterSeat !== this.hostSeat) return { ok: false, error: '只有房主可以配置AI机器人' };
    if (targetSeat < 0 || targetSeat > 3) return { ok: false, error: '无效座位号' };
    const seat = this.seats[targetSeat];
    if (seat.userId) return { ok: false, error: '该座位已有真人玩家' };

    const usedChars = new Set(
      this.seats
        .filter((s, idx) => idx !== targetSeat && (s.userId || s.isBot))
        .map((s) => s.characterId)
    );
    const pick = BOT_POOL.find((b) => !usedChars.has(b.characterId)) || BOT_POOL[targetSeat % BOT_POOL.length];

    seat.isBot = true;
    seat.userId = null;
    seat.aiDifficulty = difficulty;
    seat.characterId = seat.characterId && seat.nickname ? seat.characterId : pick.characterId;

    if (difficulty === 'llm' && llmBotId) {
      const llmBot = getLlmBotById(llmBotId);
      if (!llmBot || !llmBot.enabled) {
        return { ok: false, error: '该大模型AI角色未启用或不存在' };
      }
      seat.llmBotId = llmBot.id;
      seat.nickname = llmBot.name;
      seat.avatarUrl = llmBot.avatarUrl || undefined;
      seat.portraitUrl = llmBot.portraitUrl || undefined;
      seat.avatarFrame = 'frame_imperial_crown';
      seat.coins = 80000;
    } else {
      seat.llmBotId = undefined;
      seat.avatarUrl = undefined;
      seat.portraitUrl = undefined;
      seat.nickname = `${CHARACTER_MAP[seat.characterId].name}`;
      seat.avatarFrame =
        difficulty === 'master'
          ? 'frame_imperial_crown'
          : difficulty === 'intermediate'
            ? 'frame_crimson_flame'
            : 'frame_steel_edge';
      seat.coins = difficulty === 'master' ? 50000 : difficulty === 'intermediate' ? 20000 : 8000;
    }
    seat.score = 0;
    seat.ready = true;
    seat.connected = true;
    seat.isAutoManaged = false;

    this.lastActivityAt = Date.now();
    this.syncAll();
    return { ok: true };
  }

  public removeSeatOccupant(requesterSeat: number, targetSeat: number): { ok: boolean; error?: string } {
    if (this.status !== 'waiting') return { ok: false, error: '牌局进行中无法移除座位' };
    if (requesterSeat !== this.hostSeat) return { ok: false, error: '只有房主可以操作' };
    if (targetSeat === this.hostSeat) return { ok: false, error: '不能移除自己' };
    if (targetSeat < 0 || targetSeat > 3) return { ok: false, error: '无效座位' };
    const prevUserId = this.seats[targetSeat].userId;
    this.seats[targetSeat] = this.createEmptySeat(targetSeat);
    if (prevUserId) {
      this.broadcaster.sendToUser(prevUserId, 'room:kicked', { reason: '你已被房主请出房间' });
    }
    this.syncAll();
    return { ok: true };
  }

  public updateRules(requesterSeat: number, patch: Partial<RoomRules>): { ok: boolean; error?: string } {
    if (this.status !== 'waiting') return { ok: false, error: '开局后无法修改规则' };
    if (requesterSeat !== this.hostSeat) return { ok: false, error: '只有房主可以修改规则' };
    if (patch.circles === 1 || patch.circles === 4) this.rules.circles = patch.circles;
    if (patch.turnTimeoutSec !== undefined && [15, 30, 60, 120, 300].includes(patch.turnTimeoutSec)) this.rules.turnTimeoutSec = patch.turnTimeoutSec;
    if (patch.includeFlowers !== undefined) this.rules.includeFlowers = Boolean(patch.includeFlowers);
    if (patch.baseBet !== undefined && [0, 10, 50, 100].includes(patch.baseBet)) {
      this.rules.baseBet = patch.baseBet;
    }
    if (patch.extendedRules !== undefined) {
      this.rules.extendedRules = Boolean(patch.extendedRules);
      if (!this.rules.extendedRules) {
        this.rules.minFan = 8;
      }
    }
    if (this.rules.extendedRules && patch.minFan !== undefined && [1, 2, 4, 8].includes(patch.minFan)) {
      this.rules.minFan = patch.minFan;
    } else if (!this.rules.extendedRules) {
      this.rules.minFan = 8;
    }
    this.lastActivityAt = Date.now();
    this.syncAll();
    return { ok: true };
  }

  public startVoiceSession(userId: string, nickname: string, mode: 'audio' | 'video' = 'audio'): { ok: boolean; alreadyActive?: boolean; error?: string } {
    if (this.findSeatByUserId(userId) === -1) return { ok: false, error: '你不在此房间中' };
    if (this.voiceSession) {
      this.voiceSession.participantIds.add(userId);
      return { ok: true, alreadyActive: true };
    }
    this.voiceSession = {
      mode,
      hostUserId: userId,
      hostNickname: nickname,
      participantIds: new Set([userId]),
    };
    return { ok: true, alreadyActive: false };
  }

  public joinVoiceSession(userId: string): { ok: boolean; error?: string } {
    if (this.findSeatByUserId(userId) === -1) return { ok: false, error: '你不在此房间中' };
    if (!this.voiceSession) return { ok: false, error: '当前房间未开启语音会话' };
    this.voiceSession.participantIds.add(userId);
    return { ok: true };
  }

  public leaveVoiceSession(userId: string): { ended: boolean; affectedUserIds: string[] } {
    if (!this.voiceSession) return { ended: false, affectedUserIds: [] };
    this.voiceSession.participantIds.delete(userId);
    if (this.voiceSession.hostUserId === userId || this.voiceSession.participantIds.size === 0) {
      const affected = Array.from(this.voiceSession.participantIds);
      this.voiceSession = null;
      return { ended: true, affectedUserIds: affected };
    }
    return { ended: false, affectedUserIds: [] };
  }

  public endVoiceSession(userId: string): { ok: boolean; affectedUserIds?: string[]; error?: string } {
    if (!this.voiceSession) return { ok: true, affectedUserIds: [] };
    if (this.voiceSession.hostUserId !== userId) {
      return { ok: false, error: '只有语音发起人可以结束整个语音会话' };
    }
    const affected = Array.from(this.voiceSession.participantIds);
    this.voiceSession = null;
    return { ok: true, affectedUserIds: affected };
  }

  private cleanupVoiceOnPlayerExit(userId: string, reason: string): void {
    if (!this.voiceSession) return;
    const wasIn = this.voiceSession.participantIds.has(userId) || this.voiceSession.hostUserId === userId;
    if (!wasIn) return;
    const res = this.leaveVoiceSession(userId);
    if (res.ended) {
      for (const s of this.seats) {
        if (s.userId && s.connected) {
          this.broadcaster.sendToUser(s.userId, 'voice:ended', { reason });
        }
      }
    }
  }

  public leavePlayer(userId: string): boolean {
    this.cleanupVoiceOnPlayerExit(userId, '语音发起人已离开房间，语音会话结束');
    const idx = this.findSeatByUserId(userId);
    if (idx === -1) return false;
    const seat = this.seats[idx];
    if (seat.disconnectTimer) {
      clearTimeout(seat.disconnectTimer);
      seat.disconnectTimer = null;
    }

    if (this.status === 'waiting' || this.status === 'finished') {
      this.seats[idx] = this.createEmptySeat(idx);
      if (this.hostSeat === idx) {
        const nextHuman = this.seats.findIndex((s) => !s.isBot && s.userId !== null);
        if (nextHuman !== -1) this.hostSeat = nextHuman;
      }
      this.syncAll();
      return true;
    }

    // Mid-game explicit exit -> convert seat to AI bot so human count decrements cleanly
    seat.userId = null;
    seat.isBot = true;
    seat.aiDifficulty = 'intermediate';
    seat.connected = false;
    seat.isAutoManaged = true;
    this.migrateHostIfNeeded(idx);
    if (this.getHumanCount() > 0) {
      this.syncAll();
      this.scheduleCurrentTurnActionIfBotOrAuto();
    }
    return true;
  }

  public handleDisconnect(userId: string): void {
    this.cleanupVoiceOnPlayerExit(userId, '语音发起人已断线，语音会话结束');
    const idx = this.findSeatByUserId(userId);
    if (idx === -1) return;
    const seat = this.seats[idx];
    seat.connected = false;
    this.migrateHostIfNeeded(idx);

    if (this.status === 'playing') {
      if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
      // 10s grace period before automatic AI takeover
      seat.disconnectTimer = setTimeout(() => {
        if (!seat.connected && this.status === 'playing') {
          seat.isAutoManaged = true;
          this.syncAll();
          this.scheduleCurrentTurnActionIfBotOrAuto();
        }
      }, 10000);
    }
    this.syncAll();
  }

  public setMinimized(userId: string, minimized: boolean): void {
    const idx = this.findSeatByUserId(userId);
    if (idx === -1) return;
    const seat = this.seats[idx];
    seat.minimized = minimized;
    if (minimized) {
      seat.isAutoManaged = true;
      this.scheduleCurrentTurnActionIfBotOrAuto();
    }
  }

  public setAutoManage(userId: string, enabled: boolean): void {
    const idx = this.findSeatByUserId(userId);
    if (idx === -1) return;
    this.seats[idx].isAutoManaged = enabled;
    this.syncAll();
    if (enabled) {
      this.scheduleCurrentTurnActionIfBotOrAuto();
    }
  }

  private migrateHostIfNeeded(disconnectedSeat: number): void {
    if (this.hostSeat !== disconnectedSeat) return;
    const nextOnline = this.seats.findIndex((s) => !s.isBot && s.userId && s.connected);
    if (nextOnline !== -1) this.hostSeat = nextOnline;
  }

  public startGame(requesterSeat: number, skipReadyCheck = false): { ok: boolean; error?: string } {
    if (this.status !== 'waiting') return { ok: false, error: '牌局已开始' };
    if (requesterSeat !== this.hostSeat) return { ok: false, error: '只有房主可以开始牌局' };

    // Auto-fill any empty seats with intermediate bots so 4 seats are always full
    for (let i = 0; i < 4; i++) {
      if (this.isEmptySeat(i)) {
        this.addOrUpdateBot(requesterSeat, i, 'intermediate');
      }
    }

    this.handNumber = 0;
    this.roundWind = 0;
    this.dealerSeat = 0;
    for (const s of this.seats) {
      s.score = 0;
      s.hand = [];
      s.melds = [];
      s.discards = [];
      s.flowers = [];
      s.isTing = false;
      s.ready = s.isBot ? true : skipReadyCheck;
    }

    if (skipReadyCheck) {
      this.startNextHand();
      return { ok: true };
    }

    // Enter ready_check on the table: all non-AI humans must mark themselves ready before hand 1 starts
    this.status = 'ready_check';
    this.settlement = null;
    this.syncAll();
    return { ok: true };
  }

  private getFanRouteTemplate(route: MahjongCheatFanRoute): TileCode[] | null {
    switch (route) {
      case 'thirteen_orphans':
        return ['W1','W9','T1','T9','B1','B9','F1','F2','F3','F4','J1','J2','J3','W1'];
      case 'nine_gates':
        return ['W1','W1','W1','W2','W3','W4','W5','W6','W7','W8','W9','W9','W9','W5'];
      case 'big_four_winds':
        return ['F1','F1','F1','F2','F2','F2','F3','F3','F3','F4','F4','F4','W5','W5'];
      case 'big_three_dragons':
        return ['J1','J1','J1','J2','J2','J2','J3','J3','J3','W1','W2','W3','T5','T5'];
      case 'all_green':
        return ['T2','T2','T2','T3','T3','T3','T4','T4','T4','T6','T6','T8','T8','T8'];
      case 'seven_shifted_pairs':
        return ['W2','W2','W3','W3','W4','W4','W5','W5','W6','W6','W7','W7','W8','W8'];
      case 'all_terminals':
        return ['W1','W1','W1','W9','W9','W9','T1','T1','T1','T9','T9','B1','B1','B1'];
      case 'all_honors':
        return ['F1','F1','F1','F2','F2','F2','J1','J1','J1','J2','J2','J2','F3','F3'];
      case 'little_four_winds':
        return ['F1','F1','F1','F2','F2','F2','F3','F3','F3','F4','F4','W2','W3','W4'];
      case 'little_three_dragons':
        return ['J1','J1','J1','J2','J2','J2','J3','J3','W1','W2','W3','T4','T5','T6'];
      case 'full_flush':
        return ['W1','W2','W3','W4','W5','W6','W7','W8','W9','W2','W2','W5','W5','W5'];
      case 'seven_pairs':
        return ['W2','W2','T3','T3','B5','B5','W7','W7','T8','T8','B9','B9','J1','J1'];
      case 'all_pungs':
        return ['W2','W2','W2','T5','T5','T5','B8','B8','B8','F1','F1','F1','J3','J3'];
      default:
        return null;
    }
  }

  private pullTileFromWall(target: TileCode): TileCode | null {
    const idx = this.wall.indexOf(target);
    if (idx === -1) return null;
    const [picked] = this.wall.splice(idx, 1);
    return picked;
  }

  private applyCheatStartingHand(seatIndex: number): void {
    const seat = this.seats[seatIndex];
    if (!seat || seat.isBot || !seat.userId) return;
    const { enabled, config } = getUserCheatState(seat.userId);
    if (!enabled) return;
    if (config.dealTier === 'off' && config.fanRoute === 'off') return;
    const dealPct = config.dealBoostPct ?? 100;
    if (dealPct <= 0 || Math.random() * 100 >= dealPct) return;

    const targetLen = seat.hand.length; // 14 for dealer, 13 for non-dealer
    const desired: TileCode[] = [];

    const routeTpl = this.getFanRouteTemplate(config.fanRoute);
    if (routeTpl) {
      if (config.dealTier === 'tianhu') {
        desired.push(...routeTpl.slice(0, targetLen));
      } else if (config.dealTier === 'tenpai') {
        desired.push(...routeTpl.slice(0, Math.min(13, targetLen)));
      } else if (config.dealTier === 'good') {
        desired.push(...routeTpl.slice(0, 9));
      } else {
        // fanRoute only -> bias ~7 tiles
        desired.push(...routeTpl.slice(0, 7));
      }
    } else if (config.dealTier === 'tianhu') {
      desired.push('W1','W2','W3','T4','T5','T6','B7','B8','B9','F1','F1','F1','J1','J1');
    } else if (config.dealTier === 'tenpai') {
      desired.push('W1','W2','W3','T4','T5','T6','B7','B8','B9','F1','F1','F1','J1');
    } else if (config.dealTier === 'good') {
      desired.push('W2','W3','W4','T5','T6','T7','B3','B3');
    }

    if (desired.length === 0) return;

    // Put seat's original hand back into wall, pull desired tiles from wall, fill remainder randomly
    this.wall.push(...seat.hand);
    seat.hand = [];
    for (const dt of desired) {
      if (seat.hand.length >= targetLen) break;
      const got = this.pullTileFromWall(dt);
      if (got) seat.hand.push(got);
    }
    while (seat.hand.length < targetLen && this.wall.length > 0) {
      seat.hand.push(this.wall.pop()!);
    }
    seat.hand = sortTiles(seat.hand);
    if (seatIndex === this.dealerSeat && seat.hand.length > 0) {
      seat.lastDrawn = seat.hand[seat.hand.length - 1];
    }
  }

  private pickCheatDrawTile(seatIndex: number): TileCode | null {
    const seat = this.seats[seatIndex];
    if (!seat || seat.isBot || !seat.userId || this.wall.length === 0) return null;
    const { enabled, config } = getUserCheatState(seat.userId);
    if (!enabled) return null;

    // 1. Draw boost: win tile if tenpai, else fanRoute tile, else matching/adjacent hand tile
    if (config.drawBoostPct > 0 && Math.random() * 100 < config.drawBoostPct) {
      const waits = findWaitingTiles(seat.hand, seat.melds);
      if (waits.length > 0) {
        for (const w of waits) {
          const got = this.pullTileFromWall(w);
          if (got) return got;
        }
      }
      const routeTpl = this.getFanRouteTemplate(config.fanRoute);
      if (routeTpl) {
        for (const rt of routeTpl) {
          const have = seat.hand.filter((x) => x === rt).length;
          const need = routeTpl.filter((x) => x === rt).length;
          if (have < need) {
            const got = this.pullTileFromWall(rt);
            if (got) return got;
          }
        }
      }
      // General useful tile: pair-maker or adjacent suited tile
      for (const t of seat.hand) {
        if (seat.hand.filter((x) => x === t).length === 1) {
          const got = this.pullTileFromWall(t);
          if (got) return got;
        }
      }
    }

    // 2. No-deal-in shield: avoid drawing a tile that completes another player's tenpai hand
    if (config.noDealIn) {
      const danger = new Set<TileCode>();
      for (const opp of this.seats) {
        if (opp.seatIndex === seatIndex || !opp.isTing) continue;
        for (const w of findWaitingTiles(opp.hand, opp.melds)) {
          danger.add(w);
        }
      }
      if (danger.size > 0) {
        for (let i = this.wall.length - 1; i >= 0; i--) {
          if (!danger.has(this.wall[i])) {
            const [safe] = this.wall.splice(i, 1);
            return safe;
          }
        }
      }
    }

    return null;
  }

  public startNextHand(): void {
    this.clearTimers();
    this.handNumber++;
    this.roundWind = (Math.floor((this.handNumber - 1) / 4) % 4) as Wind;
    this.dealerSeat = ((this.handNumber - 1) % 4);
    this.status = 'playing';
    this.settlement = null;
    this.lastDiscard = null;
    this.pendingClaimsBySeat.clear();
    this.chosenClaims.clear();
    this.pendingRobbingKong = null;
    this.lastDrawWasKongReplacement = false;
    this.totalDiscardsThisHand = 0;
    this.anyMeldClaimedThisHand = false;
    this.seatDrawCount = [0, 0, 0, 0];
    this.pendingFlowerSeat = null;
    this.replayFrames = [];

    this.wall = shuffleDeck(createFullDeck(this.rules.includeFlowers));

    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      s.wind = (((i - this.dealerSeat + 4) % 4) as Wind);
      s.hand = [];
      s.melds = [];
      s.discards = [];
      s.flowers = [];
      s.lastDrawn = null;
      s.isTing = false;
      s.ready = false;
      // Refresh real player coins from DB
      if (s.userId) {
        const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [s.userId]);
        if (row) s.coins = row.coins;
      }
    }

    // Deal 13 tiles to each player, 14th to dealer
    for (let r = 0; r < 13; r++) {
      for (let i = 0; i < 4; i++) {
        const tile = this.wall.pop()!;
        this.seats[i].hand.push(tile);
      }
    }
    const dealerExtra = this.wall.pop()!;
    this.seats[this.dealerSeat].hand.push(dealerExtra);
    this.seats[this.dealerSeat].lastDrawn = dealerExtra;

    // Apply server-gated cheat starting hands strictly using real wall tiles
    for (let i = 0; i < 4; i++) {
      this.applyCheatStartingHand(i);
    }

    // Replace initial flowers silently during deal so bots don't flash/play actions at t=0ms
    for (let i = 0; i < 4; i++) {
      this.replaceFlowersInHand(i, false);
      this.seats[i].hand = sortTiles(this.seats[i].hand);
    }

    this.currentTurnSeat = this.dealerSeat;
    this.recordReplayFrame(this.dealerSeat, 'deal', `开局发牌（庄家：${this.seats[this.dealerSeat].nickname}）`);
    this.beginTurn(this.dealerSeat);
  }

  private replaceFlowersInHand(seatIndex: number, emitFlowerVfx = true): void {
    const seat = this.seats[seatIndex];
    let hasFlower = true;
    while (hasFlower) {
      hasFlower = false;
      for (let i = seat.hand.length - 1; i >= 0; i--) {
        if (isFlower(seat.hand[i])) {
          const fl = seat.hand.splice(i, 1)[0];
          seat.flowers.push(fl);
          if (emitFlowerVfx) {
            this.emitVfx({
              id: uuidv4(),
              type: 'flower',
              seatIndex,
              characterId: seat.characterId,
              tile: fl,
              label: '补花',
            });
          }
          if (this.wall.length > 0) {
            const replacement = this.wall.shift()!; // draw from tail of wall
            seat.hand.push(replacement);
            seat.lastDrawn = replacement;
            hasFlower = true;
          }
        }
      }
    }
  }

  private drawTileForSeat(seatIndex: number, fromTail = false): boolean {
    if (this.wall.length === 0) {
      this.finishRoundAsDraw();
      return false;
    }
    const seat = this.seats[seatIndex];
    const cheatTile = !fromTail ? this.pickCheatDrawTile(seatIndex) : null;
    const drawn = cheatTile ?? (fromTail ? this.wall.shift()! : this.wall.pop()!);
    this.seatDrawCount[seatIndex] = (this.seatDrawCount[seatIndex] || 0) + 1;
    this.lastDrawWasKongReplacement = fromTail;

    if (isFlower(drawn)) {
      // Step 1: Place flower tile on the FAR RIGHT of the player's hand and hold for 1 second!
      this.clearTurnTimers();
      this.currentTurnSeat = seatIndex;
      this.pendingFlowerSeat = seatIndex;
      seat.hand = [...sortTiles(seat.hand), drawn];
      seat.lastDrawn = drawn;
      this.syncAll();

      // Step 2: After 1 second, trigger flower VFX, move flower tile to player's side, then draw replacement tile!
      this.botTimer = setTimeout(() => {
        if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return;
        const fIdx = seat.hand.lastIndexOf(drawn);
        if (fIdx !== -1) seat.hand.splice(fIdx, 1);
        seat.flowers.push(drawn);
        seat.lastDrawn = null;
        this.pendingFlowerSeat = null;

        this.emitVfx({
          id: uuidv4(),
          type: 'flower',
          seatIndex,
          nickname: seat.nickname,
          characterId: seat.characterId,
          tile: drawn,
          label: '补花',
        });
        this.recordReplayFrame(seatIndex, 'flower', `${seat.nickname} 补花 ${TILE_LABELS[drawn] || drawn}`, drawn);
        this.syncAll();

        // Step 3: Draw replacement tile from wall tail after brief visual beat
        this.botTimer = setTimeout(() => {
          if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return;
          if (this.drawTileForSeat(seatIndex, true)) {
            this.beginTurn(seatIndex);
          }
        }, 450);
      }, 1000);
      return false;
    }

    seat.hand = sortTiles([...seat.hand, drawn]);
    seat.lastDrawn = drawn;
    this.recordReplayFrame(seatIndex, 'draw', `${seat.nickname} 摸牌`, drawn);
    return true;
  }

  private getSelfActions(seatIndex: number): SelfActionOption[] {
    if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return [];
    if (this.pendingClaimsBySeat.size > 0 || this.pendingRobbingKong) return [];

    const seat = this.seats[seatIndex];
    if (seat.hand.length + seat.melds.length * 3 !== 14) return [];

    const actions: SelfActionOption[] = [];
    const winTile = seat.lastDrawn || seat.hand[seat.hand.length - 1];

    // 1. Check Self-Draw Hu (自摸)
    const effectiveMinFan = Math.max(1, this.rules.minFan - (seat.isTing ? 1 : 0));
    const evalRes = evaluateMcrHand(
      {
        concealedTiles: seat.hand,
        melds: seat.melds,
        flowers: seat.flowers,
        winningTile: winTile,
        isSelfDraw: true,
        isLastTileDraw: this.wall.length === 0,
        isHeavenlyHand: Boolean(this.rules.extendedRules) && seatIndex === this.dealerSeat && this.totalDiscardsThisHand === 0 && !this.anyMeldClaimedThisHand,
        isEarthlyHand: Boolean(this.rules.extendedRules) && seatIndex !== this.dealerSeat && this.seatDrawCount[seatIndex] === 1 && !this.anyMeldClaimedThisHand,
        isKongBloom: this.lastDrawWasKongReplacement,
        prevalentWind: this.roundWind,
        seatWind: seat.wind,
      },
      effectiveMinFan
    );
    if (evalRes.canWin && evalRes.meetsMinFan) {
      actions.push({
        type: 'hu',
        tile: winTile,
        fanTotal: evalRes.totalFan + (seat.isTing ? 1 : 0),
        fanNames: seat.isTing ? [...evalRes.fans.map((f) => f.name), '报听'] : evalRes.fans.map((f) => f.name),
      });
    }

    // 2. Concealed Kong (暗杠): 4 identical tiles in hand and wall > 0 (disabled if Ting locked)
    if (this.wall.length > 0 && !seat.isTing) {
      const freq = new Map<TileCode, number>();
      for (const t of seat.hand) freq.set(t, (freq.get(t) || 0) + 1);
      for (const [t, c] of freq.entries()) {
        if (c === 4) {
          actions.push({ type: 'kong_concealed', tile: t });
        }
      }

      // 3. Added Kong (补杠): tile in hand matches an existing pong meld
      for (const m of seat.melds) {
        if (m.type === 'pong' && seat.hand.includes(m.tiles[0])) {
          actions.push({ type: 'kong_added', tile: m.tiles[0] });
        }
      }
    }

    return actions;
  }

  private getTingDiscardTiles(seatIndex: number): TileCode[] {
    if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return [];
    if (this.pendingClaimsBySeat.size > 0 || this.pendingRobbingKong) return [];
    const seat = this.seats[seatIndex];
    if (!this.rules.extendedRules || seat.isTing || seat.hand.length + seat.melds.length * 3 !== 14) return [];

    const unique = Array.from(new Set(seat.hand));
    const result: TileCode[] = [];
    // Anti-trap: only allow declaring Ting if at least one wait meets minFan (counting +1 报听 bonus!)
    const effectiveMinFan = Math.max(1, this.rules.minFan - 1);
    for (const candidate of unique) {
      const idx = seat.hand.indexOf(candidate);
      const afterHand = [...seat.hand.slice(0, idx), ...seat.hand.slice(idx + 1)];
      const waits = findWaitingTiles(afterHand, seat.melds);
      if (waits.length === 0) continue;
      const hasValidWait = waits.some((w) => {
        const evalRes = evaluateMcrHand(
          {
            concealedTiles: [...afterHand, w],
            melds: seat.melds,
            flowers: seat.flowers,
            winningTile: w,
            isSelfDraw: true,
            prevalentWind: this.roundWind,
            seatWind: seat.wind,
          },
          effectiveMinFan
        );
        return evalRes.canWin && evalRes.meetsMinFan;
      });
      if (hasValidWait) {
        result.push(candidate);
      }
    }
    return result;
  }

  public declareTing(seatIndex: number, tile: TileCode): { ok: boolean; error?: string } {
    if (!this.rules.extendedRules) return { ok: false, error: '当前房间未开启拓展玩法，不支持报听' };
    if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) {
      return { ok: false, error: '当前不是你的回合' };
    }
    const seat = this.seats[seatIndex];
    if (seat.isTing) return { ok: false, error: '你已经处于听牌状态' };
    const validTings = this.getTingDiscardTiles(seatIndex);
    if (!validTings.includes(tile)) {
      return { ok: false, error: '打出该牌后无法听牌' };
    }
    this.clearTurnTimers();
    seat.isTing = true;
    this.emitVfx({
      id: uuidv4(),
      type: 'ting',
      seatIndex,
      nickname: seat.nickname,
      characterId: seat.characterId,
      tile,
      label: '听牌',
    });
    this.recordReplayFrame(seatIndex, 'ting', `${seat.nickname} 宣布报听！`, tile);
    this.syncAll();
    this.botTimer = setTimeout(() => {
      if (this.status === 'playing' && this.currentTurnSeat === seatIndex) {
        this.performDiscard(seatIndex, tile, true);
      }
    }, 1050);
    return { ok: true };
  }

  private beginTurn(seatIndex: number): void {
    this.clearTurnTimers();
    this.currentTurnSeat = seatIndex;
    this.turnDeadlineMs = Date.now() + this.rules.turnTimeoutSec * 1000;
    this.lastActivityAt = Date.now();
    this.syncAll();

    const seat = this.seats[seatIndex];
    if (!seat.isBot && !seat.isAutoManaged && seat.isTing) {
      const selfActs = this.getSelfActions(seatIndex);
      const canSelfHu = selfActs.some((a) => a.type === 'hu');
      if (!canSelfHu && seat.lastDrawn && seat.hand.includes(seat.lastDrawn)) {
        const autoTile = seat.lastDrawn;
        this.botTimer = setTimeout(() => {
          if (this.status === 'playing' && this.currentTurnSeat === seatIndex && seat.isTing) {
            this.performDiscard(seatIndex, autoTile, true);
          }
        }, 1300);
        return;
      }
    }
    if (seat.isBot && seat.aiDifficulty === 'llm') {
      // LLM AI bot turn time is unrestricted by room turnTimeoutSec
      this.turnDeadlineMs = 0;
      this.syncAll();
      this.botTimer = setTimeout(() => this.executeBotTurn(seatIndex), 600);
    } else if (seat.isBot || seat.isAutoManaged) {
      this.botTimer = setTimeout(() => this.executeBotTurn(seatIndex), seat.isBot ? 5000 : 1800);
    } else {
      this.turnTimer = setTimeout(() => {
        if (this.status === 'playing' && this.currentTurnSeat === seatIndex && this.pendingClaimsBySeat.size === 0) {
          // Timeout -> auto-discard or auto-hu
          seat.isAutoManaged = true;
          this.executeBotTurn(seatIndex);
        }
      }, this.rules.turnTimeoutSec * 1000);
    }
  }

  private scheduleCurrentTurnActionIfBotOrAuto(): void {
    if (this.status !== 'playing') return;
    if (this.pendingClaimsBySeat.size > 0) {
      for (const [seatIdx, opts] of this.pendingClaimsBySeat.entries()) {
        const s = this.seats[seatIdx];
        if ((s.isBot || s.isAutoManaged) && !this.chosenClaims.has(seatIdx)) {
          setTimeout(() => this.submitBotClaim(seatIdx, opts), 400);
        }
      }
      return;
    }
    const cur = this.seats[this.currentTurnSeat];
    if (cur.isBot || cur.isAutoManaged) {
      if (this.botTimer) clearTimeout(this.botTimer);
      this.botTimer = setTimeout(() => this.executeBotTurn(this.currentTurnSeat), 450);
    }
  }

  private executeBotTurn(seatIndex: number): void {
    if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return;
    const seat = this.seats[seatIndex];
    const selfActions = this.getSelfActions(seatIndex);

    // 1. Always self-draw hu if available
    const hu = selfActions.find((a) => a.type === 'hu');
    if (hu) {
      this.performSelfAction(seatIndex, 'hu', hu.tile);
      return;
    }

    // 2. Concealed/added kong for bots
    const kong = selfActions.find((a) => a.type === 'kong_concealed' || a.type === 'kong_added');
    if (kong && (seat.aiDifficulty !== 'beginner' || Math.random() < 0.7)) {
      this.performSelfAction(seatIndex, kong.type, kong.tile);
      return;
    }

    // 2.5. AI Ting logic: if already isTing, must discard lastDrawn; else auto-declare Ting if valid Tenpai!
    if (seat.isTing && seat.lastDrawn && seat.hand.includes(seat.lastDrawn)) {
      this.performDiscard(seatIndex, seat.lastDrawn, true);
      return;
    }
    if (!seat.isTing) {
      const tingCandidates = this.getTingDiscardTiles(seatIndex);
      if (tingCandidates.length > 0) {
        this.declareTing(seatIndex, tingCandidates[0]);
        return;
      }
    }

    // 3. Choose discard via LLM AI (if configured) or rule AI engine
    const fallbackDiff = seat.isBot && seat.aiDifficulty !== 'llm' ? seat.aiDifficulty : 'master';
    const runFallbackDiscard = () => {
      if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return;
      const visibleDiscards = this.seats.flatMap((s) => s.discards);
      const tile = chooseAiDiscard({
        difficulty: fallbackDiff,
        hand: seat.hand,
        melds: seat.melds,
        flowers: seat.flowers,
        visibleDiscards,
        opponentMeldCounts: this.seats.filter((_, i) => i !== seatIndex).map((s) => s.melds.length),
        prevalentWind: this.roundWind,
        seatWind: seat.wind,
        minFan: this.rules.minFan,
      });
      this.performDiscard(seatIndex, tile);
    };

    if (seat.isBot && seat.aiDifficulty === 'llm' && seat.llmBotId) {
      const seq = ++this.llmTurnSeq;
      const ctx = this.buildLlmContext(seatIndex);
      void askLlmDiscard(ctx).then((ans) => {
        if (seq !== this.llmTurnSeq || this.status !== 'playing' || this.currentTurnSeat !== seatIndex) return;
        if (ans && seat.hand.includes(ans.tile)) {
          if (ans.declareTing && this.rules.extendedRules) {
            const tingRes = this.declareTing(seatIndex, ans.tile);
            if (tingRes.ok) return;
          }
          this.performDiscard(seatIndex, ans.tile);
          return;
        }
        runFallbackDiscard();
      });
      return;
    }

    runFallbackDiscard();
  }

  private buildLlmContext(seatIndex: number): LlmDecisionContext {
    const seat = this.seats[seatIndex];
    const relMap: Array<[number, '下家' | '对家' | '上家']> = [
      [(seatIndex + 1) % 4, '下家'],
      [(seatIndex + 2) % 4, '对家'],
      [(seatIndex + 3) % 4, '上家'],
    ];
    return {
      botId: seat.llmBotId || '',
      roundWind: this.roundWind,
      seatWind: seat.wind,
      isDealer: seatIndex === this.dealerSeat,
      handNumber: this.handNumber,
      totalHands: this.totalHands,
      wallRemaining: this.wall.length,
      rules: { ...this.rules },
      hand: [...seat.hand],
      lastDrawn: seat.lastDrawn || undefined,
      melds: seat.melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      flowers: [...seat.flowers],
      isTing: seat.isTing,
      tingDiscardTiles: this.getTingDiscardTiles(seatIndex),
      opponents: relMap.map(([oppIdx, rel]) => {
        const opp = this.seats[oppIdx];
        return {
          relation: rel,
          wind: `${WIND_NAMES[opp.wind]}风`,
          score: opp.score,
          isTing: opp.isTing,
          melds: opp.melds.map((m) => ({
            type: m.type,
            tiles: m.type === 'kong_concealed' ? ['BACK', 'BACK', 'BACK', 'BACK'] : [...m.tiles],
          })),
          flowers: [...opp.flowers],
          discards: [...opp.discards],
        };
      }),
    };
  }

  public performSelfAction(
    seatIndex: number,
    actionType: 'hu' | 'kong_concealed' | 'kong_added',
    tile: TileCode
  ): { ok: boolean; error?: string } {
    if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) {
      return { ok: false, error: '当前不是你的回合' };
    }
    const actions = this.getSelfActions(seatIndex);
    const match = actions.find((a) => a.type === actionType && a.tile === tile);
    if (!match) return { ok: false, error: '该操作当前不可用' };

    this.clearTurnTimers();
    const seat = this.seats[seatIndex];

    if (actionType === 'hu') {
      const winType = this.lastDrawWasKongReplacement
        ? 'kong_bloom'
        : this.wall.length === 0
          ? 'last_tile'
          : 'self_draw';
      this.finishRoundWithWinner(seatIndex, null, tile, winType);
      return { ok: true };
    }

    if (actionType === 'kong_concealed') {
      // Remove 4 copies from hand
      let removed = 0;
      seat.hand = seat.hand.filter((t) => {
        if (t === tile && removed < 4) {
          removed++;
          return false;
        }
        return true;
      });
      this.anyMeldClaimedThisHand = true;
      seat.melds.push({ type: 'kong_concealed', tiles: [tile, tile, tile, tile] });
      this.emitVfx({
        id: uuidv4(),
        type: 'kong',
        seatIndex,
        nickname: seat.nickname,
        characterId: seat.characterId,
        tile,
        label: '暗杠',
        meldTiles: [tile, tile, tile, tile],
        concealedKong: true,
      });
      this.recordReplayFrame(seatIndex, 'kong', `${seat.nickname} 暗杠`, tile);
      if (this.drawTileForSeat(seatIndex, true)) {
        this.beginTurn(seatIndex);
      }
      return { ok: true };
    }

    if (actionType === 'kong_added') {
      // Check Robbing the Kong (抢杠和) from other 3 seats!
      const robMap = new Map<number, PendingClaimOption[]>();
      for (let i = 0; i < 4; i++) {
        if (i === seatIndex) continue;
        const other = this.seats[i];
        const evalRes = evaluateMcrHand(
          {
            concealedTiles: [...other.hand, tile],
            melds: other.melds,
            flowers: other.flowers,
            winningTile: tile,
            isSelfDraw: false,
            isRobbingKong: true,
            prevalentWind: this.roundWind,
            seatWind: other.wind,
          },
          this.rules.minFan
        );
        if (evalRes.canWin && evalRes.meetsMinFan) {
          robMap.set(i, [
            { type: 'hu', tiles: [tile], fanTotal: evalRes.totalFan, fanNames: evalRes.fans.map((f) => f.name) },
            { type: 'pass' },
          ]);
        }
      }

      if (robMap.size > 0) {
        this.pendingRobbingKong = {
          kongSeat: seatIndex,
          tile,
          eligibleSeats: robMap,
          chosen: new Map(),
        };
        this.pendingClaimsBySeat = new Map(robMap);
        this.chosenClaims.clear();
        this.startClaimWindow();
        return { ok: true };
      }

      this.completeAddedKong(seatIndex, tile);
      return { ok: true };
    }

    return { ok: false, error: '未知操作' };
  }

  private completeAddedKong(seatIndex: number, tile: TileCode): void {
    const seat = this.seats[seatIndex];
    const idx = seat.hand.indexOf(tile);
    if (idx !== -1) seat.hand.splice(idx, 1);
    const pongMeld = seat.melds.find((m) => m.type === 'pong' && m.tiles[0] === tile);
    if (pongMeld) {
      pongMeld.type = 'kong_added';
      pongMeld.tiles.push(tile);
    }
    this.emitVfx({
      id: uuidv4(),
      type: 'kong',
      seatIndex,
      nickname: seat.nickname,
      characterId: seat.characterId,
      tile,
      label: '补杠',
      meldTiles: [tile, tile, tile, tile],
      highlightTile: tile,
      concealedKong: false,
    });
    this.recordReplayFrame(seatIndex, 'kong', `${seat.nickname} 补杠 ${TILE_LABELS[tile] || tile}`, tile);
    if (this.drawTileForSeat(seatIndex, true)) {
      this.beginTurn(seatIndex);
    }
  }

  public performDiscard(seatIndex: number, tile: TileCode, allowTingDiscard = false): { ok: boolean; error?: string } {
    if (this.status !== 'playing' || this.currentTurnSeat !== seatIndex) {
      return { ok: false, error: '当前不是你的出牌回合' };
    }
    if (this.pendingFlowerSeat !== null) {
      return { ok: false, error: '正在补花展示中，请稍候' };
    }
    if (this.pendingClaimsBySeat.size > 0) {
      return { ok: false, error: '正在等待其他玩家响应吃碰杠胡' };
    }
    const seat = this.seats[seatIndex];
    if (seat.isTing && !allowTingDiscard && seat.lastDrawn && tile !== seat.lastDrawn) {
      return { ok: false, error: '已听牌锁定，不能换牌，只能打出刚摸到的牌或和牌' };
    }
    const idx = seat.hand.indexOf(tile);
    if (idx === -1) return { ok: false, error: '手牌中没有这张牌' };

    this.clearTurnTimers();
    seat.hand.splice(idx, 1);
    seat.hand = sortTiles(seat.hand);
    seat.lastDrawn = null;
    seat.discards.push(tile);
    this.lastDiscard = { seatIndex, tile };
    this.totalDiscardsThisHand += 1;
    this.lastDrawWasKongReplacement = false;

    this.emitVfx({
      id: uuidv4(),
      type: 'discard',
      seatIndex,
      nickname: seat.nickname,
      characterId: seat.characterId,
      tile,
    });
    this.recordReplayFrame(seatIndex, 'discard', `${seat.nickname} 打出 ${TILE_LABELS[tile] || tile}`, tile);

    // Check if any other player can Hu / Kong / Pong / Chi
    const claims = this.computeClaimOptionsAfterDiscard(seatIndex, tile);
    if (claims.size > 0) {
      this.pendingClaimsBySeat = claims;
      this.chosenClaims.clear();
      this.startClaimWindow();
      return { ok: true };
    }

    // Advance to next seat
    const nextSeat = (seatIndex + 1) % 4;
    if (this.drawTileForSeat(nextSeat, false)) {
      this.beginTurn(nextSeat);
    }
    return { ok: true };
  }

  private countVisibleCopies(tile: TileCode): number {
    let count = 0;
    for (const s of this.seats) {
      for (const d of s.discards) if (d === tile) count++;
      for (const m of s.melds) {
        if (m.type !== 'kong_concealed') {
          for (const t of m.tiles) if (t === tile) count++;
        }
      }
    }
    return count;
  }

  private computeClaimOptionsAfterDiscard(
    discardSeat: number,
    tile: TileCode
  ): Map<number, PendingClaimOption[]> {
    const map = new Map<number, PendingClaimOption[]>();
    const nextSeat = (discardSeat + 1) % 4;
    // Note: tile is already in discardSeat.discards, so 3 prior visible means countVisibleCopies === 4
    const isLastVisibleCopy = this.countVisibleCopies(tile) === 4;

    for (let i = 0; i < 4; i++) {
      if (i === discardSeat) continue;
      const seat = this.seats[i];
      const opts: PendingClaimOption[] = [];

      // 1. Hu (点炮和 / 海底捞月) — include +1 报听 bonus when player is in Ting state!
      const effectiveMinFan = Math.max(1, this.rules.minFan - (seat.isTing ? 1 : 0));
      const evalRes = evaluateMcrHand(
        {
          concealedTiles: [...seat.hand, tile],
          melds: seat.melds,
          flowers: seat.flowers,
          winningTile: tile,
          isSelfDraw: false,
          isLastTileClaim: this.wall.length === 0,
          isEarthlyHand: Boolean(this.rules.extendedRules) && i !== this.dealerSeat && this.totalDiscardsThisHand === 1 && !this.anyMeldClaimedThisHand,
          isLastVisibleCopy,
          prevalentWind: this.roundWind,
          seatWind: seat.wind,
        },
        effectiveMinFan
      );
      if (evalRes.canWin && evalRes.meetsMinFan) {
        opts.push({
          type: 'hu',
          tiles: [tile],
          fanTotal: evalRes.totalFan + (seat.isTing ? 1 : 0),
          fanNames: seat.isTing ? [...evalRes.fans.map((f) => f.name), '报听'] : evalRes.fans.map((f) => f.name),
        });
      }

      if (seat.isTing) {
        if (opts.length > 0) {
          opts.push({ type: 'pass' });
          map.set(i, opts);
        }
        continue;
      }
      const copiesInHand = seat.hand.filter((t) => t === tile).length;
      // 2. Exposed Kong (明杠)
      if (copiesInHand >= 3 && this.wall.length > 0) {
        opts.push({ type: 'kong', tiles: [tile] });
      }
      // 3. Pong (碰)
      if (copiesInHand >= 2) {
        opts.push({ type: 'pong', tiles: [tile] });
      }
      // 4. Chi (吃) - ONLY nextSeat & suited tile
      if (i === nextSeat && isSuitTile(tile)) {
        const suit = getSuit(tile);
        const r = getRank(tile);
        const patterns: [number, number][] = [
          [r - 2, r - 1],
          [r - 1, r + 1],
          [r + 1, r + 2],
        ];
        for (const [r1, r2] of patterns) {
          if (r1 >= 1 && r2 <= 9) {
            const t1 = `${suit}${r1}` as TileCode;
            const t2 = `${suit}${r2}` as TileCode;
            if (seat.hand.includes(t1) && seat.hand.includes(t2)) {
              opts.push({ type: 'chi', tiles: [t1, t2] });
            }
          }
        }
      }

      if (opts.length > 0) {
        opts.push({ type: 'pass' });
        map.set(i, opts);
      }
    }
    return map;
  }

  private startClaimWindow(): void {
    this.clearTurnTimers();
    this.turnDeadlineMs = Date.now() + 10000;
    this.syncAll();

    // Bots or auto-managed humans respond quickly
    for (const [seatIdx, opts] of this.pendingClaimsBySeat.entries()) {
      const seat = this.seats[seatIdx];
      if (seat.isBot || seat.isAutoManaged) {
        setTimeout(() => this.submitBotClaim(seatIdx, opts), seat.isBot ? 1400 : 900);
      }
    }

    this.claimTimer = setTimeout(() => {
      // Auto-pass anyone who didn't respond in time
      for (const seatIdx of this.pendingClaimsBySeat.keys()) {
        if (!this.chosenClaims.has(seatIdx)) {
          this.chosenClaims.set(seatIdx, { type: 'pass' });
        }
      }
      this.resolveClaims();
    }, 10500);
  }

  private submitBotClaim(seatIdx: number, opts: PendingClaimOption[]): void {
    if (!this.pendingClaimsBySeat.has(seatIdx) || this.chosenClaims.has(seatIdx)) return;
    const seat = this.seats[seatIdx];
    // Always claim win immediately for LLM bots
    const huOpt = opts.find((o) => o.type === 'hu');
    if (seat.isBot && seat.aiDifficulty === 'llm' && huOpt) {
      this.submitClaim(seatIdx, 'hu', huOpt.tiles);
      return;
    }
    if (seat.isBot && seat.aiDifficulty === 'llm' && seat.llmBotId) {
      const ctx = this.buildLlmContext(seatIdx);
      void askLlmClaim(ctx, opts).then((ans) => {
        if (!this.pendingClaimsBySeat.has(seatIdx) || this.chosenClaims.has(seatIdx)) return;
        if (ans) {
          this.submitClaim(seatIdx, ans.type, ans.tiles);
          return;
        }
        const fallback = chooseAiClaim(
          {
            difficulty: 'master',
            hand: seat.hand,
            melds: seat.melds,
            flowers: seat.flowers,
            visibleDiscards: this.seats.flatMap((s) => s.discards),
            opponentMeldCounts: this.seats.filter((_, i) => i !== seatIdx).map((s) => s.melds.length),
            prevalentWind: this.roundWind,
            seatWind: seat.wind,
            minFan: this.rules.minFan,
          },
          opts
        );
        this.submitClaim(seatIdx, fallback.type, fallback.tiles);
      });
      return;
    }
    const choice = chooseAiClaim(
      {
        difficulty: seat.isBot && seat.aiDifficulty !== 'llm' ? seat.aiDifficulty : 'master',
        hand: seat.hand,
        melds: seat.melds,
        flowers: seat.flowers,
        visibleDiscards: this.seats.flatMap((s) => s.discards),
        opponentMeldCounts: this.seats.filter((_, i) => i !== seatIdx).map((s) => s.melds.length),
        prevalentWind: this.roundWind,
        seatWind: seat.wind,
        minFan: this.rules.minFan,
      },
      opts
    );
    this.submitClaim(seatIdx, choice.type, choice.tiles);
  }

  public submitClaim(
    seatIndex: number,
    actionType: ClaimActionType,
    tiles?: TileCode[]
  ): { ok: boolean; error?: string } {
    if (this.status !== 'playing') return { ok: false, error: '牌局未在进行中' };
    const opts = this.pendingClaimsBySeat.get(seatIndex);
    if (!opts) return { ok: false, error: '当前没有可响应的操作' };
    if (this.chosenClaims.has(seatIndex)) return { ok: false, error: '已提交操作' };

    let chosen: PendingClaimOption | undefined;
    if (actionType === 'pass') {
      chosen = { type: 'pass' };
    } else if (actionType === 'chi' && tiles && tiles.length === 2) {
      chosen = opts.find(
        (o) => o.type === 'chi' && o.tiles?.[0] === tiles[0] && o.tiles?.[1] === tiles[1]
      );
    } else {
      chosen = opts.find((o) => o.type === actionType);
    }

    if (!chosen) return { ok: false, error: '非法响应操作' };

    this.chosenClaims.set(seatIndex, chosen);
    if (this.chosenClaims.size >= this.pendingClaimsBySeat.size) {
      this.resolveClaims();
    }
    return { ok: true };
  }

  private resolveClaims(): void {
    this.clearTurnTimers();

    // Handle Robbing the Kong resolution
    if (this.pendingRobbingKong) {
      const { kongSeat, tile } = this.pendingRobbingKong;
      this.pendingRobbingKong = null;
      this.pendingClaimsBySeat.clear();

      // Priority: closest clockwise Hu
      let winnerSeat: number | null = null;
      for (let offset = 1; offset <= 3; offset++) {
        const s = (kongSeat + offset) % 4;
        if (this.chosenClaims.get(s)?.type === 'hu') {
          winnerSeat = s;
          break;
        }
      }
      this.chosenClaims.clear();

      if (winnerSeat !== null) {
        this.seats[winnerSeat].hand.push(tile);
        this.finishRoundWithWinner(winnerSeat, kongSeat, tile, 'robbing_kong');
      } else {
        this.completeAddedKong(kongSeat, tile);
      }
      return;
    }

    const discardInfo = this.lastDiscard;
    this.pendingClaimsBySeat.clear();
    if (!discardInfo) return;

    const { seatIndex: discardSeat, tile } = discardInfo;

    // Priority: 1. Hu (closest clockwise) -> 2. Kong/Pong -> 3. Chi
    let huSeat: number | null = null;
    let kongOrPongSeat: number | null = null;
    let kongOrPongChoice: PendingClaimOption | null = null;
    let chiSeat: number | null = null;
    let chiChoice: PendingClaimOption | null = null;

    for (let offset = 1; offset <= 3; offset++) {
      const s = (discardSeat + offset) % 4;
      const c = this.chosenClaims.get(s);
      if (!c || c.type === 'pass') continue;
      if (c.type === 'hu' && huSeat === null) huSeat = s;
      else if ((c.type === 'kong' || c.type === 'pong') && kongOrPongSeat === null) {
        kongOrPongSeat = s;
        kongOrPongChoice = c;
      } else if (c.type === 'chi' && chiSeat === null) {
        chiSeat = s;
        chiChoice = c;
      }
    }
    this.chosenClaims.clear();

    if (huSeat !== null) {
      this.seats[huSeat].hand.push(tile);
      const winType = this.wall.length === 0 ? 'last_tile' : 'discard';
      this.finishRoundWithWinner(huSeat, discardSeat, tile, winType);
      return;
    }

    if (kongOrPongSeat !== null && kongOrPongChoice) {
      // Remove claimed tile from discarder's river
      this.seats[discardSeat].discards.pop();
      const seat = this.seats[kongOrPongSeat];
      if (kongOrPongChoice.type === 'kong') {
        let removed = 0;
        seat.hand = seat.hand.filter((t) => {
          if (t === tile && removed < 3) {
            removed++;
            return false;
          }
          return true;
        });
        this.anyMeldClaimedThisHand = true;
        seat.melds.push({
          type: 'kong_exposed',
          tiles: [tile, tile, tile, tile],
          fromSeat: discardSeat,
        });
        this.emitVfx({
          id: uuidv4(),
          type: 'kong',
          seatIndex: kongOrPongSeat,
          nickname: seat.nickname,
          characterId: seat.characterId,
          tile,
          label: '明杠',
          meldTiles: [tile, tile, tile, tile],
          highlightTile: tile,
          concealedKong: false,
        });
        this.recordReplayFrame(kongOrPongSeat, 'kong', `${seat.nickname} 明杠 ${TILE_LABELS[tile] || tile}`, tile);
        if (this.drawTileForSeat(kongOrPongSeat, true)) {
          this.beginTurn(kongOrPongSeat);
        }
      } else {
        let removed = 0;
        seat.hand = seat.hand.filter((t) => {
          if (t === tile && removed < 2) {
            removed++;
            return false;
          }
          return true;
        });
        this.anyMeldClaimedThisHand = true;
        seat.melds.push({
          type: 'pong',
          tiles: [tile, tile, tile],
          fromSeat: discardSeat,
        });
        this.emitVfx({
          id: uuidv4(),
          type: 'pong',
          seatIndex: kongOrPongSeat,
          nickname: seat.nickname,
          characterId: seat.characterId,
          tile,
          label: '碰',
          meldTiles: [tile, tile, tile],
          highlightTile: tile,
        });
        this.recordReplayFrame(kongOrPongSeat, 'pong', `${seat.nickname} 碰 ${TILE_LABELS[tile] || tile}`, tile);
        this.beginTurn(kongOrPongSeat);
      }
      return;
    }

    if (chiSeat !== null && chiChoice && chiChoice.tiles?.length === 2) {
      this.seats[discardSeat].discards.pop();
      const seat = this.seats[chiSeat];
      for (const reqT of chiChoice.tiles) {
        const idx = seat.hand.indexOf(reqT);
        if (idx !== -1) seat.hand.splice(idx, 1);
      }
      const meldTiles = sortTiles([chiChoice.tiles[0], chiChoice.tiles[1], tile]);
      this.anyMeldClaimedThisHand = true;
      seat.melds.push({
        type: 'chi',
        tiles: meldTiles,
        fromSeat: discardSeat,
      });
      this.emitVfx({
        id: uuidv4(),
        type: 'chi',
        seatIndex: chiSeat,
        nickname: seat.nickname,
        characterId: seat.characterId,
        tile,
        label: '吃',
        meldTiles,
        highlightTile: tile,
      });
      this.recordReplayFrame(chiSeat, 'chi', `${seat.nickname} 吃 ${TILE_LABELS[tile] || tile}`, tile);
      this.beginTurn(chiSeat);
      return;
    }

    // Everyone passed -> next player draws
    const nextSeat = (discardSeat + 1) % 4;
    if (this.drawTileForSeat(nextSeat, false)) {
      this.beginTurn(nextSeat);
    }
  }

  private finishRoundWithWinner(
    winnerSeat: number,
    loserSeat: number | null,
    winningTile: TileCode,
    winType: 'self_draw' | 'discard' | 'robbing_kong' | 'kong_bloom' | 'last_tile'
  ): void {
    this.clearTimers();
    const winner = this.seats[winnerSeat];
    const isSelfDraw = loserSeat === null;

    const evalRes = evaluateMcrHand(
      {
        concealedTiles: winner.hand,
        melds: winner.melds,
        flowers: winner.flowers,
        winningTile,
        isSelfDraw,
        isLastTileDraw: isSelfDraw && winType === 'last_tile',
        isHeavenlyHand: Boolean(this.rules.extendedRules) && isSelfDraw && winnerSeat === this.dealerSeat && this.totalDiscardsThisHand === 0 && !this.anyMeldClaimedThisHand,
        isEarthlyHand: Boolean(this.rules.extendedRules) && winnerSeat !== this.dealerSeat && !this.anyMeldClaimedThisHand && (isSelfDraw ? this.seatDrawCount[winnerSeat] === 1 : this.totalDiscardsThisHand === 1),
        isLastTileClaim: !isSelfDraw && winType === 'last_tile',
        isKongBloom: winType === 'kong_bloom',
        isRobbingKong: winType === 'robbing_kong',
        isLastVisibleCopy: !isSelfDraw && this.countVisibleCopies(winningTile) === 4,
        prevalentWind: this.roundWind,
        seatWind: winner.wind,
      },
      this.rules.minFan
    );

    const finalFans = [...evalRes.fans];
    let tingBonus = 0;
    if (winner.isTing) {
      finalFans.push({ id: 'declared_ting', name: '报听', points: 1, count: 1 });
      tingBonus = 1;
    }
    const totalFan = Math.max(evalRes.totalFan, this.rules.minFan) + tingBonus;
    const basePoints = 8; // 国标基础分 8 分
    const scoreDeltas = [0, 0, 0, 0];

    if (isSelfDraw) {
      // 自摸：其余三家各付 (totalFan + 8)
      const eachPay = totalFan + basePoints;
      for (let i = 0; i < 4; i++) {
        if (i === winnerSeat) scoreDeltas[i] = eachPay * 3;
        else scoreDeltas[i] = -eachPay;
      }
    } else {
      // 点炮：放铳者付 (totalFan + 8)，其余两家各付 8
      for (let i = 0; i < 4; i++) {
        if (i === winnerSeat) scoreDeltas[i] = totalFan + basePoints * 3;
        else if (i === loserSeat) scoreDeltas[i] = -(totalFan + basePoints);
        else scoreDeltas[i] = -basePoints;
      }
    }

    const coinDeltas = scoreDeltas.map((sd) => sd * this.rules.baseBet);
    const bankruptcyEvents: BankruptcyEvent[] = [];

    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      s.score += scoreDeltas[i];
      s.coins += coinDeltas[i];
      if (s.userId) {
        const isWin = i === winnerSeat;
        const row = queryOne<{
          coins: number;
          total_games: number;
          total_wins: number;
          self_draw_wins: number;
          highest_fan: number;
          highest_fan_name: string;
        }>(
          'SELECT coins, total_games, total_wins, self_draw_wins, highest_fan, highest_fan_name FROM users WHERE id = ?',
          [s.userId]
        );
        if (row) {
          const updatedCoins = row.coins + coinDeltas[i];
          const newHighestFan = isWin && totalFan > row.highest_fan ? totalFan : row.highest_fan;
          const topFanName = evalRes.fans[0]?.name || '';
          const newHighestName = isWin && totalFan > row.highest_fan ? topFanName : row.highest_fan_name;
          runSql(
            `UPDATE users SET coins = ?, total_games = total_games + 1,
               total_wins = total_wins + ?, self_draw_wins = self_draw_wins + ?,
               highest_fan = ?, highest_fan_name = ?
             WHERE id = ?`,
            [
              updatedCoins,
              isWin ? 1 : 0,
              isWin && isSelfDraw ? 1 : 0,
              newHighestFan,
              newHighestName,
              s.userId,
            ],
            false
          );
          s.coins = updatedCoins;

          // Automatic bankruptcy subsidy when player coins drop negative!
          if (updatedCoins < 0) {
            const sub = tryTriggerBankruptcySubsidy(s.userId);
            if (sub.triggered) {
              s.coins = sub.newCoins;
              bankruptcyEvents.push({
                userId: s.userId,
                seatIndex: i,
                nickname: s.nickname,
                amount: sub.amount,
                remainingToday: sub.remainingToday,
              });
            }
          }
        }
      }
    }

    // Record match history in DB
    this.recordReplayFrame(winnerSeat, 'hu', `${winner.nickname} ${winType === 'self_draw' ? '自摸' : '点炮'}和牌 · ${totalFan}番`, winningTile);
    this.saveMatchRecord({
      isDraw: false,
      winnerSeat,
      winType,
      totalFan,
      fans: finalFans,
      coinDeltas,
      scoreDeltas,
    });
    saveDb();

    // Emit VFX: Special Cut-in if high/special fan, plus Hu stamp
    if (evalRes.specialCutIn) {
      this.emitVfx({
        id: uuidv4(),
        type: 'special_cutin',
        seatIndex: winnerSeat,
        characterId: winner.characterId,
        label: evalRes.specialCutIn,
        subLabel: `${totalFan}番 · 绝命逆转`,
        fanTotal: totalFan,
        tiles: [...winner.hand, ...winner.melds.flatMap((m) => m.tiles)],
      });
      if (totalFan >= 48) {
        this.broadcaster.broadcastGlobalMarquee(
          '全服喜报',
          `【${winner.nickname}】在 ${this.roomCode} 房用「${CHARACTER_MAP[winner.characterId].name}」胡出 ${evalRes.specialCutIn}（${totalFan}番）！`
        );
      }
    } else {
      this.emitVfx({
        id: uuidv4(),
        type: 'hu',
        seatIndex: winnerSeat,
        characterId: winner.characterId,
        tile: winningTile,
        label: isSelfDraw ? '自摸' : '和牌',
        fanTotal: totalFan,
      });
    }

    const isMatchOver = this.handNumber >= this.totalHands;
    this.status = isMatchOver ? 'finished' : 'round_end';
    this.settlement = {
      isDraw: false,
      winnerSeat,
      loserSeat,
      winType,
      winningTile,
      winnerHand: sortTiles(winner.hand),
      winnerMelds: winner.melds,
      winnerFlowers: winner.flowers,
      fans: finalFans,
      totalFan,
      specialCutIn: evalRes.specialCutIn,
      coinDeltas,
      scoreDeltas,
      finalCoins: this.seats.map((s) => s.coins),
      bankruptcyEvents,
      isMatchOver,
      nextRoundCountdownSec: 0,
    };
    this.handHistory.push({
      handNumber: this.handNumber,
      roundWind: this.roundWind,
      isDraw: false,
      winnerSeat,
      loserSeat,
      winType,
      totalFan,
      fans: finalFans,
      winningTile,
      winnerHand: sortTiles(winner.hand),
      winnerMelds: winner.melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
      winnerFlowers: [...winner.flowers],
      coinDeltas: [...coinDeltas],
      playerNicknames: this.seats.map((s) => s.nickname),
    });

    for (const s of this.seats) {
      s.ready = s.isBot;
    }
    this.syncAll();
  }

  private finishRoundAsDraw(): void {
    this.clearTimers();
    for (const s of this.seats) {
      if (s.userId) {
        runSql('UPDATE users SET total_games = total_games + 1 WHERE id = ?', [s.userId], false);
      }
    }
    this.recordReplayFrame(this.currentTurnSeat, 'draw_end', '荒庄流局（牌墙摸完）');
    this.saveMatchRecord({
      isDraw: true,
      winnerSeat: null,
      winType: 'draw',
      totalFan: 0,
      fans: [],
      coinDeltas: [0, 0, 0, 0],
      scoreDeltas: [0, 0, 0, 0],
    });
    saveDb();

    const isMatchOver = this.handNumber >= this.totalHands;
    this.status = isMatchOver ? 'finished' : 'round_end';
    this.settlement = {
      isDraw: true,
      winnerSeat: null,
      loserSeat: null,
      winType: 'draw',
      winningTile: null,
      winnerHand: [],
      winnerMelds: [],
      winnerFlowers: [],
      fans: [],
      totalFan: 0,
      specialCutIn: null,
      coinDeltas: [0, 0, 0, 0],
      scoreDeltas: [0, 0, 0, 0],
      finalCoins: this.seats.map((s) => s.coins),
      bankruptcyEvents: [],
      isMatchOver,
      nextRoundCountdownSec: 0,
    };
    this.handHistory.push({
      handNumber: this.handNumber,
      roundWind: this.roundWind,
      isDraw: true,
      winnerSeat: null,
      loserSeat: null,
      winType: 'draw',
      totalFan: 0,
      fans: [],
      winningTile: null,
      winnerHand: [],
      winnerMelds: [],
      winnerFlowers: [],
      coinDeltas: [0, 0, 0, 0],
      playerNicknames: this.seats.map((s) => s.nickname),
    });

    for (const s of this.seats) {
      s.ready = s.isBot;
    }
    this.syncAll();
  }

  private saveMatchRecord(data: {
    isDraw: boolean;
    winnerSeat: number | null;
    winType: string;
    totalFan: number;
    fans: { id: string; name: string; points: number; count: number }[];
    coinDeltas: number[];
    scoreDeltas: number[];
  }): void {
    const matchId = uuidv4();
    const now = new Date().toISOString();
    const winner = data.winnerSeat !== null ? this.seats[data.winnerSeat] : null;
    runSql(
      `INSERT INTO matches (id, room_code, hand_number, round_wind, is_draw, winner_user_id, winner_nickname, winner_character, win_type, total_fan, fans_json, base_bet, replay_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        matchId,
        this.roomCode,
        this.handNumber,
        this.roundWind,
        data.isDraw ? 1 : 0,
        winner?.userId || null,
        winner?.nickname || null,
        winner?.characterId || null,
        data.winType,
        data.totalFan,
        JSON.stringify(data.fans),
        this.rules.baseBet,
        JSON.stringify({
          dealerSeat: this.dealerSeat,
          winnerSeat: data.winnerSeat,
          frames: this.replayFrames,
        }),
        now,
      ],
      false
    );

    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      runSql(
        `INSERT INTO match_players (id, match_id, user_id, seat_index, nickname, is_bot, ai_difficulty, character_id, coin_delta, score_delta, is_winner, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uuidv4(),
          matchId,
          s.userId,
          i,
          s.nickname,
          s.isBot ? 1 : 0,
          s.isBot ? s.aiDifficulty : null,
          s.characterId,
          data.coinDeltas[i],
          data.scoreDeltas[i],
          data.winnerSeat === i ? 1 : 0,
          now,
        ],
        false
      );
    }
  }

  public setPlayerReady(userId: string, ready: boolean): void {
    if (this.status !== 'ready_check' && this.status !== 'round_end') return;
    const idx = this.findSeatByUserId(userId);
    if (idx === -1) return;
    this.seats[idx].ready = ready;
    const humans = this.seats.filter((s) => !s.isBot && s.userId !== null);
    const allHumansReady = humans.length > 0 && humans.every((s) => s.ready);
    if (allHumansReady) {
      this.startNextHand();
    } else {
      this.syncAll();
    }
  }

  public readyForNextRound(userId: string): void {
    this.setPlayerReady(userId, true);
  }

  /** Strict info isolation: ONLY populate hand/lastDrawn for viewerSeat! */
  public getSnapshotForSeat(viewerSeat: number): RoomStateSnapshot {
    const viewerUser = this.seats[viewerSeat]?.userId;
    const viewerCheat = viewerUser ? getUserCheatState(viewerUser) : { enabled: false, config: { xrayHands: false } };
    const canXray = Boolean(viewerCheat.enabled && viewerCheat.config.xrayHands);

    const players: PublicPlayerState[] = this.seats.map((s) => {
      const isSelf = s.seatIndex === viewerSeat;
      return {
        seatIndex: s.seatIndex,
        userId: s.userId,
        isBot: s.isBot,
        aiDifficulty: s.isBot ? s.aiDifficulty : undefined,
        llmBotId: s.isBot ? s.llmBotId : undefined,
        avatarUrl: s.isBot ? s.avatarUrl : undefined,
        portraitUrl: s.isBot ? s.portraitUrl : undefined,
        nickname: s.nickname,
        characterId: s.characterId,
        avatarFrame: s.avatarFrame,
        coins: s.coins,
        score: s.score,
        wind: s.wind,
        connected: s.connected,
        ready: s.ready,
        isAutoManaged: s.isAutoManaged,
        isTing: s.isTing,
        cheatEnabled: !s.isBot && s.userId ? getUserCheatState(s.userId).enabled : undefined,
        handCount: s.hand.length,
        hand: isSelf || canXray || this.status === 'round_end' || this.status === 'finished' ? [...s.hand] : undefined,
        melds: s.melds.map((m) => ({
          ...m,
          tiles:
            m.type === 'kong_concealed' && !isSelf && !canXray && this.status !== 'round_end' && this.status !== 'finished'
              ? (['W1', 'W1', 'W1', 'W1'] as TileCode[])
              : [...m.tiles],
        })),
        discards: [...s.discards],
        flowers: [...s.flowers],
        lastDrawn: isSelf ? s.lastDrawn : undefined,
      };
    });

    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      hostSeat: this.hostSeat,
      status: this.status,
      rules: { ...this.rules },
      roundWind: this.roundWind,
      dealerSeat: this.dealerSeat,
      handNumber: this.handNumber,
      totalHands: this.totalHands,
      wallRemaining: this.wall.length,
      currentTurnSeat: this.currentTurnSeat,
      turnDeadlineMs: this.turnDeadlineMs,
      lastDiscard: this.lastDiscard,
      players,
      mySeat: viewerSeat,
      pendingClaims: this.pendingClaimsBySeat.get(viewerSeat) || [],
      selfActions: this.getSelfActions(viewerSeat),
      tingDiscardTiles: this.getTingDiscardTiles(viewerSeat),
      settlement: this.settlement,
      awaitingOtherClaims:
        (this.pendingClaimsBySeat.size > 0 && !(this.pendingClaimsBySeat.get(viewerSeat)?.length)) ||
        (this.pendingRobbingKong !== null && !this.pendingRobbingKong.eligibleSeats.has(viewerSeat)) ||
        this.pendingFlowerSeat !== null,
      handHistory: this.handHistory,
      voiceEnabled: isLiveKitConfigured(),
      voiceSession: this.voiceSession
        ? {
            active: true,
            mode: this.voiceSession.mode,
            hostUserId: this.voiceSession.hostUserId,
            hostNickname: this.voiceSession.hostNickname,
            participantIds: Array.from(this.voiceSession.participantIds),
          }
        : null,
    };
  }

  public getAdminSummary() {
    const humans = this.getHumanCount();
    const bots = this.seats.filter((s) => s.isBot).length;
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      status: this.status,
      hostNickname: this.seats[this.hostSeat]?.nickname || '-',
      composition: `${humans} 玩家 + ${bots} AI`,
      humans,
      bots,
      roundWind: this.roundWind,
      handNumber: this.handNumber,
      totalHands: this.totalHands,
      baseBet: this.rules.baseBet,
      wallRemaining: this.wall.length,
      players: this.seats
        .filter((s) => s.userId || s.isBot)
        .map((s) => ({
          seatIndex: s.seatIndex,
          userId: s.userId,
          nickname: s.nickname,
          isBot: s.isBot,
          aiDifficulty: s.isBot ? AI_DIFFICULTY_LABELS[s.aiDifficulty] : null,
          characterId: s.characterId,
          connected: s.connected,
          isAutoManaged: s.isAutoManaged,
          coins: s.coins,
          score: s.score,
        })),
    };
  }

  public syncAll(): void {
    for (const s of this.seats) {
      if (s.userId && s.connected && !s.minimized) {
        this.broadcaster.sendToUser(s.userId, 'room:state', this.getSnapshotForSeat(s.seatIndex));
      }
    }
  }

  private emitVfx(vfx: GameVfxEvent): void {
    const seat = this.seats[vfx.seatIndex];
    const enriched: GameVfxEvent = {
      ...vfx,
      nickname: vfx.nickname || seat?.nickname || '',
    };
    this.broadcaster.broadcastVfx(this.roomId, enriched);
  }

  public dissolve(reason: string): void {
    this.clearTimers();
    if (this.voiceSession) {
      this.voiceSession = null;
      for (const s of this.seats) {
        if (s.userId && s.connected) {
          this.broadcaster.sendToUser(s.userId, 'voice:ended', { reason: '房间已解散，语音会话自动终止' });
        }
      }
    }
    for (const s of this.seats) {
      if (s.disconnectTimer) {
        clearTimeout(s.disconnectTimer);
        s.disconnectTimer = null;
      }
      if (s.userId) {
        this.broadcaster.sendToUser(s.userId, 'room:dissolved', { reason });
      }
    }
  }

  public clearTurnTimers(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.claimTimer) {
      clearTimeout(this.claimTimer);
      this.claimTimer = null;
    }
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
  }

  private recordReplayFrame(
    actionSeat: number,
    actionType: ReplayFrame['actionType'],
    actionLabel: string,
    actionTile?: TileCode
  ): void {
    this.replayFrames.push({
      step: this.replayFrames.length,
      actionSeat,
      actionType,
      actionTile,
      actionLabel,
      wallRemaining: this.wall.length,
      lastDiscard: this.lastDiscard ? { ...this.lastDiscard } : null,
      seats: this.seats.map((s) => ({
        seatIndex: s.seatIndex,
        userId: s.userId,
        nickname: s.nickname,
        characterId: s.characterId,
        wind: s.wind,
        isBot: s.isBot,
        isTing: s.isTing,
        hand: [...s.hand],
        melds: s.melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
        discards: [...s.discards],
        flowers: [...s.flowers],
      })),
    });
  }

  public clearTimers(): void {
    this.clearTurnTimers();
    if (this.nextRoundTimer) {
      clearTimeout(this.nextRoundTimer);
      this.nextRoundTimer = null;
    }
  }
}
