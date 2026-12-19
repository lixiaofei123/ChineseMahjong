import React from 'react';
import {
  AI_DIFFICULTY_LABELS,
  AiDifficulty,
  CHARACTER_MAP,
  RoomRules,
  RoomStateSnapshot,
  WIND_NAMES,
} from '@guobiao/shared';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { ArrowLeft, Bot, Copy, Play, Trash2 } from 'lucide-react';

interface RoomPrepPageProps {
  room: RoomStateSnapshot;
  lowPower: boolean;
  onLeave: () => void;
  onAddOrUpdateBot: (seatIndex: number, difficulty: AiDifficulty) => void;
  onRemoveSeat: (seatIndex: number) => void;
  onUpdateRules: (patch: Partial<RoomRules>) => void;
  onStartGame: () => void;
}

export const RoomPrepPage: React.FC<RoomPrepPageProps> = ({
  room,
  lowPower,
  onLeave,
  onAddOrUpdateBot,
  onRemoveSeat,
  onUpdateRules,
  onStartGame,
}) => {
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
            <button className="kaiji-btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 4 }} onClick={onLeave}>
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
          <div style={{ fontSize: 12, color: '#cbd5e1' }}>
            {isHost ? '你是房主：可自由配置每席 AI 难度与规则' : '等待房主开始牌局…'}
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
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                      <img
                        src={cdef.avatarUrl}
                        alt={cdef.name}
                        style={{
                          width: 56,
                          height: 56,
                          objectFit: 'cover',
                          objectPosition: 'top',
                          borderRadius: 4,
                          border: `2px solid ${cdef.accentColor}`,
                          background: '#0f172a',
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 900, fontSize: 14, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.nickname}
                        </div>
                        <div style={{ fontSize: 11, color: '#fbbf24', marginTop: 2 }}>
                          金币 {p.coins.toLocaleString()}
                        </div>
                        {p.isBot && (
                          <div style={{ marginTop: 6 }}>
                            {isHost ? (
                              <select
                                value={p.aiDifficulty || 'intermediate'}
                                onChange={(e) => onAddOrUpdateBot(p.seatIndex, e.target.value as AiDifficulty)}
                                style={{
                                  width: '100%',
                                  padding: '3px 6px',
                                  fontSize: 11,
                                  background: '#0f172a',
                                  color: '#fde047',
                                  border: '1px solid #fbbf24',
                                }}
                              >
                                <option value="beginner">入门AI</option>
                                <option value="intermediate">进阶AI</option>
                                <option value="master">大师AI</option>
                              </select>
                            ) : (
                              <span style={{ fontSize: 11, color: '#38bdf8', fontWeight: 800 }}>
                                {AI_DIFFICULTY_LABELS[p.aiDifficulty || 'intermediate']}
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
                        <div style={{ display: 'flex', gap: 6 }}>
                          {(['beginner', 'intermediate', 'master'] as AiDifficulty[]).map((diff) => (
                            <button
                              key={diff}
                              onClick={() => onAddOrUpdateBot(p.seatIndex, diff)}
                              className="kaiji-btn-secondary"
                              style={{ padding: '4px 7px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 3 }}
                            >
                              <Bot size={12} />
                              <span>{AI_DIFFICULTY_LABELS[diff]}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Rule Settings Panel */}
          <div className="kaiji-panel" style={{ flex: 0.9, padding: 14, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontWeight: 900, fontSize: 16, color: '#fde047', borderBottom: '1px solid rgba(251,191,36,0.25)', paddingBottom: 8, marginBottom: 12 }}>
                牌局规则设置
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 11, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>局数选择</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {([1, 4] as const).map((c) => (
                      <button
                        key={c}
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ circles: c })}
                        className={room.rules.circles === c ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                        style={{ padding: '4px 10px', fontSize: 12 }}
                      >
                        {c === 1 ? '东风一圈(4局)' : '四圈完整(16局)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>每番底分</span>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {[0, 10, 50, 100].map((bet) => (
                      <button
                        key={bet}
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ baseBet: bet })}
                        className={room.rules.baseBet === bet ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                        style={{ padding: '4px 8px', fontSize: 11 }}
                      >
                        {bet === 0 ? '0练习' : `${bet}金`}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>出牌时限</span>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {([15, 30, 60, 120, 300] as const).map((sec) => (
                      <button
                        key={sec}
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ turnTimeoutSec: sec })}
                        className={room.rules.turnTimeoutSec === sec ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                        style={{ padding: '4px 7px', fontSize: 11 }}
                      >
                        {sec}秒
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>起胡番数</span>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {([1, 2, 4, 8] as const).map((fan) => (
                      <button
                        key={fan}
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ minFan: fan })}
                        className={room.rules.minFan === fan ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                        style={{ padding: '4px 9px', fontSize: 11 }}
                      >
                        {fan}番
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>补花规则</span>
                  <button
                    disabled={!isHost}
                    onClick={() => onUpdateRules({ includeFlowers: !room.rules.includeFlowers })}
                    className={room.rules.includeFlowers ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                    style={{ padding: '4px 12px', fontSize: 12 }}
                  >
                    {room.rules.includeFlowers ? '含8花牌 (144张)' : '不含花牌 (136张)'}
                  </button>
                </div>
              </div>
            </div>

            {isHost ? (
              <button
                onClick={onStartGame}
                className="kaiji-btn-primary"
                style={{
                  width: '100%',
                  padding: '12px 0',
                  fontSize: 17,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Play size={18} />
                <span>开始牌局（空位自动补AI）</span>
              </button>
            ) : (
              <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>等待房主点击开始牌局…</div>
            )}
          </div>
        </div>
      </div>
    </LiveKaijiScene>
  );
};
