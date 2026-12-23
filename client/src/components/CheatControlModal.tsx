import React, { useState } from 'react';
import {
  MahjongCheatConfig,
  MahjongCheatDealTier,
  MahjongCheatFanRoute,
} from '@guobiao/shared';
import { Shield, SlidersHorizontal, X } from 'lucide-react';
import { apiFetch } from '../api';

export const DEFAULT_CLIENT_CHEAT_CONFIG: MahjongCheatConfig = {
  dealTier: 'off',
  dealBoostPct: 100,
  drawBoostPct: 0,
  fanRoute: 'off',
  noDealIn: false,
  xrayHands: false,
};

const DEAL_TIERS: { value: MahjongCheatDealTier; label: string }[] = [
  { value: 'off', label: '关闭' },
  { value: 'good', label: '优质起手' },
  { value: 'tenpai', label: '起手听牌' },
  { value: 'tianhu', label: '起手天胡' },
];

const FAN_ROUTES: { value: MahjongCheatFanRoute; label: string }[] = [
  { value: 'off', label: '关闭倾向' },
  { value: 'thirteen_orphans', label: '十三幺 (88番)' },
  { value: 'nine_gates', label: '九莲宝灯 (88番)' },
  { value: 'big_four_winds', label: '大四喜 (88番)' },
  { value: 'big_three_dragons', label: '大三元 (88番)' },
  { value: 'all_green', label: '绿一色 (88番)' },
  { value: 'seven_shifted_pairs', label: '连七对 (88番)' },
  { value: 'all_terminals', label: '清幺九 (64番)' },
  { value: 'all_honors', label: '字一色 (64番)' },
  { value: 'little_four_winds', label: '小四喜 (64番)' },
  { value: 'little_three_dragons', label: '小三元 (64番)' },
  { value: 'full_flush', label: '清一色 (24番)' },
  { value: 'seven_pairs', label: '七对 (24番)' },
  { value: 'all_pungs', label: '碰碰和 (6番)' },
];

interface CheatControlModalProps {
  initialConfig?: MahjongCheatConfig;
  onSaved: (nextCfg: MahjongCheatConfig) => void;
  onClose: () => void;
}

