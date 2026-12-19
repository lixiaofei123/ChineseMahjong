import React, { useEffect, useMemo, useState } from 'react';
import { CHARACTER_MAP, MatchReplayData, ReplaySeatState, Wind } from '@guobiao/shared';
import { MahjongTile } from '../components/MahjongTile';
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

  const renderSeatBadge = (seat: ReplaySeatState) => {
    const cdef = CHARACTER_MAP[seat.characterId] || CHARACTER_MAP.kaiji;
    const isActive = frame.actionSeat === seat.seatIndex;
    const isDealer = replay.dealerSeat === seat.seatIndex;
    const isMe = seat.seatIndex === replay.mySeat;
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '3px 8px',
          background: isActive ? 'rgba(251,191,36,0.22)' : 'rgba(10,15,24,0.78)',
          border: `1.5px solid ${isActive ? '#fbbf24' : 'rgba(255,255,255,0.16)'}`,
          borderRadius: 4,
          flexShrink: 0,
        }}
      >
        <img
          src={cdef.avatarUrl}
          alt={seat.nickname}
          style={{ width: 26, height: 26, objectFit: 'cover', objectPosition: 'top', borderRadius: 3 }}
        />
        <div style={{ lineHeight: 1.15 }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ color: '#fde047' }}>{WIND_CN[seat.wind]}</span>
            <span>{seat.nickname}</span>
            {isMe && (
              <span style={{ fontSize: 9, background: '#2563eb', color: '#fff', padding: '0 4px', borderRadius: 2 }}>
                我
              </span>
            )}
            {isDealer && (
              <span style={{ fontSize: 9, background: '#e11d48', color: '#fff', padding: '0 4px', borderRadius: 2 }}>
                庄
              </span>
            )}
            {seat.isTing && (
              <span style={{ fontSize: 9, background: '#f59e0b', color: '#111827', fontWeight: 900, padding: '0 4px', borderRadius: 2 }}>
                听
              </span>
            )}
          </div>
          {seat.flowers.length > 0 && (
            <div style={{ fontSize: 9, color: '#86efac', marginTop: 1 }}>
              花牌 ×{seat.flowers.length}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderHandAndMelds = (seat: ReplaySeatState, size: 'xs' | 'sm' | 'md') => {
    const showFace = seat.seatIndex === replay.mySeat || openHand;
    return (
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
        <div style={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}>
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
                size={size}
                highlight={isActionTile}
              />
            );
          })}
        </div>
        {seat.melds.length > 0 && (
          <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end' }}>
            {seat.melds.map((m, mi) => (
              <div
                key={`${seat.seatIndex}-m-${mi}`}
                style={{
                  display: 'flex',
                  gap: 1,
                  padding: '2px 3px',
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
          <div style={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}>
            {seat.flowers.map((f, fi) => (
              <MahjongTile key={`${seat.seatIndex}-f-${fi}`} code={f} size="xs" />
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderDiscards = (seat: ReplaySeatState, label: string) => (
    <div
      style={{
        background: 'rgba(0,0,0,0.24)',
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 4,
        padding: '4px 6px',
        minHeight: 46,
      }}
    >
      <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 3, display: 'flex', justifyContent: 'space-between' }}>
        <span>
          {label} · {WIND_CN[seat.wind]} {seat.nickname}
        </span>
        <span>弃牌 {seat.discards.length}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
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
  );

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
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 14px',
          background: 'rgba(5,10,14,0.88)',
          borderBottom: '1px solid rgba(251,191,36,0.28)',
          gap: 10,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span
            style={{
              background: '#e11d48',
              color: '#fff',
              fontSize: 11,
              fontWeight: 900,
              padding: '2px 8px',
              borderRadius: 3,
              letterSpacing: 1,
            }}
          >
            对局回放
          </span>
          <span style={{ fontSize: 13, fontWeight: 800, color: '#fde047', whiteSpace: 'nowrap' }}>
            房号 {replay.roomCode} · {WIND_CN[replay.roundWind]}圈 第{replay.handNumber}局
          </span>
          <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap' }}>
            余牌 {frame.wallRemaining}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            data-testid="replay-open-hand-toggle"
            onClick={() => setOpenHand((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              fontSize: 12,
              fontWeight: 800,
              borderRadius: 4,
              cursor: 'pointer',
              background: openHand ? 'rgba(251,191,36,0.22)' : 'rgba(255,255,255,0.08)',
              color: openHand ? '#fde047' : '#cbd5e1',
              border: `1.5px solid ${openHand ? '#fbbf24' : 'rgba(255,255,255,0.2)'}`,
            }}
          >
            {openHand ? <Eye size={14} /> : <EyeOff size={14} />}
            明牌模式：{openHand ? '开' : '关'}
          </button>

          <button
            data-testid="replay-close-btn"
            className="kaiji-btn-secondary"
            style={{ padding: '5px 10px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}
            onClick={onClose}
          >
            <X size={14} /> 退出回放
          </button>
        </div>
      </div>

      {/* Main Table Stage */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '8px 14px',
          gap: 6,
          overflowY: 'auto',
        }}
      >
        {/* Top Seat (Opposite) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          {renderSeatBadge(seatsByPos.top)}
          {renderHandAndMelds(seatsByPos.top, 'xs')}
        </div>

        {/* Middle Row: Left Seat + Center River & Action Banner + Right Seat */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: 'minmax(170px, 1fr) minmax(260px, 1.8fr) minmax(170px, 1fr)',
            gap: 10,
            alignItems: 'center',
          }}
        >
          {/* Left Seat */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
            {renderSeatBadge(seatsByPos.left)}
            {renderHandAndMelds(seatsByPos.left, 'xs')}
          </div>

          {/* Center Table Info + 4-Seat Discard Rivers */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              background: 'rgba(6,18,13,0.72)',
              border: '1px solid rgba(251,191,36,0.22)',
              borderRadius: 6,
              padding: 8,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '4px 8px',
                background: 'rgba(225,29,72,0.18)',
                borderLeft: '3px solid #fbbf24',
                borderRadius: 3,
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              <span style={{ color: '#fde047' }}>{frame.actionLabel}</span>
              <span style={{ fontSize: 11, color: '#cbd5e1' }}>
                步数 {safeIdx + 1}/{frames.length}
              </span>
            </div>

            {isLastFrame && (
              <div
                style={{
                  padding: '5px 8px',
                  background: replay.isDraw ? 'rgba(148,163,184,0.18)' : 'rgba(251,191,36,0.16)',
                  border: `1px solid ${replay.isDraw ? '#94a3b8' : '#fbbf24'}`,
                  borderRadius: 4,
                  fontSize: 11,
                  color: '#fef08a',
                }}
              >
                {replay.isDraw
                  ? '本局结果：荒庄流局'
                  : `本局结果：${winnerSeatState?.nickname || '胜者'} 和牌（${replay.totalFan}番）· ${
                      replay.fans.slice(0, 4).map((f) => `${f.name}${f.points}番`).join(' / ') || '基本番'
                    }`}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {renderDiscards(seatsByPos.top, '对家')}
              {renderDiscards(seatsByPos.right, '下家')}
              {renderDiscards(seatsByPos.left, '上家')}
              {renderDiscards(seatsByPos.bottom, '本家')}
            </div>
          </div>

          {/* Right Seat */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
            {renderSeatBadge(seatsByPos.right)}
            {renderHandAndMelds(seatsByPos.right, 'xs')}
          </div>
        </div>

        {/* Bottom Seat (Self / Viewer) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
          {renderSeatBadge(seatsByPos.bottom)}
          {renderHandAndMelds(seatsByPos.bottom, 'sm')}
        </div>
      </div>

      {/* Bottom Playback Controls Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '8px 16px',
          background: 'rgba(5,10,14,0.92)',
          borderTop: '1px solid rgba(251,191,36,0.28)',
          flexShrink: 0,
        }}
      >
        {/* Transport Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px' }}
            title="回到首步"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
          >
            <SkipBack size={14} />
          </button>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px' }}
            title="上一步"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.max(0, i - 1));
            }}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            data-testid="replay-play-toggle"
            className="kaiji-btn-primary"
            style={{ padding: '5px 14px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}
            onClick={() => {
              if (safeIdx >= frames.length - 1) {
                setStepIdx(0);
                setPlaying(true);
              } else {
                setPlaying((p) => !p);
              }
            }}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
            {playing ? '暂停' : '播放'}
          </button>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px' }}
            title="下一步"
            onClick={() => {
              setPlaying(false);
              setStepIdx((i) => Math.min(frames.length - 1, i + 1));
            }}
          >
            <ChevronRight size={14} />
          </button>
          <button
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px' }}
            title="跳到末步"
            onClick={() => {
              setPlaying(false);
              setStepIdx(Math.max(0, frames.length - 1));
            }}
          >
            <SkipForward size={14} />
          </button>
        </div>

        {/* Scrubber */}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10 }}>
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
          <span style={{ fontSize: 11, color: '#cbd5e1', minWidth: 64, textAlign: 'right' }}>
            {safeIdx + 1} / {frames.length}
          </span>
        </div>

        {/* Speed Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {([0.5, 1, 2] as const).map((sp) => (
            <button
              key={sp}
              onClick={() => setSpeed(sp)}
              style={{
                padding: '4px 8px',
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
