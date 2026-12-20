import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHARACTER_MAP,
  CharacterId,
  DICE_BET_OPTIONS,
  DICE_DANGER_SPAN_DEG,
  DICE_MAX_BET_CHOICES,
  DicePlayerPublicState,
  DiceRollEvent,
  DiceRoomSnapshot,
  FriendSummary,
  UserProfile,
  VoiceInvitePayload,
  getDiceVoiceCallout,
} from '@guobiao/shared';
import {
  ArrowLeft,
  Bot,
  Check,
  Coins,
  Copy,
  Crown,
  Film,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Play,
  Trash2,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { ConfirmModal } from '../components/ConfirmModal';
import { DiceReplayModal } from '../components/DiceReplayModal';
import { PlayerProfileModal } from '../components/PlayerProfileModal';
import { VolumeControlButton } from '../components/VolumeControlButton';
import { DICE_TARGET_ANGLES, drawSeamless3DDie } from '../components/dice3dRenderer';
import { useIsTablet } from '../hooks/useIsTablet';

interface UndergroundDicePageProps {
  user: UserProfile;
  room: DiceRoomSnapshot | null;
  friends: FriendSummary[];
  onRequestFriends: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (roomCode: string) => void;
  onAddBot: () => void;
  onRemoveBot: (botUserId?: string) => void;
  onSetMaxBet: (maxBet: number) => void;
  onStartGame: () => void;
  onSetReady: (ready: boolean) => void;
  onDealerRespond: (accept: boolean) => void;
  onPlaceBet: (amount: number) => void;
  onRoll: (releaseAngleDeg: number, chargePower: number) => void;
  onNextRound: () => void;
  onLeaveRoom: () => void;
  onInviteUser: (targetUserId: string) => void;
  onBackToLobby: () => void;
  // Audio-only persistent voice (Mahjong room UX, NO video!)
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

const CHAR_VFX_THEME: Record<
  CharacterId,
  { subtitle: string; primary: string; secondary: string; bg: string }
> = {
  kaiji: {
    subtitle: '伊藤开司 ◆ 绝境逆转 · 碎裂闪电',
    primary: '#38bdf8',
    secondary: '#fef08a',
    bg: 'linear-gradient(90deg, rgba(7,16,36,0.96) 0%, rgba(12,74,110,0.92) 50%, rgba(7,16,36,0.96) 100%)',
  },
  endou: {
    subtitle: '远藤勇次 ◆ 暴利追债 · 金紫锁链',
    primary: '#c084fc',
    secondary: '#fde047',
    bg: 'linear-gradient(90deg, rgba(22,10,36,0.96) 0%, rgba(88,28,135,0.92) 50%, rgba(22,10,36,0.96) 100%)',
  },
  ohtsuki: {
    subtitle: '班长大槻 ◆ 地下老千 · 翡翠456骰阵',
    primary: '#34d399',
    secondary: '#fef08a',
    bg: 'linear-gradient(90deg, rgba(2,28,22,0.96) 0%, rgba(6,78,59,0.92) 50%, rgba(2,28,22,0.96) 100%)',
  },
  tonegawa: {
    subtitle: '利根川幸雄 ◆ 铁血干事 · 炼狱火墙',
    primary: '#fb923c',
    secondary: '#fef08a',
    bg: 'linear-gradient(90deg, rgba(32,10,6,0.96) 0%, rgba(154,52,18,0.92) 50%, rgba(32,10,6,0.96) 100%)',
  },
  ichijou: {
    subtitle: '一条圣也 ◆ 黄金沼泽 · 银珠狂潮',
    primary: '#22d3ee',
    secondary: '#e0f2fe',
    bg: 'linear-gradient(90deg, rgba(6,22,34,0.96) 0%, rgba(14,116,144,0.92) 50%, rgba(6,22,34,0.96) 100%)',
  },
  hyoudou: {
    subtitle: '兵藤和尊 ◆ 帝王支配 · 黑金天罚',
    primary: '#facc15',
    secondary: '#ffffff',
    bg: 'linear-gradient(90deg, rgba(20,12,4,0.97) 0%, rgba(120,53,15,0.92) 50%, rgba(20,12,4,0.97) 100%)',
  },
};

/** Teiai Underground Perica Banknote Currency Icon */
const PericaIcon: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <img
    src="/assets/dice/perica_icon.png"
    alt="贝利卡"
    style={{
      width: size,
      height: size,
      objectFit: 'contain',
      display: 'inline-block',
      verticalAlign: 'middle',
      flexShrink: 0,
    }}
  />
);

const MINI_DIE_PIPS: Record<number, [number, number][]> = {
  1: [[12, 12]],
  2: [[7, 7], [17, 17]],
  3: [[7, 7], [12, 12], [17, 17]],
  4: [[7, 7], [17, 7], [7, 17], [17, 17]],
  5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]],
  6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]],
};

/** Crisp mini visual SVG die for settlement screen (never raw digits!) */
const MiniDieFace: React.FC<{ value: number; emerald?: boolean; foul?: boolean; size?: number }> = ({
  value,
  emerald = false,
  foul = false,
  size = 20,
}) => {
  const pips = MINI_DIE_PIPS[value] || MINI_DIE_PIPS[1];
  const fill = emerald ? '#a7f3d0' : foul ? '#ffe4e6' : '#fffdf7';
  const stroke = emerald ? '#059669' : foul ? '#e11d48' : '#334155';
  const pipColor = emerald ? '#064e3b' : value === 1 || value === 4 ? '#dc2626' : '#0f172a';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ flexShrink: 0, display: 'block' }}>
      <rect x="1.5" y="1.5" width="21" height="21" rx="5" fill={fill} stroke={stroke} strokeWidth="2" />
      {pips.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={value === 1 ? 3.2 : 2.15} fill={pipColor} />
      ))}
    </svg>
  );
};

