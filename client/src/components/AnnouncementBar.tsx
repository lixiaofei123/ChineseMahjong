import React from 'react';
import { AnnouncementItem } from '@guobiao/shared';
import { Megaphone, X } from 'lucide-react';

interface AnnouncementBarProps {
  announcements: AnnouncementItem[];
  compact?: boolean;
}

export const AnnouncementBar: React.FC<AnnouncementBarProps> = ({ announcements, compact = false }) => {
  const marquees = announcements.filter((a) => a.displayTypes.includes('marquee') && a.active);
  if (marquees.length === 0) return null;

  const text = marquees.map((a) => `【${a.title}】${a.content.replace(/\n/g, ' ')}`).join('     ✦     ');

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 70,
        height: compact ? 24 : 30,
        background: 'linear-gradient(90deg, rgba(136,19,55,0.92), rgba(9,9,14,0.88), rgba(136,19,55,0.92))',
        borderBottom: '1px solid rgba(251, 191, 36, 0.55)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 10px',
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <Megaphone size={14} color="#fbbf24" style={{ flexShrink: 0, marginRight: 8 }} />
      <div style={{ flex: 1, overflow: 'hidden', fontSize: compact ? 11 : 12, color: '#fef3c7', fontWeight: 700 }}>
        <span className="marquee-track">{text}</span>
      </div>
    </div>
  );
};

interface AnnouncementModalProps {
  mode: 'popup' | 'center';
  announcements: AnnouncementItem[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
}

export const AnnouncementModal: React.FC<AnnouncementModalProps> = ({
  mode,
  announcements,
  onClose,
  onMarkRead,
}) => {
  const [selectedId, setSelectedId] = React.useState<string>(announcements[0]?.id || '');
  const selected = announcements.find((a) => a.id === selectedId) || announcements[0];

  React.useEffect(() => {
    if (selected && !selected.isRead) {
      onMarkRead(selected.id);
    }
  }, [selected?.id]);

  if (!selected) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(0,0,0,0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        className="kaiji-panel"
        style={{
          width: '100%',
          maxWidth: mode === 'popup' ? 520 : 680,
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 18px',
            borderBottom: '1px solid rgba(251,191,36,0.35)',
            background: 'linear-gradient(90deg, rgba(136,19,55,0.65), rgba(15,23,42,0.7))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 16, color: '#fde047' }}>
            <Megaphone size={18} />
            {mode === 'popup' ? '帝爱雀庄重要公告' : '公告中心'}
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#e2e8f0', cursor: 'pointer', padding: 4 }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {mode === 'center' && (
            <div
              style={{
                width: 210,
                borderRight: '1px solid rgba(251,191,36,0.2)',
                overflowY: 'auto',
                padding: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {announcements.map((ann) => (
                <button
                  key={ann.id}
                  onClick={() => {
                    setSelectedId(ann.id);
                    onMarkRead(ann.id);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    background:
                      ann.id === selected.id
                        ? 'linear-gradient(90deg, rgba(225,29,72,0.5), rgba(180,83,9,0.3))'
                        : 'rgba(255,255,255,0.04)',
                    border:
                      ann.id === selected.id
                        ? '1px solid #fbbf24'
                        : '1px solid rgba(255,255,255,0.08)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 800 }}>
                    {ann.pinned && (
                      <span style={{ background: '#e11d48', color: '#fff', fontSize: 10, padding: '0 4px' }}>置顶</span>
                    )}
                    {!ann.isRead && (
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#ef4444', display: 'inline-block' }} />
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ann.title}</span>
                  </div>
                </button>
              ))}
            </div>
          )}

          <div style={{ flex: 1, padding: 18, overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 8px', color: '#fde047', fontSize: 18 }}>{selected.title}</h3>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 12 }}>
              发布时间：{new Date(selected.createdAt).toLocaleString('zh-CN')}
            </div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 14, color: '#e2e8f0' }}>
              {selected.content}
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '10px 18px',
            borderTop: '1px solid rgba(251,191,36,0.2)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button
            className="kaiji-btn-primary"
            style={{ padding: '7px 24px', fontSize: 13 }}
            onClick={() => {
              onMarkRead(selected.id);
              onClose();
            }}
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
};
