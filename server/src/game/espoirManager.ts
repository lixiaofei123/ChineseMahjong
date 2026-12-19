import { v4 as uuidv4 } from 'uuid';
import {
  CHARACTERS,
  CharacterId,
  EspoirPlayerPublicState,
  EspoirRoomSnapshot,
  EspoirRoundResult,
  EspoirSettlement,
  RpsCard,
  RpsCounts,
  VoiceSessionState,
} from '@guobiao/shared';
import { queryOne, runSql, saveDb } from '../db';
import { isLiveKitConfigured } from '../voice/livekitToken';

const ENTRY_FEE_COINS = 3000;
const INITIAL_STARS = 3;
const STAR_CASHOUT_COINS = 900;

interface EspoirSeatInternal {
  seatIndex: 0 | 1;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  isBot: boolean;
  coins: number;
  stars: number;
  connected: boolean;
  /** Publicly known remaining counts (only decremented AFTER both reveal!) */
  publicCounts: RpsCounts;
  placedCard: RpsCard | null;
  checked: boolean;
  lastRevealedCard: RpsCard | null;
}

export interface EspoirBroadcaster {
  sendToUser: (userId: string, event: string, payload: unknown) => void;
}

function compareRps(a: RpsCard, b: RpsCard): 0 | 1 | null {
  if (a === b) return null;
  if (
    (a === 'rock' && b === 'scissors') ||
    (a === 'scissors' && b === 'paper') ||
    (a === 'paper' && b === 'rock')
  ) {
    return 0;
  }
  return 1;
}

export class EspoirRoom {
  public readonly roomId = uuidv4();
  public hostSeat: 0 | 1 = 0;
  public status: 'waiting' | 'playing' | 'revealing' | 'finished' = 'waiting';
  public roundNumber = 0;
  public seats: [EspoirSeatInternal | null, EspoirSeatInternal | null] = [null, null];
  public lastRoundResult: EspoirRoundResult | null = null;
  public settlement: EspoirSettlement | null = null;
  public voiceSession: VoiceSessionState | null = null;
  private revealTimer: NodeJS.Timeout | null = null;
  private judgeTimer: NodeJS.Timeout | null = null;
  private botTimer: NodeJS.Timeout | null = null;
  private botCheckTimer: NodeJS.Timeout | null = null;

  constructor(
    public readonly roomCode: string,
    private broadcaster: EspoirBroadcaster
  ) {}

