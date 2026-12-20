import { v4 as uuidv4 } from 'uuid';
import {
  BRAVE_TIERS,
  BravePlayerPublicState,
  BravePlayerStatus,
  BraveRoomSnapshot,
  BraveTierKey,
  CharacterId,
  VoiceSessionState,
  calcBravePayout,
  getBravePointerPos,
  getBraveStepConfig,
  getBraveWindSteps,
  isBravePointerHit,
} from '@guobiao/shared';
import { getSystemConfig, queryOne, runSql, saveDb } from '../db';

export interface BraveBroadcaster {
  sendToUser: (userId: string, event: string, payload: unknown) => void;
}

export interface BraveJoinInfo {
  id: string;
  nickname: string;
  characterId: CharacterId;
  coins: number;
}

interface BravePlayerInternal {
  seatIndex: number;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  coins: number;
  connected: boolean;
  ready: boolean;
  status: BravePlayerStatus;
  step: number;
  mistakes: number;
  windHits: number;
  windIdle: number;
  windCleared: number;
  remainingWindSteps: number[];
  segmentStartedAt: number;
  lastWindIdleAt: number;
  stepPauseUntil: number;
  finishRank: number | null;
  finishTimeMs: number | null;
  payout: number;
  lastEventType?: BravePlayerPublicState['lastEventType'];
  lastEventAt?: number;
  shockTimer?: NodeJS.Timeout;
}

const MAX_BRAVE_PLAYERS = 6;

export class BraveRoom {
  public readonly roomId: string;
  public readonly roomCode: string;
  public hostUserId: string;
  public tier: BraveTierKey = 'low';
  public status: 'waiting' | 'playing' | 'finished' = 'waiting';
  public seed = 0;
  public startedAt: number | null = null;
  public countdownStartedAt: number | null = null;
  public countdownEndsAt: number | null = null;
  public playerCountAtStart = 0;
  public nextFinishRank = 1;
  public players: BravePlayerInternal[] = [];
  public voiceSession: VoiceSessionState | null = null;
  private countdownTimer: NodeJS.Timeout | null = null;
  private broadcaster: BraveBroadcaster;

  constructor(roomCode: string, host: BraveJoinInfo, broadcaster: BraveBroadcaster) {
    this.roomId = uuidv4();
    this.roomCode = roomCode;
    this.hostUserId = host.id;
    this.broadcaster = broadcaster;
    this.players.push({
      seatIndex: 0,
      userId: host.id,
      nickname: host.nickname,
      characterId: host.characterId,
      coins: host.coins,
      connected: true,
      ready: true,
      status: 'waiting',
      step: 0,
      mistakes: 0,
      windHits: 0,
      windIdle: 0,
      windCleared: 0,
      remainingWindSteps: [],
      segmentStartedAt: 0,
      lastWindIdleAt: 0,
      stepPauseUntil: 0,
      finishRank: null,
      finishTimeMs: null,
      payout: 0,
    });
  }

  public getPlayer(userId: string): BravePlayerInternal | undefined {
    return this.players.find((p) => p.userId === userId);
  }

