import React, { useState } from 'react';
import {
  AnnouncementItem,
  CHARACTER_MAP,
  OnlineUserSummary,
  UserProfile,
} from '@guobiao/shared';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import {
  Award,
  BookOpen,
  CalendarCheck,
  Coins,
  LogOut,
  Megaphone,
  PlusSquare,
  Settings,
  Sparkles,
  Trophy,
  Gift,
  RefreshCw,
  Users,
  Volume2,
  X,
  VolumeX,
  Zap,
} from 'lucide-react';

interface LobbyPageProps {
  user: UserProfile;
  announcements: AnnouncementItem[];
  soundOn: boolean;
  lowPower: boolean;
  onToggleSound: () => void;
  onToggleLowPower: () => void;
  onCheckin: () => Promise<void>;
  onOpenAnnouncements: () => void;
  onQuickMatch: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onNavigate: (page: 'stats' | 'encyclopedia' | 'shop' | 'pachinko' | 'espoir') => void;
  onlineUsers: OnlineUserSummary[];
  onRequestOnlineUsers: () => void;
  onGiftCoins: (targetUserId: string, amount: number) => void;
  onLogout: () => void;
}

export const LobbyPage: React.FC<LobbyPageProps> = ({
  user,
  announcements,
  soundOn,
  lowPower,
  onToggleSound,
  onToggleLowPower,
  onCheckin,
  onOpenAnnouncements,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onNavigate,
  onlineUsers,
  onRequestOnlineUsers,
  onGiftCoins,
  onLogout,
}) => {
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [selectedRecipient, setSelectedRecipient] = useState<OnlineUserSummary | null>(null);
  const [customGiftAmt, setCustomGiftAmt] = useState('1000');
  const [joinOpen, setJoinOpen] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [checkinMsg, setCheckinMsg] = useState('');

  const charDef = CHARACTER_MAP[user.equippedCharacter] || CHARACTER_MAP.kaiji;
  const unreadCount = announcements.filter((a) => !a.isRead).length;

  const handleCheckinClick = async () => {
    try {
      await onCheckin();
      setCheckinMsg('签到成功！金币已到账');
      setTimeout(() => setCheckinMsg(''), 2500);
    } catch (err) {
      setCheckinMsg(err instanceof Error ? err.message : '签到失败');
      setTimeout(() => setCheckinMsg(''), 2500);
    }
  };

  return (
    <LiveKaijiScene characterId={user.equippedCharacter} lowPower={lowPower} showCharacter characterSide="left">
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '34px max(22px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(22px, env(safe-area-inset-left))',
        }}
      >
        {/* Top HUD Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          {/* Player Badge */}
          <div
            className="kaiji-panel"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 14px 6px 8px',
            }}
          >
            <img
              src={charDef.avatarUrl}
              alt={charDef.name}
              style={{
                width: 44,
                height: 44,
                objectFit: 'cover',
                objectPosition: 'top',
                borderRadius: 4,
                border: `2px solid ${charDef.accentColor}`,
                background: '#0f172a',
              }}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 900, fontSize: 15, color: '#fff' }}>{user.nickname}</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '1px 6px',
                    background: 'rgba(225,29,72,0.75)',
                    color: '#fef08a',
                  }}
                >
                  {user.rankName}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, color: '#fbbf24', fontWeight: 800, marginTop: 2 }}>
                <Coins size={14} />
                <span>{user.coins.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Right Action Icons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => {
                setGiftModalOpen(true);
                onRequestOnlineUsers();
              }}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 11px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, borderColor: 'rgba(251,191,36,0.55)' }}
              title="查看在线玩家并赠送金币"
            >
              <Gift size={15} color="#fde047" />
              <span>赠金币</span>
            </button>
            <button
              onClick={onOpenAnnouncements}
              className="kaiji-btn-secondary"
              style={{ position: 'relative', padding: '7px 12px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
            >
              <Megaphone size={15} color="#fbbf24" />
              <span>公告</span>
              {unreadCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 2,
                    right: 4,
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#ef4444',
                    boxShadow: '0 0 6px #ef4444',
                  }}
                />
              )}
            </button>

            <button
              onClick={handleCheckinClick}
              disabled={user.checkedInToday}
              className={user.checkedInToday ? 'kaiji-btn-secondary' : 'kaiji-btn-primary'}
              style={{ padding: '7px 12px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, opacity: user.checkedInToday ? 0.65 : 1 }}
            >
              <CalendarCheck size={15} />
              <span>{user.checkedInToday ? '已签到' : '每日签到'}</span>
            </button>

            <button
              onClick={onToggleSound}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 10px' }}
              title="音效开关"
            >
              {soundOn ? <Volume2 size={15} color="#fbbf24" /> : <VolumeX size={15} color="#94a3b8" />}
            </button>

            <button
              onClick={() => setSettingsOpen(true)}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 10px' }}
              title="设置"
            >
              <Settings size={15} color="#fbbf24" />
            </button>

            <button
              onClick={onLogout}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 10px' }}
              title="退出登录"
            >
              <LogOut size={15} color="#f87171" />
            </button>
          </div>
        </div>

        {checkinMsg && (
          <div
            style={{
              position: 'fixed',
              top: 84,
              right: 24,
              zIndex: 60,
              background: 'rgba(15,23,42,0.95)',
              border: '1px solid #fbbf24',
              color: '#fde047',
              padding: '6px 14px',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {checkinMsg}
          </div>
        )}

        {/* Center Main Mode Cards on Right Half */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            flex: 1,
            paddingRight: '2%',
          }}
        >
          <div style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button
              onClick={onQuickMatch}
              className="kaiji-btn-primary"
              style={{
                padding: '20px 22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textAlign: 'left',
              }}
            >
              <div>
                <div style={{ fontSize: 26, fontWeight: 900, letterSpacing: 2 }}>快速开局</div>
                <div style={{ fontSize: 12, color: '#fef3c7', marginTop: 4 }}>
                  智能 AI 秒速凑局 · 立即体验国标 81 番
                </div>
              </div>
              <Zap size={36} color="#fef08a" />
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <button
                onClick={onCreateRoom}
                className="kaiji-btn-secondary"
                style={{ padding: '16px 14px', textAlign: 'left' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 18, fontWeight: 900, color: '#fde047' }}>
                  <PlusSquare size={20} />
                  <span>创建房间</span>
                </div>
                <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>自选 AI 难度与底分</div>
              </button>

              <button
                onClick={() => setJoinOpen(true)}
                className="kaiji-btn-secondary"
                style={{ padding: '14px 14px', textAlign: 'left' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 18, fontWeight: 900, color: '#fde047' }}>
                  <Users size={20} />
                  <span>加入房间</span>
                </div>
                <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>输入 6 位房号入座</div>
              </button>
            </div>

            {/* Special Games Row: 深渊沼泽 & 希望之船 side by side */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <button
                onClick={() => onNavigate('pachinko')}
                className="kaiji-btn-primary"
                style={{
                  padding: '13px 14px',
                  textAlign: 'left',
                  background: 'linear-gradient(135deg, #450a0a 0%, #991b1b 52%, #b45309 100%)',
                }}
              >
                <div style={{ fontSize: 17, fontWeight: 900, color: '#fde047' }}>深渊沼泽</div>
                <div style={{ fontSize: 11, color: '#fef3c7', marginTop: 3 }}>柏青哥 · 1.2倍赔率</div>
              </button>

              <button
                onClick={() => onNavigate('espoir')}
                className="kaiji-btn-primary"
                style={{
                  padding: '13px 14px',
                  textAlign: 'left',
                  background: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 52%, #b45309 100%)',
                }}
              >
                <div style={{ fontSize: 17, fontWeight: 900, color: '#fde047' }}>希望之船</div>
                <div style={{ fontSize: 11, color: '#e0f2fe', marginTop: 3 }}>双人限定猜拳 · 3星对决</div>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Dock */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div
            style={{
              maxWidth: 280,
              padding: '6px 12px',
              background: 'rgba(9,9,14,0.82)',
              borderLeft: `3px solid ${charDef.themeColor}`,
              fontSize: 12,
              color: '#e2e8f0',
            }}
          >
            <span style={{ color: charDef.accentColor, fontWeight: 800 }}>{charDef.name}：</span>
            「{charDef.quote}」
          </div>

          <div className="kaiji-panel" style={{ display: 'flex', gap: 6, padding: '6px 10px' }}>
            <button
              onClick={() => onNavigate('stats')}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 14px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
            >
              <Award size={15} color="#fbbf24" />
              <span>个人战绩</span>
            </button>
            <button
              onClick={() => onNavigate('stats')}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 14px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
            >
              <Trophy size={15} color="#fbbf24" />
              <span>排行榜</span>
            </button>
            <button
              onClick={() => onNavigate('encyclopedia')}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 14px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
            >
              <BookOpen size={15} color="#fbbf24" />
              <span>81番图鉴</span>
            </button>
            <button
              onClick={() => onNavigate('shop')}
              className="kaiji-btn-primary"
              style={{ padding: '7px 14px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
            >
              <Sparkles size={15} />
              <span>角色商店</span>
            </button>
          </div>
        </div>
      </div>

      {/* Join Room Modal */}
      {joinOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(0,0,0,0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div className="kaiji-panel" style={{ width: 320, padding: 20 }}>
            <h3 style={{ margin: '0 0 12px', color: '#fde047' }}>输入 6 位房间号</h3>
            <input
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="例如 882901"
              style={{
                width: '100%',
                padding: '10px 12px',
                fontSize: 20,
                letterSpacing: 6,
                textAlign: 'center',
                background: '#0f172a',
                border: '1px solid #fbbf24',
                color: '#fff',
                marginBottom: 14,
              }}
            />
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="kaiji-btn-secondary"
                style={{ flex: 1, padding: '8px 0' }}
                onClick={() => setJoinOpen(false)}
              >
                取消
              </button>
              <button
                className="kaiji-btn-primary"
                style={{ flex: 1, padding: '8px 0' }}
                onClick={() => {
                  if (roomCode.length === 6) {
                    setJoinOpen(false);
                    onJoinRoom(roomCode);
                  }
                }}
              >
                加入牌桌
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {settingsOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(0,0,0,0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div className="kaiji-panel" style={{ width: 340, padding: 20 }}>
            <h3 style={{ margin: '0 0 14px', color: '#fde047' }}>系统设置</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>游戏音效</span>
                <button className="kaiji-btn-secondary" style={{ padding: '5px 14px' }} onClick={onToggleSound}>
                  {soundOn ? '已开启' : '已静音'}
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>动效画质档位</span>
                <button className="kaiji-btn-secondary" style={{ padding: '5px 14px' }} onClick={onToggleLowPower}>
                  {lowPower ? '省电流畅' : '精致高配'}
                </button>
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                今日剩余破产补助次数：{user.bankruptcyRemainingToday} 次（金币为负时自动触发）
              </div>
            </div>
            <button
              className="kaiji-btn-primary"
              style={{ width: '100%', padding: '8px 0', marginTop: 18 }}
              onClick={() => setSettingsOpen(false)}
            >
              关闭
            </button>
          </div>
        </div>
      )}
      {/* Online Players & Gift Coins Modal */}
      {giftModalOpen && (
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
          <div className="kaiji-panel" style={{ width: 470, maxWidth: '94vw', maxHeight: '86vh', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 8 }}>
              <div style={{ fontSize: 16, fontWeight: 900, color: '#fde047', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Gift size={16} />
                <span>赠送在线玩家金币（我的余额：{user.coins.toLocaleString()}）</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  onClick={onRequestOnlineUsers}
                  className="kaiji-btn-secondary"
                  style={{ padding: '4px 8px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
                >
                  <RefreshCw size={12} /> 刷新
                </button>
                <button
                  onClick={() => {
                    setGiftModalOpen(false);
                    setSelectedRecipient(null);
                  }}
                  style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', padding: 4 }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {selectedRecipient ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '6px 2px' }}>
                <div style={{ fontSize: 14, color: '#f8fafc', fontWeight: 800 }}>
                  向 <span style={{ color: '#fde047' }}>{selectedRecipient.nickname}</span> 赠送金币：
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  {[500, 1000, 5000, 10000].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => {
                        onGiftCoins(selectedRecipient.userId, amt);
                        setSelectedRecipient(null);
                      }}
                      className="kaiji-btn-primary"
                      style={{ padding: '8px 0', fontSize: 12 }}
                    >
                      {amt.toLocaleString()}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    min={100}
                    max={100000}
                    step={100}
                    value={customGiftAmt}
                    onChange={(e) => setCustomGiftAmt(e.target.value)}
                    placeholder="自定义金额 (100~100000)"
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      background: '#0f172a',
                      border: '1px solid #fbbf24',
                      borderRadius: 5,
                      color: '#fff',
                      fontSize: 13,
                    }}
                  />
                  <button
                    onClick={() => {
                      const v = Math.floor(Number(customGiftAmt));
                      if (v >= 100) {
                        onGiftCoins(selectedRecipient.userId, v);
                        setSelectedRecipient(null);
                      }
                    }}
                    className="kaiji-btn-primary"
                    style={{ padding: '8px 16px', fontSize: 13 }}
                  >
                    确认赠送
                  </button>
                  <button
                    onClick={() => setSelectedRecipient(null)}
                    className="kaiji-btn-secondary"
                    style={{ padding: '8px 12px', fontSize: 12 }}
                  >
                    返回列表
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ flex: 1, minHeight: 120, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {onlineUsers.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: '28px 0' }}>
                    当前暂无其他在线玩家。
                  </div>
                ) : (
                  onlineUsers.map((u) => {
                    const uc = CHARACTER_MAP[u.characterId] || CHARACTER_MAP.kaiji;
                    const statusLabel = u.status === 'idle' ? '在线空闲' : u.status === 'in_room' ? '准备房中' : '游戏中';
                    const statusColor = u.status === 'idle' ? '#4ade80' : u.status === 'in_room' ? '#fbbf24' : '#f87171';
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
                        <button
                          onClick={() => setSelectedRecipient(u)}
                          className="kaiji-btn-primary"
                          style={{ padding: '5px 12px', fontSize: 12 }}
                        >
                          赠送金币
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </LiveKaijiScene>
  );
};
