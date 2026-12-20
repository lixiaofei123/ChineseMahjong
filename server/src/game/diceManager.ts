import { v4 as uuidv4 } from 'uuid';
import {
  CHARACTERS,
  CharacterId,
  DICE_DANGER_SPAN_DEG,
  DICE_MAX_BET_CHOICES,
  DiceHandResult,
  DiceMatchReplayData,
  DicePhase,
  DicePlayerPublicState,
  DiceRollAttemptSummary,
  DiceRollEvent,
  DiceRoomSnapshot,
  DiceRoundSettlement,
  DiceRoundSettlementRow,
  VoiceSessionState,
  evaluateChinchirorin,
  getDiceGreenSpanDeg,
  isChargeInDangerZone,
  pickNonOverlappingGreenStart,
  rollChinchirorinDice,
  settlePlayerVsDealer,
  shouldDealerEndAfterRound1,
} from '@guobiao/shared';
import { getSystemConfig, queryOne, runSql, saveDb } from '../db';

export interface DiceBroadcaster {
  sendToUser: (userId: string, event: string, payload: unknown) => void;
}

export interface DiceJoinInfo {
  id: string;
  nickname: string;
  characterId: CharacterId;
  coins: number;
}

interface DicePlayerInternal {
  seatIndex: number;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  isBot: boolean;
  coins: number;
  connected: boolean;
  ready: boolean;
  bet: number;
  betLocked: boolean;
  attemptsUsed: number;
  finalHand: DiceHandResult | null;
  rollHistory: DiceRollAttemptSummary[];
  lastRoundDelta: number;
  lastRoundMult: number;
}

const MAX_DICE_PLAYERS = 6;
const MIN_BET = 100;
const OHTSUKI_456_CHANCE = 0.15;

export class DiceRoom {
  public readonly roomId: string;
  public readonly roomCode: string;
  public hostUserId: string;
  public maxBet = 20000;
  public phase: DicePhase = 'waiting';
  public roundNumber = 0;
  public dealerSeat = 0;
  public dealerRoundCount = 1; // 1 or 2
  public dealerOfferSeat = 0;
  public dealerOfferSkippedCount = 0;
  public activeRollSeat = 0;
  public dangerStartDeg = 60;
  public greenStartDeg = 200;
  public greenSpanDeg = 7.2;
  public turnDeadlineAt: number | null = null;
  public players: DicePlayerInternal[] = [];
  public lastRoll: DiceRollEvent | null = null;
  public roundRolls: DiceRollEvent[] = [];
  public settlement: DiceRoundSettlement | null = null;
  public voiceSession: VoiceSessionState | null = null;

  private rollSeq = 0;
  private animLocked = false;
  private turnTimer: NodeJS.Timeout | null = null;
  private stepTimer: NodeJS.Timeout | null = null;
  private botTimers: NodeJS.Timeout[] = [];
  private broadcaster: DiceBroadcaster;

  constructor(roomCode: string, host: DiceJoinInfo, broadcaster: DiceBroadcaster) {
    this.roomId = uuidv4();
    this.roomCode = roomCode;
    this.hostUserId = host.id;
    this.broadcaster = broadcaster;
    this.players.push({
      seatIndex: 0,
      userId: host.id,
      nickname: host.nickname,
      characterId: host.characterId,
      isBot: false,
      coins: host.coins,
      connected: true,
      ready: true,
      bet: 0,
      betLocked: false,
      attemptsUsed: 0,
      finalHand: null,
      rollHistory: [],
      lastRoundDelta: 0,
      lastRoundMult: 0,
    });
  }

  public getPlayer(userId: string): DicePlayerInternal | undefined {
    return this.players.find((p) => p.userId === userId);
  }

  private isVoiceConfigured(): boolean {
    const cfg = getSystemConfig();
    return Boolean(cfg.livekitUrl && cfg.livekitApiKey && cfg.livekitApiSecret);
  }

  // ==================== AUDIO-ONLY PERSISTENT VOICE ====================
  public startVoiceSession(userId: string, nickname: string): { ok: true; alreadyActive: boolean } | { ok: false; error: string } {
    if (!this.getPlayer(userId)) return { ok: false, error: '你不在该房间内' };
    if (this.voiceSession?.active) {
      if (!this.voiceSession.participantIds.includes(userId)) {
        this.voiceSession.participantIds.push(userId);
      }
      return { ok: true, alreadyActive: true };
    }
    this.voiceSession = {
      active: true,
      mode: 'audio',
      hostUserId: userId,
      hostNickname: nickname,
      participantIds: [userId],
    };
    return { ok: true, alreadyActive: false };
  }

  public joinVoiceSession(userId: string): { ok: true } | { ok: false; error: string } {
    if (!this.getPlayer(userId)) return { ok: false, error: '你不在该房间内' };
    if (!this.voiceSession?.active) return { ok: false, error: '当前没有进行中的语音通话' };
    if (!this.voiceSession.participantIds.includes(userId)) {
      this.voiceSession.participantIds.push(userId);
    }
    return { ok: true };
  }

