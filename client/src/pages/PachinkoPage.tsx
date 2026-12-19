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
type BatchCount = 1 | 5 | 10 | 20 | 50;

interface TrajectoryParams {
  seed: number;
  power: number;
  entrySpread: number;
  vxJitter: number;
  restitution: number;
  tier1Spins: number;
  tier2Spins: number;
  tier3Spins: number;
  launchDelayMs?: number;
}

interface ActiveBall {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  scale: number;
  phase: 'nails' | 'tier1' | 'tier2' | 'tier3' | 'drop_tier' | 'spill_outer' | 'suck_hole' | 'done';
  orbitAngle: number;
  orbitRemaining: number;
  orbitRadius: number;
  dropTargetY?: number;
  dropNextPhase?: 'tier2' | 'tier3' | 'suck_hole';
  spillSide?: -1 | 1;
  outcome: PachinkoOutcome;
  rewardBalls: number;
  params: TrajectoryParams;
  trail: { x: number; y: number }[];
  settled: boolean;
  jackpotDelta: number;
  winTriggered?: boolean;
}

interface FlowBall {
  kind: 'feed' | 'payout';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  t: number;
  speed: number;
  delayMs: number;
  value: number;
  gold: boolean;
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
    label: '大笑',
    quotes: [
      '哈哈哈哈！又滚进黑洞被沼泽吞掉了！',
      '太惨了！连第一层都过不去，真是绝妙的乐子！',
      '桀桀桀，听听钢珠被黑洞吞噬的声音，多动听啊！',
    ],
  },
  sweat: {
    img: '/assets/ichijou_sweat.png',
    label: '沮丧',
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

function buildNailForest(): { x: number; y: number }[] {
  const nails: { x: number; y: number }[] = [];
  const rows = [
    { y: 0.16, cols: 7, span: 0.56 },
    { y: 0.21, cols: 8, span: 0.66 },
    { y: 0.26, cols: 9, span: 0.74 },
    { y: 0.31, cols: 8, span: 0.72 },
    { y: 0.36, cols: 9, span: 0.76 },
    { y: 0.41, cols: 7, span: 0.64 },
  ];
  for (const row of rows) {
    for (let i = 0; i < row.cols; i++) {
      const t = row.cols === 1 ? 0.5 : i / (row.cols - 1);
      const x = 0.5 - row.span / 2 + t * row.span;
      if (row.y >= 0.4 && Math.abs(x - 0.5) < 0.055) continue;
      nails.push({ x, y: row.y });
    }
  }
  return nails;
}

const NAILS = buildNailForest();
const BLACK_HOLE = { x: 0.5, y: 0.905 };


/** Non-blocking 3rd-tier hole close-up animation: ball rolls 2 full laps then drops into the hole */
const Tier3CloseUpOverlay: React.FC<{
  rewardBalls: number;
  onComplete: () => void;
}> = ({ rewardBalls, onComplete }) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const canvas = miniCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const S = 250;
    canvas.width = S;
    canvas.height = S;
    const cx = S / 2;
    const cy = S / 2;
    const DURATION_MS = 2600;
    const startTs = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const elapsed = now - startTs;
      const p = Math.min(1, elapsed / DURATION_MS);
      ctx.clearRect(0, 0, S, S);

      // Outer crimson/gold vignette
      const bg = ctx.createRadialGradient(cx, cy, 20, cx, cy, S * 0.5);
      bg.addColorStop(0, '#2a1808');
      bg.addColorStop(0.75, '#120d16');
      bg.addColorStop(1, '#050508');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, S, S);

      // Magnified 3rd-tier golden roulette dish
      const dishR = 96;
      const dishGrad = ctx.createRadialGradient(cx - 18, cy - 18, 12, cx, cy, dishR);
      dishGrad.addColorStop(0, '#78350f');
      dishGrad.addColorStop(0.65, '#b45309');
      dishGrad.addColorStop(0.92, '#fbbf24');
      dishGrad.addColorStop(1, '#451a03');
      ctx.fillStyle = dishGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, dishR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Inner metallic groove rings
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 48, 0, Math.PI * 2);
      ctx.stroke();

      // 5 rotating holes on the 3rd-tier plate (hole 0 = blazing red jackpot hole)
      const plateRot = p * Math.PI * 1.4;
      const holeRingR = 54;
      let targetHoleX = cx;
      let targetHoleY = cy;
      for (let h = 0; h < 5; h++) {
        const ang = plateRot + (h / 5) * Math.PI * 2;
        const hx = cx + Math.cos(ang) * holeRingR;
        const hy = cy + Math.sin(ang) * holeRingR;
        const isWin = h === 0;
        if (isWin) {
          targetHoleX = hx;
          targetHoleY = hy;
        }
        ctx.beginPath();
        ctx.arc(hx, hy, isWin ? 14 : 11, 0, Math.PI * 2);
        ctx.fillStyle = isWin ? '#facc15' : '#09090e';
        ctx.fill();
        ctx.strokeStyle = isWin ? '#ffffff' : '#94a3b8';
        ctx.lineWidth = isWin ? 3 : 1.8;
        ctx.stroke();
        if (isWin) {
          ctx.fillStyle = '#fef08a';
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('中', hx, hy);
        }
      }

      // Ball physics: 0..0.76 -> roll 2 full laps (4*PI) around rim, spiraling inward; 0.76..1.0 -> plunge into hole!
      let bx = cx;
      let by = cy;
      let ballScale = 1;
      const targetAngle = Math.atan2(targetHoleY - cy, targetHoleX - cx);

      if (p < 0.76) {
        const u = p / 0.76;
        // Ease-out so the ball visibly slows down as it finishes lap 2
        const eased = 1 - Math.pow(1 - u, 1.85);
        const startAngle = targetAngle - Math.PI * 4;
        const ang = startAngle + eased * Math.PI * 4;
        const rad = 84 - eased * (84 - holeRingR);
        bx = cx + Math.cos(ang) * rad;
        by = cy + Math.sin(ang) * rad;

        // Motion trail
        ctx.beginPath();
        for (let k = 0; k < 12; k++) {
          const tAng = ang - k * 0.08;
          const tRad = rad + k * 0.25;
          const tx = cx + Math.cos(tAng) * tRad;
          const ty = cy + Math.sin(tAng) * tRad;
          if (k === 0) ctx.moveTo(tx, ty);
          else ctx.lineTo(tx, ty);
        }
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.stroke();
      } else {
        const d = (p - 0.76) / 0.24;
        bx = targetHoleX;
        by = targetHoleY;
        ballScale = Math.max(0.12, 1 - d * 0.88);

        // Impact ring flash when dropping into hole
        ctx.save();
        ctx.strokeStyle = '#fde047';
        ctx.globalAlpha = Math.max(0, 1 - d);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(targetHoleX, targetHoleY, 14 + d * 42, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw gleaming metallic steel ball
      const bRad = Math.max(1.5, 11 * ballScale);
      const bGrad = ctx.createRadialGradient(bx - bRad * 0.35, by - bRad * 0.35, 1, bx, by, bRad);
      bGrad.addColorStop(0, '#ffffff');
      bGrad.addColorStop(0.45, '#e2e8f0');
      bGrad.addColorStop(1, '#334155');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(bx, by, bRad, 0, Math.PI * 2);
      ctx.fill();

      if (p < 1) {
        rafId = requestAnimationFrame(render);
      } else if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current();
      }
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      style={{
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 75,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        padding: '10px 14px',
        background: 'rgba(10, 10, 18, 0.92)',
        border: '2.5px solid #fbbf24',
        borderRadius: 14,
        boxShadow: '0 0 40px rgba(225,29,72,0.85), 0 0 18px rgba(251,191,36,0.7)',
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontWeight: 900,
          color: '#fde047',
          letterSpacing: 1.5,
        }}
      >
        {`🔥 第三层中奖红洞突破 · +${rewardBalls}珠！`}
      </div>
      <canvas
        ref={miniCanvasRef}
        style={{
          width: 220,
          height: 220,
          borderRadius: '50%',
          border: '2px solid rgba(251,191,36,0.65)',
          display: 'block',
        }}
      />
      <div style={{ fontSize: 10, color: '#cbd5e1' }}>后台钢珠持续运行中…</div>
    </div>
  );
};

