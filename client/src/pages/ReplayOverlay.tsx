import React, { useEffect, useMemo, useState } from 'react';
import { CHARACTER_MAP, MatchReplayData, ReplaySeatState, Wind } from '@guobiao/shared';
import { MahjongTile } from '../components/MahjongTile';
import { useIsTablet } from '../hooks/useIsTablet';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';

interface ReplayOverlayProps {
  replay: MatchReplayData;
  tileBackStyle?: string;
  onClose: () => void;
}

const WIND_CN: Record<Wind, string> = { 0: '東', 1: '南', 2: '西', 3: '北' };

export const ReplayOverlay: React.FC<ReplayOverlayProps> = ({
  replay,
  tileBackStyle = 'tile_crimson',
  onClose,
}) => {
  const isTablet = useIsTablet();
  const frames = replay.frames || [];
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1);
  const [openHand, setOpenHand] = useState(false);

  const safeIdx = Math.min(Math.max(stepIdx, 0), Math.max(0, frames.length - 1));
  const frame = frames[safeIdx];

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    if (safeIdx >= frames.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIdx((prev) => {
        if (prev >= frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, Math.round(1100 / speed));
    return () => window.clearTimeout(timer);
  }, [playing, safeIdx, speed, frames.length]);

  const seatsByPos = useMemo(() => {
    if (!frame) return null;
    const my = replay.mySeat ?? 0;
    const bySeat = new Map<number, ReplaySeatState>();
    for (const s of frame.seats) {
      bySeat.set(s.seatIndex, s);
    }
    return {
      bottom: bySeat.get(my) || frame.seats[0],
      right: bySeat.get((my + 1) % 4) || frame.seats[1],
      top: bySeat.get((my + 2) % 4) || frame.seats[2],
      left: bySeat.get((my + 3) % 4) || frame.seats[3],
    };
  }, [frame, replay.mySeat]);

  if (!frame || !seatsByPos) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 200,
          background: 'rgba(5,10,8,0.94)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          color: '#f8fafc',
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 800 }}>该对局暂无可播放的回放帧</div>
        <button className="kaiji-btn-secondary" style={{ padding: '8px 18px' }} onClick={onClose}>
          关闭
        </button>
      </div>
    );
  }

  const isLastFrame = safeIdx === frames.length - 1;
  const winnerSeatState =
    replay.winnerSeat !== null && replay.winnerSeat !== undefined
      ? frame.seats.find((s) => s.seatIndex === replay.winnerSeat)
      : null;

  // Strictly fixed-height single-line badge so badges NEVER change height or push layout!
  const renderFixedBadge = (seat: ReplaySeatState, maxWidth: number) => {
    const cdef = CHARACTER_MAP[seat.characterId] || CHARACTER_MAP.kaiji;
    const isActive = frame.actionSeat === seat.seatIndex;
    const isDealer = replay.dealerSeat === seat.seatIndex;
    const isMe = seat.seatIndex === replay.mySeat;
    return (
      <div
        style={{
          height: 26,
          maxWidth,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '0 7px 0 3px',
          background: isActive ? 'rgba(251,191,36,0.22)' : 'rgba(10,15,24,0.82)',
          border: `1.5px solid ${isActive ? '#fbbf24' : 'rgba(255,255,255,0.16)'}`,
          borderRadius: 5,
          flexShrink: 0,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
        }}
      >
        <img
          src={cdef.avatarUrl}
          alt={seat.nickname}
          style={{ width: 20, height: 20, objectFit: 'cover', objectPosition: 'top', borderRadius: 3, flexShrink: 0 }}
        />
        <span style={{ fontSize: 10.5, fontWeight: 900, color: '#fde047', flexShrink: 0 }}>{WIND_CN[seat.wind]}</span>
        <span
          style={{
            fontSize: 11,
            fontWeight: 800,
            color: '#f8fafc',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: 74,
          }}
        >
          {seat.nickname}
        </span>
        {isMe && (
          <span style={{ fontSize: 9, background: '#2563eb', color: '#fff', padding: '0 3px', borderRadius: 2, flexShrink: 0 }}>
            我
          </span>
        )}
        {isDealer && (
          <span style={{ fontSize: 9, background: '#e11d48', color: '#fff', padding: '0 3px', borderRadius: 2, flexShrink: 0 }}>
            庄
          </span>
        )}
        {seat.isTing && (
          <span style={{ fontSize: 9, background: '#f59e0b', color: '#111827', fontWeight: 900, padding: '0 3px', borderRadius: 2, flexShrink: 0 }}>
            听
          </span>
        )}
        {seat.flowers.length > 0 && (
          <span style={{ fontSize: 9, color: '#86efac', fontWeight: 800, flexShrink: 0 }}>
            花×{seat.flowers.length}
          </span>
        )}
      </div>
    );
  };

  // Single-row auto-scaled tiles for Top & Bottom seats (guaranteed zero overflow!)
  const renderHorizontalSeatStrip = (
    seat: ReplaySeatState,
    tileSize: 'xs' | 'sm',
    maxStripPx: number
  ) => {
    const showFace = seat.seatIndex === replay.mySeat || openHand;
    const baseW = tileSize === 'sm' ? 30 : 24;
    const meldTileCount = seat.melds.reduce((acc, m) => acc + m.tiles.length, 0);
    const estWidth =
      seat.hand.length * (baseW + 1) +
      meldTileCount * 25 +
      seat.melds.length * 8 +
      seat.flowers.length * 25 +
      (seat.melds.length > 0 ? 10 : 0) +
      (seat.flowers.length > 0 ? 10 : 0);
    const scale = estWidth > maxStripPx ? Math.max(0.58, maxStripPx / estWidth) : 1;

    return (
      <div
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 6,
            flexWrap: 'nowrap',
            transform: scale < 1 ? `scale(${scale.toFixed(3)})` : undefined,
            transformOrigin: 'center center',
          }}
        >
          <div style={{ display: 'flex', gap: 1, alignItems: 'flex-end', flexShrink: 0 }}>
            {seat.hand.map((tile, idx) => {
              const isActionTile =
                showFace &&
                frame.actionSeat === seat.seatIndex &&
                (frame.actionType === 'draw' || frame.actionType === 'hu') &&
                idx === seat.hand.length - 1 &&
                frame.actionTile === tile;
              return (
                <MahjongTile
                  key={`${seat.seatIndex}-h-${idx}-${tile}`}
                  code={showFace ? tile : undefined}
                  faceDown={!showFace}
                  backStyle={tileBackStyle}
                  size={tileSize}
                  highlight={isActionTile}
                />
              );
            })}
          </div>

          {seat.melds.length > 0 && (
            <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', flexShrink: 0 }}>
              {seat.melds.map((m, mi) => (
                <div
                  key={`${seat.seatIndex}-m-${mi}`}
                  style={{
                    display: 'flex',
                    gap: 1,
                    padding: '1px 2px',
                    background: 'rgba(0,0,0,0.35)',
                    borderRadius: 3,
                    border: '1px solid rgba(251,191,36,0.28)',
                  }}
                >
                  {m.tiles.map((t, ti) => {
                    const concealedHidden = m.type === 'kong_concealed' && !showFace;
                    return (
                      <MahjongTile
                        key={`${seat.seatIndex}-m-${mi}-${ti}`}
                        code={concealedHidden ? undefined : t}
                        faceDown={concealedHidden}
                        backStyle={tileBackStyle}
                        size="xs"
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {seat.flowers.length > 0 && (
            <div style={{ display: 'flex', gap: 1, alignItems: 'flex-end', flexShrink: 0 }}>
              {seat.flowers.map((f, fi) => (
                <MahjongTile key={`${seat.seatIndex}-f-${fi}`} code={f} size="xs" />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Compact 2-row hand + 1-row melds/flowers for Left & Right seats — strictly bounded inside column width!
  const renderSideSeatBox = (seat: ReplaySeatState, colWidth: number) => {
    const showFace = seat.seatIndex === replay.mySeat || openHand;
    const innerW = colWidth - 12;
    const row1 = seat.hand.slice(0, 7);
    const row2 = seat.hand.slice(7);
    const handRowScale = Math.min(1, innerW / (7 * 25 + 4));

    const meldTileCount = seat.melds.reduce((acc, m) => acc + m.tiles.length, 0);
    const extrasWidth =
      meldTileCount * 25 + seat.melds.length * 6 + seat.flowers.length * 25 + (seat.melds.length && seat.flowers.length ? 6 : 0);
    const extrasScale = extrasWidth > innerW ? Math.max(0.52, innerW / extrasWidth) : 1;

    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          padding: '4px 6px',
          background: 'rgba(4,12,9,0.45)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 6,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          overflow: 'hidden',
        }}
      >
        {renderFixedBadge(seat, innerW)}

        {/* Hand Row 1 (up to 7 tiles) */}
        <div
          style={{
            height: Math.round(34 * handRowScale),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              gap: 1,
              flexWrap: 'nowrap',
              transform: handRowScale < 1 ? `scale(${handRowScale.toFixed(3)})` : undefined,
              transformOrigin: 'center center',
            }}
          >
            {row1.map((tile, idx) => {
              const isActionTile =
                showFace &&
                frame.actionSeat === seat.seatIndex &&
                (frame.actionType === 'draw' || frame.actionType === 'hu') &&
                idx === seat.hand.length - 1 &&
                frame.actionTile === tile;
              return (
                <MahjongTile
                  key={`${seat.seatIndex}-h1-${idx}-${tile}`}
                  code={showFace ? tile : undefined}
                  faceDown={!showFace}
                  backStyle={tileBackStyle}
                  size="xs"
                  highlight={isActionTile}
                />
              );
            })}
          </div>
        </div>

        {/* Hand Row 2 (remaining tiles, reserved fixed height so badge never jumps!) */}
        <div
          style={{
            height: Math.round(34 * handRowScale),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              gap: 1,
              flexWrap: 'nowrap',
              transform: handRowScale < 1 ? `scale(${handRowScale.toFixed(3)})` : undefined,
              transformOrigin: 'center center',
            }}
          >
            {row2.map((tile, rIdx) => {
              const idx = rIdx + 7;
              const isActionTile =
                showFace &&
                frame.actionSeat === seat.seatIndex &&
                (frame.actionType === 'draw' || frame.actionType === 'hu') &&
                idx === seat.hand.length - 1 &&
                frame.actionTile === tile;
              return (
                <MahjongTile
                  key={`${seat.seatIndex}-h2-${idx}-${tile}`}
                  code={showFace ? tile : undefined}
                  faceDown={!showFace}
                  backStyle={tileBackStyle}
                  size="xs"
                  highlight={isActionTile}
                />
              );
            })}
          </div>
        </div>

        {/* Melds + Flowers fixed slot (auto-scaled, never overflows!) */}
        <div
          style={{
            height: 28,
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {(seat.melds.length > 0 || seat.flowers.length > 0) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                flexWrap: 'nowrap',
                transform: `scale(${Math.min(0.8, extrasScale).toFixed(3)})`,
                transformOrigin: 'center center',
              }}
            >
              {seat.melds.map((m, mi) => (
                <div
                  key={`${seat.seatIndex}-sm-${mi}`}
                  style={{
                    display: 'flex',
                    gap: 1,
                    padding: '1px 2px',
                    background: 'rgba(0,0,0,0.4)',
                    borderRadius: 3,
                    border: '1px solid rgba(251,191,36,0.3)',
                  }}
                >
                  {m.tiles.map((t, ti) => {
                    const concealedHidden = m.type === 'kong_concealed' && !showFace;
                    return (
                      <MahjongTile
                        key={`${seat.seatIndex}-sm-${mi}-${ti}`}
                        code={concealedHidden ? undefined : t}
                        faceDown={concealedHidden}
                        backStyle={tileBackStyle}
                        size="xs"
                      />
                    );
                  })}
                </div>
              ))}
              {seat.flowers.length > 0 && (
                <div style={{ display: 'flex', gap: 1 }}>
                  {seat.flowers.map((f, fi) => (
                    <MahjongTile key={`${seat.seatIndex}-sf-${fi}`} code={f} size="xs" />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Fixed-size discard cell inside center 2x2 grid (auto-scaled, zero overflow!)
  const renderDiscardCell = (seat: ReplaySeatState, label: string) => {
    const count = seat.discards.length;
    const perRow = isTablet ? 8 : 7;
    const rows = Math.ceil(count / perRow);
    const tileScale = isTablet
      ? rows >= 3 ? 0.72 : 0.88
      : rows >= 3 ? 0.56 : rows === 2 ? 0.68 : 0.76;

    return (
      <div
        style={{
          background: 'rgba(0,0,0,0.28)',
          border: '1px solid rgba(255,255,255,0.09)',
          borderRadius: 5,
          padding: '3px 5px',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: 14,
            flexShrink: 0,
            fontSize: 9.5,
            color: '#94a3b8',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 2,
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {label} · {WIND_CN[seat.wind]} {seat.nickname}
          </span>
          <span style={{ flexShrink: 0, marginLeft: 4 }}>{count}</span>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${perRow}, 24px)`,
              gap: 2,
              transform: `scale(${tileScale})`,
              transformOrigin: 'top left',
            }}
          >
            {seat.discards.map((t, idx) => {
              const isLatest =
                frame.lastDiscard &&
                frame.lastDiscard.seatIndex === seat.seatIndex &&
                idx === seat.discards.length - 1 &&
                frame.lastDiscard.tile === t;
              return <MahjongTile key={`${seat.seatIndex}-d-${idx}`} code={t} size="xs" highlight={!!isLatest} />;
            })}
          </div>
        </div>
      </div>
    );
  };

  const sideColW = isTablet ? 216 : 186;

  return (
    <div
      data-testid="replay-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        background: 'radial-gradient(circle at 50% 45%, #163a2a 0%, #0b1c14 70%, #050a08 100%)',
        display: 'flex',
        flexDirection: 'column',
        color: '#f8fafc',
        overflow: 'hidden',
      }}
    >
      {/* Fixed Top Bar (40px) — includes current step action so table NEVER shifts! */}
      <div
        style={{
          height: 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          background: 'rgba(5,10,14,0.9)',
          borderBottom: '1px solid rgba(251,191,36,0.28)',
          gap: 8,
          flexShrink: 0,
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, overflow: 'hidden' }}>
          <span
            style={{
              background: '#e11d48',
              color: '#fff',
              fontSize: 10.5,
              fontWeight: 900,
              padding: '2px 7px',
              borderRadius: 3,
              letterSpacing: 1,
              flexShrink: 0,
            }}
          >
            回放
          </span>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#fde047', whiteSpace: 'nowrap', flexShrink: 0 }}>
            房号 {replay.roomCode} · {WIND_CN[replay.roundWind]}圈第{replay.handNumber}局
          </span>
          <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap', flexShrink: 0 }}>
            余{frame.wallRemaining}
          </span>
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 800,
              color: '#fef08a',
              background: 'rgba(225,29,72,0.22)',
              borderLeft: '2.5px solid #fbbf24',
              padding: '2px 8px',
              borderRadius: 3,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {frame.actionLabel}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            data-testid="replay-open-hand-toggle"
            onClick={() => setOpenHand((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 800,
              borderRadius: 4,
              cursor: 'pointer',
              background: openHand ? 'rgba(251,191,36,0.22)' : 'rgba(255,255,255,0.08)',
              color: openHand ? '#fde047' : '#cbd5e1',
              border: `1.5px solid ${openHand ? '#fbbf24' : 'rgba(255,255,255,0.2)'}`,
              whiteSpace: 'nowrap',
            }}
          >
            {openHand ? <Eye size={13} /> : <EyeOff size={13} />}
            明牌：{openHand ? '开' : '关'}
          </button>

          <button
            data-testid="replay-close-btn"
            className="kaiji-btn-secondary"
            style={{ padding: '4px 9px', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11.5, whiteSpace: 'nowrap' }}
            onClick={onClose}
          >
            <X size={13} /> 退出
          </button>
        </div>
      </div>

      {/* Strictly Locked 3x3 Fixed-Zone Table Stage (ZERO Shift, ZERO Overflow!) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: `${sideColW}px minmax(0, 1fr) ${sideColW}px`,
          gridTemplateRows: isTablet ? '64px minmax(0, 1fr) 74px' : '46px minmax(0, 1fr) 54px',
          gap: 6,
          padding: '6px 10px',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {/* Row 1: Top Seat (spans 3 columns, strictly fixed height) */}
        <div
          style={{
            gridColumn: '1 / 4',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '0 8px',
            background: 'rgba(4,12,9,0.38)',
            border: '1px solid rgba(255,255,255,0.07)',
            borderRadius: 6,
            overflow: 'hidden',
          }}
        >
          {renderFixedBadge(seatsByPos.top, 180)}
          {renderHorizontalSeatStrip(seatsByPos.top, 'xs', isTablet ? 640 : 540)}
        </div>

        {/* Row 2 Col 1: Left Seat (strictly bounded inside 186px/216px) */}
        <div style={{ minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
          {renderSideSeatBox(seatsByPos.left, sideColW)}
        </div>

        {/* Row 2 Col 2: Fixed Center 2x2 Discard Table */}
        <div
          style={{
            minWidth: 0,
            minHeight: 0,
            position: 'relative',
            background: 'rgba(6,18,13,0.78)',
            border: '1px solid rgba(251,191,36,0.24)',
            borderRadius: 6,
            padding: 5,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gridTemplateRows: '1fr 1fr',
            gap: 5,
            overflow: 'hidden',
          }}
        >
          {renderDiscardCell(seatsByPos.top, '对家')}
          {renderDiscardCell(seatsByPos.right, '下家')}
          {renderDiscardCell(seatsByPos.left, '上家')}
          {renderDiscardCell(seatsByPos.bottom, '本家')}

          {/* Floating Last-Frame Result Pill (never pushes layout!) */}
          {isLastFrame && (
            <div
              style={{
                position: 'absolute',
                left: 8,
                right: 8,
                bottom: 6,
                zIndex: 12,
                pointerEvents: 'none',
                padding: '4px 10px',
                background: replay.isDraw ? 'rgba(15,23,42,0.94)' : 'rgba(136,19,55,0.94)',
                border: `1.5px solid ${replay.isDraw ? '#7dd3fc' : '#fbbf24'}`,
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 800,
                color: '#fef08a',
                textAlign: 'center',
                boxShadow: '0 4px 16px rgba(0,0,0,0.75)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {replay.isDraw
                ? '本局结果：荒庄流局'
                : `本局结果：${winnerSeatState?.nickname || '胜者'} 和牌（${replay.totalFan}番）· ${
                    replay.fans.slice(0, 4).map((f) => `${f.name}${f.points}番`).join(' / ') || '基本番'
                  }`}
            </div>
          )}
        </div>

        {/* Row 2 Col 3: Right Seat (strictly bounded inside 186px/216px) */}
        <div style={{ minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
          {renderSideSeatBox(seatsByPos.right, sideColW)}
        </div>

        {/* Row 3: Bottom Seat / Viewer (spans 3 columns, strictly fixed height) */}
        <div
          style={{
            gridColumn: '1 / 4',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '0 8px',
            background: 'rgba(4,12,9,0.52)',
            border: '1px solid rgba(251,191,36,0.22)',
            borderRadius: 6,
            overflow: 'hidden',
          }}
        >
          {renderFixedBadge(seatsByPos.bottom, 180)}
          {renderHorizontalSeatStrip(seatsByPos.bottom, isTablet ? 'sm' : 'xs', isTablet ? 700 : 560)}
        </div>
      </div>

      {/* Fixed Bottom Playback Controls Bar (42px) */}
      <div
        style={{
          height: 42,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '0 12px',
          background: 'rgba(5,10,14,0.92)',
          borderTop: '1px solid rgba(251,191,36,0.28)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '4px 7px' }}
            title="回到首步"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
          >
            <SkipBack size={13} />
          </button>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '4px 7px' }}
            title="上一步"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.max(0, i - 1));
            }}
          >
            <ChevronLeft size={13} />
          </button>
          <button
            data-testid="replay-play-toggle"
            className="kaiji-btn-primary"
            style={{ padding: '4px 12px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}
            onClick={() => {
              if (safeIdx >= frames.length - 1) {
                setStepIdx(0);
                setPlaying(true);
              } else {
                setPlaying((p) => !p);
              }
            }}
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
            {playing ? '暂停' : '播放'}
          </button>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '4px 7px' }}
            title="下一步"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.min(frames.length - 1, i + 1));
            }}
          >
            <ChevronRight size={13} />
          </button>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '4px 7px' }}
            title="跳到末步"
            onClick={() => {
              setPlaying(false);
              setStepIdx(Math.max(0, frames.length - 1));
            }}
          >
            <SkipForward size={13} />
          </button>
        </div>

        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <input
            type="range"
            min={0}
            max={Math.max(0, frames.length - 1)}
            value={safeIdx}
            onChange={(e) => {
              setPlaying(false);
              setStepIdx(Number(e.target.value));
            }}
            style={{ flex: 1, accentColor: '#fbbf24', cursor: 'pointer' }}
          />
          <span style={{ fontSize: 11, color: '#cbd5e1', minWidth: 56, textAlign: 'right', whiteSpace: 'nowrap' }}>
            {safeIdx + 1} / {frames.length}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {([0.5, 1, 2] as const).map((sp) => (
            <button
              key={sp}
              onClick={() => setSpeed(sp)}
              style={{
                padding: '3px 7px',
                fontSize: 11,
                fontWeight: 800,
                borderRadius: 3,
                cursor: 'pointer',
                background: speed === sp ? '#fbbf24' : 'rgba(255,255,255,0.08)',
                color: speed === sp ? '#111827' : '#cbd5e1',
                border: '1px solid rgba(255,255,255,0.16)',
              }}
            >
              {sp}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
