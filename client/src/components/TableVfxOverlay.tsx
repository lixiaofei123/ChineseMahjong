import React, { useEffect, useRef } from 'react';
import { CHARACTER_MAP, GameVfxEvent, TILE_LABELS, TileCode } from '@guobiao/shared';
import { MahjongTile } from './MahjongTile';

interface TableVfxOverlayProps {
  activeVfx: GameVfxEvent | null;
  lowPower?: boolean;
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
  jitter: number
) {
  const pts = [{ x: x1, y: y1 }];
  const segs = 8;
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    pts.push({
      x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
      y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
    });
  }
  pts.push({ x: x2, y: y2 });
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = outerColor;
  ctx.lineWidth = width * 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = outerColor;
  ctx.shadowBlur = 24;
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
  ctx.lineWidth = 1.8;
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
    ctx.shadowBlur = 14;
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

const ArtCalligraphyText: React.FC<{
  label: string;
  gradId: string;
  themeColor: string;
  accentColor: string;
  fontSize?: number;
}> = ({ label, gradId, themeColor, accentColor, fontSize = 86 }) => (
  <svg
    viewBox="0 0 600 132"
    style={{ width: '94%', maxWidth: 560, height: 112, overflow: 'visible', position: 'relative', zIndex: 3 }}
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
        <feDropShadow dx="3" dy="8" stdDeviation="3" floodColor="#000000" floodOpacity="0.98" />
        <feDropShadow dx="0" dy="0" stdDeviation="12" floodColor={themeColor} floodOpacity="1" />
        <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor={accentColor} floodOpacity="0.95" />
      </filter>
    </defs>
    <g transform="skewX(-15) translate(36, 0)">
      <text
        x="300"
        y="96"
        textAnchor="middle"
        fontFamily="'STKaiti','Kaiti SC','KaiTi','Songti SC','PingFang SC',serif"
        fontWeight="900"
        fontSize={fontSize}
        letterSpacing="12"
        fill="#000"
        stroke="#000"
        strokeWidth="18"
        strokeLinejoin="round"
        paintOrder="stroke fill"
        filter={`url(#${gradId}-glow)`}
      >
        {label}
      </text>
      <text
        x="300"
        y="94"
        textAnchor="middle"
        fontFamily="'STKaiti','Kaiti SC','KaiTi','Songti SC','PingFang SC',serif"
        fontWeight="900"
        fontSize={fontSize}
        letterSpacing="12"
        fill={`url(#${gradId})`}
        stroke={themeColor}
        strokeWidth="5"
        strokeLinejoin="round"
        paintOrder="stroke fill"
      >
        {label}
      </text>
      <text
        x="300"
        y="94"
        textAnchor="middle"
        fontFamily="'STKaiti','Kaiti SC','KaiTi','Songti SC','PingFang SC',serif"
        fontWeight="900"
        fontSize={fontSize}
        letterSpacing="12"
        fill={`url(#${gradId})`}
        stroke={accentColor}
        strokeWidth="1.8"
        strokeLinejoin="round"
        paintOrder="stroke fill"
      >
        {label}
      </text>
    </g>
  </svg>
);

