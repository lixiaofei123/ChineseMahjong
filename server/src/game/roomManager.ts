import { AiDifficulty, CharacterId, RoomRules } from '@guobiao/shared';
import { MahjongRoom, RoomBroadcaster } from './mahjongRoom';

export interface RoomActionResult {
  ok: boolean;
  room?: MahjongRoom;
  error?: string;
  activeRoomCode?: string;
  activeRoomId?: string;
}

export class RoomManager {
  private roomsById = new Map<string, MahjongRoom>();
  private roomsByCode = new Map<string, MahjongRoom>();
  private userToRoomId = new Map<string, string>();
  private cleanupInterval: NodeJS.Timeout;

  constructor(private broadcaster: RoomBroadcaster) {
    // Cleanup abandoned rooms every 60s
    this.cleanupInterval = setInterval(() => this.cleanupIdleRooms(), 60000);
  }

  private generateCode(): string {
    for (let i = 0; i < 50; i++) {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      if (!this.roomsByCode.has(code)) return code;
    }
    return String(Date.now()).slice(-6);
  }

  /** Returns the user's active in-progress Mahjong room (playing / round_end), if any */
  public getActiveGameForUser(userId: string): MahjongRoom | null {
    const room = this.getRoomForUser(userId);
    if (!room) return null;
    if (room.status === 'ready_check' || room.status === 'playing' || room.status === 'round_end') {
      return room;
    }
    return null;
  }

  public createRoom(
    user: {
      id: string;
      nickname: string;
      characterId: CharacterId;
      avatarFrame: string;
      coins: number;
    },
    rules?: Partial<RoomRules>
  ): RoomActionResult {
    const active = this.getActiveGameForUser(user.id);
    if (active) {
      return {
        ok: false,
        activeRoomCode: active.roomCode,
        activeRoomId: active.roomId,
        error: `您有正在进行的麻将对局（房号 ${active.roomCode}），请先回到该局`,
      };
    }

    // Leave previous waiting/finished room if any
    this.leaveCurrentRoom(user.id);

    const extendedRules = Boolean(rules?.extendedRules);
    const fullRules: RoomRules = {
      circles: rules?.circles === 4 ? 4 : 1,
      minFan: extendedRules && rules?.minFan && [1, 2, 4, 8].includes(rules.minFan) ? rules.minFan : 8,
      baseBet: rules?.baseBet !== undefined ? rules.baseBet : user.coins <= 0 ? 0 : 10,
      turnTimeoutSec:
        rules?.turnTimeoutSec && [15, 30, 60, 120, 300].includes(rules.turnTimeoutSec) ? rules.turnTimeoutSec : 60,
      includeFlowers: rules?.includeFlowers !== undefined ? rules.includeFlowers : true,
      extendedRules,
    };

    const code = this.generateCode();
    const room = new MahjongRoom(code, fullRules, this.broadcaster);
    const joined = room.joinPlayer(user);
    if (!joined.ok) return { ok: false, error: joined.error };

    this.roomsById.set(room.roomId, room);
    this.roomsByCode.set(code, room);
    this.userToRoomId.set(user.id, room.roomId);
    return { ok: true, room };
  }

  public quickMatch(
    user: {
      id: string;
      nickname: string;
      characterId: CharacterId;
      avatarFrame: string;
      coins: number;
    },
    preferredDifficulty: AiDifficulty = 'intermediate'
  ): RoomActionResult {
    const active = this.getActiveGameForUser(user.id);
    if (active) {
      return {
        ok: false,
        activeRoomCode: active.roomCode,
        activeRoomId: active.roomId,
        error: `您有正在进行的麻将对局（房号 ${active.roomCode}），请先回到该局`,
      };
    }

    this.leaveCurrentRoom(user.id);
    const baseBet = user.coins <= 0 ? 0 : 10;
    const created = this.createRoom(user, {
      circles: 1,
      minFan: 8,
      baseBet,
      turnTimeoutSec: 120,
      includeFlowers: true,
      extendedRules: false,
    });
    if (!created.ok || !created.room) return created;

    const room = created.room;
    const diffs: AiDifficulty[] = [
      preferredDifficulty,
      preferredDifficulty === 'beginner' ? 'beginner' : 'intermediate',
      preferredDifficulty === 'master' ? 'master' : preferredDifficulty,
    ];
    for (let s = 1; s <= 3; s++) {
      room.addOrUpdateBot(0, s, diffs[s - 1]);
    }
    room.startGame(0, true);
    return { ok: true, room };
  }