export const CheatControlModal: React.FC<CheatControlModalProps> = ({
  initialConfig,
  onSaved,
  onClose,
}) => {
  const [cfg, setCfg] = useState<MahjongCheatConfig>({
    ...DEFAULT_CLIENT_CHEAT_CONFIG,
    ...(initialConfig || {}),
  });
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleSave = async () => {
    setSaving(true);
    setErrMsg('');
    try {
      const res = await apiFetch<{ ok: boolean; cheatConfig: MahjongCheatConfig }>(
        '/api/player/cheat-config',
        {
          method: 'POST',
          body: JSON.stringify(cfg),
        }
      );
      onSaved(res.cheatConfig);
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 98,
        background: 'rgba(4, 6, 14, 0.84)',
        backdropFilter: 'blur(5px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 14,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="kaiji-panel"
        style={{
          width: 'min(480px, 95vw)',
          padding: '15px 18px',
          borderRadius: 12,
          border: '1.5px solid #f59e0b',
          background: 'linear-gradient(165deg, rgba(18,16,28,0.98), rgba(8,10,16,0.99))',
          boxShadow: '0 20px 54px rgba(0,0,0,0.88), 0 0 24px rgba(245,158,11,0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: 11,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(251,191,36,0.28)', paddingBottom: 7 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#fde047', fontWeight: 900, fontSize: 15 }}>
            <SlidersHorizontal size={16} color="#fbbf24" />
            <span>麻将作弊控制台</span>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(148,163,184,0.35)', borderRadius: 6, color: '#cbd5e1', padding: '3px 6px', cursor: 'pointer' }}
          >
            <X size={15} />
          </button>
        </div>

        {/* 1. Deal Tier */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#cbd5e1' }}>1. 起手配牌档位（下一局生效）</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {DEAL_TIERS.map((t) => {
              const active = cfg.dealTier === t.value;
              return (
                <button
                  key={t.value}
                  onClick={() => setCfg((prev) => ({ ...prev, dealTier: t.value }))}
                  style={{
                    padding: '6px 4px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    fontWeight: 900,
                    cursor: 'pointer',
                    border: active ? '1.5px solid #fef08a' : '1px solid rgba(148,163,184,0.3)',
                    background: active ? 'linear-gradient(90deg, #b45309, #e11d48)' : 'rgba(15,23,42,0.85)',
                    color: active ? '#fff' : '#cbd5e1',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 800 }}>
              <span style={{ color: '#94a3b8' }}>起手配牌触发概率（{cfg.dealTier === 'off' ? '仅对选了大番路线生效' : '命中后发目标牌型'}）</span>
              <span style={{ color: '#fde047' }}>{cfg.dealBoostPct ?? 100}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={cfg.dealBoostPct ?? 100}
              onChange={(e) => setCfg((prev) => ({ ...prev, dealBoostPct: Number(e.target.value) }))}
              style={{ width: '100%', accentColor: '#e11d48', cursor: 'pointer' }}
            />
          </div>

        {/* 2. Draw Boost Slider */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800 }}>
            <span style={{ color: '#cbd5e1' }}>2. 摸牌进张加权（听牌时优先自摸）</span>
            <span style={{ color: '#fde047' }}>{cfg.drawBoostPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={cfg.drawBoostPct}
            onChange={(e) => setCfg((prev) => ({ ...prev, drawBoostPct: Number(e.target.value) }))}
            style={{ width: '100%', accentColor: '#f59e0b', cursor: 'pointer' }}
          />
        </div>

        {/* 3. Fan Route Select */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#cbd5e1', whiteSpace: 'nowrap' }}>3. 大番路线倾向</span>
          <select
            value={cfg.fanRoute}
            onChange={(e) => setCfg((prev) => ({ ...prev, fanRoute: e.target.value as MahjongCheatFanRoute }))}
            style={{
              flex: 1,
              maxWidth: 220,
              padding: '6px 8px',
              borderRadius: 7,
              background: '#0f172a',
              border: '1px solid rgba(251,191,36,0.5)',
              color: '#fef08a',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {FAN_ROUTES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        {/* 4 & 5. Toggles: No-Deal-In & X-Ray Hands */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            onClick={() => setCfg((prev) => ({ ...prev, noDealIn: !prev.noDealIn }))}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 12,
              fontWeight: 900,
              border: cfg.noDealIn ? '1.5px solid #34d399' : '1px solid rgba(148,163,184,0.3)',
              background: cfg.noDealIn ? 'rgba(6,95,70,0.45)' : 'rgba(15,23,42,0.8)',
              color: cfg.noDealIn ? '#a7f3d0' : '#94a3b8',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Shield size={13} /> 防点炮护盾
            </span>
            <span>{cfg.noDealIn ? '开' : '关'}</span>
          </button>

          <button
            onClick={() => setCfg((prev) => ({ ...prev, xrayHands: !prev.xrayHands }))}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 12,
              fontWeight: 900,
              border: cfg.xrayHands ? '1.5px solid #38bdf8' : '1px solid rgba(148,163,184,0.3)',
              background: cfg.xrayHands ? 'rgba(14,116,144,0.45)' : 'rgba(15,23,42,0.8)',
              color: cfg.xrayHands ? '#bae6fd' : '#94a3b8',
            }}
          >
            <span>透视他家手牌</span>
            <span>{cfg.xrayHands ? '开' : '关'}</span>
          </button>
        </div>

        {errMsg && <div style={{ fontSize: 11.5, color: '#fda4af', textAlign: 'center' }}>{errMsg}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 10, marginTop: 2 }}>
          <button className="kaiji-btn-secondary" style={{ padding: '8px 0', fontSize: 13 }} onClick={onClose}>
            取消
          </button>
          <button
            className="kaiji-btn-primary"
            disabled={saving}
            style={{ padding: '8px 0', fontSize: 13 }}
            onClick={handleSave}
          >
            {saving ? '保存中…' : '保存并立即生效'}
          </button>
        </div>
      </div>
    </div>
  );
};
