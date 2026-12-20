import React, { useEffect, useState } from 'react';
import {
  CHARACTER_MAP,
  EspoirRoomSnapshot,
  FriendSummary,
  RpsCard,
  UserProfile,
  VoiceInvitePayload,
} from '@guobiao/shared';
import { soundEngine } from '../audio/soundEngine';
import { voiceClient } from '../audio/voiceClient';
import { useIsTablet } from '../hooks/useIsTablet';
import { ConfirmModal } from '../components/ConfirmModal';
import { PlayerProfileModal } from '../components/PlayerProfileModal';
import { ArrowLeft, Bot, CheckCircle2, Coins, Copy, Mic, MicOff, PhoneCall, PhoneOff, Play, RefreshCw, ShieldAlert, Star, UserPlus, Video, VideoOff, Volume2, VolumeX, X } from 'lucide-react';

interface EspoirPageProps {
  user: UserProfile;
  room: EspoirRoomSnapshot | null;
  onCreateRoom: () => void;
  onJoinRoom: (roomCode: string) => void;
  onAddBot: () => void;
  onRemoveBot: () => void;
  onStartGame: () => void;
  onPlaceCard: (card: RpsCard) => void;
  onCheck: () => void;
  onLeave: () => void;
  friends: FriendSummary[];
  onRequestFriends: () => void;
  onInviteUser: (targetUserId: string) => void;
  voiceConnected: boolean;
  voiceMode: 'audio' | 'video';
  voiceMicOn: boolean;
  voiceCameraOn: boolean;
  voiceSpeakerOn: boolean;
  videoUserIds: string[];
  voiceInvite: VoiceInvitePayload | null;
  onStartVoice: (mode: 'audio' | 'video') => void;
  onJoinVoice: () => void;
  onDeclineVoice: () => void;
  onLeaveVoice: () => void;
  onEndVoice: () => void;
  onToggleVoiceMic: () => void;
  onToggleVoiceCamera: () => void;
  onToggleVoiceSpeaker: () => void;
  onBackToLobby: () => void;
}

const CARD_META: Record<RpsCard, { label: string; code: string; img: string; color: string }> = {
  rock: { label: '石头', code: 'G', img: '/assets/rps_rock.jpg', color: '#f472b6' },
  scissors: { label: '剪刀', code: 'C', img: '/assets/rps_scissors.jpg', color: '#fde047' },
  paper: { label: '布', code: 'P', img: '/assets/rps_paper.jpg', color: '#38bdf8' },
};

const EspoirAvatarVideo: React.FC<{ userId: string; isSelf: boolean }> = React.memo(({ userId, isSelf }) => {
  const ref = React.useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    voiceClient.attachVideoElement(userId, el);
    return () => voiceClient.detachVideoElement(userId, el);
  }, [userId]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={isSelf}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        display: 'block',
        transform: isSelf ? 'scaleX(-1)' : undefined,
      }}
    />
  );
});