  public joinByCode(
    user: {
      id: string;
      nickname: string;
      characterId: CharacterId;
      avatarFrame: string;
      coins: number;
    },
    roomCode: string
  ): RoomActionResult {
    const cleanCode = roomCode.trim();
    const room = this.roomsByCode.get(cleanCode);

    const active = this.getActiveGameForUser(user.id);
    if (active && (!room || active.roomId !== room.roomId)) {
      return {
        ok: false,
        activeRoomCode: active.roomCode,
        activeRoomId: active.roomId,
        error: `您有正在进行的麻将对局（房号 ${active.roomCode}），请先回到该局`,
      };
    }

    if (!room) return { ok: false, error: '未找到该房号，请检查后重试' };

    const prevId = this.userToRoomId.get(user.id);
    if (prevId && prevId !== room.roomId) {
      this.leaveCurrentRoom(user.id);
    }

    const res = room.joinPlayer(user);
    if (!res.ok) return { ok: false, error: res.error };

    this.userToRoomId.set(user.id, room.roomId);
    return { ok: true, room };
  }

  public getRoomForUser(userId: string): MahjongRoom | null {
    const rid = this.userToRoomId.get(userId);
    if (!rid) return null;
    return this.roomsById.get(rid) || null;
  }

  public getRoomById(roomId: string): MahjongRoom | null {
    return this.roomsById.get(roomId) || null;
  }

  public leaveCurrentRoom(userId: string): void {
    const rid = this.userToRoomId.get(userId);
    if (!rid) return;
    const room = this.roomsById.get(rid);
    this.userToRoomId.delete(userId);
    if (room) {
      room.leavePlayer(userId);
      // Force-dissolve room immediately when ALL human players have exited!
      if (room.getHumanCount() === 0 || (room.status !== 'playing' && room.getConnectedHumanCount() === 0)) {
        this.deleteRoom(room.roomId, '所有真人玩家已退出，房间强制解散');
      }
    }
  }

  public handleDisconnect(userId: string): void {
    const room = this.getRoomForUser(userId);
    if (room) room.handleDisconnect(userId);
  }

  public dissolveRoom(roomId: string, reason = '管理员已解散该房间'): boolean {
    const room = this.roomsById.get(roomId);
    if (!room) return false;
    for (const s of room.seats) {
      if (s.userId) this.userToRoomId.delete(s.userId);
    }
    room.dissolve(reason);
    this.roomsById.delete(room.roomId);
    this.roomsByCode.delete(room.roomCode);
    return true;
  }

  public kickUserFromRoom(roomId: string, userId: string): boolean {
    const room = this.roomsById.get(roomId);
    if (!room) return false;
    const seatIdx = room.findSeatByUserId(userId);
    if (seatIdx === -1) return false;
    this.userToRoomId.delete(userId);
    if (room.status === 'waiting') {
      room.removeSeatOccupant(room.hostSeat, seatIdx);
    } else {
      room.leavePlayer(userId);
      if (room.getHumanCount() === 0) {
        this.deleteRoom(room.roomId, '所有真人玩家已退出，房间强制解散');
      }
    }
    return true;
  }

  private deleteRoom(roomId: string, reason: string): void {
    this.dissolveRoom(roomId, reason);
  }

  public listActiveRooms() {
    return Array.from(this.roomsById.values()).map((r) => r.getAdminSummary());
  }

  public getStats() {
    let activeTables = 0;
    let aiTables = 0;
    for (const r of this.roomsById.values()) {
      activeTables++;
      if (r.seats.some((s) => s.isBot)) aiTables++;
    }
    return { activeTables, aiTables };
  }

  private cleanupIdleRooms(): void {
    const now = Date.now();
    for (const room of this.roomsById.values()) {
      const noOnlineHumans = room.getConnectedHumanCount() === 0;
      const idleTooLong = now - room.lastActivityAt > 15 * 60 * 1000;
      if (room.getHumanCount() === 0) {
        this.deleteRoom(room.roomId, '所有真人玩家已退出，房间强制解散');
      } else if (noOnlineHumans && (now - room.lastActivityAt > 2 * 60 * 1000 || room.status === 'finished')) {
        this.deleteRoom(room.roomId, '房间无人在线，已自动清理');
      } else if (idleTooLong) {
        this.deleteRoom(room.roomId, '房间长时间无操作，已自动解散');
      }
    }
  }

  public destroy(): void {
    clearInterval(this.cleanupInterval);
    for (const r of this.roomsById.values()) r.clearTimers();
  }
}
