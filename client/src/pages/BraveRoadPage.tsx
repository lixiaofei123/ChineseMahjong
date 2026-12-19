import React, { useCallback, useEffect, useRef, useState } from 'react';
import { UserProfile } from '@guobiao/shared';
import { ArrowLeft, Coins, Play, ShieldAlert, Wind, Zap } from 'lucide-react';
import { apiFetch, ApiError } from '../api';
import { soundEngine } from '../audio/soundEngine';
import { ConfirmModal } from '../components/ConfirmModal';
import { VolumeControlButton } from '../components/VolumeControlButton';
import { useIsTablet } from '../hooks/useIsTablet';

interface BraveRoadPageProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onBack: () => void;
}

type TierKey = 'low' | 'mid' | 'high';
type GamePhase = 'menu' | 'walking' | 'stepping' | 'shocked' | 'wind_warn' | 'wind_qte' | 'falling' | 'victory';

interface TierDef {
  key: TierKey;
  name: string;
  badge: string;
  fee: number;
  prize: number;
  steps: number;
  startZone: number; // %
  endZone: number;   // %
  baseSpeed: number; // bar-widths/sec
  maxSpeed: number;
  windCount: number;
  accent: string;
  borderGlow: string;
  badgeBg: string;
}

const TIERS: TierDef[] = [
  {
    key: 'low',
    name: '初级钢梁',
    badge: '入门 · 10 倍赔率',
    fee: 50,
    prize: 500,
    steps: 10,
    startZone: 32,
    endZone: 14,
    baseSpeed: 0.72,
    maxSpeed: 1.30,
    windCount: 1,
    accent: '#34d399',
    borderGlow: 'rgba(52,211,153,0.45)',
    badgeBg: 'rgba(16,185,129,0.22)',
  },
  {
    key: 'mid',
    name: '中级钢梁',
    badge: '1.5× 距离 · 进阶',
    fee: 500,
    prize: 5000,
    steps: 15,
    startZone: 24,
    endZone: 10,
    baseSpeed: 0.88,
    maxSpeed: 1.62,
    windCount: 2,
    accent: '#38bdf8',
    borderGlow: 'rgba(56,189,248,0.5)',
    badgeBg: 'rgba(56,189,248,0.22)',
  },
  {
    key: 'high',
    name: '高级钢梁',
    badge: '2.25× 距离 · 绝境',
    fee: 2000,
    prize: 20000,
    steps: 23,
    startZone: 18,
    endZone: 7,
    baseSpeed: 1.05,
    maxSpeed: 1.98,
    windCount: 3,
    accent: '#fb7185',
    borderGlow: 'rgba(244,63,94,0.55)',
    badgeBg: 'rgba(244,63,94,0.25)',
  },
];

const STEP_PX = 160;
const STEP_DURATION_MS = 340;

function useBraveSfx() {
  const ctxRef = useRef<AudioContext | null>(null);

  const getCtx = useCallback(() => {
    const vol = soundEngine.getVolume();
    if (vol <= 0) return null;
    if (!ctxRef.current) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) ctxRef.current = new AC();
    }
    if (ctxRef.current && ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  const scale = () => Math.max(0, Math.min(1, soundEngine.getVolume() / 100));

  const playTone = useCallback((freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number) => {
    const ctx = getCtx();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    g.gain.setValueAtTime(Math.max(0.001, vol * scale()), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  }, [getCtx]);

  const playNoise = useCallback((dur: number, vol: number, filterFreq: number) => {
    const ctx = getCtx();
    if (!ctx) return;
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
    g.gain.setValueAtTime(Math.max(0.001, vol * scale()), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(ctx.destination);
    src.start();
  }, [getCtx]);

  return {
    step: () => {
      playTone(150, 0.12, 'triangle', 0.24, 88);
      playTone(540, 0.09, 'sine', 0.11, 740);
    },
    shock: () => {
      playNoise(0.45, 0.3, 1800);
      playTone(115, 0.45, 'sawtooth', 0.22, 65);
    },
    wind: () => {
      playNoise(1.05, 0.24, 480);
    },
    fall: () => {
      playTone(460, 0.85, 'sawtooth', 0.2, 55);
      playNoise(0.65, 0.18, 300);
    },
    win: () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        window.setTimeout(() => playTone(f, 0.26, 'triangle', 0.2), i * 90);
      });
    },
  };
}

function scheduleWindSteps(tier: TierDef): number[] {
  const candidates: number[] = [];
  for (let s = Math.max(2, Math.floor(tier.steps * 0.25)); s <= tier.steps - 2; s++) {
    candidates.push(s);
  }
  const chosen: number[] = [];
  while (chosen.length < tier.windCount && candidates.length > 0) {
    const idx = Math.floor(Math.random() * candidates.length);
    const val = candidates.splice(idx, 1)[0];
    if (chosen.every((c) => Math.abs(c - val) >= 3)) chosen.push(val);
  }
  return chosen;
}

