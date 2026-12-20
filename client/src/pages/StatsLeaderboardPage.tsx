import React, { useEffect, useState } from 'react';
import { CHARACTER_MAP, CharacterId, MatchReplayData, UserProfile } from '@guobiao/shared';
import { apiFetch } from '../api';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { ReplayOverlay } from './ReplayOverlay';
import { ArrowLeft, Flame, PlayCircle, Sparkles, Trophy } from 'lucide-react';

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

type LeaderboardSort = 'winRate' | 'totalGames' | 'highestFan';

interface LeaderRow {
  rank: number;
  userId: string;
  nickname: string;
  coins: number;
  totalGames: number;
  totalWins: number;
  winRate: number;
  highestFan: number;
  highestFanName?: string;
  characterId: CharacterId;
  rankName: string;
}

export const StatsLeaderboardPage: React.FC<StatsLeaderboardPageProps> = ({ user, lowPower, onBack }) => {
  const [tab, setTab] = useState<'stats' | 'history' | 'leaderboard'>('stats');
  const [lbSort, setLbSort] = useState<LeaderboardSort>('winRate');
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
  }, []);

  useEffect(() => {
    apiFetch<{ leaderboard: LeaderRow[] }>(`/api/player/leaderboard?sort=${lbSort}`)
      .then((r) => setLeaders(r.leaderboard))
      .catch(() => {});
  }, [lbSort]);

  const cdef = CHARACTER_MAP[user.equippedCharacter] || CHARACTER_MAP.kaiji;
  const histWins = history.filter((h) => h.isWinner).length;
  const histDraws = history.filter((h) => h.isDraw).length;
  const histLosses = history.length - histWins - histDraws;

  return (
    <LiveKaijiScene characterId={user.equippedCharacter} lowPower={lowPower} showCharacter={false}>
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', padding: '26px 18px 12px', gap: 10 }}>
        {/* Top Nav Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <button className="kaiji-btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12.5 }} onClick={onBack}>
            <ArrowLeft size={15} /> 返回大厅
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
                style={{ padding: '6px 18px', fontSize: 13 }}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ width: 84 }} />
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 14 }}>
          {/* ==================== 1. 个人战绩 ==================== */}
          {tab === 'stats' && (
            <>
              <div
                className="kaiji-panel"
                style={{
                  width: 280,
                  padding: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  background: 'linear-gradient(165deg, rgba(16,20,34,0.95), rgba(8,10,18,0.97))',
                  border: '1.5px solid rgba(251,191,36,0.55)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img
                    src={cdef.avatarUrl}
                    alt={cdef.name}
                    style={{ width: 60, height: 60, objectFit: 'cover', objectPosition: 'top', borderRadius: 6, border: '2px solid #fbbf24' }}
                  />
                  <div>
                    <div style={{ fontWeight: 900, fontSize: 17, color: '#fff' }}>{user.nickname}</div>
                    <div style={{ fontSize: 12, color: '#fde047', fontWeight: 800 }}>{stats?.rankName || user.rankName}</div>
                    <div style={{ fontSize: 12, color: '#4ade80', fontWeight: 800 }}>金币：{user.coins.toLocaleString()}</div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[
                    ['总对局', `${stats?.totalGames ?? 0} 局`],
                    ['胜率', `${stats?.winRate ?? 0}%`],
                    ['自摸率', `${stats?.selfDrawRate ?? 0}%`],
                    ['最高番', `${stats?.highestFan ?? 0}番`],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      style={{
                        background: 'linear-gradient(135deg, rgba(30,41,59,0.72), rgba(15,23,42,0.9))',
                        padding: 8,
                        borderRadius: 6,
                        border: '1px solid rgba(251,191,36,0.22)',
                        borderLeft: '3px solid #e11d48',
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{k}</div>
                      <div style={{ fontSize: 16, fontWeight: 900, color: '#fde047' }}>{v}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1' }}>
                  生涯最高番型：<strong style={{ color: '#fbbf24' }}>{stats?.highestFanName || '暂无'}</strong>
                </div>
              </div>

              <div
                className="kaiji-panel"
                style={{
                  flex: 1,
                  padding: 14,
                  overflowY: 'auto',
                  background: 'linear-gradient(165deg, rgba(16,20,34,0.95), rgba(8,10,18,0.97))',
                  border: '1.5px solid rgba(251,191,36,0.48)',
                }}
              >
                <div style={{ fontWeight: 900, color: '#fde047', marginBottom: 10, fontSize: 14 }}>近期战绩走势（最近 10 局）</div>
                {stats && stats.recentTrend.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {stats.recentTrend.map((r) => (
                      <div
                        key={r.index}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '7px 12px',
                          borderRadius: 7,
                          background: r.won
                            ? 'linear-gradient(90deg, rgba(22,163,74,0.22), rgba(15,23,42,0.86) 45%)'
                            : 'linear-gradient(90deg, rgba(225,29,72,0.2), rgba(15,23,42,0.86) 45%)',
                          border: `1px solid ${r.won ? 'rgba(74,222,128,0.35)' : 'rgba(248,113,113,0.3)'}`,
                          fontSize: 13,
                        }}
                      >
                        <span style={{ fontWeight: 800 }}>第 {r.index} 局 · {r.won ? '胜出' : '落败/流局'}</span>
                        <span style={{ fontWeight: 900, color: r.coinDelta >= 0 ? '#4ade80' : '#fb7185' }}>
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

          {/* ==================== 2. 对局历史（Kaiji 暗黑金红战报卡片风格） ==================== */}
          {tab === 'history' && (
            <div
              className="kaiji-panel"
              style={{
                flex: 1,
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                background: 'linear-gradient(165deg, rgba(16,18,30,0.95), rgba(8,9,16,0.97))',
                border: '1.5px solid rgba(251,191,36,0.58)',
                boxShadow: '0 14px 40px rgba(0,0,0,0.78), inset 0 0 28px rgba(251,191,36,0.06)',
                overflow: 'hidden',
              }}
            >
              {/* Summary Strip */}
              <div
                style={{
                  flexShrink: 0,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 12px',
                  borderRadius: 8,
                  background: 'linear-gradient(90deg, rgba(127,29,29,0.42), rgba(15,23,42,0.88) 55%, rgba(120,53,15,0.35))',
                  border: '1px solid rgba(251,191,36,0.35)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
                    绝命战报档案
                  </span>
                  <span style={{ fontSize: 11, color: '#cbd5e1' }}>最近 {history.length} 局记录</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, fontWeight: 800 }}>
                  <span style={{ color: '#4ade80' }}>胜 {histWins}</span>
                  <span style={{ color: '#fb7185' }}>负 {histLosses}</span>
                  <span style={{ color: '#7dd3fc' }}>流局 {histDraws}</span>
                </div>
              </div>

              {replayError && (
                <div
                  style={{
                    flexShrink: 0,
                    padding: '6px 12px',
                    background: 'rgba(220,38,38,0.22)',
                    border: '1px solid #f87171',
                    color: '#fecaca',
                    fontSize: 12,
                    borderRadius: 6,
                  }}
                >
                  {replayError}
                </div>
              )}

              {history.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 13.5 }}>
                  暂无历史对局记录
                </div>
              ) : (
                <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 4 }}>
                  {history.map((h) => {
                    const isWin = h.isWinner;
                    const isDraw = h.isDraw;
                    const stampText = isDraw ? '流' : isWin ? '胜' : '负';
                    const stampBg = isDraw
                      ? 'linear-gradient(135deg, #0369a1, #1e3a8a)'
                      : isWin
                      ? 'linear-gradient(135deg, #d97706, #f59e0b, #fde047)'
                      : 'linear-gradient(135deg, #881337, #e11d48)';
                    const cardBg = isDraw
                      ? 'linear-gradient(105deg, rgba(14,116,144,0.22) 0%, rgba(13,18,32,0.92) 32%, rgba(9,13,24,0.95) 100%)'
                      : isWin
                      ? 'linear-gradient(105deg, rgba(202,138,4,0.22) 0%, rgba(15,23,42,0.92) 34%, rgba(10,14,26,0.95) 100%)'
                      : 'linear-gradient(105deg, rgba(159,18,57,0.22) 0%, rgba(15,18,30,0.92) 34%, rgba(10,12,22,0.95) 100%)';
                    const cardBorder = isDraw
                      ? 'rgba(56,189,248,0.4)'
                      : isWin
                      ? 'rgba(250,204,21,0.52)'
                      : 'rgba(244,63,94,0.38)';

                    return (
                      <div
                        key={h.matchId}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '9px 14px',
                          borderRadius: 10,
                          background: cardBg,
                          border: `1px solid ${cardBorder}`,
                          boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
                          gap: 12,
                        }}
                      >
                        {/* Left: Slanted Stamp + Match Details */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              flexShrink: 0,
                              transform: 'skewX(-10deg)',
                              borderRadius: 7,
                              background: stampBg,
                              border: `1.5px solid ${isWin ? '#fef08a' : isDraw ? '#7dd3fc' : '#fda4af'}`,
                              boxShadow: isWin ? '0 0 14px rgba(250,204,21,0.45)' : '0 2px 10px rgba(0,0,0,0.5)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <span
                              style={{
                                transform: 'skewX(10deg)',
                                fontSize: 16,
                                fontWeight: 900,
                                color: isWin ? '#1c1917' : '#fff',
                              }}
                            >
                              {stampText}
                            </span>
                          </div>

                          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 900, fontSize: 14, color: isWin ? '#fef08a' : '#f8fafc' }}>
                                {isDraw ? '荒庄流局' : isWin ? '和牌胜出' : `胜者：${h.winnerNickname || '对手'}`}
                              </span>
                              {!isDraw && (
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 900,
                                    padding: '1px 7px',
                                    borderRadius: 4,
                                    background: isWin ? 'rgba(234,179,8,0.25)' : 'rgba(225,29,72,0.28)',
                                    border: `1px solid ${isWin ? '#facc15' : '#fb7185'}`,
                                    color: isWin ? '#fde047' : '#fecdd3',
                                  }}
                                >
                                  {h.totalFan} 番
                                </span>
                              )}
                              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                                房号 {h.roomCode} · {new Date(h.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>

                            {/* Styled Fan Chips */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                              {h.fans.length > 0 ? (
                                h.fans.slice(0, 4).map((f, fi) => (
                                  <span
                                    key={fi}
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 800,
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      background: 'rgba(15,23,42,0.85)',
                                      border: '1px solid rgba(251,191,36,0.32)',
                                      color: '#fde68a',
                                    }}
                                  >
                                    {f.name}
                                  </span>
                                ))
                              ) : (
                                <span style={{ fontSize: 10.5, color: '#64748b' }}>牌山摸完 · 无番结算</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Coin Delta + Replay CTA */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                          <div
                            style={{
                              fontWeight: 900,
                              fontSize: 16,
                              minWidth: 88,
                              textAlign: 'right',
                              color: h.coinDelta > 0 ? '#4ade80' : h.coinDelta < 0 ? '#fb7185' : '#94a3b8',
                              textShadow: h.coinDelta > 0 ? '0 0 10px rgba(74,222,128,0.35)' : undefined,
                            }}
                          >
                            {h.coinDelta > 0 ? `+${h.coinDelta.toLocaleString()}` : h.coinDelta.toLocaleString()} 金
                          </div>
                          {h.hasReplay ? (
                            <button
                              data-testid={`replay-btn-${h.matchId}`}
                              className="kaiji-btn-primary"
                              style={{
                                padding: '6px 13px',
                                fontSize: 12,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                              disabled={loadingReplayId === h.matchId}
                              onClick={() => handleOpenReplay(h.matchId)}
                            >
                              <PlayCircle size={14} />
                              {loadingReplayId === h.matchId ? '加载中...' : '复盘回放'}
                            </button>
                          ) : (
                            <span style={{ fontSize: 11, color: '#64748b', padding: '4px 8px' }}>无回放</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ==================== 3. 全服排行榜（胜率 / 总对局 / 最高番数 三榜切换） ==================== */}
          {tab === 'leaderboard' && (
            <div
              className="kaiji-panel"
              style={{
                flex: 1,
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                background: 'linear-gradient(165deg, rgba(16,18,30,0.95), rgba(8,9,16,0.97))',
                border: '1.5px solid rgba(251,191,36,0.58)',
                overflow: 'hidden',
              }}
            >
              {/* 3 Ranking Mode Sub-Tabs (NO Coins Ranking!) */}
              <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  {([
                    ['winRate', '胜率榜', Trophy],
                    ['totalGames', '总对局榜', Flame],
                    ['highestFan', '最高番数榜', Sparkles],
                  ] as const).map(([key, label, IconComp]) => {
                    const active = lbSort === key;
                    return (
                      <button
                        key={key}
                        onClick={() => setLbSort(key)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '6px 14px',
                          borderRadius: 8,
                          cursor: 'pointer',
                          fontSize: 12.5,
                          fontWeight: 900,
                          border: active ? '1.5px solid #fef08a' : '1px solid rgba(148,163,184,0.35)',
                          background: active
                            ? 'linear-gradient(90deg, #991b1b, #e11d48, #d97706)'
                            : 'rgba(15,23,42,0.85)',
                          color: active ? '#fff' : '#cbd5e1',
                          boxShadow: active ? '0 4px 14px rgba(225,29,72,0.45)' : 'none',
                        }}
                      >
                        <IconComp size={14} color={active ? '#fef08a' : '#94a3b8'} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>
                  {lbSort === 'winRate'
                    ? '按生涯胜率从高到低排序'
                    : lbSort === 'totalGames'
                    ? '按累计对局场次从高到低排序'
                    : '按单局最高和牌番数从高到低排序'}
                </span>
              </div>

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7, paddingRight: 4 }}>
                {leaders.map((l) => {
                  const lc = CHARACTER_MAP[l.characterId] || CHARACTER_MAP.kaiji;
                  const isMe = l.userId === user.id;
                  const topBadgeColor =
                    l.rank === 1 ? '#fde047' : l.rank === 2 ? '#e2e8f0' : l.rank === 3 ? '#f59e0b' : '#94a3b8';

                  return (
                    <div
                      key={l.userId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 14px',
                        borderRadius: 10,
                        background: isMe
                          ? 'linear-gradient(95deg, rgba(202,138,4,0.26), rgba(15,23,42,0.92) 48%)'
                          : l.rank <= 3
                          ? 'linear-gradient(95deg, rgba(251,191,36,0.14), rgba(15,23,42,0.9) 45%)'
                          : 'rgba(15,23,42,0.78)',
                        border: isMe
                          ? '1.5px solid #facc15'
                          : l.rank === 1
                          ? '1px solid rgba(250,204,21,0.65)'
                          : '1px solid rgba(148,163,184,0.2)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                        <div
                          style={{
                            width: 30,
                            height: 28,
                            borderRadius: 6,
                            transform: 'skewX(-8deg)',
                            background: l.rank <= 3 ? 'rgba(250,204,21,0.18)' : 'rgba(255,255,255,0.04)',
                            border: `1px solid ${l.rank <= 3 ? topBadgeColor : 'rgba(148,163,184,0.22)'}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <span style={{ transform: 'skewX(8deg)', fontWeight: 900, fontSize: 12.5, color: topBadgeColor }}>
                            {l.rank <= 3 ? <Trophy size={14} color={topBadgeColor} /> : `#${l.rank}`}
                          </span>
                        </div>
                        <img
                          src={lc.avatarUrl}
                          alt={lc.name}
                          style={{ width: 36, height: 36, objectFit: 'cover', objectPosition: 'top', borderRadius: 5, border: `1.5px solid ${lc.accentColor}` }}
                        />
                        <div>
                          <div style={{ fontWeight: 900, fontSize: 14, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{l.nickname}{isMe ? ' (我)' : ''}</span>
                            <span style={{ fontSize: 10.5, fontWeight: 800, color: '#fde047', padding: '0 5px', borderRadius: 4, background: 'rgba(225,29,72,0.45)' }}>
                              {l.rankName}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                            总对局 {l.totalGames} 局 · 胜 {l.totalWins} 局 · 胜率 {l.winRate}% · 最高 {l.highestFan} 番
                            {l.highestFanName ? ` (${l.highestFanName})` : ''}
                          </div>
                        </div>
                      </div>

                      {/* Highlighted Primary Ranking Metric (NO Coins!) */}
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        {lbSort === 'winRate' ? (
                          <div style={{ fontWeight: 900, fontSize: 18, color: '#4ade80' }}>
                            {l.winRate}%
                            <span style={{ fontSize: 11, color: '#94a3b8', marginLeft: 4 }}>胜率</span>
                          </div>
                        ) : lbSort === 'totalGames' ? (
                          <div style={{ fontWeight: 900, fontSize: 18, color: '#38bdf8' }}>
                            {l.totalGames}
                            <span style={{ fontSize: 11, color: '#94a3b8', marginLeft: 4 }}>局</span>
                          </div>
                        ) : (
                          <div style={{ fontWeight: 900, fontSize: 18, color: '#fde047' }}>
                            {l.highestFan}
                            <span style={{ fontSize: 11, color: '#94a3b8', marginLeft: 4 }}>番</span>
                          </div>
                        )}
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