  private isVoiceConfigured(): boolean {
    const cfg = getSystemConfig();
    return Boolean(cfg.livekitUrl && cfg.livekitApiKey && cfg.livekitApiSecret);
  }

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
      mode: 'audio', // Audio-only in Brave Men Road!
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
    // If the initiator leaves voice, close the entire room voice session!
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
      return { ok: false, error: '只有发起人或房主可以结束全房通话' };
    }
    this.voiceSession = null;
    return { ok: true };
  }

  public joinPlayer(info: BraveJoinInfo): { ok: true } | { ok: false; error: string } {
    const existing = this.getPlayer(info.id);
    if (existing) {
      existing.connected = true;
      existing.nickname = info.nickname;
      existing.characterId = info.characterId;
      existing.coins = info.coins;
      this.syncAll();
      return { ok: true };
    }
    if (this.status !== 'waiting') {
      return { ok: false, error: '该房间已开始挑战，无法中途加入' };
    }
    if (this.players.length >= MAX_BRAVE_PLAYERS) {
      return { ok: false, error: '房间已满（最多 6 人）' };
    }
    this.players.push({
      seatIndex: this.players.length,
      userId: info.id,
      nickname: info.nickname,
      characterId: info.characterId,
      coins: info.coins,
      connected: true,
      ready: false,
      status: 'waiting',
      step: 0,
      mistakes: 0,
      windHits: 0,
      windIdle: 0,
      windCleared: 0,
      remainingWindSteps: [],
      segmentStartedAt: 0,
      lastWindIdleAt: 0,
      stepPauseUntil: 0,
      finishRank: null,
      finishTimeMs: null,
      payout: 0,
    });
    this.syncAll();
    return { ok: true };
  }

  public setTier(userId: string, tier: BraveTierKey): { ok: true } | { ok: false; error: string } {
    if (this.hostUserId !== userId) return { ok: false, error: '只有房主可以切换难度档位' };
    if (this.status !== 'waiting') return { ok: false, error: '游戏进行中无法切换档位' };
    if (!BRAVE_TIERS[tier]) return { ok: false, error: '无效的档位' };
    this.tier = tier;
    this.syncAll();
    return { ok: true };
  }

  public setReady(userId: string, ready: boolean): { ok: true } | { ok: false; error: string } {
    if (this.status !== 'waiting') return { ok: false, error: '挑战进行中无需准备' };
    const p = this.getPlayer(userId);
    if (!p) return { ok: false, error: '你不在该房间内' };
    p.ready = Boolean(ready);
    this.syncAll();
    return { ok: true };
  }

  public startGame(userId: string): { ok: true } | { ok: false; error: string } {
    if (this.hostUserId !== userId) return { ok: false, error: '只有房主可以开始挑战' };
    if (this.status === 'playing') return { ok: false, error: '当前正在挑战中' };
    if (this.players.length < 1) return { ok: false, error: '房间内没有玩家' };
    const unready = this.players.filter((pl) => pl.userId !== this.hostUserId && !pl.ready);
    if (unready.length > 0) {
      return { ok: false, error: `还有 ${unready.length} 位玩家未准备，需所有人类玩家准备后才能开局` };
    }

    const tierSpec = BRAVE_TIERS[this.tier];
    // Refresh latest DB coin balance & verify every player can afford entry fee
    for (const p of this.players) {
      const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p.userId]);
      p.coins = row?.coins ?? p.coins;
      if (p.coins < tierSpec.fee) {
        return { ok: false, error: `玩家「${p.nickname}」金币不足（需要 ${tierSpec.fee.toLocaleString()} 金币）` };
      }
    }

    // Deduct entry fee from every player in room
    for (const p of this.players) {
      runSql('UPDATE users SET coins = MAX(0, coins - ?) WHERE id = ? AND coins >= ?', [tierSpec.fee, p.userId, tierSpec.fee], false);
      p.coins -= tierSpec.fee;
    }
    saveDb();

    this.clearTimers();
    this.seed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
    const windSteps = getBraveWindSteps(this.seed, this.tier);
    const now = Date.now();

    this.status = 'playing';
    this.startedAt = now;
    this.countdownStartedAt = null;
    this.countdownEndsAt = null;
    this.playerCountAtStart = this.players.length;
    this.nextFinishRank = 1;

    for (const p of this.players) {
      if (p.shockTimer) clearTimeout(p.shockTimer);
      p.status = 'walking';
      p.step = 0;
      p.mistakes = 0;
      p.windHits = 0;
      p.windIdle = 0;
      p.windCleared = 0;
      p.remainingWindSteps = [...windSteps];
      p.segmentStartedAt = now;
      p.lastWindIdleAt = 0;
      p.stepPauseUntil = 0;
      p.finishRank = null;
      p.finishTimeMs = null;
      p.payout = 0;
      p.lastEventType = undefined;
      p.lastEventAt = undefined;
    }

    this.syncAll();
    return { ok: true };
  }

  public returnToWaiting(userId: string): { ok: true } | { ok: false; error: string } {
    if (!this.getPlayer(userId)) return { ok: false, error: '你不在该房间内' };
    if (this.status === 'playing') return { ok: false, error: '当前对局尚未结束' };
    if (this.players.length > 1 && this.hostUserId !== userId) {
      return { ok: false, error: '仅房主可开启下一局准备' };
    }
    this.clearTimers();
    this.status = 'waiting';
    this.seed = 0;
    this.startedAt = null;
    this.countdownStartedAt = null;
    this.countdownEndsAt = null;
    for (const p of this.players) {
      const row = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [p.userId]);
      if (row) p.coins = row.coins;
      p.status = 'waiting';
      p.ready = p.userId === this.hostUserId;
      p.step = 0;
      p.mistakes = 0;
      p.windHits = 0;
      p.windIdle = 0;
      p.windCleared = 0;
      p.remainingWindSteps = [];
      p.lastWindIdleAt = 0;
      p.stepPauseUntil = 0;
      p.finishRank = null;
      p.finishTimeMs = null;
      p.payout = 0;
      p.lastEventType = undefined;
      p.lastEventAt = undefined;
    }
    this.syncAll();
    return { ok: true };
  }

  public handleClick(
    userId: string,
    payload: { dtMs: number; clientPos: number; startPos?: number }
  ): { ok: true; hit: boolean; serverPos: number } | { ok: false; error: string } {
    if (this.status !== 'playing') return { ok: false, error: '当前不在挑战中' };
    const p = this.getPlayer(userId);
    if (!p) return { ok: false, error: '你不在该房间内' };
    if (p.status !== 'walking' && p.status !== 'wind') {
      return { ok: false, error: '当前状态不可操作' };
    }

    const now = Date.now();
    if (this.countdownEndsAt && now > this.countdownEndsAt + 400) {
      this.finalizeMatch();
      return { ok: false, error: '冲线倒计时已结束' };
    }

    const dtMs = Number(payload.dtMs);
    const clientPos = Number(payload.clientPos);
    const startPos = typeof payload.startPos === 'number' ? payload.startPos : 0.05;

    if (!Number.isFinite(dtMs) || dtMs < 0 || dtMs > 180000) {
      return { ok: false, error: '无效的操作时间戳' };
    }

    // Enforce 1-second pointer pause after a normal step hit
    if (p.status === 'walking' && now < p.stepPauseUntil - 80) {
      return { ok: false, error: '迈步落脚中，请等待 1 秒后再点击' };
    }

    // Wall-clock sanity check against speed-hack / forged future timestamps
    const maxWallElapsed = Math.max(0, now - p.segmentStartedAt) + 3500;
    if (dtMs > maxWallElapsed) {
      return { ok: false, error: '检测到异常时间流速，操作被拒绝' };
    }

    const isWind = p.status === 'wind';
    const cfg = getBraveStepConfig(this.seed, this.tier, p.step, isWind, p.windHits);
    const serverPos = getBravePointerPos(dtMs, cfg.speed, startPos);

    // Cross-check client reported position vs deterministic server formula
    if (Number.isFinite(clientPos) && Math.abs(serverPos - clientPos) > 0.06) {
      return { ok: false, error: '判定位置校验异常' };
    }

    const hit = isBravePointerHit(serverPos, cfg, 0.012);
    const tierSpec = BRAVE_TIERS[this.tier];

    if (!isWind) {
      if (hit) {
        p.step += 1;
        p.lastEventType = 'step';
        p.lastEventAt = now;
        p.stepPauseUntil = now + 1000;
        p.segmentStartedAt = now + 1000;

        if (p.step >= tierSpec.steps) {
          p.status = 'finished';
          p.finishRank = this.nextFinishRank++;
          p.finishTimeMs = this.startedAt ? now - this.startedAt : 0;
          p.lastEventType = 'finish';
          p.lastEventAt = now;

          // First player to finish triggers the 30s / 60s / 90s countdown!
          if (!this.countdownStartedAt) {
            this.countdownStartedAt = now;
            this.countdownEndsAt = now + tierSpec.countdownSec * 1000;
            this.countdownTimer = setTimeout(() => {
              this.finalizeMatch();
            }, tierSpec.countdownSec * 1000);
          }
          this.checkMatchCompletion();
        } else if (p.remainingWindSteps.includes(p.step)) {
          p.remainingWindSteps = p.remainingWindSteps.filter((s) => s !== p.step);
          p.status = 'wind';
          p.windHits = 0;
          p.windIdle = 0;
          p.segmentStartedAt = now + 950; // 1s wind warning
          p.lastEventType = 'wind_start';
          p.lastEventAt = now;
        }
      } else {
        p.mistakes += 1;
        p.segmentStartedAt = now;
        if (p.mistakes >= 3) {
          p.status = 'fallen';
          p.lastEventType = 'fall';
          p.lastEventAt = now;
          this.checkMatchCompletion();
        } else {
          p.status = 'shocked';
          p.lastEventType = 'shock';
          p.lastEventAt = now;
          if (p.shockTimer) clearTimeout(p.shockTimer);
          p.shockTimer = setTimeout(() => {
            if (this.status === 'playing' && p.status === 'shocked') {
              p.status = 'walking';
              p.segmentStartedAt = Date.now();
              this.syncAll();
            }
          }, 880);
        }
      }
    } else {
      // Strong Wind QTE: 3 consecutive hits to pass; ANY wrong click = instant blown off!
      if (hit) {
        p.windHits += 1;
        p.windIdle = 0;
        p.segmentStartedAt = now;
        if (p.windHits >= 3) {
          p.status = 'walking';
          p.windHits = 0;
          p.windIdle = 0;
          p.windCleared += 1;
          p.lastEventType = 'wind_clear';
          p.lastEventAt = now;
        } else {
          p.lastEventType = 'wind_hit';
          p.lastEventAt = now;
        }
      } else {
        p.status = 'fallen';
        p.lastEventType = 'fall';
        p.lastEventAt = now;
        this.checkMatchCompletion();
      }
    }

    this.syncAll();
    return { ok: true, hit, serverPos };
  }

  public handleWindIdle(userId: string): void {
    if (this.status !== 'playing') return;
    const p = this.getPlayer(userId);
    // Only count windIdle AFTER the player has landed their 1st wind hit!
    if (!p || p.status !== 'wind' || p.windHits < 1) return;
    const now = Date.now();
    const cfg = getBraveStepConfig(this.seed, this.tier, p.step, true, p.windHits);
    const minSweepIntervalMs = Math.max(450, Math.floor((1 / Math.max(0.2, cfg.speed)) * 480));
    const refTime = Math.max(p.segmentStartedAt, p.lastWindIdleAt);
    if (now < refTime + minSweepIntervalMs) {
      return; // ignore premature or spammed wind_idle events
    }
    p.lastWindIdleAt = now;
    p.windIdle += 1;
    if (p.windIdle >= 3) {
      p.status = 'fallen';
      p.lastEventType = 'fall';
      p.lastEventAt = now;
      this.checkMatchCompletion();
    }
    this.syncAll();
  }

  public handleForfeitOrLeave(userId: string): boolean {
    const idx = this.players.findIndex((p) => p.userId === userId);
    if (idx === -1) return false;
    const p = this.players[idx];

    const voiceRes = this.leaveVoiceSession(userId);
    if (voiceRes.ended) {
      for (const pl of this.players) {
        if (pl.userId !== userId && pl.connected) {
          this.broadcaster.sendToUser(pl.userId, 'voice:ended', { reason: '发起人已退出，房间语音通话已结束' });
        }
      }
    }

    if (this.status === 'playing' && (p.status === 'walking' || p.status === 'wind' || p.status === 'shocked')) {
      p.status = 'forfeit';
      p.lastEventType = 'forfeit';
      p.lastEventAt = Date.now();
    }

    if (p.shockTimer) clearTimeout(p.shockTimer);
    this.players.splice(idx, 1);
    this.players.forEach((pl, i) => {
      pl.seatIndex = i;
    });

    if (this.players.length === 0) {
      this.clearTimers();
      return true; // Room is now empty and should be deleted
    }

    if (this.hostUserId === userId) {
      this.hostUserId = this.players[0].userId;
      this.players[0].ready = true;
    }

    if (this.status === 'playing') {
      this.checkMatchCompletion();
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

  private checkMatchCompletion(): void {
    if (this.status !== 'playing') return;
    const anyStillRunning = this.players.some(
      (p) => p.status === 'walking' || p.status === 'wind' || p.status === 'shocked'
    );
    if (!anyStillRunning) {
      this.finalizeMatch();
    }
  }

  private finalizeMatch(): void {
    if (this.status !== 'playing') return;
    this.clearTimers();

    const tierSpec = BRAVE_TIERS[this.tier];
    for (const p of this.players) {
      if (p.status === 'walking' || p.status === 'wind' || p.status === 'shocked') {
        p.status = 'timeout';
      }
      if (p.status === 'finished' && p.finishRank !== null) {
        const payout = calcBravePayout(tierSpec.fee, this.playerCountAtStart, p.finishRank);
        p.payout = payout;
        if (payout > 0) {
          runSql('UPDATE users SET coins = coins + ? WHERE id = ?', [payout, p.userId], false);
          p.coins += payout;
        }
      }
    }
    saveDb();

    this.status = 'finished';
    this.syncAll();
  }

  private clearTimers(): void {
    if (this.countdownTimer) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    for (const p of this.players) {
      if (p.shockTimer) {
        clearTimeout(p.shockTimer);
        p.shockTimer = undefined;
      }
    }
  }

  public buildSnapshotFor(userId: string): BraveRoomSnapshot {
    const tierSpec = BRAVE_TIERS[this.tier];
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      hostUserId: this.hostUserId,
      tier: this.tier,
      status: this.status,
      seed: this.seed,
      startedAt: this.startedAt,
      countdownStartedAt: this.countdownStartedAt,
      countdownEndsAt: this.countdownEndsAt,
      countdownSec: tierSpec.countdownSec,
      playerCountAtStart: this.playerCountAtStart || this.players.length,
      players: this.players.map((p) => ({
        seatIndex: p.seatIndex,
        userId: p.userId,
        nickname: p.nickname,
        characterId: p.characterId,
        coins: p.coins,
        connected: p.connected,
        ready: p.ready,
        status: p.status,
        step: p.step,
        mistakes: p.mistakes,
        windHits: p.windHits,
        windIdle: p.windIdle,
        windCleared: p.windCleared,
        finishRank: p.finishRank,
        finishTimeMs: p.finishTimeMs,
        payout: p.payout,
        lastEventType: p.lastEventType,
        lastEventAt: p.lastEventAt,
      })),
      myUserId: userId,
      voiceEnabled: this.isVoiceConfigured(),
      voiceSession: this.voiceSession ? { ...this.voiceSession } : null,
    };
  }

  public syncAll(): void {
    for (const p of this.players) {
      if (p.connected) {
        this.broadcaster.sendToUser(p.userId, 'brave:state', this.buildSnapshotFor(p.userId));
      }
    }
  }

  public destroy(): void {
    this.clearTimers();
  }
}