function useDiceSfx() {
  const ctxRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    return () => {
      if (ctxRef.current) {
        ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  const getCtx = useCallback(() => {
    if (soundEngine.getEffectiveGain() <= 0) return null;
    if (!ctxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) ctxRef.current = new AC();
    }
    if (ctxRef.current && ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  return useMemo(() => {
    return {
      clack: (intensity = 0.8) => {
        const ctx = getCtx();
        const gain = soundEngine.getEffectiveGain();
        if (!ctx || gain <= 0) return;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(1050 + Math.random() * 480, ctx.currentTime);
        o.frequency.exponentialRampToValueAtTime(260, ctx.currentTime + 0.045);
        g.gain.setValueAtTime(Math.max(0.001, Math.min(0.2, intensity * 0.16) * gain), ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
        o.connect(g);
        g.connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.055);
      },
      vfxBoom: (high = false) => {
        const ctx = getCtx();
        const gain = soundEngine.getEffectiveGain();
        if (!ctx || gain <= 0) return;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(high ? 230 : 170, ctx.currentTime);
        o.frequency.exponentialRampToValueAtTime(high ? 640 : 480, ctx.currentTime + 0.25);
        g.gain.setValueAtTime(Math.max(0.001, 0.16 * gain), ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
        o.connect(g);
        g.connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.38);
      },
    };
  }, [getCtx]);
}

/** Play studio-recorded Chinese voice MP3 (with WebSpeech fallback), respecting volume & ducking */
function playDiceVoiceClip(clipKey: string, fallbackText: string, characterId: CharacterId) {
  if (soundEngine.getEffectiveGain() <= 0) return;
  soundEngine.playDiceVoice(clipKey, fallbackText, characterId);
}

/** Build SVG arc path for circular charge ring (0° at top 12 o'clock, clockwise) */
function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

interface BowlDiePhysics {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  targetVal: number;
  emerald: boolean;
  flyOut: boolean;
  settled: boolean;
}

export const UndergroundDicePage: React.FC<UndergroundDicePageProps> = ({
  user,
  room,
  friends,
  onRequestFriends,
  onCreateRoom,
  onJoinRoom,
  onAddBot,
  onRemoveBot,
  onSetMaxBet,
  onStartGame,
  onSetReady,
  onDealerRespond,
  onPlaceBet,
  onRoll,
  onNextRound,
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
  const sfx = useDiceSfx();

  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [replayOpen, setReplayOpen] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [voiceRejoinConfirmOpen, setVoiceRejoinConfirmOpen] = useState(false);
  const [selectedBet, setSelectedBet] = useState(500);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Circular Charge Button state (hold to rotate charge arc; 5% crimson arc = out of bowl!)
  const [charging, setCharging] = useState(false);
  const [chargeDeg, setChargeDeg] = useState(0);
  const chargeRef = useRef({ active: false, startedPerf: 0, angleDeg: 0 });

  // Staged Plaque & V3 VFX state (strictly buffered AFTER dice stop — never rushed!)
  const [pendingRevealUserId, setPendingRevealUserId] = useState<string | null>(null);
  const [plaque, setPlaque] = useState<{
    stamp: string;
    text: string;
    tier: 'high' | 'emerald' | 'normal' | 'miss' | 'bad';
  } | null>(null);

  const [activeVfx, setActiveVfx] = useState<{
    characterId: CharacterId;
    title: string;
    subtitle: string;
    isOhtsuki456: boolean;
    targets: [number, number, number];
  } | null>(null);

  const diceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vfxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const skillDiceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const lastSeqHandledRef = useRef<number>(0);
  const lastTurnVoiceKeyRef = useRef<string>('');
  const pendingTimersRef = useRef<number[]>([]);

  const clearPendingUiTimers = useCallback(() => {
    for (const id of pendingTimersRef.current) window.clearTimeout(id);
    pendingTimersRef.current = [];
  }, []);

  const bowlDiceRef = useRef<BowlDiePhysics[]>([
    { x: 158, y: 174, z: 0, vx: 0, vy: 0, vz: 0, rx: DICE_TARGET_ANGLES[4].rx, ry: DICE_TARGET_ANGLES[4].ry, rz: 0.2, vrx: 0, vry: 0, vrz: 0, targetVal: 4, emerald: false, flyOut: false, settled: true },
    { x: 196, y: 162, z: 0, vx: 0, vy: 0, vz: 0, rx: DICE_TARGET_ANGLES[5].rx, ry: DICE_TARGET_ANGLES[5].ry, rz: -0.3, vrx: 0, vry: 0, vrz: 0, targetVal: 5, emerald: false, flyOut: false, settled: true },
    { x: 180, y: 204, z: 0, vx: 0, vy: 0, vz: 0, rx: DICE_TARGET_ANGLES[6].rx, ry: DICE_TARGET_ANGLES[6].ry, rz: 0.5, vrx: 0, vry: 0, vrz: 0, targetVal: 6, emerald: false, flyOut: false, settled: true },
  ]);

  const vfxAnimRef = useRef({
    active: false,
    isOhtsuki456: false,
    characterId: 'ohtsuki' as CharacterId,
    time: 0,
    targets: [4, 5, 6] as [number, number, number],
    stopped: [false, false, false],
    angles: [
      { rx: 0.4, ry: 0.8, rz: 0 },
      { rx: 1.2, ry: 2.1, rz: 0 },
      { rx: 2.3, ry: 0.5, rz: 0 },
    ],
  });

  // Live countdown ticker for dealer_offer / betting / rolling
  useEffect(() => {
    if (!room || !room.turnDeadlineAt) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [room?.turnDeadlineAt]);

  // Keep selectedBet clamped to room.maxBet
  useEffect(() => {
    if (room && selectedBet > room.maxBet) {
      setSelectedBet(Math.min(500, room.maxBet));
    }
  }, [room?.maxBet, selectedBet]);

  const myPlayer: DicePlayerPublicState | null = useMemo(() => {
    if (!room) return null;
    return room.players.find((p) => p.userId === user.id) || null;
  }, [room, user.id]);

  const isHost = Boolean(room && room.hostUserId === user.id);
  const isMyRollTurn = Boolean(
    room &&
      myPlayer &&
      (room.phase === 'dealer_rolling' || room.phase === 'players_rolling') &&
      room.activeRollSeat === myPlayer.seatIndex &&
      !myPlayer.finalHand
  );

  // Announce when it becomes player's own roll turn!
  useEffect(() => {
    if (!room || !isMyRollTurn || !myPlayer) return;
    const key = `${room.roundNumber}_${myPlayer.seatIndex}_${myPlayer.attemptsUsed}`;
    if (key !== lastTurnVoiceKeyRef.current) {
      lastTurnVoiceKeyRef.current = key;
      if (myPlayer.attemptsUsed === 0) {
        const cid = myPlayer.characterId;
        const tid = window.setTimeout(() => {
          playDiceVoiceClip('dice_your_turn', '轮到你掷骰！', cid);
        }, 480);
        return () => window.clearTimeout(tid);
      }
    }
  }, [isMyRollTurn, myPlayer, room]);

  // Handle incoming authoritative DiceRollEvent with STRICT BUFFER TIMELINE (zero rushing!)
  useEffect(() => {
    if (!room || !room.lastRoll) return;
    const ev: DiceRollEvent = room.lastRoll;
    if (ev.seq === lastSeqHandledRef.current) return;
    lastSeqHandledRef.current = ev.seq;

    clearPendingUiTimers();
    setPlaque(null);
    setPendingRevealUserId(ev.userId);

    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms);
      pendingTimersRef.current.push(id);
    };

    const showRollPlaque = () => {
      const h = ev.hand;
      const tier = ev.ohtsukiSkillTriggered
        ? 'emerald'
        : h.kind === 'hifumi' || h.kind === 'shonben'
        ? 'bad'
        : h.kind === 'menashi'
        ? 'miss'
        : h.winMult >= 2 || (h.kind === 'point' && h.point === 6)
        ? 'high'
        : 'normal';

      const isRetryable = (h.kind === 'menashi' || h.kind === 'shonben') && ev.attempt < 3;
      const retryLabel =
        h.kind === 'shonben' && isRetryable
          ? `出碗 · 消耗1次（还剩 ${3 - ev.attempt} 次）`
          : h.kind === 'menashi' && isRetryable
          ? `${h.label}（还剩 ${3 - ev.attempt} 次）`
          : h.label;
      setPlaque({
        stamp: ev.ohtsukiSkillTriggered ? '456 专属' : ev.greenBoostTriggered ? '绿区加持' : h.stamp,
        text: retryLabel,
        tier: ev.greenBoostTriggered && tier === 'normal' ? 'emerald' : tier,
      });
    };

    if (ev.ohtsukiSkillTriggered) {
      // === OHTSUKI 456 PASSIVE SKILL TIMELINE ===
      // 0.0s: Emerald V3 Slash + 3 Huge Emerald 3D Dice spinning wildly & slamming to stop (2.6s)
      sfx.vfxBoom(true);
      const skillCall = getDiceVoiceCallout(ev.hand, { isOhtsukiSkill: true });
      playDiceVoiceClip(skillCall.clipKey, skillCall.text, 'ohtsuki');

      vfxAnimRef.current = {
        active: true,
        isOhtsuki456: true,
        characterId: 'ohtsuki',
        time: 0,
        targets: ev.dice,
        stopped: [false, false, false],
        angles: [
          { rx: 0.4, ry: 0.8, rz: 0 },
          { rx: 1.2, ry: 2.1, rz: 0 },
          { rx: 2.3, ry: 0.5, rz: 0 },
        ],
      };
      setActiveVfx({
        characterId: 'ohtsuki',
        title: '四五六骰子!',
        subtitle: CHAR_VFX_THEME.ohtsuki.subtitle,
        isOhtsuki456: true,
        targets: ev.dice,
      });

      schedule(() => {
        vfxAnimRef.current.active = false;
        setActiveVfx(null);
        // Drop the exact stopped emerald dice neatly into the bowl
        const pos: [number, number, number][] = [
          [154, 174, 0.18],
          [198, 162, -0.28],
          [178, 206, 0.4],
        ];
        bowlDiceRef.current.forEach((d, i) => {
          d.x = pos[i][0];
          d.y = pos[i][1];
          d.z = 0;
          d.vx = 0;
          d.vy = 0;
          d.vz = 0;
          d.rx = DICE_TARGET_ANGLES[ev.dice[i]].rx;
          d.ry = DICE_TARGET_ANGLES[ev.dice[i]].ry;
          d.rz = pos[i][2];
          d.targetVal = ev.dice[i];
          d.emerald = true;
          d.flyOut = false;
          d.settled = true;
        });
        setPendingRevealUserId(null);
        showRollPlaque();
        const resultCall = getDiceVoiceCallout(ev.hand, { isReversal: ev.isReversal });
        playDiceVoiceClip(resultCall.clipKey, resultCall.text, 'ohtsuki');
      }, 2600);
    } else {
      // === NORMAL / OUT-OF-BOWL 3D PHYSICS TIMELINE ===
      // 0.0s ~ 1.25s: Launch 3D rounded dice into top-down bowl with collisions!
      if (ev.greenBoostTriggered) {
        playDiceVoiceClip('dice_green_boost', '精准发力！', ev.characterId);
      }
      const cx = 181, cy = 181;
      const pwr = 0.75 + ev.chargePower * 0.55;
      bowlDiceRef.current.forEach((d, i) => {
        const ang = i * 2.1 + Math.random() * 0.4;
        d.x = cx + Math.cos(ang) * 72;
        d.y = cy + Math.sin(ang) * 72;
        d.z = 56 + i * 16;
        d.vx = (-Math.cos(ang) * 165 - Math.sin(ang) * 195) * pwr;
        d.vy = (-Math.sin(ang) * 165 + Math.cos(ang) * 195) * pwr;
        d.vz = 65 + Math.random() * 40;
        d.vrx = (Math.random() > 0.5 ? 1 : -1) * (16 + Math.random() * 9);
        d.vry = (Math.random() > 0.5 ? 1 : -1) * (16 + Math.random() * 9);
        d.vrz = (Math.random() - 0.5) * 14;
        d.targetVal = ev.dice[i];
        d.emerald = false;
        d.flyOut = ev.isOutOfBowl && i === 2; // 3rd die flies over bowl rim onto tatami!
        d.settled = false;
      });

      // 1.70s (1.25s physics + 0.45s STILL PIPS VIEWING BUFFER!): NOW show plaque, voice & V3 VFX!
      schedule(() => {
        setPendingRevealUserId(null);
        showRollPlaque();
        const isFinalMiss = (ev.hand.kind === 'menashi' || ev.hand.kind === 'shonben') && ev.attempt >= 3;
        const callout = getDiceVoiceCallout(ev.hand, {
          isFinalMiss,
          isReversal: ev.isReversal,
        });
        playDiceVoiceClip(callout.clipKey, callout.text, ev.characterId);

        if (ev.hand.isSpecialVfx) {
          sfx.vfxBoom(ev.hand.kind !== 'hifumi');
          const theme = CHAR_VFX_THEME[ev.characterId] || CHAR_VFX_THEME.kaiji;
          vfxAnimRef.current = {
            active: true,
            isOhtsuki456: false,
            characterId: ev.characterId,
            time: 0,
            targets: ev.dice,
            stopped: [true, true, true],
            angles: [
              { rx: 0, ry: 0, rz: 0 },
              { rx: 0, ry: 0, rz: 0 },
              { rx: 0, ry: 0, rz: 0 },
            ],
          };
          setActiveVfx({
            characterId: ev.characterId,
            title: ev.hand.label,
            subtitle: ev.isReversal ? `${theme.subtitle} · 绝境反杀!` : theme.subtitle,
            isOhtsuki456: false,
            targets: ev.dice,
          });
          schedule(() => {
            vfxAnimRef.current.active = false;
            setActiveVfx(null);
          }, 1800);
        }
      }, 1700);
    }
  }, [clearPendingUiTimers, room?.lastRoll, sfx]);

  // Circular Charge Loop (while holding down the circular Dice button!)
  useEffect(() => {
    if (!charging) return;
    let raf = 0;
    const tick = (now: number) => {
      if (!chargeRef.current.active) return;
      const elapsedSec = (now - chargeRef.current.startedPerf) / 1000;
      const deg = (elapsedSec * 285) % 360; // Smooth ~1.26s per full rotation
      chargeRef.current.angleDeg = deg;
      setChargeDeg(deg);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [charging]);

  const startCharge = () => {
    if (!isMyRollTurn) return;
    chargeRef.current = { active: true, startedPerf: performance.now(), angleDeg: 0 };
    setChargeDeg(0);
    setCharging(true);
  };

  const releaseCharge = () => {
    if (!chargeRef.current.active) return;
    const finalDeg = chargeRef.current.angleDeg;
    const heldMs = performance.now() - chargeRef.current.startedPerf;
    chargeRef.current.active = false;
    setCharging(false);
    const power = Math.max(0.35, Math.min(1, 0.35 + (heldMs / 1000) * 0.65));
    onRoll(Math.round(finalDeg * 10) / 10, power);
  };

  // Main 60fps Canvas Loop for 3D Bowl Dice Physics & Mahjong-Grade V3 VFX
  useEffect(() => {
    let rafId = 0;
    let lastT = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;

      // 1. Update 3D Bowl Dice Physics (Zero yellow/blue neon sparks!)
      const cx = 181, cy = 181, maxR = 66, dieRad = 20;
      const diceArr = bowlDiceRef.current;
      diceArr.forEach((d, i) => {
        if (!d.settled) {
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          d.vz -= 680 * dt;

          if (d.z <= 0) {
            d.z = 0;
            if (Math.abs(d.vz) > 45) {
              sfx.clack(Math.abs(d.vz) / 300);
              d.vz = -d.vz * 0.46;
              d.vx *= 0.82;
              d.vy *= 0.82;
            } else {
              d.vz = 0;
            }
          }

          const drag = d.z === 0 ? Math.pow(0.06, dt) : Math.pow(0.65, dt);
          d.vx *= drag;
          d.vy *= drag;
          d.vrx *= drag;
          d.vry *= drag;
          d.vrz *= drag;

          // Bowl curved rim collision (unless this die is flying out of bowl for Shonben foul!)
          const dx = d.x - cx, dy = d.y - cy;
          const dist = Math.hypot(dx, dy);
          const limitR = d.flyOut ? 142 : maxR;
          if (dist > limitR) {
            const nx = dx / dist, ny = dy / dist;
            d.x = cx + nx * limitR;
            d.y = cy + ny * limitR;
            const vn = d.vx * nx + d.vy * ny;
            if (vn > 0) {
              d.vx -= 1.6 * vn * nx;
              d.vy -= 1.6 * vn * ny;
              sfx.clack(Math.min(1, vn / 220));
            }
          }

          // Dice-to-Dice 3D elastic collision
          for (let j = i + 1; j < diceArr.length; j++) {
            const o = diceArr[j];
            const rx = o.x - d.x, ry = o.y - d.y;
            const rd = Math.hypot(rx, ry) || 0.01;
            const minD = dieRad * 2.15;
            if (rd < minD && Math.abs(o.z - d.z) < 28) {
              const nx = rx / rd, ny = ry / rd;
              const overlap = (minD - rd) * 0.52;
              d.x -= nx * overlap;
              d.y -= ny * overlap;
              o.x += nx * overlap;
              o.y += ny * overlap;

              const dvx = o.vx - d.vx, dvy = o.vy - d.vy;
              const relN = dvx * nx + dvy * ny;
              if (relN < 0) {
                const imp = -1.75 * relN * 0.5;
                d.vx -= imp * nx;
                d.vy -= imp * ny;
                o.vx += imp * nx;
                o.vy += imp * ny;
                d.vrx += (Math.random() - 0.5) * 10;
                d.vry += (Math.random() - 0.5) * 10;
                sfx.clack(Math.min(1, Math.abs(relN) / 180));
              }
            }
          }

          const spd = Math.hypot(d.vx, d.vy);
          if (spd < 38 && d.z === 0) {
            const tgt = DICE_TARGET_ANGLES[d.targetVal] || DICE_TARGET_ANGLES[1];
            d.rx += (tgt.rx - d.rx) * Math.min(1, dt * 11);
            d.ry += (tgt.ry - d.ry) * Math.min(1, dt * 11);
            d.rz += d.vrz * dt;
            if (spd < 5 && Math.abs(d.rx - tgt.rx) < 0.03 && Math.abs(d.ry - tgt.ry) < 0.03) {
              d.rx = tgt.rx;
              d.ry = tgt.ry;
              d.settled = true;
            }
          } else {
            d.rx += d.vrx * dt;
            d.ry += d.vry * dt;
            d.rz += d.vrz * dt;
          }
        }
      });

      // Render 3D Bowl Dice
      const dc = diceCanvasRef.current;
      if (dc) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (dc.width !== 362 * dpr) {
          dc.width = 362 * dpr;
          dc.height = 362 * dpr;
        }
        const dCtx = dc.getContext('2d');
        if (dCtx) {
          dCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          dCtx.clearRect(0, 0, 362, 362);
          const sorted = [...diceArr].sort((a, b) => a.z - b.z);
          for (const d of sorted) {
            drawSeamless3DDie(dCtx, d.x, d.y, d.z, 17, d.rx, d.ry, d.rz, d.emerald, d.emerald);
          }
        }
      }

      // 2. Render V3 Fullscreen Canvas VFX & Ohtsuki 456 Spinning 3D Dice
      const vfx = vfxAnimRef.current;
      const vc = vfxCanvasRef.current;
      const sc = skillDiceCanvasRef.current;
      if (vfx.active && vc && sc) {
        vfx.time += dt;
        const rect = vc.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = rect.width;
        const h = rect.height;
        if (vc.width !== Math.round(w * dpr) || vc.height !== Math.round(h * dpr)) {
          vc.width = Math.round(w * dpr);
          vc.height = Math.round(h * dpr);
          sc.width = Math.round(w * dpr);
          sc.height = Math.round(h * dpr);
        }
        const vCtx = vc.getContext('2d');
        const sdCtx = sc.getContext('2d');
        if (vCtx && sdCtx) {
          vCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          sdCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          vCtx.clearRect(0, 0, w, h);
          sdCtx.clearRect(0, 0, w, h);

          const theme = CHAR_VFX_THEME[vfx.characterId] || CHAR_VFX_THEME.kaiji;
          vCtx.fillStyle = 'rgba(3, 6, 14, 0.72)';
          vCtx.fillRect(0, 0, w, h);

          vCtx.save();
          vCtx.strokeStyle = theme.primary;
          vCtx.globalAlpha = 0.5;
          vCtx.lineWidth = 2.4;
          for (let i = 0; i < 16; i++) {
            const y = ((i * 42 + vfx.time * 360) % (h + 120)) - 60;
            vCtx.beginPath();
            vCtx.moveTo(-40, y + 40);
            vCtx.lineTo(w + 40, y - 40);
            vCtx.stroke();
          }
          vCtx.globalAlpha = 1;
          vCtx.strokeStyle = theme.secondary;
          vCtx.lineWidth = 2.8;
          vCtx.shadowColor = theme.primary;
          vCtx.shadowBlur = 16;
          for (let b = 0; b < 3; b++) {
            let lx = (b * 0.34 + 0.16) * w + Math.sin(vfx.time * 18 + b) * 28;
            let ly = 0;
            vCtx.beginPath();
            vCtx.moveTo(lx, ly);
            for (let seg = 0; seg < 6; seg++) {
              lx += (Math.random() - 0.5) * 60;
              ly += h / 6;
              vCtx.lineTo(lx, ly);
            }
            vCtx.stroke();
          }
          vCtx.restore();

          // Ohtsuki 456 Skill: 3 Huge Spinning Emerald 3D Dice slamming to stop one by one!
          if (vfx.isOhtsuki456) {
            const stopTimes = [1.05, 1.45, 1.85];
            const baseY = h * 0.6;
            const centerX = w * 0.5 + (isTablet ? 64 : 48);
            const spacing = isTablet ? 96 : 74;
            const dieS = isTablet ? 28 : 22;

            for (let i = 0; i < 3; i++) {
              const dx = centerX + (i - 1) * spacing;
              const sa = vfx.angles[i];
              const stopped = vfx.time >= stopTimes[i];
              if (!stopped) {
                sa.rx += dt * (24 + i * 3);
                sa.ry += dt * (28 - i * 2);
                sa.rz += dt * 15;
                sdCtx.save();
                sdCtx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
                sdCtx.lineWidth = 2.5;
                sdCtx.beginPath();
                sdCtx.arc(dx, baseY, dieS * 1.5, vfx.time * 12 + i, vfx.time * 12 + i + 2.4);
                sdCtx.stroke();
                sdCtx.restore();
                drawSeamless3DDie(sdCtx, dx, baseY, 14 + Math.sin(vfx.time * 24 + i) * 5, dieS, sa.rx, sa.ry, sa.rz, true, true);
              } else {
                if (!vfx.stopped[i]) {
                  vfx.stopped[i] = true;
                  sfx.clack(1.0);
                }
                const tgt = DICE_TARGET_ANGLES[vfx.targets[i]];
                sa.rx += (tgt.rx - sa.rx) * Math.min(1, dt * 18);
                sa.ry += (tgt.ry - sa.ry) * Math.min(1, dt * 18);
                sa.rz *= Math.pow(0.02, dt);
                const since = vfx.time - stopTimes[i];
                const pop = since < 0.16 ? 1 + (0.16 - since) * 1.3 : 1;
                if (since < 0.38) {
                  sdCtx.save();
                  sdCtx.strokeStyle = `rgba(254, 240, 138, ${(1 - since / 0.38).toFixed(2)})`;
                  sdCtx.lineWidth = 3.5;
                  sdCtx.beginPath();
                  sdCtx.arc(dx, baseY, dieS * 1.2 + since * 95, 0, Math.PI * 2);
                  sdCtx.stroke();
                  sdCtx.restore();
                }
                drawSeamless3DDie(sdCtx, dx, baseY, 0, dieS * pop, sa.rx, sa.ry, sa.rz, true, true);
              }
            }
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isTablet, sfx]);

  // Mahjong-room-style Audio-Only Voice Bar
  const renderVoiceBar = () => {
    if (!room?.voiceEnabled) return null;
    const hasSession = Boolean(room.voiceSession?.active);
    const inVoice = voiceConnected || Boolean(room.voiceSession?.participantIds.includes(user.id));
    const isVoiceHost = Boolean(room.voiceSession?.hostUserId === user.id);
    const count = room.voiceSession?.participantIds.length ?? 0;

    return (
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <button
          onClick={() => {
            if (inVoice) setVoicePanelOpen((v) => !v);
            else if (hasSession) setVoiceRejoinConfirmOpen(true);
            else onStartVoice();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            height: isTablet ? 36 : 30,
            padding: isTablet ? '0 13px' : '0 10px',
            borderRadius: 9,
            background: inVoice ? 'rgba(16,185,129,0.28)' : hasSession ? 'rgba(250,204,21,0.22)' : 'rgba(15, 28, 34, 0.92)',
            border: `1px solid ${inVoice ? '#34d399' : hasSession ? '#facc15' : 'rgba(56,189,248,0.45)'}`,
            color: inVoice ? '#6ee7b7' : hasSession ? '#fef08a' : '#e0f2fe',
            fontSize: isTablet ? 13 : 11.5,
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {inVoice ? (voiceMicOn ? <Mic size={14} /> : <MicOff size={14} color="#fb7185" />) : <Phone size={14} />}
          <span>{inVoice ? `语音中 (${count})` : hasSession ? `语音室 (${count})` : '发起语音'}</span>
        </button>

        {inVoice && voicePanelOpen && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              zIndex: 85,
              width: 196,
              background: 'rgba(13, 18, 32, 0.97)',
              border: '1.5px solid rgba(52, 211, 153, 0.6)',
              borderRadius: 12,
              padding: 10,
              boxShadow: '0 14px 36px rgba(0,0,0,0.78)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8', paddingBottom: 4, borderBottom: '1px solid rgba(148,163,184,0.2)' }}>
              <span>房间纯语音 · {count} 人在聊</span>
              <button onClick={() => setVoicePanelOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}>
                <X size={13} />
              </button>
            </div>
            <button onClick={onToggleVoiceMic} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 8, border: `1px solid ${voiceMicOn ? 'rgba(52,211,153,0.45)' : 'rgba(244,63,94,0.5)'}`, background: voiceMicOn ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.2)', color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
              {voiceMicOn ? <Mic size={14} color="#34d399" /> : <MicOff size={14} color="#fb7185" />}
              <span>{voiceMicOn ? '关闭麦克风' : '开启麦克风'}</span>
            </button>
            <button onClick={onToggleVoiceSpeaker} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 8, border: '1px solid rgba(56,189,248,0.4)', background: voiceSpeakerOn ? 'rgba(56,189,248,0.16)' : 'rgba(100,116,139,0.28)', color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
              {voiceSpeakerOn ? <Volume2 size={14} color="#38bdf8" /> : <VolumeX size={14} color="#94a3b8" />}
              <span>{voiceSpeakerOn ? '静音扬声器' : '开启扬声器'}</span>
            </button>
            <button
              onClick={() => {
                setVoicePanelOpen(false);
                if (isVoiceHost) onEndVoice();
                else onLeaveVoice();
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 8, border: '1px solid rgba(244,63,94,0.6)', background: 'rgba(225,29,72,0.28)', color: '#fecdd3', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}
            >
              <PhoneOff size={14} />
              <span>{isVoiceHost ? '关闭全房语音' : '退出语音'}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderTopRightVoiceInvite = () => {
    if (!voiceInvite || voiceConnected) return null;
    return (
      <div
        style={{
          position: 'fixed',
          top: isTablet ? 70 : 54,
          right: isTablet ? 24 : 14,
          zIndex: 92,
          width: isTablet ? 268 : 232,
          background: 'rgba(13, 18, 32, 0.97)',
          border: '1.5px solid #34d399',
          borderRadius: 12,
          padding: '10px 12px',
          boxShadow: '0 12px 32px rgba(0,0,0,0.8)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 800, color: '#6ee7b7' }}>
          <Phone size={14} />
          <span>{voiceInvite.hostNickname} 发起了语音聊天</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button onClick={onDeclineVoice} style={{ padding: '6px 0', borderRadius: 8, border: '1px solid rgba(148,163,184,0.4)', background: 'rgba(30,41,59,0.85)', color: '#cbd5e1', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            暂不加入
          </button>
          <button onClick={onJoinVoice} style={{ padding: '6px 0', borderRadius: 8, border: '1px solid #6ee7b7', background: 'linear-gradient(135deg, #059669, #10b981)', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
            接受语音
          </button>
        </div>
      </div>
    );
  };

  // ==================== 1. ENTRY SCREEN (NO ROOM YET, ZERO SCROLL) ====================
  if (!room) {
    const myCharMeta = CHARACTER_MAP[user.equippedCharacter];
    return (
      <div
        style={{
          position: 'relative',
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          background: '#080b14',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          padding: isTablet ? '18px 28px 22px' : '12px 16px 14px',
          gap: isTablet ? 16 : 10,
        }}
      >
        <img
          src="/assets/dice/bg_dormitory.jpg"
          alt=""
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.32, pointerEvents: 'none' }}
        />

        {/* Top Bar */}
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: isTablet ? 48 : 40, flexShrink: 0 }}>
          <button
            onClick={onBackToLobby}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: isTablet ? '8px 16px' : '6px 12px',
              borderRadius: 10,
              background: 'rgba(15, 28, 34, 0.92)',
              border: '1px solid rgba(52, 211, 153, 0.5)',
              color: '#e2e8f0',
              fontSize: isTablet ? 14 : 12.5,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={15} />
            <span>返回大厅</span>
          </button>

          <div
            style={{
              padding: isTablet ? '6px 26px' : '5px 18px',
              borderRadius: 12,
              background: 'rgba(15, 18, 28, 0.94)',
              border: '1.5px solid rgba(212, 166, 74, 0.7)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: isTablet ? 19 : 15.5, fontWeight: 900, color: '#fde047', letterSpacing: 1.5 }}>
              地下骰子 · 地下大通铺
            </div>
            <div style={{ fontSize: 10.5, color: '#cbd5e1' }}>原著 2 轮坐庄 · 无庄家秒杀 · 大槻专属 456 技能</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => setReplayOpen(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: isTablet ? '8px 14px' : '6px 10px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(250, 204, 21, 0.55)',
                color: '#fef08a',
                fontSize: isTablet ? 13 : 11.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Film size={14} />
              <span>对局回放</span>
            </button>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: isTablet ? '8px 14px' : '6px 10px',
                borderRadius: 10,
                background: 'rgba(15, 18, 28, 0.92)',
                border: '1px solid rgba(212, 166, 74, 0.55)',
                color: '#fde047',
                fontSize: isTablet ? 14 : 12.5,
                fontWeight: 800,
              }}
            >
              <Coins size={14} color="#fbbf24" />
              <span>{user.coins.toLocaleString()}</span>
            </div>
            <VolumeControlButton compact={!isTablet} />
          </div>
        </div>

        {/* Two-Column Zero-Overflow Entry Stage */}
        <div style={{ position: 'relative', zIndex: 2, flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: isTablet ? '35% 1fr' : '32% 1fr', gap: isTablet ? 20 : 14 }}>
          <div
            style={{
              position: 'relative',
              borderRadius: 16,
              background: 'radial-gradient(circle at 50% 35%, rgba(250,204,21,0.18), rgba(11,15,26,0.92) 72%)',
              border: '1.5px solid rgba(212, 166, 74, 0.5)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              alignItems: 'center',
              padding: 12,
            }}
          >
            <img
              src={myCharMeta.portraitUrl}
              alt={myCharMeta.name}
              style={{ position: 'absolute', top: 8, height: '80%', width: 'auto', objectFit: 'contain', filter: 'drop-shadow(0 12px 24px rgba(0,0,0,0.85))' }}
            />
            <div style={{ position: 'relative', zIndex: 2, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ transform: 'skewX(-10deg)', background: 'linear-gradient(90deg, #92400e, #d97706, #f59e0b)', border: '1.5px solid #fef08a', padding: '4px 16px', borderRadius: 6 }}>
                <span style={{ display: 'inline-block', transform: 'skewX(10deg)', fontSize: isTablet ? 15 : 13, fontWeight: 900, color: '#fff' }}>
                  {myCharMeta.name} {user.equippedCharacter === 'ohtsuki' ? '· 专属456被动' : '· 出战'}
                </span>
              </div>
              <div style={{ width: '100%', background: 'rgba(8,11,19,0.88)', border: '1px solid rgba(212,166,74,0.35)', borderRadius: 10, padding: '6px 10px', fontSize: isTablet ? 12 : 10.5, color: '#e2e8f0', textAlign: 'center' }}>
                「三颗骰子定生死！按住右下角蓄力掷骰，避开 5% 红色出碗区！」
              </div>
            </div>
          </div>

          <div
            style={{
              borderRadius: 16,
              background: 'rgba(13, 17, 29, 0.92)',
              border: '1.5px solid rgba(212, 166, 74, 0.5)',
              padding: isTablet ? '22px 26px' : '14px 18px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                onClick={onCreateRoom}
                style={{
                  width: '100%',
                  height: isTablet ? 56 : 46,
                  borderRadius: 12,
                  border: '1.5px solid #fef08a',
                  background: 'linear-gradient(90deg, #991b1b 0%, #e11d48 48%, #f59e0b 100%)',
                  boxShadow: '0 8px 24px rgba(225,29,72,0.5)',
                  color: '#fff',
                  fontSize: isTablet ? 18 : 15.5,
                  fontWeight: 900,
                  letterSpacing: 1.5,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Play size={18} fill="#fff" />
                <span>创建地下骰子房间（2~6 人 · 支持 AI）</span>
              </button>

              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="输入 6 位房间号加入好友..."
                  style={{
                    flex: 1,
                    height: isTablet ? 46 : 40,
                    borderRadius: 10,
                    background: 'rgba(15, 23, 42, 0.92)',
                    border: '1.5px solid rgba(56, 189, 248, 0.45)',
                    color: '#fff',
                    padding: '0 14px',
                    fontSize: isTablet ? 15 : 13.5,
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
                    fontSize: isTablet ? 14.5 : 13,
                    fontWeight: 800,
                    cursor: joinCode.length === 6 ? 'pointer' : 'not-allowed',
                    opacity: joinCode.length === 6 ? 1 : 0.45,
                  }}
                >
                  加入房间
                </button>
              </div>
            </div>

            {/* Compact Rule Cards Grid (Zero Scroll) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div style={{ padding: isTablet ? '10px 12px' : '7px 10px', borderRadius: 10, background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(250,204,21,0.32)', fontSize: isTablet ? 12 : 10.5, color: '#fef3c7', lineHeight: 1.45 }}>
                <div style={{ fontWeight: 900, color: '#fde047', marginBottom: 2 }}>牌型赔率（无庄家秒杀）</div>
                1-1-1(5×) ＞ 豹子(3×) ＞ 4-5-6(2×) ＞ 点数(1×) ＞ 无目/出碗(-1×) ＞ 1-2-3(-2×)
              </div>
              <div style={{ padding: isTablet ? '10px 12px' : '7px 10px', borderRadius: 10, background: 'rgba(6,78,59,0.28)', border: '1px solid rgba(52,211,153,0.4)', fontSize: isTablet ? 12 : 10.5, color: '#d1fae5', lineHeight: 1.45 }}>
                <div style={{ fontWeight: 900, color: '#6ee7b7', marginBottom: 2 }}>原著 2 轮坐庄 & 大槻技能</div>
                接庄连坐 2 轮（第1轮出1点/无目/123/出碗提前下庄）；大槻 15% 触发翡翠 456 骰子！
              </div>
            </div>
          </div>
        </div>

        {replayOpen && <DiceReplayModal onClose={() => setReplayOpen(false)} />}
        {profileUserId && <PlayerProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}
      </div>
    );
  }

  // ==================== 2. MULTIPLAYER WAITING / PREP ROOM (ZERO SCROLL) ====================
  if (room.phase === 'waiting') {
    const canStart = room.players.length >= 2;
    return (
      <div
        style={{
          position: 'relative',
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          background: '#080b14',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          padding: isTablet ? '16px 26px 20px' : '10px 14px 12px',
          gap: isTablet ? 14 : 8,
        }}
      >
        <img
          src="/assets/dice/bg_dormitory.jpg"
          alt=""
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.28, pointerEvents: 'none' }}
        />

        {/* Fixed Top Bar */}
        <div style={{ position: 'relative', zIndex: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: isTablet ? 44 : 36, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={onLeaveRoom} style={{ display: 'flex', alignItems: 'center', gap: 5, height: isTablet ? 36 : 30, padding: '0 12px', borderRadius: 9, background: 'rgba(15, 28, 34, 0.92)', border: '1px solid rgba(52, 211, 153, 0.5)', color: '#e2e8f0', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
              <ArrowLeft size={14} /> 离开房间
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: isTablet ? 36 : 30, padding: '0 12px', borderRadius: 9, background: 'rgba(15,18,28,0.94)', border: '1px solid rgba(212,166,74,0.6)', fontSize: 12.5, fontWeight: 900, color: '#fde047' }}>
              <span>地下骰子 · 房号 {room.roomCode}</span>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(room.roomCode).catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: 3, background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.45)', borderRadius: 6, padding: '2px 7px', color: '#fef08a', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? '已复制' : '复制'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <button
              onClick={() => setReplayOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: 4, height: isTablet ? 36 : 30, padding: '0 11px', borderRadius: 9, background: 'rgba(15,23,42,0.9)', border: '1px solid rgba(250,204,21,0.5)', color: '#fef08a', fontSize: 11.5, fontWeight: 800, cursor: 'pointer' }}
            >
              <Film size={13} /> 回放
            </button>
            <button
              onClick={() => {
                onRequestFriends();
                setInviteOpen(true);
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 5, height: isTablet ? 36 : 30, padding: '0 12px', borderRadius: 9, background: 'linear-gradient(135deg, #be185d, #ea580c)', border: '1px solid #fef08a', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
            >
              <UserPlus size={14} /> 邀请好友
            </button>
            {renderVoiceBar()}
            <VolumeControlButton compact={!isTablet} />
          </div>
        </div>

        {/* Two-Column Prep Grid (Zero Scroll) */}
        <div style={{ position: 'relative', zIndex: 2, flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '56% 1fr', gap: isTablet ? 16 : 10 }}>
          {/* Left: 6 Fixed Seat Cards */}
          <div style={{ borderRadius: 14, background: 'rgba(13, 17, 29, 0.92)', border: '1.5px solid rgba(212,166,74,0.48)', padding: isTablet ? 14 : 10, display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: isTablet ? 15 : 13, fontWeight: 900, color: '#fde047' }}>
                入座玩家（{room.players.length} / 6 人）
              </span>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>2~6 人开局 · 好友不够可添 AI</span>
            </div>

            <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: 'repeat(2, 1fr)', gap: isTablet ? 10 : 7 }}>
              {[0, 1, 2, 3, 4, 5].map((slot) => {
                const p = room.players[slot];
                if (!p) {
                  return (
                    <div
                      key={slot}
                      style={{
                        borderRadius: 11,
                        border: '1px dashed rgba(212,166,74,0.28)',
                        background: 'rgba(15,23,42,0.52)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>空位 #{slot + 1}</span>
                      {isHost && (
                        <button
                          onClick={onAddBot}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '4px 10px',
                            borderRadius: 7,
                            background: 'linear-gradient(135deg, #065f46, #0f766e)',
                            border: '1px solid #34d399',
                            color: '#d1fae5',
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          <Bot size={12} /> + 加AI
                        </button>
                      )}
                    </div>
                  );
                }
                const charMeta = CHARACTER_MAP[p.characterId] || CHARACTER_MAP.kaiji;
                return (
                  <div
                    key={p.userId}
                    style={{
                      position: 'relative',
                      borderRadius: 11,
                      border: p.userId === user.id ? '1.5px solid #facc15' : '1px solid rgba(212,166,74,0.38)',
                      background: 'radial-gradient(ellipse at 50% 25%, rgba(250,204,21,0.14), rgba(12,16,28,0.96) 72%)',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 6px 0', zIndex: 2 }}>
                      <span style={{ fontSize: 9.5, fontWeight: 800, color: p.characterId === 'ohtsuki' ? '#6ee7b7' : '#94a3b8' }}>
                        {p.characterId === 'ohtsuki' ? '★ 456技能' : p.characterId === 'hyoudou' ? '★ 绿区1.5×' : `#${slot + 1}`}
                      </span>
                      {p.userId === room.hostUserId ? (
                        <span style={{ color: '#facc15', fontSize: 10, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 2 }}>
                          <Crown size={11} /> 房主
                        </span>
                      ) : isHost && p.isBot ? (
                        <button
                          onClick={() => onRemoveBot(p.userId)}
                          style={{ background: 'rgba(225,29,72,0.28)', border: '1px solid rgba(251,113,133,0.5)', borderRadius: 5, padding: '1px 5px', color: '#fecdd3', fontSize: 9.5, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 2 }}
                        >
                          <Trash2 size={10} /> 移
                        </button>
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

                    <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                      <img src={charMeta.portraitUrl} alt={p.nickname} onClick={!p.isBot ? () => setProfileUserId(p.userId) : undefined} title={!p.isBot ? "点击查看玩家战绩" : undefined} style={{ height: '94%', maxHeight: isTablet ? 118 : 76, objectFit: 'contain', cursor: !p.isBot ? 'pointer' : undefined }} />
                    </div>

                    <div style={{ background: 'rgba(8,12,22,0.9)', borderTop: '1px solid rgba(148,163,184,0.2)', padding: '3px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nickname}</span>
                      <span style={{ fontSize: 10, fontWeight: 800, color: '#fde047', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 3 }}><PericaIcon size={15} /> {p.coins.toLocaleString()}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Max Bet Config & Start Button */}
          <div style={{ borderRadius: 14, background: 'rgba(13, 17, 29, 0.92)', border: '1.5px solid rgba(212,166,74,0.5)', padding: isTablet ? '16px 20px' : '10px 14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <div style={{ fontSize: isTablet ? 16 : 13.5, fontWeight: 900, color: '#fde047', marginBottom: 8 }}>
                单注上限设置（房主可调）
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {DICE_MAX_BET_CHOICES.map((cap) => {
                  const active = room.maxBet === cap;
                  return (
                    <button
                      key={cap}
                      disabled={!isHost}
                      onClick={() => isHost && onSetMaxBet(cap)}
                      style={{
                        padding: isTablet ? '12px 8px' : '8px 6px',
                        borderRadius: 10,
                        background: active ? 'linear-gradient(135deg, rgba(180,83,9,0.55), rgba(217,119,6,0.35))' : 'rgba(15,23,42,0.82)',
                        border: active ? '2px solid #facc15' : '1px solid rgba(148,163,184,0.3)',
                        color: active ? '#fef08a' : '#cbd5e1',
                        fontSize: isTablet ? 15 : 13,
                        fontWeight: 900,
                        cursor: isHost ? 'pointer' : 'default',
                      }}
                    >
                      上限 {cap.toLocaleString()}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ borderRadius: 10, background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(148,163,184,0.22)', padding: isTablet ? '12px 14px' : '8px 10px', fontSize: isTablet ? 12 : 10.5, color: '#cbd5e1', lineHeight: 1.55 }}>
              <div>• <strong style={{ color: '#fde047' }}>2 轮坐庄制</strong>：可自由跳过不接庄；接庄须连坐 2 轮，仅第 1 轮出 1 点/无目/1-2-3/出碗提前下庄。</div>
              <div>• <strong style={{ color: '#fda4af' }}>红区出碗 / 绿区高点</strong>：踩红区出碗消耗 1 次机会（共 3 次）；踩短绿区大幅提升大点数概率（30s 超时自动掷出）。</div>
              <div>• <strong style={{ color: '#6ee7b7' }}>专属技能</strong>：班长大槻 15% 发动翡翠 456 骰；<strong style={{ color: '#fde047' }}>兵藤和尊</strong> 绿色高点区为他人 1.5 倍！</div>
            </div>

            {isHost ? (() => {
              const allOthersReady = room.players.every((pl) => pl.userId === room.hostUserId || pl.isBot || pl.ready);
              const readyTotal = room.players.filter((pl) => pl.userId === room.hostUserId || pl.isBot || pl.ready).length;
              const startEnabled = canStart && allOthersReady;
              return (
                <button
                  disabled={!startEnabled}
                  onClick={() => { soundEngine.unlock(); onStartGame(); }}
                  style={{
                    width: '100%',
                    height: isTablet ? 50 : 42,
                    borderRadius: 11,
                    border: '1.5px solid #fef08a',
                    background: 'linear-gradient(90deg, #991b1b 0%, #e11d48 48%, #f59e0b 100%)',
                    boxShadow: '0 6px 20px rgba(225,29,72,0.5)',
                    color: '#fff',
                    fontSize: isTablet ? 17 : 14.5,
                    fontWeight: 900,
                    cursor: startEnabled ? 'pointer' : 'not-allowed',
                    opacity: startEnabled ? 1 : 0.48,
                  }}
                >
                  {!canStart
                    ? '请至少添加 1 位 AI 或邀请 1 位好友'
                    : !allOthersReady
                    ? `等待全员准备 (${readyTotal}/${room.players.length})`
                    : `▶ 全员已准备 · 开始牌局（${room.players.length} 人）`}
                </button>
              );
            })() : (
              <button
                onClick={() => { soundEngine.unlock(); onSetReady(!myPlayer?.ready); }}
                style={{
                  width: '100%',
                  height: isTablet ? 48 : 40,
                  borderRadius: 11,
                  border: myPlayer?.ready ? '1.5px solid #34d399' : '1.5px solid #fef08a',
                  background: myPlayer?.ready
                    ? 'linear-gradient(90deg, #065f46, #0f766e)'
                    : 'linear-gradient(90deg, #991b1b, #e11d48, #f59e0b)',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 900,
                  cursor: 'pointer',
                }}
              >
                {myPlayer?.ready ? '✓ 已准备（点击取消）' : '点击准备'}
              </button>
            )}
          </div>
        </div>

        {renderTopRightVoiceInvite()}
        {voiceRejoinConfirmOpen && room.voiceSession?.active && (
          <ConfirmModal
            title="加入房间语音聊天室？"
            message={`「${room.voiceSession.hostNickname}」已开启房间纯语音聊天（当前 ${room.voiceSession.participantIds.length} 人在聊），是否进入？`}
            confirmLabel="加入语音"
            cancelLabel="暂不"
            onConfirm={() => { setVoiceRejoinConfirmOpen(false); onJoinVoice(); }}
            onCancel={() => setVoiceRejoinConfirmOpen(false)}
          />
        )}
        {replayOpen && <DiceReplayModal onClose={() => setReplayOpen(false)} />}
        {profileUserId && <PlayerProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}

        {/* Friend Invite Modal (Zero Scrollbar — Top 5 Online Friends) */}
        {inviteOpen && (
          <div onClick={() => setInviteOpen(false)} style={{ position: 'absolute', inset: 0, zIndex: 40, background: 'rgba(4,7,14,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(420px, 92vw)', background: 'linear-gradient(165deg, #111827, #090d16)', border: '1.5px solid rgba(250,204,21,0.65)', borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 15.5, fontWeight: 900, color: '#fde047' }}>邀请在线好友（房号 {room.roomCode}）</span>
                <button onClick={() => setInviteOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}><X size={18} /></button>
              </div>
              {friends.filter((f) => f.status !== 'offline').slice(0, 5).length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#94a3b8', padding: '16px 0', textAlign: 'center' }}>暂无在线好友，可直接复制房号分享加入。</div>
              ) : (
                friends.filter((f) => f.status !== 'offline').slice(0, 5).map((f) => {
                  const inRm = room.players.some((p) => p.userId === f.userId);
                  const sent = invitedIds.includes(f.userId);
                  return (
                    <div key={f.userId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 10px', borderRadius: 9, background: 'rgba(15,23,42,0.86)', border: '1px solid rgba(148,163,184,0.22)' }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: '#fff' }}>{f.nickname}</span>
                      <button
                        disabled={inRm || sent || f.status === 'in_game'}
                        onClick={() => { onInviteUser(f.userId); setInvitedIds((prev) => [...prev, f.userId]); }}
                        style={{ padding: '4px 12px', borderRadius: 7, border: 'none', background: inRm || sent ? 'rgba(100,116,139,0.4)' : 'linear-gradient(135deg, #e11d48, #f59e0b)', color: '#fff', fontSize: 11.5, fontWeight: 800, cursor: inRm || sent ? 'not-allowed' : 'pointer' }}
                      >
                        {inRm ? '已在房' : sent ? '已邀请' : '邀请'}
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

  // ==================== 3. IN-GAME TABLE (STRICTLY FIXED ANCHORS, ZERO SHIFT, ZERO SCROLL) ====================
  const mySeatIdx = myPlayer?.seatIndex ?? 0;
  const opponents = room.players
    .filter((p) => p.seatIndex !== mySeatIdx)
    .sort((a, b) => ((a.seatIndex - mySeatIdx + room.players.length) % room.players.length) - ((b.seatIndex - mySeatIdx + room.players.length) % room.players.length));

  // Fixed absolute anchor coordinates for 1..5 opponents (Zero Layout Shift!)
  const getOpponentPos = (idx: number, totalOpp: number): React.CSSProperties => {
    const padX = isTablet ? 24 : 14;
    if (totalOpp === 1) return { top: isTablet ? 16 : 10, left: '50%', transform: 'translateX(-50%)' };
    if (totalOpp === 2) {
      return idx === 0
        ? { top: '42%', right: padX, transform: 'translateY(-50%)' }
        : { top: '42%', left: padX, transform: 'translateY(-50%)' };
    }
    if (totalOpp === 3) {
      if (idx === 0) return { top: '42%', right: padX, transform: 'translateY(-50%)' };
      if (idx === 1) return { top: isTablet ? 14 : 8, left: '50%', transform: 'translateX(-50%)' };
      return { top: '42%', left: padX, transform: 'translateY(-50%)' };
    }
    if (totalOpp === 4) {
      if (idx === 0) return { top: '52%', right: padX, transform: 'translateY(-50%)' };
      if (idx === 1) return { top: '20%', right: padX };
      if (idx === 2) return { top: '20%', left: padX };
      return { top: '52%', left: padX, transform: 'translateY(-50%)' };
    }
    // 5 opponents (6-player full room)
    if (idx === 0) return { top: '54%', right: padX, transform: 'translateY(-50%)' };
    if (idx === 1) return { top: '21%', right: padX };
    if (idx === 2) return { top: isTablet ? 14 : 8, left: '50%', transform: 'translateX(-50%)' };
    if (idx === 3) return { top: '21%', left: padX };
    return { top: '54%', left: padX, transform: 'translateY(-50%)' };
  };

  const renderFixedSeatCard = (p: DicePlayerPublicState, posStyle: React.CSSProperties) => {
    const isDealer = p.seatIndex === room.dealerSeat && room.phase !== 'dealer_offer';
    const isActive =
      (room.phase === 'dealer_offer' && p.seatIndex === room.dealerOfferSeat) ||
      ((room.phase === 'dealer_rolling' || room.phase === 'players_rolling') && p.seatIndex === room.activeRollSeat);
    const charMeta = CHARACTER_MAP[p.characterId] || CHARACTER_MAP.kaiji;
    const hideHand = pendingRevealUserId === p.userId && room.phase !== 'round_settlement';
    const statusText = p.finalHand && !hideHand
      ? p.finalHand.label
      : hideHand
      ? '掷骰中...'
      : isDealer
      ? `庄家 · 第${room.dealerRoundCount}/2轮`
      : p.betLocked
      ? `已下注 ${p.bet.toLocaleString()}`
      : '等待下注...';

    return (
      <div
        key={p.userId}
        style={{
          position: 'absolute',
          ...posStyle,
          zIndex: 8,
          width: isTablet ? 210 : 168,
          height: isTablet ? 76 : 62,
          borderRadius: 11,
          background: 'rgba(12, 15, 25, 0.92)',
          border: isActive ? '2px solid #facc15' : '1px solid rgba(212, 166, 74, 0.55)',
          boxShadow: isActive ? '0 0 22px rgba(250,204,21,0.58)' : '0 6px 18px rgba(0,0,0,0.6)',
          padding: isTablet ? '7px 10px' : '5px 8px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          overflow: 'visible',
        }}
      >
        {isDealer && (
          <div
            style={{
              position: 'absolute',
              top: -7,
              left: -7,
              width: 22,
              height: 22,
              borderRadius: '50%',
              background: '#dc2626',
              border: '1.5px solid #fef08a',
              color: '#fff',
              fontSize: 11,
              fontWeight: 900,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 3,
            }}
          >
            庄
          </div>
        )}
        <div
          style={{
            width: isTablet ? 48 : 38,
            height: isTablet ? 48 : 38,
            borderRadius: 8,
            border: '1.5px solid rgba(250,204,21,0.65)',
            background: '#1e293b',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <img src={charMeta.avatarUrl} alt={p.nickname} onClick={!p.isBot ? () => setProfileUserId(p.userId) : undefined} title={!p.isBot ? "点击查看玩家战绩" : undefined} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 10%', cursor: !p.isBot ? 'pointer' : undefined }} />
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <div style={{ fontSize: isTablet ? 13 : 11.5, fontWeight: 900, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {p.nickname}
          </div>
          <div style={{ fontSize: isTablet ? 12 : 10.5, fontWeight: 800, color: '#fde047', display: 'flex', alignItems: 'center', gap: 4 }}>
            <PericaIcon size={17} /> <span>{p.coins.toLocaleString()}</span>
          </div>
          <div style={{ fontSize: isTablet ? 11 : 9.5, fontWeight: 800, color: p.finalHand ? '#6ee7b7' : '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {statusText}
          </div>
        </div>
      </div>
    );
  };

  const turnSecLeft = room.turnDeadlineAt ? Math.max(0, Math.ceil((room.turnDeadlineAt - nowMs) / 1000)) : null;
  const isMyDealerOffer = room.phase === 'dealer_offer' && myPlayer?.seatIndex === room.dealerOfferSeat;
  const isMyBetting = room.phase === 'betting' && myPlayer && myPlayer.seatIndex !== room.dealerSeat;
  const bowlSize = isTablet ? 276 : 210;
  const btnSize = isTablet ? 114 : 92;

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        background: '#080b14',
        color: '#f8fafc',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {/* Underground Dormitory Backdrop */}
      <img
        src="/assets/dice/bg_dormitory.jpg"
        alt="地下宿舍"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: 'brightness(0.82) contrast(1.06)', zIndex: 1 }}
      />

      {/* Fixed Top-Left Room Info Pill */}
      <div
        style={{
          position: 'absolute',
          top: isTablet ? 14 : 10,
          left: isTablet ? 20 : 12,
          zIndex: 10,
          background: 'rgba(13, 16, 26, 0.9)',
          border: '1px solid rgba(212, 166, 74, 0.62)',
          borderRadius: 11,
          padding: isTablet ? '7px 14px' : '5px 11px',
        }}
      >
        <div style={{ fontSize: isTablet ? 13.5 : 12, fontWeight: 900, color: '#fde047' }}>
          房号 {room.roomCode} · 地下骰子
        </div>
        <div style={{ fontSize: isTablet ? 11 : 10, color: '#cbd5e1', marginTop: 1 }}>
          第 {room.roundNumber} 轮 · 第 {room.dealerRoundCount}/2 庄 · 上限 {room.maxBet.toLocaleString()}
        </div>
      </div>

      {/* Fixed Top-Right Tools Strip */}
      <div
        style={{
          position: 'absolute',
          top: isTablet ? 14 : 10,
          right: isTablet ? 20 : 12,
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 7,
        }}
      >
        {renderVoiceBar()}
        <VolumeControlButton compact={!isTablet} />
        <button
          onClick={() => setLeaveConfirmOpen(true)}
          style={{
            height: isTablet ? 36 : 30,
            padding: '0 11px',
            borderRadius: 9,
            background: 'rgba(15, 28, 34, 0.92)',
            border: '1px solid rgba(52, 211, 153, 0.5)',
            color: '#e2e8f0',
            fontSize: 12,
            fontWeight: 800,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <ArrowLeft size={14} /> 退出
        </button>
      </div>

      {/* Fixed-Anchor Opponents & Self Cards */}
      {opponents.map((opp, idx) => renderFixedSeatCard(opp, getOpponentPos(idx, opponents.length)))}
      {myPlayer && renderFixedSeatCard(myPlayer, { bottom: isTablet ? 18 : 12, left: isTablet ? 20 : 12 })}

      {/* Fixed Center 90° Top-Down Ceramic Bowl + Seamless 3D Dice Physics */}
      <div
        style={{
          position: 'absolute',
          top: '48%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: bowlSize,
          height: bowlSize,
          zIndex: 4,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <img
          src="/assets/dice/bowl_topdown.png"
          alt="俯视大碗"
          style={{ width: '100%', height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 14px 28px rgba(0,0,0,0.8))' }}
        />
        <canvas
          ref={diceCanvasRef}
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: bowlSize * 1.5,
            height: bowlSize * 1.5,
            zIndex: 6,
            pointerEvents: 'none',
          }}
        />
      </div>

      {/* Bespoke Kaiji Slanted Shimmer Result Plaque (Fixed Position, Never Overlaps Top Card!) */}
      {plaque && (
        <div
          style={{
            position: 'absolute',
            top: isTablet ? '24.5%' : '21.5%',
            left: '50%',
            transform: 'translate(-50%, -50%) skewX(-12deg)',
            zIndex: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: isTablet ? '7px 24px 7px 16px' : '5px 18px 5px 12px',
            clipPath: 'polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%)',
            background:
              plaque.tier === 'high'
                ? 'linear-gradient(90deg, rgba(28,17,7,0.96), rgba(120,53,15,0.96), rgba(28,17,7,0.96))'
                : plaque.tier === 'emerald'
                ? 'linear-gradient(90deg, rgba(4,28,22,0.96), rgba(6,95,70,0.96), rgba(4,28,22,0.96))'
                : plaque.tier === 'bad'
                ? 'linear-gradient(90deg, rgba(24,8,12,0.96), rgba(136,19,55,0.95), rgba(24,8,12,0.96))'
                : plaque.tier === 'miss'
                ? 'linear-gradient(90deg, rgba(15,23,42,0.95), rgba(51,65,85,0.94), rgba(15,23,42,0.95))'
                : 'linear-gradient(90deg, rgba(15,23,42,0.94), rgba(30,41,59,0.94), rgba(15,23,42,0.94))',
            borderTop: `2px solid ${plaque.tier === 'emerald' ? '#6ee7b7' : plaque.tier === 'bad' ? '#fb7185' : plaque.tier === 'miss' ? '#94a3b8' : '#fef08a'}`,
            borderBottom: `2px solid ${plaque.tier === 'emerald' ? '#10b981' : plaque.tier === 'bad' ? '#e11d48' : plaque.tier === 'miss' ? '#64748b' : '#f59e0b'}`,
            boxShadow: '0 8px 28px rgba(0,0,0,0.75)',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              transform: 'skewX(12deg)',
              padding: '2px 7px',
              borderRadius: 4,
              fontSize: 11,
              fontWeight: 900,
              background: plaque.tier === 'high' ? '#dc2626' : plaque.tier === 'emerald' ? '#10b981' : plaque.tier === 'bad' ? '#be123c' : '#334155',
              color: plaque.tier === 'emerald' ? '#022c22' : '#fef08a',
            }}
          >
            {plaque.stamp}
          </span>
          <span style={{ transform: 'skewX(12deg)', fontSize: isTablet ? 20 : 16, fontWeight: 900, letterSpacing: 1.5, color: plaque.tier === 'emerald' ? '#a7f3d0' : plaque.tier === 'bad' ? '#fecdd3' : '#fef08a' }}>
            {plaque.text}
          </span>
        </div>
      )}

      {/* Fixed Bottom-Center Context Control Strip (Dealer Offer / Betting Chips / Turn Status) */}
      <div
        style={{
          position: 'absolute',
          bottom: isTablet ? 18 : 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 10,
          height: isTablet ? 58 : 48,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        {isMyDealerOffer ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(13,16,26,0.94)', border: '1.5px solid #facc15', borderRadius: 13, padding: '6px 14px' }}>
            <span style={{ fontSize: 12.5, fontWeight: 900, color: '#fef08a' }}>
              轮到你坐庄（连坐 2 轮）{turnSecLeft !== null ? ` · ${turnSecLeft}s` : ''}
            </span>
            <button onClick={() => onDealerRespond(true)} style={{ padding: '7px 16px', borderRadius: 9, border: '1.5px solid #fef08a', background: 'linear-gradient(90deg, #e11d48, #f59e0b)', color: '#fff', fontSize: 13, fontWeight: 900, cursor: 'pointer' }}>
              接庄开局
            </button>
            <button onClick={() => onDealerRespond(false)} style={{ padding: '7px 14px', borderRadius: 9, border: '1px solid rgba(148,163,184,0.45)', background: 'rgba(30,41,59,0.9)', color: '#e2e8f0', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}>
              跳过不坐庄
            </button>
          </div>
        ) : isMyBetting ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: isTablet ? 7 : 4, maxWidth: isTablet ? 640 : 'calc(100vw - 295px)', background: 'rgba(13,16,26,0.94)', border: '1.5px solid rgba(212,166,74,0.7)', borderRadius: 13, padding: isTablet ? '6px 12px' : '5px 8px' }}>
            {DICE_BET_OPTIONS.filter((b) => b <= room.maxBet).map((amt) => {
              const sel = selectedBet === amt;
              const disabled = (myPlayer?.coins ?? 0) < amt;
              return (
                <button
                  key={amt}
                  disabled={disabled}
                  onClick={() => setSelectedBet(amt)}
                  style={{
                    padding: isTablet ? '7px 12px' : '4px 7px',
                    borderRadius: 99,
                    border: sel ? '2px solid #facc15' : '1px solid rgba(148,163,184,0.4)',
                    background: sel ? 'rgba(202,138,4,0.3)' : 'rgba(30,41,59,0.85)',
                    color: sel ? '#fef08a' : '#e2e8f0',
                    fontSize: isTablet ? 13 : 11.5,
                    fontWeight: 900,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.38 : 1,
                  }}
                >
                  <PericaIcon size={16} /> {amt.toLocaleString()}
                </button>
              );
            })}
            <button
              onClick={() => { soundEngine.unlock(); onPlaceBet(selectedBet); }}
              style={{
                padding: isTablet ? '8px 18px' : '6px 14px',
                borderRadius: 10,
                border: '1.5px solid #fef08a',
                background: 'linear-gradient(90deg, #e11d48, #f59e0b)',
                color: '#fff',
                fontSize: isTablet ? 14 : 12.5,
                fontWeight: 900,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {myPlayer?.betLocked ? '✓ 已确认 · 修改' : '确认下注'} {turnSecLeft !== null ? `(${turnSecLeft}s)` : ''}
            </button>
          </div>
        ) : (
          <div style={{ padding: '7px 18px', borderRadius: 11, background: 'rgba(13,16,26,0.88)', border: '1px solid rgba(212,166,74,0.45)', fontSize: 12.5, fontWeight: 800, color: '#fef08a', whiteSpace: 'nowrap' }}>
            {room.phase === 'dealer_offer'
              ? `等待「${room.players[room.dealerOfferSeat]?.nickname}」决定是否坐庄...`
              : room.phase === 'betting'
              ? `等待其余闲家确认下注${turnSecLeft !== null ? ` (${turnSecLeft}s)` : ''}...`
              : isMyRollTurn
              ? `轮到你掷骰（第 ${(myPlayer?.attemptsUsed ?? 0) + 1}/3 次）· 瞄准绿区高点，避开红区！`
              : `「${room.players[room.activeRollSeat]?.nickname}」正在掷骰...`}
          </div>
        )}
      </div>

      {/* Fixed Bottom-Right Circular Charge Dice Button with 5% Crimson Out-of-Bowl Danger Arc! */}
      <div
        style={{
          position: 'absolute',
          right: isTablet ? 28 : 16,
          bottom: isTablet ? 16 : 10,
          zIndex: 11,
          width: btnSize + 18,
          height: btnSize + 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* Outer SVG Ring: Full Track + 5% Crimson Danger Zone + Live Rotating Golden Charge Arc */}
        <svg
          width={btnSize + 18}
          height={btnSize + 18}
          viewBox="0 0 120 120"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          {/* Base Ring Track */}
          <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth="7" />
          {/* 5% (18°) Red Out-of-Bowl Danger Arc */}
          {isMyRollTurn && (
            <path
              d={describeArc(60, 60, 54, room.dangerStartDeg, room.dangerStartDeg + DICE_DANGER_SPAN_DEG)}
              fill="none"
              stroke="#ef4444"
              strokeWidth="8.5"
              strokeLinecap="butt"
            />
          )}
          {/* Short Glowing Emerald Green Lucky Boost Arc (1.5x wider for Hyoudou!) */}
          {isMyRollTurn && (
            <path
              d={describeArc(60, 60, 54, room.greenStartDeg ?? 200, (room.greenStartDeg ?? 200) + (room.greenSpanDeg ?? 7.2))}
              fill="none"
              stroke="#10b981"
              strokeWidth="9"
              strokeLinecap="butt"
            />
          )}
          {/* Live Charge Arc while holding */}
          {charging && chargeDeg > 1 && (
            <path
              d={describeArc(60, 60, 54, 0, Math.min(359, chargeDeg))}
              fill="none"
              stroke="#fde047"
              strokeWidth="6"
              strokeLinecap="round"
            />
          )}
          {/* Charge Pointer Dot */}
          {charging && (
            <circle
              cx={60 + 54 * Math.cos(((chargeDeg - 90) * Math.PI) / 180)}
              cy={60 + 54 * Math.sin(((chargeDeg - 90) * Math.PI) / 180)}
              r="5.5"
              fill="#ffffff"
              stroke="#f59e0b"
              strokeWidth="2"
            />
          )}
        </svg>

        {/* Fixed 30s Mahjong-style Roll Countdown Badge above circular button */}
        {isMyRollTurn && turnSecLeft !== null && (
          <div
            style={{
              position: 'absolute',
              top: -28,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '2px 10px',
              borderRadius: 99,
              background: turnSecLeft <= 5 ? 'rgba(190,18,60,0.95)' : turnSecLeft <= 10 ? 'rgba(180,83,9,0.95)' : 'rgba(15,23,42,0.92)',
              border: `1.5px solid ${turnSecLeft <= 5 ? '#fda4af' : '#facc15'}`,
              color: '#fef08a',
              fontSize: 12,
              fontWeight: 900,
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
            }}
          >
            ⏱ {turnSecLeft}s{myPlayer?.characterId === 'hyoudou' ? ' · 绿区×1.5' : ''}
          </div>
        )}

        {/* Sculpted Metallic Circular Dice Button */}
        <button
          disabled={!isMyRollTurn}
          onPointerDown={(e) => {
            e.preventDefault();
            soundEngine.unlock();
            startCharge();
          }}
          onPointerUp={(e) => {
            e.preventDefault();
            releaseCharge();
          }}
          onPointerCancel={() => releaseCharge()}
          onPointerLeave={() => {
            if (chargeRef.current.active) releaseCharge();
          }}
          aria-label="按住蓄力掷骰子"
          style={{
            width: btnSize - 4,
            height: btnSize - 4,
            borderRadius: '50%',
            padding: 4,
            border: 'none',
            background: 'conic-gradient(from 40deg, #fef08a, #b45309, #fde047, #78350f, #fef08a)',
            boxShadow: isMyRollTurn
              ? charging
                ? '0 0 32px rgba(250,204,21,0.9), 0 8px 22px rgba(0,0,0,0.8)'
                : '0 0 22px rgba(245,158,11,0.5), 0 8px 22px rgba(0,0,0,0.75)'
              : '0 6px 16px rgba(0,0,0,0.6)',
            cursor: isMyRollTurn ? 'pointer' : 'not-allowed',
            opacity: isMyRollTurn ? 1 : 0.42,
            transform: charging ? 'scale(0.93)' : 'scale(1)',
            transition: 'transform 0.08s ease, opacity 0.15s ease',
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
              border: '2px solid rgba(15,10,8,0.85)',
              background: 'radial-gradient(circle at 35% 24%, #fb923c 0%, #dc2626 52%, #7f1d1d 100%)',
              boxShadow: charging
                ? 'inset 0 6px 14px rgba(0,0,0,0.65)'
                : 'inset 0 3px 10px rgba(255,255,255,0.38), inset 0 -6px 14px rgba(0,0,0,0.55)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            {/* Custom 3D Rounded Die SVG Icon in Center */}
            <svg width={isTablet ? 44 : 36} height={isTablet ? 44 : 36} viewBox="0 0 48 48" fill="none">
              <rect x="8" y="8" width="32" height="32" rx="7" fill="#fef9c3" stroke="#7c2d12" strokeWidth="2.4" />
              <circle cx="17" cy="17" r="3" fill="#dc2626" />
              <circle cx="31" cy="17" r="3" fill="#18181b" />
              <circle cx="24" cy="24" r="3.4" fill="#dc2626" />
              <circle cx="17" cy="31" r="3" fill="#18181b" />
              <circle cx="31" cy="31" r="3" fill="#dc2626" />
            </svg>
            <span style={{ fontSize: isTablet ? 11.5 : 10, fontWeight: 900, color: '#fef08a', marginTop: -1 }}>
              {charging ? '松手掷出' : '按住蓄力'}
            </span>
          </div>
        </button>
      </div>

      {/* ==================== MAHJONG-GRADE V3 FULLSCREEN VFX OVERLAY ==================== */}
      {activeVfx && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 25, pointerEvents: 'none' }}>
          <canvas ref={vfxCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
          <div
            style={{
              position: 'absolute',
              left: '-6%',
              right: '-6%',
              top: '50%',
              height: isTablet ? 260 : 210,
              transform: 'translateY(-50%) rotate(-4deg)',
              background: (CHAR_VFX_THEME[activeVfx.characterId] || CHAR_VFX_THEME.kaiji).bg,
              borderTop: `3px solid ${(CHAR_VFX_THEME[activeVfx.characterId] || CHAR_VFX_THEME.kaiji).primary}`,
              borderBottom: `3px solid ${(CHAR_VFX_THEME[activeVfx.characterId] || CHAR_VFX_THEME.kaiji).secondary}`,
              boxShadow: '0 0 60px rgba(0,0,0,0.85)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <img
              src={(CHARACTER_MAP[activeVfx.characterId] || CHARACTER_MAP.kaiji).portraitUrl}
              alt=""
              style={{ position: 'absolute', left: '7%', bottom: -12, height: isTablet ? 275 : 225, objectFit: 'contain', transform: 'rotate(4deg)', filter: 'drop-shadow(0 0 22px rgba(0,0,0,0.9))' }}
            />
            <div style={{ position: 'relative', zIndex: 4, transform: 'rotate(4deg)', marginLeft: isTablet ? 110 : 85, marginBottom: activeVfx.isOhtsuki456 ? (isTablet ? 90 : 72) : 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
              <div style={{ padding: '3px 16px', borderRadius: 99, background: 'rgba(5,8,16,0.85)', border: '1.5px solid #fde047', fontSize: isTablet ? 13 : 11, fontWeight: 900, letterSpacing: 1.5, color: '#fef08a' }}>
                {activeVfx.subtitle}
              </div>
              <div
                style={{
                  fontSize: isTablet ? 52 : 40,
                  fontWeight: 900,
                  letterSpacing: 3,
                  background: activeVfx.isOhtsuki456
                    ? 'linear-gradient(180deg, #ffffff 0%, #a7f3d0 45%, #10b981 100%)'
                    : 'linear-gradient(180deg, #ffffff 0%, #fef08a 48%, #f59e0b 100%)',
                  WebkitBackgroundClip: 'text',
                  color: 'transparent',
                  filter: 'drop-shadow(0 3px 0 #1c1917) drop-shadow(0 6px 14px rgba(0,0,0,0.95))',
                }}
              >
                {activeVfx.title}
              </div>
            </div>
          </div>
          <canvas ref={skillDiceCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 6 }} />
        </div>
      )}

      {/* ==================== ROUND SETTLEMENT OVERLAY (ZERO SCROLL, MAHJONG-STYLE DUAL PANEL) ==================== */}
      {room.phase === 'round_settlement' && room.settlement && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 28,
            background: 'rgba(6, 9, 18, 0.88)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: isTablet ? 24 : 12,
          }}
        >
          <div
            style={{
              width: 'min(880px, 96vw)',
              height: isTablet ? 'min(520px, 86vh)' : 'min(340px, 90vh)',
              display: 'grid',
              gridTemplateColumns: '32% 1fr',
              gap: isTablet ? 20 : 12,
              alignItems: 'stretch',
            }}
          >
            {/* Left: Dealer Outcome Summary */}
            <div
              style={{
                borderRadius: 16,
                background: 'radial-gradient(circle at 50% 35%, rgba(250,204,21,0.18), rgba(11,15,26,0.95) 75%)',
                border: '1.5px solid rgba(250,204,21,0.6)',
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 900, color: '#fde047' }}>
                第 {room.settlement.roundNumber} 轮 · 庄家出目
              </div>
              <img
                src={(CHARACTER_MAP[room.players[room.dealerSeat]?.characterId || 'ohtsuki'] || CHARACTER_MAP.ohtsuki).portraitUrl}
                alt=""
                style={{ height: isTablet ? 220 : 140, objectFit: 'contain' }}
              />
              <div style={{ transform: 'skewX(-10deg)', background: 'linear-gradient(90deg, #991b1b, #e11d48, #f59e0b)', border: '1.5px solid #fef08a', padding: '5px 16px', borderRadius: 6 }}>
                <span style={{ display: 'inline-block', transform: 'skewX(10deg)', fontSize: isTablet ? 16 : 13, fontWeight: 900, color: '#fff' }}>
                  {room.settlement.dealerHand?.label || '无目'}
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', textAlign: 'center', lineHeight: 1.4 }}>
                {room.settlement.nextDealerHint}
              </div>
            </div>

            {/* Right: Zero-Scroll Fixed Rows Settlement Table */}
            <div
              style={{
                borderRadius: 16,
                background: 'linear-gradient(165deg, rgba(16,20,34,0.98), rgba(10,13,22,0.99))',
                border: '1.5px solid rgba(212,166,74,0.65)',
                padding: isTablet ? '16px 20px' : '10px 14px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
                overflow: 'hidden',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: isTablet ? 17 : 14, fontWeight: 900, color: '#fde047' }}>
                  本轮庄闲结算
                </span>
                <button
                  onClick={() => setReplayOpen(true)}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 7, background: 'rgba(30,41,59,0.85)', border: '1px solid rgba(250,204,21,0.45)', color: '#fef08a', fontSize: 11.5, fontWeight: 800, cursor: 'pointer' }}
                >
                  <Film size={13} /> 查看回放
                </button>
              </div>

              <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateRows: `repeat(${room.settlement.rows.length}, 1fr)`, gap: 5, overflow: 'hidden' }}>
                {room.settlement.rows.map((r) => {
                  const pl = room.players.find((x) => x.userId === r.userId);
                  const isReady = pl ? pl.isBot || pl.ready : false;
                  const attempts = r.rollHistory && r.rollHistory.length > 0
                    ? r.rollHistory
                    : r.hand
                    ? [{ dice: r.hand.dice, isOutOfBowl: r.hand.kind === 'shonben' }]
                    : [];
                  const dieSz = room.settlement!.rows.length >= 5 ? (isTablet ? 18 : 15) : (isTablet ? 21 : 17);
                  return (
                    <div
                      key={r.userId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '0 10px',
                        borderRadius: 9,
                        background: r.userId === user.id ? 'rgba(250,204,21,0.14)' : 'rgba(15,23,42,0.82)',
                        border: r.userId === user.id ? '1px solid rgba(250,204,21,0.6)' : '1px solid rgba(148,163,184,0.2)',
                        overflow: 'hidden',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '0 1 auto' }}>
                        <span style={{ fontSize: isTablet ? 12.5 : 11.5, fontWeight: 800, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: isTablet ? 120 : 88 }}>
                          {r.isDealer ? '【庄】' : ''}{r.nickname}
                        </span>
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 900,
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: isReady ? 'rgba(16,185,129,0.25)' : 'rgba(148,163,184,0.18)',
                            color: isReady ? '#6ee7b7' : '#94a3b8',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {isReady ? '已准备' : '未准备'}
                        </span>
                      </div>

                      {/* Visual Dice History for EVERY roll attempt (NO raw digits!) */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1, justifyContent: 'center', overflow: 'hidden' }}>
                        {attempts.map((att, aIdx) => (
                          <React.Fragment key={aIdx}>
                            {aIdx > 0 && <span style={{ color: '#64748b', fontSize: 11, fontWeight: 900 }}>›</span>}
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 2,
                                padding: '2px 4px',
                                borderRadius: 5,
                                background: att.isOutOfBowl ? 'rgba(225,29,72,0.22)' : att.ohtsukiSkill ? 'rgba(16,185,129,0.22)' : 'rgba(2,6,23,0.55)',
                                border: `1px solid ${att.isOutOfBowl ? 'rgba(244,63,94,0.65)' : att.ohtsukiSkill ? 'rgba(52,211,153,0.65)' : 'rgba(148,163,184,0.25)'}`,
                              }}
                              title={att.isOutOfBowl ? '出碗' : att.ohtsukiSkill ? '456骰子' : ''}
                            >
                              {att.dice.map((v, dIdx) => (
                                <MiniDieFace key={dIdx} value={v} emerald={Boolean(att.ohtsukiSkill)} foul={att.isOutOfBowl} size={dieSz} />
                              ))}
                            </div>
                          </React.Fragment>
                        ))}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <span style={{ fontSize: 10.5, color: '#94a3b8', whiteSpace: 'nowrap' }}>余 {r.coinsAfter.toLocaleString()}</span>
                        <span style={{ fontSize: isTablet ? 13.5 : 12.5, fontWeight: 900, minWidth: 64, textAlign: 'right', color: r.delta > 0 ? '#fde047' : r.delta < 0 ? '#fb7185' : '#94a3b8' }}>
                          {r.delta > 0 ? `+${r.delta.toLocaleString()}` : r.delta.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {(() => {
                const readyCount = room.players.filter((pl) => pl.isBot || pl.ready).length;
                const amReady = Boolean(myPlayer?.ready);
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
                    <button onClick={onLeaveRoom} style={{ height: isTablet ? 44 : 36, borderRadius: 10, border: '1px solid rgba(52,211,153,0.5)', background: 'rgba(15,36,38,0.9)', color: '#e2e8f0', fontSize: 13.5, fontWeight: 800, cursor: 'pointer' }}>
                      离开房间
                    </button>
                    <button
                      onClick={() => { soundEngine.unlock(); onSetReady(!amReady); }}
                      style={{
                        height: isTablet ? 44 : 36,
                        borderRadius: 10,
                        border: amReady ? '1.5px solid #34d399' : '1.5px solid #fef08a',
                        background: amReady
                          ? 'linear-gradient(90deg, #065f46, #0f766e)'
                          : 'linear-gradient(90deg, #e11d48, #ea580c, #f59e0b)',
                        color: '#fff',
                        fontSize: 13.5,
                        fontWeight: 900,
                        cursor: 'pointer',
                      }}
                    >
                      {amReady
                        ? `✓ 已准备下一局 · 等待其他人 (${readyCount}/${room.players.length})`
                        : `准备下一局 (${readyCount}/${room.players.length})`}
                    </button>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {renderTopRightVoiceInvite()}
      {voiceRejoinConfirmOpen && room.voiceSession?.active && (
        <ConfirmModal
          title="加入房间语音聊天室？"
          message={`「${room.voiceSession.hostNickname}」已开启房间纯语音聊天（当前 ${room.voiceSession.participantIds.length} 人在聊），是否进入？`}
          confirmLabel="加入语音"
          cancelLabel="暂不"
          onConfirm={() => { setVoiceRejoinConfirmOpen(false); onJoinVoice(); }}
          onCancel={() => setVoiceRejoinConfirmOpen(false)}
        />
      )}
      {leaveConfirmOpen && (
        <ConfirmModal
          title="退出地下骰子房间？"
          message="离开房间将断开当前纯语音通话，确定要返回大厅吗？"
          confirmLabel="确认离开"
          cancelLabel="继续游玩"
          danger
          onConfirm={() => { setLeaveConfirmOpen(false); onLeaveRoom(); }}
          onCancel={() => setLeaveConfirmOpen(false)}
        />
      )}
      {replayOpen && <DiceReplayModal onClose={() => setReplayOpen(false)} />}
        {profileUserId && <PlayerProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />}
    </div>
  );
};
