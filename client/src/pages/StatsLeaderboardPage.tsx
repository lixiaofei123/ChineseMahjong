import React, { useEffect, useState } from 'react';
import { CHARACTER_MAP, CharacterId, MatchReplayData, UserProfile } from '@guobiao/shared';
import { apiFetch } from '../api';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { ReplayOverlay } from './ReplayOverlay';
import { ArrowLeft, PlayCircle, Trophy } from 'lucide-react';

interface StatsLeaderboardPageProps {
  user: UserProfile;
  lowPower: boolean;
  onBack: () => void;
}

interface PlayerStats {
  totalGames: number;
  totalWins: number;
  selfDrawWins: number;
  winRate: number;
  selfDrawRate: number;
  highestFan: number;
  highestFanName: string;
  coins: number;
  rankName: string;
  recentTrend: { index: number; won: boolean; coinDelta: number }[];
}

interface HistoryRow {
  matchId: string;
  roomCode: string;
  isDraw: boolean;
  isWinner: boolean;
  winnerNickname: string | null;
  totalFan: number;
  fans: { name: string; points: number }[];
  coinDelta: number;
  createdAt: string;
  hasReplay?: boolean;
}

interface LeaderRow {
  rank: number;
  userId: string;
  nickname: string;
  coins: number;
  totalGames: number;
  totalWins: number;
  winRate: number;
  highestFan: number;
  characterId: CharacterId;
  rankName: string;
}

