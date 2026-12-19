import React, { useEffect, useRef, useState } from 'react';
import {
  CHARACTER_MAP,
  RoomStateSnapshot,
  RoundSettlement,
  TileCode,
} from '@guobiao/shared';
import { MahjongTile } from './MahjongTile';

interface HuBufferOverlayProps {
  room: RoomStateSnapshot;
  settlement: RoundSettlement;
  lowPower?: boolean;
  onComplete: () => void;
}

const WIN_DURATION_MS = 5000;
const DRAW_DURATION_MS = 2000;

function seeded(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function drawLightning(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  outerColor: string,
  coreColor: string,
  width: number,
  jitter: number,
  seedBase: number
) {
  const pts = [{ x: x1, y: y1 }];
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    pts.push({
      x: x1 + (x2 - x1) * t + (seeded(seedBase + i * 2) - 0.5) * jitter,
      y: y1 + (y2 - y1) * t + (seeded(seedBase + i * 2 + 1) - 0.5) * jitter,
    });
  }
  pts.push({ x: x2, y: y2 });
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = outerColor;
  ctx.lineWidth = width * 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = outerColor;
  ctx.shadowBlur = 22;
  ctx.stroke();
  ctx.strokeStyle = coreColor;
  ctx.lineWidth = width * 0.85;
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.restore();
}

function drawCrackedGlass(ctx: CanvasRenderingContext2D, cx: number, cy: number, alpha: number) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.shadowColor = '#fecdd3';
  ctx.shadowBlur = 10;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.15;
    ctx.lineWidth = i % 2 === 0 ? 2 : 1.1;
    ctx.beginPath();
    let x = cx;
    let y = cy;
    ctx.moveTo(x, y);
    for (let s = 1; s <= 4; s++) {
      x += Math.cos(a + Math.sin(i * 3 + s) * 0.14) * 68;
      y += Math.sin(a + Math.cos(i * 2 + s) * 0.14) * 52;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const r of [64, 128, 196]) {
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.15;
      const px = cx + Math.cos(a) * r * (0.9 + (i % 2) * 0.16);
      const py = cy + Math.sin(a) * r * (0.72 + (i % 2) * 0.14);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawDice3D(ctx: CanvasRenderingContext2D, size: number, value: number) {
  const h = size / 2;
  const r = size * 0.22;
  ctx.fillStyle = '#022c22';
  drawRoundedRectPath(ctx, -h + 2, -h + 3, size, size, r);
  ctx.fill();
  const g = ctx.createLinearGradient(-h, -h, h, h);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.22, '#34d399');
  g.addColorStop(0.75, '#059669');
  g.addColorStop(1, '#064e3b');
  ctx.fillStyle = g;
  drawRoundedRectPath(ctx, -h, -h, size, size, r);
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#d9f99d';
  ctx.stroke();
  const off = size * 0.25;
  const pipsMap: Record<number, [number, number][]> = {
    4: [[-off, -off], [off, -off], [-off, off], [off, off]],
    5: [[-off, -off], [off, -off], [0, 0], [-off, off], [off, off]],
    6: [[-off, -off], [off, -off], [-off, 0], [off, 0], [-off, off], [off, off]],
  };
  ctx.fillStyle = '#fef08a';
  ctx.shadowColor = '#bef264';
  ctx.shadowBlur = 8;
  for (const [px, py] of pipsMap[value] || pipsMap[6]) {
    ctx.beginPath();
    ctx.arc(px, py, size * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}

function drawChainLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  progress: number,
  mainColor: string,
  goldColor: string
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const step = 20;
  const count = Math.floor((len * Math.min(1, progress)) / step);
  ctx.save();
  ctx.translate(x1, y1);
  ctx.rotate(angle);
  for (let i = 0; i < count; i++) {
    const alt = i % 2 === 0;
    ctx.beginPath();
    ctx.ellipse(i * step, 0, 11, alt ? 6 : 3.2, 0, 0, Math.PI * 2);
    ctx.strokeStyle = alt ? goldColor : mainColor;
    ctx.lineWidth = alt ? 4 : 3;
    ctx.shadowColor = alt ? goldColor : mainColor;
    ctx.shadowBlur = 12;
    ctx.stroke();
  }
  ctx.restore();
}

function drawRunicRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  color: string,
  dash: number[]
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash(dash);
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (radius - 7), Math.sin(a) * (radius - 7));
    ctx.lineTo(Math.cos(a) * (radius + 7), Math.sin(a) * (radius + 7));
    ctx.stroke();
  }
  ctx.restore();
}

