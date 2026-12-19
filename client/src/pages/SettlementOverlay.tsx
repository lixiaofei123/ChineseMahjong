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
}

export const SettlementOverlay: React.FC<SettlementOverlayProps> = ({
  room,
  settlement,
  onNextRound,
  onBackToLobby,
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
