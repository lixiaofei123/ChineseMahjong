import http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AiDifficulty,
  AnnouncementItem,
  ClaimActionType,
  GameVfxEvent,
  RoomRules,
  RpsCard,
  TileCode,
} from '@guobiao/shared';
import { verifyToken } from './auth';
import { buildUserProfile } from './routes/authRoutes';
import { RoomManager } from './game/roomManager';
import { EspoirManager } from './game/espoirManager';
import { RoomBroadcaster } from './game/mahjongRoom';
import { queryOne, runSql, saveDb } from './db';
import { createLiveKitJoinToken } from './voice/livekitToken';

interface ClientConn {
  ws: WebSocket;
  userId: string;
  isAlive: boolean;
  lastChatAt: number;
}

export class GameWsServer {
  private wss: WebSocketServer;
  private clientsByUserId = new Map<string, ClientConn>();
  public readonly roomManager: RoomManager;
  public readonly espoirManager: EspoirManager;
  private heartbeatInterval: NodeJS.Timeout;

  constructor(server: http.Server) {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    const broadcaster: RoomBroadcaster = {
      sendToUser: (userId, event, payload) => this.sendToUser(userId, event, payload),
      broadcastVfx: (roomId, vfx) => this.broadcastToRoom(roomId, 'game:vfx', vfx),
      broadcastChat: (roomId, msg) => this.broadcastToRoom(roomId, 'game:chat', msg),
      broadcastGlobalMarquee: (title, content) =>
        this.broadcastAll('system:announcement', {
          id: `live-${Date.now()}`,
          title,
          content,
          displayTypes: ['marquee'],
          priority: 99,
          pinned: false,
          popupFrequency: 'once',
          marqueeRepeat: 1,
          startAt: null,
          endAt: null,
          active: true,
          createdAt: new Date().toISOString(),
        } as AnnouncementItem),
    };

    this.roomManager = new RoomManager(broadcaster);
    this.espoirManager = new EspoirManager({ sendToUser: (uid, ev, pl) => this.sendToUser(uid, ev, pl) });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    this.heartbeatInterval = setInterval(() => {
      for (const [uid, conn] of this.clientsByUserId.entries()) {
        if (!conn.isAlive) {
          conn.ws.terminate();
          this.clientsByUserId.delete(uid);
          this.roomManager.handleDisconnect(uid);
          this.espoirManager.handleDisconnect(uid);
          continue;
        }
        conn.isAlive = false;
        conn.ws.ping();
      }
    }, 30000);
  }

