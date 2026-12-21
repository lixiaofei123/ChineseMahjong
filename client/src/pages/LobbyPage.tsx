import React, { useState } from 'react';
import {
  AnnouncementItem,
  CHARACTER_MAP,
  FriendRequestItem,
  FriendSummary,
  OnlineUserSummary,
  UserProfile,
} from '@guobiao/shared';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { ConfirmModal } from '../components/ConfirmModal';
import { CheatControlModal } from '../components/CheatControlModal';
import { VolumeControlButton } from '../components/VolumeControlButton';
import { useIsTablet } from '../hooks/useIsTablet';
import {
  Award,
  BookOpen,
  CalendarCheck,
  Coins,
  LogOut,
  Megaphone,
  PlusSquare,
  Settings,
  SlidersHorizontal,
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
  onNavigate: (page: 'stats' | 'encyclopedia' | 'shop' | 'pachinko' | 'espoir' | 'brave' | 'dice') => void;
  onlineUsers: OnlineUserSummary[];
  friends: FriendSummary[];
  friendRequests: FriendRequestItem[];
  onRequestOnlineUsers: () => void;
  onSendFriendRequest: (targetUserId: string) => void;
  onRespondFriendRequest: (requestId: string, accept: boolean) => void;
  onRemoveFriend: (friendUserId: string) => void;
  onGiftCoins: (targetUserId: string, amount: number) => void;
  onLogout: () => void;
  onCheatConfigUpdated?: (cfg: NonNullable<UserProfile['cheatConfig']>) => void;
}