export const BraveRoadPage: React.FC<BraveRoadPageProps> = ({ user, onUserUpdated, onBack }) => {
  const isTablet = useIsTablet();
  const sfx = useBraveSfx();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerElRef = useRef<HTMLDivElement | null>(null);

  const [selectedTierIdx, setSelectedTierIdx] = useState(0);
  const [tierIdx, setTierIdx] = useState(0);
  const [phase, setPhase] = useState<GamePhase>('menu');
  const [step, setStep] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [windCleared, setWindCleared] = useState(0);
  const [windHits, setWindHits] = useState(0);
  const [windIdle, setWindIdle] = useState(0);
  const [safeWidth, setSafeWidth] = useState(32);
  const [speedMult, setSpeedMult] = useState(1);
  const [btnPressed, setBtnPressed] = useState(false);
  const [toast, setToast] = useState<{ text: string; color: string } | null>(null);
  const [flash, setFlash] = useState<'none' | 'shock' | 'wind'>('none');
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [resultModal, setResultModal] = useState<{
    win: boolean;
    banner: string;
    quote: string;
    reason: string;
    deltaCoins: number;
  } | null>(null);
  const [abandonOpen, setAbandonOpen] = useState(false);

  // Preload all sprites including full walk-cycle frames
  const imagesRef = useRef<Record<string, HTMLImageElement>>({});
  useEffect(() => {
    const list: Record<string, string> = {
      bg: '/assets/brave/bg_skyline.jpg',
      stand: '/assets/brave/kaiji_stand.png',
      walkA: '/assets/brave/kaiji_walk.png',
      walkB: '/assets/brave/kaiji_walk_b.png',
      cryA: '/assets/brave/kaiji_cry.png',
      cryB: '/assets/brave/kaiji_cry_b.png',
      wind: '/assets/brave/kaiji_wind.png',
      shock: '/assets/brave/kaiji_shock.png',
      fall: '/assets/brave/kaiji_fall.png',
      win: '/assets/brave/kaiji_win.png',
    };
    const loaded: Record<string, HTMLImageElement> = {};
    Object.entries(list).forEach(([k, src]) => {
      const img = new Image();
      img.src = src;
      loaded[k] = img;
    });
    imagesRef.current = loaded;
  }, []);

  const gRef = useRef({
    sessionId: '',
    tierIdx: 0,
    phase: 'menu' as GamePhase,
    step: 0,
    mistakes: 0,
    worldX: -46,
    stepFromX: -46,
    stepToX: -46,
    stepAnimProgress: 1, // 0..1 linear stride animation (NO jumping!)
    pointer: 0.5,
    pointerDir: 1,
    safeWidth: 32,
    speed: 0.72,
    windSteps: [] as number[],
    windHits: 0,
    windIdle: 0,
    windEnteredSafe: false,
    windHitThisSweep: false,
    phaseTimer: 0,
    fallProgress: 0,
    cameraShake: 0,
    time: 0,
    windLines: Array.from({ length: 42 }, () => ({
      x: Math.random(),
      y: 0.1 + Math.random() * 0.78,
      len: 50 + Math.random() * 110,
      spd: 1.5 + Math.random() * 1.4,
    })),
    zawaTexts: Array.from({ length: 6 }, () => ({
      x: 0.12 + Math.random() * 0.76,
      y: 0.2 + Math.random() * 0.3,
      phase: Math.random() * 6,
    })),
  });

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

  const syncDerivedDifficulty = useCallback(() => {
    const g = gRef.current;
    const t = TIERS[g.tierIdx];
    const ratio = g.step / Math.max(1, t.steps - 1);
    const sw = t.startZone - (t.startZone - t.endZone) * Math.min(1, ratio);
    const spd = t.baseSpeed + (t.maxSpeed - t.baseSpeed) * Math.min(1, ratio);
    g.safeWidth = sw;
    g.speed = spd;
    setSafeWidth(sw);
    setSpeedMult(Number((spd / t.baseSpeed).toFixed(2)));
  }, []);

  const reportFailToServer = useCallback((sessionId: string) => {
    if (!sessionId) return;
    apiFetch<{ ok: boolean; user?: UserProfile }>('/api/brave/fail', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    })
      .then((res) => {
        if (res.user) onUserUpdated(res.user);
      })
      .catch(() => {});
  }, [onUserUpdated]);

  const reportCompleteToServer = useCallback((sessionId: string, t: TierDef) => {
    apiFetch<{ ok: boolean; prize: number; user?: UserProfile }>('/api/brave/complete', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    })
      .then((res) => {
        if (res.user) onUserUpdated(res.user);
        setResultModal({
          win: true,
          banner: '绝境生还 · 通关!',
          quote: '「活下来了……我真的走过这根 74 米高空的钢梁了！」',
          reason: `成功穿越 ${t.steps} 步通电钢梁并踏上终点大楼楼顶`,
          deltaCoins: t.prize,
        });
      })
      .catch((err) => {
        setResultModal({
          win: true,
          banner: '绝境生还 · 通关!',
          quote: '「活下来了……我真的走过这根钢梁了！」',
          reason: err instanceof ApiError ? err.message : '结算同步完成，请核对余额',
          deltaCoins: t.prize,
        });
      });
  }, [onUserUpdated]);

  const startGame = async (idx: number) => {
    if (starting) return;
    const t = TIERS[idx];
    if (user.coins < t.fee) {
      setErrorMsg(`金币不足！${t.name}需要 ${t.fee.toLocaleString()} 金币入场。`);
      return;
    }
    setStarting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ sessionId: string; user: UserProfile }>('/api/brave/start', {
        method: 'POST',
        body: JSON.stringify({ tier: t.key }),
      });
      if (res.user) onUserUpdated(res.user);

      const g = gRef.current;
      g.sessionId = res.sessionId;
      g.tierIdx = idx;
      g.phase = 'walking';
      g.step = 0;
      g.mistakes = 0;
      g.worldX = -46;
      g.stepFromX = -46;
      g.stepToX = -46;
      g.stepAnimProgress = 1;
      g.pointer = 0.12;
      g.pointerDir = 1;
      g.windSteps = scheduleWindSteps(t);
      g.windHits = 0;
      g.windIdle = 0;
      g.windEnteredSafe = false;
      g.windHitThisSweep = false;
      g.fallProgress = 0;

      setTierIdx(idx);
      setSelectedTierIdx(idx);
      setStep(0);
      setMistakes(0);
      setWindCleared(0);
      setWindHits(0);
      setWindIdle(0);
      setResultModal(null);
      setPhase('walking');
      syncDerivedDifficulty();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : '开启挑战失败，请稍后重试');
    } finally {
      setStarting(false);
    }
  };

  const triggerWindFall = useCallback((toastMsg: string, reasonText: string) => {
    const g = gRef.current;
    const t = TIERS[g.tierIdx];
    const sid = g.sessionId;
    g.sessionId = '';
    g.phase = 'falling';
    g.fallProgress = 0;
    g.cameraShake = 16;
    setPhase('falling');
    sfx.fall();
    triggerFlash('wind', 650);
    showToast(toastMsg, '#f43f5e', 1300);
    reportFailToServer(sid);
    window.setTimeout(() => {
      setResultModal({
        win: false,
        banner: '狂风掀落 · 挑战失败',
        quote: '「不……抓不住了！这阵风太猛了——！！」',
        reason: reasonText,
        deltaCoins: -t.fee,
      });
    }, 1150);
  }, [reportFailToServer, sfx, showToast, triggerFlash]);

  const registerWindIdle = useCallback(() => {
    const g = gRef.current;
    g.windIdle += 1;
    setWindIdle(g.windIdle);
    g.cameraShake = 10;
    sfx.wind();
    triggerFlash('wind', 360);
    if (g.windIdle >= 3) {
      triggerWindFall(
        '连续放空 3 次！被强风吹落！',
        '高空强风突袭中连续 3 次放空未点击，重心彻底失控坠落'
      );
    } else {
      showToast(`⚠ 放空 ${g.windIdle}/3！第 3 次将被吹落！`, '#fda4af', 750);
    }
  }, [sfx, showToast, triggerFlash, triggerWindFall]);

  const isPointerInSafe = () => {
    const g = gRef.current;
    const inWind = g.phase === 'wind_qte';
    const effZone = inWind ? Math.max(12, g.safeWidth * 1.05) : g.safeWidth;
    return Math.abs(g.pointer - 0.5) <= effZone / 200;
  };

  const handleAction = useCallback(() => {
    const g = gRef.current;
    const t = TIERS[g.tierIdx];

    if (g.phase === 'walking') {
      if (isPointerInSafe()) {
        sfx.step();
        g.step += 1;
        g.stepFromX = g.worldX;
        g.stepAnimProgress = 0;
        setStep(g.step);

        if (g.step >= t.steps) {
          g.stepToX = t.steps * STEP_PX + 54;
          const sid = g.sessionId;
          g.sessionId = '';
          g.phase = 'victory';
          setPhase('victory');
          sfx.win();
          showToast(`通关成功！+${t.prize.toLocaleString()} 金币`, '#facc15', 1400);
          window.setTimeout(() => reportCompleteToServer(sid, t), 950);
        } else {
          g.stepToX = g.step * STEP_PX;
          g.phase = 'stepping';
          g.phaseTimer = STEP_DURATION_MS;
          setPhase('stepping');
          syncDerivedDifficulty();
          if (g.step / t.steps >= 0.75) {
            showToast('咬牙挺住！终点大楼就在前方！', '#fde047', 650);
          } else {
            showToast(`稳步迈出第 ${g.step} 步`, '#6ee7b7', 460);
          }
        }
      } else {
        g.mistakes += 1;
        setMistakes(g.mistakes);
        g.cameraShake = 14;
        sfx.shock();
        triggerFlash('shock', 520);

        if (g.mistakes >= 3) {
          const sid = g.sessionId;
          g.sessionId = '';
          g.phase = 'falling';
          g.fallProgress = 0;
          setPhase('falling');
          sfx.fall();
          showToast('第 3 次失误！失足坠落！', '#f43f5e', 1200);
          reportFailToServer(sid);
          window.setTimeout(() => {
            setResultModal({
              win: false,
              banner: '失足坠落 · 挑战失败',
              quote: '「可恶……脚底打滑了……我还没有输——！！」',
              reason: '累计 3 次触电失误，失去平衡从 74 米高空钢梁坠落',
              deltaCoins: -t.fee,
            });
          }, 1150);
        } else {
          g.phase = 'shocked';
          g.phaseTimer = 900;
          setPhase('shocked');
          showToast(`⚡ 高压触电！（失误 ${g.mistakes}/3）`, '#38bdf8', 850);
        }
      }
    } else if (g.phase === 'wind_qte') {
      if (isPointerInSafe()) {
        if (g.windHitThisSweep) return;
        sfx.step();
        g.windHits += 1;
        g.windIdle = 0;
        g.windHitThisSweep = true;
        g.cameraShake = 5;
        setWindHits(g.windHits);
        setWindIdle(0);

        if (g.windHits >= 3) {
          g.phase = 'walking';
          g.windHits = 0;
          g.windIdle = 0;
          setWindHits(0);
          setWindIdle(0);
          setWindCleared((c) => c + 1);
          setPhase('walking');
          showToast('连续 3 次稳住！强风平息！', '#6ee7b7', 950);
        } else {
          showToast(`稳住 ${g.windHits}/3！放空计数已清零！`, '#fef08a', 620);
        }
      } else {
        triggerWindFall(
          '强风中点错位置！瞬间被吹落！',
          '高空强风中点击偏离安全区，瞬间失去重心被吹下钢梁'
        );
      }
    }
  }, [reportCompleteToServer, reportFailToServer, sfx, showToast, syncDerivedDifficulty, triggerFlash, triggerWindFall]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        if (gRef.current.phase === 'walking' || gRef.current.phase === 'wind_qte') {
          handleAction();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAction]);

  // Main Canvas Animation Loop — Smooth grounded walking stride, zero hopping!
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const easeInOutQuad = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const g = gRef.current;
      const t = TIERS[g.tierIdx];
      g.time += dt;

      // Advance grounded step stride smoothly over STEP_DURATION_MS
      if (g.stepAnimProgress < 1) {
        g.stepAnimProgress = Math.min(1, g.stepAnimProgress + (dt * 1000) / STEP_DURATION_MS);
        const eased = easeInOutQuad(g.stepAnimProgress);
        g.worldX = g.stepFromX + (g.stepToX - g.stepFromX) * eased;
      }

      if (g.phase === 'walking' || g.phase === 'wind_qte') {
        const mult = g.phase === 'wind_qte' ? 1.2 : 1.0;
        g.pointer += g.pointerDir * g.speed * mult * dt;
        if (g.pointer >= 1) {
          g.pointer = 1;
          g.pointerDir = -1;
        } else if (g.pointer <= 0) {
          g.pointer = 0;
          g.pointerDir = 1;
        }
        if (pointerElRef.current) {
          pointerElRef.current.style.left = `${g.pointer * 100}%`;
        }
      }

      if (g.phase === 'stepping') {
        g.phaseTimer -= dt * 1000;
        if (g.phaseTimer <= 0) {
          const wIdx = g.windSteps.indexOf(g.step);
          if (wIdx !== -1) {
            g.windSteps.splice(wIdx, 1);
            g.phase = 'wind_warn';
            g.phaseTimer = 1000;
            g.windHits = 0;
            g.windIdle = 0;
            g.windEnteredSafe = false;
            g.windHitThisSweep = false;
            setWindHits(0);
            setWindIdle(0);
            setPhase('wind_warn');
            sfx.wind();
            triggerFlash('wind', 520);
          } else {
            g.phase = 'walking';
            setPhase('walking');
          }
        }
      } else if (g.phase === 'shocked') {
        g.phaseTimer -= dt * 1000;
        if (g.phaseTimer <= 0) {
          g.phase = 'walking';
          setPhase('walking');
        }
      } else if (g.phase === 'wind_warn') {
        g.phaseTimer -= dt * 1000;
        if (g.phaseTimer <= 0) {
          g.phase = 'wind_qte';
          g.pointer = 0.02;
          g.pointerDir = 1;
          g.windEnteredSafe = false;
          g.windHitThisSweep = false;
          setPhase('wind_qte');
        }
      } else if (g.phase === 'wind_qte') {
        const inSafe = isPointerInSafe();
        if (inSafe) {
          g.windEnteredSafe = true;
        } else if (g.windEnteredSafe) {
          g.windEnteredSafe = false;
          if (g.windHitThisSweep) {
            g.windHitThisSweep = false;
          } else {
            registerWindIdle();
          }
        }
      } else if (g.phase === 'falling') {
        g.fallProgress = Math.min(1, g.fallProgress + dt * 1.18);
      }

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

          if (g.cameraShake > 0.2) {
            ctx.translate((Math.random() - 0.5) * g.cameraShake, (Math.random() - 0.5) * g.cameraShake);
            g.cameraShake *= 0.87;
          }

          // 1. Parallax 74m Night Skyline
          const bgImg = imagesRef.current.bg;
          if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
            const bgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
            const drawH = ch;
            const drawW = Math.max(cw, drawH * bgAspect);
            const scrollX = (((g.worldX * 0.16) % drawW) + drawW) % drawW;
            ctx.drawImage(bgImg, -scrollX, 0, drawW, drawH);
            ctx.drawImage(bgImg, drawW - scrollX - 1, 0, drawW, drawH);
            ctx.fillStyle = 'rgba(5, 9, 20, 0.24)';
            ctx.fillRect(0, 0, cw, ch);
          } else {
            const sky = ctx.createLinearGradient(0, 0, 0, ch);
            sky.addColorStop(0, '#040711');
            sky.addColorStop(1, '#0e172a');
            ctx.fillStyle = sky;
            ctx.fillRect(0, 0, cw, ch);
          }

          const centerX = cw * 0.5;
          const beamY = ch * 0.64;
          const totalLen = t.steps * STEP_PX;
          const toScreenX = (wx: number) => centerX + (wx - g.worldX);

          const beamStartX = toScreenX(0);
          const beamEndX = toScreenX(totalLen);

          // 2. Horizontal Electrified I-Beam
          const visStart = Math.max(-40, beamStartX);
          const visEnd = Math.min(cw + 40, beamEndX);
          if (visEnd > visStart) {
            const beamH = isTablet ? 24 : 18;
            ctx.fillStyle = '#94a3b8';
            ctx.fillRect(visStart, beamY - 2, visEnd - visStart, 5);
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(visStart, beamY + 3, visEnd - visStart, beamH - 8);
            ctx.fillStyle = '#64748b';
            ctx.fillRect(visStart, beamY + beamH - 5, visEnd - visStart, 5);

            for (let s = 0; s <= t.steps; s++) {
              const sx = toScreenX(s * STEP_PX);
              if (sx < -20 || sx > cw + 20) continue;
              ctx.fillStyle = s <= g.step ? '#facc15' : 'rgba(148, 163, 184, 0.45)';
              ctx.fillRect(sx - 2, beamY + 6, 4, 6);
              const midX = sx + STEP_PX * 0.5;
              if (s < t.steps && midX >= -20 && midX <= cw + 20) {
                ctx.fillStyle = 'rgba(100, 116, 139, 0.55)';
                ctx.beginPath();
                ctx.arc(midX, beamY + beamH * 0.5, 2.2, 0, Math.PI * 2);
                ctx.fill();
              }
            }

            ctx.save();
            ctx.strokeStyle = g.phase === 'shocked' ? '#fef08a' : 'rgba(56, 189, 248, 0.9)';
            ctx.lineWidth = g.phase === 'shocked' ? 3.5 : 2;
            ctx.shadowColor = '#38bdf8';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(visStart, beamY - 2);
            ctx.lineTo(visEnd, beamY - 2);
            ctx.stroke();

            for (let k = 0; k < 2; k++) {
              const sparkWorld = (g.time * (190 + k * 70) + k * 420) % Math.max(200, totalLen);
              const sx = toScreenX(sparkWorld);
              if (sx > -30 && sx < cw + 30) {
                ctx.strokeStyle = k === 0 ? '#fde047' : '#7dd3fc';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(sx, beamY - 2);
                ctx.lineTo(sx + 9, beamY - 11);
                ctx.lineTo(sx + 18, beamY - 3);
                ctx.lineTo(sx + 27, beamY - 9);
                ctx.stroke();
              }
            }
            ctx.restore();
          }

          // 3. Left Start Building Rooftop
          if (beamStartX > -20) {
            const bRight = beamStartX + 4;
            ctx.fillStyle = '#111827';
            ctx.fillRect(0, beamY - 4, bRight, ch - beamY + 20);
            ctx.fillStyle = '#334155';
            ctx.fillRect(0, beamY - 10, bRight + 4, 10);
            ctx.fillStyle = '#facc15';
            ctx.fillRect(bRight - 18, beamY - 10, 18, 6);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(bRight, beamY - 10);
            ctx.lineTo(bRight, ch);
            ctx.stroke();

            ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
            for (let wy = beamY + 18; wy < ch; wy += 36) {
              for (let wx = bRight - 56; wx > -40; wx -= 56) {
                ctx.fillRect(wx, wy, 36, 18);
              }
            }
            ctx.fillStyle = '#94a3b8';
            ctx.font = '800 12px sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText('起点楼顶 · 74m', bRight - 14, beamY - 20);
            ctx.textAlign = 'left';
          }

          // 4. Right Destination Building Rooftop
          if (beamEndX < cw + 20) {
            const bLeft = beamEndX - 4;
            const bW = Math.max(260, cw - bLeft + 40);
            ctx.fillStyle = '#111827';
            ctx.fillRect(bLeft, beamY - 140, bW, ch - beamY + 160);
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(bLeft, beamY - 140, bW, ch - beamY + 160);

            ctx.fillStyle = '#475569';
            ctx.fillRect(bLeft - 4, beamY - 10, bW, 10);
            ctx.fillStyle = '#10b981';
            ctx.fillRect(bLeft - 2, beamY - 10, 22, 6);

            const doorX = bLeft + 46;
            const doorW = 54;
            const doorH = 92;
            ctx.save();
            ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
            ctx.shadowColor = '#facc15';
            ctx.shadowBlur = 24;
            ctx.fillRect(doorX, beamY - doorH - 10, doorW, doorH);
            ctx.restore();
            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = 2;
            ctx.strokeRect(doorX, beamY - doorH - 10, doorW, doorH);

            ctx.fillStyle = '#fef08a';
            ctx.font = '900 13px sans-serif';
            ctx.fillText('终点大楼 · 安全区', bLeft + 16, beamY - doorH - 22);
          }

          // 5. Tension "沙沙..."
          const progress = g.step / t.steps;
          if (progress >= 0.35 || g.mistakes >= 1 || g.phase === 'wind_qte') {
            ctx.save();
            ctx.font = 'italic 900 18px sans-serif';
            g.zawaTexts.forEach((z) => {
              const a = 0.14 + 0.18 * Math.sin(g.time * 3 + z.phase);
              ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
              ctx.fillText('沙沙…', z.x * cw + Math.sin(g.time * 1.4 + z.phase) * 8, z.y * ch);
            });
            ctx.restore();
          }

          // 6. Chibi Kaiji — Smooth Grounded Walk Cycle (Stand -> Stride Left/Right -> Stand, NO Hopping!)
          const isCrying = progress >= 0.65 || g.mistakes >= 2;
          const inWind = g.phase === 'wind_warn' || g.phase === 'wind_qte';
          const isShocked = g.phase === 'shocked';
          const isFalling = g.phase === 'falling';
          const isVictory = g.phase === 'victory';
          const isMidStride = g.stepAnimProgress > 0.12 && g.stepAnimProgress < 0.86;
          const isOddStep = g.step % 2 === 1;

          const showSkeleton = isShocked && Math.floor(g.time * 22) % 2 === 0;
          let spriteKey = 'stand';
          if (isVictory) {
            spriteKey = 'win';
          } else if (isFalling) {
            spriteKey = 'fall';
          } else if (showSkeleton) {
            spriteKey = 'shock';
          } else if (inWind) {
            spriteKey = 'wind';
          } else if (isMidStride) {
            if (isCrying) spriteKey = isOddStep ? 'cryA' : 'cryB';
            else spriteKey = isOddStep ? 'walkA' : 'walkB';
          } else {
            spriteKey = isCrying ? 'cryA' : 'stand';
          }

          const spriteImg = imagesRef.current[spriteKey];
          const spriteH = isTablet ? 196 : 146;
          const spriteW = spriteImg && spriteImg.naturalHeight > 0
            ? spriteH * (spriteImg.naturalWidth / spriteImg.naturalHeight)
            : spriteH;

          // Subtle natural walking lean & balance sway (feet stay planted on beam!)
          let sway = Math.sin(g.time * (isCrying ? 4.4 : 2.3)) * (isCrying ? 0.055 : 0.024);
          if (isMidStride) {
            sway = 0.06 * Math.sin(g.stepAnimProgress * Math.PI); // slight forward lean when stepping
          }
          if (inWind) {
            sway = Math.sin(g.time * 11) * (0.14 + g.windIdle * 0.11) - (0.06 + g.windIdle * 0.08);
          }
          if (isShocked) sway = Math.sin(g.time * 42) * 0.14;

          // Grounded subtle weight shift (±2.5px max during stride, ZERO jumping!)
          let yOff = isMidStride ? -Math.sin(g.stepAnimProgress * Math.PI) * 2.5 : 0;
          if (isShocked) yOff = 5;
          if (isFalling) {
            yOff = g.fallProgress * 280;
            sway = -g.fallProgress * 2.2;
          }

          ctx.save();
          ctx.translate(centerX, beamY - 2 + yOff);

          if (!isFalling) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
            ctx.beginPath();
            ctx.ellipse(0, 2, isTablet ? 34 : 26, 6, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.rotate(sway);

          if (spriteImg && spriteImg.complete && spriteImg.naturalWidth > 0) {
            ctx.save();
            if (isShocked && !showSkeleton) {
              ctx.filter = 'brightness(1.55) contrast(1.35) drop-shadow(0 0 12px #38bdf8)';
            } else if (inWind) {
              ctx.filter = 'drop-shadow(0 0 10px rgba(244,63,94,0.7))';
            } else if (isVictory) {
              ctx.filter = 'drop-shadow(0 0 14px rgba(250,204,21,0.85))';
            } else {
              ctx.filter = 'drop-shadow(0 4px 10px rgba(0,0,0,0.65))';
            }
            ctx.drawImage(spriteImg, -spriteW / 2, -spriteH + 6, spriteW, spriteH);
            ctx.restore();
          }

          ctx.restore();

          // 7. Strong Wind Streaks
          if (inWind) {
            ctx.save();
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
            ctx.lineWidth = 2.2;
            g.windLines.forEach((wl) => {
              wl.x -= dt * wl.spd;
              wl.y += dt * wl.spd * 0.1;
              if (wl.x < -0.2) {
                wl.x = 1.15;
                wl.y = 0.1 + Math.random() * 0.78;
              }
              const x1 = wl.x * cw;
              const y1 = wl.y * ch;
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x1 + wl.len, y1 - wl.len * 0.09);
              ctx.stroke();
            });
            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [isTablet, registerWindIdle, sfx, triggerFlash]);

  const currentTier = TIERS[tierIdx];
  const selectedTier = TIERS[selectedTierIdx];
  const progressPct = Math.round((step / currentTier.steps) * 100);
  const inWind = phase === 'wind_warn' || phase === 'wind_qte';
  const effectiveZone = inWind ? Math.max(12, safeWidth * 1.05) : safeWidth;
  const canClickAction = phase === 'walking' || phase === 'wind_qte';

  const handleBackClick = () => {
    if (phase === 'menu' || phase === 'victory' || phase === 'falling') {
      onBack();
      return;
    }
    setAbandonOpen(true);
  };

  const confirmAbandon = () => {
    setAbandonOpen(false);
    const sid = gRef.current.sessionId;
    gRef.current.sessionId = '';
    gRef.current.phase = 'menu';
    setPhase('menu');
    reportFailToServer(sid);
    onBack();
  };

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
      {/* 2D Side-Scrolling Game Canvas */}
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', zIndex: 1 }}
      />

      {/* Screen Flash Overlay */}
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

      {/* ==================== IN-GAME HUD ==================== */}
      {phase !== 'menu' && (
        <>
          <div
            style={{
              position: 'relative',
              zIndex: 6,
              padding: isTablet ? '14px 24px 8px' : '10px 14px 6px',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 10,
              background: 'linear-gradient(180deg, rgba(5,8,16,0.9) 0%, rgba(5,8,16,0) 100%)',
            }}
          >
            <button
              onClick={handleBackClick}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: isTablet ? '9px 16px' : '7px 12px',
                borderRadius: 10,
                background: 'rgba(15, 28, 34, 0.88)',
                border: '1px solid rgba(52, 211, 153, 0.45)',
                color: '#e2e8f0',
                fontSize: isTablet ? 14 : 12,
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={15} />
              <span>返回大厅</span>
            </button>

            {/* Center Progress Card */}
            <div
              style={{
                flex: 1,
                maxWidth: isTablet ? 460 : 340,
                background: 'rgba(13, 16, 26, 0.88)',
                border: '1px solid rgba(212, 166, 74, 0.55)',
                borderRadius: 12,
                padding: isTablet ? '9px 16px' : '6px 12px',
                boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700 }}>起点</span>
                <span style={{ fontSize: isTablet ? 13 : 12, fontWeight: 900, color: '#fef08a' }}>
                  第 {step} / {currentTier.steps} 步（{progressPct}%）
                </span>
                <span style={{ fontSize: 11, color: '#fbbf24', fontWeight: 700 }}>终点</span>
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
                    width: `${progressPct}%`,
                    borderRadius: 99,
                    background: 'linear-gradient(90deg, #f59e0b, #facc15)',
                    transition: 'width 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: `${progressPct}%`,
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    transform: 'translate(-50%, -50%)',
                    border: '1.5px solid #facc15',
                    background: '#0f172a',
                    overflow: 'hidden',
                    boxShadow: '0 0 8px rgba(250,204,21,0.75)',
                    transition: 'left 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  <img
                    src="/assets/brave/kaiji_stand.png"
                    alt="开司"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 10%' }}
                  />
                </div>
              </div>
            </div>

            {/* Right Stats */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: isTablet ? '8px 13px' : '6px 10px',
                  borderRadius: 10,
                  background: 'rgba(13, 16, 26, 0.88)',
                  border: '1px solid rgba(212, 166, 74, 0.5)',
                  color: '#fde047',
                  fontSize: isTablet ? 14 : 12,
                  fontWeight: 800,
                }}
              >
                <Coins size={14} color="#fbbf24" />
                <span>{user.coins.toLocaleString()}</span>
              </div>

              <div
                style={{
                  padding: isTablet ? '8px 13px' : '6px 10px',
                  borderRadius: 10,
                  background: 'rgba(13, 16, 26, 0.88)',
                  border: '1px solid rgba(212, 166, 74, 0.5)',
                  color: '#fef3c7',
                  fontSize: isTablet ? 13 : 11.5,
                  fontWeight: 800,
                }}
              >
                奖金 {currentTier.prize.toLocaleString()}
              </div>

              <div
                title="最多允许 2 次触电失误，第 3 次直接坠落"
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
                  const alive = i <= 3 - mistakes;
                  return (
                    <Zap
                      key={i}
                      size={isTablet ? 17 : 15}
                      color={alive ? '#38bdf8' : '#475569'}
                      fill={alive ? '#38bdf8' : 'none'}
                      style={{ opacity: alive ? 1 : 0.35, transition: 'all 0.2s ease' }}
                    />
                  );
                })}
              </div>

              <VolumeControlButton compact={!isTablet} />
            </div>
          </div>

          {/* Strong Wind Alert Banner */}
          {inWind && (
            <div
              style={{
                position: 'absolute',
                top: isTablet ? 92 : 76,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 7,
                background: 'linear-gradient(90deg, rgba(159,18,57,0.95), rgba(225,29,72,0.96), rgba(159,18,57,0.95))',
                border: '1.5px solid #fde047',
                borderRadius: 12,
                padding: '7px 16px',
                boxShadow: '0 0 24px rgba(244,63,94,0.7)',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ fontSize: isTablet ? 14 : 12.5, fontWeight: 900, color: '#fef08a' }}>
                {phase === 'wind_warn' ? '⚠ 高空强风来袭 · 准备连中 3 次！' : `⚠ 强风稳控 · 连中 3 次通过（${windHits}/3）`}
              </span>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  background: 'rgba(16,185,129,0.28)',
                  border: '1px solid rgba(110,231,183,0.55)',
                  padding: '2px 8px',
                  borderRadius: 7,
                  fontSize: 11.5,
                  fontWeight: 800,
                }}
              >
                <span>稳住</span>
                {[1, 2, 3].map((n) => (
                  <span
                    key={n}
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: n <= windHits ? '#34d399' : 'rgba(255,255,255,0.25)',
                      border: '1px solid #fff',
                    }}
                  />
                ))}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  background: 'rgba(0,0,0,0.38)',
                  padding: '2px 8px',
                  borderRadius: 7,
                  fontSize: 11.5,
                  fontWeight: 800,
                }}
              >
                <span>放空</span>
                {[1, 2, 3].map((n) => (
                  <span
                    key={n}
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: n <= windIdle ? '#f43f5e' : 'rgba(255,255,255,0.25)',
                      border: '1px solid #fde047',
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Floating Toast */}
          {toast && (
            <div
              style={{
                position: 'absolute',
                top: '33%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                zIndex: 8,
                pointerEvents: 'none',
                fontSize: isTablet ? 24 : 19,
                fontWeight: 900,
                color: toast.color,
                textShadow: '0 4px 16px rgba(0,0,0,0.95)',
                whiteSpace: 'nowrap',
              }}
            >
              {toast.text}
            </div>
          )}

          {/* Bottom Timing Bar */}
          <div
            style={{
              position: 'absolute',
              left: '50%',
              bottom: isTablet ? 30 : 18,
              transform: 'translateX(-50%)',
              width: isTablet ? 'min(540px, 58vw)' : 'min(420px, 56vw)',
              zIndex: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: isTablet ? 12 : 10.5,
                color: inWind ? '#fde047' : '#cbd5e1',
                fontWeight: 700,
                textShadow: '0 1px 4px rgba(0,0,0,0.9)',
              }}
            >
              <span>
                {inWind
                  ? `点错直接吹落！连续放空 ${windIdle}/3（第 3 次吹落）`
                  : '无风自由瞄准（无超时）· 点错触电'}
              </span>
              <span>
                安全区 {Math.round(effectiveZone)}% · {speedMult}x
              </span>
            </div>

            <div
              style={{
                position: 'relative',
                height: isTablet ? 34 : 28,
                borderRadius: 12,
                background: 'linear-gradient(180deg, rgba(13,16,26,0.94) 0%, rgba(28,35,54,0.95) 100%)',
                border: inWind ? '2px solid #f43f5e' : '1.5px solid rgba(212, 166, 74, 0.7)',
                boxShadow: inWind
                  ? '0 0 20px rgba(244,63,94,0.5), inset 0 3px 10px rgba(0,0,0,0.8)'
                  : '0 6px 20px rgba(0,0,0,0.6), inset 0 3px 10px rgba(0,0,0,0.75)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${(100 - effectiveZone) / 2}%`,
                  width: `${effectiveZone}%`,
                  background: inWind
                    ? 'linear-gradient(180deg, rgba(250,204,21,0.6) 0%, rgba(234,179,8,0.9) 100%)'
                    : 'linear-gradient(180deg, rgba(16,185,129,0.55) 0%, rgba(5,150,105,0.88) 100%)',
                  borderLeft: inWind ? '2px solid #fef08a' : '2px solid #6ee7b7',
                  borderRight: inWind ? '2px solid #fef08a' : '2px solid #6ee7b7',
                  boxShadow: inWind ? '0 0 16px rgba(250,204,21,0.7)' : '0 0 16px rgba(16,185,129,0.55)',
                  transition: 'width 0.22s ease, left 0.22s ease',
                }}
              />
              <div
                ref={pointerElRef}
                style={{
                  position: 'absolute',
                  top: -2,
                  bottom: -2,
                  left: '50%',
                  width: 7,
                  transform: 'translateX(-50%)',
                  borderRadius: 4,
                  background: '#ffffff',
                  boxShadow: '0 0 12px #ffffff, 0 0 20px #38bdf8',
                }}
              />
            </div>
          </div>

          {/* Bottom-Right Crafted Arcade Metallic Emblem Circular Action Button */}
          <button
            onPointerDown={(e) => {
              e.preventDefault();
              if (!canClickAction) return;
              setBtnPressed(true);
              handleAction();
            }}
            onPointerUp={() => setBtnPressed(false)}
            onPointerLeave={() => setBtnPressed(false)}
            disabled={!canClickAction}
            aria-label={inWind ? '稳住重心' : '踩步前进'}
            style={{
              position: 'absolute',
              right: isTablet ? 32 : 18,
              bottom: isTablet ? 22 : 14,
              zIndex: 7,
              width: isTablet ? 114 : 92,
              height: isTablet ? 114 : 92,
              padding: 5,
              borderRadius: '50%',
              border: 'none',
              background: inWind
                ? 'conic-gradient(from 40deg, #fef08a, #f43f5e, #fbbf24, #be123c, #fef08a)'
                : 'conic-gradient(from 40deg, #fef08a, #b45309, #fde047, #78350f, #fef08a)',
              boxShadow: inWind
                ? '0 0 32px rgba(244,63,94,0.85), 0 10px 26px rgba(0,0,0,0.75)'
                : '0 0 24px rgba(245,158,11,0.45), 0 10px 26px rgba(0,0,0,0.75)',
              cursor: canClickAction ? 'pointer' : 'not-allowed',
              opacity: canClickAction ? 1 : 0.48,
              transform: btnPressed ? 'scale(0.92)' : 'scale(1)',
              transition: 'transform 0.08s ease, opacity 0.15s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Inner Dark Groove + Sculpted Gloss Dome */}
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
              {/* Top Specular Glass Reflection */}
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
              {/* Custom SVG Action Emblem */}
              {inWind ? (
                <svg width={isTablet ? 44 : 36} height={isTablet ? 44 : 36} viewBox="0 0 48 48" fill="none" style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.55))' }}>
                  <path d="M24 5L9 11.5V23.5C9 33 15.5 40.8 24 43.5C32.5 40.8 39 33 39 23.5V11.5L24 5Z" fill="rgba(254,240,138,0.22)" stroke="#fef08a" strokeWidth="2.8" strokeLinejoin="round" />
                  <path d="M26 12L17 26H24L22 36L32 22H25L26 12Z" fill="#fef08a" />
                </svg>
              ) : (
                <svg width={isTablet ? 46 : 38} height={isTablet ? 46 : 38} viewBox="0 0 48 48" fill="none" style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.55))' }}>
                  {/* Stylized Forward Stepping Boot + Motion Chevrons */}
                  <path d="M8 34H32C35.5 34 38 31.8 38 29C38 26.8 36.2 25.4 33.4 25L26.5 23.8L22.5 14.5H13.5L15 24.5L9.5 27.5C8.5 28.1 8 29.1 8 30.2V34Z" fill="#fef08a" stroke="#7c2d12" strokeWidth="1.6" strokeLinejoin="round" />
                  <path d="M31 11L37 16L31 21" stroke="#fef08a" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M38 11L44 16L38 21" stroke="#fde047" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
                </svg>
              )}
              <span
                style={{
                  fontSize: isTablet ? 12.5 : 10.5,
                  fontWeight: 900,
                  color: '#fef08a',
                  letterSpacing: 1,
                  marginTop: -2,
                  textShadow: '0 1px 4px rgba(0,0,0,0.85)',
                }}
              >
                {inWind ? `稳住 ${windHits}/3` : '踩步'}
              </span>
            </div>
          </button>
        </>
      )}

      {/* ==================== FULL-SCREEN CINEMATIC PREP / TIER SELECT SCREEN ==================== */}
      {phase === 'menu' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 20,
            background:
              'radial-gradient(ellipse at 28% 12%, rgba(250,204,21,0.18), transparent 52%), linear-gradient(180deg, rgba(6,9,18,0.82) 0%, rgba(8,10,16,0.92) 100%)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            flexDirection: 'column',
            padding: isTablet ? '18px 28px 22px' : '12px 18px 14px',
            gap: isTablet ? 16 : 10,
          }}
        >
          {/* Unified Top Nav Bar (matching RoomPrepPage / PachinkoPage) */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <button
              onClick={onBack}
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
                boxShadow: '0 6px 22px rgba(0,0,0,0.5)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: isTablet ? 19 : 16, fontWeight: 900, color: '#fde047', letterSpacing: 1.5 }}>
                勇敢者之路 · 74m 高空钢梁
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>
                星际酒店高空横渡 · 全档位 10 倍返还
              </div>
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

          {/* Two-Column Cinematic Stage */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'grid',
              gridTemplateColumns: isTablet ? '36% 1fr' : '32% 1fr',
              gap: isTablet ? 22 : 16,
              alignItems: 'stretch',
            }}
          >
            {/* Left Column: Full Kaiji Portrait + Slanted Banner + Quote */}
            <div
              style={{
                position: 'relative',
                borderRadius: 16,
                background:
                  'radial-gradient(circle at 50% 35%, rgba(250,204,21,0.16), rgba(11,15,26,0.88) 72%)',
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
                src="/assets/char_kaiji.png"
                alt="伊藤开司"
                style={{
                  position: 'absolute',
                  top: isTablet ? 14 : 6,
                  height: isTablet ? '82%' : '80%',
                  width: 'auto',
                  objectFit: 'contain',
                  filter: 'drop-shadow(0 12px 24px rgba(0,0,0,0.8))',
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'relative',
                  zIndex: 2,
                  width: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    transform: 'skewX(-10deg)',
                    background: 'linear-gradient(90deg, #be123c, #ea580c, #f59e0b)',
                    border: '1.5px solid #fef08a',
                    padding: isTablet ? '5px 18px' : '4px 14px',
                    borderRadius: 6,
                    boxShadow: '0 6px 18px rgba(225,29,72,0.5)',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      transform: 'skewX(10deg)',
                      fontSize: isTablet ? 15 : 13,
                      fontWeight: 900,
                      color: '#fff',
                      letterSpacing: 1,
                    }}
                  >
                    伊藤开司 · 绝命挑战者
                  </span>
                </div>
                <div
                  style={{
                    width: '100%',
                    background: 'rgba(8, 11, 19, 0.86)',
                    border: '1px solid rgba(212, 166, 74, 0.35)',
                    borderRadius: 10,
                    padding: isTablet ? '8px 12px' : '6px 10px',
                    fontSize: isTablet ? 12 : 11,
                    color: '#e2e8f0',
                    textAlign: 'center',
                    lineHeight: 1.45,
                  }}
                >
                  「别往下看……只要一步步走完这根通电钢梁，就能赢得 10 倍逆转！」
                </div>
              </div>
            </div>

            {/* Right Column: Tier Selector Panel + Compact Rule Chips + CTA */}
            <div
              style={{
                borderRadius: 16,
                background: 'rgba(13, 17, 29, 0.9)',
                border: '1px solid rgba(212, 166, 74, 0.5)',
                padding: isTablet ? '20px 22px' : '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: isTablet ? 14 : 9,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: isTablet ? 17 : 14.5, fontWeight: 900, color: '#fde047' }}>
                  选择挑战钢梁档位
                </span>
                <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                  距离逐级 ×1.5 · 越贵安全区越窄
                </span>
              </div>

              {/* 3 Tier Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: isTablet ? 14 : 10, flex: 1 }}>
                {TIERS.map((t, idx) => {
                  const selected = selectedTierIdx === idx;
                  const canAfford = user.coins >= t.fee;
                  return (
                    <button
                      key={t.key}
                      onClick={() => {
                        setSelectedTierIdx(idx);
                        setErrorMsg('');
                      }}
                      style={{
                        position: 'relative',
                        borderRadius: 13,
                        padding: isTablet ? '16px 14px' : '10px 10px',
                        background: selected
                          ? 'linear-gradient(160deg, rgba(30,41,59,0.98) 0%, rgba(15,23,42,0.98) 100%)'
                          : 'rgba(15, 23, 42, 0.72)',
                        border: selected
                          ? `2px solid ${t.accent}`
                          : '1.5px solid rgba(148,163,184,0.28)',
                        boxShadow: selected ? `0 0 22px ${t.borderGlow}` : 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                        opacity: canAfford ? 1 : 0.55,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 6,
                        transition: 'all 0.16s ease',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: t.badgeBg,
                            color: t.accent,
                          }}
                        >
                          {t.badge}
                        </span>
                        <span style={{ fontSize: 11, fontWeight: 900, color: '#fde047' }}>10×</span>
                      </div>

                      <div>
                        <div style={{ fontSize: isTablet ? 20 : 16, fontWeight: 900, color: '#fff' }}>
                          {t.fee.toLocaleString()} 金币
                        </div>
                        <div style={{ fontSize: isTablet ? 13 : 11.5, fontWeight: 800, color: '#facc15', marginTop: 2 }}>
                          通关奖 {t.prize.toLocaleString()}
                        </div>
                      </div>

                      <div
                        style={{
                          fontSize: isTablet ? 11.5 : 10.5,
                          color: '#cbd5e1',
                          lineHeight: 1.5,
                          borderTop: '1px solid rgba(148,163,184,0.18)',
                          paddingTop: 6,
                        }}
                      >
                        <div>总步数：<strong style={{ color: '#fff' }}>{t.steps} 步</strong></div>
                        <div>安全区：{t.startZone}% → {t.endZone}%</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Compact 3-pill Rule Strip */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 9px',
                    borderRadius: 9,
                    background: 'rgba(16,185,129,0.12)',
                    border: '1px solid rgba(52,211,153,0.3)',
                    fontSize: 11,
                    color: '#d1fae5',
                  }}
                >
                  <Zap size={14} color="#34d399" style={{ flexShrink: 0 }} />
                  <span>无风自由瞄准 · 3次触电坠落</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 9px',
                    borderRadius: 9,
                    background: 'rgba(244,63,94,0.12)',
                    border: '1px solid rgba(251,113,133,0.35)',
                    fontSize: 11,
                    color: '#ffe4e6',
                  }}
                >
                  <Wind size={14} color="#fb7185" style={{ flexShrink: 0 }} />
                  <span>强风连中3次 · 点错/放空3次吹落</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 9px',
                    borderRadius: 9,
                    background: 'rgba(250,204,21,0.1)',
                    border: '1px solid rgba(250,204,21,0.3)',
                    fontSize: 11,
                    color: '#fef3c7',
                  }}
                >
                  <ShieldAlert size={14} color="#facc15" style={{ flexShrink: 0 }} />
                  <span>中途退出/刷新按放弃处理</span>
                </div>
              </div>

              {errorMsg && (
                <div style={{ fontSize: 12, color: '#fda4af', fontWeight: 700, background: 'rgba(244,63,94,0.18)', padding: '6px 10px', borderRadius: 8 }}>
                  {errorMsg}
                </div>
              )}

              {/* Primary CTA Button (matching Start Match / CHECK / Shoot) */}
              <button
                disabled={starting || user.coins < selectedTier.fee}
                onClick={() => startGame(selectedTierIdx)}
                style={{
                  width: '100%',
                  height: isTablet ? 52 : 44,
                  borderRadius: 12,
                  border: '1.5px solid #fef08a',
                  background: 'linear-gradient(90deg, #e11d48 0%, #ea580c 55%, #f59e0b 100%)',
                  boxShadow: '0 8px 24px rgba(225,29,72,0.5)',
                  color: '#fff',
                  fontSize: isTablet ? 17 : 15,
                  fontWeight: 900,
                  letterSpacing: 1.5,
                  cursor: starting || user.coins < selectedTier.fee ? 'not-allowed' : 'pointer',
                  opacity: starting || user.coins < selectedTier.fee ? 0.5 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Play size={18} fill="#fff" />
                <span>
                  {starting
                    ? '正在踏上钢梁...'
                    : `踏上${selectedTier.name}（入场 ${selectedTier.fee.toLocaleString()} 金 → 赢 ${selectedTier.prize.toLocaleString()} 金）`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== FULL-SCREEN CINEMATIC SETTLEMENT SCREEN (Matching Mahjong Settlement) ==================== */}
      {resultModal && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 25,
            background: resultModal.win
              ? 'radial-gradient(ellipse at 25% 45%, rgba(250,204,21,0.22), rgba(7,10,18,0.92) 70%)'
              : 'radial-gradient(ellipse at 25% 45%, rgba(225,29,72,0.25), rgba(7,10,18,0.94) 70%)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: isTablet ? '24px 32px' : '14px 20px',
          }}
        >
          <div
            style={{
              width: 'min(860px, 96vw)',
              display: 'grid',
              gridTemplateColumns: isTablet ? '34% 1fr' : '32% 1fr',
              gap: isTablet ? 24 : 16,
              alignItems: 'center',
            }}
          >
            {/* Left: Kaiji Result Portrait + Slanted Crimson-Gold Banner + Quote */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <img
                src={resultModal.win ? '/assets/brave/kaiji_win.png' : '/assets/brave/kaiji_fall.png'}
                alt="开司结算"
                style={{
                  width: isTablet ? 230 : 168,
                  height: isTablet ? 230 : 168,
                  objectFit: 'contain',
                  filter: resultModal.win
                    ? 'drop-shadow(0 0 24px rgba(250,204,21,0.55))'
                    : 'drop-shadow(0 0 24px rgba(244,63,94,0.55))',
                }}
              />
              <div
                style={{
                  transform: 'skewX(-10deg)',
                  background: resultModal.win
                    ? 'linear-gradient(90deg, #d97706, #f59e0b, #fde047)'
                    : 'linear-gradient(90deg, #9f1239, #e11d48, #f43f5e)',
                  border: '2px solid #fef08a',
                  padding: isTablet ? '7px 22px' : '5px 16px',
                  borderRadius: 7,
                  boxShadow: resultModal.win
                    ? '0 8px 24px rgba(245,158,11,0.5)'
                    : '0 8px 24px rgba(225,29,72,0.55)',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    transform: 'skewX(10deg)',
                    fontSize: isTablet ? 19 : 15,
                    fontWeight: 900,
                    color: resultModal.win ? '#1c1917' : '#fff',
                    letterSpacing: 1.5,
                  }}
                >
                  {resultModal.banner}
                </span>
              </div>
              <div
                style={{
                  fontSize: isTablet ? 12.5 : 11,
                  color: '#cbd5e1',
                  textAlign: 'center',
                  lineHeight: 1.5,
                  maxWidth: 240,
                }}
              >
                {resultModal.quote}
              </div>
            </div>

            {/* Right: Dark-Gold Structured Settlement Card */}
            <div
              style={{
                background: 'linear-gradient(165deg, rgba(16,20,34,0.96) 0%, rgba(10,13,22,0.98) 100%)',
                border: `1.5px solid ${resultModal.win ? 'rgba(250,204,21,0.7)' : 'rgba(244,63,94,0.65)'}`,
                borderRadius: 16,
                padding: isTablet ? '22px 26px' : '16px 20px',
                boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
                display: 'flex',
                flexDirection: 'column',
                gap: isTablet ? 16 : 11,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: isTablet ? 18 : 15.5, fontWeight: 900, color: '#fde047' }}>
                  勇敢者之路结算 · {currentTier.name}
                </div>
                <button
                  onClick={() => {
                    setResultModal(null);
                    gRef.current.phase = 'menu';
                    setPhase('menu');
                  }}
                  style={{
                    background: 'rgba(30,41,59,0.75)',
                    border: '1px solid rgba(148,163,184,0.35)',
                    borderRadius: 8,
                    padding: '4px 10px',
                    color: '#cbd5e1',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  更换档位
                </button>
              </div>

              {/* 3-Metric Breakdown Row */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                <div style={{ background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 10, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>行进距离</div>
                  <div style={{ fontSize: isTablet ? 18 : 15, fontWeight: 900, color: '#fff', marginTop: 2 }}>
                    {step} / {currentTier.steps} 步
                  </div>
                </div>
                <div style={{ background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 10, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>触电失误</div>
                  <div style={{ fontSize: isTablet ? 18 : 15, fontWeight: 900, color: mistakes > 0 ? '#fda4af' : '#6ee7b7', marginTop: 2 }}>
                    {mistakes} / 3 次
                  </div>
                </div>
                <div style={{ background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(148,163,184,0.22)', borderRadius: 10, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>闯过强风</div>
                  <div style={{ fontSize: isTablet ? 18 : 15, fontWeight: 900, color: '#7dd3fc', marginTop: 2 }}>
                    {windCleared} 次
                  </div>
                </div>
              </div>

              {/* Big Coin Delta Strip (matching Mahjong Settlement total bar) */}
              <div
                style={{
                  background: resultModal.win
                    ? 'linear-gradient(90deg, rgba(16,185,129,0.2) 0%, rgba(250,204,21,0.22) 100%)'
                    : 'linear-gradient(90deg, rgba(159,18,57,0.32) 0%, rgba(225,29,72,0.18) 100%)',
                  border: `1px solid ${resultModal.win ? 'rgba(250,204,21,0.5)' : 'rgba(244,63,94,0.45)'}`,
                  borderRadius: 12,
                  padding: isTablet ? '14px 18px' : '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: 12, color: '#e2e8f0', fontWeight: 700 }}>{resultModal.reason}</div>
                  <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 3 }}>
                    当前余额：🪙 {user.coins.toLocaleString()} 金币
                  </div>
                </div>
                <div
                  style={{
                    fontSize: isTablet ? 24 : 20,
                    fontWeight: 900,
                    color: resultModal.win ? '#fde047' : '#fb7185',
                    whiteSpace: 'nowrap',
                    marginLeft: 12,
                  }}
                >
                  {resultModal.deltaCoins > 0
                    ? `+${resultModal.deltaCoins.toLocaleString()} 金币`
                    : `${resultModal.deltaCoins.toLocaleString()} 金币`}
                </div>
              </div>

              {/* Bottom Action Buttons: 返回大厅 & 再来一局 */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 12, marginTop: 2 }}>
                <button
                  onClick={onBack}
                  style={{
                    height: isTablet ? 48 : 42,
                    borderRadius: 11,
                    border: '1px solid rgba(52, 211, 153, 0.5)',
                    background: 'rgba(15, 36, 38, 0.9)',
                    color: '#e2e8f0',
                    fontSize: isTablet ? 15 : 14,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  返回大厅
                </button>
                <button
                  onClick={() => startGame(tierIdx)}
                  disabled={starting || user.coins < currentTier.fee}
                  style={{
                    height: isTablet ? 48 : 42,
                    borderRadius: 11,
                    border: '1.5px solid #fef08a',
                    background: 'linear-gradient(90deg, #e11d48 0%, #ea580c 55%, #f59e0b 100%)',
                    boxShadow: '0 6px 20px rgba(225,29,72,0.48)',
                    color: '#fff',
                    fontSize: isTablet ? 16 : 14.5,
                    fontWeight: 900,
                    cursor: starting || user.coins < currentTier.fee ? 'not-allowed' : 'pointer',
                    opacity: starting || user.coins < currentTier.fee ? 0.5 : 1,
                  }}
                >
                  {starting ? '开局中...' : '再来一局'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Abandon Confirmation Modal */}
      {abandonOpen && (
        <ConfirmModal
          title="放弃当前挑战？"
          message={`当前已行进至第 ${step} / ${currentTier.steps} 步。中途退出将视为放弃，已扣除的 ${currentTier.fee.toLocaleString()} 金币入场费不予退还。`}
          confirmLabel="确认放弃"
          cancelLabel="继续挑战"
          danger
          onConfirm={confirmAbandon}
          onCancel={() => setAbandonOpen(false)}
        />
      )}
    </div>
  );
};
