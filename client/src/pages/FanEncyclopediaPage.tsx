import React, { useMemo, useState } from 'react';
import { FAN_CATALOG, UserProfile } from '@guobiao/shared';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { MahjongTile } from '../components/MahjongTile';
import { ArrowLeft, Search } from 'lucide-react';

interface FanEncyclopediaPageProps {
  user: UserProfile;
  lowPower: boolean;
  onBack: () => void;
}

const TIERS = [88, 64, 48, 32, 24, 16, 12, 8, 6, 4, 2, 1];

export const FanEncyclopediaPage: React.FC<FanEncyclopediaPageProps> = ({ user, lowPower, onBack }) => {
  const [selectedTier, setSelectedTier] = useState<number | 'all'>(88);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim();
    return FAN_CATALOG.filter((f) => {
      if (selectedTier !== 'all' && f.points !== selectedTier) return false;
      if (q && !f.name.includes(q) && !(f.alias && f.alias.includes(q)) && !f.description.includes(q)) {
        return false;
      }
      return true;
    });
  }, [selectedTier, query]);

  return (
    <LiveKaijiScene characterId={user.equippedCharacter} lowPower={lowPower} showCharacter={false}>
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', padding: '32px 18px 12px', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <button className="kaiji-btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 4 }} onClick={onBack}>
            <ArrowLeft size={16} /> 返回大厅
          </button>
          <div style={{ fontSize: 18, fontWeight: 900, color: '#fde047' }}>国标 81 番完整图鉴</div>
          <div style={{ position: 'relative', width: 220 }}>
            <Search size={14} color="#fbbf24" style={{ position: 'absolute', left: 10, top: 9 }} />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim()) setSelectedTier('all');
              }}
              placeholder="搜索番种（如 十三幺/国士无双）"
              style={{
                width: '100%',
                padding: '6px 10px 6px 30px',
                background: 'rgba(15,23,42,0.9)',
                border: '1px solid rgba(251,191,36,0.45)',
                color: '#fff',
                fontSize: 12,
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0, gap: 12 }}>
          {/* Tier pills */}
          <div style={{ width: 92, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
            <button
              onClick={() => setSelectedTier('all')}
              className={selectedTier === 'all' ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
              style={{ padding: '6px 0', fontSize: 12 }}
            >
              全部(81)
            </button>
            {TIERS.map((tier) => (
              <button
                key={tier}
                onClick={() => setSelectedTier(tier)}
                className={selectedTier === tier ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                style={{ padding: '6px 0', fontSize: 12 }}
              >
                {tier} 番
              </button>
            ))}
          </div>

          {/* Fan Cards */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
              gap: 10,
              alignContent: 'start',
            }}
          >
            {filtered.map((f) => (
              <div key={f.id} className="kaiji-panel" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 900, fontSize: 15, color: '#fde047' }}>
                    {f.name}
                    {f.alias ? `（${f.alias}）` : ''}
                  </span>
                  <span style={{ background: '#e11d48', color: '#fff', fontWeight: 900, fontSize: 12, padding: '1px 8px' }}>
                    {f.points} 番
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', background: 'rgba(0,0,0,0.35)', padding: 6 }}>
                  {f.example.map((t, i) => (
                    <MahjongTile key={`${f.id}-${i}`} code={t} size="xs" />
                  ))}
                </div>
                <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>{f.description}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </LiveKaijiScene>
  );
};