export const PachinkoPage: React.FC<PachinkoPageProps> = ({
  user,
  lowPower,
  onUserUpdated,
  onBack,
}) => {
  const [coins, setCoins] = useState(user.coins);
  const [balls, setBalls] = useState(0);
  const [jackpot, setJackpot] = useState(100000);
  const [power, setPower] = useState(74);
  const [batchCount, setBatchCount] = useState<BatchCount>(1);
  const [autoFire, setAutoFire] = useState(false);
  const [mood, setMood] = useState<IchijouMood>('smirk');
  const [quote, setQuote] = useState(MOOD_INFO.smirk.quotes[0]);
  const [buyOpen, setBuyOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [jackpotBanner, setJackpotBanner] = useState<number | null>(null);
  const [tier3Closeup, setTier3Closeup] = useState<{ id: number; isJackpot: boolean; rewardBalls: number } | null>(null);
  const closeupActiveRef = useRef(false);
  const closeupCooldownUntilRef = useRef(0);
  const [shaking, setShaking] = useState(false);

  const [ballBoxPulse, setBallBoxPulse] = useState(false);
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const flowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flowBallsRef = useRef<FlowBall[]>([]);
  const entryChuteRef = useRef<HTMLDivElement | null>(null);
  const exitChuteRef = useRef<HTMLDivElement | null>(null);
  const shootBtnRef = useRef<HTMLButtonElement | null>(null);
  const ballBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballsRef = useRef<ActiveBall[]>([]);
  const sparksRef = useRef<Spark[]>([]);
  const floatsRef = useRef<FloatingText[]>([]);
  const nextBallId = useRef(1);
  const shootingRef = useRef(false);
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

  const spawnFeedStream = useCallback((count: number) => {
    const arena = arenaRef.current;
    const btn = shootBtnRef.current;
    const inlet = entryChuteRef.current;
    if (!arena || !btn || !inlet) return;
    const ar = arena.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const ir = inlet.getBoundingClientRect();
    const x0 = br.left - ar.left - 2;
    const y0 = br.top + br.height * 0.5 - ar.top;
    const x1 = ir.left + ir.width * 0.5 - ar.left;
    const y1 = ir.top + ir.height * 0.5 - ar.top;
    const visualCount = Math.min(count, 22);
    for (let i = 0; i < visualCount; i++) {
      flowBallsRef.current.push({
        kind: 'feed',
        x0,
        y0: y0 + (Math.random() - 0.5) * 10,
        x1,
        y1: y1 + (Math.random() - 0.5) * 6,
        cx: (x0 + x1) * 0.5,
        cy: Math.min(y0, y1) - 18 - Math.random() * 14,
        t: 0,
        speed: 0.062 + Math.random() * 0.015,
        delayMs: i * (count >= 20 ? 22 : 42),
        value: 0,
        gold: false,
      });
    }
  }, []);

  const spawnPayoutStream = useCallback((rewardBalls: number, isBig: boolean) => {
    if (rewardBalls <= 0) return;
    const arena = arenaRef.current;
    const outlet = exitChuteRef.current;
    const box = ballBoxRef.current;
    if (!arena || !outlet || !box) {
      setBalls((b) => b + rewardBalls);
      return;
    }
    const ar = arena.getBoundingClientRect();
    const or = outlet.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const x0 = or.left + or.width * 0.5 - ar.left;
    const y0 = or.top + or.height * 0.5 - ar.top;
    const x1 = br.right - ar.left - 6;
    const y1 = br.top + br.height * 0.5 - ar.top;

    // Represent exact rewardBalls across visual stream balls (10->10×1, 50->25×2, 200->40×5)
    const visualCount = rewardBalls <= 10 ? rewardBalls : rewardBalls <= 50 ? 25 : 40;
    const baseChunk = Math.floor(rewardBalls / visualCount);
    let rem = rewardBalls - baseChunk * visualCount;

    for (let i = 0; i < visualCount; i++) {
      const chunk = baseChunk + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      flowBallsRef.current.push({
        kind: 'payout',
        x0,
        y0: y0 + (Math.random() - 0.5) * 6,
        x1,
        y1: y1 + (Math.random() - 0.5) * 10,
        cx: (x0 + x1) * 0.5,
        cy: Math.min(y0, y1) - 20 - Math.random() * 14,
        t: 0,
        speed: 0.048 + Math.random() * 0.014,
        delayMs: i * (visualCount >= 30 ? 24 : 36),
        value: chunk,
        gold: isBig,
      });
    }
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(50, now - lastTs);
      lastTs = now;
      const canvas = flowCanvasRef.current;
      const arena = arenaRef.current;
      if (canvas && arena) {
        const w = Math.max(1, Math.round(arena.clientWidth));
        const h = Math.max(1, Math.round(arena.clientHeight));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const list = flowBallsRef.current;
          for (let i = list.length - 1; i >= 0; i--) {
            const fb = list[i];
            if (fb.delayMs > 0) {
              fb.delayMs -= dt;
              continue;
            }
            fb.t += fb.speed * (dt / 16.67);
            if (fb.t >= 1) {
              if (fb.kind === 'payout' && fb.value > 0) {
                setBalls((b) => b + fb.value);
                setBallBoxPulse(true);
                window.setTimeout(() => setBallBoxPulse(false), 180);
              }
              list.splice(i, 1);
              continue;
            }
            const u = 1 - fb.t;
            const px = u * u * fb.x0 + 2 * u * fb.t * fb.cx + fb.t * fb.t * fb.x1;
            const py = u * u * fb.y0 + 2 * u * fb.t * fb.cy + fb.t * fb.t * fb.y1;
            const r = fb.gold ? 6.2 : 5.2;
            const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, 0.6, px, py, r);
            if (fb.gold) {
              g.addColorStop(0, '#ffffff');
              g.addColorStop(0.45, '#fde047');
              g.addColorStop(1, '#b45309');
            } else {
              g.addColorStop(0, '#ffffff');
              g.addColorStop(0.45, '#cbd5e1');
              g.addColorStop(1, '#334155');
            }
            ctx.save();
            ctx.shadowColor = fb.gold ? '#f59e0b' : '#38bdf8';
            ctx.shadowBlur = fb.gold ? 10 : 6;
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const fireBatch = useCallback(async () => {
    if (shootingRef.current) return;
    if (balls < batchCount) {
      setAutoFire(false);
      flashToast(`弹珠不足 ${batchCount} 颗，请先兑换弹珠`);
      return;
    }
    shootingRef.current = true;
    try {
      const res = await apiFetch<{
        batchCount: number;
        totalRewardBalls: number;
        shots: {
          outcome: PachinkoOutcome;
          rewardBalls: number;
          jackpotDelta?: number;
          trajectoryParams: TrajectoryParams;
        }[];
        balls: number;
        coins: number;
        jackpot: number;
      }>('/api/pachinko/shoot', {
        method: 'POST',
        body: JSON.stringify({ power, batchCount }),
      });

      setBalls((b) => Math.max(0, b - batchCount));
      // Do NOT update jackpot immediately — wait until each ball finishes falling & vanishes!
      spawnFeedStream(batchCount);
      soundEngine.playPachinkoLaunch();

      res.shots.forEach((shot) => {
        const delay = (shot.trajectoryParams.launchDelayMs || 0) + 180;
        window.setTimeout(() => {
          // Spawn from TOP opening arc after feed ball enters the right-side inlet!
          const startX = 0.5 + shot.trajectoryParams.entrySpread * 0.28;
          const startY = 0.08 + Math.abs(shot.trajectoryParams.entrySpread) * 0.03;
          const b: ActiveBall = {
            id: nextBallId.current++,
            x: startX,
            y: startY,
            vx: shot.trajectoryParams.vxJitter * 0.0022 + shot.trajectoryParams.entrySpread * 0.003,
            vy: 0.003 + (shot.trajectoryParams.power / 100) * 0.004,
            scale: 1,
            phase: 'nails',
            orbitAngle: Math.random() * Math.PI * 2,
            orbitRemaining: 0,
            orbitRadius: 0.085,
            outcome: shot.outcome,
            rewardBalls: shot.rewardBalls,
            jackpotDelta: shot.jackpotDelta ?? (1 - shot.rewardBalls),
            params: shot.trajectoryParams,
            trail: [],
            settled: false,
          };
          ballsRef.current.push(b);
        }, delay);
      });
    } catch (err) {
      setAutoFire(false);
      flashToast(err instanceof Error ? err.message : '发射失败');
    } finally {
      shootingRef.current = false;
    }
  }, [balls, batchCount, power, spawnFeedStream]);

  useEffect(() => {
    if (!autoFire) return;
    const intervalMs = batchCount >= 20 ? 1800 : batchCount >= 5 ? 950 : 420;
    const id = window.setInterval(() => {
      fireBatch();
    }, intervalMs);
    return () => clearInterval(id);
  }, [autoFire, batchCount, fireBatch]);

  // Real-time 60fps Canvas Physics Loop (Top Launch + Wide Nail Dispersion + Bottom Black Hole Vortex!)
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

      ctx.save();
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S * 0.465, 0, Math.PI * 2);
      ctx.clip();

      if (playfieldImgRef.current) {
        ctx.drawImage(playfieldImgRef.current, 0, 0, S, S);
      } else {
        ctx.fillStyle = '#18181b';
        ctx.fillRect(0, 0, S, S);
      }
      ctx.fillStyle = 'rgba(8, 10, 16, 0.25)';
      ctx.fillRect(0, 0, S, S);

      // Top Golden Ball Dropper Nozzle
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.beginPath();
      ctx.ellipse(S * 0.5, S * 0.065, S * 0.22, S * 0.025, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Glowing Brass Nails
      for (const n of NAILS) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(n.x * S, n.y * S, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Mechanical Twin-Wing Gatekeeper at (0.5, 0.45)
      const gateOpen = 0.025 + (Math.sin(t * 5.2) * 0.5 + 0.5) * 0.032;
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = '#dc2626';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo((0.5 - gateOpen) * S, 0.44 * S);
      ctx.lineTo((0.5 - gateOpen - 0.07) * S, 0.425 * S);
      ctx.lineTo((0.5 - gateOpen - 0.05) * S, 0.465 * S);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo((0.5 + gateOpen) * S, 0.44 * S);
      ctx.lineTo((0.5 + gateOpen + 0.07) * S, 0.425 * S);
      ctx.lineTo((0.5 + gateOpen + 0.05) * S, 0.465 * S);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 3-Tier Rotating Bog Roulette Plates
      const tiers = [
        { y: 0.56, r: 0.086, holes: 3, speed: 1.4 },
        { y: 0.675, r: 0.09, holes: 4, speed: -1.8 },
        { y: 0.79, r: 0.095, holes: 5, speed: 2.2 },
      ];
      tiers.forEach((tier, idx) => {
        const cx = S * 0.5;
        const cy = S * tier.y;
        ctx.save();
        ctx.strokeStyle = idx === 2 ? 'rgba(251,191,36,0.85)' : 'rgba(226,232,240,0.45)';
        ctx.lineWidth = idx === 2 ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, S * tier.r, S * tier.r * 0.4, 0, 0, Math.PI * 2);
        ctx.stroke();

        for (let h = 0; h < tier.holes; h++) {
          const ang = t * tier.speed + (h / tier.holes) * Math.PI * 2;
          const hx = cx + Math.cos(ang) * S * tier.r * 0.62;
          const hy = cy + Math.sin(ang) * S * tier.r * 0.25;
          const isWinHole = h === 0;
          ctx.beginPath();
          ctx.arc(hx, hy, isWinHole ? 5.6 : 4, 0, Math.PI * 2);
          ctx.fillStyle = isWinHole ? (idx === 2 ? '#facc15' : '#22c55e') : '#09090e';
          ctx.fill();
          ctx.strokeStyle = isWinHole ? (idx === 2 ? '#ffffff' : '#fef08a') : '#64748b';
          ctx.lineWidth = isWinHole ? 2 : 1;
          ctx.stroke();
        }
        ctx.restore();
      });

      // Prominent Bottom Swirling Black Hole (黑洞) where losing balls roll & vanish!
      ctx.save();
      const bhX = BLACK_HOLE.x * S;
      const bhY = BLACK_HOLE.y * S;
      const bhGrad = ctx.createRadialGradient(bhX, bhY, 4, bhX, bhY, 34);
      bhGrad.addColorStop(0, '#000000');
      bhGrad.addColorStop(0.55, '#1e0a2e');
      bhGrad.addColorStop(0.82, 'rgba(147, 51, 234, 0.55)');
      bhGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bhGrad;
      ctx.beginPath();
      ctx.ellipse(bhX, bhY, 38, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      // Swirling accretion ring
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -t * 36;
      ctx.beginPath();
      ctx.ellipse(bhX, bhY, 26, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Update & Render Steel Balls
      const active = ballsRef.current;
      for (let i = active.length - 1; i >= 0; i--) {
        const b = active[i];
        const entersPlate = b.outcome !== 'nail_miss' && b.outcome !== 'gate_bounce';

        if (b.phase === 'nails') {
          b.vy += 0.00044;
          b.x += b.vx;
          b.y += b.vy;

          // Circular glass boundary bounce
          const dxC = b.x - 0.5;
          const dyC = b.y - 0.5;
          const distC = Math.hypot(dxC, dyC);
          if (distC > 0.435) {
            const nx = dxC / distC;
            const ny = dyC / distC;
            b.x = 0.5 + nx * 0.435;
            b.y = 0.5 + ny * 0.435;
            const dot = b.vx * nx + b.vy * ny;
            b.vx = (b.vx - 2 * dot * nx) * 0.62;
            b.vy = (b.vy - 2 * dot * ny) * 0.62;
          }

          // Collide with brass nails -> wide dispersion!
          for (const n of NAILS) {
            const dx = b.x - n.x;
            const dy = b.y - n.y;
            const dist = Math.hypot(dx, dy);
            const minD = 0.017;
            if (dist < minD && dist > 0.0001) {
              const nx = dx / dist;
              const ny = dy / dist;
              b.x = n.x + nx * minD;
              b.y = n.y + ny * minD;
              const dot = b.vx * nx + b.vy * ny;
              const kick = (Math.random() - 0.5) * 0.0062;
              b.vx = (b.vx - 2 * dot * nx) * b.params.restitution + kick;
              b.vy = Math.max(0.001, (b.vy - 2 * dot * ny) * b.params.restitution);
              if (!lowPower && sparksRef.current.length < 120) {
                for (let sp = 0; sp < 3; sp++) {
                  sparksRef.current.push({
                    x: n.x * S,
                    y: n.y * S,
                    vx: (Math.random() - 0.5) * 4,
                    vy: (Math.random() - 0.5) * 4,
                    life: 12,
                    color: '#fde047',
                  });
                }
              }
            }
          }

          if (b.y > 0.32 && b.y < 0.45) {
            if (entersPlate) {
              b.vx += (0.5 - b.x) * 0.0048;
            } else if (b.outcome === 'gate_bounce') {
              b.vx += (0.5 - b.x) * 0.0028;
            }
          }

          // Gatekeeper at y ~ 0.45
          if (b.y >= 0.435 && b.y <= 0.485 && Math.abs(b.x - 0.5) < 0.11) {
            if (entersPlate) {
              b.phase = 'tier1';
              b.orbitRadius = 0.082;
              b.orbitRemaining = b.params.tier1Spins * Math.PI * 2;
              triggerMood('sweat');
              soundEngine.playPachinkoTierDrop(1);
            } else if (b.outcome === 'gate_bounce') {
              b.vy = -0.0085;
              b.vx = (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.006);
              b.outcome = 'nail_miss';
            }
          }

          // Guarantee balls that must enter plates never slip past Plate 1 from the side
          if (entersPlate && b.y > 0.485) {
            b.phase = 'tier1';
            b.x = 0.5;
            b.y = 0.56;
            b.orbitRadius = 0.082;
            b.orbitRemaining = b.params.tier1Spins * Math.PI * 2;
            soundEngine.playPachinkoTierDrop(1);
          }

          // Non-plate balls stay outside the 3-plate stack, then roll in at the bottom toward the purple recycle drain
          if (!entersPlate) {
            if (b.y > 0.44 && b.y < 0.82 && Math.abs(b.x - 0.5) < 0.155) {
              const side = b.x < 0.5 ? -1 : 1;
              b.vx += side * 0.0048;
            }
            if (b.y >= 0.82) {
              b.vx += (BLACK_HOLE.x - b.x) * 0.0068;
              b.vy += 0.0005;
            }
            if (Math.hypot(b.x - BLACK_HOLE.x, b.y - BLACK_HOLE.y) < 0.072 || b.y > 0.90) {
              b.phase = 'suck_hole';
            }
          }
        } else if (b.phase === 'tier1' || b.phase === 'tier2' || b.phase === 'tier3') {
          const tierIdx = b.phase === 'tier1' ? 0 : b.phase === 'tier2' ? 1 : 2;
          const tier = tiers[tierIdx];
          const winAng = t * tier.speed; // live angle of hole 0 (green on tier1/2, yellow on tier3)
          const winHx = 0.5 + Math.cos(winAng) * tier.r * 0.62;
          const winHy = tier.y + Math.sin(winAng) * tier.r * 0.25;

          const passesHole =
            (b.phase === 'tier1' && (b.outcome === 'tier1_bonus' || b.outcome === 'tier2_win' || b.outcome === 'tier3_jackpot')) ||
            (b.phase === 'tier2' && (b.outcome === 'tier2_win' || b.outcome === 'tier3_jackpot')) ||
            (b.phase === 'tier3' && b.outcome === 'tier3_jackpot');

          if (b.orbitRemaining > 0) {
            const angStep = b.phase === 'tier3' ? Math.max(0.055, Math.min(0.14, b.orbitRemaining * 0.035)) : 0.16;
            b.orbitAngle += angStep;
            b.orbitRemaining -= angStep;
            b.orbitRadius = Math.max(tier.r * 0.58, b.orbitRadius * 0.994);
            b.x = 0.5 + Math.cos(b.orbitAngle) * b.orbitRadius;
            b.y = tier.y + Math.sin(b.orbitAngle) * b.orbitRadius * 0.4;
          } else if (passesHole) {
            // Steer cleanly right into the exact live rotating green/yellow winning hole!
            b.x += (winHx - b.x) * 0.34;
            b.y += (winHy - b.y) * 0.34;
            if (Math.hypot(b.x - winHx, b.y - winHy) < 0.014) {
              b.x = winHx;
              b.y = winHy;
              if (b.phase === 'tier1') {
                b.phase = 'drop_tier';
                b.dropTargetY = tiers[1].y;
                b.dropNextPhase = 'tier2';
              } else if (b.phase === 'tier2') {
                b.phase = 'drop_tier';
                b.dropTargetY = tiers[2].y;
                b.dropNextPhase = 'tier3';
              } else {
                const nowMs = Date.now();
                if (!closeupActiveRef.current && nowMs >= closeupCooldownUntilRef.current) {
                  closeupActiveRef.current = true;
                  setTier3Closeup({
                    id: nowMs,
                    isJackpot: true,
                    rewardBalls: b.rewardBalls,
                  });
                }
                b.phase = 'drop_tier';
                b.dropTargetY = BLACK_HOLE.y;
                b.dropNextPhase = 'suck_hole';
              }
            }
          } else {
            // Missed the colored hole -> spill off the outer rim of the plate, fall outside, then roll to recycle drain!
            const side: -1 | 1 = b.x < 0.5 ? -1 : 1;
            b.spillSide = side;
            b.vx = side * 0.0105;
            b.vy = 0.002;
            b.phase = 'spill_outer';
          }
        } else if (b.phase === 'drop_tier') {
          // Vertical drop directly from the green/yellow hole straight down to the next plate or purple recycle hole
          const targetY = b.dropTargetY ?? BLACK_HOLE.y;
          b.y += 0.014;
          b.x += (0.5 - b.x) * 0.12;
          if (b.y >= targetY) {
            b.y = targetY;
            const next = b.dropNextPhase || 'suck_hole';
            if (next === 'tier2') {
              b.phase = 'tier2';
              b.orbitRadius = 0.086;
              b.orbitRemaining = b.params.tier2Spins * Math.PI * 2;
              triggerMood('sweat');
              soundEngine.playPachinkoTierDrop(2);
            } else if (next === 'tier3') {
              b.phase = 'tier3';
              b.orbitRadius = 0.092;
              b.orbitRemaining = b.params.tier3Spins * Math.PI * 2;
              triggerMood('panic');
              soundEngine.playPachinkoTierDrop(3);
            } else {
              b.phase = 'suck_hole';
            }
          }
        } else if (b.phase === 'spill_outer') {
          // Roll out off the plate edge -> fall down outside the lower plates -> roll inward into bottom purple recycle hole
          const side = b.spillSide ?? (b.x < 0.5 ? -1 : 1);
          const outerTargetX = 0.5 + side * 0.22;
          if (b.y < 0.83) {
            b.vx += (outerTargetX - b.x) * 0.045;
            b.vx *= 0.86;
            b.vy += 0.00058;
          } else {
            b.vx += (BLACK_HOLE.x - b.x) * 0.012;
            b.vx *= 0.9;
            b.vy += (BLACK_HOLE.y - b.y) * 0.012;
            b.vy *= 0.9;
          }
          b.x += b.vx;
          b.y += b.vy;
          if (Math.hypot(b.x - BLACK_HOLE.x, b.y - BLACK_HOLE.y) < 0.068 || b.y > 0.91) {
            b.phase = 'suck_hole';
          }
        } else if (b.phase === 'suck_hole') {
          // Pull smoothly into bottom black hole and shrink to vanish!
          b.x += (BLACK_HOLE.x - b.x) * 0.22;
          b.y += (BLACK_HOLE.y - b.y) * 0.22;
          b.scale *= 0.84;
          if (b.scale < 0.14) {
            b.phase = 'done';
          }
        }

        // Crisp metallic trail
        b.trail.push({ x: b.x * S, y: b.y * S });
        if (b.trail.length > 8) b.trail.shift();
        if (b.trail.length > 1 && b.scale > 0.3) {
          ctx.beginPath();
          ctx.moveTo(b.trail[0].x, b.trail[0].y);
          for (let ti = 1; ti < b.trail.length; ti++) {
            ctx.lineTo(b.trail[ti].x, b.trail[ti].y);
          }
          ctx.strokeStyle = b.phase === 'tier3' ? 'rgba(251,191,36,0.75)' : 'rgba(226,232,240,0.42)';
          ctx.lineWidth = 2.6 * b.scale;
          ctx.stroke();
        }

        // Metallic silver ball
        const bx = b.x * S;
        const by = b.y * S;
        const rad = Math.max(1, 5.8 * b.scale);
        const g = ctx.createRadialGradient(bx - rad * 0.3, by - rad * 0.3, 0.5, bx, by, rad);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, '#cbd5e1');
        g.addColorStop(1, '#334155');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fill();

        if (b.phase === 'done' && !b.settled) {
          b.settled = true;
          // Update jackpot ONLY after this ball finishes falling & disappears!
          setJackpot((j) => Math.max(0, j + b.jackpotDelta));

          if (b.rewardBalls > 0) {
            missStreakRef.current = 0;
            spawnPayoutStream(b.rewardBalls, b.outcome === 'tier3_jackpot');
            floatsRef.current.push({
              x: bx,
              y: by - 12,
              text: b.outcome === 'tier3_jackpot' ? `三层突破 +${b.rewardBalls}珠!!` : `+${b.rewardBalls}珠`,
              color: b.outcome === 'tier3_jackpot' ? '#fde047' : '#4ade80',
              life: 55,
            });
            if (b.outcome === 'tier3_jackpot') {
              triggerMood('panic');
              soundEngine.playPachinkoWin(true);
              setJackpotBanner(b.rewardBalls);
              setShaking(true);
              setTimeout(() => setShaking(false), 600);
              setTimeout(() => setJackpotBanner(null), 3200);
            } else if (b.outcome === 'tier2_win') {
              triggerMood('sweat');
              soundEngine.playPachinkoWin(false);
            } else {
              soundEngine.playPachinkoWin(false);
            }
          } else {
            missStreakRef.current++;
            if (b.outcome === 'tier1_fail' || b.outcome === 'tier2_fail' || missStreakRef.current >= 5) {
              triggerMood('laugh');
              missStreakRef.current = 0;
            } else if (missStreakRef.current === 2) {
              triggerMood('smirk');
            }
          }
          active.splice(i, 1);
        }
      }

      // Sparks
      for (let i = sparksRef.current.length - 1; i >= 0; i--) {
        const sp = sparksRef.current[i];
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life--;
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = Math.max(0, sp.life / 14);
        ctx.fillRect(sp.x, sp.y, 3, 3);
        ctx.globalAlpha = 1;
        if (sp.life <= 0) sparksRef.current.splice(i, 1);
      }

      // Floating reward texts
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

      // Outer Marquee Ring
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
  }, [lowPower, triggerMood, spawnPayoutStream]);

  const handleBuy = async (count: number) => {
    try {
      const res = await apiFetch<{ coins: number; balls: number; user: UserProfile }>('/api/pachinko/buy', {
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
        padding: '30px max(18px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(18px, env(safe-area-inset-left))',
        gap: 8,
      }}
    >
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
          <div style={{ fontSize: 10, color: '#cbd5e1' }}>离机 0.9 折算金币</div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <div className="kaiji-panel" style={{ padding: '5px 12px', display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 900, color: '#fde047' }}>
            <Coins size={15} /> {coins.toLocaleString()}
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
            borderRadius: 6,
            color: '#fef08a',
            padding: '7px 18px',
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          {toast}
        </div>
      )}

      {/* Main 3-Column Arena with Ball Feed/Payout Stream Overlay */}
      <div ref={arenaRef} style={{ position: 'relative', zIndex: 10, flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <canvas
          ref={flowCanvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 35 }}
        />

        {/* LEFT: Ichijou Expression + Jackpot + Bottom-Left Current Steel Balls Tray */}
        <div style={{ width: 215, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 6 }}>
          <div className="kaiji-panel" style={{ flex: 1, minHeight: 0, padding: 6, position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
            <div style={{ position: 'absolute', top: 5, left: 7, background: '#e11d48', color: '#fef08a', fontSize: 10.5, fontWeight: 900, padding: '1px 6px', borderRadius: 4, zIndex: 3 }}>
              一条圣也 · {moodMeta.label}
            </div>
            <img
              src={moodMeta.img}
              alt={`一条圣也-${moodMeta.label}`}
              className="living-character"
              style={{
                height: '78%',
                maxHeight: 150,
                objectFit: 'contain',
                ['--char-glow' as string]: mood === 'panic' ? '#ef4444' : '#06b6d4',
              }}
            />
            <div
              style={{
                width: '100%',
                background: 'rgba(9,9,14,0.9)',
                borderTop: '1px solid #fbbf24',
                padding: '4px 7px',
                fontSize: 10.5,
                color: '#fef3c7',
                lineHeight: 1.3,
                zIndex: 3,
              }}
            >
              「{quote}」
            </div>
          </div>

          <div className="kaiji-panel" style={{ padding: '6px 9px', textAlign: 'center', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>沼泽奖池</span>
              <span style={{ fontSize: 17, fontWeight: 900, color: '#fde047', letterSpacing: 0.5 }}>
                {jackpot.toLocaleString()} 珠
              </span>
            </div>
            <div style={{ fontSize: 9.5, color: '#cbd5e1', marginTop: 3, textAlign: 'left', lineHeight: 1.4 }}>
              • 1层绿洞+10 · 2层绿洞+50 · 3层<strong style={{ color: '#facc15' }}>黄洞+200</strong><br />
              • 仅计最高层 · 紫洞回收无奖 · 每日10万
            </div>
          </div>

          {/* Bottom-Left: Current Steel Balls Receiving Tray */}
          <div
            ref={ballBoxRef}
            className="kaiji-panel"
            style={{
              padding: '8px 10px',
              flexShrink: 0,
              border: ballBoxPulse ? '2px solid #fde047' : '1.5px solid #38bdf8',
              boxShadow: ballBoxPulse ? '0 0 22px rgba(250, 204, 21, 0.85)' : '0 0 12px rgba(56, 189, 248, 0.25)',
              background: 'linear-gradient(135deg, rgba(15,23,42,0.95), rgba(8,47,73,0.85))',
              transition: 'box-shadow 0.16s ease, border-color 0.16s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <CircleDot size={18} color="#38bdf8" />
              <div style={{ fontSize: 10.5, color: '#bae6fd', fontWeight: 800 }}>当前小钢珠</div>
            </div>
            <div style={{ fontSize: 20, fontWeight: 900, color: '#fff', textShadow: '0 0 10px rgba(56,189,248,0.65)' }}>
              {balls.toLocaleString()} <span style={{ fontSize: 11, color: '#7dd3fc' }}>珠</span>
            </div>
          </div>
        </div>

        {/* CENTER: Circular Bog Playfield with Left Exit Chute (出珠口) & Right Feed Inlet (入珠口) */}
        <div style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
          <div style={{ position: 'relative', height: '100%', maxHeight: '100%', aspectRatio: '1 / 1', maxWidth: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {/* Left-Side Payout Exit Pipe welded flush to the circular Pachinko rim */}
            <div
              ref={exitChuteRef}
              title="出珠口"
              style={{
                position: 'absolute',
                left: '1%',
                bottom: '15%',
                zIndex: 18,
                width: 58,
                height: 24,
                transform: 'translateX(-48%)',
                borderRadius: '8px 3px 3px 8px',
                background: 'linear-gradient(180deg, #38bdf8 0%, #0369a1 48%, #082f49 100%)',
                border: '1.5px solid #7dd3fc',
                boxShadow: '0 0 14px rgba(56,189,248,0.6), inset 0 2px 3px rgba(255,255,255,0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10,
                fontWeight: 900,
                color: '#e0f2fe',
                letterSpacing: 1,
              }}
            >
              ◀ 出珠口
            </div>

            <canvas
              ref={canvasRef}
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
                filter: 'drop-shadow(0 0 24px rgba(225, 29, 72, 0.45))',
              }}
            />

            {/* Right-Side Feed Inlet Pipe welded flush to the circular Pachinko rim */}
            <div
              ref={entryChuteRef}
              title="入珠口"
              style={{
                position: 'absolute',
                right: '1%',
                bottom: '15%',
                zIndex: 18,
                width: 58,
                height: 24,
                transform: 'translateX(48%)',
                borderRadius: '3px 8px 8px 3px',
                background: 'linear-gradient(180deg, #fb7185 0%, #be123c 48%, #4c0519 100%)',
                border: '1.5px solid #fda4af',
                boxShadow: '0 0 14px rgba(244,63,94,0.6), inset 0 2px 3px rgba(255,255,255,0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10,
                fontWeight: 900,
                color: '#ffe4e6',
                letterSpacing: 1,
              }}
            >
              入珠口 ◀
            </div>
          </div>
          {jackpotBanner !== null && (
            <div
              className="animate-stamp"
              style={{
                position: 'absolute',
                padding: '14px 28px',
                background: 'linear-gradient(135deg, #be123c, #f59e0b)',
                border: '3px solid #fef08a',
                borderRadius: 10,
                boxShadow: '0 0 40px #e11d48',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 28, fontWeight: 900, color: '#fff' }}>沼泽突破 · 大奖!!</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: '#fef08a' }}>+{jackpotBanner} 颗钢珠</div>
            </div>
          )}
        </div>

        {/* RIGHT: Batch Selector (1/5/10/20/50) + Controls */}
        <div className="kaiji-panel" style={{ width: 215, height: '100%', padding: 10, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <button
              onClick={() => setBuyOpen(true)}
              className="kaiji-btn-primary"
              style={{ padding: '7px 0', fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
            >
              <Sparkles size={13} /> 兑换弹珠 (1:1)
            </button>
            <button
              onClick={handleCashoutAndLeave}
              className="kaiji-btn-secondary"
              style={{ padding: '6px 0', fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
            >
              <LogOut size={13} /> 结算离机 (×0.9)
            </button>
          </div>

          {/* Batch Count Selector: 1 / 5 / 10 / 20 / 50 */}
          <div style={{ background: 'rgba(0,0,0,0.35)', padding: 8, borderRadius: 6, border: '1px solid rgba(251,191,36,0.25)' }}>
            <div style={{ fontSize: 11, color: '#cbd5e1', marginBottom: 5, fontWeight: 700 }}>
              单次发射数量（顶部齐射）
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
              {([1, 5, 10, 20, 50] as BatchCount[]).map((cnt) => (
                <button
                  key={cnt}
                  onClick={() => setBatchCount(cnt)}
                  className={batchCount === cnt ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                  style={{ padding: '5px 0', fontSize: 11 }}
                >
                  {cnt}
                </button>
              ))}
            </div>
          </div>

          <div style={{ background: 'rgba(0,0,0,0.35)', padding: 8, borderRadius: 6, border: '1px solid rgba(251,191,36,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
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
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, fontSize: 11, cursor: 'pointer' }}>
              <span>自动连发</span>
              <input
                type="checkbox"
                checked={autoFire}
                onChange={(e) => setAutoFire(e.target.checked)}
                style={{ transform: 'scale(1.15)', accentColor: '#22c55e' }}
              />
            </label>
          </div>

          <button
            ref={shootBtnRef}
            onClick={fireBatch}
            className="kaiji-btn-primary"
            style={{
              padding: '14px 0',
              fontSize: 16,
              boxShadow: '0 0 24px rgba(225,29,72,0.65)',
            }}
          >
            发射 ×{batchCount} 珠
          </button>
        </div>
      </div>

      {/* Non-blocking 3rd-tier hole close-up animation (2 laps + drop into hole, 5s cooldown after finish) */}
      {tier3Closeup && (
        <Tier3CloseUpOverlay
          key={tier3Closeup.id}
          rewardBalls={tier3Closeup.rewardBalls}
          onComplete={() => {
            closeupActiveRef.current = false;
            closeupCooldownUntilRef.current = Date.now() + 5000;
            setTier3Closeup(null);
          }}
        />
      )}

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