  public leaveVoiceSession(userId: string): { ended: boolean } {
    if (!this.voiceSession) return { ended: false };
    if (this.voiceSession.hostUserId === userId) {
      this.voiceSession = null;
      return { ended: true };
    }
    this.voiceSession.participantIds = this.voiceSession.participantIds.filter((id) => id !== userId);
    if (this.voiceSession.participantIds.length === 0) {
      this.voiceSession = null;
      return { ended: true };
    }
    return { ended: false };
  }

  public endVoiceSession(userId: string): { ok: true } | { ok: false; error: string } {
    if (!this.voiceSession) return { ok: true };
    if (this.voiceSession.hostUserId !== userId && this.hostUserId !== userId) {
      return { ok: false, error: '只有发起人或房主可以结束全房语音' };
    }
    this.voiceSession = null;
    return { ok: true };
  }

  // ==================== ROOM PREP MANAGEMENT ====================
  public joinPlayer(info: DiceJoinInfo): { ok: true } | { ok: false; error: string } {
    const existing = this.getPlayer(info.id);
    if (existing) {
      existing.connected = true;
      existing.nickname = info.nickname;
      existing.characterId = info.characterId;
      existing.coins = info.coins;
      this.syncAll();
      return { ok: true };
    }
    if (this.phase !== 'waiting') {
      return { ok: false, error: '该地下骰子房间正在进行中，无法中途加入' };
    }
    if (this.players.length >= MAX_DICE_PLAYERS) {
      return { ok: false, error: '房间已满（最多 6 人）' };
    }
    this.players.push({
      seatIndex: this.players.length,
      userId: info.id,
      nickname: info.nickname,
      characterId: info.characterId,
      isBot: false,
      coins: info.coins,
      connected: true,
      ready: false,
      bet: 0,
      betLocked: false,
      attemptsUsed: 0,
      finalHand: null,
      rollHistory: [],
      lastRoundDelta: 0,
      lastRoundMult: 0,
    });
    this.syncAll();
    return { ok: true };
  }

  public addBot(userId: string): { ok: true } | { ok: false; error: string } {
    if (this.hostUserId !== userId) return { ok: false, error: '只有房主可以添加 AI 玩家' };
    if (this.phase !== 'waiting') return { ok: false, error: '游戏进行中无法添加 AI' };
    if (this.players.length >= MAX_DICE_PLAYERS) return { ok: false, error: '房间已满（最多 6 人）' };

    const usedChars = new Set(this.players.map((p) => p.characterId));
    // Prioritize Foreman Ohtsuki first if not taken!
    const preferredOrder: CharacterId[] = ['ohtsuki', 'tonegawa', 'ichijou', 'endou', 'kaiji', 'hyoudou'];
    const charId = preferredOrder.find((c) => !usedChars.has(c)) || CHARACTERS[this.players.length % CHARACTERS.length].id;
    const charMeta = CHARACTERS.find((c) => c.id === charId) || CHARACTERS[0];

    this.players.push({
      seatIndex: this.players.length,
      userId: `bot_dice_${uuidv4().slice(0, 8)}`,
      nickname: `${charMeta.name} (AI)`,
      characterId: charId,
      isBot: true,
      coins: 30000,
      connected: true,
      ready: true,
      bet: 0,
      betLocked: false,
      attemptsUsed: 0,
      finalHand: null,
      rollHistory: [],
      lastRoundDelta: 0,
      lastRoundMult: 0,
    });
    this.syncAll();
    return { ok: true };
  }

  public removeBot(userId: string, botUserId?: string): { ok: true } | { ok: false; error: string } {
    if (this.hostUserId !== userId) return { ok: false, error: '只有房主可以移除 AI 玩家' };
    if (this.phase !== 'waiting') return { ok: false, error: '游戏进行中无法移除 AI' };
    const idx = botUserId
      ? this.players.findIndex((p) => p.isBot && p.userId === botUserId)
      : [...this.players].reverse().findIndex((p) => p.isBot);
    const realIdx = botUserId ? idx : idx === -1 ? -1 : this.players.length - 1 - idx;
    if (realIdx === -1) return { ok: false, error: '当前没有可移除的 AI' };
    this.players.splice(realIdx, 1);
    this.players.forEach((p, i) => {
      p.seatIndex = i;
    });
    this.syncAll();
    return { ok: true };
  }

  public setMaxBet(userId: string, maxBet: number): { ok: true } | { ok: false; error: string } {
    if (this.hostUserId !== userId) return { ok: false, error: '只有房主可以修改单注上限' };
    if (this.phase !== 'waiting') return { ok: false, error: '游戏进行中无法修改上限' };
    if (!DICE_MAX_BET_CHOICES.includes(maxBet as 2000 | 5000 | 20000)) {
      return { ok: false, error: '无效的单注上限' };
    }
    this.maxBet = maxBet;
    this.syncAll();
    return { ok: true };
  }

  // ==================== GAME FLOW STATE MACHINE ====================
  public setReady(userId: string, ready: boolean): { ok: true } | { ok: false; error: string } {
    const p = this.getPlayer(userId);
    if (!p) return { ok: false, error: '你不在房间内' };
    if (this.phase !== 'waiting' && this.phase !== 'round_settlement') {
      return { ok: false, error: '当前阶段无需准备' };
    }
    p.ready = Boolean(ready);
    this.syncAll();

    if (this.phase === 'round_settlement') {
      this.checkAllReadyNextRound();
    }
    return { ok: true };
  }