const ArtCalligraphy: React.FC<{
  label: string;
  gradId: string;
  themeColor: string;
  accentColor: string;
  fontSize?: number;
}> = ({ label, gradId, themeColor, accentColor, fontSize = 74 }) => (
  <svg
    viewBox="0 0 420 100"
    style={{ width: '100%', maxWidth: 400, height: 82, overflow: 'visible' }}
  >
    <defs>
      <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="28%" stopColor={accentColor} />
        <stop offset="56%" stopColor={themeColor} />
        <stop offset="82%" stopColor={accentColor} />
        <stop offset="100%" stopColor="#140812" />
      </linearGradient>
      <filter id={`${gradId}-glow`} x="-35%" y="-35%" width="170%" height="170%">
        <feDropShadow dx="3" dy="6" stdDeviation="3" floodColor="#000000" floodOpacity="0.98" />
        <feDropShadow dx="0" dy="0" stdDeviation="11" floodColor={themeColor} floodOpacity="1" />
        <feDropShadow dx="0" dy="0" stdDeviation="3.5" floodColor={accentColor} floodOpacity="0.95" />
      </filter>
    </defs>
    <g transform="skewX(-14) translate(22, 0)">
      <text
        x="210"
        y="76"
        textAnchor="middle"
        fontFamily="'STKaiti','Kaiti SC','KaiTi','Songti SC','PingFang SC',serif"
        fontWeight="900"
        fontSize={fontSize}
        letterSpacing="10"
        fill="#000"
        stroke="#000"
        strokeWidth="15"
        strokeLinejoin="round"
        paintOrder="stroke fill"
        filter={`url(#${gradId}-glow)`}
      >
        {label}
      </text>
      <text
        x="210"
        y="74"
        textAnchor="middle"
        fontFamily="'STKaiti','Kaiti SC','KaiTi','Songti SC','PingFang SC',serif"
        fontWeight="900"
        fontSize={fontSize}
        letterSpacing="10"
        fill={`url(#${gradId})`}
        stroke={themeColor}
        strokeWidth="4.5"
        strokeLinejoin="round"
        paintOrder="stroke fill"
      >
        {label}
      </text>
      <text
        x="210"
        y="74"
        textAnchor="middle"
        fontFamily="'STKaiti','Kaiti SC','KaiTi','Songti SC','PingFang SC',serif"
        fontWeight="900"
        fontSize={fontSize}
        letterSpacing="10"
        fill={`url(#${gradId})`}
        stroke={accentColor}
        strokeWidth="1.6"
        strokeLinejoin="round"
        paintOrder="stroke fill"
      >
        {label}
      </text>
    </g>
  </svg>
);

