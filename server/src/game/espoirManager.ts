import { v4 as uuidv4 } from 'uuid';
import {
  CharacterId,
  EspoirPlayerPublicState,
  EspoirRoomSnapshot,
  EspoirRoundResult,
  EspoirSettlement,
  RpsCard,
  RpsCounts,
} from '@guobiao/shared';
import { queryOne, runSql, saveDb } from '../db';

const ENTRY_FEE_COINS = 3000;
const INITIAL_STARS = 3;
const STAR_CASHOUT_COINS = 900;

interface EspoirSeatInternal {
  seatIndex: 0 | 1;
  userId: string;
  nickname: string;
  characterId: CharacterId;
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
  private revealTimer: NodeJS.Timeout | null = null;

  constructor(
    public readonly roomCode: string,
    private broadcaster: EspoirBroadcaster
  ) {}

  public findSeat(userId: string): number {
    if (this.seats[0]?.userId === userId) return 0;
    if (this.seats[1]?.userId === userId) return 1;
    return -1;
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

  public startGame(requesterId: string): { ok: boolean; error?: string } {
    const seatIdx = this.findSeat(requesterId);
    if (seatIdx !== this.hostSeat) return { ok: false, error: '只有房主可以开始对决' };
    if (this.status !== 'waiting' && this.status !== 'finished') {
      return { ok: false, error: '对决正在进行中' };
    }
    const p0 = this.seats[0];
    const p1 = this.seats[1];
    if (!p0 || !p1) return { ok: false, error: '希望之船需要 2 名玩家到齐才能开局' };

    // Verify latest DB coins >= 3000 for BOTH players
    const r0 = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p0.userId]);
    const r1 = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p1.userId]);
    if (!r0 || r0.coins < ENTRY_FEE_COINS) {
      return { ok: false, error: `${p0.nickname} 金币不足 ${ENTRY_FEE_COINS}，无法开局` };
    }
    if (!r1 || r1.coins < ENTRY_FEE_COINS) {
      return { ok: false, error: `${p1.nickname} 金币不足 ${ENTRY_FEE_COINS}，无法开局` };
    }

    // Deduct 3,000 coins from each player -> exchange for 3 stars
    p0.coins = r0.coins - ENTRY_FEE_COINS;
    p1.coins = r1.coins - ENTRY_FEE_COINS;
    runSql('UPDATE users SET coins = ? WHERE id = ?', [p0.coins, p0.userId], false);
    runSql('UPDATE users SET coins = ? WHERE id = ?', [p1.coins, p1.userId], false);
    saveDb();

    for (const p of [p0, p1]) {
      p.stars = INITIAL_STARS;
      p.publicCounts = { rock: 4, scissors: 4, paper: 4 };
      p.placedCard = null;
      p.checked = false;
      p.lastRevealedCard = null;
    }

    this.status = 'playing';
    this.roundNumber = 1;
    this.lastRoundResult = null;
    this.settlement = null;
    this.syncAll();
    return { ok: true };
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
    const p0 = this.seats[0]!;
    const p1 = this.seats[1]!;
    const c0 = p0.placedCard!;
    const c1 = p1.placedCard!;

    // STRICT RULE: Decrement publicCounts (and therefore opponent display + top LED scoreboard) ONLY now on reveal!
    p0.publicCounts[c0] = Math.max(0, p0.publicCounts[c0] - 1);
    p1.publicCounts[c1] = Math.max(0, p1.publicCounts[c1] - 1);
    p0.lastRevealedCard = c0;
    p1.lastRevealedCard = c1;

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
    this.status = 'revealing';
    this.syncAll();

    if (this.revealTimer) clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => {
      this.advanceAfterReveal();
    }, 2600);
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
        if (this.seats[other]) this.hostSeat = other as 0 | 1;
      }
      this.syncAll();
      return true;
    }

    // Mid-game exit/disconnect -> instant forfeit!
    if (this.revealTimer) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }

    const leaverIdx = idx as 0 | 1;
    const stayerIdx = (idx === 0 ? 1 : 0) as 0 | 1;
    const leaver = this.seats[leaverIdx]!;
    const stayer = this.seats[stayerIdx]!;

    leaver.connected = false;
    // Transfer ALL remaining stars of the fleeing player to the staying player!
    stayer.stars += leaver.stars;
    leaver.stars = 0;

    this.finishAndSettle('forfeit', leaverIdx);
    return true;
  }

  private finishAndSettle(
    reason: 'stars_depleted' | 'cards_exhausted' | 'forfeit',
    forfeitSeat?: 0 | 1
  ): void {
    const p0 = this.seats[0]!;
    const p1 = this.seats[1]!;

    const pay0 = p0.stars * STAR_CASHOUT_COINS;
    const pay1 = p1.stars * STAR_CASHOUT_COINS;

    const r0 = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p0.userId]);
    const r1 = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p1.userId]);

    const finalCoins0 = (r0 ? r0.coins : p0.coins) + pay0;
    const finalCoins1 = (r1 ? r1.coins : p1.coins) + pay1;
    p0.coins = finalCoins0;
    p1.coins = finalCoins1;

    runSql('UPDATE users SET coins = ? WHERE id = ?', [finalCoins0, p0.userId], false);
    runSql('UPDATE users SET coins = ? WHERE id = ?', [finalCoins1, p1.userId], false);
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
      finalCoins: [finalCoins0, finalCoins1],
      totalRounds: this.roundNumber,
    };

    this.syncAll();
  }

  public isEmpty(): boolean {
    return !this.seats[0] && !this.seats[1];
  }

  public getSnapshotForSeat(viewerSeat: number): EspoirRoomSnapshot {
    const p0 = this.seats[0];
    const p1 = this.seats[1];

    // Top-center LED scoreboard: strictly sum of publicCounts (ONLY updated after both reveal!)
    const totalRemainingBoard: RpsCounts = {
      rock: (p0?.publicCounts.rock || 0) + (p1?.publicCounts.rock || 0),
      scissors: (p0?.publicCounts.scissors || 0) + (p1?.publicCounts.scissors || 0),
      paper: (p0?.publicCounts.paper || 0) + (p1?.publicCounts.paper || 0),
    };

    const mapSeat = (s: EspoirSeatInternal | null): EspoirPlayerPublicState | null => {
      if (!s) return null;
      const isSelf = s.seatIndex === viewerSeat;
      // STRICT RULE:
      // - Self: immediately subtract placedCard while playing (and restore when swapped!)
      // - Opponent: strictly publicCounts (only updated after both reveal!)
      const displayedCounts: RpsCounts = { ...s.publicCounts };
      if (isSelf && this.status === 'playing' && s.placedCard) {
        displayedCounts[s.placedCard] = Math.max(0, displayedCounts[s.placedCard] - 1);
      }

      return {
        seatIndex: s.seatIndex,
        userId: s.userId,
        nickname: s.nickname,
        characterId: s.characterId,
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
    };
  }

  public syncAll(): void {
    for (const s of this.seats) {
      if (s && s.connected) {
        this.broadcaster.sendToUser(s.userId, 'espoir:state', this.getSnapshotForSeat(s.seatIndex));
      }
    }
  }

  public destroy(): void {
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