export const TableVfxOverlay: React.FC<TableVfxOverlayProps> = ({ activeVfx, lowPower = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!activeVfx || lowPower) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = (canvas.width = window.innerWidth);
    const h = (canvas.height = window.innerHeight);
    const charDef = CHARACTER_MAP[activeVfx.characterId] || CHARACTER_MAP.kaiji;
    const isDiscard = activeVfx.type === 'discard';
    const isBig =
      activeVfx.type === 'special_cutin' ||
      activeVfx.type === 'hu' ||
      activeVfx.type === 'kong' ||
      activeVfx.type === 'ting';
    const cx = w * 0.5;
    const cy = h * 0.48;

    const count = isDiscard ? 18 : isBig ? 86 : 36;
    const particles = Array.from({ length: count }, (_, i) => {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isBig ? 2.5 : 1.5) + Math.random() * (isBig ? 11.5 : 5.2);
      return {
        x: cx + (Math.random() - 0.5) * 32,
        y: cy + (Math.random() - 0.5) * 24,
        px: cx,
        py: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (charDef.vfxStyle === 'inferno_grid' ? 4.2 : 0),
        size: (isBig ? 6 : 4) + Math.random() * (isBig ? 14 : 8),
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.24,
        life: 0,
        maxLife: 44 + Math.random() * 44,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? charDef.accentColor : charDef.themeColor,
        diceVal: [4, 5, 6][i % 3],
        angle: (i % 3) * ((Math.PI * 2) / 3) + Math.random() * 0.25,
        radius: 14 + Math.random() * 34,
        orbitSpd: 0.085 + Math.random() * 0.06,
      };
    });

    const flames = Array.from({ length: 22 }, (_, i) => ({
      x: (i / 21) * w,
      h: 60 + Math.random() * 140,
      w: 44 + Math.random() * 58,
      phase: Math.random() * Math.PI * 2,
    }));

    let rafId = 0;
    let frame = 0;
    const maxFrames = isDiscard ? 42 : 96;

    const render = () => {
      frame++;
      ctx.clearRect(0, 0, w, h);

      if (!isDiscard) {
        const fade = Math.max(0, 1 - frame / maxFrames);

        // Dual counter-rotating arcane/geometric rings
        if (isBig) {
          ctx.save();
          ctx.globalAlpha = fade * 0.62;
          drawRunicRing(ctx, cx, cy, 118 + frame * 1.4, frame * 0.032, charDef.accentColor, [12, 8]);
          drawRunicRing(ctx, cx, cy, 88 + frame * 0.9, -frame * 0.048, charDef.themeColor, [24, 10]);
          ctx.restore();
        }

        // Character-specific signature background layer
        if (charDef.vfxStyle === 'crimson_lightning') {
          if (isBig) drawCrackedGlass(ctx, cx, cy, Math.max(0, 0.72 - frame / 76));
          ctx.save();
          ctx.globalAlpha = Math.max(0, 0.52 - frame / 85);
          for (let i = 0; i < 40; i++) {
            const a = (i / 40) * Math.PI * 2 + frame * 0.015;
            ctx.strokeStyle = i % 3 === 0 ? '#fef08a' : '#fecdd3';
            ctx.lineWidth = i % 4 === 0 ? 3.2 : 1.1;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * 130, cy + Math.sin(a) * 86);
            ctx.lineTo(cx + Math.cos(a) * w * 0.85, cy + Math.sin(a) * h * 0.95);
            ctx.stroke();
          }
          ctx.restore();
          if (frame < 44) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, 1 - frame / 44);
            const bolts = isBig ? 6 : 3;
            for (let b = 0; b < bolts; b++) {
              const a = (b / bolts) * Math.PI * 2 + frame * 0.08;
              drawLightning(
                ctx,
                cx,
                cy,
                cx + Math.cos(a) * w * 0.56,
                cy + Math.sin(a) * h * 0.62,
                b % 2 ? '#fbbf24' : '#e11d48',
                '#ffffff',
                isBig ? 3.4 : 2.2,
                52
              );
            }
            ctx.restore();
          }
        } else if (charDef.vfxStyle === 'violet_chains') {
          ctx.save();
          ctx.globalAlpha = fade * 0.84;
          const p = Math.min(1, frame / 13);
          drawChainLine(ctx, -30, -20, cx - 50, cy + 50, p, '#7e22ce', '#fbbf24');
          drawChainLine(ctx, w + 30, -20, cx + 50, cy + 50, p, '#7e22ce', '#fbbf24');
          drawChainLine(ctx, -30, h + 20, cx - 60, cy - 40, p, '#9333ea', '#fde047');
          drawChainLine(ctx, w + 30, h + 20, cx + 60, cy - 40, p, '#9333ea', '#fde047');
          if (isBig) {
            drawChainLine(ctx, cx, -30, cx, cy - 40, p, '#a855f7', '#fbbf24');
            drawChainLine(ctx, cx, h + 30, cx, cy + 40, p, '#a855f7', '#fbbf24');
            drawChainLine(ctx, -30, cy, cx - 140, cy, p, '#7e22ce', '#fef08a');
            drawChainLine(ctx, w + 30, cy, cx + 140, cy, p, '#7e22ce', '#fef08a');
          }
          ctx.restore();
        } else if (charDef.vfxStyle === 'emerald_dice') {
          ctx.save();
          ctx.globalAlpha = fade * 0.82;
          for (let r = 0; r < (isBig ? 4 : 2); r++) {
            const rad = frame * 7.2 - r * 32;
            if (rad <= 0) continue;
            ctx.beginPath();
            ctx.arc(cx, cy, rad, 0, Math.PI * 2);
            ctx.strokeStyle = r % 2 === 0 ? '#bef264' : '#10b981';
            ctx.lineWidth = 4;
            ctx.shadowColor = '#10b981';
            ctx.shadowBlur = 16;
            ctx.stroke();
          }
          ctx.restore();
        } else if (charDef.vfxStyle === 'inferno_grid') {
          ctx.save();
          ctx.globalAlpha = fade * 0.78;
          for (const fl of flames) {
            const fh = fl.h * (0.75 + Math.sin(frame * 0.22 + fl.phase) * 0.32);
            const fg = ctx.createLinearGradient(fl.x, h, fl.x, h - fh);
            fg.addColorStop(0, '#fef08a');
            fg.addColorStop(0.35, '#f97316');
            fg.addColorStop(0.75, '#dc2626aa');
            fg.addColorStop(1, 'transparent');
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.moveTo(fl.x - fl.w / 2, h);
            ctx.quadraticCurveTo(fl.x, h - fh * 1.15, fl.x + fl.w / 2, h);
            ctx.closePath();
            ctx.fill();
          }
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 1.6;
          for (let x = -5; x <= 5; x++) {
            ctx.beginPath();
            ctx.moveTo(cx + x * 28, cy + 8);
            ctx.lineTo(cx + x * 135, h + 10);
            ctx.stroke();
          }
          ctx.restore();
        } else if (charDef.vfxStyle === 'silver_swamp') {
          ctx.save();
          ctx.globalAlpha = fade * 0.8;
          for (let r = 0; r < (isBig ? 5 : 2); r++) {
            const rx = ((frame * 5.6 + r * 48) % 310) + 28;
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx * 1.48, rx * 0.62, 0, 0, Math.PI * 2);
            ctx.strokeStyle = r % 2 === 0 ? '#22d3ee' : '#f1f5f9';
            ctx.lineWidth = 2.6;
            ctx.shadowColor = '#06b6d4';
            ctx.shadowBlur = 12;
            ctx.stroke();
          }
          ctx.restore();
        } else if (charDef.vfxStyle === 'imperial_thunder') {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(frame * 0.022);
          ctx.globalAlpha = fade * 0.66;
          for (let i = 0; i < 20; i++) {
            const a = (i / 20) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * 38, Math.sin(a) * 38);
            ctx.lineTo(Math.cos(a) * 380, Math.sin(a) * 380);
            ctx.strokeStyle = i % 2 === 0 ? '#fef08a' : '#d97706';
            ctx.lineWidth = i % 2 === 0 ? 6 : 2.2;
            ctx.stroke();
          }
          ctx.restore();
          if (frame < 48) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, 1 - frame / 48);
            drawLightning(ctx, cx - 220, -10, cx - 120, h + 10, '#d97706', '#ffffff', 4.5, 48);
            if (isBig) drawLightning(ctx, cx, -10, cx, h + 10, '#fbbf24', '#ffffff', 5.2, 54);
            drawLightning(ctx, cx + 220, -10, cx + 120, h + 10, '#d97706', '#fef08a', 4.5, 48);
            ctx.restore();
          }
        }
      }

      // Particle burst layer
      let alive = !isDiscard && frame < maxFrames;
      for (const p of particles) {
        if (p.life >= p.maxLife) continue;
        alive = true;
        p.life++;
        const alpha = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;

        if (!isDiscard && charDef.vfxStyle === 'silver_swamp') {
          p.px = cx + Math.cos(p.angle) * p.radius * 1.28;
          p.py = cy + Math.sin(p.angle) * p.radius * 0.72;
          p.angle += p.orbitSpd;
          p.radius += 5.8;
          const bx = cx + Math.cos(p.angle) * p.radius * 1.28;
          const by = cy + Math.sin(p.angle) * p.radius * 0.72;
          ctx.strokeStyle = '#67e8f9';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(bx, by);
          ctx.stroke();
          const rr = Math.max(4, p.size * 0.6);
          const bg = ctx.createRadialGradient(bx - rr * 0.3, by - rr * 0.3, 1, bx, by, rr);
          bg.addColorStop(0, '#ffffff');
          bg.addColorStop(0.45, p.life % 2 === 0 ? '#e2e8f0' : '#fde047');
          bg.addColorStop(1, '#0e7490');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(bx, by, rr, 0, Math.PI * 2);
          ctx.fill();
        } else if (!isDiscard && charDef.vfxStyle === 'emerald_dice') {
          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.96;
          p.vy *= 0.96;
          p.rot += p.vrot;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          drawDice3D(ctx, Math.max(16, p.size * 1.7), p.diceVal);
        } else {
          p.px = p.x;
          p.py = p.y;
          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.955;
          p.vy *= 0.955;
          p.rot += p.vrot;
          if (!isDiscard) {
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(1.2, p.size * 0.22);
            ctx.beginPath();
            ctx.moveTo(p.px, p.py);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.5, 0);
          ctx.lineTo(0, p.size);
          ctx.lineTo(-p.size * 0.5, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      if (alive) rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [activeVfx, lowPower]);

  if (!activeVfx) return null;
  const charDef = CHARACTER_MAP[activeVfx.characterId] || CHARACTER_MAP.kaiji;
  const gradId = `vfx-grad-${charDef.id}-${activeVfx.id}`;
  const displayLabel = activeVfx.label || '';

  // 1. Center-Screen 1-Second Discard Tile Spotlight (kept intact!)
  if (activeVfx.type === 'discard' && activeVfx.tile) {
    const label = TILE_LABELS[activeVfx.tile] || activeVfx.tile;
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 58,
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
        <div
          key={activeVfx.id}
          className="animate-discard-spotlight"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
            padding: '12px 22px',
            background: 'linear-gradient(155deg, rgba(14,15,22,0.94), rgba(30,10,18,0.92))',
            border: `2px solid ${charDef.accentColor}`,
            borderRadius: 10,
            boxShadow: `0 0 36px ${charDef.themeColor}, 0 8px 28px rgba(0,0,0,0.85)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#fef08a', fontWeight: 900 }}>
            <img
              src={charDef.avatarUrl}
              alt={charDef.name}
              style={{ width: 22, height: 22, objectFit: 'cover', objectPosition: 'top', borderRadius: 4, border: `1px solid ${charDef.accentColor}` }}
            />
            <span>{activeVfx.nickname || charDef.name} 打出</span>
          </div>
          <MahjongTile code={activeVfx.tile} size="xl" highlight />
          <div style={{ fontSize: 18, fontWeight: 900, color: '#fff', letterSpacing: 2 }}>{label}</div>
        </div>
      </div>
    );
  }

  // 2. Full-Screen Special Hand Cut-In (V3 Luxury VFX + Beveled Calligraphy Art Typography)
  if (activeVfx.type === 'special_cutin') {
    return (
      <div
        key={activeVfx.id}
        className="vfx-flash-layer"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 80,
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: `radial-gradient(circle, ${charDef.themeColor}77 0%, rgba(4,6,12,0.92) 82%)`,
          overflow: 'hidden',
        }}
      >
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
        <div className="vfx-slash-beam" />
        <div
          className="vfx-slam-in"
          style={{
            position: 'relative',
            zIndex: 8,
            width: '104%',
            padding: '16px 24px',
            background: `linear-gradient(90deg, transparent 0%, rgba(4,6,12,0.92) 12%, ${charDef.themeColor}dd 50%, rgba(4,6,12,0.92) 88%, transparent 100%)`,
            borderTop: `2.5px solid ${charDef.accentColor}`,
            borderBottom: `2.5px solid ${charDef.accentColor}`,
            boxShadow: `0 0 60px ${charDef.themeColor}, inset 0 0 36px rgba(0,0,0,0.5)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 18,
            transform: 'rotate(-2.5deg)',
            overflow: 'hidden',
          }}
        >
          <div className="vfx-sheen-sweep" />
          <img
            src={charDef.portraitUrl}
            alt={charDef.name}
            style={{
              height: 180,
              objectFit: 'contain',
              filter: `drop-shadow(0 0 22px ${charDef.accentColor})`,
              position: 'relative',
              zIndex: 3,
            }}
          />
          <div style={{ flex: 1, maxWidth: 560, display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative', zIndex: 3 }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '3px 14px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 900,
                letterSpacing: 3,
                background: 'rgba(4,6,12,0.92)',
                color: charDef.accentColor,
                border: `1.5px solid ${charDef.accentColor}`,
                boxShadow: `0 0 16px ${charDef.themeColor}`,
              }}
            >
              <span>{activeVfx.nickname || charDef.name}</span>
              <span style={{ opacity: 0.55 }}>◆</span>
              <span>{charDef.vfxName}</span>
            </div>
            <ArtCalligraphyText
              label={displayLabel}
              gradId={gradId}
              themeColor={charDef.themeColor}
              accentColor={charDef.accentColor}
              fontSize={72}
            />
            <div
              style={{
                fontSize: 15,
                fontWeight: 900,
                color: '#fff',
                marginTop: -6,
                padding: '3px 18px',
                background: 'linear-gradient(90deg, transparent, rgba(4,6,12,0.9), transparent)',
                textShadow: '0 2px 8px #000',
              }}
            >
              {activeVfx.subLabel || `${activeVfx.fanTotal}番 · 绝命爆发`}
            </div>
            {activeVfx.tiles && activeVfx.tiles.length > 0 && (
              <div style={{ display: 'flex', gap: 2, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                {activeVfx.tiles.slice(0, 14).map((t, i) => (
                  <MahjongTile key={`${t}-${i}`} code={t as TileCode} size="xs" highlight />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. Action Stamp (吃 / 碰 / 杠 / 听 / 补花 / 自摸 / 和牌 — V3 Luxury VFX + Calligraphy Art Typography)
  return (
    <div
      key={activeVfx.id}
      className={activeVfx.type === 'hu' || activeVfx.type === 'kong' || activeVfx.type === 'ting' ? 'vfx-flash-layer' : undefined}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        pointerEvents: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      {(activeVfx.type === 'hu' || activeVfx.type === 'kong' || activeVfx.type === 'ting') && (
        <div className="vfx-slash-beam" />
      )}
      <div
        className="vfx-slam-in"
        style={{
          position: 'relative',
          zIndex: 9,
          width: '108%',
          padding: '10px 0 8px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          transform: 'rotate(-2.5deg)',
          background: `linear-gradient(90deg, transparent 0%, rgba(4,6,12,0.9) 16%, ${charDef.themeColor}d8 50%, rgba(4,6,12,0.9) 84%, transparent 100%)`,
          borderTop: `2px solid ${charDef.accentColor}`,
          borderBottom: `2px solid ${charDef.accentColor}`,
          boxShadow: `0 0 54px ${charDef.themeColor}, inset 0 0 30px rgba(0,0,0,0.45)`,
          overflow: 'hidden',
        }}
      >
        <div className="vfx-sheen-sweep" />
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '2px 14px',
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 900,
            letterSpacing: 3,
            background: 'rgba(4,6,12,0.92)',
            color: charDef.accentColor,
            border: `1.5px solid ${charDef.accentColor}`,
            boxShadow: `0 0 14px ${charDef.themeColor}`,
            marginBottom: -4,
            position: 'relative',
            zIndex: 4,
          }}
        >
          <span>{activeVfx.nickname || charDef.name}</span>
          <span style={{ opacity: 0.55 }}>◆</span>
          <span>{charDef.vfxName}</span>
        </div>
        <ArtCalligraphyText
          label={displayLabel}
          gradId={gradId}
          themeColor={charDef.themeColor}
          accentColor={charDef.accentColor}
          fontSize={displayLabel.length >= 3 ? 68 : 88}
        />
        {(activeVfx.type === 'chi' || activeVfx.type === 'pong' || activeVfx.type === 'kong') &&
          activeVfx.meldTiles &&
          activeVfx.meldTiles.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                marginTop: -2,
                marginBottom: 4,
                padding: '5px 14px',
                borderRadius: 8,
                background: 'rgba(4, 6, 14, 0.72)',
                border: `1px solid ${charDef.accentColor}88`,
                position: 'relative',
                zIndex: 5,
                transform: 'rotate(2.5deg)',
              }}
            >
              {activeVfx.meldTiles.map((mt, mIdx) => {
                const isConcealed = Boolean(activeVfx.concealedKong);
                const isClaimed =
                  !isConcealed &&
                  activeVfx.type === 'chi' &&
                  activeVfx.highlightTile === mt;
                return (
                  <div
                    key={`vfx-mt-${mIdx}-${mt}`}
                    style={{
                      transform: isClaimed ? 'translateY(-5px) scale(1.08)' : undefined,
                      filter: isClaimed
                        ? 'drop-shadow(0 0 12px #fde047) drop-shadow(0 0 22px #f59e0b)'
                        : undefined,
                    }}
                  >
                    <MahjongTile
                      code={isConcealed ? undefined : mt}
                      faceDown={isConcealed}
                      size="md"
                      highlight={isClaimed || (!isConcealed && activeVfx.type !== 'chi')}
                    />
                  </div>
                );
              })}
            </div>
          )}
        {activeVfx.type === 'hu' && (
          <div
            style={{
              marginTop: -6,
              padding: '3px 18px',
              fontSize: 13,
              fontWeight: 900,
              color: '#fff',
              background: 'linear-gradient(90deg, transparent, rgba(4,6,12,0.9), transparent)',
              textShadow: '0 2px 8px #000',
              position: 'relative',
              zIndex: 4,
            }}
          >
            「{charDef.winQuote}」
          </div>
        )}
      </div>
    </div>
  );
};
