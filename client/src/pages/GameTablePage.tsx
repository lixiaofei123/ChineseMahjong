import React, { useEffect, useMemo, useState } from 'react';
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
  VoiceInvitePayload,
  WIND_NAMES,
  evaluateMcrHand,
  findWaitingTiles,
  getRank,
  getSuit,
  isFlower,
} from '@guobiao/shared';
import { MahjongTile } from '../components/MahjongTile';
import { TableVfxOverlay } from '../components/TableVfxOverlay';
import { SettlementOverlay } from './SettlementOverlay';
import { Bot, LogOut, MessageSquare, Mic, MicOff, PhoneCall, PhoneOff, Send, Volume2, VolumeX } from 'lucide-react';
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
  onDeclareTing: (tile: TileCode) => void;
  onSelfAction: (actionType: 'hu' | 'kong_concealed' | 'kong_added', tile: TileCode) => void;
  onClaim: (actionType: ClaimActionType, tiles?: TileCode[]) => void;
  onReadyNext: () => void;
  onSetReady: (ready: boolean) => void;
  onToggleAutoManage: (enabled: boolean) => void;
  onSendChat: (text: string, phraseIndex?: number) => void;
  voiceConnected: boolean;
  voiceMicOn: boolean;
  voiceSpeakerOn: boolean;
  voiceInvite: VoiceInvitePayload | null;
  onStartVoice: () => void;
  onJoinVoice: () => void;
  onDeclineVoice: () => void;
  onLeaveVoice: () => void;
  onEndVoice: () => void;
  onToggleVoiceMic: () => void;
  onToggleVoiceSpeaker: () => void;
  onMinimize: () => void;
  onLeave: () => void;
}

type MedallionKind = 'hu' | 'kong' | 'pong' | 'chi' | 'ting' | 'pass';

const MEDALLION_IMG: Record<MedallionKind, string> = {
  hu: '/assets/btn_hu.png',
  kong: '/assets/btn_kong.png',
  pong: '/assets/btn_pong.png',
  chi: '/assets/btn_chi.png',
  ting: '/assets/btn_ting.png',
  pass: '/assets/btn_pass.png',
};

/** Kaiji 2D cel-shaded anime action emblem button */
const ActionMedallion: React.FC<{
  kind: MedallionKind;
  title: string;
  badge?: string;
  gradient?: string;
  borderColor: string;
  glowColor: string;
  size?: number;
  onClick: () => void;
}> = ({ kind, title, badge, borderColor, glowColor, size = 62, onClick }) => (
  <button
    onClick={onClick}
    title={title}
    aria-label={title}
    style={{
      position: 'relative',
      width: size + 8,
      height: size + 8,
      padding: 0,
      background: 'transparent',
      border: 'none',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      flexShrink: 0,
      transition: 'transform 0.12s ease',
      filter: `drop-shadow(0 0 10px ${glowColor}) drop-shadow(0 4px 8px rgba(0,0,0,0.82))`,
    }}
  >
    <img
      src={MEDALLION_IMG[kind]}
      alt={title}
      draggable={false}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'contain',
        pointerEvents: 'none',
        display: 'block',
      }}
    />
    {badge && (
      <span
        style={{
          position: 'absolute',
          bottom: -2,
          right: -2,
          background: '#0f172a',
          border: `1.5px solid ${borderColor}`,
          color: '#fef08a',
          fontSize: 10,
          fontWeight: 900,
          padding: '1px 6px',
          borderRadius: 999,
          lineHeight: 1.15,
          boxShadow: '0 2px 6px rgba(0,0,0,0.85)',
        }}
      >
        {badge}
      </span>
    )}
  </button>
);

