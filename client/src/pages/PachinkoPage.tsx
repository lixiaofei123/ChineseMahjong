import React, { useCallback, useEffect, useRef, useState } from 'react';
import { UserProfile } from '@guobiao/shared';
import { apiFetch } from '../api';
import { soundEngine } from '../audio/soundEngine';
import { ArrowLeft, CircleDot, Coins, LogOut, Sparkles } from 'lucide-react';

interface PachinkoPageProps {
  user: UserProfile;
  lowPower: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onBack: () => void;
}

type PachinkoOutcome =
  | 'nail_miss'
  | 'gate_bounce'
  | 'tier1_fail'
  | 'tier1_bonus'
  | 'tier2_fail'
  | 'tier2_win'
  | 'tier3_near_miss'
  | 'tier3_jackpot';

type IchijouMood = 'smirk' | 'laugh' | 'sweat' | 'panic';

interface TrajectoryParams {
  seed: number;
  power: number;
  entrySpread: number;
  vxJitter: number;
  restitution: number;
  tier1Spins: number;
  tier2Spins: number;
  tier3Spins: number;
}

interface ActiveBall {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: 'rail' | 'nails' | 'tier1' | 'tier2' | 'tier3' | 'done';
  railT: number;
  orbitAngle: number;
  orbitRemaining: number;
  orbitRadius: number;
  outcome: PachinkoOutcome;
  rewardBalls: number;
  params: TrajectoryParams;
  trail: { x: number; y: number }[];
  settled: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const MOOD_INFO: Record<IchijouMood, { img: string; label: string; quotes: string[] }> = {
  smirk: {
    img: '/assets/ichijou_smirk.png',
    label: '窃喜',
    quotes: [
      '呵，想突破我的钉子森林？太天真了…',
      '欢迎坠入「沼泽」，每一颗珠子都是我的利润。',
      '慢慢打吧，反正你的金币迟早归帝爱所有。',
    ],
  },
  laugh: {
    img: '/assets/ichijou_laugh.png',
    label: '狂笑',
    quotes: [
      '哈哈哈哈！又被沼泽吞掉了！快去再买弹珠吧！',
      '太惨了！连第一层都过不去，真是绝妙的乐子！',
      '桀桀桀，听听钢珠滑进败孔的声音，多动听啊！',
    ],
  },
  sweat: {
    img: '/assets/ichijou_sweat.png',
    label: '紧张',
    quotes: [
      '可恶…居然钻过守门员了？！快给我掉进败孔！',
      '怎么回事！这颗珠子的轨迹不对劲……',
      '别开玩笑了！二层转盘给我把它甩出去！！',
    ],
  },
  panic: {
    img: '/assets/ichijou_panic.png',
    label: '惊恐',
    quotes: [
      '不可能！！绝对不可能！！别进那个红孔啊——！！',
      '沼泽……我的无敌沼泽竟然被攻破了？！住手！！',
      '停下来！给我停下来啊！！这概率绝不可能！！',
    ],
  },
};

// Deterministic PRNG for nail-bounce dispersion
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Build wide staggered brass nail forest in normalized [0..1] circular coordinates
function buildNailForest(): { x: number; y: number }[] {
  const nails: { x: number; y: number }[] = [];
  const rows = [
    { y: 0.14, cols: 7, span: 0.56 },
    { y: 0.19, cols: 8, span: 0.66 },
    { y: 0.24, cols: 9, span: 0.74 },
    { y: 0.29, cols: 8, span: 0.72 },
    { y: 0.34, cols: 9, span: 0.76 },
    { y: 0.39, cols: 7, span: 0.64 },
  ];
  for (const row of rows) {
    for (let i = 0; i < row.cols; i++) {
      const t = row.cols === 1 ? 0.5 : i / (row.cols - 1);
      const x = 0.5 - row.span / 2 + t * row.span;
      // Leave a narrow central gap right at the bottom row for the gatekeeper entrance
      if (row.y >= 0.38 && Math.abs(x - 0.5) < 0.055) continue;
      nails.push({ x, y: row.y });
    }
  }
  return nails;
}

const NAILS = buildNailForest();

export const PachinkoPage: React.FC<PachinkoPageProps> = ({
  user,
  lowPower,
  onUserUpdated,
  onBack,
}) => {
  const [coins, setCoins] = useState(user.coins);
  const [balls, setBalls] = useState(0);
  const [jackpot, setJackpot] = useState(68500);
  const [power, setPower] = useState(74);
  const [autoFire, setAutoFire] = useState(false);
  const [mood, setMood] = useState<IchijouMood>('smirk');
  const [quote, setQuote] = useState(MOOD_INFO.smirk.quotes[0]);
  const [buyOpen, setBuyOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [jackpotBanner, setJackpotBanner] = useState<number | null>(null);
  const [shaking, setShaking] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballsRef = useRef<ActiveBall[]>([]);
  const sparksRef = useRef<Spark[]>([]);
  const floatsRef = useRef<FloatingText[]>([]);
  const nextBallId = useRef(1);
  const shootingRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const missStreakRef = useRef(0);
  const playfieldImgRef = useRef<HTMLImageElement | null>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const triggerMood = useCallback((nextMood: IchijouMood) => {
    setMood(nextMood);
    const list = MOOD_INFO[nextMood].quotes;
    setQuote(list[Math.floor(Math.random() * list.length)]);
  }, []);

  // Load state & playfield texture
  useEffect(() => {
    apiFetch<{ coins: number; balls: number; jackpot: number }>('/api/pachinko/state')
      .then((s) => {
        setCoins(s.coins);
        setBalls(s.balls);
        setJackpot(s.jackpot);
      })
      .catch(() => {});

    const img = new Image();
    img.src = '/assets/pachinko_bog_playfield.jpg';
    img.onload = () => {
      playfieldImgRef.current = img;
    };
  }, []);

  const fireOneBall = useCallback(async () => {
    if (shootingRef.current) return;
    if (balls < 1) {
      setAutoFire(false);
      flashToast('弹珠不足，请先兑换弹珠');
      return;
    }
    shootingRef.current = true;
    try {
      const res = await apiFetch<{
        outcome: PachinkoOutcome;
        rewardBalls: number;
        balls: number;
        coins: number;
        jackpot: number;
        trajectoryParams: TrajectoryParams;
      }>('/api/pachinko/shoot', {
        method: 'POST',
        body: JSON.stringify({ power }),
      });

      // Deduct 1 visually immediately; reward will visually sync when ball lands (also keep server truth)
      setBalls((b) => Math.max(0, b - 1));
      setJackpot(res.jackpot);
      soundEngine.playTileClick();

      const prng = mulberry32(res.trajectoryParams.seed);
      const b: ActiveBall = {
        id: nextBallId.current++,
        x: 0.12,
        y: 0.72,
        vx: 0,
        vy: 0,
        phase: 'rail',
        railT: 0,
        orbitAngle: prng() * Math.PI * 2,
        orbitRemaining: 0,
        orbitRadius: 0.085,
        outcome: res.outcome,
        rewardBalls: res.rewardBalls,
        params: res.trajectoryParams,
        trail: [],
        settled: false,
      };
      // Store server post-settlement balance for sync on completion
      (b as ActiveBall & { serverBallsAfter?: number }).serverBallsAfter = res.balls;
      ballsRef.current.push(b);
    } catch (err) {
      setAutoFire(false);
      flashToast(err instanceof Error ? err.message : '发射失败');
    } finally {
      shootingRef.current = false;
    }
  }, [balls, power]);

  // Auto-fire interval
  useEffect(() => {
    if (!autoFire) return;
    const id = window.setInterval(() => {
      fireOneBall();
    }, 380);
    return () => clearInterval(id);
  }, [autoFire, fireOneBall]);

  // Real-time 60fps Canvas Physics & Bog Playfield Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let t = 0;
    const S = 520;
    canvas.width = S;
    canvas.height = S;

    const render = () => {
      t += 0.016;
      ctx.clearRect(0, 0, S, S);

      // Circular clip for zoomed-in Bog playfield
      ctx.save();
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S * 0.465, 0, Math.PI * 2);
      ctx.clip();

      // 1. Draw high-detail Bog playfield image
      if (playfieldImgRef.current) {
        ctx.drawImage(playfieldImgRef.current, 0, 0, S, S);
      } else {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, S, S);
      }
      // Slight dark contrast veil so gleaming silver steel balls pop crisply
      ctx.fillStyle = 'rgba(8, 10, 16, 0.24)';
      ctx.fillRect(0, 0, S, S);

      // 2. Draw glowing brass nail highlights (matching physics coordinates!)
      for (const n of NAILS) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(n.x * S, n.y * S, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 3. Animated Mechanical Twin-Wing Gatekeeper at (0.5, 0.44)
      const gateOpen = 0.025 + (Math.sin(t * 5.2) * 0.5 + 0.5) * 0.032;
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = '#dc2626';
      ctx.lineWidth = 2;
      // Left wing
      ctx.beginPath();
      ctx.moveTo((0.5 - gateOpen) * S, 0.43 * S);
      ctx.lineTo((0.5 - gateOpen - 0.07) * S, 0.415 * S);
      ctx.lineTo((0.5 - gateOpen - 0.05) * S, 0.455 * S);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Right wing
      ctx.beginPath();
      ctx.moveTo((0.5 + gateOpen) * S, 0.43 * S);
      ctx.lineTo((0.5 + gateOpen + 0.07) * S, 0.415 * S);
      ctx.lineTo((0.5 + gateOpen + 0.05) * S, 0.455 * S);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 4. Animated 3-Tier Rotating Bog Roulette Plates (subtle live glowing holes)
      const tiers = [
        { y: 0.56, r: 0.088, holes: 3, speed: 1.4, color: '#38bdf8' },
        { y: 0.685, r: 0.092, holes: 4, speed: -1.8, color: '#fbbf24' },
        { y: 0.815, r: 0.098, holes: 5, speed: 2.2, color: '#ef4444' },
      ];
      tiers.forEach((tier, idx) => {
        const cx = S * 0.5;
        const cy = S * tier.y;
        ctx.save();
        ctx.strokeStyle = idx === 2 ? 'rgba(251,191,36,0.85)' : 'rgba(226,232,240,0.45)';
        ctx.lineWidth = idx === 2 ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, S * tier.r, S * tier.r * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();

        for (let h = 0; h < tier.holes; h++) {
          const ang = t * tier.speed + (h / tier.holes) * Math.PI * 2;
          const hx = cx + Math.cos(ang) * S * tier.r * 0.62;
          const hy = cy + Math.sin(ang) * S * tier.r * 0.26;
          const isWinHole = h === 0;
          ctx.beginPath();
          ctx.arc(hx, hy, isWinHole ? 5.5 : 4.2, 0, Math.PI * 2);
          ctx.fillStyle = isWinHole ? (idx === 2 ? '#ef4444' : '#22c55e') : '#09090e';
          ctx.fill();
          ctx.strokeStyle = isWinHole ? '#fef08a' : '#64748b';
          ctx.lineWidth = isWinHole ? 2 : 1;
          ctx.stroke();
        }
        ctx.restore();
      });

      // 5. Update & Render Steel Balls with Wide Dispersion Physics
      const active = ballsRef.current;
      for (let i = active.length - 1; i >= 0; i--) {
        const b = active[i];
        const entersPlate =
          b.outcome !== 'nail_miss' && b.outcome !== 'gate_bounce';

        if (b.phase === 'rail') {
          // Launch around the left circular rim up to top arc with wide entry spread
          b.railT += 0.055 + (b.params.power / 100) * 0.03;
          // Target release angle along top arc (-145deg to -35deg) so balls spread widely across the whole nail forest!
          const targetAngle = -Math.PI / 2 + b.params.entrySpread * 0.88;
          const curAngle = Math.PI * 0.85 + (targetAngle - Math.PI * 0.85) * Math.min(1, b.railT);
          b.x = 0.5 + Math.cos(curAngle) * 0.435;
          b.y = 0.5 + Math.sin(curAngle) * 0.435;

          if (b.railT >= 1) {
            b.phase = 'nails';
            // Give varied horizontal velocity so every ball scatters across different nail columns
            b.vx = (-b.params.entrySpread * 0.0045) + b.params.vxJitter * 0.0022;
            b.vy = 0.002 + Math.random() * 0.003;
          }
        } else if (b.phase === 'nails') {
          // Gravity + real brass nail collision with organic dispersion
          b.vy += 0.00042;
          b.x += b.vx;
          b.y += b.vy;

          // Keep inside circular glass boundary
          const dxC = b.x - 0.5;
          const dyC = b.y - 0.5;
          const distC = Math.hypot(dxC, dyC);
          if (distC > 0.43) {
            const nx = dxC / distC;
            const ny = dyC / distC;
            b.x = 0.5 + nx * 0.43;
            b.y = 0.5 + ny * 0.43;
            const dot = b.vx * nx + b.vy * ny;
            b.vx = (b.vx - 2 * dot * nx) * 0.65;
            b.vy = (b.vy - 2 * dot * ny) * 0.65;
          }

          // Collide with every brass nail -> scatter + golden sparks!
          for (const n of NAILS) {
            const dx = b.x - n.x;
            const dy = b.y - n.y;
            const dist = Math.hypot(dx, dy);
            const minD = 0.018;
            if (dist < minD && dist > 0.0001) {
              const nx = dx / dist;
              const ny = dy / dist;
              b.x = n.x + nx * minD;
              b.y = n.y + ny * minD;
              const dot = b.vx * nx + b.vy * ny;
              // Add slight randomized lateral kick so balls disperse widely
              const kick = (Math.random() - 0.5) * 0.0055;
              b.vx = (b.vx - 2 * dot * nx) * b.params.restitution + kick;
              b.vy = Math.max(0.001, (b.vy - 2 * dot * ny) * b.params.restitution);
              if (!lowPower) {
                for (let sp = 0; sp < 4; sp++) {
                  sparksRef.current.push({
                    x: n.x * S,
                    y: n.y * S,
                    vx: (Math.random() - 0.5) * 4,
                    vy: (Math.random() - 0.5) * 4,
                    life: 14,
                    color: '#fde047',
                  });
                }
              }
            }
          }

          // Gentle guidance ONLY in lower nail zone (y > 0.30) to honor authoritative server outcome
          if (b.y > 0.3) {
            if (entersPlate) {
              b.vx += (0.5 - b.x) * 0.0045;
            } else if (b.outcome === 'gate_bounce' && b.y < 0.42) {
              b.vx += (0.5 - b.x) * 0.0025;
            } else if (b.outcome === 'nail_miss') {
              // Spread toward left or right outer gutter naturally
              const gutterDir = b.x >= 0.5 ? 1 : -1;
              b.vx += gutterDir * 0.0008;
            }
          }

          // Gatekeeper check at y >= 0.43
          if (b.y >= 0.43 && b.y <= 0.47 && Math.abs(b.x - 0.5) < 0.09) {
            if (entersPlate) {
              b.phase = 'tier1';
              b.orbitRadius = 0.082;
              b.orbitRemaining = b.params.tier1Spins * Math.PI * 2;
              triggerMood('sweat');
              soundEngine.playAction('chi');
            } else if (b.outcome === 'gate_bounce') {
              // Dramatic bounce off the mechanical dragon-jaw gatekeeper!
              b.vy = -0.009;
              b.vx = (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.006);
              b.outcome = 'nail_miss'; // now falls to gutter
              soundEngine.playTileClick();
              for (let sp = 0; sp < 8; sp++) {
                sparksRef.current.push({
                  x: b.x * S,
                  y: b.y * S,
                  vx: (Math.random() - 0.5) * 6,
                  vy: -Math.random() * 5,
                  life: 18,
                  color: '#ef4444',
                });
              }
            }
          }

          // Fell out of playfield into side/bottom waste chute
          if (b.y > 0.92) {
            b.phase = 'done';
          }
        } else if (b.phase === 'tier1' || b.phase === 'tier2' || b.phase === 'tier3') {
          const tierY = b.phase === 'tier1' ? 0.56 : b.phase === 'tier2' ? 0.685 : 0.815;
          // Suspenseful slowdown on Tier 3!
          const angStep = b.phase === 'tier3' ? Math.max(0.045, Math.min(0.14, b.orbitRemaining * 0.035)) : 0.16;
          b.orbitAngle += angStep;
          b.orbitRemaining -= angStep;
          b.orbitRadius = Math.max(0.025, b.orbitRadius * 0.993);

          b.x = 0.5 + Math.cos(b.orbitAngle) * b.orbitRadius;
          b.y = tierY + Math.sin(b.orbitAngle) * b.orbitRadius * 0.42;

          if (b.orbitRemaining <= 0) {
            if (b.phase === 'tier1') {
              if (b.outcome === 'tier1_fail' || b.outcome === 'tier1_bonus') {
                b.phase = 'done';
              } else {
                b.phase = 'tier2';
                b.orbitRadius = 0.086;
                b.orbitRemaining = b.params.tier2Spins * Math.PI * 2;
                triggerMood('sweat');
                soundEngine.playAction('pong');
              }
            } else if (b.phase === 'tier2') {
              if (b.outcome === 'tier2_fail' || b.outcome === 'tier2_win') {
                b.phase = 'done';
              } else {
                b.phase = 'tier3';
                b.orbitRadius = 0.092;
                b.orbitRemaining = b.params.tier3Spins * Math.PI * 2;
                triggerMood('panic'); // Tier 3 suspense -> Ichijou panics!
                soundEngine.playAction('kong');
              }
            } else {
              b.phase = 'done';
            }
          }
        }

        // Record crisp silver trail
        b.trail.push({ x: b.x * S, y: b.y * S });
        if (b.trail.length > 10) b.trail.shift();

        if (b.trail.length > 1) {
          ctx.beginPath();
          ctx.moveTo(b.trail[0].x, b.trail[0].y);
          for (let ti = 1; ti < b.trail.length; ti++) {
            ctx.lineTo(b.trail[ti].x, b.trail[ti].y);
          }
          ctx.strokeStyle = b.phase === 'tier3' ? 'rgba(251,191,36,0.75)' : 'rgba(226,232,240,0.45)';
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        // Draw gleaming metallic steel ball
        const bx = b.x * S;
        const by = b.y * S;
        const g = ctx.createRadialGradient(bx - 2, by - 2, 1, bx, by, 7);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, '#cbd5e1');
        g.addColorStop(1, '#334155');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        // Settle finished ball
        if (b.phase === 'done' && !b.settled) {
          b.settled = true;
          const serverAfter = (b as ActiveBall & { serverBallsAfter?: number }).serverBallsAfter;
          if (serverAfter !== undefined) setBalls(serverAfter);

          if (b.rewardBalls > 0) {
            missStreakRef.current = 0;
            floatsRef.current.push({
              x: bx,
              y: by - 12,
              text: b.outcome === 'tier3_jackpot' ? `沼泽突破 +${b.rewardBalls}珠!!` : `+${b.rewardBalls}珠`,
              color: b.outcome === 'tier3_jackpot' ? '#fde047' : '#4ade80',
              life: 55,
            });
            if (b.outcome === 'tier3_jackpot') {
              triggerMood('panic');
              soundEngine.playHu(true);
              setJackpotBanner(b.rewardBalls);
              setShaking(true);
              setTimeout(() => setShaking(false), 600);
              setTimeout(() => setJackpotBanner(null), 3200);
            } else if (b.outcome === 'tier2_win') {
              triggerMood('sweat');
              soundEngine.playHu(false);
            } else if (b.outcome === 'tier3_near_miss') {
              triggerMood('laugh');
              soundEngine.playAction('flower');
            } else {
              soundEngine.playAction('flower');
            }
          } else {
            missStreakRef.current++;
            if (b.outcome === 'tier1_fail' || b.outcome === 'tier2_fail' || missStreakRef.current >= 4) {
              triggerMood('laugh');
              missStreakRef.current = 0;
            } else if (missStreakRef.current === 2) {
              triggerMood('smirk');
            }
          }
          active.splice(i, 1);
        }
      }

      // 6. Sparks
      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const sp = sparksRef.current[i];
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life--;
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = Math.max(0, sp.life / 18);
        ctx.fillRect(sp.x, sp.y, 3, 3);
        ctx.globalAlpha = 1;
        if (sp.life <= 0) sparksRef.current.splice(i, 1);
      }

      // 7. Floating Reward Texts
      for (let i = floatsRef.current.length - 1; i >= 0; i--) {
        const ft = floatsRef.current[i];
        ft.y -= 0.9;
        ft.life--;
        ctx.save();
        ctx.globalAlpha = Math.min(1, ft.life / 20);
        ctx.font = '900 18px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#09090e';
        ctx.lineWidth = 4;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
        if (ft.life <= 0) floatsRef.current.splice(i, 1);
      }

      ctx.restore();

      // 8. Outer Glowing Crimson-Gold Marquee Ring with Chasing Bulbs
      ctx.save();
      ctx.strokeStyle = '#b91c1c';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S * 0.478, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S * 0.492, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S * 0.464, 0, Math.PI * 2);
      ctx.stroke();

