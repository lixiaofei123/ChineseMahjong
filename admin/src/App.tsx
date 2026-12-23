import React, { useEffect, useState } from 'react';
import {
  AnnouncementDisplayType,
  AnnouncementItem,
  CHARACTERS,
  COSMETICS,
  LlmBotProfile,
  SystemConfig,
  WIND_NAMES,
} from '@guobiao/shared';
import { adminFetch, getAdminToken, setAdminToken } from './api';
import { ImageCropModal } from './components/ImageCropModal';
import {
  Activity,
  Bot,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Monitor,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

type AdminTab = 'overview' | 'rooms' | 'users' | 'admins' | 'llm_bots' | 'matches' | 'system' | 'announcements' | 'audit';

interface OverviewData {
  onlinePlayers: number;
  activeTables: number;
  aiTables: number;
  aiRatio: number;
  totalUsers: number;
  todayMatches: number;
  totalMatches: number;
  todayBankruptcies: number;
  topFans: { name: string; count: number }[];
}

interface LiveRoomRow {
  roomId: string;
  roomCode: string;
  status: string;
  hostNickname: string;
  composition: string;
  roundWind: number;
  handNumber: number;
  totalHands: number;
  baseBet: number;
  wallRemaining: number;
  players: {
    seatIndex: number;
    userId: string | null;
    nickname: string;
    isBot: boolean;
    aiDifficulty: string | null;
    connected: boolean;
    isAutoManaged: boolean;
    coins: number;
  }[];
}

interface AdminRow {
  id: string;
  username: string;
  nickname: string;
  banned: number;
  created_at: string;
}

interface UserRow {
  id: string;
  username: string;
  nickname: string;
  role: string;
  coins: number;
  banned: number;
  equipped_character: string;
  total_games: number;
  cheat_enabled?: number;
  cheat_config_json?: string;
  total_wins: number;
  highest_fan: number;
  created_at: string;
}

interface MatchRow {
  id: string;
  room_code: string;
  hand_number: number;
  isDraw: boolean;
  winner_nickname: string | null;
  win_type: string;
  total_fan: number;
  fans: { name: string; points: number }[];
  base_bet: number;
  created_at: string;
}

interface AuditRow {
  id: string;
  admin_username: string;
  action: string;
  target: string;
  details: string;
  created_at: string;
}

export const App: React.FC = () => {
  const [authed, setAuthed] = useState(Boolean(getAdminToken()));
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [cheatModal, setCheatModal] = useState<{
    userId: string;
    label: string;
    enabled: boolean;
    dealTier: string;
    dealBoostPct: number;
    drawBoostPct: number;
    fanRoute: string;
    noDealIn: boolean;
    xrayHands: boolean;
  } | null>(null);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [rooms, setRooms] = useState<LiveRoomRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [sysSaving, setSysSaving] = useState(false);
  const [sysFeedback, setSysFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [accessSaving, setAccessSaving] = useState(false);
  const [accessFeedback, setAccessFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [llmBots, setLlmBots] = useState<LlmBotProfile[]>([]);
  const [llmModels, setLlmModels] = useState<string[]>([]);
  const [llmModelsLoading, setLlmModelsLoading] = useState(false);
  const [llmModelsMsg, setLlmModelsMsg] = useState('');
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{ key: string; ok: boolean; msg: string } | null>(null);
  const [cropTarget, setCropTarget] = useState<{ file: File; field: 'avatarUrl' | 'portraitUrl' } | null>(null);
  const [llmModal, setLlmModal] = useState<{
    id?: string;
    name: string;
    enabled: boolean;
    avatarUrl: string;
    portraitUrl: string;
    baseUrl: string;
    apiKey: string;
    modelName: string;
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [admConfirm, setAdmConfirm] = useState<{ title: string; message: string; action: () => Promise<void> | void } | null>(null);
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [currentAdminId, setCurrentAdminId] = useState<string>('');
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminNick, setNewAdminNick] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [pwdModal, setPwdModal] = useState<{ title: string; targetLabel: string; endpoint: string } | null>(null);
  const [pwdInput, setPwdInput] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  // New announcement form state
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annTypes, setAnnTypes] = useState<AnnouncementDisplayType[]>(['marquee', 'center']);
  const [annPinned, setAnnPinned] = useState(false);
  const [annPopupFreq, setAnnPopupFreq] = useState<'once' | 'daily'>('once');

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2800);
  };

  const loadCurrentTab = async (t: AdminTab = tab) => {
    try {
      if (t === 'overview') {
        const [ov, rm] = await Promise.all([
          adminFetch<OverviewData>('/api/admin/overview'),
          adminFetch<{ rooms: LiveRoomRow[] }>('/api/admin/rooms'),
        ]);
        setOverview(ov);
        setRooms(rm.rooms);
      } else if (t === 'rooms') {
        const rm = await adminFetch<{ rooms: LiveRoomRow[] }>('/api/admin/rooms');
        setRooms(rm.rooms);
      } else if (t === 'users') {
        const res = await adminFetch<{ users: UserRow[] }>(`/api/admin/users?q=${encodeURIComponent(userSearch)}`);
        setUsers(res.users);
      } else if (t === 'admins') {
        const res = await adminFetch<{ admins: AdminRow[]; currentAdminId: string }>('/api/admin/admins');
        setAdmins(res.admins);
        setCurrentAdminId(res.currentAdminId);
      } else if (t === 'matches') {
        const res = await adminFetch<{ matches: MatchRow[] }>('/api/admin/matches');
        setMatches(res.matches);
      } else if (t === 'system') {
        const res = await adminFetch<{ config: SystemConfig }>(`/api/admin/config?_t=${Date.now()}`);
        setConfig(res.config);
      } else if (t === 'announcements') {
        const res = await adminFetch<{ announcements: AnnouncementItem[] }>('/api/admin/announcements');
        setAnnouncements(res.announcements);
      } else if (t === 'llm_bots') {
        const res = await adminFetch<{ bots: LlmBotProfile[] }>('/api/admin/llm-bots');
        setLlmBots(res.bots || []);
      } else if (t === 'audit') {
        const res = await adminFetch<{ logs: AuditRow[] }>('/api/admin/audit-logs');
        setAuditLogs(res.logs);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载失败';
      if (msg.includes('401') || msg.includes('登录') || msg.includes('权限')) {
        setAdminToken(null);
        setAuthed(false);
      } else {
        flash(msg);
      }
    }
  };

  useEffect(() => {
    if (authed) loadCurrentTab(tab);
  }, [authed, tab]);

  const fetchLlmModels = async (baseUrl: string, apiKey: string) => {
    if (!baseUrl.trim()) return;
    setLlmModelsLoading(true);
    setLlmModelsMsg('');
    try {
      const res = await adminFetch<{ models: string[] }>('/api/admin/llm-bots/fetch-models', {
        method: 'POST',
        body: JSON.stringify({ baseUrl: baseUrl.trim(), apiKey: apiKey.trim() }),
      });
      const list = res.models || [];
      setLlmModels(list);
      setLlmModelsMsg(list.length > 0 ? `已自动获取 ${list.length} 个模型` : '接口未返回模型列表，可手动输入');
    } catch (err) {
      setLlmModels([]);
      setLlmModelsMsg(err instanceof Error ? err.message : '拉取失败，可手动输入');
    } finally {
      setLlmModelsLoading(false);
    }
  };

  useEffect(() => {
    if (!llmModal) {
      setLlmModels([]);
      setLlmModelsMsg('');
      setLlmTestResult(null);
      return;
    }
    const base = llmModal.baseUrl.trim();
    const key = llmModal.apiKey.trim();
    if (!base || !key) return;
    const t = setTimeout(() => {
      void fetchLlmModels(base, key);
    }, 600);
    return () => clearTimeout(t);
  }, [llmModal?.baseUrl, llmModal?.apiKey]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await adminFetch<{ token: string; user: { role: string } }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      if (res.user.role !== 'admin') {
        setLoginError('该账号不是管理员');
        return;
      }
      setAdminToken(res.token);
      setAuthed(true);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : '登录失败');
    }
  };

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a', padding: 16 }}>
        <form
          onSubmit={handleLogin}
          style={{
            width: '100%',
            maxWidth: 360,
            background: '#fff',
            borderRadius: 10,
            padding: 28,
            boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Shield size={28} color="#0f4c3a" />
            <div>
              <h2 style={{ margin: 0, fontSize: 18, color: '#0f172a' }}>国标麻将 · 服务端管理后台</h2>
              <div style={{ fontSize: 12, color: '#64748b' }}>MCR Server Admin Console</div>
            </div>
          </div>

          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="管理员账号"
            required
            style={{ padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 14 }}
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="管理员密码"
            required
            style={{ padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 14 }}
          />
          {loginError && <div style={{ color: '#dc2626', fontSize: 12 }}>{loginError}</div>}
          <button
            type="submit"
            style={{
              padding: '10px 0',
              background: '#0f4c3a',
              color: '#fef08a',
              fontWeight: 800,
              border: 'none',
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 15,
            }}
          >
            登录管理后台
          </button>
          <a href="/" style={{ fontSize: 12, color: '#0f4c3a', textAlign: 'center', textDecoration: 'none' }}>
            返回玩家游戏端
          </a>
        </form>
      </div>
    );
  }

  const toggleAnnType = (t: AnnouncementDisplayType) => {
    setAnnTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  const navItems: [AdminTab, string, React.ReactNode][] = [
    ['overview', '数据总览', <LayoutDashboard size={16} />],
    ['rooms', '活跃房间监控', <Monitor size={16} />],
    ['users', '玩家账号管理', <Users size={16} />],
    ['admins', '管理员账号管理', <ShieldCheck size={16} />],
    ['llm_bots', '大模型AI角色', <Bot size={16} />],
    ['matches', '对局与番型日志', <Activity size={16} />],
    ['system', '系统配置', <Settings size={16} />],
    ['announcements', '系统公告管理', <Megaphone size={16} />],
    ['audit', '操作审计日志', <ClipboardList size={16} />],
  ];

  return (
    <div className="admin-shell">
      {/* Mobile Header */}
      <header className="admin-mobile-header">
        <button
          onClick={() => setMobileNavOpen(true)}
          aria-label="打开菜单"
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(251,191,36,0.3)',
            color: '#fde047',
            borderRadius: 6,
            padding: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Menu size={20} />
        </button>
        <div style={{ fontWeight: 900, fontSize: 15, color: '#fde047', textAlign: 'center', flex: 1, margin: '0 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {navItems.find((n) => n[0] === tab)?.[1] || '管理后台'}
        </div>
        <button
          onClick={() => loadCurrentTab(tab)}
          aria-label="刷新数据"
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(251,191,36,0.3)',
            color: '#fde047',
            borderRadius: 6,
            padding: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={18} />
        </button>
      </header>

      {/* Mobile Drawer Backdrop */}
      {mobileNavOpen && (
        <div className="admin-sidebar-backdrop" onClick={() => setMobileNavOpen(false)} />
      )}

      {/* Sidebar */}
      <aside className={`admin-sidebar${mobileNavOpen ? ' is-open' : ''}`}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px 18px', borderBottom: '1px solid rgba(251,191,36,0.2)', marginBottom: 14 }}>
            <div>
              <div style={{ fontWeight: 900, fontSize: 16, color: '#fde047' }}>国标麻将 · 服务端管理</div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>绝命雀局 Server Console</div>
            </div>
            {mobileNavOpen && (
              <button
                onClick={() => setMobileNavOpen(false)}
                aria-label="关闭菜单"
                style={{ background: 'transparent', border: 'none', color: '#cbd5e1', cursor: 'pointer', padding: 4 }}
              >
                <X size={20} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {navItems.map(([key, label, icon]) => (
              <button
                key={key}
                onClick={() => {
                  setTab(key);
                  setMobileNavOpen(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 6,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: tab === key ? 800 : 500,
                  background: tab === key ? 'rgba(251,191,36,0.18)' : 'transparent',
                  color: tab === key ? '#fde047' : '#cbd5e1',
                  textAlign: 'left',
                }}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => {
            setAdminToken(null);
            setAuthed(false);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            background: 'rgba(220,38,38,0.15)',
            color: '#fca5a5',
            border: 'none',
            borderRadius: 6,
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          <LogOut size={15} /> 退出登录
        </button>
      </aside>

      {/* Main Content */}
      <main className="admin-main">
        <div className="admin-page-header">
          <h1 style={{ margin: 0, fontSize: 20 }}>{navItems.find((n) => n[0] === tab)?.[1]}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {notice && (
              <span style={{ background: '#0f4c3a', color: '#fde047', padding: '5px 12px', borderRadius: 6, fontSize: 12, fontWeight: 700 }}>
                {notice}
              </span>
            )}
            <button
              onClick={() => loadCurrentTab(tab)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
            >
              <RefreshCw size={14} /> 刷新数据
            </button>
          </div>
        </div>

        {/* 1. Overview */}
        {tab === 'overview' && overview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="admin-grid-4">
              {[
                ['当前在线玩家', overview.onlinePlayers, '#0f4c3a'],
                ['活跃牌桌数', overview.activeTables, '#b45309'],
                ['今日完赛局数', overview.todayMatches, '#1d4ed8'],
                ['今日触发破产补助', overview.todayBankruptcies, '#be123c'],
              ].map(([label, val, color]) => (
                <div key={String(label)} style={{ background: '#fff', padding: 18, borderRadius: 8, borderTop: `4px solid ${color}`, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
                  <div style={{ fontSize: 12, color: '#64748b' }}>{label}</div>
                  <div style={{ fontSize: 28, fontWeight: 900, marginTop: 6 }}>{val}</div>
                </div>
              ))}
            </div>

            <div className="admin-grid-2">
              <div style={{ background: '#fff', padding: 18, borderRadius: 8, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
                <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>国标高频和牌番型分布</h3>
                {overview.topFans.length === 0 ? (
                  <div style={{ color: '#94a3b8', fontSize: 13 }}>暂无完赛数据</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {overview.topFans.map((f) => (
                      <div key={f.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                        <span>{f.name}</span>
                        <strong>{f.count} 次</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ background: '#fff', padding: 18, borderRadius: 8, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
                <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>平台基础指标</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>注册玩家总数</span><strong>{overview.totalUsers}</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>累计完赛总局数</span><strong>{overview.totalMatches}</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>当前含 AI 牌桌占比</span><strong>{overview.aiRatio}%</strong></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. Live Rooms */}
        {tab === 'rooms' && (
          <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
            {rooms.length === 0 ? (
              <div style={{ color: '#94a3b8', padding: 24, textAlign: 'center' }}>当前没有活跃房间</div>
            ) : (
              <div className="admin-table-wrap">
<table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: 10 }}>房号</th>
                    <th style={{ padding: 10 }}>房主</th>
                    <th style={{ padding: 10 }}>构成</th>
                    <th style={{ padding: 10 }}>进度 / 圈风</th>
                    <th style={{ padding: 10 }}>状态</th>
                    <th style={{ padding: 10 }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r) => (
                    <tr key={r.roomId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: 10, fontWeight: 800 }}>{r.roomCode}</td>
                      <td style={{ padding: 10 }}>{r.hostNickname}</td>
                      <td style={{ padding: 10 }}>{r.composition}</td>
                      <td style={{ padding: 10 }}>
                        {WIND_NAMES[r.roundWind]}风圈 · 第{r.handNumber}/{r.totalHands}局 (底分{r.baseBet})
                      </td>
                      <td style={{ padding: 10 }}>{r.status}</td>
                      <td style={{ padding: 10 }}>
                        <button
                          onClick={() => setAdmConfirm({
                            title: '确认强制解散房间？',
                            message: `确定强制解散房间 ${r.roomCode} 吗？房间内玩家将被踢回大厅。`,
                            action: async () => {
                              await adminFetch(`/api/admin/rooms/${r.roomId}/dissolve`, { method: 'POST', body: JSON.stringify({ reason: '管理员强制解散房间' }) });
                              flash(`已解散房间 ${r.roomCode}`);
                              loadCurrentTab('rooms');
                            },
                          })}
                          style={{ padding: '4px 10px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                        >
                          强制解散
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
</div>
            )}
          </div>
        )}

        {/* 3. Users */}
        {tab === 'users' && (
          <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
            <div className="admin-search-bar">
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="搜索用户名或昵称"
                className="admin-search-input"
              />
              <button
                onClick={() => loadCurrentTab('users')}
                style={{ padding: '7px 16px', background: '#0f4c3a', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                搜索
              </button>
            </div>
            <div className="admin-table-wrap">
<table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: 8 }}>用户名</th>
                  <th style={{ padding: 8 }}>昵称</th>
                  <th style={{ padding: 8 }}>角色</th>
                  <th style={{ padding: 8 }}>金币</th>
                  <th style={{ padding: 8 }}>战绩</th>
                  <th style={{ padding: 8 }}>状态</th>
                  <th style={{ padding: 8 }}>管理操作</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: 8, fontWeight: 700 }}>{u.username}</td>
                    <td style={{ padding: 8 }}>{u.nickname}</td>
                    <td style={{ padding: 8 }}>{u.role}</td>
                    <td style={{ padding: 8, fontWeight: 800, color: '#b45309' }}>{u.coins.toLocaleString()}</td>
                    <td style={{ padding: 8 }}>{u.total_wins}/{u.total_games} (最高{u.highest_fan}番)</td>
                    <td style={{ padding: 8, color: u.banned ? '#dc2626' : '#16a34a', fontWeight: 700 }}>
                      {u.banned ? '已封禁' : '正常'}
                    </td>
                    <td style={{ padding: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {u.role === 'player' && (
                        <button
                          onClick={() => {
                            let parsed: Record<string, any> = {};
                            try { parsed = JSON.parse(u.cheat_config_json || '{}'); } catch {}
                            setCheatModal({
                              userId: u.id,
                              label: `${u.nickname}（${u.username}）`,
                              enabled: u.cheat_enabled === 1,
                              dealTier: parsed.dealTier || 'off',
                              dealBoostPct: parsed.dealBoostPct === undefined ? 100 : Number(parsed.dealBoostPct),
                              drawBoostPct: Number(parsed.drawBoostPct || 0),
                              fanRoute: parsed.fanRoute || 'off',
                              noDealIn: Boolean(parsed.noDealIn),
                              xrayHands: Boolean(parsed.xrayHands),
                            });
                          }}
                          style={{
                            padding: '3px 8px',
                            borderRadius: 4,
                            border: '1px solid #f59e0b',
                            background: u.cheat_enabled === 1 ? '#fef3c7' : '#fff',
                            color: '#b45309',
                            fontWeight: 700,
                            fontSize: 12,
                            cursor: 'pointer',
                          }}
                        >
                          {u.cheat_enabled === 1 ? '作弊(已开)' : '作弊'}
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          await adminFetch(`/api/admin/users/${u.id}/coins`, {
                            method: 'POST',
                            body: JSON.stringify({ delta: 5000, reason: '管理员赠送测试金币' }),
                          });
                          flash(`已为 ${u.username} 增加 5,000 金币`);
                          loadCurrentTab('users');
                        }}
                        style={{ padding: '3px 8px', background: '#0f4c3a', color: '#fde047', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                      >
                        +5000金币
                      </button>
                      <button
                        onClick={() => {
                          setPwdInput('');
                          setPwdModal({
                            title: u.role === 'admin' ? '重置管理员密码' : '重置玩家密码',
                            targetLabel: `${u.nickname}（${u.username}）`,
                            endpoint: u.role === 'admin'
                              ? `/api/admin/admins/${u.id}/reset-password`
                              : `/api/admin/users/${u.id}/reset-password`,
                          });
                        }}
                        style={{ padding: '3px 8px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                      >
                        重置密码
                      </button>
                      {u.role !== 'admin' && (
                        <button
                          onClick={() => setAdmConfirm({
                            title: u.banned ? '确认解封玩家？' : '确认封禁玩家？',
                            message: u.banned ? `确定解封账号「${u.username}」吗？` : `确定封禁账号「${u.username}」并立即强制踢下线吗？`,
                            action: async () => {
                              await adminFetch(`/api/admin/users/${u.id}/ban`, {
                                method: 'POST',
                                body: JSON.stringify({ banned: u.banned === 0 }),
                              });
                              flash(u.banned ? `已解封 ${u.username}` : `已封禁 ${u.username}`);
                              loadCurrentTab('users');
                            },
                          })}
                          style={{
                            padding: '3px 8px',
                            background: u.banned ? '#16a34a' : '#dc2626',
                            color: '#fff',
                            border: 'none',
                            borderRadius: 4,
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          {u.banned ? '解封' : '封禁'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          </div>
        )}

        {/* 3.5 Admins */}
        {tab === 'admins' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ background: '#fff', borderRadius: 8, padding: 18, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15, color: '#0f172a' }}>添加新管理员账号</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
                <label className="admin-form-label" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#475569' }}>
                  <span>用户名（3~32位字母/数字/下划线）</span>
                  <input
                    value={newAdminUser}
                    onChange={(e) => setNewAdminUser(e.target.value)}
                    placeholder="例如 ops_admin"
                    className="admin-form-field-input"
                  />
                </label>
                <label className="admin-form-label" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#475569' }}>
                  <span>显示昵称（选填）</span>
                  <input
                    value={newAdminNick}
                    onChange={(e) => setNewAdminNick(e.target.value)}
                    placeholder="例如 运营管理员"
                    className="admin-form-field-input"
                  />
                </label>
                <label className="admin-form-label" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#475569' }}>
                  <span>初始密码（至少 6 位）</span>
                  <input
                    type="password"
                    value={newAdminPass}
                    onChange={(e) => setNewAdminPass(e.target.value)}
                    placeholder="至少 6 位"
                    className="admin-form-field-input"
                  />
                </label>
                <button
                  onClick={async () => {
                    if (!newAdminUser.trim()) {
                      flash('请输入管理员用户名');
                      return;
                    }
                    if (newAdminPass.length < 6) {
                      flash('初始密码至少 6 位');
                      return;
                    }
                    try {
                      await adminFetch('/api/admin/admins', {
                        method: 'POST',
                        body: JSON.stringify({
                          username: newAdminUser.trim(),
                          nickname: newAdminNick.trim(),
                          password: newAdminPass,
                        }),
                      });
                      flash(`已新增管理员「${newAdminUser.trim()}」`);
                      setNewAdminUser('');
                      setNewAdminNick('');
                      setNewAdminPass('');
                      loadCurrentTab('admins');
                    } catch (err) {
                      flash(err instanceof Error ? err.message : '添加失败');
                    }
                  }}
                  className="admin-btn-full-mobile"
                  style={{ padding: '8px 18px', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
                >
                  添加管理员
                </button>
              </div>
            </div>

            <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
              <div className="admin-table-wrap">
<table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: 8 }}>用户名</th>
                    <th style={{ padding: 8 }}>昵称</th>
                    <th style={{ padding: 8 }}>创建时间</th>
                    <th style={{ padding: 8 }}>状态</th>
                    <th style={{ padding: 8 }}>管理操作</th>
                  </tr>
                </thead>
                <tbody>
                  {admins.map((a) => {
                    const isSelf = a.id === currentAdminId;
                    return (
                      <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: 8, fontWeight: 700 }}>
                          {a.username}
                          {isSelf && (
                            <span style={{ marginLeft: 6, fontSize: 11, padding: '1px 6px', borderRadius: 999, background: '#dbeafe', color: '#1d4ed8', fontWeight: 700 }}>
                              当前登录
                            </span>
                          )}
                        </td>
                        <td style={{ padding: 8 }}>{a.nickname}</td>
                        <td style={{ padding: 8, color: '#64748b' }}>{new Date(a.created_at).toLocaleString('zh-CN')}</td>
                        <td style={{ padding: 8, color: a.banned ? '#dc2626' : '#16a34a', fontWeight: 700 }}>
                          {a.banned ? '已禁用' : '正常'}
                        </td>
                        <td style={{ padding: 8, display: 'flex', gap: 6 }}>
                          <button
                            onClick={() => {
                              setPwdInput('');
                              setPwdModal({
                                title: isSelf ? '修改我的密码' : '重置管理员密码',
                                targetLabel: `${a.nickname}（${a.username}）`,
                                endpoint: `/api/admin/admins/${a.id}/reset-password`,
                              });
                            }}
                            style={{ padding: '4px 10px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                          >
                            {isSelf ? '修改我的密码' : '重置密码'}
                          </button>
                          {!isSelf && (
                            <button
                              onClick={() => setAdmConfirm({
                                title: a.banned ? '确认启用管理员？' : '确认禁用管理员？',
                                message: a.banned
                                  ? `确定重新启用管理员「${a.username}」吗？`
                                  : `确定禁用管理员「${a.username}」并断开其当前连接吗？`,
                                action: async () => {
                                  await adminFetch(`/api/admin/admins/${a.id}/ban`, {
                                    method: 'POST',
                                    body: JSON.stringify({ banned: a.banned === 0 }),
                                  });
                                  flash(a.banned ? `已启用管理员 ${a.username}` : `已禁用管理员 ${a.username}`);
                                  loadCurrentTab('admins');
                                },
                              })}
                              style={{
                                padding: '4px 10px',
                                background: a.banned ? '#16a34a' : '#dc2626',
                                color: '#fff',
                                border: 'none',
                                borderRadius: 4,
                                cursor: 'pointer',
                                fontSize: 12,
                              }}
                            >
                              {a.banned ? '启用' : '禁用'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
</div>
            </div>
          </div>
        )}

        {/* 3.8 LLM AI Bots */}
        {tab === 'llm_bots' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 15 }}>大模型 AI 角色库（兼容 OpenAI Chat Completions 协议）</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                  启用后，前端创建房间点击「+ 添加 AI」即可选择对应角色；出牌时间不受房间倒计时限制。
                </div>
              </div>
              <button
                onClick={() =>
                  setLlmModal({
                    name: '',
                    enabled: true,
                    avatarUrl: '',
                    portraitUrl: '',
                    baseUrl: 'https://api.openai.com/v1',
                    apiKey: '',
                    modelName: 'gpt-4o-mini',
                  })
                }
                style={{ padding: '8px 16px', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
              >
                + 新增 AI 角色
              </button>
            </div>

            <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
              {llmBots.length === 0 ? (
                <div style={{ color: '#94a3b8', padding: 24, textAlign: 'center', fontSize: 13 }}>
                  暂无大模型 AI 角色，点击右上角「+ 新增 AI 角色」创建。
                </div>
              ) : (
                <div className="admin-table-wrap">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                        <th style={{ padding: 8 }}>角色</th>
                        <th style={{ padding: 8 }}>状态</th>
                        <th style={{ padding: 8 }}>模型名称</th>
                        <th style={{ padding: 8 }}>Base URL</th>
                        <th style={{ padding: 8 }}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {llmBots.map((b) => (
                        <tr key={b.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              {b.avatarUrl ? (
                                <img src={b.avatarUrl} alt={b.name} style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', border: '1px solid #cbd5e1' }} />
                              ) : (
                                <div style={{ width: 32, height: 32, borderRadius: 6, background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  <Bot size={16} color="#38bdf8" />
                                </div>
                              )}
                              <span style={{ fontWeight: 800 }}>{b.name}</span>
                            </div>
                          </td>
                          <td style={{ padding: 8, fontWeight: 700, color: b.enabled ? '#16a34a' : '#94a3b8' }}>
                            {b.enabled ? '已启用' : '已停用'}
                          </td>
                          <td style={{ padding: 8, fontFamily: 'monospace', fontSize: 12 }}>{b.modelName || '-'}</td>
                          <td style={{ padding: 8, fontSize: 12, color: '#475569', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {b.baseUrl || '-'}
                          </td>
                          <td style={{ padding: 8 }}>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                onClick={() =>
                                  setLlmModal({
                                    id: b.id,
                                    name: b.name,
                                    enabled: b.enabled,
                                    avatarUrl: b.avatarUrl || '',
                                    portraitUrl: b.portraitUrl || '',
                                    baseUrl: b.baseUrl || '',
                                    apiKey: b.apiKey || '',
                                    modelName: b.modelName || '',
                                  })
                                }
                                style={{ padding: '3px 9px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                              >
                                编辑
                              </button>
                              <button
                                onClick={async () => {
                                  await adminFetch(`/api/admin/llm-bots/${b.id}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({ enabled: !b.enabled }),
                                  });
                                  flash(b.enabled ? `已停用 ${b.name}` : `已启用 ${b.name}`);
                                  loadCurrentTab('llm_bots');
                                }}
                                style={{ padding: '3px 9px', background: b.enabled ? '#d97706' : '#16a34a', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                              >
                                {b.enabled ? '停用' : '启用'}
                              </button>
                              <button
                                onClick={() =>
                                  setAdmConfirm({
                                    title: '确认删除大模型 AI 角色？',
                                    message: `确定删除角色「${b.name}」吗？`,
                                    action: async () => {
                                      await adminFetch(`/api/admin/llm-bots/${b.id}`, { method: 'DELETE' });
                                      flash(`已删除 ${b.name}`);
                                      loadCurrentTab('llm_bots');
                                    },
                                  })
                                }
                                style={{ padding: '3px 9px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                              >
                                删除
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Matches */}
        {tab === 'matches' && (
          <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
            <div className="admin-table-wrap">
<table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0' }}>
                  <th style={{ padding: 8 }}>时间</th>
                  <th style={{ padding: 8 }}>房号</th>
                  <th style={{ padding: 8 }}>胜者</th>
                  <th style={{ padding: 8 }}>总番数</th>
                  <th style={{ padding: 8 }}>番种明细</th>
                  <th style={{ padding: 8 }}>底分</th>
                </tr>
              </thead>
              <tbody>
                {matches.map((m) => (
                  <tr key={m.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: 8 }}>{new Date(m.created_at).toLocaleString('zh-CN')}</td>
                    <td style={{ padding: 8 }}>{m.room_code}</td>
                    <td style={{ padding: 8, fontWeight: 700 }}>{m.isDraw ? '荒庄' : m.winner_nickname}</td>
                    <td style={{ padding: 8, color: '#be123c', fontWeight: 800 }}>{m.total_fan} 番</td>
                    <td style={{ padding: 8 }}>{m.fans.map((f) => `${f.name}(${f.points})`).join('、') || '-'}</td>
                    <td style={{ padding: 8 }}>{m.base_bet}</td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          </div>
        )}

        {/* 5. Unified System Config (5 independently saveable cards!) */}
        {tab === 'system' && config && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 780 }}>
            {/* Card 1: Registration & Login Control */}
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="admin-card-head">
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>注册与登录控制</h3>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>单独保存，立即生效。</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: config.maintenanceMode ? '#fee2e2' : '#dcfce7', color: config.maintenanceMode ? '#991b1b' : '#166534' }}>
                  {config.maintenanceMode ? '维护中 · 禁止普通玩家登录' : '正常运行 · 允许玩家登录'}
                </span>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                <input type="checkbox" checked={config.allowRegistration} onChange={(e) => setConfig({ ...config, allowRegistration: e.target.checked })} />
                <span>允许新用户注册</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                <input type="checkbox" checked={!config.maintenanceMode} onChange={(e) => setConfig({ ...config, maintenanceMode: !e.target.checked })} />
                <span>允许普通玩家登录（取消勾选即开启维护模式并展示下方公告）</span>
              </label>
              <input value={config.maintenanceMessage} onChange={(e) => setConfig({ ...config, maintenanceMessage: e.target.value })} placeholder="维护公告内容" style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 13 }} />
              {accessFeedback && (
                <div style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12, fontWeight: 700, background: accessFeedback.ok ? '#dcfce7' : '#fee2e2', color: accessFeedback.ok ? '#166534' : '#991b1b' }}>
                  {accessFeedback.text}
                </div>
              )}
              <button
                disabled={accessSaving}
                onClick={async () => {
                  setAccessSaving(true);
                  setAccessFeedback(null);
                  try {
                    const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                      method: 'PUT',
                      body: JSON.stringify({ allowRegistration: config.allowRegistration, maintenanceMode: config.maintenanceMode, maintenanceMessage: config.maintenanceMessage }),
                    });
                    setConfig(res.config);
                    setAccessFeedback({ ok: true, text: '注册与登录设置已保存并生效！' });
                  } catch (err) {
                    setAccessFeedback({ ok: false, text: err instanceof Error ? err.message : '保存失败' });
                  } finally {
                    setAccessSaving(false);
                  }
                }}
                style={{ padding: '9px 0', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                {accessSaving ? '正在保存…' : '保存注册与登录设置'}
              </button>
            </div>

            {/* Card 2: Economy & Bankruptcy Subsidy */}
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>经济与破产补助</h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>单独保存金币经济与每日破产补助参数。</div>
              </div>
              <div className="admin-grid-2-tight">
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  <span>新账号初始金币</span>
                  <input type="number" value={config.initialCoins} onChange={(e) => setConfig({ ...config, initialCoins: Number(e.target.value) })} style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  <span>每日签到奖励金币</span>
                  <input type="number" value={config.dailyCheckinReward} onChange={(e) => setConfig({ ...config, dailyCheckinReward: Number(e.target.value) })} style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  <span>破产自动补助金额（金币为负时触发）</span>
                  <input type="number" value={config.dailyBankruptcyAmount} onChange={(e) => setConfig({ ...config, dailyBankruptcyAmount: Number(e.target.value) })} style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  <span>每日破产补助最大次数</span>
                  <input type="number" value={config.dailyBankruptcyLimit} onChange={(e) => setConfig({ ...config, dailyBankruptcyLimit: Number(e.target.value) })} style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
              </div>
              <button
                onClick={async () => {
                  try {
                    const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                      method: 'PUT',
                      body: JSON.stringify({
                        initialCoins: config.initialCoins,
                        dailyCheckinReward: config.dailyCheckinReward,
                        dailyBankruptcyAmount: config.dailyBankruptcyAmount,
                        dailyBankruptcyLimit: config.dailyBankruptcyLimit,
                      }),
                    });
                    setConfig(res.config);
                    flash('经济与破产补助配置已保存');
                  } catch (err) {
                    flash(err instanceof Error ? err.message : '保存失败');
                  }
                }}
                style={{ padding: '9px 0', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                保存经济与破产补助
              </button>
            </div>

            {/* Card 2.5: Pachinko Multiplier (RTP) */}
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>柏青哥倍率配置</h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                  范围 0.01～100。仅 3 档固定奖励（一层 10 / 二层 50 / 三层 200 珠，底部紫洞为回收口无奖），仅通过调整中奖概率控制倍率。
                </div>
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <span style={{ fontWeight: 700, color: '#334155' }}>期望返还倍率（默认 1.2）</span>
                <input
                  type="number"
                  min="0.01"
                  max="100"
                  step="0.01"
                  value={config.pachinkoRtp ?? 1.2}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setConfig({ ...config, pachinkoRtp: Number.isFinite(v) ? v : 0.01 });
                  }}
                  style={{ padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 14, fontWeight: 700 }}
                />
              </label>
              <div style={{ fontSize: 12, color: '#475569', background: '#f8fafc', padding: '8px 10px', borderRadius: 6, border: '1px solid #e2e8f0' }}>
                当前预期：投入 100 颗小钢珠，平均可赢回{' '}
                <strong style={{ color: '#0f4c3a' }}>
                  {((Math.max(0.01, Number(config.pachinkoRtp ?? 1.2)) || 0.01) * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </strong>{' '}
                颗小钢珠
              </div>
              <button
                type="button"
                onClick={async () => {
                  const rtp = Number(config.pachinkoRtp ?? 1.2);
                  if (!Number.isFinite(rtp) || rtp < 0.01 || rtp > 100) {
                    flash('柏青哥倍率范围需在 0.01～100 之间');
                    return;
                  }
                  try {
                    const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                      method: 'PUT',
                      body: JSON.stringify({ pachinkoRtp: rtp }),
                    });
                    setConfig(res.config);
                    flash(`柏青哥倍率已保存（当前 ${res.config.pachinkoRtp}×）`);
                  } catch (err) {
                    flash(err instanceof Error ? err.message : '保存失败');
                  }
                }}
                style={{ padding: '9px 0', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                保存柏青哥倍率
              </button>
            </div>

            {/* Card 3: Character Prices & Discounts */}
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>角色金币售价与折扣配置</h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>折扣范围 0～100（100 = 不打折，80 = 8折，0 = 限时免费）。单独保存。</div>
              </div>
              <div className="admin-grid-2-tight">
                {CHARACTERS.map((c) => {
                  const orig = config.characterPrices[c.id] ?? c.price;
                  const disc = config.characterDiscounts?.[c.id] ?? 100;
                  const finalP = Math.floor((orig * Math.max(0, Math.min(100, disc))) / 100);
                  return (
                    <div key={c.id} style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 800 }}>
                        <span>{c.name} {c.isStarter ? '(初始免费)' : ''}</span>
                        <span style={{ color: disc < 100 && orig > 0 ? '#16a34a' : '#64748b', fontSize: 11 }}>
                          实付：{finalP.toLocaleString()}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <label style={{ fontSize: 11, color: '#475569', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>原价</span>
                          <input type="number" min={0} disabled={c.isStarter} value={orig} onChange={(e) => setConfig({ ...config, characterPrices: { ...config.characterPrices, [c.id]: Number(e.target.value) } })} style={{ padding: 5, border: '1px solid #cbd5e1', borderRadius: 4 }} />
                        </label>
                        <label style={{ fontSize: 11, color: '#475569', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>折扣 (0~100)</span>
                          <input type="number" min={0} max={100} disabled={c.isStarter} value={disc} onChange={(e) => setConfig({ ...config, characterDiscounts: { ...(config.characterDiscounts || {}), [c.id]: Number(e.target.value) } })} style={{ padding: 5, border: '1px solid #cbd5e1', borderRadius: 4 }} />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button
                onClick={async () => {
                  try {
                    const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                      method: 'PUT',
                      body: JSON.stringify({ characterPrices: config.characterPrices, characterDiscounts: config.characterDiscounts }),
                    });
                    setConfig(res.config);
                    flash('角色售价与折扣已保存');
                  } catch (err) {
                    flash(err instanceof Error ? err.message : '保存失败');
                  }
                }}
                style={{ padding: '9px 0', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                保存角色售价与折扣
              </button>
            </div>

            {/* Card 4: Cosmetics Prices & Discounts */}
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>商城装扮售价与折扣配置（桌布 / 牌背 / 头像框）</h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>折扣范围 0～100（100 = 不打折）。单独保存，客户端将同时显示原价与折后价。</div>
              </div>
              <div className="admin-grid-2-tight">
                {COSMETICS.map((cos) => {
                  const orig = config.cosmeticPrices?.[cos.id] ?? cos.price;
                  const disc = config.cosmeticDiscounts?.[cos.id] ?? 100;
                  const finalP = Math.floor((orig * Math.max(0, Math.min(100, disc))) / 100);
                  const typeLabel = cos.type === 'table_mat' ? '桌布' : cos.type === 'tile_back' ? '牌背' : '头像框';
                  return (
                    <div key={cos.id} style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 800 }}>
                        <span>[{typeLabel}] {cos.name} {cos.isStarter ? '(初始)' : ''}</span>
                        <span style={{ color: disc < 100 && orig > 0 ? '#16a34a' : '#64748b', fontSize: 11 }}>
                          实付：{finalP.toLocaleString()}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <label style={{ fontSize: 11, color: '#475569', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>原价</span>
                          <input type="number" min={0} disabled={cos.isStarter} value={orig} onChange={(e) => setConfig({ ...config, cosmeticPrices: { ...(config.cosmeticPrices || {}), [cos.id]: Number(e.target.value) } })} style={{ padding: 5, border: '1px solid #cbd5e1', borderRadius: 4 }} />
                        </label>
                        <label style={{ fontSize: 11, color: '#475569', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span>折扣 (0~100)</span>
                          <input type="number" min={0} max={100} disabled={cos.isStarter} value={disc} onChange={(e) => setConfig({ ...config, cosmeticDiscounts: { ...(config.cosmeticDiscounts || {}), [cos.id]: Number(e.target.value) } })} style={{ padding: 5, border: '1px solid #cbd5e1', borderRadius: 4 }} />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button
                onClick={async () => {
                  try {
                    const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                      method: 'PUT',
                      body: JSON.stringify({ cosmeticPrices: config.cosmeticPrices, cosmeticDiscounts: config.cosmeticDiscounts }),
                    });
                    setConfig(res.config);
                    flash('装扮售价与折扣已保存');
                  } catch (err) {
                    flash(err instanceof Error ? err.message : '保存失败');
                  }
                }}
                style={{ padding: '9px 0', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                保存装扮售价与折扣
              </button>
            </div>

            {/* Card 5: LiveKit Voice Service */}
            <div style={{ background: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="admin-card-head">
                <div>
                  <h3 style={{ margin: 0, fontSize: 15, color: '#0f172a' }}>房间语音服务配置（开源 LiveKit SFU）</h3>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>填写完整并验证保存后，麻将与希望之船均会显示发起语音按钮。</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: config.livekitUrl && config.livekitApiKey && config.livekitApiSecret ? '#dcfce7' : '#f1f5f9', color: config.livekitUrl && config.livekitApiKey && config.livekitApiSecret ? '#166534' : '#64748b' }}>
                  {config.livekitUrl && config.livekitApiKey && config.livekitApiSecret ? '已配置 · 显示语音按钮' : '未配置 · 隐藏语音按钮'}
                </span>
              </div>
              <div className="admin-grid-2-tight">
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700, gridColumn: '1 / -1' }}>
                  <span>LiveKit 公网 WebSocket 地址</span>
                  <input value={config.livekitUrl || ''} onChange={(e) => setConfig({ ...config, livekitUrl: e.target.value })} placeholder="wss://livekit.lixf.ink" style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  <span>LiveKit API Key</span>
                  <input value={config.livekitApiKey || ''} onChange={(e) => setConfig({ ...config, livekitApiKey: e.target.value })} placeholder="mahjong_lk_key" style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 700 }}>
                  <span>LiveKit API Secret</span>
                  <input type="password" value={config.livekitApiSecret || ''} onChange={(e) => setConfig({ ...config, livekitApiSecret: e.target.value })} placeholder="与服务器 livekit.yaml 一致" style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }} />
                </label>
              </div>
              {sysFeedback && (
                <div style={{ padding: '8px 12px', borderRadius: 6, fontSize: 12, fontWeight: 700, background: sysFeedback.ok ? '#dcfce7' : '#fee2e2', color: sysFeedback.ok ? '#166534' : '#991b1b' }}>
                  {sysFeedback.text}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  disabled={sysSaving}
                  onClick={async () => {
                    setSysSaving(true);
                    setSysFeedback(null);
                    try {
                      const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                        method: 'PUT',
                        body: JSON.stringify({ livekitUrl: (config.livekitUrl || '').trim(), livekitApiKey: (config.livekitApiKey || '').trim(), livekitApiSecret: (config.livekitApiSecret || '').trim() }),
                      });
                      setConfig(res.config);
                      setSysFeedback({ ok: true, text: '配置验证通过，已持久化保存并立即生效！' });
                    } catch (err) {
                      setSysFeedback({ ok: false, text: err instanceof Error ? err.message : '保存失败' });
                    } finally {
                      setSysSaving(false);
                    }
                  }}
                  style={{ flex: 1, padding: '9px 0', background: '#0f4c3a', color: '#fde047', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
                >
                  {sysSaving ? '正在验证并保存…' : '验证并保存配置'}
                </button>
                <button
                  disabled={sysSaving}
                  onClick={() => setAdmConfirm({
                    title: '确认清空 LiveKit 语音配置？',
                    message: '清空后，麻将与希望之船房间内的发起语音按钮将立即隐藏。',
                    action: async () => {
                      setSysSaving(true);
                      setSysFeedback(null);
                      try {
                        const res = await adminFetch<{ config: SystemConfig }>('/api/admin/config', {
                          method: 'PUT',
                          body: JSON.stringify({ livekitUrl: '', livekitApiKey: '', livekitApiSecret: '' }),
                        });
                        setConfig(res.config);
                        setSysFeedback({ ok: true, text: '已清空语音配置，牌桌语音按钮已隐藏。' });
                      } catch (err) {
                        setSysFeedback({ ok: false, text: err instanceof Error ? err.message : '清空失败' });
                      } finally {
                        setSysSaving(false);
                      }
                    },
                  })}
                  style={{ padding: '9px 18px', background: '#f1f5f9', color: '#475569', fontWeight: 700, border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }}
                >
                  清空配置
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 6. Announcements Manager */}
        {tab === 'announcements' && (
          <div className="admin-grid-announcements">
            <div style={{ background: '#fff', borderRadius: 8, padding: 18, boxShadow: '0 2px 8px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>发布新公告（实时推送在线玩家）</h3>
              <input
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="公告标题"
                style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }}
              />
              <textarea
                rows={4}
                value={annContent}
                onChange={(e) => setAnnContent(e.target.value)}
                placeholder="公告正文内容"
                style={{ padding: 8, border: '1px solid #cbd5e1', borderRadius: 6 }}
              />
              <div style={{ fontSize: 12, fontWeight: 700 }}>客户端展示形式（可多选）：</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
                {([
                  ['marquee', '顶部跑马灯'],
                  ['popup', '进大厅弹窗'],
                  ['center', '公告中心存档'],
                  ['maintenance', '登录页维护条'],
                ] as [AnnouncementDisplayType, string][]).map(([t, label]) => (
                  <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <input type="checkbox" checked={annTypes.includes(t)} onChange={() => toggleAnnType(t)} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 14, fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
                  <span>置顶</span>
                </label>
                <select value={annPopupFreq} onChange={(e) => setAnnPopupFreq(e.target.value as 'once' | 'daily')}>
                  <option value="once">弹窗仅弹一次</option>
                  <option value="daily">弹窗每日首次弹出</option>
                </select>
              </div>
              <button
                onClick={async () => {
                  if (!annTitle.trim() || !annContent.trim()) return;
                  await adminFetch('/api/admin/announcements', {
                    method: 'POST',
                    body: JSON.stringify({
                      title: annTitle,
                      content: annContent,
                      displayTypes: annTypes,
                      pinned: annPinned,
                      popupFrequency: annPopupFreq,
                    }),
                  });
                  setAnnTitle('');
                  setAnnContent('');
                  flash('公告已发布并实时推送至全服客户端！');
                  loadCurrentTab('announcements');
                }}
                style={{ padding: '9px 0', background: '#be123c', color: '#fff', fontWeight: 800, border: 'none', borderRadius: 6, cursor: 'pointer' }}
              >
                立即发布公告
              </button>
            </div>

            <div style={{ background: '#fff', borderRadius: 8, padding: 18, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>已发布公告列表</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {announcements.map((a) => (
                  <div key={a.id} style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontWeight: 800 }}>
                        {a.pinned && <span style={{ color: '#dc2626', marginRight: 6 }}>[置顶]</span>}
                        {a.title}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          onClick={async () => {
                            await adminFetch(`/api/admin/announcements/${a.id}`, {
                              method: 'PUT',
                              body: JSON.stringify({ active: !a.active }),
                            });
                            loadCurrentTab('announcements');
                          }}
                          style={{ padding: '3px 8px', fontSize: 12, borderRadius: 4, border: '1px solid #cbd5e1', cursor: 'pointer' }}
                        >
                          {a.active ? '下线' : '重新上线'}
                        </button>
                        <button
                          onClick={() => setAdmConfirm({
                            title: '确认删除公告？',
                            message: `确定永久删除公告「${a.title}」吗？`,
                            action: async () => {
                              await adminFetch(`/api/admin/announcements/${a.id}`, { method: 'DELETE' });
                              loadCurrentTab('announcements');
                            },
                          })}
                          style={{ padding: '3px 8px', fontSize: 12, background: '#dc2626', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 6, whiteSpace: 'pre-wrap' }}>{a.content}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6 }}>
                      展示形式：{a.displayTypes.join(', ')} · 状态：{a.active ? '生效中' : '已下线'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 7. Audit Logs */}
        {tab === 'audit' && (
          <div style={{ background: '#fff', borderRadius: 8, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
            <div className="admin-table-wrap">
<table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '2px solid #e2e8f0' }}>
                  <th style={{ padding: 8 }}>时间</th>
                  <th style={{ padding: 8 }}>管理员</th>
                  <th style={{ padding: 8 }}>操作类型</th>
                  <th style={{ padding: 8 }}>目标</th>
                  <th style={{ padding: 8 }}>详情</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: 8 }}>{new Date(l.created_at).toLocaleString('zh-CN')}</td>
                    <td style={{ padding: 8, fontWeight: 700 }}>{l.admin_username}</td>
                    <td style={{ padding: 8 }}>{l.action}</td>
                    <td style={{ padding: 8 }}>{l.target}</td>
                    <td style={{ padding: 8, color: '#475569' }}>{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          </div>
        )}
      </main>
      {pwdModal && (
        <div
          onClick={() => !pwdSaving && setPwdModal(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 210, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <div className="admin-modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 380, background: '#fff', borderRadius: 10, padding: '20px 22px', boxShadow: '0 20px 50px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>{pwdModal.title}</h3>
            <div style={{ fontSize: 13, color: '#475569' }}>目标账号：<strong>{pwdModal.targetLabel}</strong></div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
              <span style={{ fontWeight: 700, color: '#334155' }}>新密码（至少 6 位）</span>
              <input
                type="password"
                value={pwdInput}
                autoFocus
                onChange={(e) => setPwdInput(e.target.value)}
                placeholder="请输入新密码"
                style={{ padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 14 }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                disabled={pwdSaving}
                onClick={() => setPwdModal(null)}
                style={{ padding: '7px 16px', background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
              >
                取消
              </button>
              <button
                disabled={pwdSaving}
                onClick={async () => {
                  if (pwdInput.length < 6) {
                    flash('新密码至少 6 位');
                    return;
                  }
                  setPwdSaving(true);
                  try {
                    await adminFetch(pwdModal.endpoint, {
                      method: 'POST',
                      body: JSON.stringify({ newPassword: pwdInput }),
                    });
                    flash(`已成功更新 ${pwdModal.targetLabel} 的密码`);
                    setPwdModal(null);
                    setPwdInput('');
                  } catch (err) {
                    flash(err instanceof Error ? err.message : '重置密码失败');
                  } finally {
                    setPwdSaving(false);
                  }
                }}
                style={{ padding: '7px 16px', background: '#1d4ed8', color: '#fff', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
              >
                {pwdSaving ? '保存中…' : '确认重置'}
              </button>
            </div>
          </div>
        </div>
      )}
      {admConfirm && (
        <div
          onClick={() => setAdmConfirm(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <div className="admin-modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 380, background: '#fff', borderRadius: 10, padding: '20px 22px', boxShadow: '0 20px 50px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>{admConfirm.title}</h3>
            <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{admConfirm.message}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button onClick={() => setAdmConfirm(null)} style={{ padding: '7px 16px', background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>取消</button>
              <button
                onClick={async () => {
                  const fn = admConfirm.action;
                  setAdmConfirm(null);
                  await fn();
                }}
                style={{ padding: '7px 16px', background: '#dc2626', color: '#fff', fontWeight: 700, border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
              >
                确认执行
              </button>
            </div>
          </div>
        </div>
      )}
      {llmModal && (
        <div
          onClick={() => setLlmModal(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 105, padding: 14 }}
        >
          <div
            className="admin-modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: 460, background: '#fff', borderRadius: 10, padding: 20, boxShadow: '0 20px 50px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', gap: 10, color: '#0f172a' }}
          >
            <h3 style={{ margin: 0, fontSize: 16 }}>{llmModal.id ? '编辑大模型 AI 角色' : '新增大模型 AI 角色'}</h3>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span style={{ fontWeight: 700 }}>角色名称 *（必填）</span>
              <input
                value={llmModal.name}
                onChange={(e) => setLlmModal({ ...llmModal, name: e.target.value })}
                placeholder="例如：DeepSeek雀神"
                style={{ padding: 7, borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={llmModal.enabled}
                onChange={(e) => setLlmModal({ ...llmModal, enabled: e.target.checked })}
              />
              <span>启用该角色（启用后前端创建房间可见）</span>
            </label>
            <div className="admin-grid-2-tight" style={{ fontSize: 12.5 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: 8, borderRadius: 6, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                <span style={{ fontWeight: 700 }}>头像（固定 256×256 · 1:1）</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {llmModal.avatarUrl ? (
                    <img src={llmModal.avatarUrl} alt="头像预览" style={{ width: 44, height: 44, borderRadius: 6, objectFit: 'cover', border: '1px solid #cbd5e1' }} />
                  ) : (
                    <div style={{ width: 44, height: 44, borderRadius: 6, background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#94a3b8' }}>默认</div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ padding: '4px 9px', borderRadius: 5, background: '#0f4c3a', color: '#fde047', fontSize: 11, fontWeight: 700, cursor: 'pointer', textAlign: 'center' }}>
                      本地上传并裁剪
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) setCropTarget({ file: f, field: 'avatarUrl' });
                        }}
                      />
                    </label>
                    {llmModal.avatarUrl && (
                      <button
                        type="button"
                        onClick={() => setLlmModal({ ...llmModal, avatarUrl: '' })}
                        style={{ padding: '2px 6px', fontSize: 10.5, borderRadius: 4, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', color: '#dc2626' }}
                      >
                        清除恢复默认
                      </button>
                    )}
                  </div>
                </div>
                <input
                  value={llmModal.avatarUrl}
                  onChange={(e) => setLlmModal({ ...llmModal, avatarUrl: e.target.value })}
                  placeholder="也可直接填 URL（选填）"
                  style={{ padding: 5, borderRadius: 5, border: '1px solid #cbd5e1', fontSize: 11 }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: 8, borderRadius: 6, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                <span style={{ fontWeight: 700 }}>立绘（固定 400×600 · 2:3）</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {llmModal.portraitUrl ? (
                    <img src={llmModal.portraitUrl} alt="立绘预览" style={{ width: 34, height: 50, borderRadius: 5, objectFit: 'cover', border: '1px solid #cbd5e1' }} />
                  ) : (
                    <div style={{ width: 34, height: 50, borderRadius: 5, background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#94a3b8' }}>默认</div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ padding: '4px 9px', borderRadius: 5, background: '#0f4c3a', color: '#fde047', fontSize: 11, fontWeight: 700, cursor: 'pointer', textAlign: 'center' }}>
                      本地上传并裁剪
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) setCropTarget({ file: f, field: 'portraitUrl' });
                        }}
                      />
                    </label>
                    {llmModal.portraitUrl && (
                      <button
                        type="button"
                        onClick={() => setLlmModal({ ...llmModal, portraitUrl: '' })}
                        style={{ padding: '2px 6px', fontSize: 10.5, borderRadius: 4, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', color: '#dc2626' }}
                      >
                        清除恢复默认
                      </button>
                    )}
                  </div>
                </div>
                <input
                  value={llmModal.portraitUrl}
                  onChange={(e) => setLlmModal({ ...llmModal, portraitUrl: e.target.value })}
                  placeholder="也可直接填 URL（选填）"
                  style={{ padding: 5, borderRadius: 5, border: '1px solid #cbd5e1', fontSize: 11 }}
                />
              </div>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12.5 }}>
              <span style={{ fontWeight: 700 }}>API Base URL</span>
              <input
                value={llmModal.baseUrl}
                onChange={(e) => setLlmModal({ ...llmModal, baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
                style={{ padding: 7, borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12.5 }}>
              <span style={{ fontWeight: 700 }}>API Key</span>
              <input
                type="password"
                value={llmModal.apiKey}
                onChange={(e) => setLlmModal({ ...llmModal, apiKey: e.target.value })}
                placeholder="sk-..."
                style={{ padding: 7, borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700 }}>模型名称（可手填，也可下拉选择）</span>
                <button
                  type="button"
                  disabled={llmModelsLoading || !llmModal.baseUrl.trim()}
                  onClick={() => void fetchLlmModels(llmModal.baseUrl, llmModal.apiKey)}
                  style={{ padding: '2px 8px', borderRadius: 4, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 11, cursor: 'pointer', color: '#0f4c3a', fontWeight: 700 }}
                >
                  {llmModelsLoading ? '拉取中…' : '刷新模型列表'}
                </button>
              </div>
              <input
                list="llm-model-options"
                value={llmModal.modelName}
                onChange={(e) => setLlmModal({ ...llmModal, modelName: e.target.value })}
                placeholder="gpt-4o-mini / deepseek-chat"
                style={{ padding: 7, borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
              <datalist id="llm-model-options">
                {llmModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              {llmModels.length > 0 && (
                <select
                  value={llmModels.includes(llmModal.modelName) ? llmModal.modelName : ''}
                  onChange={(e) => {
                    if (e.target.value) setLlmModal({ ...llmModal, modelName: e.target.value });
                  }}
                  style={{ padding: 6, borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 12 }}
                >
                  <option value="">-- 从下拉列表选择模型（{llmModels.length} 个）--</option>
                  {llmModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              )}
              {llmModelsMsg && (
                <span style={{ fontSize: 11, color: llmModels.length > 0 ? '#16a34a' : '#d97706' }}>{llmModelsMsg}</span>
              )}
            </div>
            {(() => {
              const cfgKey = `${llmModal.baseUrl.trim()}|${llmModal.apiKey.trim()}|${llmModal.modelName.trim()}`;
              const testPassed = Boolean(llmTestResult?.ok && llmTestResult.key === cfgKey);
              return (
                <>
                  <div style={{ fontSize: 12, minHeight: 18 }}>
                    {llmTestResult && llmTestResult.key === cfgKey ? (
                      <span style={{ fontWeight: 700, color: llmTestResult.ok ? '#16a34a' : '#dc2626' }}>
                        {llmTestResult.msg}
                      </span>
                    ) : (
                      <span style={{ color: '#64748b' }}>请先点击「测试连接」，测试通过后才能保存。</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
                    <button
                      type="button"
                      disabled={llmTesting || !llmModal.baseUrl.trim() || !llmModal.modelName.trim()}
                      onClick={async () => {
                        setLlmTesting(true);
                        setLlmTestResult(null);
                        try {
                          const res = await adminFetch<{ ok: boolean; latencyMs: number; reply: string }>('/api/admin/llm-bots/test', {
                            method: 'POST',
                            body: JSON.stringify({
                              baseUrl: llmModal.baseUrl.trim(),
                              apiKey: llmModal.apiKey.trim(),
                              modelName: llmModal.modelName.trim(),
                            }),
                          });
                          setLlmTestResult({
                            key: cfgKey,
                            ok: true,
                            msg: `✓ 测试通过（耗时 ${res.latencyMs}ms，回复：${res.reply}）`,
                          });
                        } catch (err) {
                          setLlmTestResult({
                            key: cfgKey,
                            ok: false,
                            msg: `✕ ${err instanceof Error ? err.message : '测试失败'}`,
                          });
                        } finally {
                          setLlmTesting(false);
                        }
                      }}
                      style={{ padding: '6px 14px', borderRadius: 5, border: '1px solid #0284c7', background: '#e0f2fe', color: '#0369a1', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {llmTesting ? '测试中…' : '测试连接'}
                    </button>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={() => setLlmModal(null)} style={{ padding: '6px 14px', borderRadius: 5, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>
                        取消
                      </button>
                      <button
                        disabled={!testPassed}
                        onClick={async () => {
                          if (!llmModal.name.trim()) {
                            flash('角色名称必填');
                            return;
                          }
                          if (!testPassed) {
                            flash('请先通过测试连接');
                            return;
                          }
                          const endpoint = llmModal.id ? `/api/admin/llm-bots/${llmModal.id}` : '/api/admin/llm-bots';
                          const method = llmModal.id ? 'PUT' : 'POST';
                          await adminFetch(endpoint, {
                            method,
                            body: JSON.stringify(llmModal),
                          });
                          flash(llmModal.id ? `已更新 ${llmModal.name}` : `已新增 ${llmModal.name}`);
                          setLlmModal(null);
                          loadCurrentTab('llm_bots');
                        }}
                        style={{
                          padding: '6px 16px',
                          borderRadius: 5,
                          border: 'none',
                          background: testPassed ? '#0f4c3a' : '#94a3b8',
                          color: testPassed ? '#fde047' : '#f1f5f9',
                          fontWeight: 800,
                          cursor: testPassed ? 'pointer' : 'not-allowed',
                        }}
                      >
                        保存角色
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {cropTarget && (
        <ImageCropModal
          file={cropTarget.file}
          targetWidth={cropTarget.field === 'avatarUrl' ? 256 : 400}
          targetHeight={cropTarget.field === 'avatarUrl' ? 256 : 600}
          title={cropTarget.field === 'avatarUrl' ? '裁剪角色头像' : '裁剪角色立绘'}
          allowRemoveBg={cropTarget.field === 'portraitUrl'}
          onCancel={() => setCropTarget(null)}
          onConfirm={async (dataUrl) => {
            try {
              const res = await adminFetch<{ ok: boolean; url: string }>('/api/admin/llm-bots/upload-image', {
                method: 'POST',
                body: JSON.stringify({ dataUrl, kind: cropTarget.field === 'avatarUrl' ? 'avatar' : 'portrait' }),
              });
              setLlmModal((prev) => (prev ? { ...prev, [cropTarget.field]: res.url } : prev));
              flash('图片裁剪并上传成功');
            } catch (err) {
              flash(err instanceof Error ? err.message : '上传失败');
            } finally {
              setCropTarget(null);
            }
          }}
        />
      )}

      {cheatModal && (
        <div
          onClick={() => setCheatModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,23,42,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99,
          }}
        >
          <div
            className="admin-modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 440,
              background: '#fff',
              borderRadius: 10,
              padding: 20,
              boxShadow: '0 20px 50px rgba(0,0,0,0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              color: '#0f172a',
            }}
          >
            <h3 style={{ margin: 0, fontSize: 16 }}>麻将作弊权限与默认值 · {cheatModal.label}</h3>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
              <input
                type="checkbox"
                checked={cheatModal.enabled}
                onChange={(e) => setCheatModal({ ...cheatModal, enabled: e.target.checked })}
              />
              <span>开启该玩家的作弊权限（开启后玩家端大厅和麻将桌将出现「作弊」按钮）</span>
            </label>
            <div className="admin-grid-2-tight" style={{ fontSize: 13 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontWeight: 600 }}>默认起手配牌</span>
                <select
                  value={cheatModal.dealTier}
                  onChange={(e) => setCheatModal({ ...cheatModal, dealTier: e.target.value })}
                  style={{ padding: 6, borderRadius: 5, border: '1px solid #cbd5e1' }}
                >
                  <option value="off">关闭</option>
                  <option value="good">优质起手</option>
                  <option value="tenpai">起手听牌</option>
                  <option value="tianhu">起手天胡</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontWeight: 600 }}>默认起手配牌概率 ({cheatModal.dealBoostPct}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={cheatModal.dealBoostPct}
                  onChange={(e) => setCheatModal({ ...cheatModal, dealBoostPct: Number(e.target.value) })}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontWeight: 600 }}>默认摸牌加权 ({cheatModal.drawBoostPct}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={cheatModal.drawBoostPct}
                  onChange={(e) => setCheatModal({ ...cheatModal, drawBoostPct: Number(e.target.value) })}
                />
              </label>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>默认大番路线倾向</span>
              <select
                value={cheatModal.fanRoute}
                onChange={(e) => setCheatModal({ ...cheatModal, fanRoute: e.target.value })}
                style={{ padding: 6, borderRadius: 5, border: '1px solid #cbd5e1' }}
              >
                <option value="off">关闭倾向</option>
                <option value="thirteen_orphans">十三幺 (88番)</option>
                <option value="nine_gates">九莲宝灯 (88番)</option>
                <option value="big_four_winds">大四喜 (88番)</option>
                <option value="big_three_dragons">大三元 (88番)</option>
                <option value="all_green">绿一色 (88番)</option>
                <option value="seven_shifted_pairs">连七对 (88番)</option>
                <option value="all_terminals">清幺九 (64番)</option>
                <option value="all_honors">字一色 (64番)</option>
                <option value="little_four_winds">小四喜 (64番)</option>
                <option value="little_three_dragons">小三元 (64番)</option>
                <option value="full_flush">清一色 (24番)</option>
                <option value="seven_pairs">七对 (24番)</option>
                <option value="all_pungs">碰碰和 (6番)</option>
              </select>
            </label>
            <div style={{ display: 'flex', gap: 16, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={cheatModal.noDealIn}
                  onChange={(e) => setCheatModal({ ...cheatModal, noDealIn: e.target.checked })}
                />
                <span>防点炮护盾</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={cheatModal.xrayHands}
                  onChange={(e) => setCheatModal({ ...cheatModal, xrayHands: e.target.checked })}
                />
                <span>透视他家手牌与暗杠</span>
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button onClick={() => setCheatModal(null)} style={{ padding: '6px 14px', borderRadius: 5, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>
                取消
              </button>
              <button
                onClick={async () => {
                  await adminFetch(`/api/admin/users/${cheatModal.userId}/cheat`, {
                    method: 'POST',
                    body: JSON.stringify({
                      cheatEnabled: cheatModal.enabled,
                      cheatConfig: {
                        dealTier: cheatModal.dealTier,
                        dealBoostPct: cheatModal.dealBoostPct,
                        drawBoostPct: cheatModal.drawBoostPct,
                        fanRoute: cheatModal.fanRoute,
                        noDealIn: cheatModal.noDealIn,
                        xrayHands: cheatModal.xrayHands,
                      },
                    }),
                  });
                  setCheatModal(null);
                  loadCurrentTab('users');
                }}
                style={{ padding: '6px 16px', borderRadius: 5, border: 'none', background: '#d97706', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                保存设置
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
