import React, { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

export const OrientationGuard: React.FC = () => {
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const check = () => {
      setIsPortraitMobile(window.innerWidth < 520 && window.innerHeight > window.innerWidth);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  if (!isPortraitMobile || dismissed) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        background: 'rgba(9, 9, 14, 0.96)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        textAlign: 'center',
        gap: 14,
      }}
    >
      <Smartphone size={48} color="#fbbf24" style={{ transform: 'rotate(90deg)' }} />
      <div style={{ fontSize: 18, fontWeight: 900, color: '#fde047' }}>建议横屏游玩《绝命雀局》</div>
      <div style={{ fontSize: 13, color: '#cbd5e1', maxWidth: 280 }}>
        横屏状态下四家牌河、手牌触控与角色大番特效体验最佳。
      </div>
      <button
        className="kaiji-btn-secondary"
        style={{ padding: '8px 20px', fontSize: 13 }}
        onClick={() => setDismissed(true)}
      >
        继续竖屏浏览
      </button>
    </div>
  );
};
