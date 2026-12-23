import http from 'http';
import { v4 as uuidv4 } from 'uuid';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AiDifficulty,
  AnnouncementItem,
  ClaimActionType,
  FriendRequestItem,
  FriendSummary,
  GameVfxEvent,
  RoomRules,
  BraveTierKey,
  RpsCard,
  TileCode,
} from '@guobiao/shared';
import { verifyToken } from './auth';
import { buildUserProfile } from './routes/authRoutes';
import { RoomManager } from './game/roomManager';
import { EspoirManager } from './game/espoirManager';
import { BraveManager } from './game/braveManager';
import { DiceManager } from './game/diceManager';
import { RoomBroadcaster } from './game/mahjongRoom';
import { addFriendship, areFriends, getFriendIds, queryAll, queryOne, removeFriendship, runSql, saveDb } from './db';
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
  public readonly braveManager: BraveManager;
  public readonly diceManager: DiceManager;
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
    this.braveManager = new BraveManager({ sendToUser: (uid, ev, pl) => this.sendToUser(uid, ev, pl) });
    this.diceManager = new DiceManager({ sendToUser: (uid, ev, pl) => this.sendToUser(uid, ev, pl) });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    this.heartbeatInterval = setInterval(() => {
      for (const [uid, conn] of this.clientsByUserId.entries()) {
        if (!conn.isAlive) {
          conn.ws.terminate();
          this.clientsByUserId.delete(uid);
          this.roomManager.handleDisconnect(uid);
          this.espoirManager.handleDisconnect(uid);
          this.braveManager.handleDisconnect(uid);
          this.diceManager.handleDisconnect(uid);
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

    // Deliver any offline friend coin gifts immediately upon login/reconnect
    this.deliverPendingGifts(payload.userId);
    // Push current pending incoming friend requests
    const incomingReqs = this.getIncomingFriendRequests(payload.userId);
    if (incomingReqs.length > 0) {
      this.sendRaw(ws, 'social:friend_requests', {
        incoming: incomingReqs,
        outgoing: this.getOutgoingFriendRequestUserIds(payload.userId),
      });
    }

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

    // Auto-reconnect into active Brave Men Road room if user disconnected mid-session
    const existingBrave = this.braveManager.getRoomForUser(payload.userId);
    if (existingBrave) {
      const bProfile = buildUserProfile(payload.userId);
      if (bProfile) {
        this.braveManager.handleReconnect({
          id: bProfile.id,
          nickname: bProfile.nickname,
          characterId: bProfile.equippedCharacter,
          coins: bProfile.coins,
        });
      }
    }

    const existingDice = this.diceManager.getRoomForUser(payload.userId);
    if (existingDice) {
      const dProfile = buildUserProfile(payload.userId);
      if (dProfile) {
        this.diceManager.handleReconnect({
          id: dProfile.id,
          nickname: dProfile.nickname,
          characterId: dProfile.equippedCharacter,
          coins: dProfile.coins,
        });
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
        this.braveManager.handleDisconnect(payload.userId);
        this.diceManager.handleDisconnect(payload.userId);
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
      case 'room:sync_cheat': {
        const room = this.roomManager.getRoomForUser(userId);
        if (room) room.syncAll();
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
          (payload.difficulty as AiDifficulty) || 'intermediate',
          typeof payload.llmBotId === 'string' ? payload.llmBotId : undefined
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
      case 'social:friends_list': {
        this.sendRaw(conn.ws, 'social:friends_list', { friends: this.getFriendsList(userId) });
        break;
      }
      case 'social:friend_requests': {
        this.sendRaw(conn.ws, 'social:friend_requests', {
          incoming: this.getIncomingFriendRequests(userId),
          outgoing: this.getOutgoingFriendRequestUserIds(userId),
        });
        break;
      }
      case 'social:friend_request': {
        const targetId = String(payload.targetUserId || '');
        if (!targetId || targetId === userId) {
          this.sendRaw(conn.ws, 'error', { message: '不能添加自己为好友' });
          break;
        }
        const targetRow = queryOne<{ id: string; nickname: string }>('SELECT id, nickname FROM users WHERE id = ?', [targetId]);
        if (!targetRow) {
          this.sendRaw(conn.ws, 'error', { message: '玩家账号不存在' });
          break;
        }
        if (areFriends(userId, targetId)) {
          this.sendRaw(conn.ws, 'error', { message: '你们已经是好友了' });
          break;
        }
        const dup = queryOne<{ id: string }>(
          `SELECT id FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`,
          [userId, targetId]
        );
        if (dup) {
          this.sendRaw(conn.ws, 'error', { message: '已向对方发送过好友申请，请等待对方确认' });
          break;
        }
        const reverse = queryOne<{ id: string }>(
          `SELECT id FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`,
          [targetId, userId]
        );
        if (reverse) {
          // Mutual request -> auto-accept!
          runSql(`UPDATE friend_requests SET status = 'accepted' WHERE id = ?`, [reverse.id], false);
          addFriendship(userId, targetId);
          this.sendRaw(conn.ws, 'social:friend_accepted', { friendUserId: targetId, nickname: targetRow.nickname });
          this.sendToUser(targetId, 'social:friend_accepted', { friendUserId: userId, nickname: profile.nickname });
          this.refreshSocialForUser(userId);
          this.refreshSocialForUser(targetId);
          break;
        }
        const reqId = uuidv4();
        const now = new Date().toISOString();
        runSql(
          `INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at) VALUES (?, ?, ?, 'pending', ?)`,
          [reqId, userId, targetId, now]
        );
        this.sendRaw(conn.ws, 'social:friend_request_sent', { targetUserId: targetId, targetNickname: targetRow.nickname });
        this.sendToUser(targetId, 'social:friend_request_received', {
          id: reqId,
          fromUserId: userId,
          fromNickname: profile.nickname,
          fromCharacterId: profile.equippedCharacter,
          toUserId: targetId,
          createdAt: now,
        });
        this.refreshSocialForUser(userId);
        this.refreshSocialForUser(targetId);
        break;
      }
      case 'social:friend_respond': {
        const requestId = String(payload.requestId || '');
        const accept = Boolean(payload.accept);
        const reqRow = queryOne<{ id: string; from_user_id: string; to_user_id: string; status: string }>(
          `SELECT id, from_user_id, to_user_id, status FROM friend_requests WHERE id = ?`,
          [requestId]
        );
        if (!reqRow || reqRow.to_user_id !== userId || reqRow.status !== 'pending') {
          this.sendRaw(conn.ws, 'error', { message: '好友申请不存在或已处理' });
          break;
        }
        runSql(`UPDATE friend_requests SET status = ? WHERE id = ?`, [accept ? 'accepted' : 'rejected', requestId]);
        if (accept) {
          addFriendship(reqRow.from_user_id, reqRow.to_user_id);
          const fromRow = queryOne<{ nickname: string }>('SELECT nickname FROM users WHERE id = ?', [reqRow.from_user_id]);
          this.sendRaw(conn.ws, 'social:friend_accepted', {
            friendUserId: reqRow.from_user_id,
            nickname: fromRow?.nickname || '好友',
          });
          this.sendToUser(reqRow.from_user_id, 'social:friend_accepted', {
            friendUserId: userId,
            nickname: profile.nickname,
          });
        } else {
          this.sendToUser(reqRow.from_user_id, 'social:friend_rejected', {
            nickname: profile.nickname,
          });
        }
        this.refreshSocialForUser(userId);
        this.refreshSocialForUser(reqRow.from_user_id);
        break;
      }
      case 'social:friend_remove': {
        const friendUserId = String(payload.friendUserId || '');
        if (!friendUserId) break;
        removeFriendship(userId, friendUserId);
        this.refreshSocialForUser(userId);
        this.refreshSocialForUser(friendUserId);
        break;
      }
      case 'social:gift_coins': {
        const targetId = String(payload.targetUserId || '');
        const amount = Math.floor(Number(payload.amount || 0));
        if (!targetId || targetId === userId) {
          this.sendRaw(conn.ws, 'error', { message: '不能给自己赠送金币' });
          break;
        }
        if (!areFriends(userId, targetId)) {
          this.sendRaw(conn.ws, 'error', { message: '只能向好友赠送金币，请先添加对方为好友' });
          break;
        }
        if (!Number.isFinite(amount) || amount < 100 || amount > 100000) {
          this.sendRaw(conn.ws, 'error', { message: '单次赠送金额需在 100 ~ 100,000 金币之间' });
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

        const targetConn = this.clientsByUserId.get(targetId);
        const targetOnline = Boolean(targetConn && targetConn.ws.readyState === WebSocket.OPEN);

        if (!targetOnline) {
          // Persist offline gift notification so target sees it immediately on next login
          runSql(
            `INSERT INTO pending_gift_notifications (id, to_user_id, from_user_id, from_nickname, from_character_id, amount, created_at, delivered)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
            [uuidv4(), targetId, userId, senderRow.nickname, profile.equippedCharacter, amount, new Date().toISOString()],
            false
          );
        }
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
          offline: !targetOnline,
        });
        if (targetOnline) {
          this.sendToUser(targetId, 'social:gift_received', {
            fromUserId: userId,
            fromNickname: senderRow.nickname,
            fromCharacterId: profile.equippedCharacter,
            amount,
            newCoins: newTargetCoins,
          });
        }
        this.sendRaw(conn.ws, 'social:friends_list', { friends: this.getFriendsList(userId) });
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
        if (!areFriends(userId, targetId)) {
          this.sendRaw(conn.ws, 'error', { message: '只能邀请好友加入游戏，请先添加对方为好友' });
          break;
        }
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '该好友当前不在线' });
          break;
        }
        const targetStatus = this.getUserPresenceStatus(targetId);
        if (targetStatus === 'in_game') {
          this.sendRaw(conn.ws, 'error', { message: '该好友正在游戏中，暂时无法邀请' });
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
        if (!areFriends(userId, targetId)) {
          this.sendRaw(conn.ws, 'error', { message: '只能邀请好友加入游戏，请先添加对方为好友' });
          break;
        }
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '该好友当前不在线' });
          break;
        }
        const targetStatus = this.getUserPresenceStatus(targetId);
        if (targetStatus === 'in_game') {
          this.sendRaw(conn.ws, 'error', { message: '该好友正在游戏中，暂时无法邀请' });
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
        const gameType = payload.gameType === 'espoir' ? 'espoir' : payload.gameType === 'brave' ? 'brave' : payload.gameType === 'dice' ? 'dice' : 'mahjong';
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
        if (gameType === 'brave') {
          const bres = this.braveManager.joinByCode(
            {
              id: profile.id,
              nickname: profile.nickname,
              characterId: profile.equippedCharacter,
              coins: profile.coins,
            },
            roomCode
          );
          if (!bres.ok) {
            this.sendRaw(conn.ws, 'error', { message: bres.error || '加入勇敢者之路房间失败' });
          }
          break;
        }
        if (gameType === 'dice') {
          const dres = this.diceManager.joinByCode(
            {
              id: profile.id,
              nickname: profile.nickname,
              characterId: profile.equippedCharacter,
              coins: profile.coins,
            },
            roomCode
          );
          if (!dres.ok) {
            this.sendRaw(conn.ws, 'error', { message: dres.error || '加入地下骰子房间失败' });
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
        const mjRoom = this.roomManager.getRoomForUser(userId);
        const esRoom = !mjRoom ? this.espoirManager.getRoomForUser(userId) : null;
        const brRoom = !mjRoom && !esRoom ? this.braveManager.getRoomForUser(userId) : null;
        const dcRoom = !mjRoom && !esRoom && !brRoom ? this.diceManager.getRoomForUser(userId) : null;
        if (!mjRoom && !esRoom && !brRoom && !dcRoom) {
          this.sendRaw(conn.ws, 'error', { message: '你当前不在房间内' });
          break;
        }
        const activeRoom = mjRoom || esRoom || brRoom || dcRoom!;
        const roomName = mjRoom
          ? `mahjong_${mjRoom.roomId}`
          : esRoom
          ? `espoir_${esRoom.roomId}`
          : brRoom
          ? `brave_${brRoom.roomId}`
          : `dice_${dcRoom!.roomId}`;
        createLiveKitJoinToken({ roomName, userId: profile.id, nickname: profile.nickname })
          .then((tokRes) => {
            if (!tokRes.ok) {
              this.sendRaw(conn.ws, 'error', { message: tokRes.error });
              return;
            }
            // Brave Men Road & Underground Dice are strictly audio-only (no video)
            const mode: 'audio' | 'video' = (brRoom || dcRoom) ? 'audio' : payload.mode === 'video' ? 'video' : 'audio';
            const started = brRoom
              ? brRoom.startVoiceSession(profile.id, profile.nickname)
              : dcRoom
              ? dcRoom.startVoiceSession(profile.id, profile.nickname)
              : (mjRoom || esRoom!).startVoiceSession(profile.id, profile.nickname, mode);
            if (!started.ok) {
              this.sendRaw(conn.ws, 'error', { message: started.error });
              return;
            }
            const sessionMode = activeRoom.voiceSession?.mode || mode;
            this.sendRaw(conn.ws, 'voice:token', {
              url: tokRes.url,
              token: tokRes.token,
              roomName: tokRes.roomName,
              mode: sessionMode,
            });
            if (!started.alreadyActive) {
              const targetUserIds: string[] = mjRoom
                ? mjRoom.seats.filter((s) => s.userId && s.userId !== profile.id && s.connected && !s.isBot).map((s) => s.userId!)
                : esRoom
                ? esRoom.seats.filter((s): s is NonNullable<typeof s> => Boolean(s && s.userId !== profile.id && s.connected && !s.isBot)).map((s) => s.userId)
                : brRoom
                ? brRoom.players.filter((p) => p.userId !== profile.id && p.connected).map((p) => p.userId)
                : dcRoom!.players.filter((p) => p.userId !== profile.id && p.connected && !p.isBot).map((p) => p.userId);
              for (const uid of targetUserIds) {
                this.sendToUser(uid, 'voice:invite', {
                  mode: sessionMode,
                  roomCode: activeRoom.roomCode,
                  hostUserId: profile.id,
                  hostNickname: profile.nickname,
                  hostCharacterId: profile.equippedCharacter,
                });
              }
            }
            activeRoom.syncAll();
          })
          .catch(() => {
            this.sendRaw(conn.ws, 'error', { message: '签发语音凭证失败' });
          });
        break;
      }
      case 'voice:join': {
        const mjRoom = this.roomManager.getRoomForUser(userId);
        const esRoom = !mjRoom ? this.espoirManager.getRoomForUser(userId) : null;
        const brRoom = !mjRoom && !esRoom ? this.braveManager.getRoomForUser(userId) : null;
        const dcRoom = !mjRoom && !esRoom && !brRoom ? this.diceManager.getRoomForUser(userId) : null;
        if (!mjRoom && !esRoom && !brRoom && !dcRoom) {
          this.sendRaw(conn.ws, 'error', { message: '你当前不在房间内' });
          break;
        }
        const activeRoom = mjRoom || esRoom || brRoom || dcRoom!;
        const joined = activeRoom.joinVoiceSession(profile.id);
        if (!joined.ok) {
          this.sendRaw(conn.ws, 'error', { message: joined.error });
          break;
        }
        const roomName = mjRoom
          ? `mahjong_${mjRoom.roomId}`
          : esRoom
          ? `espoir_${esRoom.roomId}`
          : brRoom
          ? `brave_${brRoom.roomId}`
          : `dice_${dcRoom!.roomId}`;
        createLiveKitJoinToken({ roomName, userId: profile.id, nickname: profile.nickname })
          .then((tokRes) => {
            if (!tokRes.ok) {
              activeRoom.leaveVoiceSession(profile.id);
              this.sendRaw(conn.ws, 'error', { message: tokRes.error });
              activeRoom.syncAll();
              return;
            }
            this.sendRaw(conn.ws, 'voice:token', {
              url: tokRes.url,
              token: tokRes.token,
              roomName: tokRes.roomName,
              mode: activeRoom.voiceSession?.mode || 'audio',
            });
            activeRoom.syncAll();
          })
          .catch(() => {
            activeRoom.leaveVoiceSession(profile.id);
            this.sendRaw(conn.ws, 'error', { message: '签发语音凭证失败' });
            activeRoom.syncAll();
          });
        break;
      }
      case 'voice:decline': {
        break;
      }
      case 'voice:leave': {
        const mjRoom = this.roomManager.getRoomForUser(userId);
        const esRoom = !mjRoom ? this.espoirManager.getRoomForUser(userId) : null;
        const brRoom = !mjRoom && !esRoom ? this.braveManager.getRoomForUser(userId) : null;
        const dcRoom = !mjRoom && !esRoom && !brRoom ? this.diceManager.getRoomForUser(userId) : null;
        const activeRoom = mjRoom || esRoom || brRoom || dcRoom;
        if (!activeRoom) break;
        const res = activeRoom.leaveVoiceSession(userId);
        if (res.ended) {
          const targetIds: string[] = mjRoom
            ? mjRoom.seats.filter((s) => s.userId && s.connected && !s.isBot).map((s) => s.userId!)
            : esRoom
            ? esRoom.seats.filter((x): x is NonNullable<typeof x> => Boolean(x && x.connected && !x.isBot)).map((x) => x.userId)
            : brRoom
            ? brRoom.players.filter((p) => p.connected).map((p) => p.userId)
            : dcRoom!.players.filter((p) => p.connected && !p.isBot).map((p) => p.userId);
          for (const uid of targetIds) {
            this.sendToUser(uid, 'voice:ended', { reason: '房间语音通话已结束' });
          }
        }
        activeRoom.syncAll();
        break;
      }
      case 'voice:end': {
        const mjRoom = this.roomManager.getRoomForUser(userId);
        const esRoom = !mjRoom ? this.espoirManager.getRoomForUser(userId) : null;
        const brRoom = !mjRoom && !esRoom ? this.braveManager.getRoomForUser(userId) : null;
        const dcRoom = !mjRoom && !esRoom && !brRoom ? this.diceManager.getRoomForUser(userId) : null;
        const activeRoom = mjRoom || esRoom || brRoom || dcRoom;
        if (!activeRoom) break;
        const res = activeRoom.endVoiceSession(userId);
        if (!res.ok) {
          this.sendRaw(conn.ws, 'error', { message: res.error });
          break;
        }
        const targetIds: string[] = mjRoom
          ? mjRoom.seats.filter((s) => s.userId && s.connected && !s.isBot).map((s) => s.userId!)
          : esRoom
          ? esRoom.seats.filter((x): x is NonNullable<typeof x> => Boolean(x && x.connected && !x.isBot)).map((x) => x.userId)
          : brRoom
          ? brRoom.players.filter((p) => p.connected).map((p) => p.userId)
          : dcRoom!.players.filter((p) => p.connected && !p.isBot).map((p) => p.userId);
        for (const uid of targetIds) {
          this.sendToUser(uid, 'voice:ended', { reason: `${profile.nickname} 已关闭房间语音` });
        }
        activeRoom.syncAll();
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
      case 'brave:create': {
        const res = this.braveManager.createRoom({
          id: profile.id,
          nickname: profile.nickname,
          characterId: profile.equippedCharacter,
          coins: profile.coins,
        });
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'brave:join': {
        const res = this.braveManager.joinByCode(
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
      case 'brave:set_tier': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) return;
        const res = br.setTier(userId, String(payload.tier || 'low') as BraveTierKey);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'brave:set_ready': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) return;
        const res = br.setReady(userId, Boolean(payload.ready));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'brave:start': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) return;
        const res = br.startGame(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'brave:click': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) return;
        const res = br.handleClick(userId, {
          dtMs: Number(payload.dtMs ?? 0),
          clientPos: Number(payload.clientPos ?? 0),
          startPos: typeof payload.startPos === 'number' ? payload.startPos : 0.05,
        });
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'brave:wind_idle': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) return;
        br.handleWindIdle(userId);
        break;
      }
      case 'brave:return_waiting': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) return;
        const res = br.returnToWaiting(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'brave:leave': {
        this.braveManager.leaveRoom(userId);
        this.sendRaw(conn.ws, 'brave:left', { ok: true });
        break;
      }
      case 'brave:invite': {
        const br = this.braveManager.getRoomForUser(userId);
        if (!br) {
          this.sendRaw(conn.ws, 'error', { message: '你当前不在勇敢者之路房间中' });
          break;
        }
        if (br.status !== 'waiting') {
          this.sendRaw(conn.ws, 'error', { message: '房间已开始挑战，无法继续邀请好友' });
          break;
        }
        const targetId = String(payload.targetUserId || '');
        if (!targetId || !areFriends(profile.id, targetId)) {
          this.sendRaw(conn.ws, 'error', { message: '只能邀请好友加入房间' });
          break;
        }
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '该好友当前不在线' });
          break;
        }
        const targetStatus = this.getUserPresenceStatus(targetId);
        if (targetStatus === 'in_game') {
          this.sendRaw(conn.ws, 'error', { message: '该好友正在游戏中，暂时无法邀请' });
          break;
        }
        this.sendToUser(targetId, 'room:invite_received', {
          gameType: 'brave',
          roomCode: br.roomCode,
          fromUserId: profile.id,
          fromNickname: profile.nickname,
          fromCharacterId: profile.equippedCharacter,
        });
        this.sendRaw(conn.ws, 'room:invite_sent', { targetUserId: targetId });
        break;
      }
      case 'dice:create': {
        const res = this.diceManager.createRoom({
          id: profile.id,
          nickname: profile.nickname,
          characterId: profile.equippedCharacter,
          coins: profile.coins,
        });
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:join': {
        const res = this.diceManager.joinByCode(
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
      case 'dice:add_bot': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.addBot(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:remove_bot': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.removeBot(userId, payload.botUserId ? String(payload.botUserId) : undefined);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:set_max_bet': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.setMaxBet(userId, Number(payload.maxBet || 20000));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:start': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.startGame(userId);
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:dealer_respond': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.respondDealerOffer(userId, Boolean(payload.accept));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:bet':
      case 'dice:place_bet': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.placeBet(userId, Number(payload.amount || 100));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:roll': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.performRoll(userId, Number(payload.releaseAngleDeg ?? 180), Number(payload.chargePower ?? 0.7));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:set_ready': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        const res = dr.setReady(userId, Boolean(payload.ready));
        if (!res.ok) this.sendRaw(conn.ws, 'error', { message: res.error });
        break;
      }
      case 'dice:next_round': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) return;
        dr.requestNextRound(userId);
        break;
      }
      case 'dice:leave': {
        this.diceManager.leaveRoom(userId);
        this.sendRaw(conn.ws, 'dice:left', { ok: true });
        break;
      }
      case 'dice:invite': {
        const dr = this.diceManager.getRoomForUser(userId);
        if (!dr) {
          this.sendRaw(conn.ws, 'error', { message: '你当前不在地下骰子房间中' });
          break;
        }
        if (dr.phase !== 'waiting') {
          this.sendRaw(conn.ws, 'error', { message: '房间已开始对局，无法继续邀请好友' });
          break;
        }
        const targetId = String(payload.targetUserId || '');
        if (!targetId || !areFriends(profile.id, targetId)) {
          this.sendRaw(conn.ws, 'error', { message: '只能邀请好友加入房间' });
          break;
        }
        const targetConn = this.clientsByUserId.get(targetId);
        if (!targetConn || targetConn.ws.readyState !== WebSocket.OPEN) {
          this.sendRaw(conn.ws, 'error', { message: '该好友当前不在线' });
          break;
        }
        if (this.getUserPresenceStatus(targetId) === 'in_game') {
          this.sendRaw(conn.ws, 'error', { message: '该好友正在游戏中，暂时无法邀请' });
          break;
        }
        this.sendToUser(targetId, 'room:invite_received', {
          gameType: 'dice',
          roomCode: dr.roomCode,
          fromUserId: profile.id,
          fromNickname: profile.nickname,
          fromCharacterId: profile.equippedCharacter,
        });
        this.sendRaw(conn.ws, 'room:invite_sent', { targetUserId: targetId });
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
    const brRoom = this.braveManager.getRoomForUser(uid);
    if (brRoom) {
      if (brRoom.status === 'playing') return 'in_game';
      if (brRoom.status === 'waiting') return 'in_room';
    }
    const dcRoom = this.diceManager.getRoomForUser(uid);
    if (dcRoom) {
      if (dcRoom.phase !== 'waiting') return 'in_game';
      return 'in_room';
    }
    return 'idle';
  }

  private deliverPendingGifts(userId: string): void {
    const pending = queryAll<{
      id: string;
      from_user_id: string;
      from_nickname: string;
      from_character_id: string;
      amount: number;
      created_at: string;
    }>(
      `SELECT id, from_user_id, from_nickname, from_character_id, amount, created_at
       FROM pending_gift_notifications
       WHERE to_user_id = ? AND delivered = 0
       ORDER BY created_at ASC`,
      [userId]
    );
    if (pending.length === 0) return;
    const latestCoins = queryOne<{ coins: number }>('SELECT coins FROM users WHERE id = ?', [userId])?.coins ?? 0;
    for (const g of pending) {
      this.sendToUser(userId, 'social:gift_received', {
        fromUserId: g.from_user_id,
        fromNickname: g.from_nickname,
        fromCharacterId: g.from_character_id,
        amount: g.amount,
        newCoins: latestCoins,
        offlineDelivered: true,
      });
      runSql('UPDATE pending_gift_notifications SET delivered = 1 WHERE id = ?', [g.id], false);
    }
    saveDb();
  }

  private getIncomingFriendRequests(userId: string): FriendRequestItem[] {
    const rows = queryAll<{
      id: string;
      from_user_id: string;
      to_user_id: string;
      created_at: string;
      nickname: string;
      equipped_character: string;
    }>(
      `SELECT fr.id, fr.from_user_id, fr.to_user_id, fr.created_at, u.nickname, u.equipped_character
       FROM friend_requests fr
       JOIN users u ON fr.from_user_id = u.id
       WHERE fr.to_user_id = ? AND fr.status = 'pending'
       ORDER BY fr.created_at DESC`,
      [userId]
    );
    return rows.map((r) => ({
      id: r.id,
      fromUserId: r.from_user_id,
      fromNickname: r.nickname,
      fromCharacterId: r.equipped_character as FriendRequestItem['fromCharacterId'],
      toUserId: r.to_user_id,
      createdAt: r.created_at,
    }));
  }

  private getOutgoingFriendRequestUserIds(userId: string): string[] {
    return queryAll<{ to_user_id: string }>(
      `SELECT to_user_id FROM friend_requests WHERE from_user_id = ? AND status = 'pending'`,
      [userId]
    ).map((r) => r.to_user_id);
  }

  public getFriendsList(userId: string): FriendSummary[] {
    const ids = getFriendIds(userId);
    const list: FriendSummary[] = [];
    for (const fid of ids) {
      const p = buildUserProfile(fid);
      if (!p) continue;
      const conn = this.clientsByUserId.get(fid);
      const isOnline = Boolean(conn && conn.ws.readyState === WebSocket.OPEN);
      list.push({
        userId: p.id,
        nickname: p.nickname,
        characterId: p.equippedCharacter,
        coins: p.coins,
        status: isOnline ? this.getUserPresenceStatus(fid) : 'offline',
      });
    }
    return list;
  }

  private refreshSocialForUser(userId: string): void {
    const conn = this.clientsByUserId.get(userId);
    if (!conn || conn.ws.readyState !== WebSocket.OPEN) return;
    this.sendRaw(conn.ws, 'social:friends_list', { friends: this.getFriendsList(userId) });
    this.sendRaw(conn.ws, 'social:online_users', { users: this.getOnlineUsersList(userId) });
    this.sendRaw(conn.ws, 'social:friend_requests', {
      incoming: this.getIncomingFriendRequests(userId),
      outgoing: this.getOutgoingFriendRequestUserIds(userId),
    });
  }

  public getOnlineUsersList(excludeUserId?: string) {
    const friendSet = excludeUserId ? new Set(getFriendIds(excludeUserId)) : new Set<string>();
    const sentSet = excludeUserId ? new Set(this.getOutgoingFriendRequestUserIds(excludeUserId)) : new Set<string>();
    const recvSet = excludeUserId
      ? new Set(this.getIncomingFriendRequests(excludeUserId).map((r) => r.fromUserId))
      : new Set<string>();
    const list: {
      userId: string;
      nickname: string;
      characterId: string;
      coins: number;
      status: 'idle' | 'in_room' | 'in_game';
      isFriend: boolean;
      friendRequestSent: boolean;
      friendRequestReceived: boolean;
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
        isFriend: friendSet.has(uid),
        friendRequestSent: sentSet.has(uid),
        friendRequestReceived: recvSet.has(uid),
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
