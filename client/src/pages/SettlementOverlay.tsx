import React, { useEffect, useState } from 'react';
import {
  CHARACTER_MAP,
  RoomStateSnapshot,
  RoundSettlement,
  WIND_NAMES,
} from '@guobiao/shared';
import { MahjongTile } from '../components/MahjongTile';
import { AlertTriangle, Coins } from 'lucide-react';

interface SettlementOverlayProps {
  room: RoomStateSnapshot;
  settlement: RoundSettlement;
  onNextRound: () => void;
  onBackToLobby: () => void;
  onOpenRoomHistory?: () => void;
}

export const SettlementOverlay: React.FC<SettlementOverlayProps> = ({
  room,
  settlement,
  onNextRound,
  onBackToLobby,
  onOpenRoomHistory,
}) => {
  const [displayFan, setDisplayFan] = useState(0);
  const [countdown, setCountdown] = useState(settlement.nextRoundCountdownSec);

  // Rolling total fan number effect
  useEffect(() => {
    if (settlement.isDraw) return;
    let cur = 0;
    const target = settlement.totalFan;
    const step = Math.max(1, Math.ceil(target / 20));
    const timer = window.setInterval(() => {
      cur = Math.min(target, cur + step);
      setDisplayFan(cur);
      if (cur >= target) clearInterval(timer);
    }, 35);
    return () => clearInterval(timer);
  }, [settlement.isDraw, settlement.totalFan]);

  useEffect(() => {
    if (settlement.isMatchOver || countdown <= 0) return;
    const t = window.setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [settlement.isMatchOver, countdown]);

  const winner = settlement.winnerSeat !== null ? room.players[settlement.winnerSeat] : null;
  const winnerChar = winner ? CHARACTER_MAP[winner.characterId] : CHARACTER_MAP.kaiji;
  const winTypeLabels: Record<string, string> = {
    self_draw: '自摸 · 完胜!',
    discard: '点炮 · 绝杀!',
    robbing_kong: '抢杠和 · 截击!',
    kong_bloom: '杠上开花!',
    last_tile: '海底绝杀!',
    draw: '荒庄流局',
  };

  if (settlement.isDraw) {
    const dealer = room.players[room.dealerSeat] || room.players[0];
    const dealerChar = dealer ? CHARACTER_MAP[dealer.characterId] || CHARACTER_MAP.kaiji : CHARACTER_MAP.kaiji;
    const tingCount = room.players.filter((p) => p.isTing).length;

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 75,
          background:
            'radial-gradient(circle at 24% 48%, rgba(30, 58, 138, 0.56) 0%, rgba(15, 23, 42, 0.93) 48%, rgba(7, 9, 15, 0.97) 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 12,
          overflow: 'hidden',
        }}
      >
        {/* Subtle diagonal mist streaks */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            opacity: 0.2,
            backgroundImage:
              'repeating-linear-gradient(-25deg, transparent 0px, transparent 28px, rgba(148,163,184,0.16) 28px, rgba(148,163,184,0.16) 30px)',
          }}
        />

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            width: '100%',
            maxWidth: 920,
            height: 'min(94vh, 460px)',
            display: 'flex',
            gap: 12,
            alignItems: 'center',
          }}
        >
          {/* Left: Dealer Portrait in cool mist lighting + Draw Stamp */}
          <div style={{ width: 186, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ position: 'relative', width: 174, height: 196, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
              <div
                style={{
                  position: 'absolute',
                  inset: 10,
                  borderRadius: '50%',
                  border: '1.5px dashed rgba(125,211,252,0.42)',
                  background: 'radial-gradient(circle, rgba(56,189,248,0.16), transparent 72%)',
                }}
              />
              <img
                src={dealerChar.portraitUrl}
                alt={dealerChar.name}
                style={{
                  position: 'relative',
                  zIndex: 2,
                  height: 192,
                  objectFit: 'contain',
                  filter: 'saturate(0.55) contrast(1.06) drop-shadow(0 0 18px rgba(56,189,248,0.45))',
                }}
              />
            </div>
            <div
              className="animate-stamp"
              style={{
                position: 'relative',
                zIndex: 4,
                marginTop: -14,
                padding: '5px 18px',
                background: 'linear-gradient(135deg, #1e293b 0%, #0369a1 52%, #0f172a 100%)',
                border: '2px solid #7dd3fc',
                transform: 'skewX(-8deg)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.72), 0 0 20px rgba(56,189,248,0.45)',
              }}
            >
              <span
                style={{
                  display: 'block',
                  transform: 'skewX(8deg)',
                  fontWeight: 900,
                  fontSize: 19,
                  letterSpacing: 3,
                  color: '#e0f2fe',
                  textShadow: '0 2px 8px #000',
                }}
              >
                荒庄 · 流局
              </span>
            </div>
            <div
              style={{
                marginTop: 7,
                fontSize: 10.5,
                color: '#bae6fd',
                textAlign: 'center',
                lineHeight: 1.4,
                padding: '4px 8px',
                background: 'rgba(15,23,42,0.72)',
                border: '1px solid rgba(125,211,252,0.24)',
                borderRadius: 6,
              }}
            >
              「牌山已尽，本局无人和牌。
              <br />
              下一局重新洗牌再战！」
            </div>
          </div>

          {/* Right: Summary Strip + 4-Player Full Revealed Hands (Zero Scrollbar!) */}
          <div
            className="kaiji-panel"
            style={{
              flex: 1,
              minWidth: 0,
              height: '100%',
              padding: '9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              border: '1.5px solid rgba(125,211,252,0.52)',
              boxShadow: '0 14px 40px rgba(0,0,0,0.78), inset 0 0 24px rgba(14,165,233,0.08)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                flexShrink: 0,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid rgba(125,211,252,0.28)',
                paddingBottom: 5,
              }}
            >
              <div style={{ fontSize: 14.5, fontWeight: 900, color: '#bae6fd' }}>
                本局荒庄（牌山摸完 · 四家亮牌）
              </div>
              <div
                style={{
                  fontSize: 10.5,
                  color: '#94a3b8',
                  background: 'rgba(255,255,255,0.06)',
                  padding: '2px 8px',
                  borderRadius: 999,
                }}
              >
                {WIND_NAMES[room.roundWind]}风圈 · 第 {room.handNumber} / {room.totalHands} 局
              </div>
            </div>

            {/* Top 3-Stat Strip */}
            <div style={{ flexShrink: 0, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              <div style={{ background: 'rgba(2,6,23,0.58)', border: '1px solid rgba(125,211,252,0.22)', borderRadius: 6, padding: '4px 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>牌山剩余</span>
                <span style={{ fontSize: 12.5, fontWeight: 900, color: '#38bdf8' }}>0 张</span>
              </div>
              <div style={{ background: 'rgba(2,6,23,0.58)', border: '1px solid rgba(125,211,252,0.22)', borderRadius: 6, padding: '4px 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>本局听牌</span>
                <span style={{ fontSize: 12.5, fontWeight: 900, color: '#fde047' }}>{tingCount} 人报听</span>
              </div>
              <div style={{ background: 'rgba(2,6,23,0.58)', border: '1px solid rgba(125,211,252,0.22)', borderRadius: 6, padding: '4px 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>金币结算</span>
                <span style={{ fontSize: 12.5, fontWeight: 900, color: '#e0f2fe' }}>全员 ±0</span>
              </div>
            </div>

            {/* Bottom-Right: 4-Player Hands using authentic vertical MahjongTile (auto-scaled, zero overflow/scrollbar) */}
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 5, overflow: 'hidden' }}>
              {room.players.map((p) => {
                const isDealer = p.seatIndex === room.dealerSeat;
                const handTiles = p.hand || [];
                const meldTileCount = p.melds.reduce((acc, m) => acc + m.tiles.length, 0);
                const flowerCount = p.flowers.length;
                const totalTiles = meldTileCount + handTiles.length + flowerCount;
                const sepCount = (p.melds.length > 0 ? 1 : 0) + (flowerCount > 0 ? 1 : 0);
                // xs tile = 24px wide; dynamically scale down only when a player has many kongs/flowers so it NEVER overflows
                const estWidth = totalTiles * 25 + p.melds.length * 4 + sepCount * 9;
                const fitScale = estWidth > 445 ? Math.max(0.68, 445 / estWidth) : 1;

                return (
                  <div
                    key={p.seatIndex}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '3px 8px',
                      background: p.isTing
                        ? 'linear-gradient(90deg, rgba(136,19,55,0.28), rgba(15,23,42,0.8) 42%)'
                        : 'rgba(15,23,42,0.72)',
                      border: p.isTing ? '1px solid rgba(244,63,94,0.55)' : '1px solid rgba(148,163,184,0.2)',
                      borderRadius: 6,
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{ width: 98, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 800, color: '#f8fafc' }}>
                        <span
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: 3,
                            background: isDealer ? '#be123c' : '#334155',
                            color: '#fef08a',
                            fontSize: 9.5,
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {WIND_NAMES[p.wind]}
                        </span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.nickname}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9.5, color: '#94a3b8' }}>
                        {p.isTing ? (
                          <span style={{ fontSize: 9, padding: '0 4px', borderRadius: 3, background: '#e11d48', color: '#fff', fontWeight: 800 }}>
                            听牌
                          </span>
                        ) : (
                          <span>未听牌</span>
                        )}
                        {!settlement.isMatchOver && !p.isBot && (
                          <span
                            style={{
                              fontSize: 9,
                              padding: '0 4px',
                              borderRadius: 999,
                              background: p.ready ? 'rgba(22,163,74,0.88)' : 'rgba(71,85,105,0.85)',
                              color: '#fff',
                              fontWeight: 700,
                            }}
                          >
                            {p.ready ? '准备中' : '未准备'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', display: 'flex', alignItems: 'center' }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          flexWrap: 'nowrap',
                          transform: fitScale < 1 ? `scale(${fitScale.toFixed(3)})` : undefined,
                          transformOrigin: 'left center',
                        }}
                      >
                        {p.melds.length > 0 && (
                          <>
                            {p.melds.map((m, mi) => (
                              <div key={mi} style={{ display: 'flex', gap: 1, flexShrink: 0 }}>
                                {m.tiles.map((t, ti) => (
                                  <MahjongTile key={`${mi}-${ti}-${t}`} code={t} size="xs" />
                                ))}
                              </div>
                            ))}
                            <div style={{ width: 1, height: 26, background: 'rgba(125,211,252,0.28)', flexShrink: 0 }} />
                          </>
                        )}

                        <div style={{ display: 'flex', gap: 1, flexShrink: 0 }}>
                          {handTiles.map((t, hi) => (
                            <MahjongTile key={`h-${hi}-${t}`} code={t} size="xs" />
                          ))}
                        </div>

                        {p.flowers.length > 0 && (
                          <>
                            <div style={{ width: 1, height: 26, background: 'rgba(125,211,252,0.28)', flexShrink: 0 }} />
                            <div style={{ display: 'flex', gap: 1, flexShrink: 0 }}>
                              {p.flowers.map((fl, fi) => (
                                <MahjongTile key={`f-${fi}-${fl}`} code={fl} size="xs" />
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pinned Bottom Action Bar */}
            <div
              style={{
                flexShrink: 0,
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10,
                paddingTop: 6,
                borderTop: '1px solid rgba(125,211,252,0.24)',
              }}
            >
              <button className="kaiji-btn-secondary" style={{ padding: '6px 18px', fontSize: 12.5 }} onClick={onBackToLobby}>
                退出返回大厅
              </button>
              {!settlement.isMatchOver && (() => {
                const myReady = Boolean(room.players[room.mySeat]?.ready);
                return (
                  <button
                    className={myReady ? 'kaiji-btn-secondary' : 'kaiji-btn-primary'}
                    disabled={myReady}
                    style={{
                      padding: '6px 22px',
                      fontSize: 12.5,
                      opacity: myReady ? 0.78 : 1,
                      background: myReady ? undefined : 'linear-gradient(135deg, #0284c7, #0f4c3a)',
                      borderColor: myReady ? undefined : '#7dd3fc',
                    }}
                    onClick={onNextRound}
                  >
                    {myReady ? '已准备 · 等待其他真人玩家…' : '准备下一局'}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 75,
        background: 'radial-gradient(circle at 30% 50%, rgba(136,19,55,0.65), rgba(9,9,14,0.94) 75%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          maxHeight: '92vh',
          display: 'flex',
          gap: 16,
          alignItems: 'center',
        }}
      >
        {/* Left: Winning Character Celebration */}
        {winner && (
          <div style={{ width: 220, display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
            <img
              src={winnerChar.portraitUrl}
              alt={winnerChar.name}
              className="living-character"
              style={{
                height: 240,
                objectFit: 'contain',
                ['--char-glow' as string]: winnerChar.accentColor,
              }}
            />
            <div
              className="animate-stamp"
              style={{
                marginTop: -18,
                padding: '6px 18px',
                background: 'linear-gradient(135deg, #be123c, #f59e0b)',
                border: '2px solid #fef08a',
                fontWeight: 900,
                fontSize: 22,
                color: '#fff',
                textShadow: '0 2px 8px #000',
              }}
            >
              {winTypeLabels[settlement.winType]}
            </div>
            <div style={{ fontSize: 12, color: '#fef3c7', marginTop: 6, textAlign: 'center' }}>
              「{winnerChar.winQuote}」
            </div>
          </div>
        )}

        {/* Right: Detailed Fan & Coin Settlement Board (Pinned footer buttons always visible!) */}
        <div
          className="kaiji-panel"
          style={{
            flex: 1,
            padding: '10px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            maxHeight: '92vh',
            overflow: 'hidden',
          }}
        >
          <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.3)', paddingBottom: 6 }}>
            <div style={{ fontSize: 16, fontWeight: 900, color: '#fde047' }}>
              {settlement.isDraw ? '本局荒庄（牌墙摸完）' : `和牌结算 · 胜者：${winner?.nickname}`}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              第 {room.handNumber} / {room.totalHands} 局
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 2 }}>

          {/* Winning 14 tiles */}
          {!settlement.isDraw && (
            <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center', background: 'rgba(0,0,0,0.35)', padding: 8 }}>
              {settlement.winnerMelds.map((m, mi) => (
                <div key={mi} style={{ display: 'flex', gap: 1, marginRight: 6 }}>
                  {m.tiles.map((t, ti) => (
                    <MahjongTile key={`${mi}-${ti}`} code={t} size="xs" />
                  ))}
                </div>
              ))}
              {settlement.winnerHand.map((t, idx) => (
                <MahjongTile
                  key={`${t}-${idx}`}
                  code={t}
                  size="sm"
                  highlight={t === settlement.winningTile && idx === settlement.winnerHand.lastIndexOf(t)}
                />
              ))}
              {settlement.winnerFlowers.length > 0 && (
                <div style={{ marginLeft: 8, display: 'flex', gap: 2 }}>
                  {settlement.winnerFlowers.map((fl, i) => (
                    <MahjongTile key={`fl-${i}`} code={fl} size="xs" />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Fan Breakdown */}
          {!settlement.isDraw && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {settlement.fans.map((f, idx) => (
                <div
                  key={`${f.id}-${idx}`}
                  className="animate-stamp"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '5px 10px',
                    background: 'rgba(255,255,255,0.05)',
                    borderLeft: '3px solid #fbbf24',
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: '#f8fafc', fontWeight: 700 }}>
                    {f.name}
                    {f.count > 1 ? ` ×${f.count}` : ''}
                  </span>
                  <span style={{ color: '#fde047', fontWeight: 900 }}>{f.points * f.count} 番</span>
                </div>
              ))}
            </div>
          )}

          {!settlement.isDraw && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 14,
                padding: '8px 0',
                background: 'linear-gradient(90deg, transparent, rgba(225,29,72,0.45), transparent)',
                fontSize: 22,
                fontWeight: 900,
                color: '#fef08a',
              }}
            >
              <span>总计 {displayFan} 番</span>
              {settlement.winnerSeat !== null && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#4ade80' }}>
                  <Coins size={20} /> +{settlement.coinDeltas[settlement.winnerSeat].toLocaleString()} 金币
                </span>
              )}
            </div>
          )}

          {/* 4-Player Score & Coin Deltas */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {room.players.map((p) => {
              const delta = settlement.coinDeltas[p.seatIndex];
              const bk = settlement.bankruptcyEvents.find((b) => b.seatIndex === p.seatIndex);
              return (
                <div
                  key={p.seatIndex}
                  style={{
                    padding: '6px 10px',
                    background: p.seatIndex === settlement.winnerSeat ? 'rgba(251,191,36,0.16)' : 'rgba(15,23,42,0.7)',
                    border: bk ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.1)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span>{WIND_NAMES[p.wind]} · {p.nickname}</span>
                      {!settlement.isMatchOver && !p.isBot && (
                        <span
                          style={{
                            fontSize: 10,
                            padding: '0 5px',
                            borderRadius: 999,
                            background: p.ready ? 'rgba(22,163,74,0.85)' : 'rgba(71,85,105,0.85)',
                            color: '#fff',
                          }}
                        >
                          {p.ready ? '准备中' : '未准备'}
                        </span>
                      )}
                    </span>
                    <span style={{ fontWeight: 900, color: delta >= 0 ? '#4ade80' : '#f87171' }}>
                      {delta >= 0 ? `+${delta}` : delta} 金币
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    当前余额：{settlement.finalCoins[p.seatIndex].toLocaleString()} 金币
                  </div>
                  {bk && (
                    <div
                      style={{
                        marginTop: 4,
                        padding: '3px 6px',
                        background: 'rgba(220,38,38,0.85)',
                        color: '#fef08a',
                        fontWeight: 800,
                        fontSize: 11,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <AlertTriangle size={12} />
                      <span>破产补助已自动发放 +{bk.amount} 金币（今日剩 {bk.remainingToday} 次）</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          </div>

          {/* Pinned Bottom Action Bar (Always visible without scrolling!) */}
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
              paddingTop: 8,
              borderTop: '1px solid rgba(251,191,36,0.28)',
            }}
          >
            {onOpenRoomHistory && (
              <button
                className={settlement.isMatchOver ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                style={{ padding: '7px 16px', fontSize: 13 }}
                onClick={onOpenRoomHistory}
              >
                📜 本房战绩 ({room.handHistory?.length || 0}局)
              </button>
            )}
            <button className="kaiji-btn-secondary" style={{ padding: '7px 20px', fontSize: 13 }} onClick={onBackToLobby}>
              退出返回大厅
            </button>
            {!settlement.isMatchOver && (() => {
              const myReady = Boolean(room.players[room.mySeat]?.ready);
              return (
                <button
                  className={myReady ? 'kaiji-btn-secondary' : 'kaiji-btn-primary'}
                  disabled={myReady}
                  style={{ padding: '7px 24px', fontSize: 13, opacity: myReady ? 0.78 : 1 }}
                  onClick={onNextRound}
                >
                  {myReady ? '已准备 · 等待其他真人玩家…' : '准备下一局'}
                </button>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};
