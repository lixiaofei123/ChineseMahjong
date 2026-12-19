import React, { useEffect, useState } from 'react';
import { AnnouncementItem, UserProfile } from '@guobiao/shared';
import { apiFetch, setToken } from '../api';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { AlertTriangle, Lock, User } from 'lucide-react';

interface LoginPageProps {
  onLoggedIn: (user: UserProfile, token: string) => void;
  lowPower: boolean;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoggedIn, lowPower }) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [publicStatus, setPublicStatus] = useState<{
    allowRegistration: boolean;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    announcements: AnnouncementItem[];
  } | null>(null);

  useEffect(() => {
    apiFetch<{
      allowRegistration: boolean;
      maintenanceMode: boolean;
      maintenanceMessage: string;
      announcements: AnnouncementItem[];
    }>('/api/public/status')
      .then((st) => {
        setPublicStatus(st);
        if (!st.allowRegistration) setTab('login');
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = tab === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = tab === 'login' ? { username, password } : { username, password, nickname };
      const res = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setToken(res.token);
      onLoggedIn(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <LiveKaijiScene characterId="kaiji" lowPower={lowPower} showCharacter characterSide="left">
      {/* Maintenance notice banner on login page */}
      {publicStatus?.maintenanceMode && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 60,
            background: 'linear-gradient(90deg, #7f1d1d, #dc2626, #7f1d1d)',
            color: '#fef08a',
            padding: '8px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 800,
            borderBottom: '2px solid #fbbf24',
          }}
        >
          <AlertTriangle size={16} />
          <span>停服维护中：{publicStatus.maintenanceMessage}</span>
        </div>
      )}

      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '24px 6%',
          gap: 24,
        }}
      >
        {/* Left title overlay */}
        <div style={{ flex: 1, alignSelf: 'flex-start', paddingTop: 18, zIndex: 4 }}>
          <div
            style={{
              display: 'inline-block',
              padding: '6px 18px',
              background: 'linear-gradient(135deg, rgba(136,19,55,0.92), rgba(9,9,14,0.92))',
              border: '2px solid #fbbf24',
              clipPath: 'polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%)',
              boxShadow: '0 0 28px rgba(225,29,72,0.55)',
            }}
          >
            <div style={{ fontSize: 'clamp(22px, 3.6vw, 36px)', fontWeight: 900, color: '#fde047', letterSpacing: 2 }}>
              国标麻将 · 绝命雀局
            </div>
            <div style={{ fontSize: 12, color: '#f8fafc', letterSpacing: 3, marginTop: 2 }}>
              81番竞技规则 · 帝爱地下雀庄
            </div>
          </div>
        </div>

        {/* Right Login/Register Card */}
        <div className="kaiji-panel" style={{ width: '100%', maxWidth: 380, padding: 20, zIndex: 6 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError('');
              }}
              className={tab === 'login' ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
              style={{ flex: 1, padding: '8px 0', fontSize: 15 }}
            >
              登录
            </button>
            {publicStatus?.allowRegistration === false ? (
              <button
                type="button"
                disabled
                className="kaiji-btn-secondary"
                style={{ flex: 1, padding: '8px 0', fontSize: 13, opacity: 0.55, cursor: 'not-allowed' }}
              >
                注册已关闭
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError('');
                }}
                className={tab === 'register' ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                style={{ flex: 1, padding: '8px 0', fontSize: 15 }}
              >
                注册
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ fontSize: 12, color: '#cbd5e1', display: 'block', marginBottom: 4 }}>用户名</label>
              <div style={{ position: 'relative' }}>
                <User size={15} color="#fbbf24" style={{ position: 'absolute', left: 10, top: 11 }} />
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="3~24位字母/数字/下划线"
                  required
                  style={{
                    width: '100%',
                    padding: '9px 10px 9px 32px',
                    background: 'rgba(15,23,42,0.85)',
                    border: '1px solid rgba(251,191,36,0.45)',
                    color: '#fff',
                    fontSize: 14,
                    outline: 'none',
                  }}
                />
              </div>
            </div>

            {tab === 'register' && (
              <div>
                <label style={{ fontSize: 12, color: '#cbd5e1', display: 'block', marginBottom: 4 }}>游戏昵称</label>
                <input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="输入牌桌显示昵称（选填）"
                  maxLength={16}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    background: 'rgba(15,23,42,0.85)',
                    border: '1px solid rgba(251,191,36,0.45)',
                    color: '#fff',
                    fontSize: 14,
                    outline: 'none',
                  }}
                />
              </div>
            )}

            <div>
              <label style={{ fontSize: 12, color: '#cbd5e1', display: 'block', marginBottom: 4 }}>密码</label>
              <div style={{ position: 'relative' }}>
                <Lock size={15} color="#fbbf24" style={{ position: 'absolute', left: 10, top: 11 }} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入至少6位密码"
                  required
                  style={{
                    width: '100%',
                    padding: '9px 10px 9px 32px',
                    background: 'rgba(15,23,42,0.85)',
                    border: '1px solid rgba(251,191,36,0.45)',
                    color: '#fff',
                    fontSize: 14,
                    outline: 'none',
                  }}
                />
              </div>
            </div>

            {error && (
              <div
                style={{
                  background: 'rgba(220,38,38,0.2)',
                  border: '1px solid #ef4444',
                  color: '#fecaca',
                  padding: '6px 10px',
                  fontSize: 12,
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="kaiji-btn-primary"
              style={{ padding: '11px 0', fontSize: 16, marginTop: 4 }}
            >
              {loading ? '正在进入…' : tab === 'login' ? '踏入牌局' : '注册并踏入牌局'}
            </button>
          </form>

          <div style={{ marginTop: 12, fontSize: 11, color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
            <span>初始免费角色：伊藤开司 / 远藤勇次</span>
            <a href="/admin/" style={{ color: '#fbbf24', textDecoration: 'none' }}>
              管理后台
            </a>
          </div>
        </div>
      </div>
    </LiveKaijiScene>
  );
};
