import React, { useEffect, useState } from 'react';
import { Maximize2, RotateCw, Smartphone } from 'lucide-react';

export const OrientationGuard: React.FC = () => {
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const check = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isCoarsePointer =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent);
      const portrait = h > w && (w <= 900 || isCoarsePointer || isMobileUa);
      setIsPortraitMobile(portrait);
      if (!portrait) {
        setDismissed(false);
      }
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  const tryLandscapeFullscreen = async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      const orient = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      if (orient?.lock) {
        await orient.lock('landscape');
      }
    } catch {
      // iOS Safari / non-fullscreen browsers require manual rotation
    }
  };

  if (!isPortraitMobile || dismissed) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        background: 'radial-gradient(circle at 50% 35%, rgba(136,19,55,0.45), rgba(9,9,14,0.98) 72%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        textAlign: 'center',
        gap: 16,
      }}
    >
      <div
        className="kaiji-panel"
        style={{
          maxWidth: 340,
          width: '100%',
          padding: '26px 22px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
        }}
      >
        <div style={{ position: 'relative', width: 72, height: 72, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Smartphone
            size={52}
            color="#fde047"
            style={{
              animation: 'phoneRotateHint 2.2s ease-in-out infinite',
            }}
          />
          <RotateCw size={22} color="#e11d48" style={{ position: 'absolute', bottom: 4, right: 4 }} />
        </div>

        <div style={{ fontSize: 20, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
          请将手机横屏游玩
        </div>
        <div style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.6 }}>
          当前检测到竖屏状态。请关闭手机「竖屏锁定」并将屏幕旋转至横屏，以获得完整的四家牌桌、手牌触控与角色大番特效体验。
        </div>

        <button
          className="kaiji-btn-primary"
          style={{
            width: '100%',
            padding: '10px 0',
            fontSize: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          }}
          onClick={tryLandscapeFullscreen}
        >
          <Maximize2 size={15} />
          <span>尝试一键全屏横屏</span>
        </button>

        <button
          onClick={() => setDismissed(true)}
          style={{
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            fontSize: 12,
            textDecoration: 'underline',
            cursor: 'pointer',
            marginTop: 2,
          }}
        >
          暂不旋转，继续竖屏浏览
        </button>
      </div>
    </div>
  );
};