declare const __APP_VERSION__: string;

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
  friends,
  friendRequests,
  onRequestOnlineUsers,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onGiftCoins,
  onLogout,
  onCheatConfigUpdated,
}) => {
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [selectedRecipient, setSelectedRecipient] = useState<FriendSummary | null>(null);
  const [socialTab, setSocialTab] = useState<'friends' | 'online' | 'requests'>('friends');
  const [customGiftAmt, setCustomGiftAmt] = useState('1000');
  const [joinOpen, setJoinOpen] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cheatOpen, setCheatOpen] = useState(false);
  const isTablet = useIsTablet();
  const [checkinMsg, setCheckinMsg] = useState('');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel?: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);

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
            {user.cheatEnabled && (
              <button
                onClick={() => setCheatOpen(true)}
                className="kaiji-btn-secondary"
                style={{ padding: '7px 11px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, borderColor: 'rgba(245,158,11,0.75)', color: '#fde047' }}
                title="麻将作弊控制台"
              >
                <SlidersHorizontal size={14} color="#fbbf24" />
                <span>作弊</span>
              </button>
            )}
            <button
              onClick={() => {
                setGiftModalOpen(true);
                onRequestOnlineUsers();
              }}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 11px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, borderColor: 'rgba(251,191,36,0.55)' }}
              title="好友与赠送金币"
            >
              <Gift size={15} color="#fde047" />
              <span>好友{friendRequests.length > 0 ? `(${friendRequests.length})` : ''}</span>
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

            <VolumeControlButton />

            <button
              onClick={() => setSettingsOpen(true)}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 10px' }}
              title="设置"
            >
              <Settings size={15} color="#fbbf24" />
            </button>

            <button
              onClick={() => setConfirmState({ title: '确认退出登录？', message: '退出后需重新登录账号才能继续游戏。', confirmLabel: '确认退出', danger: true, action: onLogout })}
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

        {/* Center Main Mode Cards on Right Half — 3-Row 7-Entry Plan 1 Layout */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            flex: 1,
            paddingRight: '2.5%',
            minHeight: 0,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: isTablet ? 590 : 472,
              display: 'flex',
              flexDirection: 'column',
              gap: isTablet ? 14 : 9,
              transform: isTablet ? 'scale(1.06)' : undefined,
              transformOrigin: 'right center',
            }}
          >
            {/* Row 1: Left ~60% 快速开局 + Right ~40% Stacked 创建房间 / 加入房间 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1.42fr 1fr', gap: isTablet ? 14 : 10, alignItems: 'stretch' }}>
              {/* 1. 快速开局 — Slanted Crimson-Gold Hero Card */}
              <button
                onClick={onQuickMatch}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  padding: isTablet ? '18px 20px' : '12px 16px',
                  border: '2px solid #fef08a',
                  borderRadius: 10,
                  transform: 'skewX(-8deg)',
                  background: 'linear-gradient(125deg, #7f1d1d 0%, #e11d48 52%, #d97706 100%)',
                  boxShadow: '0 8px 24px rgba(225,29,72,0.52), inset 0 1px 0 rgba(255,255,255,0.35)',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <svg
                  viewBox="0 0 120 80"
                  style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '88%', opacity: 0.9, pointerEvents: 'none' }}
                >
                  <rect x="46" y="10" width="44" height="58" rx="6" fill="#fffdf7" stroke="#fbbf24" strokeWidth="2.5" transform="rotate(10 68 39)" />
                  <text x="68" y="49" textAnchor="middle" fontSize="26" fontWeight="900" fill="#dc2626" transform="rotate(10 68 39)">中</text>
                  <polygon points="36,4 18,42 34,42 24,74 54,32 37,32" fill="#fef08a" stroke="#b45309" strokeWidth="1.5" />
                </svg>
                <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: isTablet ? 25 : 21, fontWeight: 900, letterSpacing: 1.5, textShadow: '0 2px 8px rgba(0,0,0,0.6)' }}>
                    <Zap size={isTablet ? 23 : 20} color="#fef08a" />
                    <span>快速开局</span>
                  </div>
                  <div style={{ fontSize: isTablet ? 12 : 10.5, color: '#fef3c7', marginTop: 4, fontWeight: 700, lineHeight: 1.35 }}>
                    智能 AI 秒速凑局
                    <br />
                    立即体验国标 81 番
                  </div>
                </div>
              </button>

              {/* Right Column: Stacked 创建房间 + 加入房间 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: isTablet ? 10 : 7 }}>
                {/* 2. 创建房间 */}
                <button
                  onClick={onCreateRoom}
                  style={{
                    flex: 1,
                    position: 'relative',
                    overflow: 'hidden',
                    padding: isTablet ? '10px 14px' : '7px 12px',
                    border: '1.5px solid #4ade80',
                    borderRadius: 9,
                    transform: 'skewX(-8deg)',
                    background: 'linear-gradient(135deg, #064e3b 0%, #0f766e 68%, #115e59 100%)',
                    boxShadow: '0 5px 14px rgba(16,185,129,0.32)',
                    color: '#fff',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <svg viewBox="0 0 80 64" style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '86%', opacity: 0.34, pointerEvents: 'none' }}>
                    <rect x="18" y="10" width="44" height="44" rx="6" fill="#065f46" stroke="#fde047" strokeWidth="2.5" />
                    <circle cx="40" cy="32" r="10" fill="none" stroke="#fef08a" strokeWidth="2" />
                    <rect x="34" y="2" width="12" height="6" rx="2" fill="#fde047" />
                    <rect x="34" y="56" width="12" height="6" rx="2" fill="#fde047" />
                    <rect x="6" y="26" width="6" height="12" rx="2" fill="#fde047" />
                    <rect x="68" y="26" width="6" height="12" rx="2" fill="#fde047" />
                  </svg>
                  <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: isTablet ? 16 : 14, fontWeight: 900, color: '#fde047', whiteSpace: 'nowrap' }}>
                      <PlusSquare size={isTablet ? 16 : 14} />
                      <span>创建房间</span>
                    </div>
                    <div style={{ fontSize: 10, color: '#d1fae5', marginTop: 1, whiteSpace: 'nowrap' }}>自选难度与底分</div>
                  </div>
                </button>

                {/* 3. 加入房间 */}
                <button
                  onClick={() => setJoinOpen(true)}
                  style={{
                    flex: 1,
                    position: 'relative',
                    overflow: 'hidden',
                    padding: isTablet ? '10px 14px' : '7px 12px',
                    border: '1.5px solid #38bdf8',
                    borderRadius: 9,
                    transform: 'skewX(-8deg)',
                    background: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 68%, #0284c7 100%)',
                    boxShadow: '0 5px 14px rgba(56,189,248,0.32)',
                    color: '#fff',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <svg viewBox="0 0 80 64" style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '86%', opacity: 0.38, pointerEvents: 'none' }}>
                    <rect x="26" y="14" width="28" height="28" rx="5" fill="#fffdf7" stroke="#38bdf8" strokeWidth="2" transform="rotate(-12 40 28)" />
                    <circle cx="34" cy="22" r="2.6" fill="#0f172a" />
                    <circle cx="46" cy="34" r="2.6" fill="#0f172a" />
                    <circle cx="40" cy="28" r="2.6" fill="#dc2626" />
                    <rect x="44" y="28" width="24" height="24" rx="5" fill="#fef08a" stroke="#b45309" strokeWidth="2" transform="rotate(14 56 40)" />
                    <circle cx="52" cy="36" r="2.2" fill="#0f172a" />
                    <circle cx="60" cy="44" r="2.2" fill="#0f172a" />
                  </svg>
                  <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: isTablet ? 16 : 14, fontWeight: 900, color: '#fde047', whiteSpace: 'nowrap' }}>
                      <Users size={isTablet ? 16 : 14} />
                      <span>加入房间</span>
                    </div>
                    <div style={{ fontSize: 10, color: '#e0f2fe', marginTop: 1, whiteSpace: 'nowrap' }}>输入 6 位房号入座</div>
                  </div>
                </button>
              </div>
            </div>

            {/* Row 2: 深渊沼泽 | 希望之船 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isTablet ? 14 : 10 }}>
              {/* 4. 深渊沼泽 — Pachinko Funnel & Gleaming Steel Balls SVG */}
              <button
                onClick={() => onNavigate('pachinko')}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  padding: isTablet ? '13px 16px' : '10px 14px',
                  border: '1.5px solid #f59e0b',
                  borderRadius: 9,
                  transform: 'skewX(-8deg)',
                  background: 'linear-gradient(135deg, #450a0a 0%, #991b1b 55%, #b45309 100%)',
                  boxShadow: '0 6px 16px rgba(245,158,11,0.34)',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <svg viewBox="0 0 84 64" style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '88%', opacity: 0.52, pointerEvents: 'none' }}>
                  <ellipse cx="52" cy="48" rx="22" ry="7" fill="none" stroke="#fbbf24" strokeWidth="2.5" />
                  <ellipse cx="52" cy="39" rx="14" ry="5" fill="none" stroke="#fde047" strokeWidth="1.8" />
                  <circle cx="44" cy="14" r="6" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.2" />
                  <circle cx="60" cy="20" r="6.5" fill="#fef08a" stroke="#d97706" strokeWidth="1.2" />
                  <circle cx="52" cy="32" r="7" fill="#f8fafc" stroke="#64748b" strokeWidth="1.2" />
                  <circle cx="34" cy="28" r="5" fill="#cbd5e1" />
                </svg>
                <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                  <div style={{ fontSize: isTablet ? 17 : 15, fontWeight: 900, color: '#fde047', whiteSpace: 'nowrap' }}>深渊沼泽</div>
                  <div style={{ fontSize: 10.5, color: '#fef3c7', marginTop: 2, whiteSpace: 'nowrap' }}>柏青哥 · 三层转盘</div>
                </div>
              </button>

              {/* 5. 希望之船 — Espoir Cruise Ship Silhouette & Golden Waves SVG */}
              <button
                onClick={() => onNavigate('espoir')}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  padding: isTablet ? '13px 16px' : '10px 14px',
                  border: '1.5px solid #fbbf24',
                  borderRadius: 9,
                  transform: 'skewX(-8deg)',
                  background: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 58%, #0369a1 100%)',
                  boxShadow: '0 6px 16px rgba(59,130,246,0.36)',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <svg viewBox="0 0 110 64" style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '90%', opacity: 0.7, pointerEvents: 'none' }}>
                  <rect x="64" y="10" width="11" height="12" rx="1.5" fill="#e11d48" stroke="#fef08a" strokeWidth="1" />
                  <rect x="44" y="20" width="44" height="10" rx="2" fill="#e2e8f0" />
                  <rect x="34" y="28" width="60" height="8" rx="1.5" fill="#cbd5e1" />
                  <circle cx="50" cy="25" r="1.5" fill="#f59e0b" />
                  <circle cx="58" cy="25" r="1.5" fill="#f59e0b" />
                  <circle cx="66" cy="25" r="1.5" fill="#f59e0b" />
                  <circle cx="74" cy="25" r="1.5" fill="#f59e0b" />
                  <polygon points="18,36 102,36 92,49 28,49" fill="#1e293b" stroke="#fbbf24" strokeWidth="1.5" />
                  <path d="M12,53 Q28,47 44,53 T76,53 T106,53" fill="none" stroke="#fde047" strokeWidth="2.2" />
                  <path d="M20,58 Q36,54 52,58 T84,58" fill="none" stroke="#38bdf8" strokeWidth="1.5" />
                </svg>
                <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                  <div style={{ fontSize: isTablet ? 17 : 15, fontWeight: 900, color: '#fde047', whiteSpace: 'nowrap' }}>希望之船</div>
                  <div style={{ fontSize: 10.5, color: '#e0f2fe', marginTop: 2, whiteSpace: 'nowrap' }}>限定猜拳 · 3星对决</div>
                </div>
              </button>
            </div>

            {/* Row 3: 勇敢者之路 | 地下骰子 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isTablet ? 14 : 10 }}>
              {/* 6. 勇敢者之路 — 74m High-Altitude Electrified Steel Beam SVG */}
              <button
                onClick={() => onNavigate('brave')}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  padding: isTablet ? '13px 16px' : '10px 14px',
                  border: '1.5px solid #facc15',
                  borderRadius: 9,
                  transform: 'skewX(-8deg)',
                  background: 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 52%, #0e7490 100%)',
                  boxShadow: '0 6px 16px rgba(56,189,248,0.34)',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <svg viewBox="0 0 84 64" style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '88%', opacity: 0.56, pointerEvents: 'none' }}>
                  <rect x="8" y="42" width="70" height="8" rx="1.5" fill="#94a3b8" stroke="#38bdf8" strokeWidth="1.5" />
                  <polygon points="48,6 32,34 45,34 38,56 60,26 47,26" fill="#fde047" stroke="#ca8a04" strokeWidth="1.2" />
                </svg>
                <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                  <div style={{ fontSize: isTablet ? 17 : 15, fontWeight: 900, color: '#fef08a', whiteSpace: 'nowrap' }}>勇敢者之路</div>
                  <div style={{ fontSize: 10.5, color: '#bae6fd', marginTop: 2, whiteSpace: 'nowrap' }}>74m高空 · 走钢梁</div>
                </div>
              </button>

              {/* 7. 地下骰子 — Underground Chinchirorin Ceramic Bowl & 3 Dice SVG */}
              <button
                onClick={() => onNavigate('dice')}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  padding: isTablet ? '13px 16px' : '10px 14px',
                  border: '1.5px solid #34d399',
                  borderRadius: 9,
                  transform: 'skewX(-8deg)',
                  background: 'linear-gradient(135deg, #052e23 0%, #065f46 52%, #78350f 100%)',
                  boxShadow: '0 6px 16px rgba(52,211,153,0.34)',
                  color: '#fff',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <svg viewBox="0 0 92 64" style={{ position: 'absolute', right: 3, top: '50%', transform: 'translateY(-50%) skewX(8deg)', height: '90%', opacity: 0.72, pointerEvents: 'none' }}>
                  {/* Top-down ceramic bowl */}
                  <circle cx="56" cy="32" r="26" fill="#f5ecd8" stroke="#b91c1c" strokeWidth="3.2" />
                  <circle cx="56" cy="32" r="21" fill="none" stroke="#991b1b" strokeWidth="1.4" strokeDasharray="4 3" />
                  {/* 3 Dice inside bowl */}
                  <rect x="42" y="19" width="12" height="12" rx="2.5" fill="#ffffff" stroke="#1e293b" strokeWidth="1.2" transform="rotate(-14 48 25)" />
                  <circle cx="48" cy="25" r="2.2" fill="#dc2626" />
                  <rect x="57" y="18" width="12" height="12" rx="2.5" fill="#ffffff" stroke="#1e293b" strokeWidth="1.2" transform="rotate(18 63 24)" />
                  <circle cx="60" cy="21" r="1.4" fill="#0f172a" />
                  <circle cx="66" cy="27" r="1.4" fill="#0f172a" />
                  <rect x="49" y="34" width="12" height="12" rx="2.5" fill="#a7f3d0" stroke="#065f46" strokeWidth="1.2" transform="rotate(8 55 40)" />
                  <circle cx="52" cy="37" r="1.3" fill="#064e3b" />
                  <circle cx="55" cy="40" r="1.3" fill="#064e3b" />
                  <circle cx="58" cy="43" r="1.3" fill="#064e3b" />
                </svg>
                <div style={{ position: 'relative', zIndex: 2, transform: 'skewX(8deg)' }}>
                  <div style={{ fontSize: isTablet ? 17 : 15, fontWeight: 900, color: '#6ee7b7', whiteSpace: 'nowrap' }}>地下骰子</div>
                  <div style={{ fontSize: 10.5, color: '#fde68a', marginTop: 2, whiteSpace: 'nowrap' }}>3D碗骰 · 大槻456</div>
                </div>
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

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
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
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.75)', letterSpacing: 0.4, paddingRight: 4, userSelect: 'none' }}>
              当前版本：{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}
            </div>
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

      {cheatOpen && user.cheatEnabled && (
        <CheatControlModal
          initialConfig={user.cheatConfig}
          onSaved={(nextCfg) => onCheatConfigUpdated?.(nextCfg)}
          onClose={() => setCheatOpen(false)}
        />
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
      {/* Friends / Online Users / Requests Modal */}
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
          <div className="kaiji-panel" style={{ width: 490, maxWidth: '94vw', maxHeight: '86vh', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 8 }}>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#fde047', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Gift size={16} />
                <span>好友中心（我的金币：{user.coins.toLocaleString()}）</span>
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

            {!selectedRecipient && (
              <div style={{ display: 'flex', gap: 6 }}>
                {([
                  ['friends', `我的好友 (${friends.length})`],
                  ['online', `在线玩家 (${onlineUsers.length})`],
                  ['requests', `好友申请${friendRequests.length > 0 ? ` (${friendRequests.length})` : ''}`],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setSocialTab(k)}
                    className={socialTab === k ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                    style={{ flex: 1, padding: '6px 0', fontSize: 12 }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {selectedRecipient ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '6px 2px' }}>
                <div style={{ fontSize: 14, color: '#f8fafc', fontWeight: 800 }}>
                  向好友 <span style={{ color: '#fde047' }}>{selectedRecipient.nickname}</span>
                  {selectedRecipient.status === 'offline' ? '（离线，对方上线即收到）' : ''} 赠送金币：
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  {[500, 1000, 5000, 10000].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => {
                        const target = selectedRecipient;
                        setConfirmState({
                          title: '确认赠送金币',
                          message: `确定向好友「${target.nickname}」赠送 ${amt.toLocaleString()} 金币吗？${target.status === 'offline' ? '（对方离线，上线后将立即收到通知）' : ''}`,
                          confirmLabel: '确认赠送',
                          action: () => {
                            onGiftCoins(target.userId, amt);
                            setSelectedRecipient(null);
                          },
                        });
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
                    style={{ flex: 1, padding: '8px 10px', background: '#0f172a', border: '1px solid #fbbf24', borderRadius: 5, color: '#fff', fontSize: 13 }}
                  />
                  <button
                    onClick={() => {
                      const v = Math.floor(Number(customGiftAmt));
                      if (v >= 100) {
                        const target = selectedRecipient;
                        setConfirmState({
                          title: '确认赠送金币',
                          message: `确定向好友「${target.nickname}」赠送 ${v.toLocaleString()} 金币吗？${target.status === 'offline' ? '（对方离线，上线后将立即收到通知）' : ''}`,
                          confirmLabel: '确认赠送',
                          action: () => {
                            onGiftCoins(target.userId, v);
                            setSelectedRecipient(null);
                          },
                        });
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
                    返回
                  </button>
                </div>
              </div>
            ) : socialTab === 'friends' ? (
              <div style={{ flex: 1, minHeight: 140, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {friends.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: '28px 0' }}>
                    还没有好友，切换到「在线玩家」添加好友吧！
                  </div>
                ) : (
                  friends.map((f) => {
                    const fc = CHARACTER_MAP[f.characterId] || CHARACTER_MAP.kaiji;
                    const statusLabel =
                      f.status === 'offline' ? '离线' : f.status === 'idle' ? '在线空闲' : f.status === 'in_room' ? '准备房中' : '游戏中';
                    const statusColor =
                      f.status === 'offline' ? '#94a3b8' : f.status === 'idle' ? '#4ade80' : f.status === 'in_room' ? '#fbbf24' : '#f87171';
                    return (
                      <div key={f.userId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 6, background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(251,191,36,0.22)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <img src={fc.avatarUrl} alt={fc.name} style={{ width: 38, height: 38, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1.5px solid ${fc.accentColor}`, opacity: f.status === 'offline' ? 0.6 : 1 }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 900, fontSize: 13, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{f.nickname}</span>
                              <span style={{ fontSize: 10, fontWeight: 800, color: statusColor, border: `1px solid ${statusColor}`, borderRadius: 4, padding: '0 4px' }}>
                                {statusLabel}
                              </span>
                            </div>
                            <div style={{ fontSize: 11, color: '#fbbf24', marginTop: 2 }}>金币 {f.coins.toLocaleString()}</div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button onClick={() => setSelectedRecipient(f)} className="kaiji-btn-primary" style={{ padding: '5px 10px', fontSize: 11 }}>
                            赠金币
                          </button>
                          <button onClick={() => setConfirmState({ title: '确认删除好友？', message: `确定将「${f.nickname}」从好友列表中删除吗？删除后将无法向其赠送金币或邀请游戏。`, confirmLabel: '确认删除', danger: true, action: () => onRemoveFriend(f.userId) })} className="kaiji-btn-secondary" style={{ padding: '5px 8px', fontSize: 11, color: '#fca5a5' }}>
                            删除
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : socialTab === 'online' ? (
              <div style={{ flex: 1, minHeight: 140, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                      <div key={u.userId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 6, background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(251,191,36,0.22)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <img src={uc.avatarUrl} alt={uc.name} style={{ width: 38, height: 38, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1.5px solid ${uc.accentColor}` }} />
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
                        {u.isFriend ? (
                          <span style={{ fontSize: 11, fontWeight: 800, color: '#4ade80', padding: '4px 8px' }}>已是好友</span>
                        ) : u.friendRequestSent ? (
                          <span style={{ fontSize: 11, fontWeight: 800, color: '#fbbf24', padding: '4px 8px' }}>已申请</span>
                        ) : u.friendRequestReceived ? (
                          <button onClick={() => setSocialTab('requests')} className="kaiji-btn-primary" style={{ padding: '5px 10px', fontSize: 11 }}>
                            去处理申请
                          </button>
                        ) : (
                          <button onClick={() => onSendFriendRequest(u.userId)} className="kaiji-btn-primary" style={{ padding: '5px 12px', fontSize: 12 }}>
                            加好友
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div style={{ flex: 1, minHeight: 140, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {friendRequests.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: '28px 0' }}>
                    暂无待处理的好友申请。
                  </div>
                ) : (
                  friendRequests.map((req) => {
                    const rc = CHARACTER_MAP[req.fromCharacterId] || CHARACTER_MAP.kaiji;
                    return (
                      <div key={req.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 6, background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(74,222,128,0.35)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <img src={rc.avatarUrl} alt={rc.name} style={{ width: 38, height: 38, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1.5px solid ${rc.accentColor}` }} />
                          <div>
                            <div style={{ fontWeight: 900, fontSize: 13, color: '#fff' }}>{req.fromNickname}</div>
                            <div style={{ fontSize: 11, color: '#94a3b8' }}>请求添加你为好友</div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button onClick={() => onRespondFriendRequest(req.id, true)} className="kaiji-btn-primary" style={{ padding: '5px 10px', fontSize: 12 }}>
                            同意
                          </button>
                          <button onClick={() => onRespondFriendRequest(req.id, false)} className="kaiji-btn-secondary" style={{ padding: '5px 10px', fontSize: 12 }}>
                            拒绝
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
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
