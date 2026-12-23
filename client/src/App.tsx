import React, { useEffect, useRef, useState } from 'react';
import {
  AiDifficulty,
  AnnouncementItem,
  ClaimActionType,
  BraveRoomSnapshot,
  BraveTierKey,
  DiceRoomSnapshot,
  EspoirRoomSnapshot,
  RpsCard,
  GameVfxEvent,
  RoomRules,
  RoomStateSnapshot,
  TileCode,
  UserProfile,
  CHARACTER_MAP, CharacterId, FriendRequestItem, FriendSummary, OnlineUserSummary, RoomInvitePayload, VoiceInvitePayload } from '@guobiao/shared';
import { ApiError, apiFetch, gameSocket, getToken, setToken } from './api';
import { soundEngine } from './audio/soundEngine';
import { voiceClient } from './audio/voiceClient';
import { AnnouncementBar, AnnouncementModal } from './components/AnnouncementBar';
import { OrientationGuard } from './components/OrientationGuard';
import { LoginPage } from './pages/LoginPage';
import { LobbyPage } from './pages/LobbyPage';
import { RoomPrepPage } from './pages/RoomPrepPage';
import { GameTablePage } from './pages/GameTablePage';
import { StatsLeaderboardPage } from './pages/StatsLeaderboardPage';
import { FanEncyclopediaPage } from './pages/FanEncyclopediaPage';
import { CharacterShopPage } from './pages/CharacterShopPage';
import { PachinkoPage } from './pages/PachinkoPage';
import { EspoirPage } from './pages/EspoirPage';
import { BraveRoadPage } from './pages/BraveRoadPage';
import { UndergroundDicePage } from './pages/UndergroundDicePage';

type Screen = 'lobby' | 'stats' | 'encyclopedia' | 'shop' | 'pachinko' | 'espoir' | 'brave' | 'dice';