export const EspoirPage: React.FC<EspoirPageProps> = ({
  user,
  room,
  onCreateRoom,
  onJoinRoom,
  onAddBot,
  onRemoveBot,
  onStartGame,
  onPlaceCard,
  onCheck,
  onLeave,
  friends,
  onRequestFriends,
  onInviteUser,
  voiceConnected,
  voiceMode,
  voiceMicOn,
  voiceCameraOn,
  voiceSpeakerOn,
  videoUserIds,
  voiceInvite,
  onStartVoice,
  onJoinVoice,
  onDeclineVoice,
  onLeaveVoice,
  onEndVoice,
  onToggleVoiceMic,
  onToggleVoiceCamera,
  onToggleVoiceSpeaker,
  onBackToLobby,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const isTablet = useIsTablet();
  const [forfeitConfirmOpen, setForfeitConfirmOpen] = useState(false);
  const [endVoiceConfirmOpen, setEndVoiceConfirmOpen] = useState(false);
  const [voiceModePickerOpen, setVoiceModePickerOpen] = useState(false);
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);

  // Card-flip sound on reveal start (2s flip phase)
  useEffect(() => {
    if (room?.status === 'revealing' && !room.lastRoundResult) {
      soundEngine.playCardFlip();
    }
  }, [room?.status, room?.roundNumber, Boolean(room?.lastRoundResult)]);

  // Judgment fanfare when round result appears (after 2s flip)
  useEffect(() => {
    if (room?.status === 'revealing' && room.lastRoundResult) {
      const outcome =
        room.lastRoundResult.winnerSeat === null
          ? 'draw'
          : room.lastRoundResult.winnerSeat === room.mySeat
            ? 'win'
            : 'lose';
      soundEngine.playEspoirResult(outcome);
    }
  }, [room?.status, room?.lastRoundResult?.round]);

  const copyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderStars = (count: number) => (
    <div style={{ display: 'flex', gap: 3, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: Math.max(0, count) }).map((_, i) => (
        <Star key={i} size={15} fill="#fde047" color="#f59e0b" />
      ))}
      {count === 0 && <span style={{ fontSize: 11, color: '#ef4444', fontWeight: 900 }}>0 星</span>}
    </div>
  );

  const renderCountsRow = (counts: { rock: number; scissors: number; paper: number }, highlightSelf = false) => (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-around',
        gap: 4,
        marginTop: 6,
        padding: '4px 6px',
        borderRadius: 5,
        background: highlightSelf ? 'rgba(251,191,36,0.12)' : 'rgba(15,23,42,0.85)',
        border: '1px solid rgba(251,191,36,0.35)',
        fontSize: 11,
        fontWeight: 800,
      }}
    >
      <span style={{ color: '#f472b6' }}>石×{counts.rock}</span>
      <span style={{ color: '#fde047' }}>剪×{counts.scissors}</span>
      <span style={{ color: '#38bdf8' }}>布×{counts.paper}</span>
    </div>
  );

  // ==================== 1. Entry / Room Prep Screen ====================
  if (!room || room.status === 'waiting') {
    const isHost = room ? room.mySeat === room.hostSeat : false;
    const bothReady = Boolean(room?.players[0] && room?.players[1]);

    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
          overflow: 'hidden',
          backgroundImage: 'url(/assets/bg_espoir_hall.jpg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          display: 'flex',
          flexDirection: 'column',
          padding: '32px max(22px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(22px, env(safe-area-inset-left))',
          gap: 12,
        }}
      >
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(6, 7, 12, 0.42)', pointerEvents: 'none' }} />

        {/* Top Bar */}
        <div style={{ position: 'relative', zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button
            onClick={() => {
              if (room) onLeave();
              onBackToLobby();
            }}
            className="kaiji-btn-secondary"
            style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <ArrowLeft size={15} /> 返回大厅
          </button>

          <div className="kaiji-panel" style={{ padding: '5px 20px', fontWeight: 900, fontSize: 17, color: '#fde047', letterSpacing: 2 }}>
            希望之船 · 限定猜拳
          </div>

          <div className="kaiji-panel" style={{ padding: '5px 12px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 900, color: '#fde047' }}>
            <Coins size={15} /> {user.coins.toLocaleString()}
          </div>
        </div>

        {/* Center Create / Waiting & Join Panels (centered between the 2 Men-in-Black!) */}
        <div style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '0 10%' }}>
          {/* Left Panel: Create Room OR Waiting Seats */}
          <div className="kaiji-panel" style={{ flex: 1.15, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!room ? (
              <>
                <div style={{ fontSize: 17, fontWeight: 900, color: '#fde047' }}>创建希望之船房间</div>
                <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.6 }}>
                  邀请 1 位好友登船进行 12 张牌限定猜拳对决。开局自动扣除双方各 3,000 金币兑换 3 颗星。
                </div>
                <button
                  onClick={onCreateRoom}
                  className="kaiji-btn-primary"
                  style={{ padding: '12px 0', fontSize: 15, marginTop: 6 }}
                >
                  创建双人房间（需 ≥ 3,000 金币）
                </button>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 900, fontSize: 16, color: '#fde047' }}>房号 {room.roomCode}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => {
                        setInviteOpen(true);
                        onRequestFriends();
                      }}
                      className="kaiji-btn-primary"
                      style={{ padding: '4px 10px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
                    >
                      <UserPlus size={12} /> 邀请好友
                    </button>
                    <button
                      onClick={() => copyCode(room.roomCode)}
                      className="kaiji-btn-secondary"
                      style={{ padding: '4px 10px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
                    >
                      <Copy size={12} /> {copied ? '已复制' : '复制房号'}
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {[0, 1].map((idx) => {
                    const p = room.players[idx as 0 | 1];
                    const cdef = p ? CHARACTER_MAP[p.characterId] || CHARACTER_MAP.kaiji : null;
                    return (
                      <div
                        key={idx}
                        style={{
                          padding: 10,
                          borderRadius: 6,
                          background: 'rgba(15,23,42,0.85)',
                          border: p ? '1.5px solid #fbbf24' : '1.5px dashed rgba(148,163,184,0.45)',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 6,
                          minHeight: 132,
                          justifyContent: 'center',
                        }}
                      >
                        {p && cdef ? (
                          <>
                            {renderStars(3)}
                            <img
                              src={cdef.avatarUrl}
                              alt={cdef.name}
                              title={!p.isBot ? '点击查看玩家战绩' : undefined}
                              onClick={!p.isBot ? () => setProfileUserId(p.userId) : undefined}
                              style={{ width: 54, height: 54, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1.5px solid ${cdef.accentColor}`, cursor: !p.isBot ? 'pointer' : undefined }}
                            />
                            <div style={{ fontWeight: 900, fontSize: 13, color: '#fff' }}>
                              {p.nickname} {idx === room.hostSeat ? '(房主)' : ''}
                            </div>
                            <div style={{ fontSize: 11, color: '#fbbf24' }}>{p.coins.toLocaleString()} 金币</div>
                            {isHost && p.isBot && (
                              <button
                                onClick={onRemoveBot}
                                className="kaiji-btn-secondary"
                                style={{ padding: '3px 8px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 3, color: '#fca5a5' }}
                              >
                                <X size={12} /> 移除 AI
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <div style={{ fontSize: 26, color: '#64748b', fontWeight: 900 }}>?</div>
                            <div style={{ fontSize: 11, color: '#94a3b8' }}>等待对手登船…</div>
                            {isHost && (
                              <button
                                onClick={onAddBot}
                                className="kaiji-btn-primary"
                                style={{ padding: '5px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}
                              >
                                <Bot size={14} /> 加入 AI 对手
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isHost ? (
                  <button
                    disabled={!bothReady}
                    onClick={onStartGame}
                    className="kaiji-btn-primary"
                    style={{ padding: '10px 0', fontSize: 15, opacity: bothReady ? 1 : 0.5, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                  >
                    <Play size={16} /> {bothReady ? '开始对决（各扣3,000金币换3星）' : '等待第 2 位玩家加入'}
                  </button>
                ) : (
                  <div style={{ textAlign: 'center', fontSize: 12, color: '#fde047' }}>已入座，等待房主开始对决…</div>
                )}
              </>
            )}
          </div>

          {/* Right Panel: Join by Code + Rules */}
          <div className="kaiji-panel" style={{ flex: 0.95, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 15, fontWeight: 900, color: '#fde047' }}>输入 6 位房号加入</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="例如 520813"
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  background: '#0f172a',
                  border: '1px solid #fbbf24',
                  borderRadius: 5,
                  color: '#fff',
                  fontSize: 16,
                  letterSpacing: 3,
                  textAlign: 'center',
                }}
              />
              <button
                onClick={() => {
                  if (joinCode.length === 6) onJoinRoom(joinCode);
                }}
                className="kaiji-btn-primary"
                style={{ padding: '0 16px', fontSize: 13 }}
              >
                登船
              </button>
            </div>

            <div style={{ borderTop: '1px solid rgba(251,191,36,0.25)', paddingTop: 10, fontSize: 12, color: '#e2e8f0', lineHeight: 1.7 }}>
              <div style={{ fontWeight: 900, color: '#fde047', marginBottom: 4 }}>希望之船铁律：</div>
              <div>★ 开局自动扣除双方各 <strong>3,000 金币</strong> 兑换 <strong>3 颗星</strong></div>
              <div>★ 每人 <strong>12 张牌</strong>（4 石头 / 4 剪刀 / 4 布）</div>
              <div>★ 出牌后可自由换牌，点 <strong>CHECK</strong> 锁定后不可更换</div>
              <div>★ 结算按 <strong>每星 900 金币</strong> 折算回账户</div>
              <div style={{ color: '#fca5a5' }}>⚠ 中途强退或掉线直接判负，全部星星归留场方</div>
            </div>
          </div>
        </div>

        {/* Espoir Online Friends Invite Modal */}
        {inviteOpen && room && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 85,
              background: 'rgba(5,6,12,0.82)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div className="kaiji-panel" style={{ width: 440, maxWidth: '94vw', maxHeight: '84vh', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 8 }}>
                <div style={{ fontSize: 15, fontWeight: 900, color: '#fde047', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <UserPlus size={15} />
                  <span>邀请在线好友加入希望之船（房号 {room.roomCode}）</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    onClick={onRequestFriends}
                    className="kaiji-btn-secondary"
                    style={{ padding: '4px 8px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    <RefreshCw size={12} /> 刷新
                  </button>
                  <button
                    onClick={() => setInviteOpen(false)}
                    style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', padding: 4 }}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 110, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {friends.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: '24px 0' }}>
                    暂无好友，请先返回大厅在「在线玩家」中添加好友；也可添加 AI 对手。
                  </div>
                ) : (
                  friends.map((u) => {
                    const uc = CHARACTER_MAP[u.characterId] || CHARACTER_MAP.kaiji;
                    const canInvite = u.status !== 'offline' && u.status !== 'in_game';
                    const sent = invitedIds.has(u.userId);
                    const statusLabel = u.status === 'offline' ? '离线' : u.status === 'idle' ? '在线空闲' : u.status === 'in_room' ? '房间中' : '游戏中';
                    const statusColor = u.status === 'offline' ? '#94a3b8' : u.status === 'idle' ? '#4ade80' : u.status === 'in_room' ? '#fbbf24' : '#f87171';
                    return (
                      <div
                        key={u.userId}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '8px 10px',
                          borderRadius: 6,
                          background: 'rgba(15,23,42,0.82)',
                          border: '1px solid rgba(251,191,36,0.22)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <img
                            src={uc.avatarUrl}
                            alt={uc.name}
                            style={{ width: 36, height: 36, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1.5px solid ${uc.accentColor}` }}
                          />
                          <div>
                            <div style={{ fontWeight: 900, fontSize: 13, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{u.nickname}</span>
                              <span style={{ fontSize: 10, color: statusColor, border: `1px solid ${statusColor}`, borderRadius: 4, padding: '0 4px' }}>
                                {statusLabel}
                              </span>
                            </div>
                            <div style={{ fontSize: 11, color: '#fbbf24' }}>金币 {u.coins.toLocaleString()}</div>
                          </div>
                        </div>
                        <button
                          disabled={!canInvite || sent}
                          onClick={() => {
                            onInviteUser(u.userId);
                            setInvitedIds((prev) => new Set(prev).add(u.userId));
                          }}
                          className={canInvite && !sent ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                          style={{ padding: '5px 12px', fontSize: 12, opacity: canInvite && !sent ? 1 : 0.55 }}
                        >
                          {u.status === 'offline' ? '离线' : !canInvite ? '游戏中' : sent ? '已邀请' : '邀请'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== 2. Duel Arena (Playing / Revealing / Finished) ====================
  const mySeat = room.mySeat as 0 | 1;
  const oppSeat = (mySeat === 0 ? 1 : 0) as 0 | 1;
  const me = room.players[mySeat]!;
  const opp = room.players[oppSeat]!;
  const myChar = CHARACTER_MAP[me.characterId] || CHARACTER_MAP.kaiji;
  const oppChar = CHARACTER_MAP[opp.characterId] || CHARACTER_MAP.endou;
  const isRevealing = room.status === 'revealing' || room.status === 'finished';

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        backgroundImage: 'url(/assets/bg_espoir_hall.jpg)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '30px max(20px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left))',
        gap: 8,
      }}
    >
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(6, 7, 12, 0.35)', pointerEvents: 'none' }} />

      {/* Custom Kaiji-styled Forfeit Confirmation Modal */}
      {forfeitConfirmOpen && (
        <div
          data-testid="espoir-forfeit-modal"
          onClick={() => setForfeitConfirmOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            background: 'rgba(2, 6, 12, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="kaiji-panel"
            style={{
              width: 380,
              maxWidth: '92vw',
              padding: '20px 22px',
              border: '2px solid #f43f5e',
              boxShadow: '0 18px 48px rgba(0,0,0,0.9), 0 0 24px rgba(244,63,94,0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 900, color: '#fde047', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <ShieldAlert size={20} color="#f43f5e" />
              <span>确认强制退出？</span>
            </div>
            <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.6 }}>
              中途强制退出将把你的<b style={{ color: '#fda4af' }}>全部星星判给对手</b>并直接结算，确定要退出吗？
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                className="kaiji-btn-secondary"
                style={{ flex: 1, padding: '9px 0', fontSize: 13 }}
                onClick={() => setForfeitConfirmOpen(false)}
              >
                继续对决
              </button>
              <button
                className="kaiji-btn-primary"
                style={{ flex: 1, padding: '9px 0', fontSize: 13, background: 'linear-gradient(135deg, #be123c, #dc2626)', borderColor: '#fda4af' }}
                onClick={() => {
                  setForfeitConfirmOpen(false);
                  onLeave();
                  onBackToLobby();
                }}
              >
                确定强退
              </button>
            </div>
          </div>
        </div>
      )}

      {endVoiceConfirmOpen && (
        <ConfirmModal
          title="结束全房语音？"
          message="你是本次语音发起人，确认后将结束当前希望之船房间的语音通话。"
          confirmLabel="结束全房语音"
          danger
          onCancel={() => setEndVoiceConfirmOpen(false)}
          onConfirm={() => {
            setEndVoiceConfirmOpen(false);
            onEndVoice();
          }}
        />
      )}

      {/* Top Row: Back/Forfeit + Electronic LED Scoreboard (Total Remaining Cards) + Round Info */}
      <div style={{ position: 'relative', zIndex: 60, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <button
          onClick={() => {
            if (room.status !== 'finished') {
              setForfeitConfirmOpen(true);
              return;
            }
            onLeave();
            onBackToLobby();
          }}
          className="kaiji-btn-secondary"
          style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
        >
          <ArrowLeft size={15} /> {room.status === 'finished' ? '返回大厅' : '强退(全星判负)'}
        </button>

        {/* Iconic Espoir Top-Center LED Electronic Scoreboard */}
        <div
          className="kaiji-panel"
          style={{
            padding: '6px 22px',
            background: 'linear-gradient(180deg, #111827, #030712)',
            border: '2px solid #fbbf24',
            textAlign: 'center',
            boxShadow: '0 6px 26px rgba(0,0,0,0.85)',
          }}
        >
          <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800, letterSpacing: 2 }}>
            希望之船 · 剩余总牌数（第 {room.roundNumber} / 12 轮）
          </div>
          <div style={{ display: 'flex', gap: 22, justifyContent: 'center', marginTop: 3, fontFamily: 'monospace' }}>
            <div>
              <span style={{ fontSize: 11, color: '#f472b6' }}>石头(G) </span>
              <span style={{ fontSize: 22, fontWeight: 900, color: '#f472b6' }}>
                {String(room.totalRemainingBoard.rock).padStart(2, '0')}
              </span>
            </div>
            <div>
              <span style={{ fontSize: 11, color: '#fde047' }}>剪刀(C) </span>
              <span style={{ fontSize: 22, fontWeight: 900, color: '#fde047' }}>
                {String(room.totalRemainingBoard.scissors).padStart(2, '0')}
              </span>
            </div>
            <div>
              <span style={{ fontSize: 11, color: '#38bdf8' }}>布(P) </span>
              <span style={{ fontSize: 22, fontWeight: 900, color: '#38bdf8' }}>
                {String(room.totalRemainingBoard.paper).padStart(2, '0')}
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <div className="kaiji-panel" style={{ padding: '5px 12px', fontSize: 11, color: '#fde047', textAlign: 'right' }}>
            <div style={{ fontWeight: 900 }}>房号 {room.roomCode}</div>
            <div style={{ color: '#cbd5e1' }}>每星 = 900 金币</div>
          </div>
      {/* Top-Right Espoir Voice Controls (LiveKit SFU — hidden when unconfigured) */}
      <div style={{ position: 'relative', zIndex: 25, display: 'flex', gap: 6, alignItems: 'center' }}>
        {room.voiceEnabled && (() => {
          const vs = room.voiceSession;
          const inVoice = Boolean(voiceConnected || (vs?.active && vs.participantIds.includes(user.id)));
          const isVoiceHost = Boolean(vs?.active && vs.hostUserId === user.id);
          if (!vs?.active) {
            return (
              <div style={{ position: 'relative' }}>
                <button onClick={() => setVoiceModePickerOpen((v) => !v)} className="kaiji-btn-secondary" style={{ padding: '5px 8px', display: 'flex', alignItems: 'center', gap: 3 }} title="发起语音或视频通话">
                  <PhoneCall size={14} color="#4ade80" />
                </button>
                {voiceModePickerOpen && (
                  <div className="kaiji-panel" style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 100, padding: 6, display: 'flex', flexDirection: 'column', gap: 5, whiteSpace: 'nowrap', border: '1.5px solid #4ade80' }}>
                    <button onClick={() => { setVoiceModePickerOpen(false); onStartVoice('audio'); }} className="kaiji-btn-secondary" style={{ padding: '5px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Mic size={13} color="#4ade80" /> 语音通话
                    </button>
                    <button onClick={() => { setVoiceModePickerOpen(false); onStartVoice('video'); }} className="kaiji-btn-primary" style={{ padding: '5px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Video size={13} color="#fef08a" /> 视频通话
                    </button>
                  </div>
                )}
              </div>
            );
          }
          if (!inVoice) {
            return (
              <button onClick={onJoinVoice} className="kaiji-btn-primary" style={{ padding: '5px 9px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4, background: 'linear-gradient(135deg,#15803d,#22c55e)' }}>
                <PhoneCall size={13} color="#fff" /> 入麦({vs.participantIds.length})
              </button>
            );
          }
          return (
            <>
              <button onClick={onToggleVoiceMic} className="kaiji-btn-secondary" style={{ padding: '5px 8px', borderColor: voiceMicOn ? '#4ade80' : '#ef4444' }}>
                {voiceMicOn ? <Mic size={14} color="#4ade80" /> : <MicOff size={14} color="#f87171" />}
              </button>
              {(vs?.mode === 'video' || voiceMode === 'video') && (
                <button onClick={onToggleVoiceCamera} className="kaiji-btn-secondary" style={{ padding: '5px 8px', borderColor: voiceCameraOn ? '#4ade80' : '#ef4444' }} title={voiceCameraOn ? '关闭摄像头' : '开启摄像头'}>
                  {voiceCameraOn ? <Video size={14} color="#4ade80" /> : <VideoOff size={14} color="#f87171" />}
                </button>
              )}
              <button onClick={onToggleVoiceSpeaker} className="kaiji-btn-secondary" style={{ padding: '5px 8px', borderColor: voiceSpeakerOn ? '#38bdf8' : '#ef4444' }}>
                {voiceSpeakerOn ? <Volume2 size={14} color="#38bdf8" /> : <VolumeX size={14} color="#f87171" />}
              </button>
              <button onClick={isVoiceHost ? () => setEndVoiceConfirmOpen(true) : onLeaveVoice} className="kaiji-btn-secondary" style={{ padding: '5px 8px', borderColor: '#f87171' }}>
                <PhoneOff size={14} color="#fca5a5" />
              </button>
            </>
          );
        })()}
        {room.voiceEnabled && voiceInvite && !voiceConnected && !(room.voiceSession?.participantIds.includes(user.id)) && (
          <div className="kaiji-panel" style={{ position: 'absolute', top: '115%', right: 0, padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap', border: '1.5px solid #4ade80' }}>
            <span style={{ fontSize: 12, fontWeight: 800 }}>{voiceInvite.hostNickname} 邀请{voiceInvite.mode === 'video' ? '视频通话' : '语音'}</span>
            <button onClick={onJoinVoice} className="kaiji-btn-primary" style={{ padding: '3px 8px', fontSize: 11 }}>同意</button>
            <button onClick={onDeclineVoice} className="kaiji-btn-secondary" style={{ padding: '3px 8px', fontSize: 11 }}>拒绝</button>
          </div>
        )}
      </div>
        </div>
      </div>

      {/* 3-Column Zero-Overlap Duel Stage: Left Tall Card | Center (VS + Hand) | Right Tall Card */}
      <div
        style={{
          position: 'relative',
          zIndex: 10,
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'stretch',
          justifyContent: 'space-between',
          gap: 'clamp(8px, 1.4vw, 14px)',
          marginTop: 6,
        }}
      >
        {/* Left Player (Me) — Proportional Portrait on iPad, Full-Height on Phone */}
        <div
          className="kaiji-panel"
          style={{
            width: isTablet ? 236 : 'clamp(146px, 18.5vw, 198px)',
            alignSelf: isTablet ? 'center' : 'stretch',
            flexShrink: 0,
            padding: isTablet ? '10px 10px 12px' : '7px 7px 8px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}
        >
          {renderStars(me.stars)}
          <div
            style={{
              width: '100%',
              flex: isTablet ? 'none' : 1,
              height: isTablet ? 292 : undefined,
              minHeight: 0,
              marginTop: isTablet ? 7 : 5,
              borderRadius: 7,
              border: `2px solid ${videoUserIds.includes(me.userId) ? '#4ade80' : myChar.accentColor}`,
              background: `radial-gradient(circle at 50% 62%, ${myChar.themeColor}44, #090d18 80%)`,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
          >
            {videoUserIds.includes(me.userId) ? (
              <EspoirAvatarVideo userId={me.userId} isSelf={true} />
            ) : (
              <img
                onClick={() => setProfileUserId(me.userId)}
                title="点击查看玩家战绩"
                src={myChar.portraitUrl}
                alt={myChar.name}
                style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'bottom center' }}
              />
            )}
          </div>
          <div style={{ fontWeight: 900, fontSize: 13, marginTop: 5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', flexShrink: 0 }}>
            {me.nickname} (我)
          </div>
          <div style={{ height: 21, marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {me.checked ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: '#16a34a', color: '#fff', fontSize: 10.5, fontWeight: 900, padding: '1px 8px', borderRadius: 4 }}>
                <CheckCircle2 size={11} /> 已 CHECK
              </div>
            ) : (
              <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 700 }}>
                {me.myPlacedCard ? '已放牌 · 待锁定' : '等待选牌'}
              </span>
            )}
          </div>
          <div style={{ width: '100%', flexShrink: 0 }}>{renderCountsRow(me.displayedCounts, true)}</div>
        </div>

        {/* Center Column: Top VS Slots + Bottom Hand Cards & CHECK */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          {/* Center Duel Table Card Slots */}
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'clamp(14px, 2.6vw, 26px)' }}>
              {/* My Table Slot */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div
                  className={!me.checked && !me.myPlacedCard ? 'my-turn-glow' : ''}
                  style={{
                    width: isTablet ? 132 : 'clamp(76px, 9.5vw, 108px)',
                    height: isTablet ? 194 : 'clamp(112px, 14.5vw, 160px)',
                    borderRadius: 8,
                    border: '2px solid #fbbf24',
                    background: 'rgba(0,0,0,0.45)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {isRevealing && me.revealedCard ? (
                    <img src={CARD_META[me.revealedCard].img} alt="my-reveal" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : me.myPlacedCard ? (
                    <img src="/assets/rps_back.jpg" alt="my-hidden" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800 }}>请选牌放置</span>
                  )}
                </div>
                <span style={{ fontSize: 11, fontWeight: 900, color: '#fde047' }}>本方出牌</span>
              </div>

              <div style={{ fontSize: 'clamp(24px, 3vw, 32px)', fontWeight: 900, color: '#fde047', textShadow: '0 0 18px #e11d48' }}>VS</div>

              {/* Opponent Table Slot */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div
                  style={{
                    width: isTablet ? 132 : 'clamp(76px, 9.5vw, 108px)',
                    height: isTablet ? 194 : 'clamp(112px, 14.5vw, 160px)',
                    borderRadius: 8,
                    border: opp.checked ? '2px solid #4ade80' : '2px solid rgba(251,191,36,0.45)',
                    background: 'rgba(0,0,0,0.45)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {isRevealing && opp.revealedCard ? (
                    <img src={CARD_META[opp.revealedCard].img} alt="opp-reveal" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : opp.hasPlacedCard ? (
                    <img src="/assets/rps_back.jpg" alt="opp-hidden" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800 }}>思考中…</span>
                  )}
                </div>
                <span style={{ fontSize: 11, fontWeight: 900, color: opp.checked ? '#4ade80' : '#cbd5e1' }}>
                  {opp.checked ? '对手已 CHECK' : opp.hasPlacedCard ? '对手已放牌' : '等待对手'}
                </span>
              </div>
            </div>

            {room.status === 'revealing' && (
              room.lastRoundResult ? (
                <div
                  className="animate-stamp"
                  style={{
                    padding: '5px 18px',
                    borderRadius: 999,
                    background: 'linear-gradient(90deg, #be123c, #d97706)',
                    border: '2px solid #fef08a',
                    fontWeight: 900,
                    fontSize: 14,
                    color: '#fff',
                  }}
                >
                  {room.lastRoundResult.label}
                </div>
              ) : (
                <div
                  style={{
                    padding: '4px 16px',
                    borderRadius: 999,
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1.5px solid #38bdf8',
                    fontWeight: 900,
                    fontSize: 12.5,
                    color: '#7dd3fc',
                    letterSpacing: 1,
                  }}
                >
                  {me.revealedCard && opp.revealedCard ? '双方已掀牌… 即将判定胜负！' : '双方已 CHECK！即将掀牌…'}
                </div>
              )
            )}
          </div>

          {/* Bottom Hand Selection + CHECK Lock Button */}
          <div style={{ flexShrink: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 'clamp(10px, 1.8vw, 18px)' }}>
            <div style={{ display: 'flex', gap: 'clamp(7px, 1.1vw, 12px)' }}>
              {(['rock', 'scissors', 'paper'] as RpsCard[]).map((card) => {
                const meta = CARD_META[card];
                const rem = me.displayedCounts[card];
                const isPlaced = me.myPlacedCard === card && room.status === 'playing';
                const canPick = room.status === 'playing' && !me.checked && (rem > 0 || isPlaced);

                return (
                  <button
                    key={card}
                    disabled={!canPick}
                    onClick={() => {
                      soundEngine.playCardPlace();
                      onPlaceCard(card);
                    }}
                    style={{
                      position: 'relative',
                      width: isTablet ? 98 : 'clamp(60px, 7.6vw, 78px)',
                      height: isTablet ? 140 : 'clamp(88px, 11vw, 112px)',
                      padding: 0,
                      borderRadius: 8,
                      overflow: 'hidden',
                      border: isPlaced ? '3px solid #fde047' : `2px solid ${meta.color}`,
                      transform: isPlaced ? 'translateY(-10px) scale(1.05)' : 'none',
                      opacity: canPick ? 1 : 0.4,
                      cursor: canPick ? 'pointer' : 'not-allowed',
                      boxShadow: isPlaced ? '0 0 20px #fde047' : '0 4px 12px rgba(0,0,0,0.7)',
                      transition: 'transform 0.14s ease',
                    }}
                  >
                    <img src={meta.img} alt={meta.label} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    <div
                      style={{
                        position: 'absolute',
                        bottom: 0,
                        left: 0,
                        right: 0,
                        background: 'rgba(0,0,0,0.82)',
                        color: meta.color,
                        fontSize: 10.5,
                        fontWeight: 900,
                        padding: '2px 0',
                      }}
                    >
                      {meta.label} ×{rem}
                    </div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
              <button
                disabled={room.status !== 'playing' || !me.myPlacedCard || me.checked}
                onClick={() => {
                  soundEngine.playCardCheck();
                  onCheck();
                }}
                className="kaiji-btn-primary"
                style={{
                  padding: isTablet ? '16px 36px' : 'clamp(10px, 1.6vh, 14px) clamp(16px, 2.5vw, 28px)',
                  fontSize: isTablet ? 19 : 'clamp(13.5px, 1.7vw, 17px)',
                  whiteSpace: 'nowrap',
                  opacity: room.status === 'playing' && me.myPlacedCard && !me.checked ? 1 : 0.45,
                }}
              >
                {me.checked ? '已锁定 CHECK' : 'CHECK 锁定出牌'}
              </button>
              <span style={{ fontSize: 10, color: '#fde047', whiteSpace: 'nowrap' }}>
                {me.checked ? '等待对手 CHECK 亮牌…' : '点击 CHECK 前可随时点手牌换牌'}
              </span>
            </div>
          </div>
        </div>

        {/* Right Player (Opponent) — Proportional Portrait on iPad, Full-Height on Phone */}
        <div
          className="kaiji-panel"
          style={{
            width: isTablet ? 236 : 'clamp(146px, 18.5vw, 198px)',
            alignSelf: isTablet ? 'center' : 'stretch',
            flexShrink: 0,
            padding: isTablet ? '10px 10px 12px' : '7px 7px 8px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}
        >
          {renderStars(opp.stars)}
          <div
            style={{
              width: '100%',
              flex: isTablet ? 'none' : 1,
              height: isTablet ? 292 : undefined,
              minHeight: 0,
              marginTop: isTablet ? 7 : 5,
              borderRadius: 7,
              border: `2px solid ${opp.userId && videoUserIds.includes(opp.userId) ? '#4ade80' : oppChar.accentColor}`,
              background: `radial-gradient(circle at 50% 62%, ${oppChar.themeColor}44, #090d18 80%)`,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
          >
            {opp.userId && videoUserIds.includes(opp.userId) ? (
              <EspoirAvatarVideo userId={opp.userId} isSelf={false} />
            ) : (
              <img
                onClick={opp && !opp.isBot ? () => setProfileUserId(opp.userId) : undefined}
                title={opp && !opp.isBot ? '点击查看玩家战绩' : undefined}
                src={oppChar.portraitUrl}
                alt={oppChar.name}
                style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'bottom center' }}
              />
            )}
          </div>
          <div style={{ fontWeight: 900, fontSize: 13, marginTop: 5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', flexShrink: 0 }}>
            {opp.nickname}
          </div>
          <div style={{ height: 21, marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {opp.checked ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: '#16a34a', color: '#fff', fontSize: 10.5, fontWeight: 900, padding: '1px 8px', borderRadius: 4 }}>
                <CheckCircle2 size={11} /> 已 CHECK
              </div>
            ) : (
              <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 700 }}>
                {opp.hasPlacedCard ? '已放牌 · 待锁定' : '思考中…'}
              </span>
            )}
          </div>
          <div style={{ width: '100%', flexShrink: 0 }}>{renderCountsRow(opp.displayedCounts, false)}</div>
        </div>
      </div>

      {/* Settlement Overlay */}
      {room.status === 'finished' && room.settlement && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            background: 'rgba(6,7,12,0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="kaiji-panel" style={{ width: '100%', maxWidth: 520, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 24, fontWeight: 900, color: '#fde047' }}>
                {room.settlement.winnerSeat === null
                  ? '希望之船 · 势均力敌平局'
                  : room.settlement.winnerSeat === mySeat
                    ? '绝境生还 · 完胜!'
                    : '对决落败 · 惨遭清算'}
              </div>
              {room.settlement.reason === 'forfeit' && (
                <div style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 5, background: 'rgba(220,38,38,0.85)', color: '#fef08a', padding: '4px 12px', borderRadius: 4, fontSize: 12, fontWeight: 800 }}>
                  <ShieldAlert size={14} />
                  <span>
                    {room.players[room.settlement.forfeitSeat!]?.nickname} 中途退出/掉线，全部星星已判归留场方！
                  </span>
                </div>
              )}
            </div>

            {[0, 1].map((idx) => {
              const p = room.players[idx as 0 | 1]!;
              const stars = room.settlement!.finalStars[idx];
              const payout = room.settlement!.coinPayouts[idx];
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 14px',
                    borderRadius: 6,
                    background: room.settlement!.winnerSeat === idx ? 'rgba(251,191,36,0.16)' : 'rgba(15,23,42,0.8)',
                    border: '1px solid rgba(251,191,36,0.35)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 900, fontSize: 15 }}>{p.nickname}</div>
                    <div style={{ marginTop: 4 }}>{renderStars(stars)}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 900, fontSize: 18, color: '#4ade80' }}>
                      +{payout.toLocaleString()} 金币
                    </div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>
                      {stars} 星 × 900 金币
                    </div>
                  </div>
                </div>
              );
            })}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  onLeave();
                  onBackToLobby();
                }}
                className="kaiji-btn-secondary"
                style={{ padding: '9px 20px', fontSize: 14 }}
              >
                返回大厅
              </button>
              {room.mySeat === room.hostSeat && room.settlement.reason !== 'forfeit' && (
                <button
                  onClick={onStartGame}
                  className="kaiji-btn-primary"
                  style={{ padding: '9px 24px', fontSize: 14 }}
                >
                  再来一局
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