  private checkAllReadyNextRound(): void {
    if (this.phase !== 'round_settlement' || this.players.length < 2) return;
    const allReady = this.players.every((pl) => pl.isBot || pl.ready);
    if (!allReady) return;
    const dealer = this.players[this.dealerSeat];
    const dealerHand = this.settlement?.dealerHand;
    const earlyEnd = Boolean(dealerHand && this.dealerRoundCount === 1 && shouldDealerEndAfterRound1(dealerHand));
    const dealerStays = Boolean(dealer && this.dealerRoundCount === 1 && !earlyEnd && dealer.coins >= MIN_BET);
    this.proceedNextRound(dealerStays);
  }

  public startGame(userId: string): { ok: true } | { ok: false; error: string } {
    if (this.hostUserId !== userId) return { ok: false, error: '只有房主可以开始游戏' };
    if (this.phase !== 'waiting') return { ok: false, error: '游戏已经开始' };
    if (this.players.length < 2) return { ok: false, error: '至少需要 2 名玩家（可添加 AI 凑桌）' };
    const unready = this.players.filter((pl) => pl.userId !== this.hostUserId && !pl.isBot && !pl.ready);
    if (unready.length > 0) {
      return { ok: false, error: `还有 ${unready.length} 位玩家未准备，需全员准备后才能开局` };
    }

    for (const p of this.players) {
      if (!p.isBot) {
        const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p.userId]);
        if (row) p.coins = row.coins;
      }
      if (p.coins < MIN_BET) {
        return { ok: false, error: `玩家「${p.nickname}」金币不足 ${MIN_BET}，无法开局` };
      }
    }

    this.roundNumber = 0;
    this.dealerOfferSeat = 0;
    this.dealerOfferSkippedCount = 0;
    this.beginDealerOffer(0);
    return { ok: true };
  }

  private clearAllTimers(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.stepTimer) {
      clearTimeout(this.stepTimer);
      this.stepTimer = null;
    }
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers = [];
  }

  private beginDealerOffer(seatIdx: number): void {
    this.clearAllTimers();
    this.phase = 'dealer_offer';
    this.dealerOfferSeat = seatIdx % this.players.length;
    this.settlement = null;
    this.lastRoll = null;
    this.turnDeadlineAt = Date.now() + 10000;
    this.syncAll();

    const candidate = this.players[this.dealerOfferSeat];
    if (!candidate) return;

    if (candidate.isBot || !candidate.connected) {
      const t = setTimeout(() => {
        // Bots accept dealer most of the time (or forced if everyone skipped)
        const accept = this.dealerOfferSkippedCount >= this.players.length - 1 || Math.random() < 0.72;
        this.respondDealerOffer(candidate.userId, accept);
      }, 950);
      this.botTimers.push(t);
    } else {
      this.turnTimer = setTimeout(() => {
        // Timeout -> accept if everyone else skipped, otherwise skip
        const forceAccept = this.dealerOfferSkippedCount >= this.players.length - 1;
        this.respondDealerOffer(candidate.userId, forceAccept);
      }, 10200);
    }
  }

  public respondDealerOffer(userId: string, accept: boolean): { ok: true } | { ok: false; error: string } {
    if (this.phase !== 'dealer_offer') return { ok: false, error: '当前不是选庄阶段' };
    const candidate = this.players[this.dealerOfferSeat];
    if (!candidate || candidate.userId !== userId) return { ok: false, error: '当前不是你选庄' };

    this.clearAllTimers();

    if (accept || this.dealerOfferSkippedCount >= this.players.length - 1) {
      this.dealerSeat = this.dealerOfferSeat;
      this.dealerRoundCount = 1;
      this.dealerOfferSkippedCount = 0;
      // 0.6s dramatic buffer highlighting the new dealer before betting starts!
      this.turnDeadlineAt = null;
      this.syncAll();
      this.stepTimer = setTimeout(() => this.beginBettingRound(), 600);
      return { ok: true };
    }

    // Skipped -> rotate clockwise to next seat
    this.dealerOfferSkippedCount += 1;
    this.beginDealerOffer((this.dealerOfferSeat + 1) % this.players.length);
    return { ok: true };
  }

  private beginBettingRound(): void {
    this.clearAllTimers();
    this.roundNumber += 1;
    this.phase = 'betting';
    this.settlement = null;
    this.lastRoll = null;
    this.roundRolls = [];
    this.animLocked = false;
    this.turnDeadlineAt = Date.now() + 20000;

    for (const p of this.players) {
      if (!p.isBot) {
        const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p.userId]);
        if (row) p.coins = row.coins;
      }
      p.attemptsUsed = 0;
      p.finalHand = null;
      p.rollHistory = [];
      p.lastRoundDelta = 0;
      p.lastRoundMult = 0;
      if (p.seatIndex === this.dealerSeat) {
        p.bet = 0;
        p.betLocked = true;
      } else {
        p.bet = Math.min(500, this.maxBet, Math.max(MIN_BET, p.coins));
        p.betLocked = p.coins < MIN_BET; // Broke player auto-skips betting
      }
    }

    this.syncAll();

    // Schedule AI players to lock bets naturally
    const betChoices = [100, 500, 2000, 5000, 20000].filter((b) => b <= this.maxBet);
    for (const p of this.players) {
      if (p.seatIndex === this.dealerSeat || p.betLocked) continue;
      if (p.isBot || !p.connected) {
        const delay = 500 + Math.floor(Math.random() * 750);
        const t = setTimeout(() => {
          const affordable = betChoices.filter((b) => b <= p.coins);
          const pick = affordable.length > 0 ? affordable[Math.floor(Math.random() * affordable.length)] : MIN_BET;
          this.placeBet(p.userId, pick);
        }, delay);
        this.botTimers.push(t);
      }
    }

    // 15s timeout auto-locks remaining bets
    this.turnTimer = setTimeout(() => {
      for (const p of this.players) {
        if (p.seatIndex !== this.dealerSeat && !p.betLocked) {
          p.bet = Math.min(this.maxBet, Math.max(MIN_BET, Math.min(500, p.coins)));
          p.betLocked = true;
        }
      }
      this.transitionToDealerRoll();
    }, 20200);
  }

  public placeBet(userId: string, amount: number): { ok: true } | { ok: false; error: string } {
    if (this.phase !== 'betting') return { ok: false, error: '当前不在下注阶段' };
    const p = this.getPlayer(userId);
    if (!p) return { ok: false, error: '你不在房间内' };
    if (p.seatIndex === this.dealerSeat) return { ok: false, error: '庄家无需下注' };

    const clean = Math.floor(Number(amount));
    if (!Number.isFinite(clean) || clean < MIN_BET || clean > this.maxBet) {
      return { ok: false, error: `下注金额须在 ${MIN_BET} ~ ${this.maxBet.toLocaleString()} 之间` };
    }
    if (clean > p.coins) {
      return { ok: false, error: '金币余额不足' };
    }

    p.bet = clean;
    p.betLocked = true;
    this.syncAll();

    const allLocked = this.players.every((pl) => pl.seatIndex === this.dealerSeat || pl.betLocked);
    if (allLocked) {
      this.clearAllTimers();
      // 0.55s buffer so everyone sees locked bets before dealer starts rolling
      this.stepTimer = setTimeout(() => this.transitionToDealerRoll(), 550);
    }
    return { ok: true };
  }

  private transitionToDealerRoll(): void {
    this.clearAllTimers();
    this.phase = 'dealer_rolling';
    this.activeRollSeat = this.dealerSeat;
    this.prepareNextRollTurn();
  }

  private prepareNextRollTurn(): void {
    this.clearAllTimers();
    this.animLocked = false;
    const roller = this.players[this.activeRollSeat];
    if (!roller) return;

    this.dangerStartDeg = Math.floor(Math.random() * 360);
    this.greenSpanDeg = getDiceGreenSpanDeg(roller.characterId);
    this.greenStartDeg = pickNonOverlappingGreenStart(this.dangerStartDeg, this.greenSpanDeg);
    this.turnDeadlineAt = Date.now() + 30000; // 30s Mahjong-style countdown
    this.syncAll();

    if (roller.isBot || !roller.connected) {
      const delay = 650 + Math.floor(Math.random() * 550);
      const t = setTimeout(() => {
        const r = Math.random();
        const aiGreenChance = roller.characterId === 'hyoudou' ? 0.14 : 0.08;
        let angle: number;
        if (r < 0.03) {
          angle = (this.dangerStartDeg + DICE_DANGER_SPAN_DEG * 0.5) % 360;
        } else if (r < 0.03 + aiGreenChance) {
          angle = (this.greenStartDeg + this.greenSpanDeg * 0.5) % 360;
        } else {
          angle = (this.dangerStartDeg + DICE_DANGER_SPAN_DEG + 15) % 360;
        }
        this.performRoll(roller.userId, angle, 0.55 + Math.random() * 0.35);
      }, delay);
      this.botTimers.push(t);
    } else {
      // 30s timeout -> auto safe normal roll
      this.turnTimer = setTimeout(() => {
        const safeAngle = (this.dangerStartDeg + DICE_DANGER_SPAN_DEG + 15) % 360;
        this.performRoll(roller.userId, safeAngle, 0.65);
      }, 30200);
    }
  }

  public performRoll(
    userId: string,
    releaseAngleDeg: number,
    chargePower = 0.7
  ): { ok: true } | { ok: false; error: string } {
    if (this.phase !== 'dealer_rolling' && this.phase !== 'players_rolling') {
      return { ok: false, error: '当前不在掷骰阶段' };
    }
    if (this.animLocked) return { ok: false, error: '请等待本次骰子落地演出完成' };

    const roller = this.players[this.activeRollSeat];
    if (!roller || roller.userId !== userId) return { ok: false, error: '还没轮到你掷骰' };

    this.clearAllTimers();
    this.animLocked = true;
    this.turnDeadlineAt = null;
    roller.attemptsUsed += 1;

    const cleanAngle = Number.isFinite(releaseAngleDeg) ? releaseAngleDeg : (this.dangerStartDeg + DICE_DANGER_SPAN_DEG + 15) % 360;
    const isOutOfBowl = isChargeInDangerZone(cleanAngle, this.dangerStartDeg, DICE_DANGER_SPAN_DEG);
    const greenBoostTriggered =
      !isOutOfBowl && isChargeInDangerZone(cleanAngle, this.greenStartDeg, this.greenSpanDeg);

    // Foreman Ohtsuki exclusive passive: 15% chance to trigger 456 Dice when NOT out of bowl!
    const ohtsukiSkillTriggered =
      !isOutOfBowl && roller.characterId === 'ohtsuki' && Math.random() < OHTSUKI_456_CHANCE;

    const dice: [number, number, number] = ohtsukiSkillTriggered
      ? [
          4 + Math.floor(Math.random() * 3),
          4 + Math.floor(Math.random() * 3),
          4 + Math.floor(Math.random() * 3),
        ]
      : rollChinchirorinDice(greenBoostTriggered);

    const hand = evaluateChinchirorin(dice, isOutOfBowl);
    const isDealer = roller.seatIndex === this.dealerSeat;

    // Record every single roll attempt for visual dice display on settlement screen
    roller.rollHistory.push({
      dice,
      isOutOfBowl,
      ohtsukiSkill: ohtsukiSkillTriggered || undefined,
      greenBoost: greenBoostTriggered || undefined,
    });

    // Detect dramatic player reversal over a strong dealer hand!
    let isReversal = false;
    if (!isDealer && hand.kind !== 'menashi' && hand.kind !== 'shonben') {
      const dealer = this.players[this.dealerSeat];
      if (dealer?.finalHand) {
        const res = settlePlayerVsDealer(dealer.finalHand, hand, roller.bet || MIN_BET);
        isReversal = res.isReversal;
      }
    }

    const rollEvent: DiceRollEvent = {
      seq: ++this.rollSeq,
      userId: roller.userId,
      nickname: roller.nickname,
      characterId: roller.characterId,
      isDealer,
      attempt: roller.attemptsUsed,
      dice,
      isOutOfBowl,
      ohtsukiSkillTriggered,
      greenBoostTriggered,
      chargePower: Math.max(0.25, Math.min(1, Number(chargePower) || 0.7)),
      hand,
      isReversal,
      ts: Date.now(),
    };

    this.lastRoll = rollEvent;
    this.roundRolls.push(rollEvent);

    // Out-of-bowl (shonben) consumes 1 attempt just like menashi; only attempt 3 locks final loss!
    const turnDone = (hand.kind !== 'menashi' && hand.kind !== 'shonben') || roller.attemptsUsed >= 3;
    if (turnDone) {
      roller.finalHand = hand;
    }

    this.syncAll();

    // Generous buffer matching client 3D roll (1.25s) + pip viewing pause (0.45s) + plaque/VFX!
    const bufferMs = ohtsukiSkillTriggered
      ? 3550
      : hand.isSpecialVfx
      ? 3800
      : isOutOfBowl || hand.kind === 'menashi'
      ? 2500
      : 2600;

    this.stepTimer = setTimeout(() => {
      if (!turnDone) {
        // Still has retry attempts after menashi
        this.prepareNextRollTurn();
      } else {
        this.advanceAfterSeatFinished();
      }
    }, bufferMs);

    return { ok: true };
  }

  private advanceAfterSeatFinished(): void {
    if (this.phase === 'dealer_rolling') {
      // Canon rule: NO dealer auto-win! Always move to first betting player!
      const nextSeat = this.findNextPlayerSeatToRoll(this.dealerSeat);
      if (nextSeat === -1) {
        this.finalizeRound();
      } else {
        this.phase = 'players_rolling';
        this.activeRollSeat = nextSeat;
        this.prepareNextRollTurn();
      }
      return;
    }

    if (this.phase === 'players_rolling') {
      const nextSeat = this.findNextPlayerSeatToRoll(this.activeRollSeat);
      if (nextSeat === -1) {
        // 0.6s buffer before opening round settlement panel
        this.stepTimer = setTimeout(() => this.finalizeRound(), 600);
      } else {
        this.activeRollSeat = nextSeat;
        this.prepareNextRollTurn();
      }
    }
  }

  private findNextPlayerSeatToRoll(afterSeat: number): number {
    const n = this.players.length;
    for (let offset = 1; offset < n; offset++) {
      const idx = (afterSeat + offset) % n;
      if (idx === this.dealerSeat) continue;
      const p = this.players[idx];
      if (p.bet >= MIN_BET && !p.finalHand) {
        return idx;
      }
    }
    return -1;
  }

  private findNextUnrolledPlayer(startSeat: number): number {
    for (let offset = 0; offset < this.players.length; offset++) {
      const s = (startSeat + offset) % this.players.length;
      if (s === this.dealerSeat) continue;
      const p = this.players[s];
      if (p && p.bet >= MIN_BET && !p.finalHand) return s;
    }
    return -1;
  }

  private finalizeRound(): void {
    this.clearAllTimers();
    this.animLocked = false;
    this.phase = 'round_settlement';
    this.turnDeadlineAt = null;

    const dealer = this.players[this.dealerSeat];
    if (!dealer) return;
    const dealerHand =
      dealer.finalHand || evaluateChinchirorin([1, 2, 4], false); // fallback menashi

    // Two-phase fair settlement (zero seat-order bias + exact coin conservation + no negative balances!)
    const deltas = new Map<string, { delta: number; mult: number }>();
    const winners: Array<{ userId: string; rawWin: number; mult: number }> = [];
    let totalCollected = 0;

    // Phase 1: Collect from all losers (each capped at their own balance)
    for (const p of this.players) {
      if (p.seatIndex === this.dealerSeat) continue;
      if (p.bet < MIN_BET || !p.finalHand) {
        deltas.set(p.userId, { delta: 0, mult: 0 });
        continue;
      }
      const { playerDelta, mult } = settlePlayerVsDealer(dealerHand, p.finalHand, p.bet);
      if (playerDelta < 0) {
        const loss = Math.min(p.coins, Math.abs(playerDelta));
        deltas.set(p.userId, { delta: -loss, mult });
        totalCollected += loss;
      } else if (playerDelta > 0) {
        winners.push({ userId: p.userId, rawWin: playerDelta, mult });
      } else {
        deltas.set(p.userId, { delta: 0, mult: 0 });
      }
    }

    // Phase 2: Pay all winners from dealerPool (dealer.coins + totalCollected); proportional split if insufficient
    const dealerPool = Math.max(0, dealer.coins + totalCollected);
    const totalOwed = winners.reduce((acc, w) => acc + w.rawWin, 0);
    let totalPaid = 0;
    if (totalOwed <= dealerPool) {
      for (const w of winners) {
        deltas.set(w.userId, { delta: w.rawWin, mult: w.mult });
        totalPaid += w.rawWin;
      }
    } else if (winners.length > 0 && dealerPool > 0) {
      // Proportional floor payout + deterministic remainder distribution by highest rawWin
      const shares = winners.map((w) => {
        const exact = (dealerPool * w.rawWin) / totalOwed;
        const floored = Math.floor(exact);
        return { ...w, paid: floored, frac: exact - floored };
      });
      let rem = dealerPool - shares.reduce((acc, s) => acc + s.paid, 0);
      const byFrac = [...shares].sort((a, b) => b.frac - a.frac || b.rawWin - a.rawWin);
      for (let i = 0; i < byFrac.length && rem > 0; i++) {
        byFrac[i].paid += 1;
        rem -= 1;
      }
      for (const s of shares) {
        deltas.set(s.userId, { delta: s.paid, mult: s.mult });
        totalPaid += s.paid;
      }
    } else {
      for (const w of winners) {
        deltas.set(w.userId, { delta: 0, mult: w.mult });
      }
    }

    const dealerNet = totalCollected - totalPaid;

    // Apply coin changes in memory & SQLite
    const rows: DiceRoundSettlementRow[] = [];
    for (const p of this.players) {
      const isD = p.seatIndex === this.dealerSeat;
      const d = isD ? dealerNet : (deltas.get(p.userId)?.delta ?? 0);
      const m = isD ? 0 : (deltas.get(p.userId)?.mult ?? 0);
      p.lastRoundDelta = d;
      p.lastRoundMult = m;
      p.coins = Math.max(0, p.coins + d);
      if (!p.isBot && d !== 0) {
        runSql('UPDATE users SET coins = MAX(0, coins + ?) WHERE id = ?', [d, p.userId], false);
      }
      rows.push({
        userId: p.userId,
        nickname: p.nickname,
        characterId: p.characterId,
        isDealer: isD,
        bet: p.bet,
        hand: p.finalHand,
        rollHistory: [...p.rollHistory],
        delta: d,
        mult: m,
        coinsAfter: p.coins,
      });
    }
    saveDb();

    // Determine next round dealer rotation per canon 2-round rule!
    const earlyEnd = this.dealerRoundCount === 1 && shouldDealerEndAfterRound1(dealerHand);
    const dealerStaysForRound2 = this.dealerRoundCount === 1 && !earlyEnd && dealer.coins >= MIN_BET;
    const nextDealerHint = dealerStaysForRound2
      ? `规则：庄家「${dealer.nickname}」继续连坐第 2/2 轮庄`
      : earlyEnd
      ? `庄家第 1 轮出「${dealerHand.label}」，提前下庄轮转下家！`
      : `庄家「${dealer.nickname}」已满 2 轮，顺延下家选庄`;

    const settlement: DiceRoundSettlement = {
      roundNumber: this.roundNumber,
      dealerUserId: dealer.userId,
      dealerNickname: dealer.nickname,
      dealerHand,
      nextDealerHint,
      rows,
      settledAt: Date.now(),
    };
    this.settlement = settlement;

    // Persist replay record in SQLite for all human participants
    const humanIds = this.players.filter((p) => !p.isBot).map((p) => p.userId);
    if (humanIds.length > 0) {
      const recId = uuidv4();
      const createdAt = new Date().toISOString();
      const replay: DiceMatchReplayData = {
        id: recId,
        roomCode: this.roomCode,
        roundNumber: this.roundNumber,
        maxBet: this.maxBet,
        dealerUserId: dealer.userId,
        players: this.players.map((p) => ({
          seatIndex: p.seatIndex,
          userId: p.userId,
          nickname: p.nickname,
          characterId: p.characterId,
          isBot: p.isBot,
          bet: p.bet,
        })),
        rolls: [...this.roundRolls],
        settlement,
        createdAt,
      };
      runSql(
        `INSERT INTO dice_match_records (id, room_code, round_number, max_bet, dealer_nickname, player_count, participant_ids, replay_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recId,
          this.roomCode,
          this.roundNumber,
          this.maxBet,
          dealer.nickname,
          this.players.length,
          humanIds.join(','),
          JSON.stringify(replay),
          createdAt,
        ],
        false
      );
      saveDb();
    }

    // All human players must click Ready before starting the next round (bots auto-ready)
    for (const p of this.players) {
      p.ready = p.isBot;
    }

    this.syncAll();
  }

  public requestNextRound(userId: string): void {
    this.setReady(userId, true);
  }

  private proceedNextRound(dealerStaysForRound2: boolean): void {
    if (this.phase !== 'round_settlement') return;
    this.clearAllTimers();

    // Ensure bots stay topped up for continuous fun
    for (const p of this.players) {
      if (p.isBot && p.coins < 2000) p.coins = 25000;
    }

    if (this.players.length < 2) {
      this.phase = 'waiting';
      this.settlement = null;
      this.syncAll();
      return;
    }

    if (dealerStaysForRound2) {
      this.dealerRoundCount = 2;
      this.beginBettingRound();
    } else {
      this.dealerOfferSkippedCount = 0;
      this.beginDealerOffer((this.dealerSeat + 1) % this.players.length);
    }
  }

  public leavePlayer(userId: string): boolean {
    const idx = this.players.findIndex((p) => p.userId === userId);
    if (idx === -1) return false;

    const voiceRes = this.leaveVoiceSession(userId);
    if (voiceRes.ended) {
      for (const pl of this.players) {
        if (pl.userId !== userId && pl.connected && !pl.isBot) {
          this.broadcaster.sendToUser(pl.userId, 'voice:ended', { reason: '发起人已离开，房间语音通话已结束' });
        }
      }
    }

    const oldDealerUserId = this.players[this.dealerSeat]?.userId;
    const oldOfferUserId = this.players[this.dealerOfferSeat]?.userId;
    const oldActiveUserId = this.players[this.activeRollSeat]?.userId;
    const wasDealer = oldDealerUserId === userId;
    const wasOfferTarget = oldOfferUserId === userId;
    const wasActiveRoller = oldActiveUserId === userId;

    this.players.splice(idx, 1);
    this.players.forEach((p, i) => {
      p.seatIndex = i;
    });

    const humansLeft = this.players.filter((p) => !p.isBot);
    if (humansLeft.length === 0) {
      this.clearAllTimers();
      return true; // delete empty room
    }

    if (this.hostUserId === userId) {
      this.hostUserId = humansLeft[0].userId;
    }

    if (this.players.length < 2 && this.phase !== 'waiting') {
      this.clearAllTimers();
      this.animLocked = false;
      this.phase = 'waiting';
      this.settlement = null;
      this.lastRoll = null;
      this.syncAll();
      return false;
    }

    // Remap seat indices accurately by userId (zero seat drift!)
    const remap = (uid: string | undefined, fallbackIdx: number) => {
      if (uid) {
        const found = this.players.findIndex((p) => p.userId === uid);
        if (found !== -1) return found;
      }
      return fallbackIdx % this.players.length;
    };
    this.dealerSeat = remap(oldDealerUserId, idx);
    this.dealerOfferSeat = remap(oldOfferUserId, idx);
    this.activeRollSeat = remap(oldActiveUserId, idx);

    // Advance state machine cleanly so the room NEVER deadlocks when an active player leaves
    if (this.phase === 'dealer_offer' && wasOfferTarget) {
      this.clearAllTimers();
      this.beginDealerOffer(this.dealerOfferSeat);
      return false;
    }

    if (this.phase === 'betting') {
      if (wasDealer) {
        // Dealer left during betting: restart dealer offer cleanly from next seat
        this.clearAllTimers();
        this.dealerOfferSkippedCount = 0;
        this.beginDealerOffer(this.dealerSeat);
        return false;
      }
      const allLocked = this.players.every(
        (pl, sIdx) => sIdx === this.dealerSeat || pl.betLocked
      );
      if (allLocked) {
        this.transitionToDealerRoll();
        return false;
      }
    }

    if (this.phase === 'dealer_rolling' && (wasDealer || wasActiveRoller)) {
      this.clearAllTimers();
      this.animLocked = false;
      this.dealerOfferSkippedCount = 0;
      this.beginDealerOffer(this.dealerSeat);
      return false;
    }

    if (this.phase === 'players_rolling') {
      if (wasDealer) {
        // Dealer left mid-round: finalize or reset to dealer offer cleanly
        this.clearAllTimers();
        this.animLocked = false;
        this.dealerOfferSkippedCount = 0;
        this.beginDealerOffer(this.dealerSeat);
        return false;
      }
      if (wasActiveRoller) {
        // Active non-dealer roller left: advance to next remaining player or finalizeRound!
        this.clearAllTimers();
        this.animLocked = false;
        const nextIdx = this.findNextUnrolledPlayer(this.activeRollSeat);
        if (nextIdx === -1) {
          this.finalizeRound();
        } else {
          this.activeRollSeat = nextIdx;
          this.prepareNextRollTurn();
        }
        return false;
      }
    }

    if (this.phase === 'round_settlement') {
      this.syncAll();
      this.checkAllReadyNextRound();
      return false;
    }

    this.syncAll();
    return false;
  }

  public handleDisconnect(userId: string): void {
    const p = this.getPlayer(userId);
    if (!p) return;
    p.connected = false;
    this.syncAll();
  }

  public buildSnapshotFor(userId: string): DiceRoomSnapshot {
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      hostUserId: this.hostUserId,
      maxBet: this.maxBet,
      phase: this.phase,
      roundNumber: this.roundNumber,
      dealerSeat: this.dealerSeat,
      dealerRoundCount: this.dealerRoundCount,
      dealerOfferSeat: this.dealerOfferSeat,
      activeRollSeat: this.activeRollSeat,
      dangerStartDeg: this.dangerStartDeg,
      greenStartDeg: this.greenStartDeg,
      greenSpanDeg: this.greenSpanDeg,
      turnDeadlineAt: this.turnDeadlineAt,
      players: this.players.map((p) => ({
        seatIndex: p.seatIndex,
        userId: p.userId,
        nickname: p.nickname,
        characterId: p.characterId,
        isBot: p.isBot,
        coins: p.coins,
        connected: p.connected,
        ready: p.ready,
        bet: p.bet,
        betLocked: p.betLocked,
        attemptsUsed: p.attemptsUsed,
        finalHand: p.finalHand,
        lastRoundDelta: p.lastRoundDelta,
        lastRoundMult: p.lastRoundMult,
      })),
      lastRoll: this.lastRoll,
      settlement: this.settlement,
      myUserId: userId,
      voiceEnabled: this.isVoiceConfigured(),
      voiceSession: this.voiceSession ? { ...this.voiceSession } : null,
    };
  }

  public syncAll(): void {
    for (const p of this.players) {
      if (!p.isBot && p.connected) {
        this.broadcaster.sendToUser(p.userId, 'dice:state', this.buildSnapshotFor(p.userId));
      }
    }
  }

  public destroy(): void {
    this.clearAllTimers();
  }
}

export class DiceManager {
  private roomsById = new Map<string, DiceRoom>();
  private roomsByCode = new Map<string, DiceRoom>();
  private userRoomMap = new Map<string, DiceRoom>();
  private broadcaster: DiceBroadcaster;

  constructor(broadcaster: DiceBroadcaster) {
    this.broadcaster = broadcaster;
  }

  private generateCode(): string {
    for (let i = 0; i < 30; i++) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      if (!this.roomsByCode.has(code)) return code;
    }
    return String(Date.now()).slice(-6);
  }

  public getRoomForUser(userId: string): DiceRoom | null {
    return this.userRoomMap.get(userId) || null;
  }

  public createRoom(host: DiceJoinInfo): { ok: true; room: DiceRoom } | { ok: false; error: string } {
    const existing = this.userRoomMap.get(host.id);
    if (existing) {
      existing.joinPlayer(host);
      return { ok: true, room: existing };
    }
    const code = this.generateCode();
    const room = new DiceRoom(code, host, this.broadcaster);
    this.roomsById.set(room.roomId, room);
    this.roomsByCode.set(code, room);
    this.userRoomMap.set(host.id, room);
    room.syncAll();
    return { ok: true, room };
  }

  public joinByCode(player: DiceJoinInfo, roomCode: string): { ok: true; room: DiceRoom } | { ok: false; error: string } {
    const clean = roomCode.trim();
    const room = this.roomsByCode.get(clean);
    if (!room) return { ok: false, error: '未找到该地下骰子房间号' };

    const existing = this.userRoomMap.get(player.id);
    if (existing && existing.roomId !== room.roomId) {
      this.leaveRoom(player.id);
    }

    const res = room.joinPlayer(player);
    if (!res.ok) return res;
    this.userRoomMap.set(player.id, room);
    return { ok: true, room };
  }

  public leaveRoom(userId: string): void {
    const room = this.userRoomMap.get(userId);
    if (!room) return;
    this.userRoomMap.delete(userId);
    const isEmpty = room.leavePlayer(userId);
    if (isEmpty) {
      room.destroy();
      this.roomsById.delete(room.roomId);
      this.roomsByCode.delete(room.roomCode);
    }
  }

  public handleDisconnect(userId: string): void {
    const room = this.userRoomMap.get(userId);
    if (!room) return;
    room.handleDisconnect(userId);
  }

  public handleReconnect(player: DiceJoinInfo): DiceRoom | null {
    const room = this.userRoomMap.get(player.id);
    if (!room) return null;
    room.joinPlayer(player);
    return room;
  }
}