export class BraveManager {
  private roomsById = new Map<string, BraveRoom>();
  private roomsByCode = new Map<string, BraveRoom>();
  private userRoomMap = new Map<string, BraveRoom>();
  private broadcaster: BraveBroadcaster;

  constructor(broadcaster: BraveBroadcaster) {
    this.broadcaster = broadcaster;
  }

  private generateCode(): string {
    for (let i = 0; i < 30; i++) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      if (!this.roomsByCode.has(code)) return code;
    }
    return String(Date.now()).slice(-6);
  }

  public getRoomForUser(userId: string): BraveRoom | null {
    return this.userRoomMap.get(userId) || null;
  }

  public createRoom(host: BraveJoinInfo): { ok: true; room: BraveRoom } | { ok: false; error: string } {
    const existing = this.userRoomMap.get(host.id);
    if (existing) {
      existing.joinPlayer(host);
      return { ok: true, room: existing };
    }
    const code = this.generateCode();
    const room = new BraveRoom(code, host, this.broadcaster);
    this.roomsById.set(room.roomId, room);
    this.roomsByCode.set(code, room);
    this.userRoomMap.set(host.id, room);
    room.syncAll();
    return { ok: true, room };
  }

  public joinByCode(player: BraveJoinInfo, roomCode: string): { ok: true; room: BraveRoom } | { ok: false; error: string } {
    const clean = roomCode.trim();
    const room = this.roomsByCode.get(clean);
    if (!room) return { ok: false, error: '未找到该勇敢者之路房间号' };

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
    const isEmpty = room.handleForfeitOrLeave(userId);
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

  public handleReconnect(player: BraveJoinInfo): BraveRoom | null {
    const room = this.userRoomMap.get(player.id);
    if (!room) return null;
    room.joinPlayer(player);
    return room;
  }
}
