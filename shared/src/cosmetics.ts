export type CosmeticType = 'table_mat' | 'tile_back' | 'avatar_frame';

export interface CosmeticDef {
  id: string;
  type: CosmeticType;
  name: string;
  price: number;
  isStarter: boolean;
  previewColor: string;
  secondaryColor: string;
  description: string;
}

export const COSMETICS: CosmeticDef[] = [
  // Table mats
  {
    id: 'mat_emerald_noir',
    type: 'table_mat',
    name: '暗夜翡翠雀桌',
    price: 0,
    isStarter: true,
    previewColor: '#0e3b31',
    secondaryColor: '#07221c',
    description: '经典地下雀庄深墨绿绒布，高对比顶光氛围',
  },
  {
    id: 'mat_crimson_teiai',
    type: 'table_mat',
    name: '帝爱血红绒台',
    price: 3000,
    isStarter: false,
    previewColor: '#450a0a',
    secondaryColor: '#1c0505',
    description: '帝爱集团高额赌局专用猩红丝绒牌桌',
  },
  {
    id: 'mat_obsidian_gold',
    type: 'table_mat',
    name: '黑金王座牌台',
    price: 6000,
    isStarter: false,
    previewColor: '#18181b',
    secondaryColor: '#422006',
    description: '会长御用曜石黑鎏金奢华牌桌',
  },
  // Tile backs
  {
    id: 'back_jade_classic',
    type: 'tile_back',
    name: '复古翡翠牌背',
    price: 0,
    isStarter: true,
    previewColor: '#115e59',
    secondaryColor: '#042f2e',
    description: '经典深绿玉石质感牌背',
  },
  {
    id: 'back_amber_gold',
    type: 'tile_back',
    name: '琥珀鎏金牌背',
    price: 2500,
    isStarter: false,
    previewColor: '#b45309',
    secondaryColor: '#451a03',
    description: '地下贵宾厅专属琥珀金纹牌背',
  },
  {
    id: 'back_crimson_obsidian',
    type: 'tile_back',
    name: '血曜黑金牌背',
    price: 5000,
    isStarter: false,
    previewColor: '#7f1d1d',
    secondaryColor: '#111827',
    description: '黑曜石嵌暗红纹章，压迫感十足',
  },
  // Avatar frames
  {
    id: 'frame_steel_edge',
    type: 'avatar_frame',
    name: '锋刃铁框',
    price: 0,
    isStarter: true,
    previewColor: '#71717a',
    secondaryColor: '#d4d4d8',
    description: '冷硬金属折角头像框',
  },
  {
    id: 'frame_crimson_flame',
    type: 'avatar_frame',
    name: '血焰炽金框',
    price: 3500,
    isStarter: false,
    previewColor: '#dc2626',
    secondaryColor: '#fbbf24',
    description: '燃烧着逆转烈焰的尖锐红金边框',
  },
  {
    id: 'frame_imperial_crown',
    type: 'avatar_frame',
    name: '帝王黑金框',
    price: 8000,
    isStarter: false,
    previewColor: '#d97706',
    secondaryColor: '#fef08a',
    description: '象征至高支配权的黑金雷纹框',
  },
];

export const STARTER_COSMETIC_IDS = COSMETICS.filter((c) => c.isStarter).map((c) => c.id);
