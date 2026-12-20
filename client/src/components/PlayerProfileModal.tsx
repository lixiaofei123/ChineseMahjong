import React, { useEffect, useState } from 'react';
import { CHARACTER_MAP, CharacterId } from '@guobiao/shared';
import { Coins, Sparkles, Trophy, X } from 'lucide-react';
import { apiFetch } from '../api';

export interface PublicPlayerProfileData {
  userId: string;
  nickname: string;
  characterId: CharacterId;
  rankName: string;
  coins: number;
  totalGames: number;
  totalWins: number;
  selfDrawWins: number;
  winRate: number;
  selfDrawRate: number;
  highestFan: number;
  highestFanName: string;
  createdAt: string;
}

interface PlayerProfileModalProps {
  userId: string;
  onClose: () => void;
}

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({ userId, onClose }) => {
  const [data, setData] = useState<PublicPlayerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ profile: PublicPlayerProfileData }>(`/api/player/profile/${encodeURIComponent(userId)}`)
      .then((res) => {
        if (active) setData(res.profile);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '读取玩家数据失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const charDef = CHARACTER_MAP[data?.characterId || 'kaiji'] || CHARACTER_MAP.kaiji;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 96,
        background: 'rgba(4, 6, 14, 0.82)',
        backdropFilter: 'blur(4px)',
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
          width: 'min(420px, 94vw)',
          padding: '16px 18px',
          borderRadius: 12,
          border: `1.5px solid ${charDef.accentColor || '#fbbf24'}`,
          background: 'linear-gradient(165deg, rgba(16,20,34,0.98), rgba(8,10,18,0.99))',
          boxShadow: '0 20px 54px rgba(0,0,0,0.88)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottom: '1px solid rgba(251,191,36,0.28)',
            paddingBottom: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#fde047', fontWeight: 900, fontSize: 15 }}>
            <Trophy size={16} color="#fbbf24" />
            <span>玩家战绩档案</span>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(148,163,184,0.35)',
              borderRadius: 6,
              color: '#cbd5e1',
              padding: '3px 6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={15} />
          </button>
        </div>

        {loading ? (
          <div style={{ padding: '28px 0', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
            正在调取玩家数据…
          </div>
        ) : error || !data ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: '#fda4af', fontSize: 13 }}>
            {error || '暂无法查看该玩家数据'}
          </div>
        ) : (
          <>
            {/* Player Identity Row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <img
                src={charDef.avatarUrl}
                alt={charDef.name}
                style={{
                  width: 62,
                  height: 62,
                  objectFit: 'cover',
                  objectPosition: 'top',
                  borderRadius: 8,
                  border: `2px solid ${charDef.accentColor}`,
                  background: '#0f172a',
                  flexShrink: 0,
                }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 17, fontWeight: 900, color: '#fff' }}>{data.nickname}</span>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 900,
                      padding: '1px 7px',
                      borderRadius: 4,
                      background: 'rgba(225,29,72,0.68)',
                      color: '#fef08a',
                    }}
                  >
                    {data.rankName}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4, fontSize: 13, fontWeight: 800, color: '#fbbf24' }}>
                  <Coins size={14} />
                  <span>{data.coins.toLocaleString()} 金币</span>
                </div>
                <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 2 }}>
                  当前形象：{charDef.name}
                </div>
              </div>
            </div>

            {/* 4 Key Stats Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[
                ['总对局', `${data.totalGames} 局`, '#38bdf8'],
                ['胜率', `${data.winRate}%`, '#4ade80'],
                ['自摸率', `${data.selfDrawRate}%`, '#fde047'],
                ['最高番数', `${data.highestFan} 番`, '#fb7185'],
              ].map(([label, val, col]) => (
                <div
                  key={label}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 7,
                    background: 'rgba(15,23,42,0.85)',
                    border: '1px solid rgba(148,163,184,0.22)',
                    borderLeft: `3px solid ${col}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <span style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 700 }}>{label}</span>
                  <span style={{ fontSize: 16, fontWeight: 900, color: col }}>{val}</span>
                </div>
              ))}
            </div>

            {/* Highest Fan Type Footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 10px',
                borderRadius: 7,
                background: 'rgba(250,204,21,0.08)',
                border: '1px solid rgba(250,204,21,0.28)',
                fontSize: 12,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#cbd5e1', fontWeight: 700 }}>
                <Sparkles size={13} color="#fbbf24" />
                生涯最高番型
              </span>
              <strong style={{ color: '#fde047' }}>{data.highestFanName}</strong>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