export const GameTablePage: React.FC<GameTablePageProps> = ({
  user,
  room,
  activeVfx,
  chatBubbles,
  soundOn,
  lowPower,
  onToggleSound,
  onDiscard,
  onDeclareTing,
  onSelfAction,
  onClaim,
  onReadyNext,
  onSetReady,
  onToggleAutoManage,
  onSendChat,
  voiceConnected,
  voiceMicOn,
  voiceSpeakerOn,
  voiceInvite,
  onStartVoice,
  onJoinVoice,
  onDeclineVoice,
  onLeaveVoice,
  onEndVoice,
  onToggleVoiceMic,
  onToggleVoiceSpeaker,
  onMinimize,
  onLeave,
}) => {
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [chiPickerOpen, setChiPickerOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [countdown, setCountdown] = useState(15);

  const mySeat = room.mySeat;
  const me = room.players[mySeat];
  const rightSeat = (mySeat + 1) % 4;
  const topSeat = (mySeat + 2) % 4;
  const leftSeat = (mySeat + 3) % 4;

  const isMyTurn = room.status === 'playing' && room.currentTurnSeat === mySeat && room.pendingClaims.length === 0;
  const myHand = me?.hand || [];

  // Reset selection & chi picker when turn/claims/hand change
  useEffect(() => {
    setSelectedIdx(null);
  }, [myHand.length, room.currentTurnSeat]);

  useEffect(() => {
    setChiPickerOpen(false);
  }, [room.pendingClaims.length, room.currentTurnSeat]);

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

  // Compute recommended discard indices (isolated honors, disconnected suited singles, or ting-able tiles)
  const recommendedDiscardIndices = useMemo(() => {
    const result = new Set<number>();
    if (!isMyTurn || me?.isTing || myHand.length === 0) return result;

    // Priority 1: If player can Tenpai by discarding specific tiles, highlight those!
    if (room.tingDiscardTiles && room.tingDiscardTiles.length > 0) {
      const tingSet = new Set(room.tingDiscardTiles);
      myHand.forEach((t, idx) => {
        if (tingSet.has(t)) result.add(idx);
      });
      if (result.size > 0) return result;
    }

    // Priority 2: Highlight isolated/disconnected tiles (single honors, isolated suited tiles)
    const counts = new Map<TileCode, number>();
    for (const t of myHand) counts.set(t, (counts.get(t) || 0) + 1);

    const isolatedHonors: number[] = [];
    const isolatedSuited: number[] = [];
    const weakSuited: number[] = [];

    myHand.forEach((t, idx) => {
      const cnt = counts.get(t) || 0;
      if (cnt >= 2) return; // Pairs / triplets are useful
      const suit = getSuit(t);
      const rank = getRank(t);
      if (suit === 'F' || suit === 'J') {
        isolatedHonors.push(idx);
        return;
      }
      if (suit === 'W' || suit === 'T' || suit === 'B') {
        const hasAdj1 =
          (rank > 1 && counts.has(`${suit}${rank - 1}` as TileCode)) ||
          (rank < 9 && counts.has(`${suit}${rank + 1}` as TileCode));
        const hasAdj2 =
          (rank > 2 && counts.has(`${suit}${rank - 2}` as TileCode)) ||
          (rank < 8 && counts.has(`${suit}${rank + 2}` as TileCode));
        if (!hasAdj1 && !hasAdj2) {
          isolatedSuited.push(idx);
        } else if (!hasAdj1 && hasAdj2) {
          weakSuited.push(idx);
        }
      }
    });

    const combined = [...isolatedHonors, ...isolatedSuited];
    if (combined.length > 0) {
      combined.slice(0, 5).forEach((i) => result.add(i));
    } else if (weakSuited.length > 0) {
      weakSuited.slice(0, 4).forEach((i) => result.add(i));
    }
    return result;
  }, [isMyTurn, me?.isTing, myHand, room.tingDiscardTiles]);

  // Live Tenpai & MCR Fan preview with remaining unseen copy count!
  const tenpaiPreview = useMemo(() => {
    if (!isMyTurn || selectedIdx === null || !myHand[selectedIdx]) return null;
    const afterHand = [...myHand.slice(0, selectedIdx), ...myHand.slice(selectedIdx + 1)];
    if (afterHand.length + me.melds.length * 3 !== 13) return null;
    const waits = findWaitingTiles(afterHand, me.melds);
    if (waits.length === 0) return null;

    // Count all visible tiles across hand, melds, and discards
    const seen = new Map<TileCode, number>();
    for (const t of afterHand) seen.set(t, (seen.get(t) || 0) + 1);
    for (const p of room.players) {
      for (const d of p.discards) seen.set(d, (seen.get(d) || 0) + 1);
      for (const m of p.melds) {
        for (const mt of m.tiles) seen.set(mt, (seen.get(mt) || 0) + 1);
      }
    }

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
      const remaining = Math.max(0, 4 - (seen.get(w) || 0));
      return {
        tile: w,
        remaining,
        fan: evalRes.totalFan,
        baseFan: evalRes.baseFan,
        meets: evalRes.meetsMinFan,
        fanNames: evalRes.fans
          .filter((f) => f.id !== 'flower_tiles')
          .slice(0, 3)
          .map((f) => f.name),
      };
    });
  }, [isMyTurn, selectedIdx, myHand, me, room.players, room.roundWind, room.rules.minFan]);

  // Persistent waiting-tiles display whenever player is ALREADY in Ting state!
  const activeTingWaits = useMemo(() => {
    if (!me?.isTing || myHand.length === 0) return null;
    let baseHand = [...myHand];
    if (baseHand.length + me.melds.length * 3 === 14) {
      const dropIdx = me.lastDrawn ? baseHand.lastIndexOf(me.lastDrawn) : baseHand.length - 1;
      if (dropIdx >= 0) baseHand.splice(dropIdx, 1);
    }
    if (baseHand.length + me.melds.length * 3 !== 13) return null;
    const waits = findWaitingTiles(baseHand, me.melds);
    if (waits.length === 0) return null;

    const seen = new Map<TileCode, number>();
    for (const t of baseHand) seen.set(t, (seen.get(t) || 0) + 1);
    for (const p of room.players) {
      for (const d of p.discards) seen.set(d, (seen.get(d) || 0) + 1);
      for (const m of p.melds) {
        if (m.type !== 'kong_concealed') {
          for (const mt of m.tiles) seen.set(mt, (seen.get(mt) || 0) + 1);
        }
      }
    }

    const effectiveMinFan = Math.max(1, room.rules.minFan - 1);
    return waits.slice(0, 6).map((w) => {
      const evalRes = evaluateMcrHand(
        {
          concealedTiles: [...baseHand, w],
          melds: me.melds,
          flowers: me.flowers,
          winningTile: w,
          isSelfDraw: false,
          prevalentWind: room.roundWind,
          seatWind: me.wind,
        },
        effectiveMinFan
      );
      const remaining = Math.max(0, 4 - (seen.get(w) || 0));
      return {
        tile: w,
        remaining,
        fan: evalRes.totalFan + 1,
        baseFan: evalRes.baseFan,
        meets: evalRes.meetsMinFan,
        fanNames: [...evalRes.fans.filter((f) => f.id !== 'flower_tiles').slice(0, 2).map((f) => f.name), '报听'],
      };
    });
  }, [me, myHand, room.players, room.roundWind, room.rules.minFan]);

  const displayedWaits = tenpaiPreview || activeTingWaits;

  // New two-step tile selection: click 1 raises tile (lowering any other), click 2 lowers it (never auto-discards!)
  const handleTileTap = (idx: number) => {
    soundEngine.unlock();
    if (me?.isTing && isMyTurn && idx !== myHand.length - 1) {
      return; // Locked hand: only newly drawn tile can be selected/discarded
    }
    soundEngine.playTileClick();
    setSelectedIdx((prev) => (prev === idx ? null : idx));
  };

  const selectedTile = selectedIdx !== null ? myHand[selectedIdx] : null;
  const canDeclareTingWithSelected =
    isMyTurn && !me?.isTing && selectedTile !== null && (room.tingDiscardTiles || []).includes(selectedTile);
  const canDeclareTingAny = isMyTurn && !me?.isTing && (room.tingDiscardTiles || []).length > 0;

  const handleConfirmDiscard = () => {
    if (!isMyTurn || selectedTile === null) return;
    soundEngine.playTileClick();
    onDiscard(selectedTile);
    setSelectedIdx(null);
  };

  const handleConfirmTing = () => {
    if (!isMyTurn || me?.isTing) return;
    if (canDeclareTingWithSelected && selectedTile) {
      soundEngine.playTileClick();
      onDeclareTing(selectedTile);
      setSelectedIdx(null);
      return;
    }
    // If user clicked 「听牌」 without selecting a ting-able tile yet, select the first ting-able tile so they see the waits
    const firstTing = room.tingDiscardTiles?.[0];
    if (firstTing) {
      const idx = myHand.indexOf(firstTing);
      if (idx !== -1) {
        soundEngine.playTileClick();
        setSelectedIdx(idx);
      }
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
    const isBottom = pos === 'bottom';

    return (
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: isBottom ? 5 : 6,
          padding: isBottom ? '3px 7px 3px 4px' : '4px 8px 4px 5px',
          background: activeTurn
            ? 'linear-gradient(135deg, rgba(136,19,55,0.92), rgba(15,23,42,0.95))'
            : 'rgba(11, 13, 20, 0.88)',
          border: p.isTing
            ? '2px solid #f43f5e'
            : activeTurn
              ? '2px solid #fbbf24'
              : '1.5px solid rgba(251,191,36,0.38)',
          boxShadow: p.isTing
            ? '0 0 18px rgba(244,63,94,0.7)'
            : activeTurn
              ? '0 0 18px rgba(251,191,36,0.55)'
              : '0 2px 10px rgba(0,0,0,0.65)',
          borderRadius: 6,
          minWidth: isBottom ? 114 : 132,
          flexShrink: 0,
        }}
      >
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <img
            src={cdef.avatarUrl}
            alt={cdef.name}
            style={{
              width: isBottom ? 34 : 34,
              height: isBottom ? 34 : 34,
              objectFit: 'cover',
              objectPosition: 'top',
              borderRadius: 3,
              border: `1.5px solid ${p.isTing ? '#f43f5e' : cdef.accentColor}`,
              background: '#0f172a',
              display: 'block',
            }}
          />
          {/* 准备中 / 未准备 badge on non-AI human avatars during ready_check or round_end */}
          {(room.status === 'ready_check' || room.status === 'round_end') && !p.isBot && (
            <div
              style={{
                position: 'absolute',
                top: -8,
                left: -6,
                padding: '1px 5px',
                borderRadius: 999,
                background: p.ready ? 'linear-gradient(135deg, #15803d, #22c55e)' : 'rgba(51,65,85,0.95)',
                border: p.ready ? '1px solid #bbf7d0' : '1px solid #94a3b8',
                color: '#fff',
                fontSize: 9,
                fontWeight: 900,
                whiteSpace: 'nowrap',
                boxShadow: p.ready ? '0 0 8px rgba(34,197,94,0.8)' : '0 2px 6px rgba(0,0,0,0.6)',
                zIndex: 6,
              }}
            >
              {p.ready ? '准备中' : '未准备'}
            </div>
          )}

          {/* Active Voice Call dot on avatar */}
          {p.userId && room.voiceSession?.participantIds.includes(p.userId) && (
            <div
              title="正在房间语音通话中"
              style={{
                position: 'absolute',
                bottom: -4,
                right: -4,
                width: 15,
                height: 15,
                borderRadius: '50%',
                background: '#16a34a',
                border: '1.5px solid #bbf7d0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 8px rgba(34,197,94,0.9)',
                zIndex: 6,
              }}
            >
              <Mic size={9} color="#fff" />
            </div>
          )}

          {/* Glowing 听 badge on player avatar when in Ting state */}
          {p.isTing && (
            <div
              style={{
                position: 'absolute',
                top: -6,
                right: -6,
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #e11d48, #f59e0b)',
                border: '1.5px solid #fef08a',
                color: '#fff',
                fontSize: 11,
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 10px rgba(244,63,94,0.95)',
                zIndex: 5,
              }}
              title="已报听（和牌+1番）"
            >
              听
            </div>
          )}
        </div>

        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <span
              style={{
                background: p.seatIndex === room.dealerSeat ? '#e11d48' : '#334155',
                color: '#fef08a',
                fontSize: 9,
                fontWeight: 900,
                padding: '0 3px',
                borderRadius: 2,
              }}
            >
              {WIND_NAMES[p.wind]}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: '#fff',
                maxWidth: isBottom ? 56 : 72,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {p.nickname}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9.5, marginTop: 2, flexWrap: 'wrap' }}>
            <span style={{ color: '#fbbf24', fontWeight: 800 }}>{p.coins.toLocaleString()}</span>
            <span style={{ color: '#f472b6' }}>花×{p.flowers.length}</span>
            {p.isTing && (
              <span style={{ background: '#e11d48', color: '#fef08a', padding: '0 3px', borderRadius: 2, fontWeight: 900 }}>
                听牌
              </span>
            )}
            {p.isBot && (
              <span style={{ color: '#38bdf8', fontWeight: 800 }}>
                {AI_DIFFICULTY_LABELS[p.aiDifficulty || 'intermediate']}
              </span>
            )}
            {!p.isBot && p.isAutoManaged && (
              <span style={{ background: '#dc2626', color: '#fff', padding: '0 3px', fontWeight: 800 }}>
                托管
              </span>
            )}
          </div>
        </div>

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
        {p.melds.map((m, mi) => {
          const isConcealedKong = m.type === 'kong_concealed';
          return (
            <div
              key={mi}
              title={isConcealedKong ? '暗杠（背面朝上）' : undefined}
              style={{ display: 'flex', gap: 1, background: 'rgba(0,0,0,0.38)', padding: 2, borderRadius: 3 }}
            >
              {m.tiles.map((t, ti) => (
                <MahjongTile
                  key={`${mi}-${ti}`}
                  code={isConcealedKong ? undefined : t}
                  faceDown={isConcealedKong}
                  size="xs"
                  backStyle={user.equippedTileBack}
                />
              ))}
            </div>
          );
        })}
      </div>
    );
  };

  const renderFlowers = (p: PublicPlayerState) => {
    if (!p.flowers || p.flowers.length === 0) return null;
    return (
      <div
        title={`已补花（${p.flowers.length}张）`}
        style={{
          display: 'flex',
          gap: 2,
          flexWrap: 'wrap',
          alignItems: 'center',
          background: 'rgba(136,19,55,0.35)',
          border: '1px solid rgba(244,114,182,0.45)',
          padding: '2px 4px',
          borderRadius: 4,
        }}
      >
        {p.flowers.map((fl, fi) => (
          <MahjongTile key={`fl-${fi}-${fl}`} code={fl} size="xs" backStyle={user.equippedTileBack} />
        ))}
      </div>
    );
  };

  const renderRiver = (p: PublicPlayerState, maxWidth: number) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, maxWidth, justifyContent: 'center' }}>
      {p.discards.map((t, idx) => {
        const isLast = room.lastDiscard?.seatIndex === p.seatIndex && idx === p.discards.length - 1;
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
        padding:
          'max(6px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(4px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left))',
      }}
    >
      {/* Subtle floating 沙沙… atmosphere */}
      {!lowPower && (
        <>
          <div
            style={{
              position: 'absolute',
              top: '14%',
              left: '14%',
              fontSize: 18,
              fontWeight: 900,
              color: 'rgba(192,132,252,0.2)',
              pointerEvents: 'none',
              transform: 'rotate(-10deg)',
            }}
          >
            沙沙… 沙沙…
          </div>
          <div
            style={{
              position: 'absolute',
              top: '16%',
              right: '14%',
              fontSize: 18,
              fontWeight: 900,
              color: 'rgba(192,132,252,0.2)',
              pointerEvents: 'none',
              transform: 'rotate(8deg)',
            }}
          >
            沙沙…
          </div>
        </>
      )}

      {/* Top Row: Room info + Top Opponent + Utility buttons */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', zIndex: 10 }}>
        <div className="kaiji-panel" style={{ padding: '4px 9px', fontSize: 11, color: '#fde047' }}>
          <div style={{ fontWeight: 900 }}>房号 {room.roomCode}</div>
          <div style={{ color: '#cbd5e1', fontSize: 10 }}>
            {WIND_NAMES[room.roundWind]}风圈 · 第{room.handNumber}/{room.totalHands}局 · 底分{room.rules.baseBet}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
          {renderPlayerCard(room.players[topSeat], 'top')}
          <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>{renderMelds(room.players[topSeat])}{renderFlowers(room.players[topSeat])}</div>
        </div>

        <div style={{ position: 'relative', display: 'flex', gap: 5, alignItems: 'center' }}>
          {/* Room Voice Chat Controls (LiveKit SFU — hidden when Admin has not configured LiveKit!) */}
          {room.voiceEnabled && (() => {
            const vs = room.voiceSession;
            const inVoice = Boolean(voiceConnected || (vs?.active && vs.participantIds.includes(user.id)));
            const isVoiceHost = Boolean(vs?.active && vs.hostUserId === user.id);

            if (!vs?.active) {
              return (
                <button
                  onClick={onStartVoice}
                  className="kaiji-btn-secondary"
                  style={{ padding: '5px 8px', display: 'flex', alignItems: 'center', gap: 3 }}
                  title="发起房间语音通话"
                >
                  <PhoneCall size={14} color="#4ade80" />
                </button>
              );
            }

            if (!inVoice) {
              return (
                <button
                  onClick={onJoinVoice}
                  className="kaiji-btn-primary"
                  style={{
                    position: 'relative',
                    padding: '5px 8px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    background: 'linear-gradient(135deg, #15803d, #22c55e)',
                    borderColor: '#bbf7d0',
                  }}
                  title={`加入房间语音（${vs.participantIds.length}人在麦）`}
                >
                  <PhoneCall size={13} color="#fff" />
                  <span>入麦({vs.participantIds.length})</span>
                </button>
              );
            }

            return (
              <>
                <button
                  onClick={onToggleVoiceMic}
                  className="kaiji-btn-secondary"
                  style={{
                    padding: '5px 8px',
                    borderColor: voiceMicOn ? '#4ade80' : '#ef4444',
                    background: voiceMicOn ? 'rgba(22,163,74,0.28)' : 'rgba(220,38,38,0.28)',
                  }}
                  title={voiceMicOn ? '关闭麦克风' : '开启麦克风'}
                >
                  {voiceMicOn ? <Mic size={14} color="#4ade80" /> : <MicOff size={14} color="#f87171" />}
                </button>
                <button
                  onClick={onToggleVoiceSpeaker}
                  className="kaiji-btn-secondary"
                  style={{
                    padding: '5px 8px',
                    borderColor: voiceSpeakerOn ? '#38bdf8' : '#ef4444',
                    background: voiceSpeakerOn ? 'rgba(14,165,233,0.25)' : 'rgba(220,38,38,0.28)',
                  }}
                  title={voiceSpeakerOn ? '关闭语音喇叭（仅静音语音聊天）' : '开启语音喇叭'}
                >
                  {voiceSpeakerOn ? <Volume2 size={14} color="#38bdf8" /> : <VolumeX size={14} color="#f87171" />}
                </button>
                <button
                  onClick={isVoiceHost ? onEndVoice : onLeaveVoice}
                  className="kaiji-btn-secondary"
                  style={{ padding: '5px 8px', borderColor: '#f87171', background: 'rgba(185,28,28,0.35)' }}
                  title={isVoiceHost ? '结束全房语音通话' : '退出房间语音（可随时再加入）'}
                >
                  <PhoneOff size={14} color="#fca5a5" />
                </button>
              </>
            );
          })()}

          {/* Top-right floating voice invite notification */}
          {room.voiceEnabled && voiceInvite && !voiceConnected && !(room.voiceSession?.participantIds.includes(user.id)) && (
            <div
              className="kaiji-panel"
              style={{
                position: 'absolute',
                top: '115%',
                right: 0,
                zIndex: 62,
                padding: '7px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                whiteSpace: 'nowrap',
                border: '1.5px solid #4ade80',
                boxShadow: '0 6px 22px rgba(0,0,0,0.85)',
              }}
            >
              <PhoneCall size={14} color="#4ade80" />
              <span style={{ fontSize: 12, fontWeight: 800, color: '#f8fafc' }}>
                <b style={{ color: '#fde047' }}>{voiceInvite.hostNickname}</b> 邀请加入语音
              </span>
              <button
                onClick={onJoinVoice}
                className="kaiji-btn-primary"
                style={{ padding: '3px 9px', fontSize: 11, background: 'linear-gradient(135deg, #15803d, #22c55e)' }}
              >
                同意
              </button>
              <button
                onClick={onDeclineVoice}
                className="kaiji-btn-secondary"
                style={{ padding: '3px 8px', fontSize: 11 }}
              >
                拒绝
              </button>
            </div>
          )}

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
          <button
            onClick={() => {
              if (room.status === 'playing' || room.status === 'round_end') {
                setLeaveConfirmOpen(true);
              } else {
                onLeave();
              }
            }}
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px' }}
            title="离开牌桌"
          >
            <LogOut size={14} color="#f87171" />
          </button>
        </div>
      </div>

      {/* Middle Arena: Left opponent | Center Compass + 4 Rivers | Right opponent */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 0, zIndex: 8 }}>
        {/* Left Seat */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 5, width: 140 }}>
          {renderPlayerCard(room.players[leftSeat], 'left')}
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>手牌 {room.players[leftSeat].handCount} 张</div>
          {renderMelds(room.players[leftSeat])}
          {renderFlowers(room.players[leftSeat])}
        </div>

        {/* Center Compass & Discard Rivers */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
          {renderRiver(room.players[topSeat], 240)}

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {renderRiver(room.players[leftSeat], 125)}

            <div
              style={{
                width: 98,
                height: 98,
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
              <div style={{ fontSize: 11, fontWeight: 900, color: '#fde047' }}>{WIND_NAMES[room.roundWind]}风圈</div>
              <div
                style={{
                  fontSize: 25,
                  fontWeight: 900,
                  color: countdown <= 5 ? '#ef4444' : '#fff',
                  lineHeight: 1.1,
                }}
              >
                {countdown}
              </div>
              <div style={{ fontSize: 10, color: '#cbd5e1' }}>余 {room.wallRemaining} 张</div>
            </div>

            {renderRiver(room.players[rightSeat], 125)}
          </div>

          {renderRiver(me, 250)}
        </div>

        {/* Right Seat */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5, width: 140 }}>
          {renderPlayerCard(room.players[rightSeat], 'right')}
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>手牌 {room.players[rightSeat].handCount} 张</div>
          {renderMelds(room.players[rightSeat])}
          {renderFlowers(room.players[rightSeat])}
        </div>
      </div>

      {/* Bottom Area: Turn Indicator + Tenpai Preview / Action Medallions / Discard Button + Hand */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, zIndex: 15, position: 'relative' }}>
        {/* Multi-Chi Combo Picker Popover */}
        {chiPickerOpen && chiOptions.length > 1 && (
          <div
            className="kaiji-panel"
            style={{
              position: 'absolute',
              bottom: '104%',
              right: 24,
              zIndex: 45,
              padding: '8px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              border: '2px solid #38bdf8',
              boxShadow: '0 8px 28px rgba(0,0,0,0.85)',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 900, color: '#7dd3fc' }}>请选择吃牌组合：</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {chiOptions.map((c, idx) => (
                <button
                  key={`chi-pick-${idx}`}
                  onClick={() => {
                    setChiPickerOpen(false);
                    onClaim('chi', c.tiles);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    padding: '4px 6px',
                    borderRadius: 6,
                    background: 'rgba(15,23,42,0.92)',
                    border: '1.5px solid #fbbf24',
                    cursor: 'pointer',
                  }}
                >
                  {c.tiles?.map((t, ti) => (
                    <MahjongTile key={`${t}-${ti}`} code={t} size="xs" />
                  ))}
                  {room.lastDiscard && <MahjongTile code={room.lastDiscard.tile} size="xs" highlight />}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Floating My-Turn / Claim Indicator Banner (position: absolute -> ZERO layout shift!) */}
        {(isMyTurn || room.pendingClaims.length > 0) && (
          <div
            style={{
              position: 'absolute',
              bottom: '100%',
              left: '50%',
              transform: 'translateX(-50%)',
              marginBottom: 4,
              pointerEvents: 'none',
              zIndex: 26,
              whiteSpace: 'nowrap',
            }}
          >
            <div
              className="my-turn-glow"
              style={{
                padding: '3px 16px',
                background: me?.isTing
                  ? 'linear-gradient(90deg, rgba(159,18,57,0.95), rgba(225,29,72,0.95), rgba(159,18,57,0.95))'
                  : 'linear-gradient(90deg, rgba(185,28,28,0.92), rgba(217,119,6,0.92), rgba(185,28,28,0.92))',
                border: '1.5px solid #fef08a',
                borderRadius: 999,
                color: '#fff',
                fontSize: 11.5,
                fontWeight: 900,
                letterSpacing: 0.8,
              }}
            >
              {room.pendingClaims.length > 0
                ? `⚡ 可响应操作（剩余 ${countdown}s）`
                : me?.isTing
                  ? `🔥 已报听锁定（+1番）：只能自摸或等点炮`
                  : `🎯 轮到你出牌！（剩余 ${countdown}s）点选后点「出牌」`}
            </div>
          </div>
        )}

        {/* Action Bar: Tenpai Preview (Left) + Big Kaiji Action Medallions / 「出牌」「听牌」 (Right) */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            gap: 8,
            minHeight: 42,
            padding: '0 4px',
          }}
        >
          {/* Left: Tenpai Preview Pill with Remaining Copy Count */}
          <div style={{ flex: 1, minWidth: 0 }}>
            {displayedWaits && (
              <div
                className="kaiji-panel"
                style={{
                  padding: '4px 8px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontSize: 11,
                  maxWidth: '100%',
                }}
              >
                <span style={{ color: '#fde047', fontWeight: 900 }}>
                  {me?.isTing && !tenpaiPreview ? '当前听牌：' : '打出即听：'}
                </span>
                {displayedWaits.map((w) => (
                  <div
                    key={w.tile}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '2px 6px',
                      borderRadius: 5,
                      background: w.meets ? 'rgba(22,163,74,0.34)' : 'rgba(220,38,38,0.34)',
                      border: `1px solid ${w.meets ? '#4ade80' : '#f87171'}`,
                      color: '#fff',
                    }}
                  >
                    <MahjongTile code={w.tile} size="xs" />
                    <div>
                      <div style={{ fontWeight: 900, color: '#fef08a', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span>{TILE_LABELS[w.tile]}</span>
                        <span
                          style={{
                            background: w.remaining > 0 ? '#0284c7' : '#475569',
                            color: '#fff',
                            padding: '0 4px',
                            borderRadius: 3,
                            fontSize: 10,
                          }}
                        >
                          剩{w.remaining}张
                        </span>
                        <span>赢{w.fan}番{w.meets ? '' : `(不足${room.rules.minFan}番)`}</span>
                      </div>
                      <div style={{ fontSize: 9.5, color: '#e2e8f0' }}>
                        {w.fanNames.join(' / ') || '无番和'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Prominent 「出牌」 + 「听牌」 + Big Kaiji Action Medallions (吃/碰/杠/胡/过) */}
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexShrink: 0 }}>
            {/* Explicit 「出牌」 button when a tile is raised on player's turn */}
            {isMyTurn && selectedTile !== null && (
              <button
                onClick={handleConfirmDiscard}
                className="kaiji-btn-primary"
                style={{
                  padding: '9px 22px',
                  fontSize: 16,
                  fontWeight: 900,
                  borderRadius: 999,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                  border: '2px solid #fef08a',
                  color: '#0f172a',
                  boxShadow: '0 0 22px rgba(251,191,36,0.85)',
                }}
              >
                <Send size={16} />
                <span>出牌 ({TILE_LABELS[selectedTile]})</span>
              </button>
            )}

            {/* 「听牌」 Icon Medallion Button when player can Tenpai */}
            {canDeclareTingAny && (
              <ActionMedallion
                kind="ting"
                title="报听（锁定手牌，和牌+1番）"
                badge="+1"
                gradient="linear-gradient(145deg, #be123c, #f43f5e, #fb7185)"
                borderColor="#fef08a"
                glowColor="rgba(244,63,94,0.9)"
                size={58}
                onClick={handleConfirmTing}
              />
            )}

            {/* Self-Turn Actions: 自摸胡 / 暗杠 / 补杠 (Icon Medallions) */}
            {room.selfActions.map((act, idx) => (
              <ActionMedallion
                key={`${act.type}-${act.tile}-${idx}`}
                kind={act.type === 'hu' ? 'hu' : 'kong'}
                title={
                  act.type === 'hu'
                    ? `自摸和牌 (${act.fanTotal}番)`
                    : act.type === 'kong_concealed'
                      ? `暗杠 ${TILE_LABELS[act.tile]}`
                      : `补杠 ${TILE_LABELS[act.tile]}`
                }
                badge={act.type === 'hu' ? `${act.fanTotal}` : undefined}
                gradient={
                  act.type === 'hu'
                    ? 'linear-gradient(145deg, #991b1b, #e11d48, #f59e0b)'
                    : 'linear-gradient(145deg, #0369a1, #0ea5e9, #38bdf8)'
                }
                borderColor="#fef08a"
                glowColor={act.type === 'hu' ? 'rgba(225,29,72,0.95)' : 'rgba(14,165,233,0.85)'}
                size={act.type === 'hu' ? 66 : 58}
                onClick={() => onSelfAction(act.type, act.tile)}
              />
            ))}

            {/* Pending Claims: 胡 / 杠 / 碰 / 吃 (single icon button!) / 过 */}
            {room.pendingClaims.length > 0 && (
              <>
                {room.pendingClaims.some((c) => c.type === 'hu') && (
                  <ActionMedallion
                    kind="hu"
                    title={`点炮和牌 (${room.pendingClaims.find((c) => c.type === 'hu')?.fanTotal || 8}番)`}
                    badge={`${room.pendingClaims.find((c) => c.type === 'hu')?.fanTotal || 8}`}
                    gradient="linear-gradient(145deg, #991b1b, #e11d48, #f59e0b)"
                    borderColor="#fef08a"
                    glowColor="rgba(225,29,72,0.95)"
                    size={66}
                    onClick={() => onClaim('hu')}
                  />
                )}
                {room.pendingClaims.some((c) => c.type === 'kong') && (
                  <ActionMedallion
                    kind="kong"
                    title="明杠"
                    gradient="linear-gradient(145deg, #0369a1, #0ea5e9, #38bdf8)"
                    borderColor="#fef08a"
                    glowColor="rgba(14,165,233,0.85)"
                    size={58}
                    onClick={() => onClaim('kong')}
                  />
                )}
                {room.pendingClaims.some((c) => c.type === 'pong') && (
                  <ActionMedallion
                    kind="pong"
                    title="碰"
                    gradient="linear-gradient(145deg, #b45309, #f59e0b, #fde047)"
                    borderColor="#fef9c3"
                    glowColor="rgba(245,158,11,0.85)"
                    size={58}
                    onClick={() => onClaim('pong')}
                  />
                )}
                {chiOptions.length > 0 && (
                  <ActionMedallion
                    kind="chi"
                    title={chiOptions.length > 1 ? `吃（${chiOptions.length}种组合可选）` : '吃'}
                    badge={chiOptions.length > 1 ? `×${chiOptions.length}` : undefined}
                    gradient="linear-gradient(145deg, #065f46, #10b981, #34d399)"
                    borderColor="#a7f3d0"
                    glowColor="rgba(16,185,129,0.85)"
                    size={58}
                    onClick={() => {
                      if (chiOptions.length === 1) {
                        onClaim('chi', chiOptions[0].tiles);
                      } else {
                        setChiPickerOpen((v) => !v);
                      }
                    }}
                  />
                )}
                <ActionMedallion
                  kind="pass"
                  title="过"
                  gradient="linear-gradient(145deg, #1e293b, #334155, #475569)"
                  borderColor="#94a3b8"
                  glowColor="rgba(148,163,184,0.4)"
                  size={50}
                  onClick={() => {
                    setChiPickerOpen(false);
                    onClaim('pass');
                  }}
                />
              </>
            )}
          </div>
        </div>

        {/* Bottom Hand Row: Compact My Card + Responsive 14-Tile Hand (Zero Scroll, Zero Top Clipping!) */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6, overflow: 'visible' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flexShrink: 0 }}>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>{renderMelds(me)}{renderFlowers(me)}</div>
            {renderPlayerCard(me, 'bottom')}
          </div>

          <div
            className={isMyTurn ? 'my-turn-glow' : ''}
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'flex-end',
              flexWrap: 'nowrap',
              gap: 2,
              padding: '18px 6px 4px',
              borderRadius: 8,
              border: isMyTurn ? '2px solid #fbbf24' : '2px solid rgba(148,163,184,0.22)',
              background: 'linear-gradient(180deg, rgba(7,15,18,0.94), rgba(5,10,13,0.98))',
              overflow: 'visible',
              position: 'relative',
              zIndex: 22,
            }}
          >
            {myHand.map((t, idx) => {
              const isLockedTile = Boolean(me?.isTing && idx !== myHand.length - 1);
              const isFreshFlower = isFlower(t);
              return (
                <div
                  key={`${t}-${idx}`}
                  style={isFreshFlower && idx === myHand.length - 1 ? { marginLeft: 8 } : undefined}
                >
                  <MahjongTile
                    code={t}
                    responsiveHand
                    backStyle={user.equippedTileBack}
                    selected={selectedIdx === idx}
                    highlight={isFreshFlower}
                    recommended={!isFreshFlower && recommendedDiscardIndices.has(idx)}
                    dimmed={isLockedTile}
                    onClick={() => {
                      if (!isFreshFlower) handleTileTap(idx);
                    }}
                  />
                </div>
              );
            })}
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
          {myChar.quickPhrases.map((phrase, pIdx) => (
            <button
              key={phrase}
              onClick={() => {
                soundEngine.unlock();
                onSendChat(phrase, pIdx);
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

      {/* Leave / Minimize Confirmation Modal */}
      {leaveConfirmOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            background: 'rgba(5,6,12,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div className="kaiji-panel" style={{ width: 380, maxWidth: '92vw', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 17, fontWeight: 900, color: '#fde047' }}>离开当前对局</div>
            <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.6 }}>
              选择「暂回大厅」将保留本局并由 AI 暂时托管，您随时可以回到本局；选择「彻底退出」将放弃本局（若全桌真人均已退出，本局将强制解散）。
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                onClick={() => {
                  setLeaveConfirmOpen(false);
                  onMinimize();
                }}
                className="kaiji-btn-primary"
                style={{ flex: 1, padding: '9px 0', fontSize: 13 }}
              >
                暂回大厅（保留对局）
              </button>
              <button
                onClick={() => {
                  setLeaveConfirmOpen(false);
                  onLeave();
                }}
                className="kaiji-btn-secondary"
                style={{ flex: 1, padding: '9px 0', fontSize: 13, color: '#f87171', borderColor: '#ef4444' }}
              >
                彻底退出对局
              </button>
            </div>
            <button
              onClick={() => setLeaveConfirmOpen(false)}
              className="kaiji-btn-secondary"
              style={{ padding: '6px 0', fontSize: 12 }}
            >
              取消，继续打牌
            </button>
          </div>
        </div>
      )}

      {/* Ready-Check Center Overlay (All non-AI players must set Ready to start!) */}
      {room.status === 'ready_check' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 48,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            className="kaiji-panel"
            style={{
              pointerEvents: 'auto',
              padding: '18px 28px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              border: '2px solid #fbbf24',
              boxShadow: '0 0 36px rgba(251,191,36,0.45), 0 12px 32px rgba(0,0,0,0.85)',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
              牌局准备确认
            </div>
            <div style={{ fontSize: 12, color: '#cbd5e1' }}>
              所有真人玩家均点击「准备」后，牌局正式开始（AI 已自动准备）
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              {room.players
                .filter((p) => !p.isBot)
                .map((p) => (
                  <div
                    key={p.seatIndex}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      background: p.ready ? 'rgba(22,163,74,0.28)' : 'rgba(51,65,85,0.65)',
                      border: `1px solid ${p.ready ? '#4ade80' : '#94a3b8'}`,
                      fontSize: 12,
                      fontWeight: 800,
                      color: '#fff',
                    }}
                  >
                    {p.nickname} · <span style={{ color: p.ready ? '#4ade80' : '#fbbf24' }}>{p.ready ? '准备中' : '未准备'}</span>
                  </div>
                ))}
            </div>
            <button
              onClick={() => onSetReady(!me.ready)}
              className={me.ready ? 'kaiji-btn-secondary' : 'kaiji-btn-primary'}
              style={{
                padding: '10px 34px',
                fontSize: 16,
                fontWeight: 900,
                marginTop: 2,
                boxShadow: me.ready ? undefined : '0 0 22px rgba(225,29,72,0.75)',
              }}
            >
              {me.ready ? '已准备（点击取消准备）' : '点击准备，开始牌局'}
            </button>
          </div>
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
