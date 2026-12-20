import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BRAVE_RANK_FACTORS,
  BRAVE_TIER_LIST,
  BRAVE_TIERS,
  BravePlayerPublicState,
  BraveRoomSnapshot,
  BraveTierKey,
  CHARACTER_MAP,
  CharacterId,
  FriendSummary,
  UserProfile,
  VoiceInvitePayload,
  calcBravePayout,
  getBravePointerPos,
  getBraveStepConfig,
  isBravePointerHit,
} from '@guobiao/shared';
import {
  ArrowLeft,
  Check,
  Coins,
  Copy,
  Crown,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Play,
  ShieldAlert,
  UserPlus,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { ConfirmModal } from '../components/ConfirmModal';
import { PlayerProfileModal } from '../components/PlayerProfileModal';
import { VolumeControlButton } from '../components/VolumeControlButton';
import { useIsTablet } from '../hooks/useIsTablet';

interface BraveRoadPageProps {
  user: UserProfile;
  room: BraveRoomSnapshot | null;
  friends: FriendSummary[];
  onRequestFriends: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (roomCode: string) => void;
  onSetTier: (tier: BraveTierKey) => void;
  onStartGame: () => void;
  onSetReady: (ready: boolean) => void;
  onClickAction: (payload: { dtMs: number; clientPos: number; startPos: number }) => void;
  onWindIdle: () => void;
  onReturnWaiting: () => void;
  onLeaveRoom: () => void;
  onInviteUser: (targetUserId: string) => void;
  onBackToLobby: () => void;
  // Audio-only persistent voice props (NO video!)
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
}

// Zoomed-out 2D scene metrics (~28% smaller than before for expansive 74m sky vista)
const STEP_PX = 116;
const STEP_DURATION_MS = 320;
const START_POS = 0.05;

interface FallPipItem {
  id: string;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  startedAt: number;
}

interface RemoteVisualState {
  worldX: number;
  fromX: number;
  toX: number;
  stepAnim: number;
  lastStep: number;
  fallProgress: number;
  shockUntil: number;
  lastFallEventAt: number;
}

function useBraveSfx() {
  const ctxRef = useRef<AudioContext | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  const getCtx = useCallback(() => {
    const gain = soundEngine.getEffectiveGain();
    if (gain <= 0) return null;
    if (!ctxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) ctxRef.current = new AC();
    }
    if (ctxRef.current && ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  const playTone = useCallback((freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number) => {
    const ctx = getCtx();
    const gain = soundEngine.getEffectiveGain();
    if (!ctx || gain <= 0) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    g.gain.setValueAtTime(Math.max(0.001, vol * gain), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  }, [getCtx]);

  const playNoise = useCallback((dur: number, vol: number, filterFreq: number) => {
    const ctx = getCtx();
    const gain = soundEngine.getEffectiveGain();
    if (!ctx || gain <= 0) return;
    const bufSize = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = filterFreq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, vol * gain), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(ctx.destination);
    src.start();
  }, [getCtx]);

  return useMemo(() => ({
    step: () => {
      playTone(155, 0.11, 'triangle', 0.22, 90);
      playTone(540, 0.09, 'sine', 0.1, 740);
    },
    shock: () => {
      playNoise(0.42, 0.28, 1800);
      playTone(115, 0.42, 'sawtooth', 0.2, 65);
    },
    wind: () => playNoise(0.95, 0.22, 480),
    fall: () => {
      playTone(460, 0.8, 'sawtooth', 0.18, 55);
      playNoise(0.6, 0.15, 300);
    },
    win: () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        const tid = window.setTimeout(() => playTone(f, 0.25, 'triangle', 0.18), i * 90);
        timersRef.current.push(tid);
      });
    },
    tick: (urgent = false) => {
      playTone(urgent ? 980 : 740, 0.08, 'square', urgent ? 0.14 : 0.08);
    },
  }), [playTone, playNoise]);
}

const POSES = ['stand', 'walk_a', 'walk_b', 'cry', 'wind', 'shock', 'fall', 'win'] as const;

const BRAVE_VICTORY_SHOUTS: Record<CharacterId, string> = {
  kaiji: '活下来了！！跨越 74 米！！',
  endou: '哼，这笔暴利归我了！！',
  ohtsuki: '哈哈哈！！轻松过关！！',
  tonegawa: '区区高空钢梁，不过如此！！',
  ichijou: '完美抵达！！胜利属于我！！',
  hyoudou: '愚蠢的游戏，本帝王轻松踏破！！',
};