declare const __APP_VERSION__: string;

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [wsDisconnected, setWsDisconnected] = useState(false);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updatingApp, setUpdatingApp] = useState(false);
  const wsHadDisconnectRef = useRef(false);
  const activeRoomRef = useRef<RoomStateSnapshot | null>(null);
  const [screen, setScreen] = useState<Screen>('lobby');
  const [room, setRoom] = useState<RoomStateSnapshot | null>(null);
  const [activeGamePrompt, setActiveGamePrompt] = useState<{ roomCode: string; roomId: string; message?: string } | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUserSummary[]>([]);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestItem[]>([]);
  const [pendingInvite, setPendingInvite] = useState<RoomInvitePayload | null>(null);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'audio' | 'video'>('audio');
  const [voiceMicOn, setVoiceMicOn] = useState(true);
  const [voiceCameraOn, setVoiceCameraOn] = useState(false);
  const [voiceSpeakerOn, setVoiceSpeakerOn] = useState(true);
  const [videoUserIds, setVideoUserIds] = useState<string[]>([]);
  const [voiceInvite, setVoiceInvite] = useState<VoiceInvitePayload | null>(null);
  const [espoirRoom, setEspoirRoom] = useState<EspoirRoomSnapshot | null>(null);
  const [braveRoom, setBraveRoom] = useState<BraveRoomSnapshot | null>(null);
  const [diceRoom, setDiceRoom] = useState<DiceRoomSnapshot | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [annModalMode, setAnnModalMode] = useState<'popup' | 'center' | null>(null);
  const [activeVfx, setActiveVfx] = useState<GameVfxEvent | null>(null);
  const [chatBubbles, setChatBubbles] = useState<{ seatIndex: number; nickname: string; text: string; ts: number }[]>([]);
  const [toast, setToast] = useState('');
  const [soundOn, setSoundOn] = useState(true);
  const [lowPower, setLowPower] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const refreshProfile = async () => {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setToken(null);
      setUser(null);
    }
  };

  const loadAnnouncements = async (showPopupIfUnread = false) => {
    try {
      const res = await apiFetch<{ announcements: AnnouncementItem[] }>('/api/player/announcements');
      setAnnouncements(res.announcements);
      if (showPopupIfUnread) {
        const unreadPopup = res.announcements.find((a) => a.displayTypes.includes('popup') && !a.isRead);
        if (unreadPopup) setAnnModalMode('popup');
      }
    } catch {
      // ignore
    }
  };

  // Automatic version update detection (polling + foreground + ws reconnect)
  useEffect(() => {
    const currentVer = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
    if (!currentVer) return;
    let cancelled = false;

    const checkVersion = async () => {
      try {
        const res = await fetch(`/version.json?_t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: string };
        if (!cancelled && data.version && data.version !== currentVer) {
          setUpdateVersion(data.version);
        }
      } catch {
        // Ignore transient network errors
      }
    };

    const initTimer = window.setTimeout(checkVersion, 3000);
    const interval = window.setInterval(checkVersion, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkVersion();
    };
    document.addEventListener('visibilitychange', onVisible);
    const offWs = gameSocket.subscribe((event) => {
      if (event === 'ws:connected') {
        window.setTimeout(checkVersion, 1200);
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      offWs();
    };
  }, []);

  const handleForceUpdate = async () => {
    setUpdatingApp(true);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => {})));
      }
    } catch {
      // Ignore cache cleanup errors
    }
    const url = new URL(window.location.href);
    url.searchParams.set('_v', updateVersion || String(Date.now()));
    window.location.replace(url.toString());
  };

  // Boot check existing token
  useEffect(() => {
    const token = getToken();
    if (!token) {
      setBooting(false);
      return;
    }
    apiFetch<{ user: UserProfile }>('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        gameSocket.connect(token);
        loadAnnouncements(true);
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setToken(null);
        }
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    voiceClient.setListener((st) => {
      setVoiceConnected(st.connected);
      setVoiceMode(st.mode);
      setVoiceMicOn(st.micEnabled);
      setVoiceCameraOn(st.cameraEnabled);
      setVoiceSpeakerOn(st.speakerEnabled);
      setVideoUserIds(st.videoUserIds);
      if (st.error) showToast(st.error);
    });
    return () => voiceClient.setListener(null);
  }, []);

  // Keep latest room ref for seamless auto-rejoin on reconnect
  useEffect(() => {
    activeRoomRef.current = room;
  }, [room]);

  // Listen to browser online/offline transitions for instant detection & faster reconnect
  useEffect(() => {
    const onOffline = () => {
      wsHadDisconnectRef.current = true;
      setWsDisconnected(true);
    };
    const onOnline = () => {
      const t = getToken();
      if (t) gameSocket.connect(t);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Subscribe to WebSocket events
  useEffect(() => {
    const unsub = gameSocket.subscribe((event, payload) => {
      if (event === 'ws:disconnected') {
        wsHadDisconnectRef.current = true;
        setWsDisconnected(true);
      } else if (event === 'ws:connected') {
        setWsDisconnected(false);
        if (wsHadDisconnectRef.current) {
          wsHadDisconnectRef.current = false;
          showToast('已重新连接至服务器！');
          if (activeRoomRef.current && activeRoomRef.current.status !== 'waiting') {
            gameSocket.send('room:rejoin_active');
          }
        }
      } else if (event === 'room:state') {
        const snap = payload as RoomStateSnapshot;
        setRoom(snap);
        setActiveGamePrompt(null);
        if (snap.settlement) {
          refreshProfile();
        }
      } else if (event === 'espoir:state') {
        const esnap = payload as EspoirRoomSnapshot;
        setEspoirRoom(esnap);
        setScreen('espoir');
        if (esnap.status === 'finished' || esnap.status === 'playing') {
          refreshProfile();
        }
      } else if (event === 'brave:state') {
        const bsnap = payload as BraveRoomSnapshot;
        setBraveRoom(bsnap);
        setScreen('brave');
        const me = bsnap.players.find((p) => p.userId === bsnap.myUserId);
        if (me) {
          setUser((prev) => (prev ? { ...prev, coins: me.coins } : prev));
        }
        if (bsnap.status === 'finished') {
          refreshProfile();
        }
      } else if (event === 'brave:left') {
        voiceClient.disconnect().catch(() => {});
        setBraveRoom(null);
        setScreen('lobby');
        refreshProfile();
      } else if (event === 'dice:state') {
        const dsnap = payload as DiceRoomSnapshot;
        setDiceRoom(dsnap);
        setScreen('dice');
        const me = dsnap.players.find((p) => p.userId === dsnap.myUserId);
        if (me) {
          setUser((prev) => (prev ? { ...prev, coins: me.coins } : prev));
        }
        if (dsnap.phase === 'round_settlement') {
          refreshProfile();
        }
      } else if (event === 'dice:left') {
        voiceClient.disconnect().catch(() => {});
        setDiceRoom(null);
        setScreen('lobby');
        refreshProfile();
      } else if (event === 'espoir:left') {
        setEspoirRoom(null);
        refreshProfile();
      } else if (event === 'room:minimized') {
        const info = payload as { roomCode: string; roomId: string };
        setRoom(null);
        setActiveVfx(null);
        showToast(`已暂回大厅（房号 ${info.roomCode} 托管进行中）`);
      } else if (event === 'room:active_game_notice' || event === 'room:active_game_conflict') {
        const info = payload as { roomCode: string; roomId: string; message?: string };
        setActiveGamePrompt({
          roomCode: info.roomCode,
          roomId: info.roomId,
          message: info.message || `您有正在进行的麻将对局（房号 ${info.roomCode}），是否进入回到该场游戏？`,
        });
      } else if (event === 'room:active_game_cleared') {
        setActiveGamePrompt(null);
      } else if (event === 'room:left' || event === 'room:dissolved' || event === 'room:kicked') {
        setRoom(null);
        setActiveGamePrompt(null);
        setActiveVfx(null);
        setVoiceInvite(null);
        voiceClient.disconnect().catch(() => {});
        refreshProfile();
        const reason = (payload as { reason?: string })?.reason;
        if (reason) showToast(reason);
      } else if (event === 'game:vfx') {
        const vfx = payload as GameVfxEvent;
        setActiveVfx(vfx);
        if (vfx.type === 'discard' && vfx.tile) {
          soundEngine.announceDiscard(vfx.tile, vfx.characterId);
        } else if (vfx.type === 'special_cutin') {
          soundEngine.playHu(true, `${vfx.label}，${vfx.fanTotal || ''}番！`, vfx.characterId);
        } else if (vfx.type === 'hu') {
          soundEngine.playHu(false, `${vfx.label || '和牌'}！${vfx.fanTotal ? `${vfx.fanTotal}番` : ''}`, vfx.characterId);
        } else if (vfx.type === 'chi' || vfx.type === 'pong' || vfx.type === 'kong' || vfx.type === 'flower' || vfx.type === 'ting') {
          soundEngine.playAction(vfx.type, vfx.label, vfx.characterId);
        }
        const duration = vfx.type === 'special_cutin' ? 2900 : vfx.type === 'discard' ? 1150 : vfx.type === 'ting' ? 1500 : 1250;
        window.setTimeout(() => {
          setActiveVfx((cur) => (cur?.id === vfx.id ? null : cur));
        }, duration);
      } else if (event === 'game:chat') {
        const msg = payload as {
          seatIndex: number;
          nickname: string;
          characterId?: CharacterId;
          text: string;
          phraseIndex?: number;
        };
        const ts = Date.now();
        setChatBubbles((prev) => [...prev.filter((b) => b.seatIndex !== msg.seatIndex), { ...msg, ts }]);
        const cid = msg.characterId || 'kaiji';
        const pIdx =
          typeof msg.phraseIndex === 'number'
            ? msg.phraseIndex
            : CHARACTER_MAP[cid]?.quickPhrases.indexOf(msg.text);
        soundEngine.playQuickChat(cid, pIdx !== undefined && pIdx >= 0 ? pIdx : undefined, msg.text);
        window.setTimeout(() => {
          setChatBubbles((prev) => prev.filter((b) => b.ts !== ts));
        }, 3800);
      } else if (event === 'social:online_users') {
        const data = payload as { users?: OnlineUserSummary[] };
        setOnlineUsers(data.users || []);
      } else if (event === 'social:friends_list') {
        const data = payload as { friends?: FriendSummary[] };
        setFriends(data.friends || []);
      } else if (event === 'social:friend_requests') {
        const data = payload as { incoming?: FriendRequestItem[] };
        setFriendRequests(data.incoming || []);
      } else if (event === 'social:friend_request_sent') {
        const r = payload as { targetNickname: string };
        showToast(`已向 ${r.targetNickname} 发送好友申请`);
      } else if (event === 'social:friend_request_received') {
        const r = payload as FriendRequestItem;
        setFriendRequests((prev) => [r, ...prev.filter((x) => x.id !== r.id)]);
        soundEngine.playMyTurnChime();
        showToast(`👥 收到 ${r.fromNickname} 的好友申请！`);
      } else if (event === 'social:friend_accepted') {
        const r = payload as { nickname: string };
        showToast(`🎉 你与 ${r.nickname} 已成为好友！`);
      } else if (event === 'social:friend_rejected') {
        const r = payload as { nickname: string };
        showToast(`${r.nickname} 拒绝了你的好友申请`);
      } else if (event === 'social:gift_sent') {
        const g = payload as { targetNickname: string; amount: number; newCoins: number; offline?: boolean };
        setUser((prev) => (prev ? { ...prev, coins: g.newCoins } : prev));
        showToast(
          g.offline
            ? `已向离线好友 ${g.targetNickname} 赠送 ${g.amount.toLocaleString()} 金币（对方上线即收到通知）！`
            : `已成功向好友 ${g.targetNickname} 赠送 ${g.amount.toLocaleString()} 金币！`
        );
      } else if (event === 'social:gift_received') {
        const g = payload as { fromNickname: string; amount: number; newCoins: number; offlineDelivered?: boolean };
        setUser((prev) => (prev ? { ...prev, coins: g.newCoins } : prev));
        soundEngine.playMyTurnChime();
        showToast(
          g.offlineDelivered
            ? `🎁 离线期间收到好友 ${g.fromNickname} 赠送的 ${g.amount.toLocaleString()} 金币！`
            : `🎁 收到好友 ${g.fromNickname} 赠送的 ${g.amount.toLocaleString()} 金币！`
        );
      } else if (event === 'room:invite_received') {
        setPendingInvite(payload as RoomInvitePayload);
      } else if (event === 'room:invite_sent') {
        showToast('邀请已发送，等待对方确认');
      } else if (event === 'room:invite_declined') {
        const nick = (payload as { nickname?: string })?.nickname || '对方';
        showToast(`${nick} 婉拒了你的房间邀请`);
      } else if (event === 'voice:invite') {
        setVoiceInvite(payload as VoiceInvitePayload);
      } else if (event === 'voice:token') {
        const data = payload as { url: string; token: string; roomName: string; mode?: 'audio' | 'video' };
        setVoiceInvite(null);
        voiceClient.connect(data.url, data.token, data.mode === 'video' ? 'video' : 'audio').catch(() => {
          gameSocket.send('voice:leave');
        });
      } else if (event === 'voice:ended') {
        const reason = (payload as { reason?: string })?.reason || '房间语音已结束';
        setVoiceInvite(null);
        voiceClient.disconnect().catch(() => {});
        showToast(reason);
      } else if (event === 'system:announcement') {
        const ann = payload as AnnouncementItem;
        setAnnouncements((prev) => [ann, ...prev.filter((a) => a.id !== ann.id)]);
      } else if (event === 'system:kicked') {
        const reason = (payload as { reason?: string })?.reason || '连接已断开';
        showToast(reason);
        setToken(null);
        setUser(null);
        setRoom(null);
        gameSocket.disconnect();
      } else if (event === 'error') {
        const msg = (payload as { message?: string })?.message || '操作失败';
        showToast(msg);
      }
    });
    return unsub;
  }, []);

  const handleLoggedIn = (u: UserProfile, token: string) => {
    setUser(u);
    gameSocket.connect(token);
    loadAnnouncements(true);
  };

  const handleLogout = () => {
    voiceClient.disconnect().catch(() => {});
    setVoiceInvite(null);
    gameSocket.disconnect();
    setToken(null);
    setUser(null);
    setRoom(null);
    setEspoirRoom(null);
    setBraveRoom(null);
    setDiceRoom(null);
    setScreen('lobby');
  };

  const handleMarkRead = (id: string) => {
    setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, isRead: true } : a)));
    if (!id.startsWith('live-')) {
      apiFetch(`/api/player/announcements/${id}/read`, { method: 'POST' }).catch(() => {});
    }
  };

  if (booting) {
    return (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fde047', fontWeight: 900 }}>
        正在进入绝命雀局…
      </div>
    );
  }

  return (
    <>
      <OrientationGuard />

      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 42,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 95,
            background: 'rgba(136,19,55,0.95)',
            border: '1.5px solid #fbbf24',
            color: '#fef08a',
            padding: '7px 18px',
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          {toast}
        </div>
      )}

      {user && <AnnouncementBar announcements={announcements} compact={Boolean(room && room.status === 'playing')} />}

      {pendingInvite && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 94,
            background: 'rgba(5,6,12,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="kaiji-panel" style={{ width: 400, maxWidth: '92vw', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#fde047' }}>
              {pendingInvite.gameType === 'espoir' ? '收到希望之船房邀请' : pendingInvite.gameType === 'brave' ? '收到勇敢者之路邀请' : pendingInvite.gameType === 'dice' ? '收到地下骰子房邀请' : '收到麻将房邀请'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img
                src={(CHARACTER_MAP[pendingInvite.fromCharacterId] || CHARACTER_MAP.kaiji).avatarUrl}
                alt={pendingInvite.fromNickname}
                style={{ width: 46, height: 46, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: '1.5px solid #fbbf24' }}
              />
              <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.55 }}>
                <b style={{ color: '#fef08a' }}>{pendingInvite.fromNickname}</b> 邀请你加入房间 <b style={{ color: '#38bdf8' }}>{pendingInvite.roomCode}</b>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                  {pendingInvite.gameType === 'espoir'
                    ? '希望之船 · 12张限定猜拳（需 ≥ 3,000 金币换 3 颗星）'
                    : pendingInvite.gameType === 'brave'
                      ? '勇敢者之路 · 1~6 人高空走钢梁竞速（支持局内纯语音）'
                    : pendingInvite.gameType === 'dice'
                      ? '地下骰子 · 2~6 人 3D 碗骰对决（支持局内纯语音）'
                    : pendingInvite.rules
                      ? `规则：${pendingInvite.rules.minFan}番起胡 · 底分${pendingInvite.rules.baseBet} · ${pendingInvite.rules.turnTimeoutSec}秒思考`
                      : '国标麻将房间'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                onClick={() => {
                  gameSocket.send('room:invite_response', {
                    gameType: pendingInvite.gameType || 'mahjong',
                    roomCode: pendingInvite.roomCode,
                    accept: true,
                    fromUserId: pendingInvite.fromUserId,
                  });
                  setPendingInvite(null);
                }}
                className="kaiji-btn-primary"
                style={{ flex: 1, padding: '9px 0', fontSize: 14 }}
              >
                同意加入房间
              </button>
              <button
                onClick={() => {
                  gameSocket.send('room:invite_response', {
                    gameType: pendingInvite.gameType || 'mahjong',
                    roomCode: pendingInvite.roomCode,
                    accept: false,
                    fromUserId: pendingInvite.fromUserId,
                  });
                  setPendingInvite(null);
                }}
                className="kaiji-btn-secondary"
                style={{ padding: '9px 18px', fontSize: 13 }}
              >
                拒绝
              </button>
            </div>
          </div>
        </div>
      )}

      {activeGamePrompt && !room && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 92,
            background: 'rgba(5,6,12,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="kaiji-panel" style={{ width: 390, maxWidth: '92vw', padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#fde047' }}>有正在进行的游戏</div>
            <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.65 }}>
              {activeGamePrompt.message || `您有正在进行的麻将对局（房号 ${activeGamePrompt.roomCode}），是否立即进入回到该场游戏？`}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              当前对局未结束前，无法快速开始、创建或加入其他麻将房间。
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                onClick={() => gameSocket.send('room:rejoin_active')}
                className="kaiji-btn-primary"
                style={{ flex: 1, padding: '10px 0', fontSize: 14 }}
              >
                进入游戏（房号 {activeGamePrompt.roomCode}）
              </button>
              <button
                onClick={() => setActiveGamePrompt(null)}
                className="kaiji-btn-secondary"
                style={{ padding: '10px 16px', fontSize: 13 }}
              >
                暂不进入
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Network Disconnected / Reconnecting Floating Banner */}
      {updateVersion && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(5, 7, 12, 0.92)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            className="kaiji-panel"
            style={{
              width: '100%',
              maxWidth: 380,
              padding: '22px 24px',
              textAlign: 'center',
              border: '2px solid #fbbf24',
              boxShadow: '0 20px 60px rgba(0,0,0,0.88), 0 0 28px rgba(251,191,36,0.28)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
              发现新版本
            </div>
            <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.6 }}>
              服务器已更新至最新版本，为保证对局与界面正常，请点击下方按钮立即获取最新页面。
            </div>
            <button
              type="button"
              disabled={updatingApp}
              onClick={handleForceUpdate}
              className="kaiji-btn-primary"
              style={{
                width: '100%',
                padding: '11px 0',
                fontSize: 15,
                fontWeight: 900,
                marginTop: 4,
                opacity: updatingApp ? 0.7 : 1,
              }}
            >
              {updatingApp ? '正在更新…' : '立即更新'}
            </button>
          </div>
        </div>
      )}
      {user && wsDisconnected && (
        <div
          data-testid="ws-reconnecting-banner"
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 190,
            padding: '14px 24px',
            borderRadius: 10,
            background: 'rgba(15, 23, 42, 0.96)',
            border: '2px solid #f59e0b',
            boxShadow: '0 14px 40px rgba(0,0,0,0.85), 0 0 24px rgba(245,158,11,0.4)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            color: '#fef08a',
            fontSize: 15,
            fontWeight: 900,
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              width: 18,
              height: 18,
              borderRadius: '50%',
              border: '3px solid rgba(251,191,36,0.28)',
              borderTopColor: '#fbbf24',
              animation: 'spin 0.8s linear infinite',
              flexShrink: 0,
            }}
          />
          <span>网络已经断开，正在重新尝试连接…</span>
        </div>
      )}

      {!user ? (
        <LoginPage onLoggedIn={handleLoggedIn} lowPower={lowPower} />
      ) : room ? (
        room.status === 'waiting' ? (
          <RoomPrepPage
            room={room}
            lowPower={lowPower}
            friends={friends}
            onRequestFriends={() => gameSocket.send('social:friends_list')}
            onInviteUser={(targetUserId: string) => gameSocket.send('room:invite', { targetUserId })}
            onGiftCoins={(targetUserId: string, amount: number) => gameSocket.send('social:gift_coins', { targetUserId, amount })}
            onLeave={() => gameSocket.send('room:leave')}
            onAddOrUpdateBot={(seatIndex: number, difficulty: AiDifficulty, llmBotId?: string) =>
              gameSocket.send('room:add_bot', { seatIndex, difficulty, llmBotId })
            }
            onRemoveSeat={(seatIndex: number) => gameSocket.send('room:remove_seat', { seatIndex })}
            onUpdateRules={(rules: Partial<RoomRules>) => gameSocket.send('room:update_rules', { rules })}
            onStartGame={() => gameSocket.send('room:start')}
          />
        ) : (
          <GameTablePage
            user={user}
            room={room}
            activeVfx={activeVfx}
            chatBubbles={chatBubbles}
            soundOn={soundOn}
            lowPower={lowPower}
            onToggleSound={() => {
              soundEngine.setEnabled(!soundOn);
              setSoundOn(!soundOn);
            }}
            onDiscard={(tile: TileCode) => gameSocket.send('game:discard', { tile })}
            onDeclareTing={(tile: TileCode) => gameSocket.send('game:declare_ting', { tile })}
            onSelfAction={(actionType, tile) => gameSocket.send('game:self_action', { actionType, tile })}
            onClaim={(actionType: ClaimActionType, tiles?: TileCode[]) =>
              gameSocket.send('game:claim', { actionType, tiles })
            }
            onReadyNext={() => gameSocket.send('game:ready_next')}
            onSetReady={(ready: boolean) => gameSocket.send('game:set_ready', { ready })}
            onToggleAutoManage={(enabled: boolean) => gameSocket.send('game:auto_manage', { enabled })}
            onSendChat={(text: string, phraseIndex?: number) => gameSocket.send('game:chat', { text, phraseIndex })}
            voiceConnected={voiceConnected}
            voiceMode={voiceMode}
            voiceMicOn={voiceMicOn}
            voiceCameraOn={voiceCameraOn}
            voiceSpeakerOn={voiceSpeakerOn}
            videoUserIds={videoUserIds}
            voiceInvite={voiceInvite}
            onStartVoice={(mode: 'audio' | 'video') => gameSocket.send('voice:start', { mode })}
            onJoinVoice={() => {
              setVoiceInvite(null);
              gameSocket.send('voice:join');
            }}
            onDeclineVoice={() => {
              setVoiceInvite(null);
              gameSocket.send('voice:decline');
            }}
            onLeaveVoice={() => {
              voiceClient.disconnect().catch(() => {});
              gameSocket.send('voice:leave');
            }}
            onEndVoice={() => {
              voiceClient.disconnect().catch(() => {});
              gameSocket.send('voice:end');
            }}
            onToggleVoiceMic={() => {
              voiceClient.setMicEnabled(!voiceMicOn);
            }}
            onToggleVoiceCamera={() => {
              voiceClient.setCameraEnabled(!voiceCameraOn);
            }}
            onToggleVoiceSpeaker={() => {
              voiceClient.setSpeakerEnabled(!voiceSpeakerOn);
            }}
            onMinimize={() => gameSocket.send('room:minimize')}
            onLeave={() => {
              voiceClient.disconnect().catch(() => {});
              gameSocket.send('room:leave');
            }}
            onCheatConfigUpdated={(cfg) => {
              setUser((prev) => (prev ? { ...prev, cheatConfig: cfg } : prev));
              gameSocket.send('room:sync_cheat');
            }}
          />
        )
      ) : screen === 'stats' ? (
        <StatsLeaderboardPage user={user} lowPower={lowPower} onBack={() => setScreen('lobby')} />
      ) : screen === 'encyclopedia' ? (
        <FanEncyclopediaPage user={user} lowPower={lowPower} onBack={() => setScreen('lobby')} />
      ) : screen === 'shop' ? (
        <CharacterShopPage
          user={user}
          lowPower={lowPower}
          onUserUpdated={setUser}
          onBack={() => setScreen('lobby')}
        />
      ) : screen === 'pachinko' ? (
        <PachinkoPage
          user={user}
          lowPower={lowPower}
          onUserUpdated={setUser}
          onBack={() => setScreen('lobby')}
        />
      ) : screen === 'brave' ? (
        <BraveRoadPage
          user={user}
          room={braveRoom}
          friends={friends}
          onRequestFriends={() => gameSocket.send('social:friends_list')}
          onCreateRoom={() => gameSocket.send('brave:create')}
          onJoinRoom={(roomCode) => gameSocket.send('brave:join', { roomCode })}
          onSetTier={(tier: BraveTierKey) => gameSocket.send('brave:set_tier', { tier })}
          onStartGame={() => gameSocket.send('brave:start')}
          onSetReady={(ready: boolean) => gameSocket.send('brave:set_ready', { ready })}
          onClickAction={(pl) => gameSocket.send('brave:click', pl)}
          onWindIdle={() => gameSocket.send('brave:wind_idle')}
          onReturnWaiting={() => gameSocket.send('brave:return_waiting')}
          onLeaveRoom={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('brave:leave');
          }}
          onInviteUser={(targetUserId: string) => gameSocket.send('brave:invite', { targetUserId })}
          onBackToLobby={() => {
            voiceClient.disconnect().catch(() => {});
            setBraveRoom(null);
            setScreen('lobby');
          }}
          voiceConnected={voiceConnected}
          voiceMicOn={voiceMicOn}
          voiceSpeakerOn={voiceSpeakerOn}
          voiceInvite={voiceInvite}
          onStartVoice={() => gameSocket.send('voice:start', { mode: 'audio' })}
          onJoinVoice={() => {
            setVoiceInvite(null);
            gameSocket.send('voice:join');
          }}
          onDeclineVoice={() => {
            setVoiceInvite(null);
            gameSocket.send('voice:decline');
          }}
          onLeaveVoice={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('voice:leave');
          }}
          onEndVoice={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('voice:end');
          }}
          onToggleVoiceMic={() => voiceClient.setMicEnabled(!voiceMicOn)}
          onToggleVoiceSpeaker={() => voiceClient.setSpeakerEnabled(!voiceSpeakerOn)}
        />
      ) : screen === 'dice' ? (
        <UndergroundDicePage
          user={user}
          room={diceRoom}
          friends={friends}
          onRequestFriends={() => gameSocket.send('social:friends_list')}
          onCreateRoom={() => gameSocket.send('dice:create')}
          onJoinRoom={(roomCode) => gameSocket.send('dice:join', { roomCode })}
          onAddBot={() => gameSocket.send('dice:add_bot')}
          onRemoveBot={(botUserId?: string) => gameSocket.send('dice:remove_bot', { botUserId })}
          onSetMaxBet={(maxBet: number) => gameSocket.send('dice:set_max_bet', { maxBet })}
          onStartGame={() => gameSocket.send('dice:start')}
          onSetReady={(ready: boolean) => gameSocket.send('dice:set_ready', { ready })}
          onDealerRespond={(accept: boolean) => gameSocket.send('dice:dealer_respond', { accept })}
          onPlaceBet={(amount: number) => gameSocket.send('dice:bet', { amount })}
          onRoll={(releaseAngleDeg: number, chargePower: number) =>
            gameSocket.send('dice:roll', { releaseAngleDeg, chargePower })
          }
          onNextRound={() => gameSocket.send('dice:next_round')}
          onLeaveRoom={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('dice:leave');
          }}
          onInviteUser={(targetUserId: string) => gameSocket.send('dice:invite', { targetUserId })}
          onBackToLobby={() => {
            voiceClient.disconnect().catch(() => {});
            setDiceRoom(null);
            setScreen('lobby');
          }}
          voiceConnected={voiceConnected}
          voiceMicOn={voiceMicOn}
          voiceSpeakerOn={voiceSpeakerOn}
          voiceInvite={voiceInvite}
          onStartVoice={() => gameSocket.send('voice:start', { mode: 'audio' })}
          onJoinVoice={() => {
            setVoiceInvite(null);
            gameSocket.send('voice:join');
          }}
          onDeclineVoice={() => {
            setVoiceInvite(null);
            gameSocket.send('voice:decline');
          }}
          onLeaveVoice={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('voice:leave');
          }}
          onEndVoice={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('voice:end');
          }}
          onToggleVoiceMic={() => voiceClient.setMicEnabled(!voiceMicOn)}
          onToggleVoiceSpeaker={() => voiceClient.setSpeakerEnabled(!voiceSpeakerOn)}
        />
      ) : screen === 'espoir' ? (
        <EspoirPage
          user={user}
          room={espoirRoom}
          onCreateRoom={() => gameSocket.send('espoir:create')}
          onJoinRoom={(roomCode) => gameSocket.send('espoir:join', { roomCode })}
          onAddBot={() => gameSocket.send('espoir:add_bot')}
          onRemoveBot={() => gameSocket.send('espoir:remove_bot')}
          onStartGame={() => gameSocket.send('espoir:start')}
          onPlaceCard={(card: RpsCard) => gameSocket.send('espoir:place_card', { card })}
          onCheck={() => gameSocket.send('espoir:check')}
          onLeave={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('espoir:leave');
          }}
          friends={friends}
          onRequestFriends={() => gameSocket.send('social:friends_list')}
          onInviteUser={(targetUserId: string) => gameSocket.send('espoir:invite', { targetUserId })}
          voiceConnected={voiceConnected}
          voiceMode={voiceMode}
          voiceMicOn={voiceMicOn}
          voiceCameraOn={voiceCameraOn}
          voiceSpeakerOn={voiceSpeakerOn}
          videoUserIds={videoUserIds}
          voiceInvite={voiceInvite}
          onStartVoice={(mode: 'audio' | 'video') => gameSocket.send('voice:start', { mode })}
          onJoinVoice={() => {
            setVoiceInvite(null);
            gameSocket.send('voice:join');
          }}
          onDeclineVoice={() => {
            setVoiceInvite(null);
            gameSocket.send('voice:decline');
          }}
          onLeaveVoice={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('voice:leave');
          }}
          onEndVoice={() => {
            voiceClient.disconnect().catch(() => {});
            gameSocket.send('voice:end');
          }}
          onToggleVoiceMic={() => voiceClient.setMicEnabled(!voiceMicOn)}
          onToggleVoiceCamera={() => voiceClient.setCameraEnabled(!voiceCameraOn)}
          onToggleVoiceSpeaker={() => voiceClient.setSpeakerEnabled(!voiceSpeakerOn)}
          onBackToLobby={() => {
            voiceClient.disconnect().catch(() => {});
            setEspoirRoom(null);
            setScreen('lobby');
          }}
        />
      ) : (
        <LobbyPage
          user={user}
          announcements={announcements}
          soundOn={soundOn}
          lowPower={lowPower}
          onToggleSound={() => {
            soundEngine.setEnabled(!soundOn);
            setSoundOn(!soundOn);
          }}
          onToggleLowPower={() => setLowPower((v) => !v)}
          onCheckin={async () => {
            const res = await apiFetch<{ user: UserProfile }>('/api/auth/checkin', { method: 'POST' });
            setUser(res.user);
          }}
          onOpenAnnouncements={() => setAnnModalMode('center')}
          onQuickMatch={() => gameSocket.send('room:quick_match', { difficulty: 'intermediate' })}
          onCreateRoom={() => gameSocket.send('room:create', {})}
          onJoinRoom={(roomCode) => gameSocket.send('room:join', { roomCode })}
          onNavigate={setScreen}
          onlineUsers={onlineUsers}
          friends={friends}
          friendRequests={friendRequests}
          onRequestOnlineUsers={() => {
            gameSocket.send('social:online_users');
            gameSocket.send('social:friends_list');
            gameSocket.send('social:friend_requests');
          }}
          onSendFriendRequest={(targetUserId: string) => gameSocket.send('social:friend_request', { targetUserId })}
          onRespondFriendRequest={(requestId: string, accept: boolean) => gameSocket.send('social:friend_respond', { requestId, accept })}
          onRemoveFriend={(friendUserId: string) => gameSocket.send('social:friend_remove', { friendUserId })}
          onGiftCoins={(targetUserId: string, amount: number) => gameSocket.send('social:gift_coins', { targetUserId, amount })}
          onLogout={handleLogout}
          onCheatConfigUpdated={(cfg) => {
            setUser((prev) => (prev ? { ...prev, cheatConfig: cfg } : prev));
          }}
        />
      )}

      {/* Announcement Popup (only when NOT actively mid-playing) or Center */}
      {user && annModalMode && !(annModalMode === 'popup' && room?.status === 'playing') && (
        <AnnouncementModal
          mode={annModalMode}
          announcements={
            annModalMode === 'popup'
              ? announcements.filter((a) => a.displayTypes.includes('popup') && !a.isRead)
              : announcements
          }
          onClose={() => setAnnModalMode(null)}
          onMarkRead={handleMarkRead}
        />
      )}
    </>
  );
};
