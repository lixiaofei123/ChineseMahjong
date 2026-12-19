import React from 'react';
import { ShieldAlert } from 'lucide-react';

interface ConfirmModalProps {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}) => (
  <div
    onClick={onCancel}
    style={{
      position: 'fixed',
      inset: 0,
      zIndex: 150,
      background: 'rgba(2, 6, 12, 0.78)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 16,
    }}
  >
    <div
      onClick={(e) => e.stopPropagation()}
      className="kaiji-panel"
      style={{
        width: 380,
        maxWidth: '92vw',
        padding: '20px 22px',
        border: `2px solid ${danger ? '#f43f5e' : '#fbbf24'}`,
        boxShadow: `0 18px 48px rgba(0,0,0,0.9), 0 0 22px ${danger ? 'rgba(244,63,94,0.3)' : 'rgba(251,191,36,0.25)'}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        textAlign: 'center',
      }}
    >
      <div style={{ fontSize: 17, fontWeight: 900, color: '#fde047', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <ShieldAlert size={19} color={danger ? '#f43f5e' : '#fbbf24'} />
        <span>{title}</span>
      </div>
      <div style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.6 }}>{message}</div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
        <button className="kaiji-btn-secondary" style={{ flex: 1, padding: '8px 0', fontSize: 13 }} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          className="kaiji-btn-primary"
          style={{
            flex: 1,
            padding: '8px 0',
            fontSize: 13,
            background: danger ? 'linear-gradient(135deg, #be123c, #dc2626)' : undefined,
            borderColor: danger ? '#fda4af' : undefined,
          }}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  </div>
);
