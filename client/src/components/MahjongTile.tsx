import React from 'react';
import { TileCode, getRank, getSuit } from '@guobiao/shared';

interface MahjongTileProps {
  code?: TileCode;
  faceDown?: boolean;
  backStyle?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  responsiveHand?: boolean;
  selected?: boolean;
  highlight?: boolean;
  recommended?: boolean;
  isNew?: boolean;
  dimmed?: boolean;
  onClick?: () => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
}

const SIZE_MAP = {
  xs: { w: 24, h: 34 },
  sm: { w: 30, h: 42 },
  md: { w: 40, h: 56 },
  lg: { w: 48, h: 68 },
  xl: { w: 84, h: 118 },
};

const CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WIND_CHARS = ['', '東', '南', '西', '北'];
const FLOWER_CHARS = ['', '春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

/** Traditional Mahjong Dot (筒) circle with concentric ornate ring */
function renderDot(cx: number, cy: number, r: number, color: string, key: string) {
  return (
    <g key={key}>
      <circle cx={cx} cy={cy} r={r} fill={color} />
      <circle cx={cx} cy={cy} r={r * 0.68} fill="#fffdf7" />
      <circle cx={cx} cy={cy} r={r * 0.42} fill={color} />
      <circle cx={cx} cy={cy} r={r * 0.16} fill="#fffdf7" />
    </g>
  );
}

/** Traditional Mahjong Bamboo Stalk (条/索) with segmented joint */
function renderBamboo(cx: number, cy: number, h: number, color: string, key: string) {
  const w = 4.2;
  const top = cy - h / 2;
  return (
    <g key={key}>
      <rect x={cx - w / 2} y={top} width={w} height={h} rx={2} fill={color} />
      <line x1={cx - w / 2 - 0.6} y1={cy} x2={cx + w / 2 + 0.6} y2={cy} stroke="#fffdf7" strokeWidth="1.2" />
      <line x1={cx} y1={top + 1.5} x2={cx} y2={top + h - 1.5} stroke="#ffffff" strokeOpacity="0.4" strokeWidth="0.9" />
    </g>
  );
}

function renderCirclesSuit(rank: number) {
  const red = '#dc2626';
  const blue = '#1e3a8a';
  const green = '#047857';

  switch (rank) {
    case 1:
      return (
        <g>
          <circle cx="22" cy="27" r="14.5" fill={green} stroke={blue} strokeWidth="1.2" />
          <circle cx="22" cy="27" r="11" fill="#fffdf7" stroke={red} strokeWidth="1.4" strokeDasharray="3 2" />
          <circle cx="22" cy="27" r="6.8" fill={red} />
          <circle cx="22" cy="27" r="3" fill="#fef08a" />
        </g>
      );
    case 2:
      return (
        <g>
          {renderDot(22, 16, 6.4, green, 'b2-1')}
          {renderDot(22, 38, 6.4, blue, 'b2-2')}
        </g>
      );
    case 3:
      return (
        <g>
          {renderDot(12, 13, 5.2, blue, 'b3-1')}
          {renderDot(22, 27, 5.2, red, 'b3-2')}
          {renderDot(32, 41, 5.2, green, 'b3-3')}
        </g>
      );
    case 4:
      return (
        <g>
          {renderDot(13, 15, 5.5, blue, 'b4-1')}
          {renderDot(31, 15, 5.5, green, 'b4-2')}
          {renderDot(13, 39, 5.5, green, 'b4-3')}
          {renderDot(31, 39, 5.5, blue, 'b4-4')}
        </g>
      );
    case 5:
      return (
        <g>
          {renderDot(12, 14, 4.9, blue, 'b5-1')}
          {renderDot(32, 14, 4.9, green, 'b5-2')}
          {renderDot(22, 27, 5.1, red, 'b5-3')}
          {renderDot(12, 40, 4.9, green, 'b5-4')}
          {renderDot(32, 40, 4.9, blue, 'b5-5')}
        </g>
      );
    case 6:
      return (
        <g>
          {renderDot(14, 13, 4.8, green, 'b6-1')}
          {renderDot(30, 13, 4.8, green, 'b6-2')}
          {renderDot(14, 29, 4.8, red, 'b6-3')}
          {renderDot(30, 29, 4.8, red, 'b6-4')}
          {renderDot(14, 42, 4.8, red, 'b6-5')}
          {renderDot(30, 42, 4.8, red, 'b6-6')}
        </g>
      );
    case 7:
      return (
        <g>
          {renderDot(11, 11, 4.2, green, 'b7-1')}
          {renderDot(22, 15, 4.2, green, 'b7-2')}
          {renderDot(33, 19, 4.2, green, 'b7-3')}
          {renderDot(14, 31, 4.4, red, 'b7-4')}
          {renderDot(30, 31, 4.4, red, 'b7-5')}
          {renderDot(14, 43, 4.4, red, 'b7-6')}
          {renderDot(30, 43, 4.4, red, 'b7-7')}
        </g>
      );
    case 8:
      return (
        <g>
          {[11, 21.5, 32, 42.5].map((y, idx) => (
            <React.Fragment key={idx}>
              {renderDot(14, y, 4.4, blue, `b8-l-${idx}`)}
              {renderDot(30, y, 4.4, blue, `b8-r-${idx}`)}
            </React.Fragment>
          ))}
        </g>
      );
    case 9:
    default:
      return (
        <g>
          {[12, 27, 42].map((y, rIdx) => {
            const c = rIdx === 0 ? blue : rIdx === 1 ? red : green;
            return [11, 22, 33].map((x, cIdx) => renderDot(x, y, 4.4, c, `b9-${rIdx}-${cIdx}`));
          })}
        </g>
      );
  }
}

function renderBambooSuit(rank: number) {
  const g = '#047857';
  const r = '#dc2626';
  const b = '#1e3a8a';

  switch (rank) {
    case 1:
      return (
        <g>
          <ellipse cx="22" cy="31" rx="8.5" ry="11" fill={g} />
          <circle cx="22" cy="17" r="6" fill={g} />
          <polygon points="27,16 33,18 27,20" fill="#f59e0b" />
          <circle cx="24" cy="16" r="1.4" fill="#fff" />
          <path d="M14 29 Q22 23 30 29 Q22 39 14 29 Z" fill={r} />
          <path d="M16 41 L22 47 L28 41" fill="none" stroke={b} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
    case 2:
      return (
        <g>
          {renderBamboo(22, 16, 15, b, 't2-1')}
          {renderBamboo(22, 38, 15, g, 't2-2')}
        </g>
      );
    case 3:
      return (
        <g>
          {renderBamboo(22, 15, 14, b, 't3-1')}
          {renderBamboo(14, 38, 14, g, 't3-2')}
          {renderBamboo(30, 38, 14, g, 't3-3')}
        </g>
      );
    case 4:
      return (
        <g>
          {renderBamboo(14, 16, 14, b, 't4-1')}
          {renderBamboo(30, 16, 14, g, 't4-2')}
          {renderBamboo(14, 38, 14, g, 't4-3')}
          {renderBamboo(30, 38, 14, b, 't4-4')}
        </g>
      );
    case 5:
      return (
        <g>
          {renderBamboo(12, 15, 13, g, 't5-1')}
          {renderBamboo(32, 15, 13, b, 't5-2')}
          {renderBamboo(22, 27, 13, r, 't5-3')}
          {renderBamboo(12, 39, 13, b, 't5-4')}
          {renderBamboo(32, 39, 13, g, 't5-5')}
        </g>
      );
    case 6:
      return (
        <g>
          {[12, 22, 32].map((x, i) => (
            <React.Fragment key={i}>
              {renderBamboo(x, 16, 14, g, `t6-t-${i}`)}
              {renderBamboo(x, 38, 14, b, `t6-b-${i}`)}
            </React.Fragment>
          ))}
        </g>
      );
    case 7:
      return (
        <g>
          {renderBamboo(22, 12, 11, r, 't7-top')}
          {[12, 22, 32].map((x, i) => (
            <React.Fragment key={i}>
              {renderBamboo(x, 27, 11, g, `t7-m-${i}`)}
              {renderBamboo(x, 42, 11, b, `t7-b-${i}`)}
            </React.Fragment>
          ))}
        </g>
      );
    case 8:
      // Canonical Chinese Mahjong 8-Bamboo: upper 'M' (4 stalks) + lower 'W' (4 stalks) = 8 segmented emerald bamboo stalks
      return (
        <g>
          {/* Upper M (4 stalks) */}
          {renderBamboo(9.5, 16, 15.5, g, 't8-tl')}
          <g transform="translate(16.2, 16) rotate(-36)">
            {renderBamboo(0, 0, 15.5, g, 't8-tdl')}
          </g>
          <g transform="translate(27.8, 16) rotate(36)">
            {renderBamboo(0, 0, 15.5, g, 't8-tdr')}
          </g>
          {renderBamboo(34.5, 16, 15.5, g, 't8-tr')}
          {/* Lower W (4 stalks, symmetrical mirror) */}
          {renderBamboo(9.5, 37.5, 15.5, g, 't8-bl')}
          <g transform="translate(16.2, 37.5) rotate(36)">
            {renderBamboo(0, 0, 15.5, g, 't8-bdl')}
          </g>
          <g transform="translate(27.8, 37.5) rotate(-36)">
            {renderBamboo(0, 0, 15.5, g, 't8-bdr')}
          </g>
          {renderBamboo(34.5, 37.5, 15.5, g, 't8-br')}
        </g>
      );
    case 9:
    default:
      return (
        <g>
          {[12, 27, 42].map((y, rIdx) =>
            [12, 22, 32].map((x, cIdx) =>
              renderBamboo(x, y, 11, cIdx === 1 ? r : rIdx === 1 ? b : g, `t9-${rIdx}-${cIdx}`)
            )
          )}
        </g>
      );
  }
}

export const MahjongTile: React.FC<MahjongTileProps> = ({
  code,
  faceDown = false,
  backStyle = 'back_jade_classic',
  size = 'md',
  responsiveHand = false,
  selected = false,
  highlight = false,
  recommended = false,
  isNew = false,
  dimmed = false,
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
        viewBox="0 0 44 62"
        style={{
          display: 'inline-block',
          flexShrink: 0,
          filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.65))',
        }}
      >
        <rect x="1" y="1" width="42" height="60" rx="6" fill={bBot} stroke="#fef3c7" strokeWidth="1" strokeOpacity="0.45" />
        <rect x="3" y="3" width="38" height="51" rx="5" fill={bTop} />
        <rect x="8" y="8" width="28" height="41" rx="3" fill="none" stroke="#fde68a" strokeOpacity="0.38" strokeWidth="1.2" />
      </svg>
    );
  }

  const suit = getSuit(code);
  const rank = getRank(code);
  const gradId = `tile-ivory-${size}`;

  const renderFace = () => {
    if (suit === 'W') {
      return (
        <g fontFamily='"Songti SC", "STSong", "Noto Serif SC", serif'>
          <text x="22" y="23" textAnchor="middle" fontSize="18" fontWeight="900" fill="#0f172a">
            {CN_NUMS[rank]}
          </text>
          <text x="22" y="45" textAnchor="middle" fontSize="21" fontWeight="900" fill="#dc2626">
            萬
          </text>
        </g>
      );
    }
    if (suit === 'T') return renderBambooSuit(rank);
    if (suit === 'B') return renderCirclesSuit(rank);
    if (suit === 'F') {
      return (
        <text
          x="22"
          y="39"
          textAnchor="middle"
          fontSize="28"
          fontWeight="900"
          fontFamily='"Songti SC", "STSong", "Noto Serif SC", serif'
          fill="#0f172a"
        >
          {WIND_CHARS[rank]}
        </text>
      );
    }
    if (suit === 'J') {
      if (rank === 1) {
        return (
          <text
            x="22"
            y="39"
            textAnchor="middle"
            fontSize="29"
            fontWeight="900"
            fontFamily='"Songti SC", "STSong", "Noto Serif SC", serif'
            fill="#dc2626"
          >
            中
          </text>
        );
      }
      if (rank === 2) {
        return (
          <text
            x="22"
            y="39"
            textAnchor="middle"
            fontSize="27"
            fontWeight="900"
            fontFamily='"Songti SC", "STSong", "Noto Serif SC", serif'
            fill="#047857"
          >
            發
          </text>
        );
      }
      return (
        <g>
          <rect x="8" y="9" width="28" height="36" rx="3" fill="none" stroke="#1e3a8a" strokeWidth="2.6" />
          <rect x="11.5" y="12.5" width="21" height="29" rx="1.5" fill="none" stroke="#3b82f6" strokeWidth="1" strokeDasharray="3 2" />
        </g>
      );
    }
    const isSeason = rank <= 4;
    return (
      <g>
        <text x="36" y="14" textAnchor="end" fontSize="9.5" fontWeight="900" fill={isSeason ? '#dc2626' : '#047857'}>
          {rank}
        </text>
        <text
          x="22"
          y="39"
          textAnchor="middle"
          fontSize="24"
          fontWeight="900"
          fontFamily='"Songti SC", "STSong", "Noto Serif SC", serif'
          fill={isSeason ? '#dc2626' : '#047857'}
        >
          {FLOWER_CHARS[rank]}
        </text>
        <circle cx="11" cy="12" r="3" fill={isSeason ? '#f59e0b' : '#10b981'} />
      </g>
    );
  };

  const filterStyle = selected
    ? 'drop-shadow(0 0 12px rgba(251, 191, 36, 0.98))'
    : highlight
      ? 'drop-shadow(0 0 9px rgba(225, 29, 72, 0.95))'
      : recommended
        ? 'drop-shadow(0 0 8px rgba(56, 189, 248, 0.92))'
        : 'drop-shadow(0 3px 4px rgba(0, 0, 0, 0.6))';

  const strokeColor = selected ? '#fbbf24' : highlight ? '#e11d48' : recommended ? '#38bdf8' : dimmed ? '#94a3b8' : '#d6cbb5';

  return (
    <div
      onClick={onClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      style={{
        position: 'relative',
        display: 'inline-block',
        flexShrink: 0,
        cursor: onClick ? 'pointer' : 'default',
        transform: selected ? 'translateY(-14px) scale(1.05)' : 'translateY(0)',
        transition: 'transform 0.14s cubic-bezier(0.22, 1, 0.36, 1)',
        opacity: 1,
        filter: filterStyle,
      }}
    >
      {/* Plan B: Translucent Diagonal Top-Right '新' Corner Ribbon (GPU-synced inside tile transform!) */}
      {isNew && (
        <div
          style={{
            position: 'absolute',
            top: 1,
            right: 1,
            width: '44%',
            aspectRatio: '1 / 1',
            clipPath: 'polygon(0 0, 100% 0, 100% 100%)',
            borderTopRightRadius: 5,
            background: 'rgba(217, 119, 6, 0.62)',
            pointerEvents: 'none',
            zIndex: 5,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: '6%',
              right: '10%',
              fontSize: 9.5,
              fontWeight: 900,
              lineHeight: 1,
              color: 'rgba(255, 251, 235, 0.94)',
              textShadow: '0 1px 2px rgba(0,0,0,0.68)',
            }}
          >
            新
          </span>
        </div>
      )}
      {/* Recommended discard subtle glowing indicator */}
      {recommended && !selected && (
        <div
          style={{
            position: 'absolute',
            top: -8,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'linear-gradient(135deg, #0284c7, #06b6d4)',
            color: '#fff',
            fontSize: 8,
            fontWeight: 900,
            lineHeight: 1,
            padding: '2px 4px',
            borderRadius: 4,
            border: '1px solid #bae6fd',
            boxShadow: '0 0 8px rgba(56,189,248,0.9)',
            pointerEvents: 'none',
            zIndex: 4,
          }}
        >
          荐
        </div>
      )}
      <svg
        width={responsiveHand ? undefined : w}
        height={responsiveHand ? undefined : h}
        viewBox="0 0 44 62"
        style={
          responsiveHand
            ? {
                display: 'block',
                width: 'clamp(26px, calc((100vw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 180px) / 14.8), 46px)',
                height: 'auto',
                aspectRatio: '44 / 62',
              }
            : { display: 'block' }
        }
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#fcf8ee" />
            <stop offset="100%" stopColor="#ece2cc" />
          </linearGradient>
        </defs>
        <rect x="1" y="6" width="42" height="55" rx="6" fill={bBot} />
        <rect x="1" y="4" width="42" height="54" rx="6" fill={bTop} />
        <rect
          x="1.5"
          y="1.5"
          width="41"
          height="52"
          rx="5.5"
          fill={`url(#${gradId})`}
          stroke={strokeColor}
          strokeWidth={selected || highlight || recommended ? '2.2' : '1.2'}
        />
        <rect x="3.5" y="3.5" width="37" height="48" rx="4" fill="none" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1" />
        {renderFace()}
      </svg>
    </div>
  );
};
