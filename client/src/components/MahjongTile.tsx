import React from 'react';
import { TileCode, getRank, getSuit } from '@guobiao/shared';

interface MahjongTileProps {
  code?: TileCode;
  faceDown?: boolean;
  backStyle?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  selected?: boolean;
  highlight?: boolean;
  onClick?: () => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
}

const SIZE_MAP = {
  xs: { w: 22, h: 31 },
  sm: { w: 28, h: 39 },
  md: { w: 38, h: 52 },
  lg: { w: 46, h: 64 },
};

const CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WIND_CHARS = ['', '東', '南', '西', '北'];
const FLOWER_CHARS = ['', '春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

export const MahjongTile: React.FC<MahjongTileProps> = ({
  code,
  faceDown = false,
  backStyle = 'back_jade_classic',
  size = 'md',
  selected = false,
  highlight = false,
  onClick,
  onTouchStart,
  onTouchEnd,
}) => {
  const { w, h } = SIZE_MAP[size];
  const backColors: Record<string, [string, string]> = {
    back_jade_classic: ['#0f766e', '#042f2e'],
    back_amber_gold: ['#d97706', '#451a03'],
    back_crimson_obsidian: ['#991b1b', '#111827'],
  };
  const [bTop, bBot] = backColors[backStyle] || backColors.back_jade_classic;

  if (faceDown || !code) {
    return (
      <svg
        width={w}
        height={h}
        viewBox="0 0 40 56"
        style={{
          display: 'inline-block',
          flexShrink: 0,
          filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.65))',
        }}
      >
        <rect x="1" y="1" width="38" height="54" rx="5" fill={bBot} stroke="#fef3c7" strokeWidth="1" strokeOpacity="0.4" />
        <rect x="3" y="3" width="34" height="46" rx="4" fill={bTop} />
        <rect x="7" y="7" width="26" height="38" rx="2.5" fill="none" stroke="#fde68a" strokeOpacity="0.35" strokeWidth="1" />
      </svg>
    );
  }

  const suit = getSuit(code);
  const rank = getRank(code);

  const renderFace = () => {
    if (suit === 'W') {
      return (
        <>
          <text x="20" y="22" textAnchor="middle" fontSize="15" fontWeight="900" fill="#1e293b">
            {CN_NUMS[rank]}
          </text>
          <text x="20" y="42" textAnchor="middle" fontSize="17" fontWeight="900" fill="#dc2626">
            萬
          </text>
        </>
      );
    }
    if (suit === 'T') {
      const color = rank === 1 ? '#dc2626' : '#059669';
      return (
        <>
          <text x="20" y="21" textAnchor="middle" fontSize="14" fontWeight="900" fill={color}>
            {rank}
          </text>
          <text x="20" y="41" textAnchor="middle" fontSize="16" fontWeight="900" fill="#059669">
            條
          </text>
        </>
      );
    }
    if (suit === 'B') {
      const dotColor = rank % 2 === 0 ? '#1d4ed8' : '#dc2626';
      return (
        <>
          <circle cx="20" cy="20" r="9.5" fill="none" stroke={dotColor} strokeWidth="2.4" />
          <circle cx="20" cy="20" r="4" fill={dotColor} />
          <text x="20" y="43" textAnchor="middle" fontSize="14" fontWeight="900" fill="#1e3a8a">
            {rank}筒
          </text>
        </>
      );
    }
    if (suit === 'F') {
      return (
        <text x="20" y="36" textAnchor="middle" fontSize="24" fontWeight="900" fill="#0f172a">
          {WIND_CHARS[rank]}
        </text>
      );
    }
    if (suit === 'J') {
      if (rank === 1) {
        return (
          <text x="20" y="36" textAnchor="middle" fontSize="24" fontWeight="900" fill="#dc2626">
            中
          </text>
        );
      }
      if (rank === 2) {
        return (
          <text x="20" y="36" textAnchor="middle" fontSize="23" fontWeight="900" fill="#059669">
            發
          </text>
        );
      }
      return (
        <rect x="9" y="10" width="22" height="32" rx="2" fill="none" stroke="#1d4ed8" strokeWidth="2.6" />
      );
    }
    // Flower H1..H8
    return (
      <>
        <text x="31" y="13" textAnchor="end" fontSize="9" fontWeight="900" fill="#dc2626">
          花
        </text>
        <text x="20" y="37" textAnchor="middle" fontSize="21" fontWeight="900" fill={rank <= 4 ? '#dc2626' : '#059669'}>
          {FLOWER_CHARS[rank]}
        </text>
      </>
    );
  };

  return (
    <div
      onClick={onClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      style={{
        display: 'inline-block',
        flexShrink: 0,
        cursor: onClick ? 'pointer' : 'default',
        transform: selected ? 'translateY(-14px) scale(1.06)' : 'translateY(0)',
        transition: 'transform 0.14s cubic-bezier(0.22, 1, 0.36, 1)',
        filter: selected
          ? 'drop-shadow(0 0 12px rgba(251, 191, 36, 0.95))'
          : highlight
            ? 'drop-shadow(0 0 8px rgba(225, 29, 72, 0.9))'
            : 'drop-shadow(0 3px 4px rgba(0, 0, 0, 0.6))',
      }}
    >
      <svg width={w} height={h} viewBox="0 0 40 56" style={{ display: 'block' }}>
        {/* 3D Jade/Gold bottom thickness */}
        <rect x="1" y="4" width="38" height="51" rx="5" fill={bTop} />
        {/* Ivory tile face */}
        <rect
          x="1"
          y="1"
          width="38"
          height="49"
          rx="5"
          fill="#fffdf5"
          stroke={selected ? '#fbbf24' : highlight ? '#e11d48' : '#cbd5e1'}
          strokeWidth={selected || highlight ? '2' : '1.2'}
        />
        {renderFace()}
      </svg>
    </div>
  );
};
