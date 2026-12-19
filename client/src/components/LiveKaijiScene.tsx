import React, { useEffect, useRef } from 'react';
import { CHARACTER_MAP, CharacterId } from '@guobiao/shared';

interface LiveKaijiSceneProps {
  characterId: CharacterId;
  lowPower?: boolean;
  showCharacter?: boolean;
  characterSide?: 'left' | 'center';
  children?: React.ReactNode;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  alpha: number;
  kind: 'chip' | 'ember' | 'smoke' | 'zawa';
  color: string;
}

export const LiveKaijiScene: React.FC<LiveKaijiSceneProps> = ({
  characterId,
  lowPower = false,
  showCharacter = true,
  characterSide = 'left',
  children,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const charDef = CHARACTER_MAP[characterId] || CHARACTER_MAP.kaiji;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const count = lowPower ? 16 : 38;
    const particles: Particle[] = [];
    for (let i = 0; i < count; i++) {
      const r = Math.random();
      const kind: Particle['kind'] =
        r < 0.2 ? 'chip' : r < 0.55 ? 'ember' : r < 0.8 ? 'smoke' : 'zawa';
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: kind === 'smoke' ? 0.25 + Math.random() * 0.35 : (Math.random() - 0.5) * 0.6,
        vy: kind === 'ember' ? -(0.3 + Math.random() * 0.7) : kind === 'chip' ? 0.4 + Math.random() * 0.7 : -0.25,
        size:
          kind === 'smoke'
            ? 60 + Math.random() * 90
            : kind === 'zawa'
              ? 16 + Math.random() * 14
              : kind === 'chip'
                ? 8 + Math.random() * 7
                : 2 + Math.random() * 3.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.03,
        alpha: kind === 'smoke' ? 0.08 + Math.random() * 0.08 : 0.35 + Math.random() * 0.45,
        kind,
        color: kind === 'ember' ? charDef.accentColor : charDef.themeColor,
      });
    }

    let t = 0;
    const render = () => {
      t += 0.016;
      ctx.clearRect(0, 0, width, height);

      // 1. Swaying overhead casino spotlights (lamps gently swinging!)
      const lamps = [0.22, 0.5, 0.78];
      lamps.forEach((lxRatio, idx) => {
        const sway = Math.sin(t * (0.7 + idx * 0.15) + idx) * 42;
        const originX = width * lxRatio;
        const grad = ctx.createLinearGradient(originX, 0, originX + sway, height * 0.85);
        grad.addColorStop(0, 'rgba(253, 224, 71, 0.22)');
        grad.addColorStop(0.5, 'rgba(251, 191, 36, 0.06)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(originX - 24, 0);
        ctx.lineTo(originX + 24, 0);
        ctx.lineTo(originX + 220 + sway, height * 0.9);
        ctx.lineTo(originX - 220 + sway, height * 0.9);
        ctx.closePath();
        ctx.fill();
      });

      // 2. Character-themed energy aura waves behind character
      if (showCharacter) {
        const cx = characterSide === 'left' ? width * 0.23 : width * 0.5;
        const cy = height * 0.62;
        const pulse = 1 + Math.sin(t * 2.2) * 0.12;
        const auraGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 240 * pulse);
        auraGrad.addColorStop(0, `${charDef.themeColor}55`);
        auraGrad.addColorStop(0.55, `${charDef.accentColor}1c`);
        auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, 240 * pulse, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Drifting smoke, falling gold chips, floating 沙沙… & embers
      for (const p of particles) {
        p.x += p.vx + (p.kind === 'chip' ? Math.sin(t + p.rot) * 0.35 : 0);
        p.y += p.vy;
        p.rot += p.vrot;

        if (p.y < -100) p.y = height + 60;
        if (p.y > height + 100) p.y = -40;
        if (p.x < -120) p.x = width + 80;
        if (p.x > width + 120) p.x = -80;

        ctx.save();
        ctx.globalAlpha = p.alpha * (0.75 + Math.sin(t * 2 + p.rot) * 0.25);

        if (p.kind === 'smoke') {
          const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.size);
          g.addColorStop(0, 'rgba(203, 213, 225, 0.22)');
          g.addColorStop(1, 'rgba(15, 23, 42, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'chip') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = '#f59e0b';
          ctx.strokeStyle = '#fef08a';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.65, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (p.kind === 'zawa') {
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.sin(t + p.rot) * 0.14);
          ctx.font = `900 ${Math.round(p.size)}px "PingFang SC", sans-serif`;
          ctx.fillStyle = '#c084fc';
          ctx.strokeStyle = '#09090e';
          ctx.lineWidth = 3;
          ctx.strokeText('沙沙…', 0, 0);
          ctx.fillText('沙沙…', 0, 0);
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [charDef.accentColor, charDef.themeColor, characterSide, lowPower, showCharacter]);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        backgroundColor: '#09090e',
      }}
    >
      {/* Slowly breathing / parallax background artwork */}
      <div
        style={{
          position: 'absolute',
          inset: '-2%',
          backgroundImage: 'url(/assets/bg_kaiji_hall.jpg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          filter: 'brightness(0.68) contrast(1.12)',
          animation: lowPower ? undefined : 'charBreathe 14s ease-in-out infinite',
        }}
      />

      {/* Dynamic Canvas Layer: swaying spotlights, smoke, falling chips, 沙沙…, embers */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* Living Animated Character Portrait */}
      {showCharacter && (
        <div
          style={{
            position: 'absolute',
            bottom: '-18px',
            left: characterSide === 'left' ? '2%' : '50%',
            transform: characterSide === 'left' ? undefined : 'translateX(-50%)',
            height: '86%',
            maxHeight: '560px',
            pointerEvents: 'none',
            zIndex: 2,
            ['--char-glow' as string]: charDef.themeColor,
          }}
        >
          <img
            src={charDef.portraitUrl}
            alt={charDef.name}
            className="living-character"
            style={{
              height: '100%',
              width: 'auto',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        </div>
      )}

      {/* UI Content */}
      <div style={{ position: 'relative', zIndex: 5, width: '100%', height: '100%' }}>
        {children}
      </div>
    </div>
  );
};