      const bulbCount = 32;
      for (let b = 0; b < bulbCount; b++) {
        const ang = (b / bulbCount) * Math.PI * 2;
        const bx = S / 2 + Math.cos(ang) * S * 0.478;
        const by = S / 2 + Math.sin(ang) * S * 0.478;
        const lit = Math.floor(t * 8 + b) % 3 === 0;
        ctx.fillStyle = lit ? '#fef08a' : '#7f1d1d';
        ctx.beginPath();
        ctx.arc(bx, by, lit ? 4.2 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [lowPower, triggerMood]);

  const handleBuy = async (count: number) => {
    try {
      const res = await apiFetch<{
        coins: number;
        balls: number;
        user: UserProfile;
      }>('/api/pachinko/buy', {
        method: 'POST',
        body: JSON.stringify({ count }),
      });
      setCoins(res.coins);
      setBalls(res.balls);
      onUserUpdated(res.user);
      setBuyOpen(false);
      flashToast(`成功兑换 ${count} 颗小弹珠！`);
    } catch (err) {
      flashToast(err instanceof Error ? err.message : '兑换失败');
    }
  };

  const handleCashoutAndLeave = async () => {
    setAutoFire(false);
    try {
      const res = await apiFetch<{
        cashedBalls: number;
        receivedCoins: number;
        coins: number;
        balls: number;
        user: UserProfile;
      }>('/api/pachinko/cashout', { method: 'POST' });
      setCoins(res.coins);
      setBalls(0);
      onUserUpdated(res.user);
      if (res.cashedBalls > 0) {
        flashToast(`已离机结算：${res.cashedBalls} 珠 × 0.9 = +${res.receivedCoins} 金币！`);
        setTimeout(() => onBack(), 1200);
      } else {
        onBack();
      }
    } catch (err) {
      flashToast(err instanceof Error ? err.message : '结算失败');
    }
  };

  const moodMeta = MOOD_INFO[mood];

  return (
    <div
      className={shaking ? 'animate-shake' : ''}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        backgroundImage: 'url(/assets/bg_bog_arena.jpg)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        display: 'flex',
        flexDirection: 'column',
        padding: '30px 14px 10px',
        gap: 8,
      }}
    >
      {/* Dark atmospheric veil */}
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(6, 7, 12, 0.58)', pointerEvents: 'none' }} />