export const StatsLeaderboardPage: React.FC<StatsLeaderboardPageProps> = ({ user, lowPower, onBack }) => {
  const [tab, setTab] = useState<'stats' | 'history' | 'leaderboard'>('stats');
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [leaders, setLeaders] = useState<LeaderRow[]>([]);
  const [activeReplay, setActiveReplay] = useState<MatchReplayData | null>(null);
  const [loadingReplayId, setLoadingReplayId] = useState<string | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);

  const handleOpenReplay = async (matchId: string) => {
    setReplayError(null);
    setLoadingReplayId(matchId);
    try {
      const data = await apiFetch<{ replay: MatchReplayData }>(`/api/player/replay/${matchId}`);
      setActiveReplay(data.replay);
    } catch (err: any) {
      setReplayError(err?.message || '加载回放失败');
    } finally {
      setLoadingReplayId(null);
    }
  };

  useEffect(() => {
    apiFetch<PlayerStats>('/api/player/stats').then(setStats).catch(() => {});
    apiFetch<{ history: HistoryRow[] }>('/api/player/history').then((r) => setHistory(r.history)).catch(() => {});
    apiFetch<{ leaderboard: LeaderRow[] }>('/api/player/leaderboard').then((r) => setLeaders(r.leaderboard)).catch(() => {});
  }, []);

  const cdef = CHARACTER_MAP[user.equippedCharacter] || CHARACTER_MAP.kaiji;

  return (
    <LiveKaijiScene characterId={user.equippedCharacter} lowPower={lowPower} showCharacter={false}>
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', padding: '32px 18px 14px', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="kaiji-btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 4 }} onClick={onBack}>
            <ArrowLeft size={16} /> 返回大厅
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            {([
              ['stats', '个人战绩'],
              ['history', '对局历史'],
              ['leaderboard', '全服排行榜'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={tab === k ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                style={{ padding: '6px 16px', fontSize: 13 }}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ width: 80 }} />
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 14 }}>
          {tab === 'stats' && (
            <>
              <div className="kaiji-panel" style={{ width: 280, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img
                    src={cdef.avatarUrl}
                    alt={cdef.name}
                    style={{ width: 60, height: 60, objectFit: 'cover', objectPosition: 'top', border: '2px solid #fbbf24' }}
                  />
                  <div>
                    <div style={{ fontWeight: 900, fontSize: 17 }}>{user.nickname}</div>
                    <div style={{ fontSize: 12, color: '#fde047' }}>{stats?.rankName || user.rankName}</div>
                    <div style={{ fontSize: 12, color: '#4ade80' }}>金币：{user.coins.toLocaleString()}</div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[
                    ['总对局', `${stats?.totalGames ?? 0} 局`],
                    ['胜率', `${stats?.winRate ?? 0}%`],
                    ['自摸率', `${stats?.selfDrawRate ?? 0}%`],
                    ['最高番', `${stats?.highestFan ?? 0}番`],
                  ].map(([k, v]) => (
                    <div key={k} style={{ background: 'rgba(255,255,255,0.05)', padding: 8, borderLeft: '3px solid #e11d48' }}>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{k}</div>
                      <div style={{ fontSize: 16, fontWeight: 900, color: '#fde047' }}>{v}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1' }}>
                  生涯最高番型：<strong style={{ color: '#fbbf24' }}>{stats?.highestFanName || '暂无'}</strong>
                </div>
              </div>

              <div className="kaiji-panel" style={{ flex: 1, padding: 16, overflowY: 'auto' }}>
                <div style={{ fontWeight: 900, color: '#fde047', marginBottom: 10 }}>近期战绩走势（最近 10 局）</div>
                {stats && stats.recentTrend.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {stats.recentTrend.map((r) => (
                      <div
                        key={r.index}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '6px 10px',
                          background: r.won ? 'rgba(22,163,74,0.18)' : 'rgba(220,38,38,0.15)',
                          borderLeft: `3px solid ${r.won ? '#4ade80' : '#f87171'}`,
                          fontSize: 13,
                        }}
                      >
                        <span>第 {r.index} 局 · {r.won ? '胜出' : '落败/流局'}</span>
                        <span style={{ fontWeight: 800, color: r.coinDelta >= 0 ? '#4ade80' : '#f87171' }}>
                          {r.coinDelta >= 0 ? `+${r.coinDelta}` : r.coinDelta} 金币
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ color: '#94a3b8', fontSize: 13 }}>还没有对局记录，快去开一局吧！</div>
                )}
              </div>
            </>
          )}

          {tab === 'history' && (
            <div className="kaiji-panel" style={{ flex: 1, padding: 14, overflowY: 'auto' }}>
              {replayError && (
                <div
                  style={{
                    marginBottom: 10,
                    padding: '8px 12px',
                    background: 'rgba(220,38,38,0.2)',
                    border: '1px solid #f87171',
                    color: '#fecaca',
                    fontSize: 12,
                    borderRadius: 4,
                  }}
                >
                  {replayError}
                </div>
              )}
              {history.length === 0 ? (
                <div style={{ color: '#94a3b8', textAlign: 'center', marginTop: 40 }}>暂无历史对局记录</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {history.map((h) => (
                    <div
                      key={h.matchId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        background: 'rgba(255,255,255,0.05)',
                        borderLeft: `4px solid ${h.isWinner ? '#fbbf24' : h.isDraw ? '#94a3b8' : '#e11d48'}`,
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 800, fontSize: 14 }}>
                          {h.isDraw ? '荒庄流局' : h.isWinner ? `和牌胜出 · ${h.totalFan}番` : `胜者：${h.winnerNickname} (${h.totalFan}番)`}
                        </div>
                        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                          房号 {h.roomCode} · {h.fans.slice(0, 3).map((f) => f.name).join(' / ') || '无番'} ·{' '}
                          {new Date(h.createdAt).toLocaleString('zh-CN')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                        <div style={{ fontWeight: 900, fontSize: 16, color: h.coinDelta >= 0 ? '#4ade80' : '#f87171' }}>
                          {h.coinDelta >= 0 ? `+${h.coinDelta}` : h.coinDelta} 金币
                        </div>
                        {h.hasReplay ? (
                          <button
                            data-testid={`replay-btn-${h.matchId}`}
                            className="kaiji-btn-primary"
                            style={{
                              padding: '5px 12px',
                              fontSize: 12,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                            disabled={loadingReplayId === h.matchId}
                            onClick={() => handleOpenReplay(h.matchId)}
                          >
                            <PlayCircle size={14} />
                            {loadingReplayId === h.matchId ? '加载中...' : '回放'}
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, color: '#64748b', padding: '4px 8px' }}>无回放</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="kaiji-panel" style={{ flex: 1, padding: 14, overflowY: 'auto' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {leaders.map((l) => {
                  const lc = CHARACTER_MAP[l.characterId] || CHARACTER_MAP.kaiji;
                  return (
                    <div
                      key={l.userId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 14px',
                        background: l.rank <= 3 ? 'rgba(251,191,36,0.12)' : 'rgba(255,255,255,0.04)',
                        border: l.rank === 1 ? '1px solid #fbbf24' : '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ width: 28, textAlign: 'center', fontWeight: 900, color: l.rank <= 3 ? '#fde047' : '#94a3b8' }}>
                          {l.rank <= 3 ? <Trophy size={16} color={l.rank === 1 ? '#fde047' : l.rank === 2 ? '#e2e8f0' : '#f59e0b'} /> : `#${l.rank}`}
                        </span>
                        <img src={lc.avatarUrl} alt={lc.name} style={{ width: 34, height: 34, objectFit: 'cover', objectPosition: 'top', borderRadius: 3 }} />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 14 }}>
                            {l.nickname} <span style={{ fontSize: 11, color: '#fbbf24' }}>[{l.rankName}]</span>
                          </div>
                          <div style={{ fontSize: 11, color: '#94a3b8' }}>
                            {l.totalGames}局 · 胜率 {l.winRate}% · 最高 {l.highestFan}番
                          </div>
                        </div>
                      </div>
                      <div style={{ fontWeight: 900, fontSize: 16, color: '#fde047' }}>
                        {l.coins.toLocaleString()} 金币
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      {activeReplay && (
        <ReplayOverlay
          replay={activeReplay}
          tileBackStyle={user.equippedTileBack}
          onClose={() => setActiveReplay(null)}
        />
      )}
    </LiveKaijiScene>
  );
};
