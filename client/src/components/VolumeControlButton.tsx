import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Volume1, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';

interface VolumeControlButtonProps {
  compact?: boolean;
}

export const VolumeControlButton: React.FC<VolumeControlButtonProps> = ({ compact = false }) => {
  const [open, setOpen] = useState(false);
  const [volume, setVolume] = useState(() => soundEngine.getVolume());
  const [smartDuck, setSmartDuck] = useState(() => soundEngine.isSmartDucking());
  const [isDuckingNow, setIsDuckingNow] = useState(() => soundEngine.isCurrentlyDucking());
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return soundEngine.subscribe((st) => {
      setVolume(st.volume);
      setSmartDuck(st.smartDucking);
      setIsDuckingNow(st.isDucking);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('touchstart', onDocClick, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('touchstart', onDocClick);
    };
  }, [open]);

  const iconSize = compact ? 14 : 15;
  const Icon = volume <= 0 ? VolumeX : volume <= 45 ? Volume1 : Volume2;

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex', zIndex: open ? 130 : undefined }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="kaiji-btn-secondary"
        title="调节游戏音效音量（不影响语音通话）"
        style={{
          padding: compact ? '5px 8px' : '5px 9px',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          borderColor: volume <= 0 ? 'rgba(248,113,113,0.75)' : isDuckingNow ? '#38bdf8' : undefined,
        }}
      >
        <Icon size={iconSize} color={volume <= 0 ? '#f87171' : '#fbbf24'} />
        <span style={{ fontSize: 11, fontWeight: 800, color: volume <= 0 ? '#fca5a5' : '#fde047', fontVariantNumeric: 'tabular-nums' }}>
          {volume <= 0 ? '静音' : `${volume}%`}
        </span>
        {smartDuck && volume > 0 && (
          <span
            style={{
              fontSize: 9,
              fontWeight: 900,
              padding: '0 3px',
              borderRadius: 3,
              background: isDuckingNow ? '#0284c7' : 'rgba(56,189,248,0.22)',
              color: isDuckingNow ? '#fff' : '#7dd3fc',
              border: '1px solid rgba(56,189,248,0.55)',
              lineHeight: '14px',
            }}
          >
            智
          </span>
        )}
      </button>

      {open && (
        <div
          className="kaiji-panel"
          style={{
            position: 'absolute',
            top: 'calc(100% + 7px)',
            right: 0,
            width: 244,
            padding: '11px 13px',
            zIndex: 140,
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
            border: '1.5px solid rgba(251,191,36,0.75)',
            boxShadow: '0 16px 40px rgba(0,0,0,0.85), 0 0 18px rgba(251,191,36,0.18)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, fontWeight: 900, color: '#fde047' }}>游戏音效音量</span>
            <span style={{ fontSize: 12.5, fontWeight: 900, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
              {volume <= 0 ? '已静音' : `${volume}%`}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <button
              type="button"
              onClick={() => {
                soundEngine.toggleMute();
                if (soundEngine.getVolume() > 0) soundEngine.playMyTurnChime();
              }}
              title="一键静音 / 恢复"
              style={{
                width: 28,
                height: 28,
                borderRadius: 6,
                border: `1px solid ${volume <= 0 ? 'rgba(248,113,113,0.6)' : 'rgba(255,255,255,0.18)'}`,
                background: 'rgba(255,255,255,0.06)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Icon size={15} color={volume <= 0 ? '#f87171' : '#fde047'} />
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => soundEngine.setVolume(Number(e.target.value))}
              onMouseUp={() => {
                if (soundEngine.getVolume() > 0) soundEngine.playTileClick();
              }}
              onTouchEnd={() => {
                if (soundEngine.getVolume() > 0) soundEngine.playTileClick();
              }}
              style={{
                flex: 1,
                accentColor: '#fbbf24',
                cursor: 'pointer',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
            {[
              { label: '静音', val: 0 },
              { label: '小声', val: 35 },
              { label: '适中', val: 80 },
              { label: '最大', val: 100 },
            ].map((p) => {
              const active = volume === p.val;
              return (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => {
                    soundEngine.setVolume(p.val);
                    if (p.val > 0) soundEngine.playMyTurnChime();
                  }}
                  style={{
                    padding: '4px 0',
                    borderRadius: 5,
                    border: `1px solid ${active ? '#fbbf24' : 'rgba(255,255,255,0.14)'}`,
                    background: active ? 'rgba(251,191,36,0.22)' : 'rgba(255,255,255,0.05)',
                    color: active ? '#fef08a' : '#cbd5e1',
                    fontSize: 11,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Smart Auto-Ducking Toggle (Default ON) */}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 8px',
              borderRadius: 6,
              background: smartDuck ? 'rgba(14,165,233,0.14)' : 'rgba(255,255,255,0.04)',
              border: `1px solid ${smartDuck ? 'rgba(56,189,248,0.5)' : 'rgba(255,255,255,0.1)'}`,
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontSize: 11.5, fontWeight: 800, color: smartDuck ? '#7dd3fc' : '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Sparkles size={12} color="#38bdf8" /> 智能模式 {isDuckingNow ? '· 避让中' : ''}
              </span>
              <span style={{ fontSize: 9.5, color: '#94a3b8' }}>
                语音有人说话自动降音，停顿后恢复
              </span>
            </div>
            <input
              type="checkbox"
              checked={smartDuck}
              onChange={(e) => soundEngine.setSmartDucking(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: '#38bdf8', cursor: 'pointer', flexShrink: 0 }}
            />
          </label>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1px solid rgba(255,255,255,0.08)',
              paddingTop: 6,
              fontSize: 10,
              color: '#94a3b8',
            }}
          >
            <span>不影响语音通话音量</span>
            <button
              type="button"
              onClick={() => {
                if (soundEngine.getVolume() <= 0) soundEngine.setVolume(80);
                soundEngine.playMyTurnChime();
              }}
              style={{
                padding: '2px 8px',
                borderRadius: 4,
                border: '1px solid rgba(56,189,248,0.5)',
                background: 'rgba(14,165,233,0.16)',
                color: '#7dd3fc',
                fontSize: 10.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              试听
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
