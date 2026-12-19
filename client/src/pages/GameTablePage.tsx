import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_DIFFICULTY_LABELS,
  CHARACTER_MAP,
  COSMETICS,
  ClaimActionType,
  GameVfxEvent,
  PublicPlayerState,
  RoomStateSnapshot,
  TILE_LABELS,
  TileCode,
  UserProfile,
  WIND_NAMES,
  evaluateMcrHand,
  findWaitingTiles,
} from '@guobiao/shared';
import { MahjongTile } from '../components/MahjongTile';
import { TableVfxOverlay } from '../components/TableVfxOverlay';
import { SettlementOverlay } from './SettlementOverlay';
import { Bot, LogOut, MessageSquare, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';

interface ChatBubble {
  seatIndex: number;
  nickname: string;
  text: string;
  ts: number;
}

interface GameTablePageProps {
  user: UserProfile;
  room: RoomStateSnapshot;
  activeVfx: GameVfxEvent | null;
  chatBubbles: ChatBubble[];
  soundOn: boolean;
  lowPower: boolean;
  onToggleSound: () => void;
  onDiscard: (tile: TileCode) => void;
  onSelfAction: (actionType: 'hu' | 'kong_concealed' | 'kong_added', tile: TileCode) => void;
  onClaim: (actionType: ClaimActionType, tiles?: TileCode[]) => void;
  onReadyNext: () => void;
  onToggleAutoManage: (enabled: boolean) => void;
  onSendChat: (text: string) => void;
  onLeave: () => void;
}

export const GameTablePage: React.FC<GameTablePageProps> = ({
  user,
  room,
  activeVfx,
  chatBubbles,
  soundOn,
  lowPower,
  onToggleSound,
  onDiscard,
  onSelfAction,
  onClaim,
  onReadyNext,
  onToggleAutoManage,
  onSendChat,
  onLeave,
}) => {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [countdown, setCountdown] = useState(15);
  const touchStartY = useRef<number | null>(null);

  const mySeat = room.mySeat;
  const me = room.players[mySeat];
  const rightSeat = (mySeat + 1) % 4;
  const topSeat = (mySeat + 2) % 4;
  const leftSeat = (mySeat + 3) % 4;

  const isMyTurn = room.status === 'playing' && room.currentTurnSeat === mySeat && room.pendingClaims.length === 0;
  const myHand = me?.hand || [];

  // Reset selected tile when hand changes & chime when it becomes my turn
  useEffect(() => {
    setSelectedIdx(null);
  }, [myHand.length, room.currentTurnSeat]);

  useEffect(() => {
    if (isMyTurn || room.pendingClaims.length > 0) {
      soundEngine.playMyTurnChime();
    }
  }, [isMyTurn, room.pendingClaims.length]);

  // Turn countdown display
  useEffect(() => {
    const tick = () => {
      const rem = Math.max(0, Math.ceil((room.turnDeadlineMs - Date.now()) / 1000));
      setCountdown(rem);
    };
    tick();
    const id = window.setInterval(tick, 300);
    return () => clearInterval(id);
  }, [room.turnDeadlineMs]);

  // Live Tenpai & MCR Fan preview when selecting a tile to discard!
  const tenpaiPreview = useMemo(() => {
    if (!isMyTurn || selectedIdx === null || !myHand[selectedIdx]) return null;
    const afterHand = [...myHand.slice(0, selectedIdx), ...myHand.slice(selectedIdx + 1)];
    if (afterHand.length + me.melds.length * 3 !== 13) return null;
    const waits = findWaitingTiles(afterHand, me.melds);
    if (waits.length === 0) return null;
    return waits.slice(0, 6).map((w) => {
      const evalRes = evaluateMcrHand(
        {
          concealedTiles: [...afterHand, w],
          melds: me.melds,
          flowers: me.flowers,
          winningTile: w,
          isSelfDraw: true,
          prevalentWind: room.roundWind,
          seatWind: me.wind,
        },
        room.rules.minFan
      );
      return { tile: w, fan: evalRes.totalFan, baseFan: evalRes.baseFan, meets: evalRes.meetsMinFan, fanNames: evalRes.fans.filter((f) => f.id !== 'flower_tiles').slice(0, 3).map((f) => f.name) };
    });
  }, [isMyTurn, selectedIdx, myHand, me, room.roundWind, room.rules.minFan]);

  const handleTileTap = (idx: number) => {
    if (!isMyTurn) {
      setSelectedIdx(selectedIdx === idx ? null : idx);
      return;
    }
    if (selectedIdx === idx) {
      soundEngine.playTileClick();
      onDiscard(myHand[idx]);
      setSelectedIdx(null);
    } else {
      soundEngine.playTileClick();
      setSelectedIdx(idx);
    }
  };

  const matCos = COSMETICS.find((c) => c.id === user.equippedTableMat) || COSMETICS[0];
  const shakeClass =
    activeVfx && (activeVfx.type === 'kong' || activeVfx.type === 'hu' || activeVfx.type === 'special_cutin')
      ? 'animate-shake'
      : '';

  const renderPlayerCard = (p: PublicPlayerState, pos: 'top' | 'left' | 'right' | 'bottom') => {
    const cdef = CHARACTER_MAP[p.characterId] || CHARACTER_MAP.kaiji;
    const activeTurn = room.status === 'playing' && room.currentTurnSeat === p.seatIndex;
    const bubble = chatBubbles.find((b) => b.seatIndex === p.seatIndex);

    return (
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          padding: '4px 9px 4px 5px',
          background: activeTurn
            ? `linear-gradient(135deg, rgba(136,19,55,0.92), rgba(15,23,42,0.95))`
            : 'rgba(11, 13, 20, 0.88)',
          border: activeTurn ? '2px solid #fbbf24' : '1.5px solid rgba(251,191,36,0.38)',
          boxShadow: activeTurn ? '0 0 18px rgba(251,191,36,0.55)' : '0 2px 10px rgba(0,0,0,0.65)',
          borderRadius: 6,
          minWidth: pos === 'bottom' ? 168 : 138,
        }}
      >
        <img
          src={cdef.avatarUrl}
          alt={cdef.name}
          style={{
            width: pos === 'bottom' ? 42 : 36,
            height: pos === 'bottom' ? 42 : 36,
            objectFit: 'cover',
            objectPosition: 'top',
            borderRadius: 3,
            border: `1.5px solid ${cdef.accentColor}`,
            background: '#0f172a',
          }}
        />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                background: p.seatIndex === room.dealerSeat ? '#e11d48' : '#334155',
                color: '#fef08a',
                fontSize: 10,
                fontWeight: 900,
                padding: '0 4px',
              }}
            >
              {WIND_NAMES[p.wind]}
            </span>
            <span
              style={{
                fontSize: 12,
                fontWeight: 800,
                color: '#fff',
                maxWidth: 78,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {p.nickname}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, marginTop: 2 }}>
            <span style={{ color: '#fbbf24', fontWeight: 800 }}>{p.coins.toLocaleString()}</span>
            <span style={{ color: '#f472b6' }}>花×{p.flowers.length}</span>
            {p.isBot && (
              <span style={{ color: '#38bdf8', fontWeight: 800 }}>
                {AI_DIFFICULTY_LABELS[p.aiDifficulty || 'intermediate']}
              </span>
            )}
            {!p.isBot && p.isAutoManaged && (
              <span style={{ background: '#dc2626', color: '#fff', padding: '0 4px', fontWeight: 800 }}>
                托管中
              </span>
            )}
          </div>
        </div>

        {/* Chat Speech Bubble */}
        {bubble && (
          <div
            style={{
              position: 'absolute',
              top: pos === 'top' ? '108%' : '-34px',
              left: 0,
              zIndex: 40,
              background: '#fef08a',
              color: '#0f172a',
              fontWeight: 800,
              fontSize: 11,
              padding: '4px 9px',
              borderRadius: 4,
              whiteSpace: 'nowrap',
              boxShadow: '0 3px 10px rgba(0,0,0,0.6)',
            }}
          >
            {bubble.text}
          </div>
        )}
      </div>
    );
  };

  const renderMelds = (p: PublicPlayerState) => {
    if (p.melds.length === 0) return null;
    return (
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {p.melds.map((m, mi) => (
          <div key={mi} style={{ display: 'flex', gap: 1, background: 'rgba(0,0,0,0.35)', padding: 2, borderRadius: 3 }}>
            {m.tiles.map((t, ti) => (
              <MahjongTile key={`${mi}-${ti}`} code={t} size="xs" backStyle={user.equippedTileBack} />
            ))}
          </div>
        ))}
      </div>
    );
  };

  const renderRiver = (p: PublicPlayerState, maxWidth: number) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, maxWidth, justifyContent: 'center' }}>
      {p.discards.map((t, idx) => {
        const isLast =
          room.lastDiscard?.seatIndex === p.seatIndex && idx === p.discards.length - 1;
        return (
          <MahjongTile
            key={`${t}-${idx}`}
            code={t}
            size="xs"
            highlight={isLast}
            backStyle={user.equippedTileBack}
          />
        );
      })}
    </div>
  );

  const myChar = CHARACTER_MAP[me?.characterId || user.equippedCharacter];
  const chiOptions = room.pendingClaims.filter((c) => c.type === 'chi');

  return (
    <div
      className={shakeClass}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        background: `radial-gradient(ellipse at 50% 42%, ${matCos.previewColor} 0%, ${matCos.secondaryColor} 72%, #050508 100%)`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '28px max(16px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left))',
      }}
    >
      {/* Subtle floating 沙沙… atmosphere in table corners */}
      {!lowPower && (
        <>
          <div style={{ position: 'absolute', top: '14%', left: '14%', fontSize: 18, fontWeight: 900, color: 'rgba(192,132,252,0.22)', pointerEvents: 'none', transform: 'rotate(-10deg)' }}>
            沙沙… 沙沙…
          </div>
          <div style={{ position: 'absolute', top: '16%', right: '14%', fontSize: 18, fontWeight: 900, color: 'rgba(192,132,252,0.22)', pointerEvents: 'none', transform: 'rotate(8deg)' }}>
            沙沙…
          </div>
        </>
      )}

      {/* Top Row: Room info + Top Opponent + Utility buttons */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', zIndex: 10 }}>
        <div className="kaiji-panel" style={{ padding: '4px 10px', fontSize: 11, color: '#fde047' }}>
          <div style={{ fontWeight: 900 }}>房号 {room.roomCode}</div>
          <div style={{ color: '#cbd5e1', fontSize: 10 }}>
            {WIND_NAMES[room.roundWind]}风圈 · 第{room.handNumber}/{room.totalHands}局 · 底分{room.rules.baseBet}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          {renderPlayerCard(room.players[topSeat], 'top')}
          {renderMelds(room.players[topSeat])}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => onToggleAutoManage(!me.isAutoManaged)}
            className={me.isAutoManaged ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
            style={{ padding: '5px 8px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
            title="切换AI托管"
          >
            <Bot size={14} />
            <span>{me.isAutoManaged ? '取消托管' : '托管'}</span>
          </button>
          <button
            onClick={() => setChatOpen((v) => !v)}
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px' }}
            title="快捷短语"
          >
            <MessageSquare size={14} color="#fbbf24" />
          </button>
          <button onClick={onToggleSound} className="kaiji-btn-secondary" style={{ padding: '5px 8px' }}>
            {soundOn ? <Volume2 size={14} color="#fbbf24" /> : <VolumeX size={14} color="#94a3b8" />}
          </button>
          <button onClick={onLeave} className="kaiji-btn-secondary" style={{ padding: '5px 8px' }} title="离开牌桌">
            <LogOut size={14} color="#f87171" />
          </button>
        </div>
      </div>

      {/* Middle Arena: Left opponent | Center Compass + 4 Rivers | Right opponent */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 0, zIndex: 8 }}>
        {/* Left Seat */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, width: 150 }}>
          {renderPlayerCard(room.players[leftSeat], 'left')}
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>手牌 {room.players[leftSeat].handCount} 张</div>
          {renderMelds(room.players[leftSeat])}
        </div>

        {/* Center Compass & Discard Rivers */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          {/* Top player's river */}
          {renderRiver(room.players[topSeat], 250)}

          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {/* Left player's river */}
            {renderRiver(room.players[leftSeat], 130)}

            {/* Center Compass Dial */}
            <div
              style={{
                width: 110,
                height: 110,
                borderRadius: '50%',
                background: 'radial-gradient(circle, #1e1b2e 0%, #09090e 85%)',
                border: '3px solid #fbbf24',
                boxShadow: '0 0 22px rgba(225,29,72,0.5), inset 0 0 12px rgba(251,191,36,0.3)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 900, color: '#fde047' }}>
                {WIND_NAMES[room.roundWind]}风圈
              </div>
              <div
                style={{
                  fontSize: 28,
                  fontWeight: 900,
                  color: countdown <= 5 ? '#ef4444' : '#fff',
                  lineHeight: 1.1,
                }}
              >
                {countdown}
              </div>
              <div style={{ fontSize: 10, color: '#cbd5e1' }}>余 {room.wallRemaining} 张</div>
            </div>

            {/* Right player's river */}
            {renderRiver(room.players[rightSeat], 130)}
          </div>

          {/* My own river */}
          {renderRiver(me, 260)}
        </div>

        {/* Right Seat */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, width: 150 }}>
          {renderPlayerCard(room.players[rightSeat], 'right')}
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>手牌 {room.players[rightSeat].handCount} 张</div>
          {renderMelds(room.players[rightSeat])}
        </div>
      </div>

      {/* Bottom Area: Tenpai Hint + Action Buttons + My Info + Hand Tiles */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, zIndex: 15 }}>
        {/* Prominent My-Turn / Claim Indicator Banner */}
        {(isMyTurn || room.pendingClaims.length > 0) && (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div
              className="my-turn-glow"
              style={{
                padding: '4px 18px',
                background: 'linear-gradient(90deg, rgba(185,28,28,0.92), rgba(217,119,6,0.92), rgba(185,28,28,0.92))',
                border: '1.5px solid #fef08a',
                borderRadius: 999,
                color: '#fff',
                fontSize: 13,
                fontWeight: 900,
                letterSpacing: 1,
              }}
            >
              {room.pendingClaims.length > 0
                ? `⚡ 可响应操作（剩余 ${countdown}s）：请选择 吃 / 碰 / 杠 / 胡 或 过`
                : `🎯 轮到你出牌！（剩余 ${countdown}s）单击选牌，再次点击或上滑打出`}
            </div>
          </div>
        )}

        {/* Action Bar (Pending Claims OR Self Actions OR Tenpai Hint) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 }}>
          {/* Tenpai / Fan Hint Pill */}
          <div>
            {tenpaiPreview && (
              <div
                className="kaiji-panel"
                style={{
                  padding: '6px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  fontSize: 11,
                  maxWidth: '72vw',
                }}
              >
                <span style={{ color: '#fde047', fontWeight: 900 }}>打出即听牌：</span>
                {tenpaiPreview.map((w) => (
                  <div
                    key={w.tile}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '3px 7px',
                      borderRadius: 5,
                      background: w.meets ? 'rgba(22,163,74,0.32)' : 'rgba(220,38,38,0.32)',
                      border: `1px solid ${w.meets ? '#4ade80' : '#f87171'}`,
                      color: '#fff',
                    }}
                  >
                    <MahjongTile code={w.tile} size="xs" />
                    <div>
                      <div style={{ fontWeight: 900, color: '#fef08a' }}>
                        {TILE_LABELS[w.tile]} · 赢{w.fan}番{w.meets ? '' : '(不足8番)'}
                      </div>
                      <div style={{ fontSize: 10, color: '#e2e8f0' }}>
                        {w.fanNames.join(' / ') || '无番和'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Action Buttons: 吃 / 碰 / 杠 / 胡 / 过 */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {room.selfActions.map((act, idx) => (
              <button
                key={`${act.type}-${act.tile}-${idx}`}
                onClick={() => onSelfAction(act.type, act.tile)}
                className="kaiji-btn-primary"
                style={{
                  padding: '8px 18px',
                  fontSize: act.type === 'hu' ? 20 : 15,
                  boxShadow: act.type === 'hu' ? '0 0 24px #e11d48' : undefined,
                }}
              >
                {act.type === 'hu'
                  ? `自摸胡 (${act.fanTotal}番)`
                  : act.type === 'kong_concealed'
                    ? `暗杠 ${TILE_LABELS[act.tile]}`
                    : `补杠 ${TILE_LABELS[act.tile]}`}
              </button>
            ))}

            {room.pendingClaims.length > 0 && (
              <>
                {room.pendingClaims.some((c) => c.type === 'hu') && (
                  <button
                    onClick={() => onClaim('hu')}
                    className="kaiji-btn-primary"
                    style={{ padding: '8px 22px', fontSize: 20, boxShadow: '0 0 26px #e11d48' }}
                  >
                    胡 ({room.pendingClaims.find((c) => c.type === 'hu')?.fanTotal}番)
                  </button>
                )}
                {room.pendingClaims.some((c) => c.type === 'kong') && (
                  <button
                    onClick={() => onClaim('kong')}
                    className="kaiji-btn-primary"
                    style={{ padding: '8px 16px', fontSize: 16, background: 'linear-gradient(135deg,#0284c7,#fbbf24)' }}
                  >
                    明杠
                  </button>
                )}
                {room.pendingClaims.some((c) => c.type === 'pong') && (
                  <button
                    onClick={() => onClaim('pong')}
                    className="kaiji-btn-primary"
                    style={{ padding: '8px 16px', fontSize: 16 }}
                  >
                    碰
                  </button>
                )}
                {chiOptions.map((c, idx) => (
                  <button
                    key={`chi-${idx}`}
                    onClick={() => onClaim('chi', c.tiles)}
                    className="kaiji-btn-secondary"
                    style={{ padding: '8px 12px', fontSize: 13 }}
                  >
                    吃 ({c.tiles?.map((t) => TILE_LABELS[t]).join('+')})
                  </button>
                ))}
                <button
                  onClick={() => onClaim('pass')}
                  className="kaiji-btn-secondary"
                  style={{ padding: '8px 14px', fontSize: 14 }}
                >
                  过
                </button>
              </>
            )}
          </div>
        </div>

        {/* My Player Card + Melds + Hand Tiles */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {renderMelds(me)}
            {renderPlayerCard(me, 'bottom')}
          </div>

          <div
            className={isMyTurn ? 'my-turn-glow' : ''}
            style={{
              flex: 1,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'flex-end',
              gap: 3,
              padding: '6px 8px 4px',
              borderRadius: 8,
              border: isMyTurn ? '2px solid #fbbf24' : '2px solid transparent',
              background: isMyTurn ? 'rgba(251,191,36,0.08)' : 'transparent',
              overflowX: 'auto',
            }}
          >
            {myHand.map((t, idx) => (
              <MahjongTile
                key={`${t}-${idx}`}
                code={t}
                size="lg"
                backStyle={user.equippedTileBack}
                selected={selectedIdx === idx}
                onClick={() => handleTileTap(idx)}
                onTouchStart={(e) => {
                  touchStartY.current = e.touches[0].clientY;
                }}
                onTouchEnd={(e) => {
                  if (touchStartY.current !== null && isMyTurn) {
                    const dy = touchStartY.current - e.changedTouches[0].clientY;
                    if (dy > 36) {
                      soundEngine.playTileClick();
                      onDiscard(t);
                      setSelectedIdx(null);
                    }
                  }
                  touchStartY.current = null;
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Quick Chat Drawer */}
      {chatOpen && (
        <div
          className="kaiji-panel"
          style={{
            position: 'fixed',
            top: 72,
            right: 16,
            zIndex: 55,
            width: 240,
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 900, color: '#fde047' }}>快捷台词（{myChar.name}）</div>
          {myChar.quickPhrases.map((phrase) => (
            <button
              key={phrase}
              onClick={() => {
                onSendChat(phrase);
                setChatOpen(false);
              }}
              style={{
                textAlign: 'left',
                padding: '6px 8px',
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(251,191,36,0.25)',
                color: '#f8fafc',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {phrase}
            </button>
          ))}
        </div>
      )}

      {/* Action & Special Cut-in VFX Overlay */}
      <TableVfxOverlay activeVfx={activeVfx} lowPower={lowPower} />

      {/* Round / Match Settlement Overlay */}
      {room.settlement && (
        <SettlementOverlay
          room={room}
          settlement={room.settlement}
          onNextRound={onReadyNext}
          onBackToLobby={onLeave}
        />
      )}
    </div>
  );
};