  private clearBotTimers(): void {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.botCheckTimer) {
      clearTimeout(this.botCheckTimer);
      this.botCheckTimer = null;
    }
  }

  public findSeat(userId: string): number {
    if (this.seats[0]?.userId === userId) return 0;
    if (this.seats[1]?.userId === userId) return 1;
    return -1;
  }

  public hasHuman(): boolean {
    return Boolean((this.seats[0] && !this.seats[0].isBot) || (this.seats[1] && !this.seats[1].isBot));
  }

  public join(user: {
    id: string;
    nickname: string;
    characterId: CharacterId;
    coins: number;
  }): { ok: boolean; error?: string } {
    const existing = this.findSeat(user.id);
    if (existing !== -1) {
      const s = this.seats[existing as 0 | 1]!;
      s.connected = true;
      s.coins = user.coins;
      s.characterId = user.characterId;
      this.syncAll();
      return { ok: true };
    }

    if (this.status !== 'waiting') {
      return { ok: false, error: '该希望之船房间已开局，无法加入' };
    }
    if (user.coins < ENTRY_FEE_COINS) {
      return { ok: false, error: `金币不足，登船需要至少 ${ENTRY_FEE_COINS} 金币` };
    }

    const slot: 0 | 1 | null = !this.seats[0] ? 0 : !this.seats[1] ? 1 : null;
    if (slot === null) {
      return { ok: false, error: '该房间已满（限 2 人对决）' };
    }

    const hadOther = Boolean(this.seats[0] || this.seats[1]);
    this.seats[slot] = {
      seatIndex: slot,
      userId: user.id,
      nickname: user.nickname,
      characterId: user.characterId,
      isBot: false,
      coins: user.coins,
      stars: INITIAL_STARS,
      connected: true,
      publicCounts: { rock: 4, scissors: 4, paper: 4 },
      placedCard: null,
      checked: false,
      lastRevealedCard: null,
    };
    if (!hadOther) this.hostSeat = slot;
    this.syncAll();
    return { ok: true };
  }

  public addBot(requesterId: string): { ok: boolean; error?: string } {
    const reqIdx = this.findSeat(requesterId);
    if (reqIdx !== this.hostSeat) return { ok: false, error: '只有房主可以添加 AI 对手' };
    if (this.status !== 'waiting') return { ok: false, error: '对决已开始，无法添加 AI' };

    const slot: 0 | 1 | null = !this.seats[0] ? 0 : !this.seats[1] ? 1 : null;
    if (slot === null) return { ok: false, error: '房间已满，无需添加 AI' };

    const hostChar = this.seats[this.hostSeat]?.characterId;
    const candidateChars = CHARACTERS.filter((c) => c.id !== hostChar);
    const chosen = candidateChars[Math.floor(Math.random() * candidateChars.length)] || CHARACTERS[1];

    this.seats[slot] = {
      seatIndex: slot,
      userId: `espoir-bot-${uuidv4().slice(0, 8)}`,
      nickname: `${chosen.name} (AI)`,
      characterId: chosen.id,
      isBot: true,
      coins: 20000,
      stars: INITIAL_STARS,
      connected: true,
      publicCounts: { rock: 4, scissors: 4, paper: 4 },
      placedCard: null,
      checked: false,
      lastRevealedCard: null,
    };
    this.syncAll();
    return { ok: true };
  }

  public removeBot(requesterId: string): { ok: boolean; error?: string } {
    const reqIdx = this.findSeat(requesterId);
    if (reqIdx !== this.hostSeat) return { ok: false, error: '只有房主可以移除 AI 对手' };
    if (this.status !== 'waiting') return { ok: false, error: '对决已开始，无法移除 AI' };

    const other: 0 | 1 = this.hostSeat === 0 ? 1 : 0;
    if (!this.seats[other]?.isBot) return { ok: false, error: '当前对手不是 AI' };
    this.seats[other] = null;
    this.syncAll();
    return { ok: true };
  }

  public startGame(requesterId: string): { ok: boolean; error?: string } {
    const seatIdx = this.findSeat(requesterId);
    if (seatIdx !== this.hostSeat) return { ok: false, error: '只有房主可以开始对决' };
    if (this.status !== 'waiting' && this.status !== 'finished') {
      return { ok: false, error: '对决正在进行中' };
    }
    const p0 = this.seats[0];
    const p1 = this.seats[1];
    if (!p0 || !p1) return { ok: false, error: '希望之船需要 2 名玩家到齐才能开局（可添加 AI 对手）' };

    // Verify latest DB coins >= 3000 for all human players
    for (const p of [p0, p1]) {
      if (!p.isBot) {
        const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p.userId]);
        if (!row || row.coins < ENTRY_FEE_COINS) {
          return { ok: false, error: `${p.nickname} 金币不足 ${ENTRY_FEE_COINS}，无法开局` };
        }
        p.coins = row.coins;
      } else {
        p.coins = Math.max(20000, p.coins);
      }
    }

    // Deduct 3,000 coins from each player -> exchange for 3 stars
    for (const p of [p0, p1]) {
      p.coins -= ENTRY_FEE_COINS;
      if (!p.isBot) {
        runSql('UPDATE users SET coins = ? WHERE id = ?', [p.coins, p.userId], false);
      }
      p.stars = INITIAL_STARS;
      p.publicCounts = { rock: 4, scissors: 4, paper: 4 };
      p.placedCard = null;
      p.checked = false;
      p.lastRevealedCard = null;
    }
    saveDb();

    this.clearBotTimers();
    this.status = 'playing';
    this.roundNumber = 1;
    this.lastRoundResult = null;
    this.settlement = null;
    this.syncAll();
    this.scheduleBotMoveIfNeeded();
    return { ok: true };
  }

  private scheduleBotMoveIfNeeded(): void {
    this.clearBotTimers();
    if (this.status !== 'playing') return;
    const bot = this.seats.find((s) => s && s.isBot && !s.checked);
    if (!bot) return;

    const available: RpsCard[] = [];
    (['rock', 'scissors', 'paper'] as RpsCard[]).forEach((c) => {
      for (let i = 0; i < bot.publicCounts[c]; i++) available.push(c);
    });
    if (available.length === 0) return;

    const chosen = available[Math.floor(Math.random() * available.length)];
    const thinkMs = 800 + Math.floor(Math.random() * 800);
    this.botTimer = setTimeout(() => {
      if (this.status !== 'playing' || bot.checked) return;
      this.placeCard(bot.userId, chosen);
      this.botCheckTimer = setTimeout(() => {
        if (this.status !== 'playing' || bot.checked) return;
        this.checkLock(bot.userId);
      }, 650);
    }, thinkMs);
  }

  public placeCard(userId: string, card: RpsCard): { ok: boolean; error?: string } {
    if (this.status !== 'playing') return { ok: false, error: '当前不在出牌阶段' };
    const idx = this.findSeat(userId);
    if (idx === -1) return { ok: false, error: '你不在此房间中' };
    const seat = this.seats[idx as 0 | 1]!;
    if (seat.checked) return { ok: false, error: '已点击 CHECK 锁定，无法再换牌' };
    if (seat.publicCounts[card] <= 0) return { ok: false, error: '该类型卡牌已用完' };

    seat.placedCard = card;
    this.syncAll();
    return { ok: true };
  }

  public checkLock(userId: string): { ok: boolean; error?: string } {
    if (this.status !== 'playing') return { ok: false, error: '当前不在出牌阶段' };
    const idx = this.findSeat(userId);
    if (idx === -1) return { ok: false, error: '你不在此房间中' };
    const seat = this.seats[idx as 0 | 1]!;
    if (!seat.placedCard) return { ok: false, error: '请先选择一张牌放到牌桌上再点击 CHECK' };
    if (seat.checked) return { ok: true };

    seat.checked = true;
    const p0 = this.seats[0];
    const p1 = this.seats[1];

    if (p0?.checked && p1?.checked && p0.placedCard && p1.placedCard) {
      this.revealBoth();
    } else {
      this.syncAll();
    }
    return { ok: true };
  }

  private revealBoth(): void {
    this.clearBotTimers();
    if (this.judgeTimer) {
      clearTimeout(this.judgeTimer);
      this.judgeTimer = null;
    }
    if (this.judgeTimer) {
      clearTimeout(this.judgeTimer);
      this.judgeTimer = null;
    }
    if (this.revealTimer) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }

    const p0 = this.seats[0]!;
    const p1 = this.seats[1]!;
    const c0 = p0.placedCard!;
    const c1 = p1.placedCard!;

    // Stage 0: Both checked — keep both cards face-down for 1 second before flipping!
    p0.lastRevealedCard = null;
    p1.lastRevealedCard = null;
    this.lastRoundResult = null;
    this.status = 'revealing';
    this.syncAll();

    // Stage 1: After 1 second, flip both cards face-up & update public counts, hold for 2 seconds!
    const flipTimer = setTimeout(() => {
      if (this.status !== 'revealing' || !this.seats[0] || !this.seats[1]) return;
      p0.publicCounts[c0] = Math.max(0, p0.publicCounts[c0] - 1);
      p1.publicCounts[c1] = Math.max(0, p1.publicCounts[c1] - 1);
      p0.lastRevealedCard = c0;
      p1.lastRevealedCard = c1;
      this.lastRoundResult = null;
      this.syncAll();

      // Stage 2: After 2 seconds of card display, judge winner & transfer star, display judgment for 3 seconds!
      this.judgeTimer = setTimeout(() => {
      if (this.status !== 'revealing' || !this.seats[0] || !this.seats[1]) return;
      const winner = compareRps(c0, c1);
      if (winner === 0) {
        p0.stars += 1;
        p1.stars = Math.max(0, p1.stars - 1);
      } else if (winner === 1) {
        p1.stars += 1;
        p0.stars = Math.max(0, p0.stars - 1);
      }

      const label =
        winner === null
          ? '平局！双方星星不变'
          : `${this.seats[winner]!.nickname} 胜出！夺取 1 颗星`;

      this.lastRoundResult = {
        round: this.roundNumber,
        cards: [c0, c1],
        winnerSeat: winner,
        label,
      };
      this.syncAll();

      // Stage 3: After 3 seconds of showing judgment result, clear & start next round (or finish)
      this.revealTimer = setTimeout(() => {
        this.advanceAfterReveal();
        }, 3000);
      }, 2000);
    }, 1000);
    this.judgeTimer = flipTimer;
  }

  private advanceAfterReveal(): void {
    const p0 = this.seats[0];
    const p1 = this.seats[1];
    if (!p0 || !p1 || this.status !== 'revealing') return;

    const cardsLeft0 = p0.publicCounts.rock + p0.publicCounts.scissors + p0.publicCounts.paper;
    const cardsLeft1 = p1.publicCounts.rock + p1.publicCounts.scissors + p1.publicCounts.paper;

    if (p0.stars <= 0 || p1.stars <= 0) {
      this.finishAndSettle('stars_depleted');
      return;
    }
    if (cardsLeft0 <= 0 || cardsLeft1 <= 0) {
      this.finishAndSettle('cards_exhausted');
      return;
    }

    // Prepare next round
    p0.placedCard = null;
    p0.checked = false;
    p0.lastRevealedCard = null;
    p1.placedCard = null;
    p1.checked = false;
    p1.lastRevealedCard = null;
    this.roundNumber += 1;
    this.status = 'playing';
    this.syncAll();
    this.scheduleBotMoveIfNeeded();
  }

  /**
   * Handle force leave or disconnect:
   * - If waiting/finished -> remove seat cleanly
   * - If playing/revealing -> IMMEDIATELY end game, transfer ALL stars of leaver to stayer, settle 900 coins/star!
   */
  public handleLeaveOrDisconnect(userId: string): boolean {
    const idx = this.findSeat(userId);
    if (idx === -1) return false;

    if (this.status === 'waiting' || this.status === 'finished') {
      this.seats[idx as 0 | 1] = null;
      if (this.hostSeat === idx) {
        const other = idx === 0 ? 1 : 0;
        if (this.seats[other] && !this.seats[other]!.isBot) this.hostSeat = other as 0 | 1;
      }
      this.syncAll();
      return true;
    }

    // Mid-game exit/disconnect -> instant forfeit!
    this.clearBotTimers();
    if (this.revealTimer) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }

    const leaverIdx = idx as 0 | 1;
    const stayerIdx = (idx === 0 ? 1 : 0) as 0 | 1;
    const leaver = this.seats[leaverIdx]!;
    const stayer = this.seats[stayerIdx]!;

    leaver.connected = false;
    stayer.stars += leaver.stars;
    leaver.stars = 0;

    this.finishAndSettle('forfeit', leaverIdx);
    return true;
  }

  private finishAndSettle(
    reason: 'stars_depleted' | 'cards_exhausted' | 'forfeit',
    forfeitSeat?: 0 | 1
  ): void {
    this.clearBotTimers();
    const p0 = this.seats[0]!;
    const p1 = this.seats[1]!;

    const pay0 = p0.stars * STAR_CASHOUT_COINS;
    const pay1 = p1.stars * STAR_CASHOUT_COINS;

    const finalCoins: [number, number] = [p0.coins + pay0, p1.coins + pay1];

    [p0, p1].forEach((p, idx) => {
      const pay = idx === 0 ? pay0 : pay1;
      if (!p.isBot) {
        const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p.userId]);
        const updated = (row ? row.coins : p.coins) + pay;
        p.coins = updated;
        finalCoins[idx as 0 | 1] = updated;
        runSql('UPDATE users SET coins = ? WHERE id = ?', [updated, p.userId], false);
      } else {
        p.coins += pay;
        finalCoins[idx as 0 | 1] = p.coins;
      }
    });
    saveDb();

    const winnerSeat: 0 | 1 | null =
      p0.stars > p1.stars ? 0 : p1.stars > p0.stars ? 1 : null;

    this.status = 'finished';
    this.settlement = {
      reason,
      winnerSeat,
      forfeitSeat,
      finalStars: [p0.stars, p1.stars],
      coinPayouts: [pay0, pay1],
      finalCoins,
      totalRounds: this.roundNumber,
    };

    this.syncAll();
  }


  public startVoiceSession(hostUserId: string, hostNickname: string, mode: 'audio' | 'video' = 'audio'): { ok: boolean; alreadyActive?: boolean; error?: string } {
    if (this.voiceSession && this.voiceSession.active) {
      if (!this.voiceSession.participantIds.includes(hostUserId)) {
        this.voiceSession.participantIds.push(hostUserId);
      }
      return { ok: true, alreadyActive: true };
    }
    this.voiceSession = {
      active: true,
      mode,
      hostUserId,
      hostNickname,
      participantIds: [hostUserId],
    };
    return { ok: true, alreadyActive: false };
  }

  public joinVoiceSession(userId: string): { ok: boolean; error?: string } {
    if (!this.voiceSession || !this.voiceSession.active) {
      return { ok: false, error: '当前房间未开启语音通话' };
    }
    if (!this.voiceSession.participantIds.includes(userId)) {
      this.voiceSession.participantIds.push(userId);
    }
    return { ok: true };
  }

  public leaveVoiceSession(userId: string): { ended: boolean } {
    if (!this.voiceSession || !this.voiceSession.active) return { ended: false };
    this.voiceSession.participantIds = this.voiceSession.participantIds.filter((id) => id !== userId);
    if (this.voiceSession.participantIds.length === 0) {
      this.voiceSession = null;
      return { ended: true };
    }
    return { ended: false };
  }

  public endVoiceSession(requesterId: string): { ok: boolean; error?: string } {
    if (!this.voiceSession || !this.voiceSession.active) return { ok: true };
    if (this.voiceSession.hostUserId !== requesterId) {
      return { ok: false, error: '只有语音发起人可以结束全房语音' };
    }
    this.voiceSession = null;
    return { ok: true };
  }

  public isEmpty(): boolean {
    return !this.hasHuman();
  }

  public getSnapshotForSeat(viewerSeat: number): EspoirRoomSnapshot {
    const p0 = this.seats[0];
    const p1 = this.seats[1];

    const totalRemainingBoard: RpsCounts = {
      rock: (p0?.publicCounts.rock || 0) + (p1?.publicCounts.rock || 0),
      scissors: (p0?.publicCounts.scissors || 0) + (p1?.publicCounts.scissors || 0),
      paper: (p0?.publicCounts.paper || 0) + (p1?.publicCounts.paper || 0),
    };

    const mapSeat = (s: EspoirSeatInternal | null): EspoirPlayerPublicState | null => {
      if (!s) return null;
      const isSelf = s.seatIndex === viewerSeat;
      const displayedCounts: RpsCounts = { ...s.publicCounts };
      if (isSelf && this.status === 'playing' && s.placedCard) {
        displayedCounts[s.placedCard] = Math.max(0, displayedCounts[s.placedCard] - 1);
      }

      return {
        seatIndex: s.seatIndex,
        userId: s.userId,
        nickname: s.nickname,
        characterId: s.characterId,
        isBot: s.isBot,
        coins: s.coins,
        stars: s.stars,
        connected: s.connected,
        hasPlacedCard: Boolean(s.placedCard),
        checked: s.checked,
        displayedCounts,
        myPlacedCard: isSelf ? s.placedCard : undefined,
        revealedCard: this.status === 'revealing' || this.status === 'finished' ? s.lastRevealedCard : null,
      };
    };

    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      hostSeat: this.hostSeat,
      status: this.status,
      roundNumber: this.roundNumber,
      totalRemainingBoard,
      players: [mapSeat(p0), mapSeat(p1)],
      mySeat: viewerSeat,
      lastRoundResult: this.lastRoundResult,
      settlement: this.settlement,
      voiceEnabled: isLiveKitConfigured(),
      voiceSession: this.voiceSession,
    };
  }

  public syncAll(): void {
    for (const s of this.seats) {
      if (s && !s.isBot && s.connected) {
        this.broadcaster.sendToUser(s.userId, 'espoir:state', this.getSnapshotForSeat(s.seatIndex));
      }
    }
  }

  public destroy(): void {
    this.clearBotTimers();
    if (this.judgeTimer) clearTimeout(this.judgeTimer);
    if (this.revealTimer) clearTimeout(this.revealTimer);
  }
}

