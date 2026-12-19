import React, { useEffect, useRef } from 'react';
import { CHARACTER_MAP, GameVfxEvent, TILE_LABELS, TileCode } from '@guobiao/shared';
import { MahjongTile } from './MahjongTile';

interface TableVfxOverlayProps {
  activeVfx: GameVfxEvent | null;
  lowPower?: boolean;
}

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
    const isBig = activeVfx.type === 'special_cutin' || activeVfx.type === 'hu' || activeVfx.type === 'kong' || activeVfx.type === 'ting';
    const count = isBig ? 64 : 22;

    interface BurstParticle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      life: number;
      maxLife: number;
      color: string;
      rot: number;
    }

    const cx = w * 0.5;
    const cy = h * 0.46;
    const particles: BurstParticle[] = [];
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isBig ? 4 : 2) + Math.random() * (isBig ? 9 : 4.2);
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: (isBig ? 5 : 3) + Math.random() * 8,
        life: 0,
        maxLife: 28 + Math.random() * 28,
        color: i % 2 === 0 ? charDef.themeColor : charDef.accentColor,
        rot: Math.random() * Math.PI * 2,
      });
    }

    let rafId = 0;
    let frame = 0;
    const render = () => {
      frame++;
      ctx.clearRect(0, 0, w, h);

      if (frame < 24 && isBig) {
        ctx.save();
        ctx.strokeStyle = charDef.accentColor;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 1 - frame / 24;
        if (charDef.vfxStyle === 'crimson_lightning' || charDef.vfxStyle === 'imperial_thunder') {
          for (let b = 0; b < 5; b++) {
            ctx.beginPath();
            let lx = cx;
            let ly = cy;
            ctx.moveTo(lx, ly);
            const dir = (b / 5) * Math.PI * 2 + frame * 0.05;
            for (let seg = 0; seg < 6; seg++) {
              lx += Math.cos(dir) * 55 + (Math.random() - 0.5) * 40;
              ly += Math.sin(dir) * 55 + (Math.random() - 0.5) * 40;
              ctx.lineTo(lx, ly);
            }
            ctx.stroke();
          }
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy, frame * 18, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      let alive = false;
      for (const p of particles) {
        if (p.life >= p.maxLife) continue;
        alive = true;
        p.life++;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.96;
        p.vy *= 0.96;
        const alpha = 1 - p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + p.life * 0.08);
        ctx.fillStyle = p.color;

        if (charDef.vfxStyle === 'emerald_dice') {
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        } else if (charDef.vfxStyle === 'silver_swamp') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.6, p.size * 0.7);
          ctx.lineTo(-p.size * 0.6, p.size * 0.5);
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

  // 1. Center-Screen 1-Second Discard Tile Spotlight!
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

  // 2. Full-Screen Special Hand Cut-In (十三幺 / 大四喜 / 大三元 / 九莲宝灯 / 海底捞月 / 杠上开花 / 抢杠和)
  if (activeVfx.type === 'special_cutin') {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 80,
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'radial-gradient(circle, rgba(136,19,55,0.62) 0%, rgba(9,9,14,0.92) 85%)',
        }}
      >
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
        <div
          className="animate-cutin"
          style={{
            position: 'relative',
            width: '92%',
            maxWidth: 820,
            padding: '18px 28px',
            background: `linear-gradient(125deg, #09090e 0%, ${charDef.themeColor}dd 55%, #09090e 100%)`,
            borderTop: `4px solid ${charDef.accentColor}`,
            borderBottom: `4px solid ${charDef.accentColor}`,
            borderRadius: 8,
            boxShadow: `0 0 60px ${charDef.themeColor}`,
            display: 'flex',
            alignItems: 'center',
            gap: 20,
          }}
        >
          <img
            src={charDef.portraitUrl}
            alt={charDef.name}
            style={{
              height: 200,
              objectFit: 'contain',
              filter: `drop-shadow(0 0 18px ${charDef.accentColor})`,
            }}
          />
          <div style={{ flex: 1 }}>
            <div style={{ color: '#c084fc', fontWeight: 900, fontSize: 16, letterSpacing: 4 }}>
              沙沙… 沙沙… {charDef.vfxName}
            </div>
            <div
              style={{
                fontSize: 'clamp(28px, 5vw, 52px)',
                fontWeight: 900,
                color: '#fef08a',
                textShadow: `0 4px 18px #000, 0 0 24px ${charDef.themeColor}`,
                lineHeight: 1.15,
              }}
            >
              {activeVfx.label} !!
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#fff', marginTop: 4 }}>
              {activeVfx.subLabel || `${activeVfx.fanTotal}番 · 绝命爆发`}
            </div>
            {activeVfx.tiles && activeVfx.tiles.length > 0 && (
              <div style={{ display: 'flex', gap: 2, marginTop: 10, flexWrap: 'wrap' }}>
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

  // 3. Action Stamp (吃 / 碰 / 杠 / 补花 / 自摸 / 和牌)
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        pointerEvents: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      <div
        className="animate-stamp"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          padding: '12px 34px',
          background: `linear-gradient(135deg, rgba(9,9,14,0.94), ${charDef.themeColor}dd)`,
          border: `3px solid ${charDef.accentColor}`,
          borderRadius: 10,
          boxShadow: `0 0 36px ${charDef.themeColor}`,
        }}
      >
        <span style={{ fontSize: 11, color: charDef.accentColor, fontWeight: 800, letterSpacing: 2 }}>
          {activeVfx.nickname || charDef.name} · {charDef.vfxName}
        </span>
        <span
          style={{
            fontSize: 44,
            fontWeight: 900,
            color: '#fff',
            textShadow: `0 3px 12px #000, 0 0 18px ${charDef.accentColor}`,
          }}
        >
          {activeVfx.label}
        </span>
      </div>
    </div>
  );
};
