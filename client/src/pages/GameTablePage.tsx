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
  VoiceInvitePayload,
  WIND_NAMES,
  evaluateMcrHand,
  findWaitingTiles,
  getRank,
  getSuit,
  isFlower,
} from '@guobiao/shared';
import { MahjongTile } from '../components/MahjongTile';
import { ConfirmModal } from '../components/ConfirmModal';
import { VolumeControlButton } from '../components/VolumeControlButton';
import { voiceClient } from '../audio/voiceClient';
import { useIsTablet } from '../hooks/useIsTablet';
import { TableVfxOverlay } from '../components/TableVfxOverlay';
import { RoomHistoryModal } from '../components/RoomHistoryModal';
import { PlayerProfileModal } from '../components/PlayerProfileModal';
import { CheatControlModal } from '../components/CheatControlModal';
import { HuBufferOverlay } from '../components/HuBufferOverlay';
import { SettlementOverlay } from './SettlementOverlay';
import { Bot, Eye, LogOut, MessageSquare, Mic, MicOff, MoreHorizontal, PhoneCall, PhoneOff, Send, Video, VideoOff, Volume2, VolumeX, Trophy, SlidersHorizontal } from 'lucide-react';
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
  voiceMode: 'audio' | 'video';
  voiceMicOn: boolean;
  voiceCameraOn: boolean;
  voiceSpeakerOn: boolean;
  videoUserIds: string[];
  voiceInvite: VoiceInvitePayload | null;
  onStartVoice: (mode: 'audio' | 'video') => void;
  onJoinVoice: () => void;
  onDeclineVoice: () => void;
  onLeaveVoice: () => void;
  onEndVoice: () => void;
  onToggleVoiceMic: () => void;
  onToggleVoiceCamera: () => void;
  onToggleVoiceSpeaker: () => void;
  onMinimize: () => void;
  onLeave: () => void;
  onCheatConfigUpdated?: (cfg: NonNullable<UserProfile['cheatConfig']>) => void;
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