export class EspoirManager {
  private roomsById = new Map<string, EspoirRoom>();
  private roomsByCode = new Map<string, EspoirRoom>();
  private userToRoomId = new Map<string, string>();

  constructor(private broadcaster: EspoirBroadcaster) {}

  private generateCode(): string {
    for (let i = 0; i < 50; i++) {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      if (!this.roomsByCode.has(code)) return code;
    }
    return String(Date.now()).slice(-6);
  }

  public createRoom(user: {
    id: string;
    nickname: string;
    characterId: CharacterId;
    coins: number;
  }): { ok: boolean; room?: EspoirRoom; error?: string } {
    this.leaveRoom(user.id);
    if (user.coins < ENTRY_FEE_COINS) {
      return { ok: false, error: `金币不足，登船创建房间需要至少 ${ENTRY_FEE_COINS} 金币` };
    }
    const code = this.generateCode();
    const room = new EspoirRoom(code, this.broadcaster);
    const res = room.join(user);
    if (!res.ok) return { ok: false, error: res.error };

    this.roomsById.set(room.roomId, room);
    this.roomsByCode.set(code, room);
    this.userToRoomId.set(user.id, room.roomId);
    return { ok: true, room };
  }

  public joinByCode(
    user: { id: string; nickname: string; characterId: CharacterId; coins: number },
    roomCode: string
  ): { ok: boolean; room?: EspoirRoom; error?: string } {
    const clean = roomCode.trim();
    const room = this.roomsByCode.get(clean);
    if (!room) return { ok: false, error: '未找到该希望之船房号' };

    const prevId = this.userToRoomId.get(user.id);
    if (prevId && prevId !== room.roomId) this.leaveRoom(user.id);

    const res = room.join(user);
    if (!res.ok) return { ok: false, error: res.error };

    this.userToRoomId.set(user.id, room.roomId);
    return { ok: true, room };
  }

  public getRoomForUser(userId: string): EspoirRoom | null {
    const rid = this.userToRoomId.get(userId);
    if (!rid) return null;
    return this.roomsById.get(rid) || null;
  }

  public leaveRoom(userId: string): void {
    const rid = this.userToRoomId.get(userId);
    if (!rid) return;
    const room = this.roomsById.get(rid);
    this.userToRoomId.delete(userId);
    if (room) {
      room.handleLeaveOrDisconnect(userId);
      if (room.isEmpty()) {
        room.destroy();
        this.roomsById.delete(room.roomId);
        this.roomsByCode.delete(room.roomCode);
      }
    }
  }

  public handleDisconnect(userId: string): void {
    this.leaveRoom(userId);
  }
}