  private handleConnection(ws: WebSocket, req: http.IncomingMessage): void {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token') || '';
    const payload = verifyToken(token);
    if (!payload) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const dbUser = queryOne<{ banned: number }>('SELECT banned FROM users WHERE id = ?', [payload.userId]);
    if (!dbUser || dbUser.banned === 1) {
      ws.close(4003, 'Account banned');
      return;
    }

    // Close existing duplicate connection for same user
    const prev = this.clientsByUserId.get(payload.userId);
    if (prev && prev.ws !== ws) {
      prev.ws.close(4002, 'Logged in elsewhere');
    }

    const conn: ClientConn = { ws, userId: payload.userId, isAlive: true, lastChatAt: 0 };
    this.clientsByUserId.set(payload.userId, conn);

    ws.on('pong', () => {
      conn.isAlive = true;
    });

    // If user has an active game in progress, notify client so they can choose to re-enter (and block new rooms)
    const existingRoom = this.roomManager.getRoomForUser(payload.userId);
    if (existingRoom) {
      if (existingRoom.status === 'ready_check' || existingRoom.status === 'playing' || existingRoom.status === 'round_end') {
        this.sendRaw(ws, 'room:active_game_notice', {
          roomCode: existingRoom.roomCode,
          roomId: existingRoom.roomId,
          handNumber: existingRoom.handNumber,
          totalHands: existingRoom.totalHands,
        });
      } else {
        const profile = buildUserProfile(payload.userId);
        if (profile) {
          existingRoom.joinPlayer({
            id: profile.id,
            nickname: profile.nickname,
            characterId: profile.equippedCharacter,
            avatarFrame: profile.equippedAvatarFrame,
            coins: profile.coins,
          });
        }
      }
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { event: string; payload?: Record<string, unknown> };
        this.handleMessage(conn, msg.event, msg.payload || {});
      } catch {
        this.sendRaw(ws, 'error', { message: '消息格式错误' });
      }
    });

    ws.on('close', () => {
      if (this.clientsByUserId.get(payload.userId)?.ws === ws) {
        this.clientsByUserId.delete(payload.userId);
        this.roomManager.handleDisconnect(payload.userId);
        this.espoirManager.handleDisconnect(payload.userId);
      }
    });
  }

  private handleMessage(conn: ClientConn, event: string, payload: Record<string, unknown>): void {
    const userId = conn.userId;

    if (event === 'ping') {
      conn.isAlive = true;
      this.sendRaw(conn.ws, 'pong', { ts: Date.now() });
      return;
    }

    const profile = buildUserProfile(userId);
    if (!profile) return;

    const playerInfo = {
      id: profile.id,
      nickname: profile.nickname,
      characterId: profile.equippedCharacter,
      avatarFrame: profile.equippedAvatarFrame,
      coins: profile.coins,
    };

    switch (event) {
      case 'room:create': {
        const res = this.roomManager.createRoom(playerInfo, payload.rules as Partial<RoomRules> | undefined);
        if (!res.ok) {
          if (res.activeRoomCode) {
            this.sendRaw(conn.ws, 'room:active_game_conflict', {
              roomCode: res.activeRoomCode,
              roomId: res.activeRoomId,
              message: '您有正在进行的麻将游戏，是否进入回到该场对局？',
            });
          } else {
            this.sendRaw(conn.ws, 'error', { message: res.error });
          }
        }
        break;
      }
      case 'room:quick_match': {
        const diff = (payload.difficulty as AiDifficulty) || 'intermediate';
        const res = this.roomManager.quickMatch(playerInfo, diff);
        if (!res.ok) {
          if (res.activeRoomCode) {
            this.sendRaw(conn.ws, 'room:active_game_conflict', {
              roomCode: res.activeRoomCode,
              roomId: res.activeRoomId,
              message: '您有正在进行的麻将游戏，是否进入回到该场对局？',
            });
          } else {
            this.sendRaw(conn.ws, 'error', { message: res.error });
          }
        }
        break;
      }
      case 'room:join': {
        const code = String(payload.roomCode || '');
        const res = this.roomManager.joinByCode(playerInfo, code);
        if (!res.ok) {
          if (res.activeRoomCode) {
            this.sendRaw(conn.ws, 'room:active_game_conflict', {
              roomCode: res.activeRoomCode,
              roomId: res.activeRoomId,
              message: '您有正在进行的麻将游戏，是否进入回到该场对局？',
            });
          } else {
            this.sendRaw(conn.ws, 'error', { message: res.error });
          }
        }
        break;
      }
      case 'room:rejoin_active': {
        const active = this.roomManager.getActiveGameForUser(userId);
        if (!active) {
          this.sendRaw(conn.ws, 'error', { message: '原对局已结束或已解散' });
          this.sendRaw(conn.ws, 'room:active_game_cleared', { ok: true });
          break;
        }
        active.setMinimized(userId, false);
        active.setAutoManage(userId, false);
        active.joinPlayer(playerInfo);
        break;
      }
      case 'room:minimize': {
        const active = this.roomManager.getActiveGameForUser(userId);
        if (active) {
          active.setMinimized(userId, true);
          this.sendRaw(conn.ws, 'room:minimized', {
            roomCode: active.roomCode,
            roomId: active.roomId,
            handNumber: active.handNumber,
            totalHands: active.totalHands,
          });
        } else {
          this.sendRaw(conn.ws, 'room:left', { ok: true });
        }
        break;
      }
      case 'room:leave': {
        this.roomManager.leaveCurrentRoom(userId);
        this.sendRaw(conn.ws, 'room:left', { ok: true });
        break;
      }
      case 'room:add_bot': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.addOrUpdateBot(
          seat,
          Number(payload.seatIndex),
          (payload.difficulty as AiDifficulty) || 'intermediate'
        );
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'room:remove_seat': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.removeSeatOccupant(seat, Number(payload.seatIndex));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'room:update_rules': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.updateRules(seat, (payload.rules as Partial<RoomRules>) || {});
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'room:start': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.startGame(seat);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'game:discard': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.performDiscard(seat, payload.tile as TileCode);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'game:declare_ting': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.declareTing(seat, payload.tile as TileCode);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'game:self_action': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.performSelfAction(
          seat,
          payload.actionType as 'hu' | 'kong_concealed' | 'kong_added',
          payload.tile as TileCode
        );
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'game:claim': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seat = room.findSeatByUserId(userId);
        const res = room.submitClaim(
          seat,
          payload.actionType as ClaimActionType,
          payload.tiles as TileCode[] | undefined
        );
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'game:ready_next': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        room.readyForNextRound(userId);
        break;
      }
      case 'game:set_ready': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        room.setPlayerReady(userId, Boolean(payload.ready));
        break;
      }
      case 'social:online_users': {
        const list = this.getOnlineUsersList(userId);
        this.sendRaw(conn.ws, 'social:online_users', { users: list });
        break;
      }
      case 'social:gift_coins': {
        const targetId = String(payload.targetUserId || '');
        const amount = Math.floor(Number(payload.amount || 0));
        if (!targetId || targetId === userId) {
          this.sendRaw(conn.ws, 'error', { message: '不能给自己赠送金币' });
          break;
        }
        if (!Number.isFinite(amount) || amount < 100 || amount > 100000) {
          this.sendRaw(conn.ws, 'error', { message: '单次赠送金额需在 100 ~ 100,000 金币之间' });
          break;
        }
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '只能向当前在线的玩家赠送金币' });
          break;
        }
        const senderRow = queryOne<{ coins: number; nickname: string }>('SELECT coins, nickname FROM users WHERE id = ?', [userId]);
        const targetRow = queryOne<{ coins: number; nickname: string }>('SELECT coins, nickname FROM users WHERE id = ?', [targetId]);
        if (!senderRow || !targetRow) {
          this.sendRaw(conn.ws, 'error', { message: '玩家账号不存在' });
          break;
        }
        if (senderRow.coins < amount) {
          this.sendRaw(conn.ws, 'error', { message: `金币不足，当前余额 ${senderRow.coins.toLocaleString()} 金币` });
          break;
        }
        const newSenderCoins = senderRow.coins - amount;
        const newTargetCoins = targetRow.coins + amount;
        runSql('UPDATE users SET coins = ? WHERE id = ?', [newSenderCoins, userId], false);
        runSql('UPDATE users SET coins = ? WHERE id = ?', [newTargetCoins, targetId], false);
        saveDb();

        // Sync live seat coins if either player is in a Mahjong room
        for (const [uid, c] of [[userId, newSenderCoins], [targetId, newTargetCoins]] as [string, number][]) {
          const r = this.roomManager.getRoomForUser(uid);
          if (r) {
            const sIdx = r.findSeatByUserId(uid);
            if (sIdx !== -1) {
              r.seats[sIdx].coins = c;
              r.syncAll();
            }
          }
        }

        this.sendRaw(conn.ws, 'social:gift_sent', {
          targetUserId: targetId,
          targetNickname: targetRow.nickname,
          amount,
          newCoins: newSenderCoins,
        });
        this.sendToUser(targetId, 'social:gift_received', {
          fromUserId: userId,
          fromNickname: senderRow.nickname,
          fromCharacterId: profile.equippedCharacter,
          amount,
          newCoins: newTargetCoins,
        });
        // Refresh sender's online list
        this.sendRaw(conn.ws, 'social:online_users', { users: this.getOnlineUsersList(userId) });
        break;
      }
      case 'room:invite': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room || room.status !== 'waiting') {
          this.sendRaw(conn.ws, 'error', { message: '只有在等待中的麻将房间内才能邀请好友' });
          break;
        }
        const targetId = String(payload.targetUserId || '');
        if (!targetId || targetId === userId) break;
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '对方当前不在线' });
          break;
        }
        const targetStatus = this.getUserPresenceStatus(targetId);
        if (targetStatus === 'in_game') {
          this.sendRaw(conn.ws, 'error', { message: '对方正在游戏中，暂时无法邀请' });
          break;
        }
        this.sendToUser(targetId, 'room:invite_received', {
          gameType: 'mahjong',
          roomCode: room.roomCode,
          fromUserId: profile.id,
          fromNickname: profile.nickname,
          fromCharacterId: profile.equippedCharacter,
          rules: room.rules,
        });
        this.sendRaw(conn.ws, 'room:invite_sent', { targetUserId: targetId });
        break;
      }
      case 'espoir:invite': {
        const er = this.espoirManager.getRoomForUser(userId);
        if (!er || er.status !== 'waiting') {
          this.sendRaw(conn.ws, 'error', { message: '只有在等待中的希望之船房间内才能邀请好友' });
          break;
        }
        const targetId = String(payload.targetUserId || '');
        if (!targetId || targetId === userId) break;
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '对方当前不在线' });
          break;
        }
        const targetStatus = this.getUserPresenceStatus(targetId);
        if (targetStatus === 'in_game') {
          this.sendRaw(conn.ws, 'error', { message: '对方正在游戏中，暂时无法邀请' });
          break;
        }
        this.sendToUser(targetId, 'room:invite_received', {
          gameType: 'espoir',
          roomCode: er.roomCode,
          fromUserId: profile.id,
          fromNickname: profile.nickname,
          fromCharacterId: profile.equippedCharacter,
        });
        this.sendRaw(conn.ws, 'room:invite_sent', { targetUserId: targetId });
        break;
      }
      case 'room:invite_response': {
        const gameType = payload.gameType === 'espoir' ? 'espoir' : 'mahjong';
        const roomCode = String(payload.roomCode || '');
        const accept = Boolean(payload.accept);
        const fromUserId = String(payload.fromUserId || '');
        if (!accept) {
          if (fromUserId) {
            this.sendToUser(fromUserId, 'room:invite_declined', { nickname: profile.nickname });
          }
          break;
        }
        if (gameType === 'espoir') {
          const eres = this.espoirManager.joinByCode(
            {
              id: profile.id,
              nickname: profile.nickname,
              characterId: profile.equippedCharacter,
              coins: profile.coins,
            },
            roomCode
          );
          if (!eres.ok) {
            this.sendRaw(conn.ws, 'error', { message: eres.error || '加入希望之船房间失败' });
          }
          break;
        }
        const res = this.roomManager.joinByCode(playerInfo, roomCode);
        if (!res.ok) {
          if (res.activeRoomCode) {
            this.sendRaw(conn.ws, 'room:active_game_conflict', {
              roomCode: res.activeRoomCode,
              roomId: res.activeRoomId,
              message: '您有正在进行的麻将游戏，无法加入其他房间',
            });
          } else {
            this.sendRaw(conn.ws, 'error', { message: res.error || '加入房间失败' });
          }
        }
        break;
      }
      case 'game:auto_manage': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        room.setAutoManage(userId, Boolean(payload.enabled));
        break;
      }
      case 'voice:start': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) {
          this.sendRaw(conn.ws, 'error', { message: '你当前不在麻将房间内' });
          break;
        }
        const roomName = `mahjong_${room.roomId}`;
        createLiveKitJoinToken({ roomName, userId: profile.id, nickname: profile.nickname })
          .then((tokRes) => {
            if (!tokRes.ok) {
              this.sendRaw(conn.ws, 'error', { message: tokRes.error });
              return;
            }
            const started = room.startVoiceSession(profile.id, profile.nickname);
            if (!started.ok) {
              this.sendRaw(conn.ws, 'error', { message: started.error });
              return;
            }
            this.sendRaw(conn.ws, 'voice:token', {
              url: tokRes.url,
              token: tokRes.token,
              roomName: tokRes.roomName,
            });
            if (!started.alreadyActive) {
              // Invite all other online human players in the same room
              for (const s of room.seats) {
                if (s.userId && s.userId !== profile.id && s.connected) {
                  this.sendToUser(s.userId, 'voice:invite', {
                    roomCode: room.roomCode,
                    hostUserId: profile.id,
                    hostNickname: profile.nickname,
                    hostCharacterId: profile.equippedCharacter,
                  });
                }
              }
            }
            room.syncAll();
          })
          .catch(() => {
            this.sendRaw(conn.ws, 'error', { message: '签发语音凭证失败' });
          });
        break;
      }
      case 'voice:join': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) {
          this.sendRaw(conn.ws, 'error', { message: '你当前不在麻将房间内' });
          break;
        }
        const joined = room.joinVoiceSession(profile.id);
        if (!joined.ok) {
          this.sendRaw(conn.ws, 'error', { message: joined.error });
          break;
        }
        const roomName = `mahjong_${room.roomId}`;
        createLiveKitJoinToken({ roomName, userId: profile.id, nickname: profile.nickname })
          .then((tokRes) => {
            if (!tokRes.ok) {
              room.leaveVoiceSession(profile.id);
              this.sendRaw(conn.ws, 'error', { message: tokRes.error });
              room.syncAll();
              return;
            }
            this.sendRaw(conn.ws, 'voice:token', {
              url: tokRes.url,
              token: tokRes.token,
              roomName: tokRes.roomName,
            });
            room.syncAll();
          })
          .catch(() => {
            room.leaveVoiceSession(profile.id);
            this.sendRaw(conn.ws, 'error', { message: '签发语音凭证失败' });
            room.syncAll();
          });
        break;
      }
      case 'voice:decline': {
        // Client dismisses invite toast and retains top-right rejoin icon
        break;
      }
      case 'voice:leave': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) break;
        const res = room.leaveVoiceSession(userId);
        if (res.ended) {
          for (const s of room.seats) {
            if (s.userId && s.connected) {
              this.sendToUser(s.userId, 'voice:ended', { reason: '房间语音通话已结束' });
            }
          }
        }
        room.syncAll();
        break;
      }
      case 'voice:end': {
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) break;
        const res = room.endVoiceSession(userId);
        if (!res.ok) {
          this.sendRaw(conn.ws, 'error', { message: res.error });
          break;
        }
        for (const s of room.seats) {
          if (s.userId && s.connected) {
            this.sendToUser(s.userId, 'voice:ended', { reason: `${profile.nickname} 已关闭房间语音` });
          }
        }
        room.syncAll();
        break;
      }
      case 'game:chat': {
        const now = Date.now();
        if (now - conn.lastChatAt < 2000) return; // 2s anti-spam cooldown
        conn.lastChatAt = now;
        const room = this.roomManager.getRoomForUser(userId);
        if (!room) return;
        const seatIdx = room.findSeatByUserId(userId);
        if (seatIdx === -1) return;
        const text = String(payload.text || '').trim().slice(0, 40);
        if (!text) return;
        this.broadcastToRoom(room.roomId, 'game:chat', {
          seatIndex: seatIdx,
          nickname: profile.nickname,
          characterId: profile.equippedCharacter,
          text,
          phraseIndex: typeof payload.phraseIndex === 'number' ? payload.phraseIndex : undefined,
        });
        break;
      }
      case 'espoir:create': {
        const res = this.espoirManager.createRoom({
          id: profile.id,
          nickname: profile.nickname,
          characterId: profile.equippedCharacter,
          coins: profile.coins,
        });
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:join': {
        const res = this.espoirManager.joinByCode(
          {
            id: profile.id,
            nickname: profile.nickname,
            characterId: profile.equippedCharacter,
            coins: profile.coins,
          },
          String(payload.roomCode || '')
        );
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:add_bot': {
        const er = this.espoirManager.getRoomForUser(userId);
        if (!er) return;
        const res = er.addBot(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:remove_bot': {
        const er = this.espoirManager.getRoomForUser(userId);
        if (!er) return;
        const res = er.removeBot(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:start': {
        const er = this.espoirManager.getRoomForUser(userId);
        if (!er) return;
        const res = er.startGame(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:place_card': {
        const er = this.espoirManager.getRoomForUser(userId);
        if (!er) return;
        const card = payload.card as RpsCard;
        if (card !== 'rock' && card !== 'scissors' && card !== 'paper') {
          this.sendRaw(conn.ws, 'error', { message: '无效卡牌' });
          return;
        }
        const res = er.placeCard(userId, card);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:check': {
        const er = this.espoirManager.getRoomForUser(userId);
        if (!er) return;
        const res = er.checkLock(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'espoir:leave': {
        this.espoirManager.leaveRoom(userId);
        this.sendRaw(conn.ws, 'espoir:left', { ok: true });
        break;
      }
    }
  }

  public sendToUser(userId: string, event: string, payload: unknown): void {
    const conn = this.clientsByUserId.get(userId);
    if (conn && conn.ws.readyState === WebSocket.OPEN) {
      this.sendRaw(conn.ws, event, payload);
    }
  }

  public broadcastToRoom(roomId: string, event: string, payload: unknown): void {
    const room = this.roomManager.getRoomById(roomId);
    if (!room) return;
    for (const s of room.seats) {
      if (s.userId && s.connected && !s.minimized) {
        this.sendToUser(s.userId, event, payload);
      }
    }
  }

  public broadcastAll(event: string, payload: unknown): void {
    for (const conn of this.clientsByUserId.values()) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        this.sendRaw(conn.ws, event, payload);
      }
    }
  }

  public disconnectUser(userId: string, reason: string): void {
    const conn = this.clientsByUserId.get(userId);
    if (conn) {
      this.sendRaw(conn.ws, 'system:kicked', { reason });
      conn.ws.close(4003, reason);
      this.clientsByUserId.delete(userId);
    }
  }

  private getUserPresenceStatus(uid: string): 'idle' | 'in_room' | 'in_game' {
    const mjRoom = this.roomManager.getRoomForUser(uid);
    if (mjRoom) {
      if (mjRoom.status === 'ready_check' || mjRoom.status === 'playing' || mjRoom.status === 'round_end') {
        return 'in_game';
      }
      if (mjRoom.status === 'waiting') return 'in_room';
    }
    const esRoom = this.espoirManager.getRoomForUser(uid);
    if (esRoom) {
      if (esRoom.status === 'playing' || esRoom.status === 'revealing') return 'in_game';
      if (esRoom.status === 'waiting') return 'in_room';
    }
    return 'idle';
  }

  public getOnlineUsersList(excludeUserId?: string) {
    const list: {
      userId: string;
      nickname: string;
      characterId: string;
      coins: number;
      status: 'idle' | 'in_room' | 'in_game';
    }[] = [];
    for (const [uid, c] of this.clientsByUserId.entries()) {
      if (uid === excludeUserId || c.ws.readyState !== WebSocket.OPEN) continue;
      const p = buildUserProfile(uid);
      if (!p) continue;
      list.push({
        userId: p.id,
        nickname: p.nickname,
        characterId: p.equippedCharacter,
        coins: p.coins,
        status: this.getUserPresenceStatus(uid),
      });
    }
    return list;
  }

  public getOnlineCount(): number {
    return this.clientsByUserId.size;
  }

  private sendRaw(ws: WebSocket, event: string, payload: unknown): void {
    ws.send(JSON.stringify({ event, payload }));
  }

  public close(): void {
    clearInterval(this.heartbeatInterval);
    this.roomManager.destroy();
    this.wss.close();
  }
}