export const BraveRoadPage: React.FC<BraveRoadPageProps> = ({
  user,
  room,
  friends,
  onRequestFriends,
  onCreateRoom,
  onJoinRoom,
  onSetTier,
  onStartGame,
  onSetReady,
  onClickAction,
  onWindIdle,
  onReturnWaiting,
  onLeaveRoom,
  onInviteUser,
  onBackToLobby,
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
}) => {
  const isTablet = useIsTablet();
  const sfx = useBraveSfx();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerElRef = useRef<HTMLDivElement | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [abandonOpen, setAbandonOpen] = useState(false);
  const [btnPressed, setBtnPressed] = useState(false);
  const [stepPaused, setStepPaused] = useState(false);
  const stepPauseTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (stepPauseTimerRef.current) window.clearTimeout(stepPauseTimerRef.current);
    };
  }, []);
  const [flash, setFlash] = useState<'none' | 'shock' | 'wind'>('none');
  const [toast, setToast] = useState<{ text: string; color: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [victoryCutscene, setVictoryCutscene] = useState<{
    characterId: CharacterId;
    nickname: string;
    rank: number;
    quote: string;
  } | null>(null);
  const [settlementDelayActive, setSettlementDelayActive] = useState(false);
  const victoryTimersRef = useRef<number[]>([]);
  const lastVictoryKeyRef = useRef<string>('');

  const clearVictoryTimers = useCallback(() => {
    victoryTimersRef.current.forEach((id) => window.clearTimeout(id));
    victoryTimersRef.current = [];
  }, []);

  useEffect(() => clearVictoryTimers, [clearVictoryTimers]);

  const [fallPips, setFallPips] = useState<FallPipItem[]>([]);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [voiceRejoinConfirmOpen, setVoiceRejoinConfirmOpen] = useState(false);
  const [prepWalkTick, setPrepWalkTick] = useState(0);
  const lastCountdownSecBeepRef = useRef<number>(99);

  // On-demand sprite cache for all characters present in current room + self
  const spriteCacheRef = useRef<Record<string, HTMLImageElement>>({});
  const ensureCharSprites = useCallback((charId: CharacterId) => {
    const cache = spriteCacheRef.current;
    if (!cache['__bg']) {
      const bg = new Image();
      bg.src = '/assets/brave/bg_skyline.jpg';
      cache['__bg'] = bg;
    }
    for (const pose of POSES) {
      const key = `${charId}_${pose}`;
      if (!cache[key]) {
        const img = new Image();
        img.src = `/assets/brave/${charId}_${pose}.png`;
        cache[key] = img;
      }
    }
    if (charId === 'kaiji' && !cache['kaiji_cry_b']) {
      const img = new Image();
      img.src = '/assets/brave/kaiji_cry_b.png';
      cache['kaiji_cry_b'] = img;
    }
    if (!cache['kurofuku']) {
      const kuro = new Image();
      kuro.src = '/assets/brave/kurofuku.png';
      cache['kurofuku'] = kuro;
    }
  }, []);

  useEffect(() => {
    ensureCharSprites(user.equippedCharacter);
    if (room) {
      room.players.forEach((p) => ensureCharSprites(p.characterId));
    }
  }, [ensureCharSprites, room, user.equippedCharacter]);

  // Prep-room animated walking loop for occupied seats
  useEffect(() => {
    if (!room || room.status !== 'waiting') return;
    const t = window.setInterval(() => setPrepWalkTick((v) => (v + 1) % 4), 240);
    return () => window.clearInterval(t);
  }, [room?.status]);

  // Live countdown ticker + urgent final-5s beep
  useEffect(() => {
    if (!room || room.status !== 'playing' || !room.countdownEndsAt) {
      lastCountdownSecBeepRef.current = 99;
      return;
    }
    const t = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const secLeft = Math.ceil((room.countdownEndsAt! - now) / 1000);
      if (secLeft >= 1 && secLeft <= 5 && secLeft < lastCountdownSecBeepRef.current) {
        lastCountdownSecBeepRef.current = secLeft;
        sfx.tick(secLeft <= 3);
      }
    }, 100);
    return () => window.clearInterval(t);
  }, [room?.status, room?.countdownEndsAt, sfx]);

  // Clean up expired Fall-Cam PiP windows after 3.0s
  useEffect(() => {
    if (fallPips.length === 0) return;
    const t = window.setInterval(() => {
      const now = Date.now();
      setFallPips((prev) => prev.filter((item) => now - item.startedAt < 3000));
    }, 250);
    return () => window.clearInterval(t);
  }, [fallPips.length]);

  const myPlayer: BravePlayerPublicState | null = useMemo(() => {
    if (!room) return null;
    return room.players.find((p) => p.userId === user.id) || null;
  }, [room, user.id]);

  const isHost = Boolean(room && room.hostUserId === user.id);
  const tierSpec = room ? BRAVE_TIERS[room.tier] : BRAVE_TIERS.low;

  // Deterministic step config from shared engine (seed + step + wind)
  const myStepConfig = useMemo(() => {
    if (!room || room.status !== 'playing' || !myPlayer || !room.seed) {
      return getBraveStepConfig(12345, 'low', 0, false, 0);
    }
    const isWind = myPlayer.status === 'wind';
    return getBraveStepConfig(room.seed, room.tier, myPlayer.step, isWind, myPlayer.windHits);
  }, [room, myPlayer]);

  // Local deterministic timing & visual interpolation refs
  const timingRef = useRef({
    segmentStartPerf: performance.now(),
    windWarnUntilPerf: 0,
    windEnteredSafe: false,
    windHitThisSweep: false,
    lastStatus: '' as string,
    lastStep: -1,
    lastWindHits: -1,
    lastEventAt: 0,
    clickLockUntil: 0,
    stepPauseUntilPerf: 0,
    frozenPointerPos: START_POS,
    lastClickPos: START_POS,
    cameraShake: 0,
  });

  // Safe zone visual state: holds old zone for 0.8s during the 1s step pause, then zips to new zone in 0.2s!
  const [displayedZone, setDisplayedZone] = useState<{ zoneLeft: number; zoneWidth: number }>({
    zoneLeft: myStepConfig.zoneLeft,
    zoneWidth: myStepConfig.zoneWidth,
  });
  const zoneShiftTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (zoneShiftTimerRef.current) {
      window.clearTimeout(zoneShiftTimerRef.current);
      zoneShiftTimerRef.current = null;
    }
    const pauseLeftMs = timingRef.current.stepPauseUntilPerf - performance.now();
    if (myPlayer?.status === 'walking' && pauseLeftMs > 220) {
      // Wait until 0.8s (200ms before 1.0s pause ends), then zip into new zone in 0.2s!
      const delayMs = Math.max(0, pauseLeftMs - 200);
      zoneShiftTimerRef.current = window.setTimeout(() => {
        setDisplayedZone({ zoneLeft: myStepConfig.zoneLeft, zoneWidth: myStepConfig.zoneWidth });
        zoneShiftTimerRef.current = null;
      }, delayMs);
    } else {
      setDisplayedZone({ zoneLeft: myStepConfig.zoneLeft, zoneWidth: myStepConfig.zoneWidth });
    }
    return () => {
      if (zoneShiftTimerRef.current) {
        window.clearTimeout(zoneShiftTimerRef.current);
        zoneShiftTimerRef.current = null;
      }
    };
  }, [myStepConfig.zoneLeft, myStepConfig.zoneWidth, myPlayer?.status]);

  // Strong-wind 0.5s click position VFX markers on the timing bar
  const [windClickMarks, setWindClickMarks] = useState<Array<{ id: number; pos: number; hit: boolean }>>([]);
  const windMarkTimersRef = useRef<number[]>([]);
  useEffect(() => {
    return () => {
      windMarkTimersRef.current.forEach((id) => window.clearTimeout(id));
      windMarkTimersRef.current = [];
    };
  }, []);

  const playersVisRef = useRef<Map<string, RemoteVisualState>>(new Map());
  const roomRef = useRef<BraveRoomSnapshot | null>(room);
  roomRef.current = room;
  const stepCfgRef = useRef(myStepConfig);
  stepCfgRef.current = myStepConfig;

  const toastTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, color = '#fef08a', dur = 900) => {
    setToast({ text, color });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), dur);
  }, []);

  const triggerFlash = useCallback((kind: 'shock' | 'wind', dur = 420) => {
    setFlash(kind);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlash('none'), dur);
  }, []);

  // React to authoritative server state updates (sync animations, SFX, off-screen Fall-Cam PiP)
  useEffect(() => {
    if (!room) {
      playersVisRef.current.clear();
      setFallPips([]);
      return;
    }

    const totalLen = BRAVE_TIERS[room.tier].steps * STEP_PX;
    const nowPerf = performance.now();
    const tRef = timingRef.current;
    const cw = canvasRef.current?.getBoundingClientRect().width || window.innerWidth;

    // Update each player's visual interpolation state
    const activeIds = new Set<string>();
    for (const p of room.players) {
      activeIds.add(p.userId);
      let vis = playersVisRef.current.get(p.userId);
      const targetX =
        p.status === 'finished'
          ? totalLen + 56
          : p.step === 0
          ? -38
          : p.step * STEP_PX;

      if (!vis) {
        vis = {
          worldX: targetX,
          fromX: targetX,
          toX: targetX,
          stepAnim: 1,
          lastStep: p.step,
          fallProgress: p.status === 'fallen' ? 1 : 0,
          shockUntil: 0,
          lastFallEventAt: p.status === 'fallen' ? (p.lastEventAt || Date.now()) : 0,
        };
        playersVisRef.current.set(p.userId, vis);
      } else {
        if (room.status === 'waiting') {
          vis.worldX = -38;
          vis.fromX = -38;
          vis.toX = -38;
          vis.stepAnim = 1;
          vis.lastStep = 0;
          vis.fallProgress = 0;
          vis.shockUntil = 0;
          vis.lastFallEventAt = 0;
        } else {
          if (p.step !== vis.lastStep || (p.status === 'finished' && vis.toX !== targetX)) {
            vis.fromX = vis.worldX;
            vis.toX = targetX;
            vis.stepAnim = 0;
            vis.lastStep = p.step;
          }
          if (p.status === 'shocked') {
            vis.shockUntil = nowPerf + 880;
          }
          // Detect newly fallen OTHER player -> check if off-screen to trigger Fall-Cam PiP!
          if (
            p.status === 'fallen' &&
            p.userId !== user.id &&
            p.lastEventAt &&
            p.lastEventAt !== vis.lastFallEventAt
          ) {
            vis.lastFallEventAt = p.lastEventAt;
            vis.fallProgress = 0;
            const myVis = playersVisRef.current.get(user.id);
            const myX = myVis ? myVis.worldX : -38;
            const relScreenX = cw * 0.5 + (vis.worldX - myX);
            const isOffScreen = relScreenX < 10 || relScreenX > cw - 10;
            if (isOffScreen) {
              setFallPips((prev) => [
                ...prev.slice(-1),
                {
                  id: `${p.userId}_${p.lastEventAt}`,
                  userId: p.userId,
                  nickname: p.nickname,
                  characterId: p.characterId,
                  startedAt: Date.now(),
                },
              ]);
            }
          }
        }
      }
    }
    for (const id of Array.from(playersVisRef.current.keys())) {
      if (!activeIds.has(id)) playersVisRef.current.delete(id);
    }

    // Reset victory cutscene state when returning to waiting room
    if (room.status === 'waiting') {
      clearVictoryTimers();
      setVictoryCutscene(null);
      setSettlementDelayActive(false);
      lastVictoryKeyRef.current = '';
      timingRef.current.stepPauseUntilPerf = 0;
      setStepPaused(false);
    }

    // Sync self timing segment & SFX (include 'finished' so final step victory triggers even in solo / last-finisher!)
    if (myPlayer && (room.status === 'playing' || room.status === 'finished')) {
      const eventChanged = Boolean(myPlayer.lastEventAt && myPlayer.lastEventAt !== tRef.lastEventAt);
      const segmentChanged =
        myPlayer.step !== tRef.lastStep ||
        myPlayer.status !== tRef.lastStatus ||
        myPlayer.windHits !== tRef.lastWindHits;

      if (eventChanged && myPlayer.lastEventAt) {
        tRef.lastEventAt = myPlayer.lastEventAt;
        switch (myPlayer.lastEventType) {
          case 'step':
            sfx.step();
            showToast(`稳步迈出第 ${myPlayer.step} 步`, '#6ee7b7', 450);
            break;
          case 'shock':
            tRef.stepPauseUntilPerf = 0;
            setStepPaused(false);
            sfx.shock();
            tRef.cameraShake = 14;
            triggerFlash('shock', 520);
            showToast(`⚡ 高压触电！（失误 ${myPlayer.mistakes}/3）`, '#38bdf8', 850);
            break;
          case 'wind_start':
            sfx.wind();
            tRef.windWarnUntilPerf = nowPerf + 950;
            triggerFlash('wind', 520);
            showToast('⚠ 高空强风来袭！准备连中 3 次！', '#fde047', 900);
            break;
          case 'wind_hit':
            sfx.step();
            tRef.cameraShake = 5;
            showToast(`稳住 ${myPlayer.windHits}/3！放空已清零`, '#fef08a', 600);
            break;
          case 'wind_clear':
            sfx.step();
            showToast('连续 3 次稳住！强风平息！', '#6ee7b7', 900);
            break;
          case 'fall':
            tRef.stepPauseUntilPerf = 0;
            setStepPaused(false);
            sfx.fall();
            tRef.cameraShake = 16;
            triggerFlash('wind', 650);
            showToast('失足坠落！挑战失败！', '#f43f5e', 1300);
            break;
          case 'finish': {
            const vKey = `${room.seed}_${myPlayer.lastEventAt}`;
            if (lastVictoryKeyRef.current !== vKey) {
              lastVictoryKeyRef.current = vKey;
              clearVictoryTimers();
              setSettlementDelayActive(true);
              showToast(`🏆 踏上终点楼顶！`, '#facc15', 900);
              const cid = myPlayer.characterId;
              const nick = myPlayer.nickname;
              const rk = myPlayer.finishRank || 1;
              // Step 1 (0 ~ 850ms): Let character walk completely onto the right rooftop!
              const t1 = window.setTimeout(() => {
                sfx.win();
                setVictoryCutscene({
                  characterId: cid,
                  nickname: nick,
                  rank: rk,
                  quote: BRAVE_VICTORY_SHOUTS[cid] || '跨越 74 米！！活下来了！！',
                });
                // Step 2 (3000ms): Display dynamic celebrating/shouting character cutscene, then reveal settlement!
                const t2 = window.setTimeout(() => {
                  setVictoryCutscene(null);
                  setSettlementDelayActive(false);
                }, 3000);
                victoryTimersRef.current.push(t2);
              }, 850);
              victoryTimersRef.current.push(t1);
            }
            break;
          }
        }
      }

      if (segmentChanged) {
        tRef.lastStep = myPlayer.step;
        tRef.lastStatus = myPlayer.status;
        tRef.lastWindHits = myPlayer.windHits;
        tRef.windEnteredSafe = false;
        tRef.windHitThisSweep = false;
        if (myPlayer.status === 'wind' && myPlayer.windHits === 0 && tRef.windWarnUntilPerf > nowPerf) {
          tRef.segmentStartPerf = tRef.windWarnUntilPerf;
          tRef.stepPauseUntilPerf = 0;
          setStepPaused(false);
        } else if (myPlayer.status === 'walking' && myPlayer.lastEventType === 'step' && tRef.stepPauseUntilPerf > nowPerf) {
          tRef.segmentStartPerf = tRef.stepPauseUntilPerf;
        } else {
          tRef.segmentStartPerf = nowPerf;
        }
      }
    } else {
      tRef.lastStep = -1;
      tRef.lastStatus = '';
      tRef.lastWindHits = -1;
    }
  }, [clearVictoryTimers, myPlayer, room, sfx, showToast, triggerFlash, user.id]);

  // User clicks circular button or presses Spacebar -> send deterministic {dtMs, clientPos, startPos} to server!
  const triggerLocalClick = useCallback(() => {
    const r = roomRef.current;
    if (!r || r.status !== 'playing') return;
    const me = r.players.find((p) => p.userId === user.id);
    if (!me || (me.status !== 'walking' && me.status !== 'wind')) return;

    const nowPerf = performance.now();
    const tRef = timingRef.current;
    if (nowPerf < tRef.clickLockUntil) return;
    if (me.status === 'wind' && nowPerf < tRef.windWarnUntilPerf) return;
    if (me.status === 'walking' && nowPerf < tRef.stepPauseUntilPerf) return;

    const dtMs = Math.max(0, nowPerf - tRef.segmentStartPerf);
    const cfg = stepCfgRef.current;
    const clientPos = getBravePointerPos(dtMs, cfg.speed, START_POS);
    tRef.lastClickPos = clientPos;

    if (me.status === 'walking') {
      tRef.frozenPointerPos = clientPos;
      tRef.stepPauseUntilPerf = nowPerf + 1000;
      tRef.clickLockUntil = nowPerf + 1000;
      setStepPaused(true);
      if (stepPauseTimerRef.current) window.clearTimeout(stepPauseTimerRef.current);
      stepPauseTimerRef.current = window.setTimeout(() => {
        setStepPaused(false);
      }, 1000);
    } else {
      tRef.clickLockUntil = nowPerf + 180;
      tRef.windHitThisSweep = true;
      const markId = Date.now() + Math.random();
      const markHit = isBravePointerHit(clientPos, cfg, 0.012);
      setWindClickMarks((prev) => [...prev.slice(-3), { id: markId, pos: clientPos, hit: markHit }]);
      const mt = window.setTimeout(() => {
        setWindClickMarks((prev) => prev.filter((m) => m.id !== markId));
      }, 500);
      windMarkTimersRef.current.push(mt);
    }
    onClickAction({ dtMs: Math.round(dtMs), clientPos, startPos: START_POS });
  }, [onClickAction, user.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        triggerLocalClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerLocalClick]);

  // Main 60fps 2D Multi-Player Side-Scrolling Canvas Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    const easeInOutQuad = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const r = roomRef.current;
      const tRef = timingRef.current;
      const timeSec = now / 1000;

      // 1. Update deterministic pointer position for self
      if (r && r.status === 'playing') {
        const me = r.players.find((p) => p.userId === user.id);
        if (me && (me.status === 'walking' || me.status === 'wind')) {
          const inWindWarn = me.status === 'wind' && now < tRef.windWarnUntilPerf;
          const inStepPause = me.status === 'walking' && now < tRef.stepPauseUntilPerf;
          const cfg = stepCfgRef.current;
          const dtMs = inWindWarn || inStepPause ? 0 : Math.max(0, now - tRef.segmentStartPerf);
          const pos = inStepPause
            ? tRef.frozenPointerPos
            : inWindWarn
            ? START_POS
            : getBravePointerPos(dtMs, cfg.speed, START_POS);
          if (pointerElRef.current) {
            pointerElRef.current.style.left = `${pos * 100}%`;
          }
          // Detect wind idle pass ONLY AFTER player has landed their 1st wind hit (me.windHits >= 1)!
          if (me.status === 'wind' && !inWindWarn && me.windHits >= 1) {
            const inSafe = pos >= cfg.zoneLeft && pos <= cfg.zoneRight;
            if (inSafe) {
              tRef.windEnteredSafe = true;
            } else if (tRef.windEnteredSafe) {
              tRef.windEnteredSafe = false;
              if (tRef.windHitThisSweep) {
                tRef.windHitThisSweep = false;
              } else {
                sfx.wind();
                tRef.cameraShake = 9;
                triggerFlash('wind', 320);
                onWindIdle();
              }
            }
          }
        }
      }

      // 2. Smoothly advance all players' grounded strides & fall progress
      for (const vis of playersVisRef.current.values()) {
        if (vis.stepAnim < 1) {
          vis.stepAnim = Math.min(1, vis.stepAnim + (dt * 1000) / STEP_DURATION_MS);
          vis.worldX = vis.fromX + (vis.toX - vis.fromX) * easeInOutQuad(vis.stepAnim);
        }
      }
      if (r) {
        for (const p of r.players) {
          const vis = playersVisRef.current.get(p.userId);
          if (vis && p.status === 'fallen' && vis.fallProgress < 1) {
            vis.fallProgress = Math.min(1, vis.fallProgress + dt * 1.15);
          }
        }
      }

      // 3. Render 2D Side-Scrolling Multiplayer World (Camera ALWAYS locked on SELF!)
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cw = rect.width;
        const ch = rect.height;
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
          canvas.width = Math.round(cw * dpr);
          canvas.height = Math.round(ch * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.save();

          if (tRef.cameraShake > 0.2) {
            ctx.translate((Math.random() - 0.5) * tRef.cameraShake, (Math.random() - 0.5) * tRef.cameraShake);
            tRef.cameraShake *= 0.87;
          }

          const myVis = playersVisRef.current.get(user.id);
          const cameraX = myVis ? myVis.worldX : -38;
          const activeTier = r ? BRAVE_TIERS[r.tier] : BRAVE_TIERS.low;
          const totalLen = activeTier.steps * STEP_PX;

          // Background 74m Skyline (parallax)
          const bgImg = spriteCacheRef.current['__bg'];
          if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
            const bgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
            const drawH = ch;
            const drawW = Math.max(cw, drawH * bgAspect);
            const scrollX = (((cameraX * 0.14) % drawW) + drawW) % drawW;
            ctx.drawImage(bgImg, -scrollX, 0, drawW, drawH);
            ctx.drawImage(bgImg, drawW - scrollX - 1, 0, drawW, drawH);
            ctx.fillStyle = 'rgba(5, 9, 20, 0.28)';
            ctx.fillRect(0, 0, cw, ch);
          } else {
            ctx.fillStyle = '#070b17';
            ctx.fillRect(0, 0, cw, ch);
          }

          const centerX = cw * 0.5;
          const beamY = ch * 0.62;
          const toScreenX = (wx: number) => centerX + (wx - cameraX);
          const beamStartX = toScreenX(0);
          const beamEndX = toScreenX(totalLen);

          // Zoomed-out thinner electrified steel I-beam
          const visStart = Math.max(-40, beamStartX);
          const visEnd = Math.min(cw + 40, beamEndX);
          if (visEnd > visStart) {
            const beamH = isTablet ? 17 : 13;
            ctx.fillStyle = '#94a3b8';
            ctx.fillRect(visStart, beamY - 2, visEnd - visStart, 3.5);
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(visStart, beamY + 1.5, visEnd - visStart, beamH - 5);
            ctx.fillStyle = '#64748b';
            ctx.fillRect(visStart, beamY + beamH - 3.5, visEnd - visStart, 3.5);

            const myStep = r?.players.find((p) => p.userId === user.id)?.step ?? 0;
            for (let s = 0; s <= activeTier.steps; s++) {
              const sx = toScreenX(s * STEP_PX);
              if (sx < -20 || sx > cw + 20) continue;
              ctx.fillStyle = s <= myStep ? '#facc15' : 'rgba(148,163,184,0.42)';
              ctx.fillRect(sx - 1.5, beamY + 4, 3, 4.5);
            }

            ctx.save();
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
            ctx.lineWidth = 1.8;
            ctx.shadowColor = '#38bdf8';
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.moveTo(visStart, beamY - 2);
            ctx.lineTo(visEnd, beamY - 2);
            ctx.stroke();

            for (let k = 0; k < 2; k++) {
              const sparkWorld = (timeSec * (165 + k * 60) + k * 340) % Math.max(180, totalLen);
              const sx = toScreenX(sparkWorld);
              if (sx > -30 && sx < cw + 30) {
                ctx.strokeStyle = k === 0 ? '#fde047' : '#7dd3fc';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(sx, beamY - 2);
                ctx.lineTo(sx + 7, beamY - 9);
                ctx.lineTo(sx + 14, beamY - 2.5);
                ctx.lineTo(sx + 21, beamY - 8);
                ctx.stroke();
              }
            }
            ctx.restore();
          }

          // Zoomed-out Left Start Building Rooftop
          if (beamStartX > -20) {
            const bRight = beamStartX + 3;
            ctx.fillStyle = '#111827';
            ctx.fillRect(0, beamY - 3, bRight, ch - beamY + 20);
            ctx.fillStyle = '#334155';
            ctx.fillRect(0, beamY - 8, bRight + 3, 8);
            ctx.fillStyle = '#facc15';
            ctx.fillRect(bRight - 14, beamY - 8, 14, 5);
            ctx.fillStyle = 'rgba(148,163,184,0.14)';
            for (let wy = beamY + 14; wy < ch; wy += 28) {
              for (let wx = bRight - 44; wx > -40; wx -= 44) {
                ctx.fillRect(wx, wy, 28, 14);
              }
            }
            ctx.fillStyle = '#94a3b8';
            ctx.font = '800 10.5px sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText('起点楼顶 · 74m', bRight - 10, beamY - 15);
            ctx.textAlign = 'left';

            // Teiai Men in Black (黑衣人) standing on Left Rooftop facing RIGHT
            const kuroImg = spriteCacheRef.current['kurofuku'];
            if (kuroImg && kuroImg.complete && kuroImg.naturalHeight > 0) {
              const kh = isTablet ? 148 : 108;
              const kw = kh * (kuroImg.naturalWidth / kuroImg.naturalHeight);
              const leftOffsets = [155, 205, 255];
              leftOffsets.forEach((off, idx) => {
                const gx = bRight - off;
                const scaleF = idx === 1 ? 0.96 : 1;
                const dh = kh * scaleF;
                const dw = kw * scaleF;
                ctx.save();
                ctx.fillStyle = 'rgba(0,0,0,0.42)';
                ctx.beginPath();
                ctx.ellipse(gx, beamY - 7, dw * 0.48, 3.2, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.drawImage(kuroImg, gx - dw * 0.5, beamY - 8 - dh, dw, dh);
                ctx.restore();
              });
            }
          }

          // Zoomed-out Right Destination Building Rooftop (matching Left Building's architectural craft!)
          if (beamEndX < cw + 40) {
            const bLeft = beamEndX - 3;
            const bW = Math.max(320, cw - bLeft + 60);

            // Main skyscraper concrete facade below rooftop (matches Left Start Building)
            const facadeGrad = ctx.createLinearGradient(bLeft, beamY, bLeft + bW, ch);
            facadeGrad.addColorStop(0, '#111827');
            facadeGrad.addColorStop(1, '#090d16');
            ctx.fillStyle = facadeGrad;
            ctx.fillRect(bLeft, beamY - 3, bW, ch - beamY + 24);

            // Rooftop concrete parapet & steel trim (identical elevation to Left Start Building)
            ctx.fillStyle = '#334155';
            ctx.fillRect(bLeft - 3, beamY - 8, bW + 3, 8);
            ctx.fillStyle = '#64748b';
            ctx.fillRect(bLeft - 3, beamY - 8, bW + 3, 2);

            // Emerald-gold finish landing safety curb right at beam junction
            ctx.fillStyle = '#10b981';
            ctx.fillRect(bLeft - 2, beamY - 8, 18, 5);
            ctx.fillStyle = '#fde047';
            ctx.fillRect(bLeft + 18, beamY - 8, 10, 5);

            // Illuminated skyscraper window grid below rooftop (matches Left Building with warm VIP glow!)
            for (let row = 0, wy = beamY + 14; wy < ch; row++, wy += 28) {
              for (let col = 0, wx = bLeft + 16; wx < bLeft + bW - 12; col++, wx += 44) {
                const isLit = (row + col) % 3 === 0;
                ctx.fillStyle = isLit ? 'rgba(253, 224, 71, 0.24)' : 'rgba(148, 163, 184, 0.14)';
                ctx.fillRect(wx, wy, 28, 14);
                if (isLit) {
                  ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
                  ctx.lineWidth = 0.8;
                  ctx.strokeRect(wx, wy, 28, 14);
                }
              }
            }

            // Steel rooftop safety railing behind the landing pad
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(bLeft + 14, beamY - 22);
            ctx.lineTo(bLeft + 92, beamY - 22);
            ctx.moveTo(bLeft + 14, beamY - 15);
            ctx.lineTo(bLeft + 92, beamY - 15);
            for (let rx = bLeft + 16; rx <= bLeft + 92; rx += 19) {
              ctx.moveTo(rx, beamY - 8);
              ctx.lineTo(rx, beamY - 22);
            }
            ctx.stroke();

            // Set-back Architectural Glass VIP Rooftop Pavilion (leaves spacious landing deck for character!)
            const pavX = bLeft + 94;
            const pavW = Math.max(150, bW - 94);
            const pavH = 82;
            const pavY = beamY - 8 - pavH;

            // Pavilion steel structure & dark glass facade
            const glassGrad = ctx.createLinearGradient(pavX, pavY, pavX, beamY - 8);
            glassGrad.addColorStop(0, '#1e293b');
            glassGrad.addColorStop(0.55, '#0f172a');
            glassGrad.addColorStop(1, '#1e1b2e');
            ctx.fillStyle = glassGrad;
            ctx.fillRect(pavX, pavY, pavW, pavH);

            // Warm interior VIP lounge glow behind panoramic glass mullions
            const loungeGrad = ctx.createLinearGradient(pavX + 10, pavY + 14, pavX + 10, beamY - 12);
            loungeGrad.addColorStop(0, 'rgba(250, 204, 21, 0.16)');
            loungeGrad.addColorStop(0.65, 'rgba(251, 191, 36, 0.32)');
            loungeGrad.addColorStop(1, 'rgba(245, 158, 11, 0.42)');
            ctx.fillStyle = loungeGrad;
            ctx.fillRect(pavX + 10, pavY + 14, pavW - 20, pavH - 18);

            // Glass vertical mullions & diagonal reflection streaks
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
            ctx.lineWidth = 1.4;
            for (let mx = pavX + 10; mx < pavX + pavW - 8; mx += 32) {
              ctx.beginPath();
              ctx.moveTo(mx, pavY + 14);
              ctx.lineTo(mx, beamY - 8);
              ctx.stroke();
            }
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(pavX + 26, pavY + 14);
            ctx.lineTo(pavX + 14, beamY - 10);
            ctx.moveTo(pavX + 74, pavY + 14);
            ctx.lineTo(pavX + 62, beamY - 10);
            ctx.stroke();

            // Pavilion cantilevered roof slab & golden neon crown trim
            ctx.fillStyle = '#334155';
            ctx.fillRect(pavX - 6, pavY - 7, pavW + 6, 9);
            ctx.fillStyle = '#facc15';
            ctx.fillRect(pavX - 6, pavY + 1, pavW + 6, 2);

            // Pulsing red rooftop aviation beacon
            const beaconAlpha = 0.45 + 0.55 * Math.sin(timeSec * 4.2);
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(pavX + 22, pavY - 7);
            ctx.lineTo(pavX + 22, pavY - 26);
            ctx.stroke();
            ctx.save();
            ctx.fillStyle = `rgba(244, 63, 94, ${beaconAlpha.toFixed(2)})`;
            ctx.shadowColor = '#f43f5e';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.arc(pavX + 22, pavY - 27, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Crisp architectural label matching Left Building ('起点楼顶 · 74m')
            ctx.fillStyle = '#fde047';
            ctx.font = '800 10.5px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('终点楼顶 · 74m', bLeft + 10, beamY - 29);

            // Teiai Men in Black (黑衣人) standing on Right Rooftop facing LEFT (horizontally flipped!)
            const kuroImgR = spriteCacheRef.current['kurofuku'];
            if (kuroImgR && kuroImgR.complete && kuroImgR.naturalHeight > 0) {
              const kh = isTablet ? 148 : 108;
              const kw = kh * (kuroImgR.naturalWidth / kuroImgR.naturalHeight);
              const rightOffsets = [150, 200, 250];
              rightOffsets.forEach((off, idx) => {
                const gx = bLeft + off;
                const scaleF = idx === 1 ? 0.96 : 1;
                const dh = kh * scaleF;
                const dw = kw * scaleF;
                ctx.save();
                ctx.fillStyle = 'rgba(0,0,0,0.42)';
                ctx.beginPath();
                ctx.ellipse(gx, beamY - 7, dw * 0.48, 3.2, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.translate(gx, beamY - 8);
                ctx.scale(-1, 1);
                ctx.drawImage(kuroImgR, -dw * 0.5, -dh, dw, dh);
                ctx.restore();
              });
            }
          }

          // Render ALL players (others first, SELF last on top so self is never occluded!)
          if (r) {
            const ordered = [...r.players].sort((a, b) => {
              if (a.userId === user.id) return 1;
              if (b.userId === user.id) return -1;
              return a.seatIndex - b.seatIndex;
            });

            const spriteH = isTablet ? 144 : 104;

            for (const p of ordered) {
              if (p.status === 'forfeit') continue;
              const vis = playersVisRef.current.get(p.userId);
              if (!vis) continue;

              const sx = toScreenX(vis.worldX);
              if (sx < -120 || sx > cw + 120) continue;

              const isMe = p.userId === user.id;
              const prog = p.step / activeTier.steps;
              const isCrying = prog >= 0.65 || p.mistakes >= 2;
              const inWind = p.status === 'wind';
              const isShocked = p.status === 'shocked' || now < vis.shockUntil;
              const isFallen = p.status === 'fallen';
              const isFinished = p.status === 'finished';
              const isMidStride = vis.stepAnim > 0.12 && vis.stepAnim < 0.86;
              const showSkeleton = isShocked && Math.floor(timeSec * 22) % 2 === 0;

              let poseKey = 'stand';
              if (isFinished) poseKey = vis.stepAnim < 0.94 ? (Math.floor(vis.stepAnim * 6) % 2 === 0 ? 'walk_a' : 'walk_b') : 'win';
              else if (isFallen) poseKey = 'fall';
              else if (showSkeleton) poseKey = 'shock';
              else if (inWind) poseKey = 'wind';
              else if (isMidStride) {
                if (isCrying) poseKey = p.characterId === 'kaiji' && p.step % 2 === 0 ? 'cry_b' : 'cry';
                else poseKey = p.step % 2 === 1 ? 'walk_a' : 'walk_b';
              } else {
                poseKey = isCrying ? 'cry' : 'stand';
              }

              const img = spriteCacheRef.current[`${p.characterId}_${poseKey}`] || spriteCacheRef.current[`${p.characterId}_stand`];
              const spriteW = img && img.naturalHeight > 0 ? spriteH * (img.naturalWidth / img.naturalHeight) : spriteH;

              // Subtle depth stagger so 6 players at start don't overlap identically
              const depthOffsetY = isMe ? 0 : ((p.seatIndex % 3) - 1) * 4;
              let sway = Math.sin(timeSec * (isCrying ? 4.4 : 2.3) + p.seatIndex) * (isCrying ? 0.05 : 0.022);
              if (isMidStride) sway = 0.055 * Math.sin(vis.stepAnim * Math.PI);
              if (inWind) sway = Math.sin(timeSec * 11 + p.seatIndex) * (0.14 + p.windIdle * 0.1) - 0.06;
              if (isShocked) sway = Math.sin(timeSec * 42) * 0.14;

              let yOff = isMidStride ? -Math.sin(vis.stepAnim * Math.PI) * 2 : 0;
              if (isShocked) yOff = 4;
              if (isFallen) {
                yOff = vis.fallProgress * 240;
                sway = -vis.fallProgress * 2.1;
              }

              ctx.save();
              ctx.translate(sx, beamY - 2 + depthOffsetY + yOff);

              if (!isFallen) {
                // Self golden highlight ring under feet
                if (isMe) {
                  ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
                  ctx.lineWidth = 2;
                  ctx.beginPath();
                  ctx.ellipse(0, 2, isTablet ? 28 : 21, 5, 0, 0, Math.PI * 2);
                  ctx.stroke();
                }
                ctx.fillStyle = 'rgba(0,0,0,0.48)';
                ctx.beginPath();
                ctx.ellipse(0, 2, isTablet ? 24 : 18, 4.5, 0, 0, Math.PI * 2);
                ctx.fill();
              }

              ctx.save();
              ctx.rotate(sway);
              if (!isMe) ctx.globalAlpha = p.connected ? 0.92 : 0.45;
              if (img && img.complete && img.naturalWidth > 0) {
                if (isShocked && !showSkeleton) {
                  ctx.filter = 'brightness(1.5) drop-shadow(0 0 10px #38bdf8)';
                } else if (inWind) {
                  ctx.filter = 'drop-shadow(0 0 8px rgba(244,63,94,0.75))';
                } else if (isFinished) {
                  ctx.filter = 'drop-shadow(0 0 10px rgba(250,204,21,0.8))';
                } else {
                  ctx.filter = 'drop-shadow(0 3px 8px rgba(0,0,0,0.65))';
                }
                ctx.drawImage(img, -spriteW / 2, -spriteH + 4, spriteW, spriteH);
              }
              ctx.restore();

              // Floating Nickname Tag above each player
              if (!isFallen || vis.fallProgress < 0.7) {
                const label = isMe
                  ? `${p.nickname} (我)`
                  : !p.connected
                  ? `${p.nickname} [断线]`
                  : p.nickname;
                ctx.font = isMe ? '800 11px sans-serif' : '700 10px sans-serif';
                const tw = ctx.measureText(label).width + 12;
                ctx.fillStyle = isMe ? 'rgba(202, 138, 4, 0.88)' : 'rgba(10, 15, 28, 0.78)';
                ctx.beginPath();
                ctx.roundRect(-tw / 2, -spriteH - 18, tw, 17, 6);
                ctx.fill();
                ctx.fillStyle = isMe ? '#fff' : '#e2e8f0';
                ctx.textAlign = 'center';
                ctx.fillText(label, 0, -spriteH - 6);
              }

              ctx.restore();
            }

            // Wind Streaks if self is in wind
            const me = r.players.find((p) => p.userId === user.id);
            if (me && me.status === 'wind') {
              ctx.save();
              ctx.strokeStyle = 'rgba(186, 230, 253, 0.62)';
              ctx.lineWidth = 2;
              for (let i = 0; i < 28; i++) {
                const wx = (((1 - ((timeSec * (1.2 + (i % 5) * 0.25) + i * 0.17) % 1.3)) * cw));
                const wy = ((i * 37) % 78 + 10) / 100 * ch;
                ctx.beginPath();
                ctx.moveTo(wx, wy);
                ctx.lineTo(wx + 65 + (i % 4) * 18, wy - 7);
                ctx.stroke();
              }
              ctx.restore();
            }
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [isTablet, onWindIdle, sfx, triggerFlash, user.id]);

  // Helper: Mahjong-Room-Style Audio-Only Persistent Voice Button + Dropdown (NO video!)
  const renderAudioOnlyVoiceBar = () => {
    if (!room?.voiceEnabled) return null;
    const hasSession = Boolean(room.voiceSession?.active);
    const inVoice = voiceConnected || Boolean(room.voiceSession?.participantIds.includes(user.id));
    const isVoiceHost = Boolean(room.voiceSession?.hostUserId === user.id);
    const count = room.voiceSession?.participantIds.length ?? 0;

    return (
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <button
          onClick={() => {
            if (inVoice) {
              setVoicePanelOpen((v) => !v);
            } else if (hasSession) {
              // Room already has an active voice session -> prompt whether to join!
              setVoiceRejoinConfirmOpen(true);
            } else {
              onStartVoice();
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: isTablet ? '8px 13px' : '6px 10px',
            borderRadius: 10,
            background: inVoice
              ? 'rgba(16,185,129,0.28)'
              : hasSession
              ? 'rgba(250,204,21,0.2)'
              : 'rgba(15, 28, 34, 0.9)',
            border: `1px solid ${inVoice ? '#34d399' : hasSession ? '#facc15' : 'rgba(56,189,248,0.45)'}`,
            color: inVoice ? '#6ee7b7' : hasSession ? '#fef08a' : '#e0f2fe',
            fontSize: isTablet ? 13 : 11.5,
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {inVoice ? (voiceMicOn ? <Mic size={14} /> : <MicOff size={14} color="#fb7185" />) : <Phone size={14} />}
          <span>
            {inVoice ? `语音中 (${count})` : hasSession ? `语音室 (${count})` : '发起语音'}
          </span>
        </button>

        {/* Mahjong-style dropdown control menu when in voice */}
        {inVoice && voicePanelOpen && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              zIndex: 80,
              width: 196,
              background: 'rgba(13, 18, 32, 0.97)',
              border: '1.5px solid rgba(52, 211, 153, 0.6)',
              borderRadius: 12,
              padding: 10,
              boxShadow: '0 14px 36px rgba(0,0,0,0.75)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#94a3b8', paddingBottom: 4, borderBottom: '1px solid rgba(148,163,184,0.2)' }}>
              <span>房间纯语音 · {count} 人在聊</span>
              <button onClick={() => setVoicePanelOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}>
                <X size={13} />
              </button>
            </div>
            <button
              onClick={onToggleVoiceMic}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 10px',
                borderRadius: 8,
                border: `1px solid ${voiceMicOn ? 'rgba(52,211,153,0.45)' : 'rgba(244,63,94,0.5)'}`,
                background: voiceMicOn ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.2)',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {voiceMicOn ? <Mic size={14} color="#34d399" /> : <MicOff size={14} color="#fb7185" />}
              <span>{voiceMicOn ? '关闭麦克风' : '开启麦克风'}</span>
            </button>
            <button
              onClick={onToggleVoiceSpeaker}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 10px',
                borderRadius: 8,
                border: '1px solid rgba(56,189,248,0.4)',
                background: voiceSpeakerOn ? 'rgba(56,189,248,0.16)' : 'rgba(100,116,139,0.28)',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {voiceSpeakerOn ? <Volume2 size={14} color="#38bdf8" /> : <VolumeX size={14} color="#94a3b8" />}
              <span>{voiceSpeakerOn ? '静音扬声器' : '开启扬声器'}</span>
            </button>
            <button
              onClick={() => {
                setVoicePanelOpen(false);
                if (isVoiceHost) {
                  onEndVoice();
                } else {
                  onLeaveVoice();
                }
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 10px',
                borderRadius: 8,
                border: '1px solid rgba(244,63,94,0.6)',
                background: 'rgba(225,29,72,0.28)',
                color: '#fecdd3',
                fontSize: 12.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <PhoneOff size={14} />
              <span>{isVoiceHost ? '关闭全房语音' : '退出语音'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  // Top-right incoming voice invite card (matches Mahjong room UX across waiting, playing & finished!)
  const renderTopRightVoiceInvite = () => {
    if (!voiceInvite || voiceConnected) return null;
    return (
      <div
        style={{
          position: 'fixed',
          top: isTablet ? 74 : 58,
          right: isTablet ? 24 : 14,
          zIndex: 90,
          width: isTablet ? 268 : 232,
          background: 'rgba(13, 18, 32, 0.97)',
          border: '1.5px solid #34d399',
          borderRadius: 12,
          padding: '10px 12px',
          boxShadow: '0 12px 32px rgba(0,0,0,0.78)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 800, color: '#6ee7b7' }}>
          <Phone size={14} />
          <span>{voiceInvite.hostNickname} 发起了语音聊天</span>
        </div>
        <div style={{ fontSize: 11, color: '#cbd5e1' }}>是否接受并加入当前房间纯语音聊天？</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            onClick={onDeclineVoice}
            style={{
              padding: '6px 0',
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.4)',
              background: 'rgba(30,41,59,0.85)',
              color: '#cbd5e1',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            暂不加入
          </button>
          <button
            onClick={onJoinVoice}
            style={{
              padding: '6px 0',
              borderRadius: 8,
              border: '1px solid #6ee7b7',
              background: 'linear-gradient(135deg, #059669, #10b981)',
              color: '#fff',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            接受语音
          </button>
        </div>
      </div>
    );
  };

  // ==================== 1. ENTRY SCREEN (NO ROOM YET) ====================
  if (!room) {
    const myCharMeta = CHARACTER_MAP[user.equippedCharacter];
    return (
      <div
        style={{
          position: 'relative',
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          background:
            'radial-gradient(ellipse at 28% 12%, rgba(250,204,21,0.16), transparent 52%), linear-gradient(180deg, #070b15 0%, #0a0e19 100%)',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          padding: isTablet ? '20px 30px 24px' : '12px 18px 14px',
          gap: isTablet ? 18 : 12,
        }}
      >
        {/* Top Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            onClick={onBackToLobby}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: isTablet ? '9px 16px' : '7px 14px',
              borderRadius: 10,
              background: 'rgba(15, 28, 34, 0.9)',
              border: '1px solid rgba(52, 211, 153, 0.5)',
              color: '#e2e8f0',
              fontSize: isTablet ? 14 : 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={15} />
            <span>返回大厅</span>
          </button>

          <div
            style={{
              padding: isTablet ? '8px 26px' : '6px 20px',
              borderRadius: 12,
              background: 'rgba(15, 18, 28, 0.92)',
              border: '1px solid rgba(212, 166, 74, 0.65)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: isTablet ? 19 : 16, fontWeight: 900, color: '#fde047', letterSpacing: 1.5 }}>
              勇敢者之路 · 多人高空钢梁
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>1~6 人实时竞速 · 无 AI · 支持局内纯语音</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: isTablet ? '8px 14px' : '6px 12px',
                borderRadius: 10,
                background: 'rgba(15, 18, 28, 0.9)',
                border: '1px solid rgba(212, 166, 74, 0.55)',
                color: '#fde047',
                fontSize: isTablet ? 14 : 13,
                fontWeight: 800,
              }}
            >
              <Coins size={15} color="#fbbf24" />
              <span>{user.coins.toLocaleString()}</span>
            </div>
            <VolumeControlButton compact={!isTablet} />
          </div>
        </div>

        {/* Two-Column Entry Stage */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: isTablet ? '36% 1fr' : '32% 1fr',
            gap: isTablet ? 24 : 16,
          }}
        >
          {/* Left: Equipped Character Portrait */}
          <div
            style={{
              position: 'relative',
              borderRadius: 16,
              background: 'radial-gradient(circle at 50% 35%, rgba(250,204,21,0.16), rgba(11,15,26,0.88) 72%)',
              border: '1px solid rgba(212, 166, 74, 0.45)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              alignItems: 'center',
              padding: isTablet ? 16 : 10,
            }}
          >
            <img
              src={myCharMeta.portraitUrl}
              alt={myCharMeta.name}
              style={{
                position: 'absolute',
                top: isTablet ? 14 : 6,
                height: '80%',
                width: 'auto',
                objectFit: 'contain',
                filter: 'drop-shadow(0 12px 24px rgba(0,0,0,0.8))',
              }}
            />
            <div style={{ position: 'relative', zIndex: 2, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div
                style={{
                  transform: 'skewX(-10deg)',
                  background: 'linear-gradient(90deg, #be123c, #ea580c, #f59e0b)',
                  border: '1.5px solid #fef08a',
                  padding: '4px 16px',
                  borderRadius: 6,
                }}
              >
                <span style={{ display: 'inline-block', transform: 'skewX(10deg)', fontSize: isTablet ? 15 : 13, fontWeight: 900, color: '#fff' }}>
                  {myCharMeta.name} · 出战角色
                </span>
              </div>
              <div
                style={{
                  width: '100%',
                  background: 'rgba(8,11,19,0.88)',
                  border: '1px solid rgba(212,166,74,0.35)',
                  borderRadius: 10,
                  padding: '7px 10px',
                  fontSize: isTablet ? 12 : 11,
                  color: '#e2e8f0',
                  textAlign: 'center',
                }}
              >
                「最多 6 人同屏走钢梁！人数越多冠军奖金越高，最高 15 倍！」
              </div>
            </div>
          </div>

          {/* Right: Create / Join Room + Rules */}
          <div
            style={{
              borderRadius: 16,
              background: 'rgba(13, 17, 29, 0.92)',
              border: '1px solid rgba(212, 166, 74, 0.5)',
              padding: isTablet ? '24px 28px' : '16px 20px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <button
                onClick={onCreateRoom}
                style={{
                  width: '100%',
                  height: isTablet ? 60 : 50,
                  borderRadius: 12,
                  border: '1.5px solid #fef08a',
                  background: 'linear-gradient(90deg, #e11d48 0%, #ea580c 55%, #f59e0b 100%)',
                  boxShadow: '0 8px 24px rgba(225,29,72,0.48)',
                  color: '#fff',
                  fontSize: isTablet ? 19 : 16,
                  fontWeight: 900,
                  letterSpacing: 1.5,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Play size={20} fill="#fff" />
                <span>创建勇敢者之路房间（1~6 人）</span>
              </button>

              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入 6 位房间号加入好友..."
                  style={{
                    flex: 1,
                    height: isTablet ? 48 : 42,
                    borderRadius: 10,
                    background: 'rgba(15, 23, 42, 0.92)',
                    border: '1.5px solid rgba(56, 189, 248, 0.45)',
                    color: '#fff',
                    padding: '0 14px',
                    fontSize: isTablet ? 16 : 14,
                    fontWeight: 700,
                    letterSpacing: 2,
                    outline: 'none',
                  }}
                />
                <button
                  onClick={() => joinCode.length === 6 && onJoinRoom(joinCode)}
                  disabled={joinCode.length !== 6}
                  style={{
                    padding: '0 22px',
                    borderRadius: 10,
                    border: '1.5px solid #38bdf8',
                    background: 'linear-gradient(135deg, #1d4ed8, #0284c7)',
                    color: '#fff',
                    fontSize: isTablet ? 15 : 13.5,
                    fontWeight: 800,
                    cursor: joinCode.length === 6 ? 'pointer' : 'not-allowed',
                    opacity: joinCode.length === 6 ? 1 : 0.45,
                  }}
                >
                  加入房间
                </button>
              </div>
            </div>

            {/* Multiplayer Formula & Rules Box */}
            <div
              style={{
                borderRadius: 12,
                background: 'rgba(15, 23, 42, 0.78)',
                border: '1px solid rgba(148,163,184,0.22)',
                padding: isTablet ? '14px 16px' : '10px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: isTablet ? 13 : 11.5,
                color: '#cbd5e1',
                lineHeight: 1.55,
              }}
            >
              <div style={{ color: '#fde047', fontWeight: 900, fontSize: isTablet ? 14 : 12.5 }}>
                多人竞速与综合奖励规则
              </div>
              <div>• <strong>同屏竞速 + 冲线倒计时</strong>：1 人可开、最多 6 人，全员可见彼此走位/触电/坠落；第 1 名到达后触发 <strong>30s / 60s / 90s</strong> 倒计时，超时判负。</div>
              <div>• <strong>人数加成奖励</strong>：单人通关 <strong>10×</strong>，每多 1 位真人全员基数 <strong>+10%</strong>（6 人房冠军高达 <strong>15×</strong>！），第 2~6 名按 75%/60%/45%/35%/25% 阶梯领奖。</div>
              <div>• <strong>反作弊与纯语音</strong>：安全区每步在 25%~75% 间由随机种子跳变并服务端验算；房内支持持续纯语音聊天（不退房不断线）。</div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 2. MULTIPLAYER WAITING / PREP ROOM ====================
  if (room.status === 'waiting') {
    const nPlayers = room.players.length;
    const rank1Payout = calcBravePayout(tierSpec.fee, nPlayers, 1);
    const allCanAfford = room.players.every((p) => p.coins >= tierSpec.fee);

    return (
      <div
        style={{
          position: 'relative',
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          background:
            'radial-gradient(ellipse at 28% 12%, rgba(250,204,21,0.16), transparent 52%), linear-gradient(180deg, #070b15 0%, #0a0e19 100%)',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          padding: isTablet ? '18px 28px 22px' : '10px 16px 12px',
          gap: isTablet ? 16 : 10,
        }}
      >
        {/* Top Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={onLeaveRoom}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: isTablet ? '8px 14px' : '6px 11px',
                borderRadius: 10,
                background: 'rgba(15, 28, 34, 0.9)',
                border: '1px solid rgba(52, 211, 153, 0.5)',
                color: '#e2e8f0',
                fontSize: isTablet ? 13.5 : 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={14} />
              <span>离开房间</span>
            </button>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: isTablet ? '8px 14px' : '6px 11px',
                borderRadius: 10,
                background: 'rgba(15, 18, 28, 0.92)',
                border: '1px solid rgba(212, 166, 74, 0.6)',
                fontSize: isTablet ? 14 : 12.5,
                fontWeight: 800,
                color: '#fde047',
              }}
            >
              <span>勇敢者之路 · 房号 {room.roomCode}</span>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(room.roomCode).catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  background: 'rgba(250,204,21,0.16)',
                  border: '1px solid rgba(250,204,21,0.45)',
                  borderRadius: 6,
                  padding: '2px 7px',
                  color: '#fef08a',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? '已复制' : '复制'}</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => {
                onRequestFriends();
                setInviteOpen(true);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: isTablet ? '8px 14px' : '6px 11px',
                borderRadius: 10,
                background: 'linear-gradient(135deg, #be185d, #ea580c)',
                border: '1px solid #fef08a',
                color: '#fff',
                fontSize: isTablet ? 13 : 11.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <UserPlus size={14} />
              <span>邀请好友</span>
            </button>
            {renderAudioOnlyVoiceBar()}
            <VolumeControlButton compact={!isTablet} />
          </div>
        </div>

        {/* Two-Column Room Prep */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: isTablet ? '52% 1fr' : '50% 1fr',
            gap: isTablet ? 18 : 12,
          }}
        >
          {/* Left: 6 Player Seats Grid */}
          <div
            style={{
              borderRadius: 14,
              background: 'rgba(13, 17, 29, 0.9)',
              border: '1px solid rgba(212, 166, 74, 0.45)',
              padding: isTablet ? 16 : 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: isTablet ? 15 : 13, fontWeight: 900, color: '#fde047' }}>
                参战玩家（{nPlayers} / 6 人）
              </span>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>1 人可直接开局 · 无 AI 机器人</span>
            </div>

            <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: 'repeat(2, 1fr)', gap: isTablet ? 12 : 8 }}>
              {[0, 1, 2, 3, 4, 5].map((slot) => {
                const p = room.players[slot];
                if (!p) {
                  return (
                    <div
                      key={slot}
                      style={{
                        borderRadius: 11,
                        border: '1px dashed rgba(148,163,184,0.28)',
                        background: 'rgba(15, 23, 42, 0.45)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        color: '#64748b',
                        fontSize: 11,
                      }}
                    >
                      <span>空位 {slot + 1}</span>
                      <span style={{ fontSize: 10 }}>可邀请好友</span>
                    </div>
                  );
                }
                const lowCoins = p.coins < tierSpec.fee;
                const walkSeq = ['walk_a', 'stand', 'walk_b', 'stand'] as const;
                const activePose = walkSeq[(prepWalkTick + slot) % 4];
                const charName = CHARACTER_MAP[p.characterId]?.name || '开司';
                return (
                  <div
                    key={p.userId}
                    style={{
                      position: 'relative',
                      borderRadius: 12,
                      border: p.userId === user.id ? '1.5px solid #facc15' : '1px solid rgba(148,163,184,0.38)',
                      background:
                        'radial-gradient(ellipse at 50% 22%, rgba(250,204,21,0.16), rgba(14,19,34,0.96) 72%)',
                      boxShadow: p.userId === user.id ? 'inset 0 0 18px rgba(250,204,21,0.14)' : 'none',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    {/* Top Corner Tags */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 7px 0', zIndex: 2 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 800, color: '#94a3b8', background: 'rgba(15,23,42,0.8)', padding: '1px 6px', borderRadius: 5 }}>
                        #{slot + 1} {charName}
                      </span>
                      {p.userId === room.hostUserId ? (
                        <span style={{ color: '#facc15', display: 'flex', alignItems: 'center', gap: 2, fontSize: 10, fontWeight: 900 }}>
                          <Crown size={11} />
                          <span>房主</span>
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 900,
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: p.ready ? 'rgba(16,185,129,0.28)' : 'rgba(148,163,184,0.2)',
                            border: `1px solid ${p.ready ? '#34d399' : 'rgba(148,163,184,0.4)'}`,
                            color: p.ready ? '#6ee7b7' : '#cbd5e1',
                          }}
                        >
                          {p.ready ? '已准备' : '未准备'}
                        </span>
                      )}
                    </div>

                    {/* Center Mini Steel Beam Walking Stage */}
                    <div
                      style={{
                        position: 'relative',
                        flex: 1,
                        minHeight: 0,
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'center',
                        paddingBottom: 7,
                      }}
                    >
                      {/* Animated Mini Electrified Steel Beam under feet */}
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 3,
                          height: 7,
                          background: 'linear-gradient(180deg, #94a3b8 0%, #334155 55%, #64748b 100%)',
                          borderTop: '1.5px solid #38bdf8',
                          boxShadow: '0 0 8px rgba(56,189,248,0.55)',
                        }}
                      />
                      <img
                        src={`/assets/brave/${p.characterId}_${activePose}.png`}
                        alt={p.nickname}
                        title="点击查看玩家战绩"
                        onClick={() => setProfileUserId(p.userId)}
                        style={{
                          position: 'relative',
                          zIndex: 2,
                          height: isTablet ? '92%' : '88%',
                          maxHeight: isTablet ? 114 : 80,
                          width: 'auto',
                          objectFit: 'contain',
                          filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.7))',
                          cursor: 'pointer',
                        }}
                      />
                    </div>

                    {/* Bottom Compact Info Strip */}
                    <div
                      style={{
                        background: 'rgba(8, 12, 22, 0.88)',
                        borderTop: '1px solid rgba(148,163,184,0.18)',
                        padding: isTablet ? '5px 8px' : '4px 6px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <span style={{ fontSize: isTablet ? 12.5 : 11, fontWeight: 800, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.nickname}
                      </span>
                      <span style={{ fontSize: isTablet ? 11.5 : 10, fontWeight: 800, color: lowCoins ? '#fb7185' : '#fde047', whiteSpace: 'nowrap' }}>
                        {lowCoins ? '金币不足' : `🪙 ${p.coins.toLocaleString()}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Tier Config + Payout Preview + Start CTA */}
          <div
            style={{
              borderRadius: 14,
              background: 'rgba(13, 17, 29, 0.9)',
              border: '1px solid rgba(212, 166, 74, 0.5)',
              padding: isTablet ? '16px 20px' : '10px 14px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: isTablet ? 16 : 13.5, fontWeight: 900, color: '#fde047' }}>
                {isHost ? '选择挑战档位' : '当前房主所选档位'}
              </span>
              <span style={{ fontSize: 11, color: '#7dd3fc', fontWeight: 700 }}>
                {nPlayers} 人房加成 {Math.round((1 + 0.1 * (nPlayers - 1)) * 100)}%
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {BRAVE_TIER_LIST.map((t) => {
                const active = room.tier === t.key;
                const topPrize = calcBravePayout(t.fee, nPlayers, 1);
                return (
                  <button
                    key={t.key}
                    disabled={!isHost}
                    onClick={() => isHost && onSetTier(t.key)}
                    style={{
                      borderRadius: 11,
                      padding: isTablet ? '12px 10px' : '8px 8px',
                      background: active ? 'rgba(30,41,59,0.96)' : 'rgba(15,23,42,0.7)',
                      border: active ? '2px solid #facc15' : '1px solid rgba(148,163,184,0.28)',
                      textAlign: 'left',
                      cursor: isHost ? 'pointer' : 'default',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <span style={{ fontSize: 10, fontWeight: 800, color: active ? '#fde047' : '#94a3b8' }}>
                      {t.name} · {t.steps}步
                    </span>
                    <div style={{ fontSize: isTablet ? 17 : 14, fontWeight: 900, color: '#fff' }}>
                      {t.fee.toLocaleString()} 金
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 800, color: '#facc15' }}>
                      冠军 {topPrize.toLocaleString()}
                    </div>
                    <div style={{ fontSize: 10, color: '#94a3b8' }}>倒计时 {t.countdownSec}s</div>
                  </button>
                );
              })}
            </div>

            {/* Live Rank Payout Preview Strip */}
            <div
              style={{
                borderRadius: 10,
                background: 'rgba(15,23,42,0.8)',
                border: '1px solid rgba(148,163,184,0.22)',
                padding: '8px 10px',
                fontSize: 11,
                color: '#cbd5e1',
              }}
            >
              <div style={{ color: '#fde047', fontWeight: 800, marginBottom: 4 }}>
                本局（{nPlayers} 人 · {tierSpec.name}）名次通关奖金预览：
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {Array.from({ length: nPlayers }, (_, i) => i + 1).map((rk) => (
                  <span key={rk} style={{ background: 'rgba(255,255,255,0.06)', padding: '2px 7px', borderRadius: 6 }}>
                    第{rk}名 <strong style={{ color: '#fef08a' }}>{calcBravePayout(tierSpec.fee, nPlayers, rk).toLocaleString()}</strong>
                  </span>
                ))}
              </div>
            </div>

            {isHost ? (() => {
              const allReady = room.players.every((pl) => pl.userId === room.hostUserId || pl.ready);
              const readyCount = room.players.filter((pl) => pl.userId === room.hostUserId || pl.ready).length;
              const startOk = allCanAfford && allReady;
              return (
                <button
                  disabled={!startOk}
                  onClick={onStartGame}
                  style={{
                    width: '100%',
                    height: isTablet ? 50 : 42,
                    borderRadius: 11,
                    border: '1.5px solid #fef08a',
                    background: 'linear-gradient(90deg, #e11d48 0%, #ea580c 55%, #f59e0b 100%)',
                    boxShadow: '0 6px 20px rgba(225,29,72,0.5)',
                    color: '#fff',
                    fontSize: isTablet ? 17 : 14.5,
                    fontWeight: 900,
                    cursor: startOk ? 'pointer' : 'not-allowed',
                    opacity: startOk ? 1 : 0.45,
                  }}
                >
                  {!allCanAfford
                    ? '有玩家金币不足，无法开局'
                    : !allReady
                    ? `等待全员准备 (${readyCount}/${room.players.length})`
                    : `▶ 开始挑战（每人扣 ${tierSpec.fee.toLocaleString()} 金 · 冠军赢 ${rank1Payout.toLocaleString()} 金）`}
                </button>
              );
            })() : (() => {
              const amReady = Boolean(myPlayer?.ready);
              return (
                <button
                  onClick={() => onSetReady(!amReady)}
                  style={{
                    width: '100%',
                    height: isTablet ? 48 : 40,
                    borderRadius: 11,
                    border: amReady ? '1.5px solid #34d399' : '1.5px solid #fef08a',
                    background: amReady
                      ? 'linear-gradient(90deg, #065f46, #0f766e)'
                      : 'linear-gradient(90deg, #e11d48, #ea580c, #f59e0b)',
                    color: '#fff',
                    fontSize: 14,
                    fontWeight: 900,
                    cursor: 'pointer',
                  }}
                >
                  {amReady ? '✓ 已准备（点击取消）' : '点击准备'}
                </button>
              );
            })()}
          </div>
        </div>

        {renderTopRightVoiceInvite()}
        {voiceRejoinConfirmOpen && room.voiceSession?.active && (
          <ConfirmModal
            title="加入房间语音聊天室？"
            message={`「${room.voiceSession.hostNickname}」已开启房间纯语音聊天（当前 ${room.voiceSession.participantIds.length} 人在聊），是否进入该语音聊天室？`}
            confirmLabel="加入语音"
            cancelLabel="暂不"
            onConfirm={() => {
              setVoiceRejoinConfirmOpen(false);
              onJoinVoice();
            }}
            onCancel={() => setVoiceRejoinConfirmOpen(false)}
          />
        )}

        {profileUserId && <PlayerProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}

        {/* Friend Invite Modal */}
        {inviteOpen && (
          <div
            onClick={() => setInviteOpen(false)}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 35,
              background: 'rgba(4,7,14,0.78)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 'min(440px, 94vw)',
                overflow: 'hidden',
                background: 'linear-gradient(165deg, #111827, #090d16)',
                border: '1.5px solid rgba(250,204,21,0.6)',
                borderRadius: 14,
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 16, fontWeight: 900, color: '#fde047' }}>邀请在线好友（房号 {room.roomCode}）</span>
                <button onClick={() => setInviteOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                  <X size={18} />
                </button>
              </div>
              {friends.filter((f) => f.status !== 'offline').length === 0 ? (
                <div style={{ fontSize: 13, color: '#94a3b8', padding: '18px 0', textAlign: 'center' }}>
                  暂无在线好友，可直接复制房号分享给朋友加入。
                </div>
              ) : (
                friends
                  .filter((f) => f.status !== 'offline')
                  .slice(0, 5)
                  .map((f) => {
                    const alreadyIn = room.players.some((p) => p.userId === f.userId);
                    const sent = invitedIds.includes(f.userId);
                    return (
                      <div
                        key={f.userId}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'rgba(15,23,42,0.85)',
                          border: '1px solid rgba(148,163,184,0.22)',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#fff' }}>{f.nickname}</div>
                          <div style={{ fontSize: 11, color: '#94a3b8' }}>
                            {f.status === 'in_game' ? '游戏中' : f.status === 'in_room' ? '房间中' : '在线空闲'}
                          </div>
                        </div>
                        <button
                          disabled={alreadyIn || sent || f.status === 'in_game'}
                          onClick={() => {
                            onInviteUser(f.userId);
                            setInvitedIds((prev) => [...prev, f.userId]);
                          }}
                          style={{
                            padding: '5px 12px',
                            borderRadius: 8,
                            border: 'none',
                            background: alreadyIn || sent ? 'rgba(100,116,139,0.4)' : 'linear-gradient(135deg, #e11d48, #f59e0b)',
                            color: '#fff',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: alreadyIn || sent || f.status === 'in_game' ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {alreadyIn ? '已在房内' : sent ? '已邀请' : '邀请'}
                        </button>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== 3. IN-GAME MULTIPLAYER & 4. SETTLEMENT ====================
  const inWind = myPlayer?.status === 'wind';
  const canClick = Boolean(
    room.status === 'playing' &&
      myPlayer &&
      (myPlayer.status === 'walking' || myPlayer.status === 'wind')
  );
  const countdownLeftSec = room.countdownEndsAt
    ? Math.max(0, (room.countdownEndsAt - nowMs) / 1000)
    : null;

  const sortedRanking = [...room.players].sort((a, b) => {
    if (a.finishRank !== null && b.finishRank !== null) return a.finishRank - b.finishRank;
    if (a.finishRank !== null) return -1;
    if (b.finishRank !== null) return 1;
    return b.step - a.step;
  });

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        background: '#050812',
        color: '#f8fafc',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {/* 2D Side-Scrolling Multiplayer World Canvas */}
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', zIndex: 1 }}
      />

      {/* Screen Flash */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 4,
          opacity: flash === 'none' ? 0 : 1,
          transition: 'opacity 0.14s ease',
          background:
            flash === 'shock'
              ? 'radial-gradient(circle, rgba(250,204,21,0.35), rgba(56,189,248,0.58))'
              : flash === 'wind'
              ? 'rgba(244,63,94,0.16)'
              : 'transparent',
          boxShadow: flash === 'wind' ? 'inset 0 0 90px rgba(244,63,94,0.8)' : 'none',
        }}
      />

      {/* Top In-Game HUD */}
      <div
        style={{
          position: 'relative',
          zIndex: 6,
          padding: isTablet ? '14px 24px 8px' : '8px 12px 4px',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          background: 'linear-gradient(180deg, rgba(5,8,16,0.9) 0%, rgba(5,8,16,0) 100%)',
        }}
      >
        <button
          onClick={() => setAbandonOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: isTablet ? '8px 14px' : '6px 10px',
            borderRadius: 10,
            background: 'rgba(15, 28, 34, 0.88)',
            border: '1px solid rgba(52, 211, 153, 0.45)',
            color: '#e2e8f0',
            fontSize: isTablet ? 13.5 : 11.5,
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <ArrowLeft size={14} />
          <span>退出</span>
        </button>

        {/* Center Multi-Player Progress Bar + Finish Countdown */}
        <div
          style={{
            flex: 1,
            maxWidth: isTablet ? 500 : 360,
            background: 'rgba(13, 16, 26, 0.88)',
            border: countdownLeftSec !== null ? '1.5px solid #f43f5e' : '1px solid rgba(212, 166, 74, 0.55)',
            borderRadius: 12,
            padding: isTablet ? '8px 16px' : '5px 12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 700 }}>起点</span>
            {countdownLeftSec !== null ? (
              <span style={{ fontSize: isTablet ? 13.5 : 12, fontWeight: 900, color: '#fda4af' }}>
                ⏱ 冲线倒计时 {countdownLeftSec.toFixed(1)}s
              </span>
            ) : (
              <span style={{ fontSize: isTablet ? 13 : 11.5, fontWeight: 900, color: '#fef08a' }}>
                第 {myPlayer?.step ?? 0} / {tierSpec.steps} 步 · {room.playerCountAtStart} 人竞速
              </span>
            )}
            <span style={{ fontSize: 10.5, color: '#fbbf24', fontWeight: 700 }}>终点</span>
          </div>

          <div
            style={{
              position: 'relative',
              height: 8,
              borderRadius: 99,
              background: 'rgba(30, 41, 59, 0.92)',
              border: '1px solid rgba(250, 204, 21, 0.35)',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.round(((myPlayer?.step ?? 0) / tierSpec.steps) * 100)}%`,
                borderRadius: 99,
                background: 'linear-gradient(90deg, #f59e0b, #facc15)',
                transition: 'width 0.25s ease',
              }}
            />
            {room.players.map((p) => {
              const pct = Math.min(100, Math.round((p.step / tierSpec.steps) * 100));
              const isMe = p.userId === user.id;
              return (
                <div
                  key={p.userId}
                  title={p.nickname}
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: `${pct}%`,
                    width: isMe ? 22 : 17,
                    height: isMe ? 22 : 17,
                    borderRadius: '50%',
                    transform: 'translate(-50%, -50%)',
                    border: isMe ? '2px solid #facc15' : '1.5px solid #94a3b8',
                    background: '#0f172a',
                    overflow: 'hidden',
                    zIndex: isMe ? 4 : 2,
                    opacity: p.status === 'fallen' || p.status === 'forfeit' ? 0.35 : 1,
                    transition: 'left 0.25s ease',
                  }}
                >
                  <img
                    src={`/assets/brave/${p.characterId}_stand.png`}
                    alt={p.nickname}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 10%' }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Lives + Voice (Audio Only) + Volume */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              padding: isTablet ? '6px 10px' : '5px 8px',
              borderRadius: 10,
              background: 'rgba(13, 16, 26, 0.88)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
            }}
          >
            {[1, 2, 3].map((i) => {
              const alive = i <= 3 - (myPlayer?.mistakes ?? 0);
              return (
                <Zap
                  key={i}
                  size={isTablet ? 17 : 14}
                  color={alive ? '#38bdf8' : '#475569'}
                  fill={alive ? '#38bdf8' : 'none'}
                  style={{ opacity: alive ? 1 : 0.35 }}
                />
              );
            })}
          </div>
          {renderAudioOnlyVoiceBar()}
          <VolumeControlButton compact={!isTablet} />
        </div>
      </div>

      {/* Top-Right Off-Screen Fall-Cam Picture-in-Picture Window(s) */}
      {fallPips.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: isTablet ? 78 : 58,
            left: isTablet ? 24 : 14,
            zIndex: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          {fallPips.map((pip) => (
            <div
              key={pip.id}
              style={{
                width: isTablet ? 210 : 164,
                height: isTablet ? 128 : 98,
                borderRadius: 12,
                overflow: 'hidden',
                border: '2px solid #f43f5e',
                boxShadow: '0 0 24px rgba(244,63,94,0.7)',
                background: 'linear-gradient(180deg, #070b18 0%, #1a0b14 100%)',
                position: 'relative',
              }}
            >
              <img
                src="/assets/brave/bg_skyline.jpg"
                alt=""
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.45 }}
              />
              <div
                style={{
                  position: 'relative',
                  zIndex: 2,
                  padding: '3px 8px',
                  background: 'rgba(159,18,57,0.88)',
                  fontSize: 10.5,
                  fontWeight: 900,
                  color: '#fef08a',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>⚠ 坠落实况</span>
                <span>LIVE</span>
              </div>
              <img
                src={`/assets/brave/${pip.characterId}_fall.png`}
                alt={pip.nickname}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '52%',
                  height: isTablet ? 74 : 56,
                  transform: 'translate(-50%, -50%)',
                  animation: 'bravePipFall 1.8s ease-in forwards',
                  zIndex: 2,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  right: 0,
                  zIndex: 3,
                  background: 'rgba(8,10,18,0.82)',
                  padding: '3px 6px',
                  fontSize: 10.5,
                  fontWeight: 800,
                  color: '#fda4af',
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {pip.nickname} 失足坠落！
              </div>
            </div>
          ))}
          <style>{`
            @keyframes bravePipFall {
              0% { transform: translate(-50%, -78%) rotate(0deg) scale(1); opacity: 1; }
              70% { transform: translate(-50%, 10%) rotate(-45deg) scale(0.85); opacity: 1; }
              100% { transform: translate(-50%, 95%) rotate(-85deg) scale(0.55); opacity: 0.2; }
            }
          `}</style>
        </div>
      )}

      {/* Escalating Center-Top Finish Countdown Banner (gets more urgent as time runs out!) */}
      {room.status === 'playing' && countdownLeftSec !== null && (() => {
        const isCritical = countdownLeftSec <= 5;
        const isUrgent = countdownLeftSec <= 15 && !isCritical;
        return (
          <>
            {isCritical && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  zIndex: 5,
                  boxShadow: 'inset 0 0 85px rgba(225, 29, 72, 0.72)',
                  animation: 'braveUrgentEdge 0.45s ease-in-out infinite alternate',
                }}
              />
            )}
            <div
              style={{
                position: 'absolute',
                top: isTablet ? 86 : 66,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 9,
                padding: isTablet ? '6px 22px' : '5px 16px',
                minWidth: isTablet ? 270 : 216,
                justifyContent: 'center',
                borderRadius: 14,
                background: isCritical
                  ? 'linear-gradient(90deg, rgba(136,19,55,0.96), rgba(225,29,72,0.98), rgba(136,19,55,0.96))'
                  : isUrgent
                  ? 'linear-gradient(90deg, rgba(154,52,18,0.94), rgba(220,38,38,0.94), rgba(154,52,18,0.94))'
                  : 'rgba(15, 23, 42, 0.92)',
                border: isCritical
                  ? '2px solid #fef08a'
                  : isUrgent
                  ? '1.5px solid #fb923c'
                  : '1.5px solid rgba(250,204,21,0.75)',
                boxShadow: isCritical
                  ? '0 0 34px rgba(244,63,94,0.9)'
                  : isUrgent
                  ? '0 0 22px rgba(234,88,12,0.65)'
                  : '0 6px 20px rgba(0,0,0,0.55)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                whiteSpace: 'nowrap',
                animation: isCritical
                  ? 'braveCountdownCritical 0.42s ease-in-out infinite alternate'
                  : isUrgent
                  ? 'braveCountdownUrgent 0.85s ease-in-out infinite alternate'
                  : undefined,
              }}
            >
              <span style={{ fontSize: isTablet ? 14 : 12, fontWeight: 800, color: isCritical ? '#fef08a' : '#fed7aa' }}>
                {isCritical ? '🚨 极限冲线！' : '⏱ 有人已抵达 · 剩余时间'}
              </span>
              <span
                style={{
                  fontSize: isTablet ? 22 : 18,
                  fontWeight: 900,
                  fontVariantNumeric: 'tabular-nums',
                  color: isCritical ? '#ffffff' : isUrgent ? '#fef08a' : '#facc15',
                  textShadow: isCritical ? '0 0 14px #fde047' : 'none',
                }}
              >
                {countdownLeftSec.toFixed(1)}s
              </span>
            </div>
            <style>{`
              @keyframes braveCountdownUrgent {
                from { opacity: 0.92; }
                to { opacity: 1; }
              }
              @keyframes braveCountdownCritical {
                from { opacity: 0.88; box-shadow: 0 0 18px rgba(244,63,94,0.75); }
                to { opacity: 1; box-shadow: 0 0 36px rgba(244,63,94,1); }
              }
              @keyframes braveUrgentEdge {
                from { opacity: 0.45; }
                to { opacity: 1; }
              }
            `}</style>
          </>
        );
      })()}

      {renderTopRightVoiceInvite()}
      {voiceRejoinConfirmOpen && room.voiceSession?.active && (
        <ConfirmModal
          title="加入房间语音聊天室？"
          message={`「${room.voiceSession.hostNickname}」已开启房间纯语音聊天（当前 ${room.voiceSession.participantIds.length} 人在聊），是否进入该语音聊天室？`}
          confirmLabel="加入语音"
          cancelLabel="暂不"
          onConfirm={() => {
            setVoiceRejoinConfirmOpen(false);
            onJoinVoice();
          }}
          onCancel={() => setVoiceRejoinConfirmOpen(false)}
        />
      )}

      {/* Strong Wind Banner */}
      {inWind && (
        <div
          style={{
            position: 'absolute',
            top: isTablet ? 136 : 108,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 7,
            background: 'linear-gradient(90deg, rgba(159,18,57,0.95), rgba(225,29,72,0.96), rgba(159,18,57,0.95))',
            border: '1.5px solid #fde047',
            borderRadius: 12,
            padding: '6px 16px',
            boxShadow: '0 0 24px rgba(244,63,94,0.7)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ fontSize: isTablet ? 14 : 12, fontWeight: 900, color: '#fef08a' }}>
            ⚠ 强风稳控 · 连中 3 次通过（{myPlayer?.windHits ?? 0}/3）
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(16,185,129,0.28)', padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 800 }}>
            <span>稳住</span>
            {[1, 2, 3].map((n) => (
              <span key={n} style={{ width: 8, height: 8, borderRadius: '50%', background: n <= (myPlayer?.windHits ?? 0) ? '#34d399' : 'rgba(255,255,255,0.25)' }} />
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.4)', padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 800 }}>
            <span>放空</span>
            {[1, 2, 3].map((n) => (
              <span key={n} style={{ width: 8, height: 8, borderRadius: '50%', background: n <= (myPlayer?.windIdle ?? 0) ? '#f43f5e' : 'rgba(255,255,255,0.25)' }} />
            ))}
          </div>
        </div>
      )}

      {/* Center Floating Toast */}
      {toast && (
        <div
          style={{
            position: 'absolute',
            top: '32%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 8,
            pointerEvents: 'none',
            fontSize: isTablet ? 23 : 18,
            fontWeight: 900,
            color: toast.color,
            textShadow: '0 4px 16px rgba(0,0,0,0.95)',
            whiteSpace: 'nowrap',
          }}
        >
          {toast.text}
        </div>
      )}

      {/* Waiting Banner if Self Finished/Fell Early while Countdown Runs */}
      {room.status === 'playing' && myPlayer && (myPlayer.status === 'finished' || myPlayer.status === 'fallen') && (
        <div
          style={{
            position: 'absolute',
            bottom: isTablet ? 36 : 22,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9,
            background: 'rgba(13, 18, 32, 0.92)',
            border: `1.5px solid ${myPlayer.status === 'finished' ? '#facc15' : '#f43f5e'}`,
            borderRadius: 12,
            padding: '10px 22px',
            fontSize: isTablet ? 15 : 13,
            fontWeight: 800,
            color: myPlayer.status === 'finished' ? '#fef08a' : '#fda4af',
            whiteSpace: 'nowrap',
          }}
        >
          {myPlayer.status === 'finished'
            ? `🏆 你已第 ${myPlayer.finishRank} 名通关！等待其余玩家冲线结算...`
            : '💀 你已失足坠落，等待本局其余玩家结束或倒计时归零结算...'}
        </div>
      )}

      {/* Bottom Timing Bar (Deterministic Safe Zone in 25%~75%) */}
      {room.status === 'playing' && canClick && (
        <>
          <div
            style={{
              position: 'absolute',
              left: '50%',
              bottom: isTablet ? 28 : 16,
              transform: 'translateX(-50%)',
              width: isTablet ? 'min(540px, 58vw)' : 'min(420px, 56vw)',
              zIndex: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isTablet ? 12 : 10.5, color: inWind ? '#fde047' : '#cbd5e1', fontWeight: 700, textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}>
              <span>{inWind ? ((myPlayer?.windHits ?? 0) === 0 ? '狂风首击不计放空（点错直接吹落）· 命中后开始计放空' : `点错直接吹落！当前放空 ${myPlayer?.windIdle ?? 0}/3`) : '无风自由瞄准（无超时）· 安全区每步跳变'}</span>
              <span>安全区 {Math.round(displayedZone.zoneWidth * 100)}%</span>
            </div>

            <div
              style={{
                position: 'relative',
                height: isTablet ? 34 : 28,
                borderRadius: 12,
                background: 'linear-gradient(180deg, rgba(13,16,26,0.94) 0%, rgba(28,35,54,0.95) 100%)',
                border: inWind ? '2px solid #f43f5e' : '1.5px solid rgba(212, 166, 74, 0.7)',
                boxShadow: inWind ? '0 0 20px rgba(244,63,94,0.5)' : '0 6px 20px rgba(0,0,0,0.6)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${displayedZone.zoneLeft * 100}%`,
                  width: `${displayedZone.zoneWidth * 100}%`,
                  background: inWind
                    ? 'linear-gradient(180deg, rgba(250,204,21,0.6) 0%, rgba(234,179,8,0.9) 100%)'
                    : 'linear-gradient(180deg, rgba(16,185,129,0.55) 0%, rgba(5,150,105,0.88) 100%)',
                  borderLeft: inWind ? '2px solid #fef08a' : '2px solid #6ee7b7',
                  borderRight: inWind ? '2px solid #fef08a' : '2px solid #6ee7b7',
                  transition: 'left 0.2s cubic-bezier(0.22, 1, 0.36, 1), width 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
              {/* 0.5s Strong-Wind Click Impact Position Marker VFX */}
              {windClickMarks.map((m) => (
                <div
                  key={m.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${m.pos * 100}%`,
                    transform: 'translateX(-50%)',
                    pointerEvents: 'none',
                    zIndex: 4,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    animation: 'braveWindMarkFade 0.5s ease-out forwards',
                  }}
                >
                  <div
                    style={{
                      width: 6,
                      height: '100%',
                      borderRadius: 3,
                      background: m.hit ? '#fef08a' : '#fb7185',
                      boxShadow: m.hit
                        ? '0 0 14px #fde047, 0 0 24px #34d399'
                        : '0 0 14px #f43f5e, 0 0 24px #e11d48',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: `2.5px solid ${m.hit ? '#6ee7b7' : '#fda4af'}`,
                      boxShadow: m.hit ? '0 0 12px #34d399' : '0 0 12px #f43f5e',
                      animation: 'braveWindMarkRipple 0.5s ease-out forwards',
                    }}
                  />
                </div>
              ))}
              <style>{`
                @keyframes braveWindMarkFade {
                  0% { opacity: 1; }
                  65% { opacity: 0.92; }
                  100% { opacity: 0; }
                }
                @keyframes braveWindMarkRipple {
                  0% { transform: scale(0.35); opacity: 1; }
                  100% { transform: scale(1.65); opacity: 0; }
                }
              `}</style>
              <div
                ref={pointerElRef}
                style={{
                  position: 'absolute',
                  top: -2,
                  bottom: -2,
                  left: '5%',
                  width: 7,
                  transform: 'translateX(-50%)',
                  borderRadius: 4,
                  background: '#ffffff',
                  boxShadow: '0 0 12px #ffffff, 0 0 20px #38bdf8',
                }}
              />
            </div>
          </div>

          {/* Bottom-Right Arcade Metallic Emblem Circular Button */}
          <button
            disabled={!inWind && stepPaused}
            onPointerDown={(e) => {
              e.preventDefault();
              if (!inWind && stepPaused) return;
              setBtnPressed(true);
              triggerLocalClick();
            }}
            onPointerUp={() => setBtnPressed(false)}
            onPointerLeave={() => setBtnPressed(false)}
            aria-label={inWind ? '稳住重心' : '踩步前进'}
            style={{
              position: 'absolute',
              right: isTablet ? 32 : 18,
              bottom: isTablet ? 22 : 14,
              zIndex: 7,
              width: isTablet ? 114 : 90,
              height: isTablet ? 114 : 90,
              padding: 5,
              borderRadius: '50%',
              border: 'none',
              background: inWind
                ? 'conic-gradient(from 40deg, #fef08a, #f43f5e, #fbbf24, #be123c, #fef08a)'
                : 'conic-gradient(from 40deg, #fef08a, #b45309, #fde047, #78350f, #fef08a)',
              boxShadow: inWind
                ? '0 0 32px rgba(244,63,94,0.85), 0 10px 26px rgba(0,0,0,0.75)'
                : '0 0 24px rgba(245,158,11,0.45), 0 10px 26px rgba(0,0,0,0.75)',
              cursor: !inWind && stepPaused ? 'not-allowed' : 'pointer',
              opacity: !inWind && stepPaused ? 0.52 : 1,
              transform: btnPressed ? 'scale(0.92)' : 'scale(1)',
              transition: 'transform 0.08s ease, opacity 0.12s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                borderRadius: '50%',
                border: '2px solid rgba(15, 10, 8, 0.85)',
                background: inWind
                  ? 'radial-gradient(circle at 35% 24%, #fb7185 0%, #e11d48 48%, #881337 100%)'
                  : 'radial-gradient(circle at 35% 24%, #fb923c 0%, #dc2626 52%, #7f1d1d 100%)',
                boxShadow: btnPressed
                  ? 'inset 0 6px 14px rgba(0,0,0,0.65)'
                  : 'inset 0 3px 10px rgba(255,255,255,0.38), inset 0 -6px 14px rgba(0,0,0,0.55)',
                position: 'relative',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 4,
                  left: '16%',
                  right: '16%',
                  height: '36%',
                  borderRadius: '50%',
                  background: 'linear-gradient(180deg, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0) 100%)',
                  pointerEvents: 'none',
                }}
              />
              {inWind ? (
                <svg width={isTablet ? 44 : 35} height={isTablet ? 44 : 35} viewBox="0 0 48 48" fill="none">
                  <path d="M24 5L9 11.5V23.5C9 33 15.5 40.8 24 43.5C32.5 40.8 39 33 39 23.5V11.5L24 5Z" fill="rgba(254,240,138,0.22)" stroke="#fef08a" strokeWidth="2.8" strokeLinejoin="round" />
                  <path d="M26 12L17 26H24L22 36L32 22H25L26 12Z" fill="#fef08a" />
                </svg>
              ) : (
                <svg width={isTablet ? 46 : 36} height={isTablet ? 46 : 36} viewBox="0 0 48 48" fill="none">
                  <path d="M8 34H32C35.5 34 38 31.8 38 29C38 26.8 36.2 25.4 33.4 25L26.5 23.8L22.5 14.5H13.5L15 24.5L9.5 27.5C8.5 28.1 8 29.1 8 30.2V34Z" fill="#fef08a" stroke="#7c2d12" strokeWidth="1.6" strokeLinejoin="round" />
                  <path d="M31 11L37 16L31 21" stroke="#fef08a" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M38 11L44 16L38 21" stroke="#fde047" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                </svg>
              )}
              <span style={{ fontSize: isTablet ? 12.5 : 10.5, fontWeight: 900, color: '#fef08a', marginTop: -2 }}>
                {inWind ? `稳住 ${myPlayer?.windHits ?? 0}/3` : '踩步'}
              </span>
            </div>
          </button>
        </>
      )}

      {/* ==================== 4. MULTIPLAYER RANKING SETTLEMENT SCREEN ==================== */}
      {/* ==================== 3-SECOND DYNAMIC CELEBRATING / SHOUTING CHARACTER CUTSCENE ==================== */}
      {victoryCutscene && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 27,
            overflow: 'hidden',
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'radial-gradient(circle at 50% 48%, rgba(250,204,21,0.28) 0%, rgba(15,23,42,0.82) 58%, rgba(4,6,14,0.94) 100%)',
          }}
        >
          {/* Rotating Golden Sunburst Rays */}
          <div
            style={{
              position: 'absolute',
              width: '160vmax',
              height: '160vmax',
              background: 'repeating-conic-gradient(from 0deg, rgba(250,204,21,0.22) 0deg 8deg, transparent 8deg 20deg)',
              animation: 'braveVictorySpin 9s linear infinite',
            }}
          />

          {/* Dynamic Shouting / Celebrating Character Showcase */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: isTablet ? 36 : 20,
              padding: '0 24px',
              animation: 'braveVictoryPop 0.36s cubic-bezier(0.22, 1.32, 0.36, 1) forwards',
            }}
          >
            {/* Dynamic Bouncing Celebrating Character Artwork */}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
              <img
                src={(CHARACTER_MAP[victoryCutscene.characterId] || CHARACTER_MAP.kaiji).portraitUrl}
                alt={victoryCutscene.nickname}
                style={{
                  height: isTablet ? 'min(420px, 76vh)' : 'min(290px, 78vh)',
                  objectFit: 'contain',
                  filter: 'drop-shadow(0 0 28px rgba(250,204,21,0.75)) drop-shadow(0 12px 24px rgba(0,0,0,0.9))',
                  animation: 'braveVictoryShout 0.42s ease-in-out infinite alternate',
                }}
              />
              {/* Jumping Mini Celebrating Sprite Accent */}
              <img
                src={`/assets/brave/${victoryCutscene.characterId}_win.png`}
                alt=""
                style={{
                  position: 'absolute',
                  right: isTablet ? -26 : -18,
                  bottom: 6,
                  height: isTablet ? 124 : 88,
                  objectFit: 'contain',
                  filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.85))',
                  animation: 'braveVictoryJump 0.5s ease-in-out infinite alternate',
                }}
              />
            </div>

            {/* Dramatic Slanted Victory Shout Banner */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10, maxWidth: isTablet ? 440 : 320 }}>
              <div
                style={{
                  transform: 'skewX(-12deg)',
                  padding: '4px 16px',
                  borderRadius: 6,
                  background: 'linear-gradient(90deg, #991b1b, #e11d48, #f59e0b)',
                  border: '1.5px solid #fef08a',
                  boxShadow: '0 0 22px rgba(250,204,21,0.7)',
                }}
              >
                <span style={{ display: 'inline-block', transform: 'skewX(12deg)', fontSize: isTablet ? 15 : 12.5, fontWeight: 900, color: '#fff', letterSpacing: 1.5 }}>
                  🏆 第 {victoryCutscene.rank} 名 · 成功抵达终点楼顶！
                </span>
              </div>

              <div
                style={{
                  fontSize: isTablet ? 36 : 25,
                  fontWeight: 900,
                  lineHeight: 1.2,
                  color: '#fef08a',
                  textShadow: '0 3px 0 #7c2d12, 0 0 26px rgba(250,204,21,0.95)',
                  letterSpacing: 1.5,
                  animation: 'braveShoutShake 0.24s ease-in-out infinite alternate',
                }}
              >
                「{victoryCutscene.quote}」
              </div>

              <div style={{ fontSize: isTablet ? 15 : 12.5, fontWeight: 800, color: '#e2e8f0' }}>
                {victoryCutscene.nickname} · 征服 74 米高空钢梁
              </div>
            </div>
          </div>

          <style>{`
            @keyframes braveVictorySpin {
              from { transform: rotate(0deg); }
              to { transform: rotate(360deg); }
            }
            @keyframes braveVictoryPop {
              from { transform: scale(0.76); opacity: 0; }
              to { transform: scale(1); opacity: 1; }
            }
            @keyframes braveVictoryShout {
              from { transform: scale(1) translateY(0px) rotate(-1deg); }
              to { transform: scale(1.06) translateY(-10px) rotate(1.5deg); }
            }
            @keyframes braveVictoryJump {
              from { transform: translateY(0px) scale(1); }
              to { transform: translateY(-14px) scale(1.08); }
            }
            @keyframes braveShoutShake {
              from { transform: translateX(-2px) skewX(-4deg); }
              to { transform: translateX(2px) skewX(-4deg); }
            }
          `}</style>
        </div>
      )}

      {room.status === 'finished' && myPlayer && !settlementDelayActive && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 25,
            background: myPlayer.status === 'finished'
              ? 'radial-gradient(ellipse at 25% 45%, rgba(250,204,21,0.22), rgba(7,10,18,0.92) 70%)'
              : 'radial-gradient(ellipse at 25% 45%, rgba(225,29,72,0.25), rgba(7,10,18,0.94) 70%)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: isTablet ? '22px 30px' : '12px 16px',
          }}
        >
          <div
            style={{
              width: 'min(900px, 96vw)',
              display: 'grid',
              gridTemplateColumns: isTablet ? '32% 1fr' : '30% 1fr',
              gap: isTablet ? 22 : 14,
              alignItems: 'center',
            }}
          >
            {/* Left: Self Outcome Portrait & Banner */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <img
                src={`/assets/brave/${myPlayer.characterId}_${myPlayer.status === 'finished' ? 'win' : 'fall'}.png`}
                alt={myPlayer.nickname}
                style={{
                  width: isTablet ? 210 : 148,
                  height: isTablet ? 210 : 148,
                  objectFit: 'contain',
                  filter: myPlayer.status === 'finished'
                    ? 'drop-shadow(0 0 24px rgba(250,204,21,0.55))'
                    : 'drop-shadow(0 0 24px rgba(244,63,94,0.55))',
                }}
              />
              <div
                style={{
                  transform: 'skewX(-10deg)',
                  background: myPlayer.status === 'finished'
                    ? 'linear-gradient(90deg, #d97706, #f59e0b, #fde047)'
                    : 'linear-gradient(90deg, #9f1239, #e11d48, #f43f5e)',
                  border: '2px solid #fef08a',
                  padding: isTablet ? '6px 20px' : '4px 14px',
                  borderRadius: 7,
                }}
              >
                <span style={{ display: 'inline-block', transform: 'skewX(10deg)', fontSize: isTablet ? 18 : 14, fontWeight: 900, color: myPlayer.status === 'finished' ? '#1c1917' : '#fff' }}>
                  {myPlayer.status === 'finished' ? `第 ${myPlayer.finishRank} 名 · 绝境生还!` : '挑战失败'}
                </span>
              </div>
              <div style={{ fontSize: isTablet ? 20 : 16, fontWeight: 900, color: myPlayer.payout > 0 ? '#fde047' : '#fb7185' }}>
                {myPlayer.payout > 0 ? `+${myPlayer.payout.toLocaleString()} 金币` : `-${tierSpec.fee.toLocaleString()} 金币`}
              </div>
            </div>

            {/* Right: Full Room Ranking Board + Persistent Voice + Actions */}
            <div
              style={{
                background: 'linear-gradient(165deg, rgba(16,20,34,0.96) 0%, rgba(10,13,22,0.98) 100%)',
                border: '1.5px solid rgba(250,204,21,0.65)',
                borderRadius: 16,
                padding: isTablet ? '18px 22px' : '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: isTablet ? 17 : 14.5, fontWeight: 900, color: '#fde047' }}>
                  全房排名结算 · {tierSpec.name}（{room.playerCountAtStart} 人局）
                </div>
                {renderAudioOnlyVoiceBar()}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: sortedRanking.length > 3 ? 'repeat(2, 1fr)' : '1fr', gap: 6, overflow: 'hidden' }}>
                {sortedRanking.map((p, idx) => {
                  const statusLabel =
                    p.status === 'finished'
                      ? `第 ${p.finishRank} 名 · ${((p.finishTimeMs || 0) / 1000).toFixed(1)}s`
                      : p.status === 'fallen'
                      ? `失足坠落（第 ${p.step} 步）`
                      : p.status === 'timeout'
                      ? `冲线超时（第 ${p.step} 步）`
                      : '中途退赛';
                  return (
                    <div
                      key={p.userId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: isTablet ? '8px 12px' : '6px 10px',
                        borderRadius: 10,
                        background: p.userId === user.id ? 'rgba(250,204,21,0.14)' : 'rgba(15,23,42,0.85)',
                        border: p.userId === user.id ? '1px solid rgba(250,204,21,0.6)' : '1px solid rgba(148,163,184,0.2)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ width: 22, fontSize: 13, fontWeight: 900, color: p.finishRank === 1 ? '#facc15' : '#94a3b8' }}>
                          #{idx + 1}
                        </span>
                        <img
                          src={`/assets/brave/${p.characterId}_stand.png`}
                          alt=""
                          style={{ width: 28, height: 28, objectFit: 'contain' }}
                        />
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: '#fff' }}>
                            {p.nickname} {p.userId === user.id ? '(我)' : ''}
                          </div>
                          <div style={{ fontSize: 10.5, color: p.status === 'finished' ? '#6ee7b7' : '#fda4af' }}>
                            {statusLabel}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 900, color: p.payout > 0 ? '#fde047' : '#94a3b8' }}>
                        {p.payout > 0 ? `+${p.payout.toLocaleString()} 金` : `-${tierSpec.fee.toLocaleString()} 金`}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Actions: 返回大厅 (Leaves room + disconnects voice) & 再来一局 (Stays in room, voice stays connected!) */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 10, marginTop: 2 }}>
                <button
                  onClick={onLeaveRoom}
                  style={{
                    height: isTablet ? 46 : 40,
                    borderRadius: 11,
                    border: '1px solid rgba(52, 211, 153, 0.5)',
                    background: 'rgba(15, 36, 38, 0.9)',
                    color: '#e2e8f0',
                    fontSize: isTablet ? 15 : 13.5,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  返回大厅
                </button>
                <button
                  onClick={onReturnWaiting}
                  style={{
                    height: isTablet ? 46 : 40,
                    borderRadius: 11,
                    border: '1.5px solid #fef08a',
                    background: 'linear-gradient(90deg, #e11d48 0%, #ea580c 55%, #f59e0b 100%)',
                    boxShadow: '0 6px 20px rgba(225,29,72,0.48)',
                    color: '#fff',
                    fontSize: isTablet ? 15.5 : 14,
                    fontWeight: 900,
                    cursor: 'pointer',
                  }}
                >
                  再来一局（不断语音）
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Abandon / Leave Confirmation */}
      {abandonOpen && (
        <ConfirmModal
          title="退出勇敢者之路？"
          message={
            room.status === 'playing' && myPlayer && (myPlayer.status === 'walking' || myPlayer.status === 'wind' || myPlayer.status === 'shocked')
              ? `当前仍在挑战中（第 ${myPlayer.step}/${tierSpec.steps} 步）。主动退出将直接判定本局失败且不退还 ${tierSpec.fee.toLocaleString()} 金币入场费，同时断开房间语音。`
              : '确定离开当前房间并返回大厅吗？（离开房间将断开当前语音通话）'
          }
          confirmLabel="确认退出"
          cancelLabel="继续留在房间"
          danger
          onConfirm={() => {
            setAbandonOpen(false);
            onLeaveRoom();
          }}
          onCancel={() => setAbandonOpen(false)}
        />
      )}
    </div>
  );
};
