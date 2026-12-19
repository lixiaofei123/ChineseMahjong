import React, { useEffect, useState } from 'react';
import { CharacterDef, CharacterId, CosmeticDef, UserProfile } from '@guobiao/shared';
import { apiFetch } from '../api';
import { LiveKaijiScene } from '../components/LiveKaijiScene';
import { ConfirmModal } from '../components/ConfirmModal';
import { ArrowLeft, Check, Coins, Lock, Sparkles } from 'lucide-react';

interface CharacterShopPageProps {
  user: UserProfile;
  lowPower: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onBack: () => void;
}

type ShopChar = CharacterDef & { owned: boolean; originalPrice?: number; discount?: number };
type ShopCos = CosmeticDef & { owned: boolean; originalPrice?: number; discount?: number };

export const CharacterShopPage: React.FC<CharacterShopPageProps> = ({
  user,
  lowPower,
  onUserUpdated,
  onBack,
}) => {
  const [tab, setTab] = useState<'character' | 'table_mat' | 'tile_back' | 'avatar_frame'>('character');
  const [characters, setCharacters] = useState<ShopChar[]>([]);
  const [cosmetics, setCosmetics] = useState<ShopCos[]>([]);
  const [selectedCharId, setSelectedCharId] = useState<CharacterId>(user.equippedCharacter);
  const [msg, setMsg] = useState('');
  const [buyConfirm, setBuyConfirm] = useState<{
    itemType: 'character' | 'cosmetic';
    itemId: string;
    name: string;
    price: number;
    originalPrice?: number;
    discount?: number;
  } | null>(null);

  const loadShop = () => {
    apiFetch<{ characters: ShopChar[]; cosmetics: ShopCos[] }>('/api/player/shop')
      .then((res) => {
        setCharacters(res.characters);
        setCosmetics(res.cosmetics);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadShop();
  }, []);

  const flashMsg = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 2500);
  };

  const handleBuy = async (itemType: 'character' | 'cosmetic', itemId: string) => {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/player/shop/buy', {
        method: 'POST',
        body: JSON.stringify({ itemType, itemId }),
      });
      onUserUpdated(res.user);
      loadShop();
      flashMsg('解锁成功！');
    } catch (err) {
      flashMsg(err instanceof Error ? err.message : '购买失败');
    }
  };

  const handleEquip = async (payload: Record<string, string>) => {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/player/equip', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onUserUpdated(res.user);
      flashMsg('已装配出战！');
    } catch (err) {
      flashMsg(err instanceof Error ? err.message : '装配失败');
    }
  };

  const selectedChar = characters.find((c) => c.id === selectedCharId) || characters[0];

  return (
    <LiveKaijiScene
      characterId={selectedCharId}
      lowPower={lowPower}
      showCharacter={tab === 'character'}
      characterSide="left"
    >
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', padding: '32px 18px 14px', gap: 12 }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="kaiji-btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 4 }} onClick={onBack}>
            <ArrowLeft size={16} /> 返回大厅
          </button>

          <div style={{ display: 'flex', gap: 6 }}>
            {([
              ['character', '角色立绘'],
              ['table_mat', '牌桌桌布'],
              ['tile_back', '牌背样式'],
              ['avatar_frame', '头像框'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={tab === k ? 'kaiji-btn-primary' : 'kaiji-btn-secondary'}
                style={{ padding: '6px 14px', fontSize: 12 }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="kaiji-panel" style={{ padding: '5px 12px', display: 'flex', alignItems: 'center', gap: 5, color: '#fde047', fontWeight: 900, fontSize: 13 }}>
            <Coins size={15} /> {user.coins.toLocaleString()}
          </div>
        </div>

        {msg && (
          <div style={{ position: 'fixed', top: 76, right: 20, zIndex: 70, background: '#0f172a', border: '1px solid #fbbf24', color: '#fde047', padding: '6px 14px', fontSize: 12, fontWeight: 800 }}>
            {msg}
          </div>
        )}

        {tab === 'character' && selectedChar && (
          <div style={{ flex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, minHeight: 0 }}>
            {/* Left Info Overlay over Living Character */}
            <div
              className="kaiji-panel"
              style={{
                width: 280,
                padding: 12,
                marginBottom: 4,
                borderLeft: `4px solid ${selectedChar.themeColor}`,
              }}
            >
              <div style={{ fontSize: 20, fontWeight: 900, color: '#fde047' }}>
                {selectedChar.name} · <span style={{ fontSize: 13, color: '#fff' }}>{selectedChar.title}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: selectedChar.accentColor, fontWeight: 800, marginTop: 4 }}>
                <Sparkles size={14} /> 专属特效：{selectedChar.vfxName}
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4, lineHeight: 1.5 }}>
                {selectedChar.vfxDescription}
              </div>
            </div>

            {/* Right 2x3 Character Grid */}
            <div className="kaiji-panel" style={{ width: 420, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {characters.map((c) => {
                  const isSelected = c.id === selectedChar.id;
                  const isEquipped = user.equippedCharacter === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => setSelectedCharId(c.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: 8,
                        cursor: 'pointer',
                        background: isSelected ? 'rgba(225,29,72,0.28)' : 'rgba(255,255,255,0.05)',
                        border: isSelected ? '2px solid #fbbf24' : '1px solid rgba(255,255,255,0.12)',
                      }}
                    >
                      <img
                        src={c.avatarUrl}
                        alt={c.name}
                        style={{ width: 44, height: 44, objectFit: 'cover', objectPosition: 'top', borderRadius: 3, background: '#0f172a' }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 900, fontSize: 13, color: '#fff' }}>{c.name}</div>
                        <div style={{ fontSize: 11, marginTop: 2, color: c.owned ? '#4ade80' : '#fde047', fontWeight: 800 }}>
                          {isEquipped ? '★ 出战中' : c.owned ? '已拥有' : c.discount !== undefined && c.discount < 100 && (c.originalPrice ?? c.price) > 0 ? (<span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}><span style={{ textDecoration: 'line-through', color: '#94a3b8', fontSize: 10 }}>{(c.originalPrice ?? c.price).toLocaleString()}</span><span style={{ color: '#4ade80' }}>{c.price.toLocaleString()}金币</span><span style={{ background: '#e11d48', color: '#fff', padding: '0 3px', borderRadius: 3, fontSize: 9 }}>{c.discount === 0 ? '免费' : `${c.discount / 10}折`}</span></span>) : `🔒 ${c.price.toLocaleString()} 金币`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {selectedChar.owned ? (
                <button
                  disabled={user.equippedCharacter === selectedChar.id}
                  onClick={() => handleEquip({ characterId: selectedChar.id })}
                  className={user.equippedCharacter === selectedChar.id ? 'kaiji-btn-secondary' : 'kaiji-btn-primary'}
                  style={{ padding: '10px 0', fontSize: 15 }}
                >
                  {user.equippedCharacter === selectedChar.id ? '当前已出战' : `设为出战角色（${selectedChar.name}）`}
                </button>
              ) : (
                <button
                  onClick={() => setBuyConfirm({ itemType: 'character', itemId: selectedChar.id, name: selectedChar.name, price: selectedChar.price, originalPrice: selectedChar.originalPrice, discount: selectedChar.discount })}
                  className="kaiji-btn-primary"
                  style={{ padding: '10px 0', fontSize: 15, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                >
                  <Lock size={15} />
                  <span>{selectedChar.discount !== undefined && selectedChar.discount < 100 && (selectedChar.originalPrice ?? selectedChar.price) > 0 ? (<>原价 <s style={{ opacity: 0.7 }}>{(selectedChar.originalPrice ?? selectedChar.price).toLocaleString()}</s> → 折后 {selectedChar.price.toLocaleString()} 金币解锁（{selectedChar.discount === 0 ? '限时免费' : `${selectedChar.discount / 10}折`}）</>) : `消耗 ${selectedChar.price.toLocaleString()} 金币解锁`}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {tab !== 'character' && (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12, alignContent: 'start', overflowY: 'auto' }}>
            {cosmetics
              .filter((c) => c.type === tab)
              .map((cos) => {
                const equipKey =
                  cos.type === 'table_mat'
                    ? 'tableMat'
                    : cos.type === 'tile_back'
                      ? 'tileBack'
                      : 'avatarFrame';
                const equipped =
                  (cos.type === 'table_mat' && user.equippedTableMat === cos.id) ||
                  (cos.type === 'tile_back' && user.equippedTileBack === cos.id) ||
                  (cos.type === 'avatar_frame' && user.equippedAvatarFrame === cos.id);

                return (
                  <div key={cos.id} className="kaiji-panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div
                      style={{
                        height: 70,
                        background: `linear-gradient(135deg, ${cos.previewColor}, ${cos.secondaryColor})`,
                        border: '2px solid rgba(251,191,36,0.55)',
                      }}
                    />
                    <div style={{ fontWeight: 900, fontSize: 15, color: '#fde047' }}>{cos.name}</div>
                    <div style={{ fontSize: 12, color: '#cbd5e1', flex: 1 }}>{cos.description}</div>
                    {cos.owned ? (
                      <button
                        disabled={equipped}
                        onClick={() => handleEquip({ [equipKey]: cos.id })}
                        className={equipped ? 'kaiji-btn-secondary' : 'kaiji-btn-primary'}
                        style={{ padding: '7px 0', fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                      >
                        {equipped && <Check size={14} />}
                        <span>{equipped ? '已装配' : '立即装配'}</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => setBuyConfirm({ itemType: 'cosmetic', itemId: cos.id, name: cos.name, price: cos.price, originalPrice: cos.originalPrice, discount: cos.discount })}
                        className="kaiji-btn-primary"
                        style={{ padding: '7px 0', fontSize: 13 }}
                      >
                        {cos.discount !== undefined && cos.discount < 100 && (cos.originalPrice ?? cos.price) > 0 ? (<span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center' }}><s style={{ opacity: 0.7, fontSize: 11 }}>{(cos.originalPrice ?? cos.price).toLocaleString()}</s><span>{cos.price.toLocaleString()} 金币</span><span style={{ background: '#fef08a', color: '#111827', padding: '0 4px', borderRadius: 3, fontSize: 10, fontWeight: 900 }}>{cos.discount === 0 ? '免费' : `${cos.discount / 10}折`}</span></span>) : `${cos.price.toLocaleString()} 金币购买`}
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
      {buyConfirm && (
        <ConfirmModal
          title="确认购买"
          message={
            <>
              确定解锁「<b style={{ color: '#fde047' }}>{buyConfirm.name}</b>」吗？<br />
              {buyConfirm.discount !== undefined && buyConfirm.discount < 100 && (buyConfirm.originalPrice ?? buyConfirm.price) > 0 ? (
                <span>原价 <s>{(buyConfirm.originalPrice ?? buyConfirm.price).toLocaleString()}</s> → 折后 <b style={{ color: '#4ade80' }}>{buyConfirm.price.toLocaleString()}</b> 金币</span>
              ) : (
                <span>花费 <b style={{ color: '#fde047' }}>{buyConfirm.price.toLocaleString()}</b> 金币</span>
              )}
              <br />
              <span style={{ fontSize: 12, color: '#94a3b8' }}>
                购买后预计剩余：{Math.max(0, user.coins - buyConfirm.price).toLocaleString()} 金币
              </span>
            </>
          }
          confirmLabel="确认购买"
          onCancel={() => setBuyConfirm(null)}
          onConfirm={() => {
            const b = buyConfirm;
            setBuyConfirm(null);
            handleBuy(b.itemType, b.itemId);
          }}
        />
      )}
    </LiveKaijiScene>
  );
};
