import React, { useMemo, useState } from 'react';
import {
  CHARACTER_MAP,
  RoomHandHistoryItem,
  RoomStateSnapshot,
  WIND_NAMES,
} from '@guobiao/shared';
import { Trophy, X } from 'lucide-react';
import { MahjongTile } from './MahjongTile';
import { useIsTablet } from '../hooks/useIsTablet';

interface RoomHistoryModalProps {
  room: RoomStateSnapshot;
  backStyle?: string;
  onClose: () => void;
}

const WIN_TYPE_LABEL: Record<string, string> = {
  self_draw: '自摸',
  discard: '点炮',
  robbing_kong: '抢杠和',
  kong_bloom: '杠上开花',
  last_tile: '海底捞月',
  draw: '荒庄流局',
};

export const RoomHistoryModal: React.FC<RoomHistoryModalProps> = ({
  room,
  backStyle,
  onClose,
}) => {
  const isTablet = useIsTablet();
  const history: RoomHandHistoryItem[] = room.handHistory || [];
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, history.length - 1));

  const safeIdx = Math.min(selectedIdx, Math.max(0, history.length - 1));
  const current: RoomHandHistoryItem | null = history[safeIdx] || null;

  // Cumulative net coin delta across all completed hands in this room
  const totals = useMemo(() => {
    const sums = [0, 0, 0, 0];
    for (const h of history) {
      for (let i = 0; i < 4; i++) {
        sums[i] += h.coinDeltas[i] || 0;
      }
    }
    return room.players.map((p) => ({
      seatIndex: p.seatIndex,
      nickname: p.nickname,
      characterId: p.characterId,
      totalDelta: sums[p.seatIndex] || 0,
    }));
  }, [history, room.players]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 92,
        background: 'rgba(4, 6, 14, 0.86)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isTablet ? 20 : 10,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="kaiji-panel"
        style={{
          width: 'min(860px, 96vw)',
          height: isTablet ? 'min(540px, 88vh)' : 'min(350px, 92vh)',
          padding: isTablet ? '14px 18px' : '9px 12px',
          border: '1.5px solid rgba(251,191,36,0.75)',
          display: 'flex',
          flexDirection: 'column',
          gap: isTablet ? 10 : 6,
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid rgba(251,191,36,0.28)',
            paddingBottom: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Trophy size={16} color="#fbbf24" />
            <span style={{ fontSize: isTablet ? 16 : 13.5, fontWeight: 900, color: '#fde047' }}>
              房间 {room.roomCode} · 本房对局战绩（已完成 {history.length} / {room.totalHands} 局）
            </span>
          </div>
          <button
            onClick={onClose}
            className="kaiji-btn-secondary"
            style={{ padding: '4px 10px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <X size={14} /> 关闭
          </button>
        </div>

        {/* Cumulative 4-Player Room Score Strip */}
        <div style={{ flexShrink: 0, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
          {totals.map((t) => {
            const c = CHARACTER_MAP[t.characterId] || CHARACTER_MAP.kaiji;
            return (
              <div
                key={t.seatIndex}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: isTablet ? '6px 10px' : '4px 7px',
                  borderRadius: 7,
                  background: t.seatIndex === room.mySeat ? 'rgba(250,204,21,0.14)' : 'rgba(15,23,42,0.82)',
                  border: t.seatIndex === room.mySeat ? '1px solid rgba(250,204,21,0.55)' : '1px solid rgba(148,163,184,0.22)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                  <img
                    src={c.avatarUrl}
                    alt={t.nickname}
                    style={{ width: 22, height: 22, borderRadius: 4, objectFit: 'cover', objectPosition: 'top', flexShrink: 0 }}
                  />
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.nickname}
                  </span>
                </div>
                <span
                  style={{
                    fontSize: isTablet ? 13 : 11.5,
                    fontWeight: 900,
                    color: t.totalDelta > 0 ? '#4ade80' : t.totalDelta < 0 ? '#fb7185' : '#94a3b8',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t.totalDelta > 0 ? `+${t.totalDelta.toLocaleString()}` : t.totalDelta.toLocaleString()}
                </span>
              </div>
            );
          })}
        </div>

        {history.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 13.5, fontWeight: 700 }}>
            当前房间尚未完成任何一局，打完第一局后即可在此查看每局输赢与赢家手牌。
          </div>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: isTablet ? '190px 1fr' : '150px 1fr', gap: 10, overflow: 'hidden' }}>
            {/* Left: Per-Hand Selector List */}
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5, paddingRight: 4 }}>
              {history.map((h, i) => {
                const active = i === safeIdx;
                const wName = h.winnerSeat !== null ? h.playerNicknames[h.winnerSeat] : '荒庄流局';
                return (
                  <button
                    key={h.handNumber}
                    onClick={() => setSelectedIdx(i)}
                    style={{
                      textAlign: 'left',
                      padding: isTablet ? '7px 10px' : '5px 8px',
                      borderRadius: 7,
                      cursor: 'pointer',
                      background: active ? 'rgba(202,138,4,0.28)' : 'rgba(15,23,42,0.8)',
                      border: active ? '1.5px solid #facc15' : '1px solid rgba(148,163,184,0.22)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, fontWeight: 900, color: active ? '#fef08a' : '#e2e8f0' }}>
                      <span>第 {h.handNumber} 局 ({WIND_NAMES[h.roundWind]})</span>
                      <span style={{ color: h.isDraw ? '#7dd3fc' : '#fbbf24' }}>
                        {h.isDraw ? '流局' : `${h.totalFan}番`}
                      </span>
                    </div>
                    <div style={{ fontSize: 10.5, color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.isDraw ? '牌山摸完 · 全员 ±0' : `${wName} · ${WIN_TYPE_LABEL[h.winType] || '和牌'}`}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right: Selected Hand Full Detail (Winner Hand + Fans + 4-Player Deltas) */}
            {current && (
              <div
                style={{
                  borderRadius: 10,
                  background: 'rgba(10, 14, 24, 0.9)',
                  border: '1px solid rgba(251,191,36,0.32)',
                  padding: isTablet ? '12px 14px' : '8px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 6,
                  overflow: 'hidden',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: isTablet ? 14.5 : 12.5, fontWeight: 900, color: '#fde047' }}>
                    第 {current.handNumber} 局 ·{' '}
                    {current.isDraw
                      ? '荒庄流局'
                      : `${current.playerNicknames[current.winnerSeat!]} ${WIN_TYPE_LABEL[current.winType] || '和牌'}（${current.totalFan} 番）`}
                  </div>
                  {!current.isDraw && current.loserSeat !== null && (
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#fda4af' }}>
                      点炮：{current.playerNicknames[current.loserSeat]}
                    </span>
                  )}
                </div>

                {/* Winner's Complete Hand Tiles */}
                {!current.isDraw ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: '#94a3b8' }}>赢家手牌与副露：</div>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 3 }}>
                      {current.winnerMelds.map((m, mi) => (
                        <div key={`hm-${mi}`} style={{ display: 'flex', gap: 1, marginRight: 5 }}>
                          {m.tiles.map((t, ti) => (
                            <MahjongTile
                              key={`hmt-${mi}-${ti}`}
                              code={t}
                              size={isTablet ? 'sm' : 'xs'}
                              backStyle={backStyle}
                            />
                          ))}
                        </div>
                      ))}
                      {current.winnerHand.map((t, hi) => (
                        <MahjongTile
                          key={`hh-${hi}-${t}`}
                          code={t}
                          size={isTablet ? 'sm' : 'xs'}
                          highlight={current.winningTile === t && hi === current.winnerHand.lastIndexOf(t)}
                          backStyle={backStyle}
                        />
                      ))}
                      {current.winnerFlowers.length > 0 && (
                        <div style={{ display: 'flex', gap: 1, marginLeft: 5 }}>
                          {current.winnerFlowers.map((fl, fi) => (
                            <MahjongTile key={`hfl-${fi}`} code={fl} size="xs" backStyle={backStyle} />
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Fan Tags */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                      {current.fans.map((f, fi) => (
                        <span
                          key={`hf-${fi}`}
                          style={{
                            fontSize: 10.5,
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'rgba(225,29,72,0.22)',
                            border: '1px solid rgba(251,191,36,0.45)',
                            color: '#fef08a',
                          }}
                        >
                          {f.name} {f.points}番{f.count > 1 ? `×${f.count}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: '#7dd3fc', padding: '14px 0', textAlign: 'center', fontWeight: 700 }}>
                    本局牌山摸完无人和牌，全员金币无增减。
                  </div>
                )}

                {/* Per-Player Coin Deltas for Selected Hand */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                  {current.playerNicknames.map((nick, sIdx) => {
                    const d = current.coinDeltas[sIdx] || 0;
                    const isW = current.winnerSeat === sIdx;
                    return (
                      <div
                        key={sIdx}
                        style={{
                          padding: '4px 7px',
                          borderRadius: 6,
                          background: isW ? 'rgba(22,163,74,0.22)' : 'rgba(15,23,42,0.85)',
                          border: isW ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.2)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 1,
                        }}
                      >
                        <span style={{ fontSize: 10.5, fontWeight: 800, color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {isW ? '👑 ' : ''}{nick}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 900, color: d > 0 ? '#4ade80' : d < 0 ? '#fb7185' : '#94a3b8' }}>
                          {d > 0 ? `+${d.toLocaleString()}` : d.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