export const HuBufferOverlay: React.FC<HuBufferOverlayProps> = ({
  room,
  settlement,
  lowPower = false,
  onComplete,
}) => {
  const durationMs = settlement.isDraw ? DRAW_DURATION_MS : WIN_DURATION_MS;
  const [elapsedMs, setElapsedMs] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const winner = settlement.winnerSeat !== null ? room.players[settlement.winnerSeat] : null;
  const loser = settlement.loserSeat !== null ? room.players[settlement.loserSeat] : null;
  const charDef = winner
    ? CHARACTER_MAP[winner.characterId] || CHARACTER_MAP.kaiji
    : CHARACTER_MAP.kaiji;

  const heroWordMap: Record<RoundSettlement['winType'], string> = {
    self_draw: '自摸！',
    discard: '和牌！',
    robbing_kong: '抢杠和！',
    kong_bloom: '杠上开花！',
    last_tile: '海底捞月！',
    draw: '荒庄流局',
  };
  const heroWord = settlement.specialCutIn || heroWordMap[settlement.winType] || '和牌！';
  const topFanName = settlement.fans[0]?.name;
  const fanSummary = topFanName
    ? `${topFanName} · ${settlement.totalFan}番`
    : `${settlement.totalFan}番`;

  // Progress timer + auto transition to SettlementOverlay
  useEffect(() => {
    const start = performance.now();
    let rafId = 0;
    let finished = false;
    const step = (now: number) => {
      const next = Math.min(durationMs, now - start);
      setElapsedMs(next);
      if (next >= durationMs && !finished) {
        finished = true;
        onCompleteRef.current();
        return;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [durationMs]);

  // 6-character signature Canvas VFX behind the diagonal banner
  useEffect(() => {
    if (settlement.isDraw || lowPower) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = Array.from({ length: 68 }, (_, i) => {
      const ang = seeded(i * 3 + 1) * Math.PI * 2;
      const spd = 2.2 + seeded(i * 3 + 2) * 8.4;
      return {
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 6 + seeded(i * 3 + 3) * 12,
        rot: seeded(i * 5) * Math.PI * 2,
        vrot: (seeded(i * 7) - 0.5) * 0.22,
        maxLife: 54 + seeded(i * 11) * 58,
        diceVal: [4, 5, 6][i % 3],
        angle0: (i % 3) * ((Math.PI * 2) / 3) + seeded(i * 13) * 0.25,
        radius0: 14 + seeded(i * 17) * 32,
        orbitSpd: 0.08 + seeded(i * 19) * 0.055,
        idx: i,
      };
    });
    const flames = Array.from({ length: 22 }, (_, i) => ({
      fracX: i / 21,
      h: 72 + seeded(i * 23) * 145,
      w: 44 + seeded(i * 29) * 56,
      phase: seeded(i * 31) * Math.PI * 2,
    }));

    const start = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const w = (canvas.width = window.innerWidth);
      const h = (canvas.height = window.innerHeight);
      const frame = (now - start) / 16.6667;
      const cx = w * 0.5;
      const cy = h * 0.48;
      const burstFade =
        frame < 110 ? Math.max(0.32, 1 - frame / 135) : 0.28 + Math.sin(frame * 0.08) * 0.06;

      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.globalAlpha = burstFade * 0.6;
      drawRunicRing(
        ctx,
        cx,
        cy,
        Math.min(w, h) * 0.25 + Math.min(frame, 85) * 1.15,
        frame * 0.028,
        charDef.accentColor,
        [12, 8]
      );
      drawRunicRing(
        ctx,
        cx,
        cy,
        Math.min(w, h) * 0.18 + Math.min(frame, 85) * 0.72,
        -frame * 0.042,
        charDef.themeColor,
        [24, 10]
      );
      ctx.restore();

      if (charDef.vfxStyle === 'crimson_lightning') {
        drawCrackedGlass(ctx, cx, cy, Math.max(0.28, 0.76 - frame / 120));
        ctx.save();
        ctx.globalAlpha = Math.max(0.18, 0.48 - frame / 140);
        for (let i = 0; i < 40; i++) {
          const a = (i / 40) * Math.PI * 2 + frame * 0.01;
          ctx.strokeStyle = i % 3 === 0 ? '#fef08a' : '#fecdd3';
          ctx.lineWidth = i % 4 === 0 ? 3 : 1.1;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * 110, cy + Math.sin(a) * 72);
          ctx.lineTo(cx + Math.cos(a) * w * 0.84, cy + Math.sin(a) * h * 0.92);
          ctx.stroke();
        }
        ctx.restore();
        const boltAlpha =
          frame < 55 ? 1 - frame / 65 : Math.sin(frame * 0.25) > 0.45 ? 0.62 : 0.12;
        ctx.save();
        ctx.globalAlpha = boltAlpha;
        const seedStep = Math.floor(frame / 5) * 37;
        for (let b = 0; b < 6; b++) {
          const a = (b / 6) * Math.PI * 2 + frame * 0.045;
          drawLightning(
            ctx,
            cx,
            cy,
            cx + Math.cos(a) * w * 0.56,
            cy + Math.sin(a) * h * 0.64,
            b % 2 ? '#fbbf24' : '#e11d48',
            '#ffffff',
            3.0,
            48,
            seedStep + b * 23
          );
        }
        ctx.restore();
      } else if (charDef.vfxStyle === 'violet_chains') {
        ctx.save();
        ctx.globalAlpha = Math.max(0.5, burstFade * 0.92);
        const p = Math.min(1, frame / 16);
        drawChainLine(ctx, -20, -16, cx - 50, cy + 40, p, '#7e22ce', '#fbbf24');
        drawChainLine(ctx, w + 20, -16, cx + 50, cy + 40, p, '#7e22ce', '#fbbf24');
        drawChainLine(ctx, -20, h + 16, cx - 56, cy - 34, p, '#9333ea', '#fde047');
        drawChainLine(ctx, w + 20, h + 16, cx + 56, cy - 34, p, '#9333ea', '#fde047');
        drawChainLine(ctx, cx, -24, cx, cy - 36, p, '#a855f7', '#fbbf24');
        drawChainLine(ctx, cx, h + 24, cx, cy + 36, p, '#a855f7', '#fbbf24');
        drawChainLine(ctx, -24, cy, cx - 120, cy, p, '#7e22ce', '#fef08a');
        drawChainLine(ctx, w + 24, cy, cx + 120, cy, p, '#7e22ce', '#fef08a');
        ctx.restore();
      } else if (charDef.vfxStyle === 'emerald_dice') {
        ctx.save();
        ctx.globalAlpha = Math.max(0.38, burstFade * 0.85);
        const maxR = Math.max(w, h) * 0.65;
        for (let r = 0; r < 4; r++) {
          const rad = (((frame * 6.0 - r * 38) % maxR) + maxR) % maxR;
          if (rad < 12) continue;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.strokeStyle = r % 2 === 0 ? '#bef264' : '#10b981';
          ctx.lineWidth = 3.5;
          ctx.shadowColor = '#10b981';
          ctx.shadowBlur = 14;
          ctx.stroke();
        }
        ctx.restore();
      } else if (charDef.vfxStyle === 'inferno_grid') {
        ctx.save();
        ctx.globalAlpha = Math.max(0.5, burstFade * 0.9);
        for (const fl of flames) {
          const fx = fl.fracX * w;
          const fh = fl.h * (0.72 + Math.sin(frame * 0.2 + fl.phase) * 0.28);
          const fg = ctx.createLinearGradient(fx, h, fx, h - fh);
          fg.addColorStop(0, '#fef08a');
          fg.addColorStop(0.35, '#f97316');
          fg.addColorStop(0.75, '#dc2626aa');
          fg.addColorStop(1, 'transparent');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.moveTo(fx - fl.w / 2, h);
          ctx.quadraticCurveTo(fx, h - fh * 1.15, fx + fl.w / 2, h);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1.6;
        for (let x = -5; x <= 5; x++) {
          ctx.beginPath();
          ctx.moveTo(cx + x * 24, cy + 10);
          ctx.lineTo(cx + x * 125, h + 10);
          ctx.stroke();
        }
        ctx.restore();
      } else if (charDef.vfxStyle === 'silver_swamp') {
        ctx.save();
        ctx.globalAlpha = Math.max(0.42, burstFade * 0.85);
        for (let r = 0; r < 5; r++) {
          const rx = ((frame * 4.8 + r * 48) % 290) + 28;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx * 1.48, rx * 0.58, 0, 0, Math.PI * 2);
          ctx.strokeStyle = r % 2 === 0 ? '#22d3ee' : '#f1f5f9';
          ctx.lineWidth = 2.4;
          ctx.shadowColor = '#06b6d4';
          ctx.shadowBlur = 12;
          ctx.stroke();
        }
        ctx.restore();
      } else if (charDef.vfxStyle === 'imperial_thunder') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(frame * 0.018);
        ctx.globalAlpha = Math.max(0.36, burstFade * 0.72);
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 34, Math.sin(a) * 34);
          ctx.lineTo(Math.cos(a) * 400, Math.sin(a) * 400);
          ctx.strokeStyle = i % 2 === 0 ? '#fef08a' : '#d97706';
          ctx.lineWidth = i % 2 === 0 ? 5.5 : 2;
          ctx.stroke();
        }
        ctx.restore();
        const tAlpha =
          frame < 56 ? 1 - frame / 65 : Math.sin(frame * 0.22) > 0.45 ? 0.58 : 0.12;
        ctx.save();
        ctx.globalAlpha = tAlpha;
        const seedStep = Math.floor(frame / 5) * 41;
        drawLightning(ctx, cx - 210, -10, cx - 120, h + 10, '#d97706', '#ffffff', 4.0, 44, seedStep + 1);
        drawLightning(ctx, cx, -10, cx, h + 10, '#fbbf24', '#ffffff', 4.8, 50, seedStep + 33);
        drawLightning(ctx, cx + 210, -10, cx + 120, h + 10, '#d97706', '#fef08a', 4.0, 44, seedStep + 67);
        ctx.restore();
      }

      for (const p of particles) {
        const localF = frame % (p.maxLife + 24);
        if (localF >= p.maxLife) continue;
        const alpha = Math.max(0, 1 - localF / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha * 0.85;
        if (charDef.vfxStyle === 'silver_swamp') {
          const a1 = p.angle0 + p.orbitSpd * localF;
          const r1 = p.radius0 + 5.0 * localF;
          const a0 = p.angle0 + p.orbitSpd * Math.max(0, localF - 1);
          const r0 = p.radius0 + 5.0 * Math.max(0, localF - 1);
          const px = cx + Math.cos(a0) * r0 * 1.28;
          const py = cy + Math.sin(a0) * r0 * 0.7;
          const bx = cx + Math.cos(a1) * r1 * 1.28;
          const by = cy + Math.sin(a1) * r1 * 0.7;
          ctx.strokeStyle = '#67e8f9';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(bx, by);
          ctx.stroke();
          const rr = Math.max(4, p.size * 0.56);
          const bg = ctx.createRadialGradient(bx - rr * 0.3, by - rr * 0.3, 1, bx, by, rr);
          bg.addColorStop(0, '#ffffff');
          bg.addColorStop(0.45, p.idx % 2 === 0 ? '#e2e8f0' : '#fde047');
          bg.addColorStop(1, '#0e7490');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(bx, by, rr, 0, Math.PI * 2);
          ctx.fill();
        } else if (charDef.vfxStyle === 'emerald_dice' && p.idx % 4 === 0) {
          ctx.translate(cx + p.vx * localF * 0.92, cy + p.vy * localF * 0.72 + 0.04 * localF * localF);
          ctx.rotate(p.rot + p.vrot * localF);
          drawDice3D(ctx, Math.max(18, p.size * 1.6), p.diceVal);
        } else {
          const grav = charDef.vfxStyle === 'inferno_grid' ? -0.05 : 0.03;
          const px = cx + p.vx * localF * 0.95;
          const py =
            cy + (p.vy - (charDef.vfxStyle === 'inferno_grid' ? 3.2 : 0)) * localF * 0.8 + grav * localF * localF;
          ctx.fillStyle = p.idx % 3 === 0 ? '#ffffff' : p.idx % 2 === 0 ? charDef.accentColor : charDef.themeColor;
          ctx.shadowColor = charDef.themeColor;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1.8, p.size * 0.35 * alpha), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [charDef, lowPower, settlement.isDraw]);

  const progressPct = Math.min(100, (elapsedMs / durationMs) * 100);
  const remainSec = Math.max(0, (durationMs - elapsedMs) / 1000).toFixed(1);
  const isDraw = settlement.isDraw;
  const themeColor = isDraw ? '#64748b' : charDef.themeColor;
  const accentColor = isDraw ? '#e2e8f0' : charDef.accentColor;

  // Separate winning tile from concealed hand so it pops with a 「和」 badge
  const concealedHand: TileCode[] = [...(settlement.winnerHand || [])];
  if (settlement.winningTile) {
    const idx = concealedHand.lastIndexOf(settlement.winningTile);
    if (idx >= 0) concealedHand.splice(idx, 1);
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 76,
        background: isDraw
          ? 'radial-gradient(circle, rgba(51,65,85,0.68) 0%, rgba(4,6,12,0.94) 82%)'
          : `radial-gradient(circle, ${themeColor}77 0%, rgba(4,6,12,0.92) 82%)`,
        backdropFilter: 'blur(2.5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {/* Top countdown progress bar */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 4,
          background: 'rgba(255,255,255,0.12)',
          zIndex: 30,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${progressPct}%`,
            background: `linear-gradient(90deg, ${themeColor}, ${accentColor}, #fff)`,
            boxShadow: '0 0 12px rgba(255,255,255,0.7)',
          }}
        />
      </div>

      {/* 6-character Canvas VFX background */}
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 2 }}
      />
      {!isDraw && <div className="vfx-slash-beam" />}

      {/* Authentic diagonal special_cutin banner */}
      <div
        className="vfx-slam-in"
        style={{
          position: 'relative',
          zIndex: 8,
          width: '108%',
          padding: '12px 36px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          transform: 'rotate(-2.2deg)',
          background: isDraw
            ? 'linear-gradient(90deg, transparent 0%, rgba(4,6,12,0.92) 12%, rgba(71,85,105,0.88) 50%, rgba(4,6,12,0.92) 88%, transparent 100%)'
            : `linear-gradient(90deg, transparent 0%, rgba(4,6,12,0.92) 10%, ${themeColor}dc 50%, rgba(4,6,12,0.92) 90%, transparent 100%)`,
          borderTop: `2.5px solid ${accentColor}`,
          borderBottom: `2.5px solid ${accentColor}`,
          boxShadow: `0 0 60px ${themeColor}, inset 0 0 38px rgba(0,0,0,0.52)`,
          overflow: 'hidden',
        }}
      >
        <div className="vfx-sheen-sweep" />

        {/* Real character portrait */}
        {!isDraw && (
          <div
            style={{
              position: 'relative',
              zIndex: 4,
              flexShrink: 0,
              width: 'clamp(150px, 21vw, 236px)',
              height: 'clamp(196px, 48vh, 304px)',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
              marginTop: -10,
              marginBottom: -12,
              transform: 'rotate(2.2deg)',
            }}
          >
            <img
              src={charDef.portraitUrl}
              alt={charDef.name}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                objectPosition: 'bottom center',
                filter: `drop-shadow(0 0 20px ${accentColor}) drop-shadow(0 8px 18px rgba(0,0,0,0.85))`,
              }}
            />
          </div>
        )}

        {/* Right info column (counter-rotated upright for crisp readability) */}
        <div
          style={{
            position: 'relative',
            zIndex: 4,
            flex: 1,
            maxWidth: 660,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
            transform: 'rotate(2.2deg)',
          }}
        >
          {/* Character VFX pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '3px 14px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 900,
              letterSpacing: 2.2,
              background: 'rgba(4,6,12,0.92)',
              color: accentColor,
              border: `1.5px solid ${accentColor}`,
              boxShadow: `0 0 16px ${themeColor}`,
            }}
          >
            <span>{isDraw ? '牌山耗尽' : winner?.nickname || charDef.name}</span>
            <span style={{ opacity: 0.55 }}>◆</span>
            <span>{isDraw ? '本局荒庄' : charDef.vfxName}</span>
            {loser && (
              <span
                style={{
                  fontSize: 10.5,
                  letterSpacing: 0.5,
                  padding: '1px 7px',
                  borderRadius: 999,
                  background: 'rgba(225,29,72,0.35)',
                  border: '1px solid rgba(254,205,211,0.7)',
                  color: '#ffe4e6',
                }}
              >
                放铳：{loser.nickname}
              </span>
            )}
          </div>

          <ArtCalligraphy
            label={heroWord}
            gradId={`hu-buf-${charDef.id}`}
            themeColor={themeColor}
            accentColor={accentColor}
            fontSize={heroWord.length >= 4 ? 60 : heroWord.length === 3 ? 66 : 78}
          />

          <div
            style={{
              fontSize: 13,
              fontWeight: 900,
              color: '#fff',
              padding: '2px 18px',
              background: 'linear-gradient(90deg, transparent, rgba(4,6,12,0.9), transparent)',
              textShadow: '0 2px 8px #000',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginTop: -6,
            }}
          >
            <span>{isDraw ? '「无人胡牌，准备进入下一局…」' : `「${charDef.winQuote}」`}</span>
            {!isDraw && (
              <span
                style={{
                  padding: '2px 10px',
                  borderRadius: 999,
                  background: `linear-gradient(135deg, ${themeColor}, #b45309)`,
                  border: '1px solid #fef08a',
                  color: '#fff',
                  fontWeight: 900,
                  fontSize: 12,
                  boxShadow: `0 0 14px ${themeColor}`,
                  whiteSpace: 'nowrap',
                }}
              >
                {fanSummary}
              </span>
            )}
          </div>

          {/* Winner's full hand tray */}
          {!isDraw && (
            <div
              style={{
                marginTop: 6,
                padding: '7px 12px 6px',
                background: 'rgba(6,9,16,0.86)',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: 10,
                boxShadow: '0 8px 24px rgba(0,0,0,0.72)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                maxWidth: '100%',
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  fontSize: 10.5,
                  color: '#fde68a',
                  fontWeight: 700,
                }}
              >
                <span>赢家手牌 · 完整亮牌</span>
                {settlement.winnerFlowers && settlement.winnerFlowers.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                    <span>花：</span>
                    {settlement.winnerFlowers.map((fl, i) => (
                      <MahjongTile key={`${fl}-${i}`} code={fl} size="xs" />
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  gap: 6,
                  flexWrap: 'nowrap',
                  maxWidth: '100%',
                }}
              >
                {settlement.winnerMelds && settlement.winnerMelds.length > 0 && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
                      {settlement.winnerMelds.map((m, mi) => (
                        <div key={mi} style={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
                          {m.tiles.map((t, ti) => (
                            <MahjongTile
                              key={`${mi}-${ti}-${t}`}
                              code={t}
                              size="xs"
                              faceDown={m.type === 'kong_concealed' && ti > 0 && ti < 3}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                    <div style={{ width: 1, height: 32, background: 'rgba(255,255,255,0.28)', margin: '0 2px' }} />
                  </>
                )}

                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1.5 }}>
                  {concealedHand.map((t, i) => (
                    <MahjongTile key={`h-${i}-${t}`} code={t} size="sm" />
                  ))}
                </div>

                {settlement.winningTile && (
                  <div style={{ position: 'relative', marginLeft: 6, transform: 'translateY(-4px)' }}>
                    <MahjongTile code={settlement.winningTile} size="md" highlight />
                    <div
                      style={{
                        position: 'absolute',
                        top: -8,
                        right: -7,
                        width: 18,
                        height: 18,
                        borderRadius: 999,
                        background: 'linear-gradient(135deg, #e11d48, #be123c)',
                        border: '1.5px solid #fef08a',
                        color: '#fff',
                        fontSize: 10,
                        fontWeight: 900,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.65)',
                      }}
                    >
                      和
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom status + Skip button */}
      <div
        style={{
          position: 'absolute',
          bottom: 10,
          left: 18,
          right: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          zIndex: 25,
          fontSize: 11.5,
          color: 'rgba(255,255,255,0.82)',
        }}
      >
        <span>结算将在 {remainSec}s 后展开</span>
        <button
          type="button"
          onClick={() => onCompleteRef.current()}
          style={{
            background: 'rgba(15,23,42,0.86)',
            border: '1px solid rgba(251,191,36,0.58)',
            color: '#fef08a',
            padding: '5px 14px',
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          跳过 → 直接结算
        </button>
      </div>
    </div>
  );
};
