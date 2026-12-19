export type CharacterId =
  | 'kaiji'
  | 'endou'
  | 'ohtsuki'
  | 'tonegawa'
  | 'ichijou'
  | 'hyoudou';

export type VfxStyle =
  | 'crimson_lightning'   // 伊藤开司：绝境逆转·血焰雷鸣
  | 'violet_chains'       // 远藤勇次：黑金催债·紫雾锁链
  | 'emerald_dice'        // 班长大槻：地下千术·翠绿毒骰
  | 'inferno_grid'        // 利根川幸雄：帝爱铁律·灼热红莲
  | 'silver_swamp'        // 一条圣也：黄金沼泽·银珠狂潮
  | 'imperial_thunder';   // 兵藤和尊：帝王支配·黑金天罚

export interface CharacterDef {
  id: CharacterId;
  name: string;
  title: string;
  price: number;        // 0 = 初始免费角色
  isStarter: boolean;
  avatarUrl: string;
  portraitUrl: string;
  themeColor: string;
  accentColor: string;
  vfxName: string;
  vfxStyle: VfxStyle;
  vfxDescription: string;
  quote: string;
  winQuote: string;
  quickPhrases: string[];
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'kaiji',
    name: '伊藤开司',
    title: '绝境赌徒',
    price: 0,
    isStarter: true,
    avatarUrl: '/assets/char_kaiji.png',
    portraitUrl: '/assets/char_kaiji.png',
    themeColor: '#e11d48',
    accentColor: '#fbbf24',
    vfxName: '绝境逆转 · 血焰雷鸣',
    vfxStyle: 'crimson_lightning',
    vfxDescription: '出牌伴随红金残影火花，杠胡爆发赤红闪电与碎屏玻璃特效',
    quote: '胜负就在这一张……我绝不会在这里倒下！',
    winQuote: '逆转了！！这就是绝境中抓到的唯一生机！',
    quickPhrases: ['沙沙…这手牌不对劲！', '快点出牌，别拖了！', '赌上一切，这一把必赢！', '不可能…怎么会这样！'],
  },
  {
    id: 'endou',
    name: '远藤勇次',
    title: '暗夜债主',
    price: 0,
    isStarter: true,
    avatarUrl: '/assets/char_endou.png',
    portraitUrl: '/assets/char_endou.png',
    themeColor: '#9333ea',
    accentColor: '#f59e0b',
    vfxName: '黑金催债 · 紫雾锁链',
    vfxStyle: 'violet_chains',
    vfxDescription: '暗紫烟雾缠绕黑金锁链，和牌结算时锁链疾卷收割筹码',
    quote: '利息可是一秒都不会停的，好好打吧。',
    winQuote: '连本带利，这笔账我就先收下了。',
    quickPhrases: ['呵，看来你已经走投无路了', '时间就是金钱，快点出牌', '这手牌，借你点利息吧', '不错嘛，有点意思'],
  },
  {
    id: 'ohtsuki',
    name: '班长大槻',
    title: '地下班长',
    price: 5000,
    isStarter: false,
    avatarUrl: '/assets/char_ohtsuki.png',
    portraitUrl: '/assets/char_ohtsuki.png',
    themeColor: '#10b981',
    accentColor: '#a3e635',
    vfxName: '地下千术 · 翠绿毒骰',
    vfxStyle: 'emerald_dice',
    vfxDescription: '吃碰杠伴随悬浮发光 456 翠绿毒骰与幽绿气浪',
    quote: '嘿嘿嘿，在地下这片地盘，规矩由我来定！',
    winQuote: '哈哈哈哈！456 通杀，筹码全归我了！',
    quickPhrases: ['嘿嘿，别急嘛，慢慢来', '今天手气好得停不下来啊', '可恶，这牌怎么这么邪门！', '承让承让，多谢关照'],
  },
  {
    id: 'tonegawa',
    name: '利根川幸雄',
    title: '帝爱干事',
    price: 8000,
    isStarter: false,
    avatarUrl: '/assets/char_tonegawa.png',
    portraitUrl: '/assets/char_tonegawa.png',
    themeColor: '#dc2626',
    accentColor: '#f97316',
    vfxName: '帝爱铁律 · 灼热红莲',
    vfxStyle: 'inferno_grid',
    vfxDescription: '杠胡触发灼热火柱与赤红铁板冲击波',
    quote: '金钱比性命更沉重！别把牌局当成过家家！',
    winQuote: '胜者通吃，败者退场，这就是现实的铁律！',
    quickPhrases: ['别磨蹭了，拿出决断力！', '愚蠢的打法！', '看穿你了，这就是差距', '哼，有点本事'],
  },
  {
    id: 'ichijou',
    name: '一条圣也',
    title: '沼泽经理',
    price: 12000,
    isStarter: false,
    avatarUrl: '/assets/char_ichijou.png',
    portraitUrl: '/assets/char_ichijou.png',
    themeColor: '#06b6d4',
    accentColor: '#e2e8f0',
    vfxName: '黄金沼泽 · 银珠狂潮',
    vfxStyle: 'silver_swamp',
    vfxDescription: '银色与金色钢珠漩涡席卷牌桌，伴随翡翠霓虹漩涡光效',
    quote: '欢迎坠入我的“沼泽”，没人能从这里全身而退。',
    winQuote: '完美收网，你的每一步都在我的计算之中。',
    quickPhrases: ['优雅一点，别这么慌张', '你已经落入陷阱了', '不可能！这概率绝不可能！', '真是场愉快的狩猎'],
  },
  {
    id: 'hyoudou',
    name: '兵藤和尊',
    title: '帝爱会长',
    price: 20000,
    isStarter: false,
    avatarUrl: '/assets/char_hyoudou.png',
    portraitUrl: '/assets/char_hyoudou.png',
    themeColor: '#d97706',
    accentColor: '#fef08a',
    vfxName: '帝王支配 · 黑金天罚',
    vfxStyle: 'imperial_thunder',
    vfxDescription: '黑金天雷劈落与暗金王座压迫光环，大番胡牌自带全屏震慑演出',
    quote: '桀桀桀……让老夫看看，你们在绝望中挣扎的模样吧！',
    winQuote: '哈哈哈哈！弱者就该在老夫的脚下颤抖！',
    quickPhrases: ['桀桀桀，太慢了！', '真是无聊的挣扎', '有趣，再让老夫尽兴一点！', '放肆！竟敢胡老夫的牌！'],
  },
];

export const CHARACTER_MAP: Record<CharacterId, CharacterDef> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, c])
) as Record<CharacterId, CharacterDef>;

export const STARTER_CHARACTER_IDS: CharacterId[] = ['kaiji', 'endou'];