      {/* Top Bar */}
      <div style={{ position: 'relative', zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button
          onClick={handleCashoutAndLeave}
          className="kaiji-btn-secondary"
          style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
        >
          <ArrowLeft size={15} /> 返回大厅
        </button>

        <div className="kaiji-panel" style={{ padding: '4px 18px', textAlign: 'center' }}>
          <div style={{ fontWeight: 900, fontSize: 16, color: '#fde047', letterSpacing: 2 }}>
            地下沼泽 · 柏青哥
          </div>
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>综合赔率 1.2× · 离机 0.9 折算金币</div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <div className="kaiji-panel" style={{ padding: '5px 12px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 900, color: '#fde047' }}>
            <Coins size={15} /> {coins.toLocaleString()}
          </div>
          <div className="kaiji-panel" style={{ padding: '5px 12px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 900, color: '#e2e8f0' }}>
            <CircleDot size={15} color="#38bdf8" /> {balls.toLocaleString()} 珠
          </div>
        </div>
      </div>

      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 72,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 90,
            background: 'rgba(136,19,55,0.95)',
            border: '1.5px solid #fbbf24',
            color: '#fef08a',
            padding: '7px 18px',
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          {toast}
        </div>
      )}

      {/* Main 3-Column Arena */}
      <div style={{ position: 'relative', zIndex: 10, flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        {/* LEFT: Manager Seiya Ichijou Dynamic 4-Expression Panel + Jackpot */}
        <div style={{ width: 220, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
          <div className="kaiji-panel" style={{ flex: 1, padding: 8, position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
            <div style={{ position: 'absolute', top: 6, left: 8, background: '#e11d48', color: '#fef08a', fontSize: 11, fontWeight: 900, padding: '1px 7px', zIndex: 3 }}>
              一条圣也 · {moodMeta.label}
            </div>
            <img
              src={moodMeta.img}
              alt={`一条圣也-${moodMeta.label}`}
              className="living-character"
              style={{
                height: '86%',
                maxHeight: 220,
                objectFit: 'contain',
                ['--char-glow' as string]: mood === 'panic' ? '#ef4444' : '#06b6d4',
              }}
            />
            <div
              style={{
                width: '100%',
                background: 'rgba(9,9,14,0.9)',
                borderTop: '1px solid #fbbf24',
                padding: '5px 8px',
                fontSize: 11,
                color: '#fef3c7',
                lineHeight: 1.4,
                zIndex: 3,
              }}
            >
              「{quote}」
            </div>
          </div>

          <div className="kaiji-panel" style={{ padding: '8px 10px', textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>沼泽奖池</div>
            <div style={{ fontSize: 22, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
              {jackpot.toLocaleString()} 珠
            </div>
            <div style={{ fontSize: 10, color: '#cbd5e1', marginTop: 4, textAlign: 'left', lineHeight: 1.5 }}>
              • 一层侧奖：+2 珠 · 二层银奖：+15 珠<br />
              • 三层红孔突破：<strong style={{ color: '#f87171' }}>+267 珠大奖!</strong>
            </div>
          </div>
        </div>

        {/* CENTER: Zoomed-in Circular Bog Main Playfield Canvas */}
        <div style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
          <canvas
            ref={canvasRef}
            style={{
              height: '100%',
              maxHeight: '100%',
              aspectRatio: '1 / 1',
              maxWidth: '100%',
              display: 'block',
              filter: 'drop-shadow(0 0 24px rgba(225, 29, 72, 0.45))',
            }}
          />
          {jackpotBanner !== null && (
            <div
              className="animate-stamp"
              style={{
                position: 'absolute',
                padding: '14px 28px',
                background: 'linear-gradient(135deg, #be123c, #f59e0b)',
                border: '3px solid #fef08a',
                boxShadow: '0 0 40px #e11d48',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 28, fontWeight: 900, color: '#fff' }}>沼泽突破 · 大奖!!</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: '#fef08a' }}>+{jackpotBanner} 颗钢珠</div>
            </div>
          )}
        </div>

        {/* RIGHT: Mobile Touch Controls Dock */}
        <div className="kaiji-panel" style={{ width: 200, height: '100%', padding: 12, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              onClick={() => setBuyOpen(true)}
              className="kaiji-btn-primary"
              style={{ padding: '8px 0', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
            >
              <Sparkles size={14} /> 兑换弹珠 (1:1)
            </button>
            <button
              onClick={handleCashoutAndLeave}
              className="kaiji-btn-secondary"
              style={{ padding: '7px 0', fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
            >
              <LogOut size={13} /> 结算离机 (×0.9)
            </button>
          </div>

          <div style={{ background: 'rgba(0,0,0,0.35)', padding: 10, border: '1px solid rgba(251,191,36,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
              <span style={{ color: '#cbd5e1' }}>发射力度</span>
              <span style={{ color: '#fde047', fontWeight: 900 }}>{power}%</span>
            </div>
            <input
              type="range"
              min={20}
              max={100}
              value={power}
              onChange={(e) => setPower(Number(e.target.value))}
              style={{ width: '100%', accentColor: '#e11d48' }}
            />
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, fontSize: 12, cursor: 'pointer' }}>
              <span>自动连发</span>
              <input
                type="checkbox"
                checked={autoFire}
                onChange={(e) => setAutoFire(e.target.checked)}
                style={{ transform: 'scale(1.2)', accentColor: '#22c55e' }}
              />
            </label>
          </div>

          <button
            onMouseDown={() => {
              fireOneBall();
              holdTimerRef.current = window.setInterval(() => fireOneBall(), 320);
            }}
            onMouseUp={() => {
              if (holdTimerRef.current) clearInterval(holdTimerRef.current);
            }}
            onMouseLeave={() => {
              if (holdTimerRef.current) clearInterval(holdTimerRef.current);
            }}
            onTouchStart={(e) => {
              e.preventDefault();
              fireOneBall();
              holdTimerRef.current = window.setInterval(() => fireOneBall(), 320);
            }}
            onTouchEnd={() => {
              if (holdTimerRef.current) clearInterval(holdTimerRef.current);
            }}
            className="kaiji-btn-primary"
            style={{
              padding: '18px 0',
              fontSize: 18,
              borderRadius: 6,
              boxShadow: '0 0 24px rgba(225,29,72,0.65)',
            }}
          >
            按住发射
          </button>
        </div>
      </div>

      {/* Buy Balls Modal */}
      {buyOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 85,
            background: 'rgba(0,0,0,0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div className="kaiji-panel" style={{ width: 340, padding: 20 }}>
            <h3 style={{ margin: '0 0 8px', color: '#fde047' }}>兑换小弹珠（1 金币 = 1 珠）</h3>
            <div style={{ fontSize: 12, color: '#cbd5e1', marginBottom: 14 }}>
              当前金币：{coins.toLocaleString()} · 离机结算时剩余弹珠按 0.9 折算回金币
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
              {[50, 100, 500, 1000].map((amt) => (
                <button
                  key={amt}
                  onClick={() => handleBuy(amt)}
                  className="kaiji-btn-primary"
                  style={{ padding: '10px 0', fontSize: 14 }}
                >
                  {amt} 珠（{amt}金）
                </button>
              ))}
            </div>
            <button
              onClick={() => setBuyOpen(false)}
              className="kaiji-btn-secondary"
              style={{ width: '100%', padding: '8px 0' }}
            >
              关闭
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
