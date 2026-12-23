import React, { useState } from 'react';
import {
  AI_DIFFICULTY_LABELS,
  AiDifficulty,
  CHARACTER_MAP,
  FriendSummary,
  PublicLlmBotProfile,
  RoomRules,
  RoomStateSnapshot,
  WIND_NAMES,
} from '@guobiao/shared';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { ConfirmModal } from '../components/ConfirmModal';
import { apiFetch } from '../api';
import { ArrowLeft, Bot, Copy, Play, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';

interface RoomPrepPageProps {
  room: RoomStateSnapshot;
  lowPower: boolean;
  friends: FriendSummary[];
  onRequestFriends: () => void;
  onInviteUser: (targetUserId: string) => void;
  onGiftCoins: (targetUserId: string, amount: number) => void;
  onLeave: () => void;
  onAddOrUpdateBot: (seatIndex: number, difficulty: AiDifficulty, llmBotId?: string) => void;
  onRemoveSeat: (seatIndex: number) => void;
  onUpdateRules: (patch: Partial<RoomRules>) => void;
  onStartGame: () => void;
}

export const RoomPrepPage: React.FC<RoomPrepPageProps> = ({
  room,
  lowPower,
  friends,
  onRequestFriends,
  onInviteUser,
  onGiftCoins,
  onLeave,
  onAddOrUpdateBot,
  onRemoveSeat,
  onUpdateRules,
  onStartGame,
}) => {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [addAiSeat, setAddAiSeat] = useState<number | null>(null);
  const [llmBots, setLlmBots] = useState<PublicLlmBotProfile[]>([]);
  const openAddAiModal = (seatIndex: number) => {
    setAddAiSeat(seatIndex);
    apiFetch<{ bots: PublicLlmBotProfile[] }>('/api/player/llm-bots')
      .then((res) => setLlmBots(res.bots || []))
      .catch(() => setLlmBots([]));
  };
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set());
  const [giftTarget, setGiftTarget] = useState<FriendSummary | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel?: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);
  const isHost = room.mySeat === room.hostSeat;
  const myChar = room.players[room.mySeat]?.characterId || 'kaiji';

  const copyCode = () => {
    navigator.clipboard?.writeText(room.roomCode).catch(() => {});
  };

  return (
    <LiveKaijiScene characterId={myChar} lowPower={lowPower} showCharacter={false}>
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          padding: '32px 18px 14px',
          gap: 12,
        }}
      >
        {/* Top bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="kaiji-btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setConfirmState({ title: '确认离开房间？', message: isHost ? '你是当前房主，离开后房间可能会移交或解散，确定离开吗？' : '确定离开当前准备房间返回大厅吗？', confirmLabel: '确认离开', danger: true, action: onLeave })}>
              <ArrowLeft size={16} />
              <span>离开</span>
            </button>
            <div className="kaiji-panel" style={{ padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontWeight: 900, color: '#fde047', fontSize: 15 }}>
                房间准备 · 房号 {room.roomCode}
              </span>
              <button
                onClick={copyCode}
                style={{
                  background: 'rgba(251,191,36,0.2)',
                  border: '1px solid #fbbf24',
                  color: '#fde047',
                  fontSize: 11,
                  padding: '2px 8px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Copy size={12} /> 复制
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={() => {
                setInviteOpen(true);
                onRequestFriends();
              }}
              className="kaiji-btn-primary"
              style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
            >
              <UserPlus size={14} />
              <span>邀请好友</span>
            </button>
            <div style={{ fontSize: 12, color: '#cbd5e1' }}>
              {isHost ? '你是房主：可配置AI或邀请好友' : '等待房主开始牌局…'}
            </div>
          </div>
        </div>

        {/* Main Split: 4 seats (left) + Rule Config (right) */}
        <div style={{ display: 'flex', gap: 14, flex: 1, minHeight: 0 }}>
          {/* 4 Seat Cards */}
          <div style={{ flex: 1.2, display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr', gap: 10 }}>
            {room.players.map((p) => {
              const occupied = Boolean(p.userId || p.isBot);
              const cdef = CHARACTER_MAP[p.characterId] || CHARACTER_MAP.kaiji;
              return (
                <div
                  key={p.seatIndex}
                  className="kaiji-panel"
                  style={{
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    position: 'relative',
                    overflow: 'hidden',
                    background: occupied
                      ? `linear-gradient(115deg, rgba(12,15,24,0.95) 0%, rgba(16,22,34,0.88) 54%, ${cdef.themeColor}38 100%)`
                      : undefined,
                  }}
                >
                  {occupied && (
                    <img
                      src={p.portraitUrl || cdef.portraitUrl}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = cdef.portraitUrl; }}
                      alt={p.nickname || cdef.name}
                      style={{
                        position: 'absolute',
                        right: 4,
                        bottom: 0,
                        height: '95%',
                        maxWidth: '50%',
                        objectFit: 'contain',
                        objectPosition: 'bottom right',
                        pointerEvents: 'none',
                        opacity: 0.94,
                        filter: `drop-shadow(0 0 12px ${cdef.themeColor}88)`,
                        zIndex: 1,
                      }}
                    />
                  )}
                  <div style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span
                      style={{
                        background: '#e11d48',
                        color: '#fef08a',
                        fontWeight: 900,
                        fontSize: 12,
                        padding: '1px 7px',
                      }}
                    >
                      {WIND_NAMES[p.seatIndex]}位
                    </span>
                    {p.seatIndex === room.hostSeat && (
                      <span style={{ fontSize: 11, color: '#fbbf24', fontWeight: 800 }}>★ 房主</span>
                    )}
                    {occupied && isHost && p.seatIndex !== room.hostSeat && (
                      <button
                        onClick={() => onRemoveSeat(p.seatIndex)}
                        style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}
                        title="移出座位"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>

                  {occupied ? (
                    <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 7, marginTop: 6, width: '100%', minWidth: 0 }}>
                      <img
                        src={p.avatarUrl || cdef.avatarUrl}
                        onError={(e) => { (e.currentTarget as HTMLImageElement).src = cdef.avatarUrl; }}
                        alt={p.nickname || cdef.name}
                        style={{
                          width: 48,
                          height: 48,
                          flexShrink: 0,
                          objectFit: 'cover',
                          objectPosition: 'top',
                          borderRadius: 5,
                          border: `2px solid ${cdef.accentColor}`,
                          background: '#0f172a',
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ fontWeight: 900, fontSize: 13.5, color: '#fff', textShadow: '0 1px 6px rgba(0,0,0,0.95)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.nickname}
                        </div>
                        <div style={{ fontSize: 11, color: '#fbbf24', textShadow: '0 1px 4px rgba(0,0,0,0.95)', whiteSpace: 'nowrap' }}>
                          金币 {p.coins.toLocaleString()}
                        </div>
                        {p.isBot && (
                          <div style={{ marginTop: 2 }}>
                            {isHost ? (
                              <button
                                onClick={() => openAddAiModal(p.seatIndex)}
                                className="kaiji-btn-secondary"
                                style={{
                                  padding: '2px 8px',
                                  fontSize: 10.5,
                                  whiteSpace: 'nowrap',
                                  color: p.aiDifficulty === 'llm' ? '#7dd3fc' : '#fde047',
                                  border: `1px solid ${p.aiDifficulty === 'llm' ? '#38bdf8' : '#fbbf24'}`,
                                  background: 'rgba(15,23,42,0.88)',
                                }}
                                title="点击更换 AI 角色"
                              >
                                {p.aiDifficulty === 'llm' ? '大模型AI' : AI_DIFFICULTY_LABELS[p.aiDifficulty || 'intermediate']}
                              </button>
                            ) : (
                              <span style={{ fontSize: 11, color: '#38bdf8', fontWeight: 800, whiteSpace: 'nowrap' }}>
                                {p.aiDifficulty === 'llm' ? '大模型AI' : AI_DIFFICULTY_LABELS[p.aiDifficulty || 'intermediate']}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, color: '#94a3b8' }}>空位（可分享房号或加AI）</span>
                      {isHost && (
                        <button
                          onClick={() => openAddAiModal(p.seatIndex)}
                          className="kaiji-btn-secondary"
                          style={{
                            padding: '6px 14px',
                            fontSize: 12,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            whiteSpace: 'nowrap',
                            borderColor: 'rgba(251,191,36,0.55)',
                            color: '#fde047',
                          }}
                        >
                          <Bot size={14} />
                          <span>+ 添加 AI</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Rule Settings Panel */}
          <div className="kaiji-panel" style={{ flex: 0.9, padding: '11px 13px', display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0, overflow: 'hidden' }}>
            <div style={{ fontWeight: 900, fontSize: 15, color: '#fde047', borderBottom: '1px solid rgba(251,191,36,0.25)', paddingBottom: 6, flexShrink: 0 }}>
              牌局规则设置
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12.5, paddingRight: 2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ whiteSpace: 'nowrap' }}>局数选择</span>
                <div style={{ display: 'flex', gap: 5 }}>
                  {([1, 4] as const).map((c) => (
                    <button
                      key={c}
                      disabled={!isHost}
                      onClick={() => onUpdateRules({ circles: c })}
                      className={room.rules.circles === c ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                      style={{ padding: '3px 9px', fontSize: 11.5, whiteSpace: 'nowrap' }}
                    >
                      {c === 1 ? '东风一圈(4局)' : '四圈完整(16局)'}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ whiteSpace: 'nowrap' }}>每番底分</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  {[0, 10, 50, 100].map((bet) => (
                    <button
                      key={bet}
                      disabled={!isHost}
                      onClick={() => onUpdateRules({ baseBet: bet })}
                      className={room.rules.baseBet === bet ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                      style={{ padding: '3px 7px', fontSize: 11, whiteSpace: 'nowrap' }}
                    >
                      {bet === 0 ? '0练习' : `${bet}金`}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ whiteSpace: 'nowrap' }}>出牌时限</span>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {([15, 30, 60, 120, 300] as const).map((sec) => (
                    <button
                      key={sec}
                      disabled={!isHost}
                      onClick={() => onUpdateRules({ turnTimeoutSec: sec })}
                      className={room.rules.turnTimeoutSec === sec ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                      style={{ padding: '3px 6px', fontSize: 11, whiteSpace: 'nowrap' }}
                    >
                      {sec}秒
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ whiteSpace: 'nowrap', fontWeight: 800, color: room.rules.extendedRules ? '#fde047' : '#e2e8f0' }}>
                  ⚡ 拓展玩法
                  <span style={{ fontSize: 9.5, fontWeight: 500, color: '#94a3b8', marginLeft: 4 }}>天/地胡·报听·改番</span>
                </span>
                <button
                  disabled={!isHost}
                  onClick={() =>
                    onUpdateRules({
                      extendedRules: !room.rules.extendedRules,
                      ...(!room.rules.extendedRules ? {} : { minFan: 8 }),
                    })
                  }
                  className={room.rules.extendedRules ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                  style={{ padding: '3px 10px', fontSize: 11, whiteSpace: 'nowrap' }}
                >
                  {room.rules.extendedRules ? '已开启' : '关闭(标准)'}
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, opacity: room.rules.extendedRules ? 1 : 0.58 }}>
                <span style={{ whiteSpace: 'nowrap' }}>起胡番数</span>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {room.rules.extendedRules ? (
                    ([1, 2, 4, 8] as const).map((fan) => (
                      <button
                        key={fan}
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ minFan: fan })}
                        className={room.rules.minFan === fan ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                        style={{ padding: '3px 8px', fontSize: 11, whiteSpace: 'nowrap' }}
                      >
                        {fan}番
                      </button>
                    ))
                  ) : (
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#cbd5e1', padding: '2px 9px', borderRadius: 6, background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(148,163,184,0.3)', whiteSpace: 'nowrap' }}>
                      固定 8 番
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ whiteSpace: 'nowrap' }}>补花规则</span>
                <button
                  disabled={!isHost}
                  onClick={() => onUpdateRules({ includeFlowers: !room.rules.includeFlowers })}
                  className={room.rules.includeFlowers ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                  style={{ padding: '3px 10px', fontSize: 11.5, whiteSpace: 'nowrap' }}
                >
                  {room.rules.includeFlowers ? '含8花牌 (144张)' : '不含花牌 (136张)'}
                </button>
              </div>
            </div>

            {isHost ? (
              <button
                onClick={onStartGame}
                className="kaiji-btn-primary"
                style={{
                  width: '100%',
                  padding: '9px 0',
                  fontSize: 15.5,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  flexShrink: 0,
                  marginTop: 2,
                }}
              >
                <Play size={16} />
                <span>开始牌局（空位自动补AI）</span>
              </button>
            ) : (
              <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 12.5, flexShrink: 0 }}>等待房主点击开始牌局…</div>
            )}
          </div>
        </div>
      </div>

      {/* Online Players Invite Modal */}
      {inviteOpen && (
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
          <div className="kaiji-panel" style={{ width: 460, maxWidth: '94vw', maxHeight: '86vh', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 8 }}>
              <div style={{ fontSize: 16, fontWeight: 900, color: '#fde047', display: 'flex', alignItems: 'center', gap: 6 }}>
                <UserPlus size={16} />
                <span>好友列表（仅在线好友可邀请）</span>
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

            <div style={{ flex: 1, minHeight: 120, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {friends.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: '28px 0' }}>
                  暂无好友，请先返回大厅在「在线玩家」中添加好友；也可分享房号 {room.roomCode} 或添加 AI。
                </div>
              ) : (
                friends.map((u) => {
                  const uc = CHARACTER_MAP[u.characterId] || CHARACTER_MAP.kaiji;
                  const canInvite = u.status !== 'offline' && u.status !== 'in_game';
                  const sent = invitedIds.has(u.userId);
                  const statusLabel = u.status === 'offline' ? '离线' : u.status === 'idle' ? '在线空闲' : u.status === 'in_room' ? '准备房中' : '游戏中';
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <img
                          src={uc.avatarUrl}
                          alt={uc.name}
                          style={{ width: 38, height: 38, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1.5px solid ${uc.accentColor}` }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 900, fontSize: 13, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{u.nickname}</span>
                            <span style={{ fontSize: 10, fontWeight: 800, color: statusColor, border: `1px solid ${statusColor}`, borderRadius: 4, padding: '0 4px' }}>
                              {statusLabel}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#fbbf24', marginTop: 2 }}>金币 {u.coins.toLocaleString()}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button
                          onClick={() => setGiftTarget(u)}
                          className="kaiji-btn-secondary"
                          style={{ padding: '5px 9px', fontSize: 11, color: '#fde047', borderColor: '#fbbf24' }}
                        >
                          赠金币
                        </button>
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
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Gift Coins Sub-Modal */}
      {giftTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 92,
            background: 'rgba(0,0,0,0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="kaiji-panel" style={{ width: 340, maxWidth: '92vw', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 900, color: '#fde047' }}>
              赠送金币给 {giftTarget.nickname}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[500, 1000, 5000, 10000].map((amt) => (
                <button
                  key={amt}
                  onClick={() => {
                    const target = giftTarget;
                    setConfirmState({
                      title: '确认赠送金币',
                      message: `确定向好友「${target.nickname}」赠送 ${amt.toLocaleString()} 金币吗？`,
                      confirmLabel: '确认赠送',
                      action: () => {
                        onGiftCoins(target.userId, amt);
                        setGiftTarget(null);
                      },
                    });
                  }}
                  className="kaiji-btn-primary"
                  style={{ padding: '9px 0', fontSize: 13 }}
                >
                  赠 {amt.toLocaleString()} 金币
                </button>
              ))}
            </div>
            <button onClick={() => setGiftTarget(null)} className="kaiji-btn-secondary" style={{ padding: '7px 0', fontSize: 12 }}>
              取消
            </button>
          </div>
        </div>
      )}
      {addAiSeat !== null && (
        <div
          onClick={() => setAddAiSeat(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 95,
            background: 'rgba(4,6,14,0.82)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 14,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="kaiji-panel"
            style={{
              width: 'min(480px, 95vw)',
              maxHeight: '88vh',
              overflowY: 'auto',
              padding: '15px 18px',
              borderRadius: 12,
              border: '1.5px solid #fbbf24',
              background: 'linear-gradient(165deg, rgba(18,16,28,0.98), rgba(8,10,16,0.99))',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 7 }}>
              <span style={{ fontWeight: 900, fontSize: 15, color: '#fde047', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Bot size={16} color="#fbbf24" />
                选择 AI 角色（{WIND_NAMES[addAiSeat]}位）
              </span>
              <button
                onClick={() => setAddAiSeat(null)}
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(148,163,184,0.35)', borderRadius: 6, color: '#cbd5e1', padding: '3px 6px', cursor: 'pointer' }}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 800 }}>内置规则 AI</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {(['beginner', 'intermediate', 'master'] as AiDifficulty[]).map((diff) => (
                  <button
                    key={diff}
                    onClick={() => {
                      onAddOrUpdateBot(addAiSeat, diff);
                      setAddAiSeat(null);
                    }}
                    className="kaiji-btn-secondary"
                    style={{
                      padding: '10px 6px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      borderColor: diff === 'master' ? 'rgba(251,191,36,0.65)' : undefined,
                    }}
                  >
                    <Bot size={16} color={diff === 'master' ? '#fde047' : diff === 'intermediate' ? '#fb7185' : '#94a3b8'} />
                    <span style={{ fontSize: 12.5, fontWeight: 900 }}>{AI_DIFFICULTY_LABELS[diff]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11.5, color: '#7dd3fc', fontWeight: 800 }}>
                大模型 AI 角色（出牌不限时 · 后台配置）
              </span>
              {llmBots.length === 0 ? (
                <div style={{ fontSize: 12, color: '#64748b', textAlign: 'center', padding: '12px 8px', background: 'rgba(15,23,42,0.55)', borderRadius: 8, border: '1px dashed rgba(148,163,184,0.25)' }}>
                  暂无已启用的大模型 AI 角色（可在管理后台添加并启用）
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                  {llmBots.map((bot) => (
                    <button
                      key={bot.id}
                      onClick={() => {
                        onAddOrUpdateBot(addAiSeat, 'llm', bot.id);
                        setAddAiSeat(null);
                      }}
                      className="kaiji-btn-secondary"
                      style={{
                        padding: '8px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        borderColor: 'rgba(56,189,248,0.55)',
                        background: 'rgba(14,116,144,0.2)',
                        textAlign: 'left',
                      }}
                    >
                      {bot.avatarUrl ? (
                        <img
                          src={bot.avatarUrl}
                          alt={bot.name}
                          style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', border: '1px solid #38bdf8', flexShrink: 0 }}
                        />
                      ) : (
                        <div style={{ width: 32, height: 32, borderRadius: 6, background: '#0f172a', border: '1px solid #38bdf8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Bot size={18} color="#38bdf8" />
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 900, color: '#e0f2fe', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {bot.name}
                        </div>
                        <div style={{ fontSize: 10, color: '#7dd3fc' }}>大模型 AI · 不限时</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => {
            const fn = confirmState.action;
            setConfirmState(null);
            fn();
          }}
        />
      )}
    </LiveKaijiScene>
  );
};