const AvatarVideo: React.FC<{ userId: string; isSelf: boolean }> = React.memo(({ userId, isSelf }) => {
  const ref = React.useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    voiceClient.attachVideoElement(userId, el);
    return () => voiceClient.detachVideoElement(userId, el);
  }, [userId]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={isSelf}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        borderRadius: 6,
        display: 'block',
        transform: isSelf ? 'scaleX(-1)' : undefined,
      }}
    />
  );
});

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
  voiceMode,
  voiceMicOn,
  voiceCameraOn,
  voiceSpeakerOn,
  videoUserIds,
  voiceInvite,
  onStartVoice,
  onJoinVoice,
  onDeclineVoice,
  onLeaveVoice,
  onEndVoice,
  onToggleVoiceMic,
  onToggleVoiceCamera,
  onToggleVoiceSpeaker,
  onMinimize,
  onLeave,
  onCheatConfigUpdated,
}) => {
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [chiPickerOpen, setChiPickerOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [countdown, setCountdown] = useState(15);
  const isTablet = useIsTablet();
  const [stackModalSeat, setStackModalSeat] = useState<number | null>(null);
  const [voiceModePickerOpen, setVoiceModePickerOpen] = useState(false);
  const [huBufferDoneKey, setHuBufferDoneKey] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [cheatOpen, setCheatOpen] = useState(false);
  const [xrayPanelOpen, setXrayPanelOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [freshRightTile, setFreshRightTile] = useState<TileCode | null>(null);
  const [markedNewTile, setMarkedNewTile] = useState<TileCode | null>(null);
  const lastDrawnKeyRef = useRef<string>('');
  const freshDrawnTimerRef = useRef<number | null>(null);

  const settlementKey = room.settlement
    ? `${room.handNumber}-${room.settlement.winnerSeat ?? 'd'}-${room.settlement.winType}-${room.settlement.totalFan}-${room.settlement.winningTile ?? ''}`
    : null;
  const showHuBuffer = Boolean(room.settlement && settlementKey && huBufferDoneKey !== settlementKey);

  useEffect(() => {
    if (!room.settlement) {
      setHuBufferDoneKey(null);
    }
  }, [room.settlement]);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: React.ReactNode;
    confirmLabel?: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);

  const mySeat = room.mySeat;
  const me = room.players[mySeat];
  const rightSeat = (mySeat + 1) % 4;
  const topSeat = (mySeat + 2) % 4;
  const leftSeat = (mySeat + 3) % 4;

  const isMyTurn =
    room.status === 'playing' &&
    room.currentTurnSeat === mySeat &&
    room.pendingClaims.length === 0 &&
    !room.awaitingOtherClaims;
  const myHand = me?.hand || [];

  // Reset selection & chi picker when turn/claims/hand change
  useEffect(() => {
    setSelectedIdx(null);
  }, [myHand.length, room.currentTurnSeat]);

  // Keep newly drawn tile separated on the far right for 1.0s, then slot into sorted hand
  // while keeping the Plan B top-right translucent '新' corner badge until player performs an action!
  useEffect(() => {
    if (!isMyTurn || !me?.lastDrawn || myHand.length % 3 !== 2) {
      if (freshDrawnTimerRef.current) {
        window.clearTimeout(freshDrawnTimerRef.current);
        freshDrawnTimerRef.current = null;
      }
      setFreshRightTile(null);
      setMarkedNewTile(null);
      return;
    }
    const drawKey = `${room.handNumber}-${room.wallRemaining}-${me.lastDrawn}-${myHand.length}`;
    if (drawKey !== lastDrawnKeyRef.current) {
      lastDrawnKeyRef.current = drawKey;
      setFreshRightTile(me.lastDrawn);
      setMarkedNewTile(me.lastDrawn);
      if (freshDrawnTimerRef.current) window.clearTimeout(freshDrawnTimerRef.current);
      freshDrawnTimerRef.current = window.setTimeout(() => {
        // After 1.0s, slot into sorted hand; keep markedNewTile so '新' stays until player acts!
        setFreshRightTile(null);
        freshDrawnTimerRef.current = null;
      }, 1000);
    }
  }, [isMyTurn, me?.lastDrawn, myHand.length, room.handNumber, room.wallRemaining]);

  useEffect(() => {
    return () => {
      if (freshDrawnTimerRef.current) window.clearTimeout(freshDrawnTimerRef.current);
    };
  }, []);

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
        if (m.type === 'kong_concealed' && p.seatIndex !== mySeat) continue;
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

  const getFixedCardPosStyle = (pos: 'top' | 'left' | 'right' | 'bottom'): React.CSSProperties => {
    if (pos === 'top') return { top: isTablet ? 10 : 8, left: '50%', transform: 'translateX(-50%)' };
    if (pos === 'left') return { top: isTablet ? 74 : 68, left: isTablet ? 14 : 10 };
    if (pos === 'right') return { top: isTablet ? 74 : 68, right: isTablet ? 14 : 10 };
    return { bottom: isTablet ? 14 : 10, left: isTablet ? 14 : 10 };
  };

  const renderPlayerCard = (p: PublicPlayerState, pos: 'top' | 'left' | 'right' | 'bottom') => {
    const cdef = CHARACTER_MAP[p.characterId] || CHARACTER_MAP.kaiji;
    const activeTurn = room.status === 'playing' && room.currentTurnSeat === p.seatIndex;
    const bubble = chatBubbles.find((b) => b.seatIndex === p.seatIndex);
    const isInVoice = Boolean(p.userId && room.voiceSession?.participantIds.includes(p.userId));
    const isDealer = p.seatIndex === room.dealerSeat;
    const isMeCard = p.seatIndex === mySeat;
    const showCheatBadge = Boolean(p.cheatEnabled || (isMeCard && user.cheatEnabled));
    const bSize = isTablet ? 26 : 16;
    const bOff = isTablet ? -8 : -5;
    const bBorder = isTablet ? '2px solid' : '1.5px solid';
    const bFont = isTablet ? 13 : 8.5;
    const bIcon = isTablet ? 14 : 9;

    return (
      <div
        style={{
          position: 'absolute',
          ...getFixedCardPosStyle(pos),
          width: isTablet ? 132 : 132,
          height: isTablet ? 244 : 48,
          minWidth: isTablet ? 132 : 132,
          maxWidth: isTablet ? 132 : 132,
          zIndex: 25,
          overflow: 'visible',
          flexShrink: 0,
        }}
      >
        {activeTurn && <div className="kaiji-marquee-ring" />}
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: isTablet ? 'column' : 'row',
            alignItems: 'center',
            gap: isTablet ? 4 : 6,
            padding: isTablet ? '5px 5px 6px 5px' : '4px 7px 4px 5px',
            background: activeTurn
              ? 'linear-gradient(135deg, rgba(108,16,44,0.95), rgba(14,18,30,0.97))'
              : 'rgba(11, 13, 20, 0.92)',
            border: activeTurn
              ? '1.5px solid transparent'
              : '1.5px solid rgba(148,163,184,0.28)',
            boxShadow: activeTurn ? 'none' : '0 2px 10px rgba(0,0,0,0.65)',
            borderRadius: 6,
            overflow: 'visible',
          }}
        >
        <div style={{ position: 'relative', width: isTablet ? 120 : 34, height: isTablet ? 184 : 34, flexShrink: 0 }}>
          {isTablet && p.userId && videoUserIds.includes(p.userId) ? (
            <div
              style={{
                width: 120,
                height: 184,
                borderRadius: 6,
                border: `1.5px solid ${p.isTing ? '#f43f5e' : '#4ade80'}`,
                background: '#0f172a',
                overflow: 'hidden',
              }}
            >
              <AvatarVideo userId={p.userId} isSelf={p.userId === user.id} />
            </div>
          ) : (
            <img
              src={isTablet ? (p.portraitUrl || p.avatarUrl || cdef.portraitUrl) : (p.avatarUrl || p.portraitUrl || cdef.avatarUrl)}
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = isTablet ? cdef.portraitUrl : cdef.avatarUrl; }}
              alt={p.nickname || cdef.name}
              title={!p.isBot && p.userId ? '点击查看玩家战绩' : undefined}
              onClick={!p.isBot && p.userId ? () => setProfileUserId(p.userId!) : undefined}
              style={{
                width: isTablet ? 120 : 34,
                height: isTablet ? 184 : 34,
                objectFit: isTablet ? 'contain' : 'cover',
                objectPosition: isTablet ? 'bottom center' : 'top',
                borderRadius: isTablet ? 6 : 4,
                border: `1.5px solid ${p.isTing ? '#f43f5e' : cdef.accentColor}`,
                background: isTablet
                  ? `radial-gradient(circle at 50% 62%, ${cdef.themeColor}44, #0b101d 78%)`
                  : '#0f172a',
                display: 'block',
              }}
            />
          )}

          {/* Top-Left: Ready pill during ready_check/round_end, else Dealer 庄 badge */}
          {(room.status === 'ready_check' || room.status === 'round_end') && !p.isBot ? (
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
                zIndex: 7,
              }}
            >
              {p.ready ? '准备中' : '未准备'}
            </div>
          ) : isDealer ? (
            <div
              title="庄家"
              style={{
                position: 'absolute',
                top: bOff,
                left: bOff,
                width: bSize,
                height: bSize,
                borderRadius: '50%',
                background: '#e11d48',
                border: `${bBorder} #fef08a`,
                color: '#fff',
                fontSize: bFont,
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: isTablet ? '0 0 8px rgba(225,29,72,0.9)' : '0 1px 4px rgba(0,0,0,0.8)',
                zIndex: 6,
              }}
            >
              庄
            </div>
          ) : null}

          {/* Top-Right: 听 badge */}
          {p.isTing && (
            <div
              title="已报听（和牌+1番）"
              style={{
                position: 'absolute',
                top: bOff,
                right: bOff,
                width: bSize,
                height: bSize,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #e11d48, #f59e0b)',
                border: `${bBorder} #fef08a`,
                color: '#fff',
                fontSize: bFont,
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 8px rgba(244,63,94,0.95)',
                zIndex: 6,
              }}
            >
              听
            </div>
          )}

          {/* Bottom-Right: Cheat badge (self only) + Voice Mic icon */}
          {showCheatBadge && (
            <div
              title="已开启作弊功能"
              style={{
                position: 'absolute',
                bottom: bOff,
                right: bOff,
                width: bSize,
                height: bSize,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #d97706, #7c3aed)',
                border: `${bBorder} #fde047`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 8px rgba(251,191,36,0.9)',
                zIndex: 7,
              }}
            >
              <SlidersHorizontal size={bIcon} color="#fef08a" />
            </div>
          )}
          {isInVoice && (
            <div
              title="正在房间语音通话中"
              style={{
                position: 'absolute',
                bottom: showCheatBadge ? bOff + bSize + 2 : bOff,
                right: bOff,
                width: bSize,
                height: bSize,
                borderRadius: '50%',
                background: '#16a34a',
                border: `${bBorder} #bbf7d0`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 6px rgba(34,197,94,0.9)',
                zIndex: 6,
              }}
            >
              <Mic size={bIcon} color="#fff" />
            </div>
          )}

          {/* Bottom-Left: Auto-managed / AI Robot icon */}
          {(!p.isBot && p.isAutoManaged) && (
            <div
              title="托管中"
              style={{
                position: 'absolute',
                bottom: bOff,
                left: bOff,
                width: bSize,
                height: bSize,
                borderRadius: '50%',
                background: '#0284c7',
                border: `${bBorder} #bae6fd`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 1px 6px rgba(2,132,199,0.8)',
                zIndex: 6,
              }}
            >
              <Bot size={bIcon} color="#fff" />
            </div>
          )}
        </div>

        {/* Fixed 2-line info: Wind + Nickname, Coins only (no dynamic tags that stretch card!) */}
        <div style={{ minWidth: 0, flex: 1, width: isTablet ? '100%' : undefined, overflow: 'hidden', lineHeight: 1.25, textAlign: isTablet ? 'center' : 'left' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: isTablet ? 'center' : 'flex-start', gap: 3 }}>
            <span
              style={{
                background: isDealer ? '#e11d48' : '#334155',
                color: '#fef08a',
                fontSize: 9,
                fontWeight: 900,
                padding: '0 3px',
                borderRadius: 2,
                flexShrink: 0,
              }}
            >
              {WIND_NAMES[p.wind]}
            </span>
            <span
              style={{
                fontSize: isTablet ? 13.5 : 11,
                fontWeight: 800,
                color: '#fff',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {p.nickname}
            </span>
          </div>
          <div style={{ fontSize: isTablet ? 12 : 10, color: '#fbbf24', fontWeight: 800, marginTop: 2, whiteSpace: 'nowrap' }}>
            {p.coins.toLocaleString()}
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
      </div>
    );
  };

  type StackGroup = {
    kind: 'chi' | 'pong' | 'kong' | 'kong_concealed' | 'flower';
    label: string;
    tiles: TileCode[];
  };

  const buildModalGroupsForPlayer = (p: PublicPlayerState): StackGroup[] => {
    const groups: StackGroup[] = [];
    for (const m of p.melds) {
      const label =
        m.type === 'kong_concealed'
          ? '暗杠'
          : m.type === 'kong_exposed' || m.type === 'kong_added'
            ? '明杠'
            : m.type === 'pong'
              ? '碰牌'
              : '吃牌';
      groups.push({
        kind: m.type === 'kong_concealed' ? 'kong_concealed' : m.type.startsWith('kong') ? 'kong' : m.type === 'pong' ? 'pong' : 'chi',
        label,
        tiles: m.tiles,
      });
    }
    if (p.flowers && p.flowers.length > 0) {
      groups.push({ kind: 'flower', label: '花牌', tiles: p.flowers });
    }
    return groups;
  };

  const buildStackRowsForPlayer = (p: PublicPlayerState): StackGroup[] => {
    const rows: StackGroup[] = [];
    for (const g of buildModalGroupsForPlayer(p)) {
      if (g.kind === 'flower' && g.tiles.length > 4) {
        // Every >4 flowers splits into a new row (ZERO horizontal overlap!)
        for (let i = 0; i < g.tiles.length; i += 4) {
          rows.push({ kind: 'flower', label: '花牌', tiles: g.tiles.slice(i, i + 4) });
        }
      } else {
        rows.push(g);
      }
    }
    // Descending: largest rows at bottom (behind), smallest rows at top (front)
    return rows.sort((a, b) => b.tiles.length - a.tiles.length);
  };

  const renderStackZone = (p: PublicPlayerState, pos: 'top' | 'left' | 'right' | 'bottom') => {
    const rows = buildStackRowsForPlayer(p);
    if (rows.length === 0) return null;
    const isMe = p.seatIndex === mySeat;
    const alignRight = pos === 'right';
    const posStyle: React.CSSProperties =
      pos === 'top'
        ? { top: isTablet ? 58 : 44, left: isTablet ? 'calc(50% + 76px)' : 'calc(50% + 72px)', height: isTablet ? 60 : 48, transform: isTablet ? 'scale(1.18)' : undefined, transformOrigin: 'left top' }
        : pos === 'left'
          ? { top: isTablet ? 346 : 138, left: isTablet ? 14 : 10, height: isTablet ? 60 : 48, transform: isTablet ? 'scale(1.2)' : undefined, transformOrigin: 'left top' }
          : pos === 'right'
            ? { top: isTablet ? 346 : 138, right: isTablet ? 14 : 10, height: isTablet ? 60 : 48, transform: isTablet ? 'scale(1.2)' : undefined, transformOrigin: 'right top' }
            : { bottom: isTablet ? 266 : 64, left: isTablet ? 14 : 10, height: isTablet ? 60 : 48, transform: isTablet ? 'scale(1.2)' : undefined, transformOrigin: 'left bottom' };

    return (
      <div
        data-testid={`stack-zone-${pos}`}
        onClick={() => setStackModalSeat(p.seatIndex)}
        title={`点击展开查看 ${p.nickname} 的副露与花牌`}
        style={{
          position: 'absolute',
          width: 132,
          cursor: 'pointer',
          zIndex: 22,
          ...posStyle,
        }}
      >
        {rows.map((group, idx) => {
          const isConcealedKong = group.kind === 'kong_concealed' && !isMe;
          return (
            <div
              key={`${pos}-stack-${idx}`}
              style={{
                position: 'absolute',
                bottom: idx * 4,
                ...(alignRight ? { right: 0 } : { left: 0 }),
                zIndex: idx + 1,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                padding: 2,
                borderRadius: 4,
                background: group.kind === 'flower' ? 'rgba(131,24,67,0.72)' : 'rgba(5,10,14,0.72)',
                border: group.kind === 'flower' ? '1px solid rgba(244,114,182,0.5)' : '1px solid rgba(251,191,36,0.32)',
                boxShadow: '0 3px 6px rgba(0,0,0,0.78)',
              }}
            >
              {group.tiles.map((t, ti) => (
                <MahjongTile
                  key={`${idx}-${ti}-${t}`}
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

      {/* Fixed Top-Left Room Badge */}
      <div className="kaiji-panel" style={{ position: 'absolute', top: 8, left: 10, padding: '4px 9px', fontSize: 11, color: '#fde047', zIndex: 30 }}>
        <div style={{ fontWeight: 900 }}>房号 {room.roomCode}</div>
        <div style={{ color: '#cbd5e1', fontSize: 10 }}>
          {WIND_NAMES[room.roundWind]}风圈 · 第{room.handNumber}/{room.totalHands}局 · 底分{room.rules.baseBet}
        </div>
      </div>

      {/* Fixed Top-Right Utility Buttons */}
      <div style={{ position: 'absolute', top: 8, right: 10, display: 'flex', gap: 5, alignItems: 'center', zIndex: 30 }}>
        {room.voiceEnabled && (() => {
          const vs = room.voiceSession;
          const inVoice = Boolean(voiceConnected || (vs?.active && vs.participantIds.includes(user.id)));
          const isVoiceHost = Boolean(vs?.active && vs.hostUserId === user.id);

          if (!vs?.active) {
            return (
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setVoiceModePickerOpen((v) => !v)}
                  className="kaiji-btn-secondary"
                  style={{ padding: '5px 8px', display: 'flex', alignItems: 'center', gap: 3 }}
                  title="发起语音或视频通话"
                >
                  <PhoneCall size={14} color="#4ade80" />
                </button>
                {voiceModePickerOpen && (
                  <div
                    className="kaiji-panel"
                    style={{
                      position: 'absolute',
                      top: '115%',
                      right: 0,
                      zIndex: 70,
                      padding: 6,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      whiteSpace: 'nowrap',
                      border: '1.5px solid #4ade80',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.85)',
                    }}
                  >
                    <button
                      onClick={() => {
                        setVoiceModePickerOpen(false);
                        onStartVoice('audio');
                      }}
                      className="kaiji-btn-secondary"
                      style={{ padding: '5px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
                    >
                      <Mic size={13} color="#4ade80" /> 语音通话
                    </button>
                    <button
                      onClick={() => {
                        setVoiceModePickerOpen(false);
                        onStartVoice('video');
                      }}
                      className="kaiji-btn-primary"
                      style={{ padding: '5px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}
                    >
                      <Video size={13} color="#fef08a" /> 视频通话
                    </button>
                  </div>
                )}
              </div>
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
              {(vs?.mode === 'video' || voiceMode === 'video') && (
                <button
                  onClick={onToggleVoiceCamera}
                  className="kaiji-btn-secondary"
                  style={{
                    padding: '5px 8px',
                    borderColor: voiceCameraOn ? '#4ade80' : '#ef4444',
                    background: voiceCameraOn ? 'rgba(22,163,74,0.28)' : 'rgba(220,38,38,0.28)',
                  }}
                  title={voiceCameraOn ? '关闭摄像头' : '开启摄像头'}
                >
                  {voiceCameraOn ? <Video size={14} color="#4ade80" /> : <VideoOff size={14} color="#f87171" />}
                </button>
              )}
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
                onClick={isVoiceHost ? () => setConfirmState({ title: '结束全房语音？', message: '你是本次语音发起人，确认后将结束整个房间的语音通话。', confirmLabel: '结束全房语音', danger: true, action: onEndVoice }) : onLeaveVoice}
                className="kaiji-btn-secondary"
                style={{ padding: '5px 8px', borderColor: '#f87171', background: 'rgba(185,28,28,0.35)' }}
                title={isVoiceHost ? '结束全房语音通话' : '退出房间语音（可随时再加入）'}
              >
                <PhoneOff size={14} color="#fca5a5" />
              </button>
            </>
          );
        })()}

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
              <b style={{ color: '#fde047' }}>{voiceInvite.hostNickname}</b> 邀请加入{voiceInvite.mode === 'video' ? '视频通话' : '语音'}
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

        {user.cheatEnabled && user.cheatConfig?.xrayHands && (
          <button
            onClick={() => setXrayPanelOpen((v) => !v)}
            className="kaiji-btn-secondary"
            style={{
              padding: isTablet ? '5px 8px' : '5px 7px',
              fontSize: 11,
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              borderColor: xrayPanelOpen ? '#38bdf8' : 'rgba(56,189,248,0.65)',
              background: xrayPanelOpen ? 'rgba(14,116,144,0.45)' : undefined,
              color: '#7dd3fc',
            }}
            title="展开/收起三家明牌透视浮层"
          >
            <Eye size={14} color="#38bdf8" />
            {isTablet && <span>透视</span>}
          </button>
        )}
        {user.cheatEnabled && (
          <button
            onClick={() => setCheatOpen(true)}
            className="kaiji-btn-secondary"
            style={{
              padding: isTablet ? '5px 8px' : '5px 7px',
              fontSize: 11,
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              borderColor: 'rgba(245,158,11,0.75)',
              color: '#fde047',
            }}
            title="麻将作弊控制台"
          >
            <SlidersHorizontal size={14} color="#fbbf24" />
            {isTablet && <span>作弊</span>}
          </button>
        )}
        {isTablet && (
          <button
            onClick={() => setHistoryOpen(true)}
            className="kaiji-btn-secondary"
            style={{ padding: '5px 8px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
            title="查看本房对局战绩与每局手牌"
          >
            <Trophy size={13} color="#fbbf24" />
            <span>战绩{room.handHistory && room.handHistory.length > 0 ? `(${room.handHistory.length})` : ''}</span>
          </button>
        )}
        <button
          onClick={() => onToggleAutoManage(!me.isAutoManaged)}
          className={me.isAutoManaged ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
          style={{ padding: isTablet ? '5px 8px' : '5px 7px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
          title={me.isAutoManaged ? '取消托管' : '切换AI托管'}
        >
          <Bot size={14} />
          {isTablet && <span>{me.isAutoManaged ? '取消托管' : '托管'}</span>}
        </button>
        {isTablet ? (
          <>
            <button
              onClick={() => setChatOpen((v) => !v)}
              className="kaiji-btn-secondary"
              style={{ padding: '5px 8px' }}
              title="快捷短语"
            >
              <MessageSquare size={14} color="#fbbf24" />
            </button>
            <VolumeControlButton compact />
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
          </>
        ) : (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setMobileMoreOpen((v) => !v)}
              className="kaiji-btn-secondary"
              style={{
                padding: '5px 7px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderColor: mobileMoreOpen ? '#fde047' : undefined,
              }}
              title="更多菜单"
            >
              <MoreHorizontal size={15} color="#fde047" />
            </button>
            {mobileMoreOpen && (
              <>
                <div
                  onClick={() => setMobileMoreOpen(false)}
                  style={{ position: 'fixed', inset: 0, zIndex: 49 }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    zIndex: 50,
                    minWidth: 132,
                    background: 'rgba(10,14,24,0.96)',
                    border: '1px solid rgba(251,191,36,0.45)',
                    borderRadius: 9,
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
                    backdropFilter: 'blur(6px)',
                  }}
                >
                  <button
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setHistoryOpen(true);
                    }}
                    className="kaiji-btn-secondary"
                    style={{ padding: '6px 9px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-start' }}
                  >
                    <Trophy size={14} color="#fbbf24" />
                    <span>战绩{room.handHistory && room.handHistory.length > 0 ? `(${room.handHistory.length})` : ''}</span>
                  </button>
                  <button
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setChatOpen((v) => !v);
                    }}
                    className="kaiji-btn-secondary"
                    style={{ padding: '6px 9px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-start' }}
                  >
                    <MessageSquare size={14} color="#fbbf24" />
                    <span>快捷短语</span>
                  </button>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px', gap: 6 }}>
                    <span style={{ fontSize: 12, color: '#cbd5e1' }}>音量</span>
                    <VolumeControlButton compact />
                  </div>
                  <button
                    onClick={() => {
                      setMobileMoreOpen(false);
                      if (room.status === 'playing' || room.status === 'round_end') {
                        setLeaveConfirmOpen(true);
                      } else {
                        onLeave();
                      }
                    }}
                    className="kaiji-btn-secondary"
                    style={{ padding: '6px 9px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-start', color: '#fca5a5', borderColor: 'rgba(248,113,113,0.45)' }}
                  >
                    <LogOut size={14} color="#f87171" />
                    <span>离开牌桌</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 4 Strictly Fixed-Anchor Player Cards */}
      {renderPlayerCard(room.players[topSeat], 'top')}
      {renderPlayerCard(room.players[leftSeat], 'left')}
      {renderPlayerCard(room.players[rightSeat], 'right')}
      {renderPlayerCard(me, 'bottom')}

      {/* 4 Nearly-Completely-Overlapped Pyramid Stack Zones (click to expand modal) */}
      {renderStackZone(room.players[topSeat], 'top')}
      {renderStackZone(room.players[leftSeat], 'left')}
      {renderStackZone(room.players[rightSeat], 'right')}
      {renderStackZone(me, 'bottom')}

      {/* Subtle Hand-Count Indicators for ALL 3 Opponents (Top, Left, Right) */}
      <div
        style={{
          position: 'absolute',
          top: isTablet ? 74 : 58,
          left: '50%',
          transform: 'translateX(-50%)',
          fontSize: isTablet ? 12 : 10,
          color: '#cbd5e1',
          background: 'rgba(10,14,24,0.72)',
          padding: '1px 8px',
          borderRadius: 99,
          border: '1px solid rgba(148,163,184,0.28)',
          zIndex: 12,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        对家手牌 {room.players[topSeat].handCount} 张
      </div>
      <div style={{ position: 'absolute', top: isTablet ? 324 : 120, left: isTablet ? 16 : 12, fontSize: isTablet ? 12.5 : 10, color: '#cbd5e1', zIndex: 12, pointerEvents: 'none' }}>
        手牌 {room.players[leftSeat].handCount} 张
      </div>
      <div style={{ position: 'absolute', top: isTablet ? 324 : 120, right: isTablet ? 16 : 12, fontSize: isTablet ? 12.5 : 10, color: '#cbd5e1', zIndex: 12, pointerEvents: 'none' }}>
        手牌 {room.players[rightSeat].handCount} 张
      </div>

      {/* Plan A: iPad always-on mini X-ray strips for all 3 opponents */}
      {isTablet && user.cheatEnabled && user.cheatConfig?.xrayHands && room.status === 'playing' && (() => {
        const renderMiniXray = (p: PublicPlayerState, style: React.CSSProperties) => {
          const concealedKongs = p.melds.filter((m) => m.type === 'kong_concealed');
          if (!p.hand || (p.hand.length === 0 && concealedKongs.length === 0)) return null;
          return (
            <div
              style={{
                position: 'absolute',
                background: 'transparent',
                border: 'none',
                padding: 0,
                display: 'grid',
                gridTemplateColumns: 'repeat(2, auto)',
                gap: 2,
                alignItems: 'center',
                justifyItems: 'center',
                zIndex: 13,
                pointerEvents: 'none',
                ...style,
              }}
            >
              {p.hand.map((xt, xi) => (
                <MahjongTile key={`ax-${p.seatIndex}-${xi}-${xt}`} code={xt} size="xs" backStyle={user.equippedTileBack} />
              ))}
              {concealedKongs.map((m, mi) => (
                <div
                  key={`axk-${p.seatIndex}-${mi}`}
                  style={{
                    position: 'relative',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    outline: '1px solid #fbbf24',
                    borderRadius: 3,
                  }}
                >
                  <MahjongTile code={m.tiles[0]} size="xs" backStyle={user.equippedTileBack} />
                  <span
                    style={{
                      position: 'absolute',
                      top: -2,
                      right: -2,
                      background: '#b45309',
                      color: '#fef08a',
                      fontSize: 7.5,
                      fontWeight: 900,
                      padding: '0 2px',
                      borderRadius: 2,
                      lineHeight: 1.2,
                    }}
                  >
                    暗
                  </span>
                </div>
              ))}
            </div>
          );
        };
        return (
          <>
            {renderMiniXray(room.players[topSeat], {
              top: 10,
              right: 'calc(50% + 74px)',
              transform: 'scale(0.82)',
              transformOrigin: 'top right',
            })}
            {renderMiniXray(room.players[leftSeat], {
              top: 74,
              left: 152,
              transform: 'scale(0.82)',
              transformOrigin: 'top left',
            })}
            {renderMiniXray(room.players[rightSeat], {
              top: 74,
              right: 152,
              transform: 'scale(0.82)',
              transformOrigin: 'top right',
            })}
          </>
        );
      })()}

      {/* Plan B: One-tap floating 3-opponent X-ray panel (mobile & iPad) */}
      {xrayPanelOpen && user.cheatEnabled && user.cheatConfig?.xrayHands && (
        <div
          style={{
            position: 'fixed',
            top: isTablet ? 58 : 48,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 48,
            width: 'min(94vw, 560px)',
            maxHeight: '72vh',
            overflowY: 'auto',
            background: 'rgba(10,18,32,0.94)',
            border: '1.5px solid rgba(56,189,248,0.65)',
            borderRadius: 10,
            padding: '10px 12px',
            boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            backdropFilter: 'blur(6px)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12.5, fontWeight: 900, color: '#7dd3fc', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Eye size={14} color="#38bdf8" />
              三家明牌透视
            </span>
            <button
              onClick={() => setXrayPanelOpen(false)}
              className="kaiji-btn-secondary"
              style={{ padding: '2px 8px', fontSize: 11 }}
            >
              收起
            </button>
          </div>
          {([
            ['对家', room.players[topSeat]],
            ['上家', room.players[leftSeat]],
            ['下家', room.players[rightSeat]],
          ] as [string, PublicPlayerState][]).map(([posLabel, p]) => {
            const concealedKongs = p.melds.filter((m) => m.type === 'kong_concealed');
            return (
              <div
                key={`xp-${p.seatIndex}`}
                style={{
                  background: 'rgba(15,23,42,0.75)',
                  border: '1px solid rgba(148,163,184,0.28)',
                  borderRadius: 7,
                  padding: '6px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#e2e8f0' }}>
                  <span>
                    <strong style={{ color: '#fde047', marginRight: 5 }}>{posLabel}</strong>
                    {p.nickname}
                    {p.isTing && <span style={{ marginLeft: 5, color: '#fb7185', fontWeight: 900 }}>[听]</span>}
                  </span>
                  <span style={{ color: '#94a3b8' }}>手牌 {p.hand?.length ?? p.handCount} 张</span>
                </div>
                {p.hand && p.hand.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
                    {p.hand.map((xt, xi) => (
                      <MahjongTile key={`xp-${p.seatIndex}-${xi}-${xt}`} code={xt} size="xs" backStyle={user.equippedTileBack} />
                    ))}
                    {concealedKongs.map((m, mi) => (
                      <div
                        key={`xpk-${p.seatIndex}-${mi}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 1,
                          paddingLeft: 4,
                          marginLeft: 3,
                          borderLeft: '1px solid rgba(251,191,36,0.55)',
                        }}
                      >
                        <span style={{ fontSize: 9.5, color: '#fde047', fontWeight: 900, marginRight: 2 }}>暗杠</span>
                        <MahjongTile code={m.tiles[0]} size="xs" backStyle={user.equippedTileBack} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: 11, color: '#64748b' }}>暂无手牌数据</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Locked Center Compass & 4 Discard Rivers (hard margin from side stacks) */}
      <div
        style={{
          position: 'absolute',
          top: isTablet ? 260 : 64,
          bottom: isTablet ? 158 : 112,
          left: isTablet ? 172 : 152,
          right: isTablet ? 172 : 152,
          transform: isTablet ? 'scale(1.16)' : undefined,
          transformOrigin: 'center center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          zIndex: 8,
        }}
      >
        {renderRiver(room.players[topSeat], 240)}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {renderRiver(room.players[leftSeat], 182)}

          <div
            style={{
              width: 92,
              height: 92,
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
            <div style={{ fontSize: 10.5, fontWeight: 900, color: '#fde047' }}>{WIND_NAMES[room.roundWind]}风圈</div>
            <div
              style={{
                fontSize: room.turnDeadlineMs === 0 ? 18 : 24,
                fontWeight: 900,
                color: room.turnDeadlineMs === 0 ? '#38bdf8' : countdown <= 5 ? '#ef4444' : '#fff',
                lineHeight: 1.1,
              }}
            >
              {room.turnDeadlineMs === 0 ? '∞' : countdown}
            </div>
            <div style={{ fontSize: 9.5, color: '#cbd5e1' }}>余 {room.wallRemaining} 张</div>
          </div>

          {renderRiver(room.players[rightSeat], 182)}
        </div>

        {renderRiver(me, 250)}
      </div>

      {/* Spacer pushes bottom hand bar neatly to the bottom edge */}
      <div style={{ flex: 1, pointerEvents: 'none' }} />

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
            padding: isTablet ? '0 10px 0 158px' : '0 4px 0 144px',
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
                onClick={() => { setFreshRightTile(null); setMarkedNewTile(null); onSelfAction(act.type, act.tile); }}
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

        {/* Bottom Hand Row: Left space reserved for strictly fixed bottom avatar card */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 6, overflow: 'visible', paddingLeft: isTablet ? 158 : 142 }}>

          <div
            style={{
              flex: 1,
              minWidth: 0,
              position: 'relative',
              zIndex: 22,
              borderRadius: 8,
            }}
          >
            {isMyTurn && <div className="kaiji-marquee-ring" style={{ borderRadius: 10 }} />}
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'flex-end',
                flexWrap: 'nowrap',
                gap: 2,
                padding: '18px 6px 4px',
                borderRadius: 8,
                border: isMyTurn ? '2px solid transparent' : '2px solid rgba(148,163,184,0.22)',
                background: 'linear-gradient(180deg, rgba(7,15,18,0.96), rgba(5,10,13,0.99))',
                overflow: 'visible',
              }}
            >
            {(() => {
              const rightOrigIdx = freshRightTile ? myHand.lastIndexOf(freshRightTile) : -1;
              const markedOrigIdx = markedNewTile ? myHand.lastIndexOf(markedNewTile) : -1;
              const ordered = myHand.map((t, idx) => ({
                t,
                idx,
                isFreshRight: false,
                isMarkedNew: idx === markedOrigIdx,
              }));
              if (rightOrigIdx !== -1) {
                const [picked] = ordered.splice(rightOrigIdx, 1);
                picked.isFreshRight = true;
                ordered.push(picked);
              }
              return ordered.map(({ t, idx, isFreshRight, isMarkedNew }, renderPos) => {
                const isLockedTile = Boolean(me?.isTing && idx !== myHand.length - 1);
                const isFreshFlower = isFlower(t);
                const separatedRight = isFreshRight || (isFreshFlower && renderPos === ordered.length - 1);
                return (
                  <div
                    key={`${t}-${idx}`}
                    style={{
                      position: 'relative',
                      marginLeft: separatedRight ? 14 : undefined,
                      transition: 'margin-left 0.18s ease',
                    }}
                  >
                    <MahjongTile
                      code={t}
                      responsiveHand
                      backStyle={user.equippedTileBack}
                      selected={selectedIdx === idx}
                      highlight={isFreshFlower || isFreshRight}
                      recommended={!isFreshFlower && recommendedDiscardIndices.has(idx)}
                      isNew={isMarkedNew && !isFreshFlower}
                      dimmed={isLockedTile}
                      onClick={() => {
                        if (!isFreshFlower) handleTileTap(idx);
                      }}
                    />
                  </div>
                );
              });
            })()}
            </div>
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

      {/* Persistent Discard Spotlight while player can 吃/碰/杠/胡 (stays until claim or pass!) */}
      {room.status === 'playing' &&
        room.pendingClaims.length > 0 &&
        room.lastDiscard &&
        !(activeVfx?.type === 'discard' && activeVfx.tile === room.lastDiscard.tile) &&
        (() => {
          const ld = room.lastDiscard!;
          const discP = room.players[ld.seatIndex];
          const dc = CHARACTER_MAP[discP?.characterId || 'kaiji'] || CHARACTER_MAP.kaiji;
          const tileLabel = TILE_LABELS[ld.tile] || ld.tile;
          return (
            <div
              data-testid="persistent-claim-spotlight"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 57,
                pointerEvents: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                  padding: '12px 22px',
                  background: 'linear-gradient(155deg, rgba(14,15,22,0.95), rgba(30,10,18,0.93))',
                  border: `2px solid ${dc.accentColor}`,
                  borderRadius: 10,
                  boxShadow: `0 0 36px ${dc.themeColor}, 0 8px 28px rgba(0,0,0,0.85)`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#fef08a', fontWeight: 900 }}>
                  <img
                    src={dc.avatarUrl}
                    alt={dc.name}
                    style={{ width: 22, height: 22, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1px solid ${dc.accentColor}` }}
                  />
                  <span>{discP?.nickname || dc.name} 打出</span>
                </div>
                <MahjongTile code={ld.tile} size="xl" highlight />
                <div style={{ fontSize: 18, fontWeight: 900, color: '#fff', letterSpacing: 2 }}>{tileLabel}</div>
              </div>
            </div>
          );
        })()}

      {/* Expanded Meld & Flower Detail Modal (all flowers merged into ONE row!) */}
      {stackModalSeat !== null &&
        room.players[stackModalSeat] &&
        (() => {
          const sp = room.players[stackModalSeat];
          const isMeModal = sp.seatIndex === mySeat;
          const modalGroups = buildModalGroupsForPlayer(sp);
          return (
            <div
              data-testid="stack-detail-modal"
              onClick={() => setStackModalSeat(null)}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 85,
                background: 'rgba(2, 6, 12, 0.72)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 16,
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: 460,
                  maxWidth: '94vw',
                  background: 'linear-gradient(180deg, #0f172a, #090d16)',
                  border: '2px solid #fbbf24',
                  borderRadius: 10,
                  padding: '14px 16px',
                  boxShadow: '0 20px 50px rgba(0,0,0,0.85)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 6 }}>
                  <span style={{ fontSize: 14, fontWeight: 900, color: '#fde047' }}>
                    {sp.nickname} · 副露与花牌明细
                  </span>
                  <button
                    className="kaiji-btn-secondary"
                    style={{ padding: '4px 12px', fontSize: 12 }}
                    onClick={() => setStackModalSeat(null)}
                  >
                    关闭
                  </button>
                </div>
                {user.cheatEnabled && user.cheatConfig?.xrayHands && !isMeModal && sp.hand && sp.hand.length > 0 && (
                  <div style={{ background: 'rgba(14,116,144,0.22)', border: '1px solid rgba(56,189,248,0.45)', borderRadius: 6, padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 10.5, fontWeight: 900, color: '#7dd3fc' }}>👁 透视对手手牌（{sp.hand.length} 张）</span>
                    <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                      {sp.hand.map((xt, xi) => (
                        <MahjongTile key={`xray-${xi}-${xt}`} code={xt} size="xs" backStyle={user.equippedTileBack} />
                      ))}
                    </div>
                  </div>
                )}
                {modalGroups.length === 0 ? (
                  <div style={{ fontSize: 12, color: '#94a3b8', padding: '12px 0', textAlign: 'center' }}>暂无副露或花牌</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: '60vh', overflowY: 'auto' }}>
                    {modalGroups.map((g, gi) => {
                      const hide = g.kind === 'kong_concealed' && !isMeModal;
                      return (
                        <div
                          key={`modal-grp-${gi}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            background: 'rgba(255,255,255,0.04)',
                            padding: '6px 10px',
                            borderRadius: 6,
                          }}
                        >
                          <span style={{ fontSize: 11, fontWeight: 800, color: g.kind === 'flower' ? '#f9a8d4' : '#fde047', minWidth: 42 }}>
                            {g.label}
                          </span>
                          <div style={{ display: 'flex', gap: 3, flexWrap: 'nowrap', overflowX: 'auto' }}>
                            {g.tiles.map((t, ti) => (
                              <MahjongTile
                                key={`mg-${gi}-${ti}-${t}`}
                                code={hide ? undefined : t}
                                faceDown={hide}
                                size="sm"
                                backStyle={user.equippedTileBack}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => {
            const fn = confirmState.action;
            setConfirmState(null);
            fn();
          }}
        />
      )}

      {/* Action & Special Cut-in VFX Overlay */}
      {!showHuBuffer && <TableVfxOverlay activeVfx={activeVfx} lowPower={lowPower} />}

      {/* 5s Win Buffer Showcase (2s on draw) with 6-character VFX, portrait & winner hand */}
      {room.settlement && showHuBuffer && settlementKey && (
        <HuBufferOverlay
          room={room}
          settlement={room.settlement}
          lowPower={lowPower}
          onComplete={() => setHuBufferDoneKey(settlementKey)}
        />
      )}

      {/* Round / Match Settlement Overlay */}
      {room.settlement && !showHuBuffer && (
        <SettlementOverlay
          room={room}
          settlement={room.settlement}
          onNextRound={onReadyNext}
          onBackToLobby={onLeave}
          onOpenRoomHistory={() => setHistoryOpen(true)}
        />
      )}

      {cheatOpen && user.cheatEnabled && (
        <CheatControlModal
          initialConfig={user.cheatConfig}
          onSaved={(nextCfg) => onCheatConfigUpdated?.(nextCfg)}
          onClose={() => setCheatOpen(false)}
        />
      )}

      {profileUserId && <PlayerProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}

      {historyOpen && (
        <RoomHistoryModal
          room={room}
          backStyle={user.equippedTileBack}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </div>
  );
};
