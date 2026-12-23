import { TileCode, Wind } from './tiles';
import { CharacterId } from './characters';

export type AiDifficulty = 'beginner' | 'intermediate' | 'master' | 'llm';
export const AI_DIFFICULTY_LABELS: Record<AiDifficulty, string> = {
  beginner: '入门AI',
  intermediate: '进阶AI',
  master: '大师AI',
  llm: '大模型AI',
};

export interface LlmBotProfile {
  id: string;
  name: string;
  enabled: boolean;
  avatarUrl?: string;
  portraitUrl?: string;
  baseUrl: string;
  apiKey?: string;
  modelName: string;
  createdAt?: string;
}

export interface PublicLlmBotProfile {
  id: string;
  name: string;
  avatarUrl?: string;
  portraitUrl?: string;
}

export type MeldType = 'chi' | 'pong' | 'kong_exposed' | 'kong_concealed' | 'kong_added';

export interface Meld {
  type: MeldType;
  tiles: TileCode[];
  fromSeat?: number; // seat index of discarder if claimed
}

export interface RoomRules {
  circles: 1 | 4;          // 1=东风一圈(4局), 4=东南西北四圈(16局)
  minFan: number;          // 国标默认 8
  baseBet: number;         // 底分金币/番 (0=休闲练习房, 10, 50, 100)
  turnTimeoutSec: 15 | 30 | 60 | 120 | 300; // 出牌时限
  includeFlowers: boolean; // 含8花牌
  extendedRules?: boolean; // 拓展玩法：开启后支持天胡/地胡、报听、自定义起胡番数（默认关闭，强制8番）
}

export interface SeatSummary {
  seatIndex: number; // 0..3
  userId: string | null; // null if empty or bot
  isBot: boolean;
  aiDifficulty?: AiDifficulty;
  llmBotId?: string;
  avatarUrl?: string;
  portraitUrl?: string;
  nickname: string;
  characterId: CharacterId;
  avatarFrame: string;
  coins: number;
  score: number;      // 当前房间累计分
  ready: boolean;
  connected: boolean;
  isAutoManaged: boolean; // 掉线或超时自动AI托管
  wind: Wind;
}

export interface PublicPlayerState {
  seatIndex: number;
  userId: string | null;
  isBot: boolean;
  aiDifficulty?: AiDifficulty;
  llmBotId?: string;
  avatarUrl?: string;
  portraitUrl?: string;
  nickname: string;
  characterId: CharacterId;
  avatarFrame: string;
  coins: number;
  score: number;
  wind: Wind;
  connected: boolean;
  ready: boolean;
  isAutoManaged: boolean;
  isTing: boolean;
  cheatEnabled?: boolean;
  handCount: number;
  hand?: TileCode[]; // ONLY populated for the receiving player's own seat (strict info isolation)
  melds: Meld[];
  discards: TileCode[];
  flowers: TileCode[];
  lastDrawn?: TileCode | null; // ONLY for self
}

export type ClaimActionType = 'chi' | 'pong' | 'kong' | 'hu' | 'pass';

export interface PendingClaimOption {
  type: ClaimActionType;
  tiles?: TileCode[]; // e.g. for chi: the 2 tiles from hand, or kong tile
  fanTotal?: number;
  fanNames?: string[];
}

export interface SelfActionOption {
  type: 'hu' | 'kong_concealed' | 'kong_added';
  tile: TileCode;
  fanTotal?: number;
  fanNames?: string[];
}

export interface FanItem {
  id: string;
  name: string;
  points: number;
  count: number;
}

export interface BankruptcyEvent {
  userId: string;
  seatIndex: number;
  nickname: string;
  amount: number;
  remainingToday: number;
}

export interface RoundSettlement {
  isDraw: boolean; // 荒庄
  winnerSeat: number | null;
  loserSeat: number | null; // null if self-draw (自摸)
  winType: 'self_draw' | 'discard' | 'robbing_kong' | 'kong_bloom' | 'last_tile' | 'draw';
  winningTile: TileCode | null;
  winnerHand: TileCode[];
  winnerMelds: Meld[];
  winnerFlowers: TileCode[];
  fans: FanItem[];
  totalFan: number;
  specialCutIn?: string | null; // e.g. '十三幺', '大四喜', '大三元', '九莲宝灯', '绿一色', '海底捞月', '杠上开花', '抢杠和'
  coinDeltas: number[];   // length 4
  scoreDeltas: number[];  // length 4
  finalCoins: number[];   // length 4
  bankruptcyEvents: BankruptcyEvent[];
  isMatchOver: boolean;
  nextRoundCountdownSec: number;
}

export interface RoomStateSnapshot {
  roomId: string;
  roomCode: string;
  hostSeat: number;
  status: 'waiting' | 'ready_check' | 'playing' | 'round_end' | 'finished';
  rules: RoomRules;
  roundWind: Wind;    // 圈风 0..3
  dealerSeat: number; // 庄家座位 0..3
  handNumber: number; // 当前第几局 (1..16)
  totalHands: number;
  wallRemaining: number;
  currentTurnSeat: number;
  turnDeadlineMs: number;
  lastDiscard: { seatIndex: number; tile: TileCode } | null;
  players: PublicPlayerState[];
  mySeat: number;
  pendingClaims: PendingClaimOption[];
  selfActions: SelfActionOption[];
  tingDiscardTiles: TileCode[];
  settlement: RoundSettlement | null;
  /** True when another player is responding to chi/pong/kong/hu/robbing-kong or flower replacement */
  awaitingOtherClaims?: boolean;
  /** Full per-hand history of this room (winner, fan, deltas & winner's full hand) */
  handHistory?: RoomHandHistoryItem[];
  voiceEnabled: boolean;
  voiceSession: VoiceSessionState | null;
}

export interface RoomHandHistoryItem {
  handNumber: number;
  roundWind: Wind;
  isDraw: boolean;
  winnerSeat: number | null;
  loserSeat: number | null;
  winType: RoundSettlement['winType'];
  totalFan: number;
  fans: FanItem[];
  winningTile: TileCode | null;
  winnerHand: TileCode[];
  winnerMelds: Meld[];
  winnerFlowers: TileCode[];
  coinDeltas: number[];
  playerNicknames: string[];
}

export interface GameVfxEvent {
  id: string;
  type: 'discard' | 'chi' | 'pong' | 'kong' | 'flower' | 'ting' | 'hu' | 'special_cutin' | 'bankruptcy';
  seatIndex: number;
  nickname?: string;
  characterId: CharacterId;
  tile?: TileCode;
  label?: string;
  subLabel?: string;
  fanTotal?: number;
  tiles?: TileCode[];
  /** Specific meld tiles for chi / pong / kong VFX */
  meldTiles?: TileCode[];
  /** The claimed tile to highlight/glow in chi / pong / kong VFX */
  highlightTile?: TileCode;
  /** True for concealed kong (暗杠): renders 4 face-down tile backs */
  concealedKong?: boolean;
}

export type AnnouncementDisplayType = 'marquee' | 'popup' | 'center' | 'maintenance';

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  displayTypes: AnnouncementDisplayType[];
  priority: number;
  pinned: boolean;
  popupFrequency: 'once' | 'daily';
  marqueeRepeat: number;
  startAt: string | null;
  endAt: string | null;
  active: boolean;
  createdAt: string;
  isRead?: boolean;
}

export interface SystemConfig {
  initialCoins: number;
  dailyBankruptcyAmount: number;
  dailyBankruptcyLimit: number;
  dailyCheckinReward: number;
  allowRegistration: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  characterPrices: Record<CharacterId, number>;
  characterDiscounts: Record<CharacterId, number>;
  cosmeticPrices: Record<string, number>;
  cosmeticDiscounts: Record<string, number>;
  livekitUrl: string;
  livekitApiKey: string;
  pachinkoRtp: number;
  livekitApiSecret: string;
}

export interface UserProfile {
  id: string;
  username: string;
  nickname: string;
  role: 'player' | 'admin';
  coins: number;
  rankName: string;
  equippedCharacter: CharacterId;
  equippedTableMat: string;
  equippedTileBack: string;
  equippedAvatarFrame: string;
  unlockedCharacters: CharacterId[];
  unlockedCosmetics: string[];
  checkedInToday: boolean;
  bankruptcyRemainingToday: number;
  /** Server-gated Mahjong cheat permission (only populated when enabled by admin) */
  cheatEnabled?: boolean;
  cheatConfig?: MahjongCheatConfig;
}

export type MahjongCheatDealTier = 'off' | 'good' | 'tenpai' | 'tianhu';
export type MahjongCheatFanRoute =
  | 'off'
  | 'thirteen_orphans'
  | 'nine_gates'
  | 'big_four_winds'
  | 'big_three_dragons'
  | 'all_green'
  | 'seven_shifted_pairs'
  | 'all_terminals'
  | 'all_honors'
  | 'little_four_winds'
  | 'little_three_dragons'
  | 'full_flush'
  | 'seven_pairs'
  | 'all_pungs';

export interface MahjongCheatConfig {
  dealTier: MahjongCheatDealTier;
  dealBoostPct: number; // 0..100
  drawBoostPct: number; // 0..100
  fanRoute: MahjongCheatFanRoute;
  noDealIn: boolean;
  xrayHands: boolean;
}

// ==================== 希望之船 · 限定猜拳 (Espoir RPS) ====================
export type RpsCard = 'rock' | 'scissors' | 'paper';

export interface RpsCounts {
  rock: number;
  scissors: number;
  paper: number;
}

export interface EspoirPlayerPublicState {
  seatIndex: 0 | 1;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  isBot?: boolean;
  coins: number;
  stars: number;
  connected: boolean;
  hasPlacedCard: boolean;
  checked: boolean;
  /**
   * For self: immediately reflects remaining cards after placing/swapping on table.
   * For opponent: ONLY updated after both players CHECK and reveal!
   */
  displayedCounts: RpsCounts;
  /** Only populated for viewer's own seat while choosing */
  myPlacedCard?: RpsCard | null;
  /** Populated for both seats during reveal phase */
  revealedCard?: RpsCard | null;
}

export interface EspoirRoundResult {
  round: number;
  cards: [RpsCard, RpsCard];
  winnerSeat: 0 | 1 | null; // null = draw
  label: string;
}

export interface EspoirSettlement {
  reason: 'stars_depleted' | 'cards_exhausted' | 'forfeit';
  winnerSeat: 0 | 1 | null;
  forfeitSeat?: 0 | 1;
  finalStars: [number, number];
  coinPayouts: [number, number]; // stars * 900
  finalCoins: [number, number];
  totalRounds: number;
}

export interface EspoirRoomSnapshot {
  roomId: string;
  roomCode: string;
  hostSeat: 0 | 1;
  status: 'waiting' | 'playing' | 'revealing' | 'finished';
  roundNumber: number;
  /** Top-center LED scoreboard: strictly updated ONLY after both players reveal */
  totalRemainingBoard: RpsCounts;
  players: [EspoirPlayerPublicState | null, EspoirPlayerPublicState | null];
  mySeat: number;
  lastRoundResult: EspoirRoundResult | null;
  settlement: EspoirSettlement | null;
  voiceEnabled?: boolean;
  voiceSession?: VoiceSessionState | null;
}

export interface OnlineUserSummary {
  userId: string;
  nickname: string;
  characterId: CharacterId;
  coins: number;
  status: 'idle' | 'in_room' | 'in_game';
  isFriend?: boolean;
  friendRequestSent?: boolean;
  friendRequestReceived?: boolean;
}

export interface FriendSummary {
  userId: string;
  nickname: string;
  characterId: CharacterId;
  coins: number;
  status: 'offline' | 'idle' | 'in_room' | 'in_game';
}

export interface FriendRequestItem {
  id: string;
  fromUserId: string;
  fromNickname: string;
  fromCharacterId: CharacterId;
  toUserId: string;
  createdAt: string;
}

export interface RoomInvitePayload {
  gameType?: 'mahjong' | 'espoir' | 'brave' | 'dice';
  roomCode: string;
  fromUserId: string;
  fromNickname: string;
  fromCharacterId: CharacterId;
  rules?: RoomRules;
}

export interface VoiceSessionState {
  active: boolean;
  mode?: 'audio' | 'video';
  hostUserId: string;
  hostNickname: string;
  participantIds: string[];
}

export interface VoiceInvitePayload {
  mode?: 'audio' | 'video';
  roomCode: string;
  hostUserId: string;
  hostNickname: string;
  hostCharacterId: CharacterId;
}

export interface ReplaySeatState {
  seatIndex: number;
  userId: string | null;
  nickname: string;
  characterId: CharacterId;
  wind: Wind;
  isBot: boolean;
  isTing: boolean;
  hand: TileCode[];
  melds: Meld[];
  discards: TileCode[];
  flowers: TileCode[];
}

export interface ReplayFrame {
  step: number;
  actionSeat: number;
  actionType: 'deal' | 'draw' | 'flower' | 'discard' | 'chi' | 'pong' | 'kong' | 'ting' | 'hu' | 'draw_end';
  actionTile?: TileCode;
  actionLabel: string;
  wallRemaining: number;
  lastDiscard: { seatIndex: number; tile: TileCode } | null;
  seats: ReplaySeatState[];
}

export interface MatchReplayData {
  matchId: string;
  roomCode: string;
  handNumber: number;
  roundWind: Wind;
  dealerSeat: number;
  mySeat: number;
  isDraw: boolean;
  winnerSeat: number | null;
  winType: string;
  totalFan: number;
  fans: { name: string; points: number; count: number }[];
  createdAt: string;
  frames: ReplayFrame[];
}

// ==================== 勇敢者之路 · 74m 多人走钢梁 ====================
export type BravePlayerStatus = 'waiting' | 'walking' | 'wind' | 'shocked' | 'finished' | 'fallen' | 'forfeit' | 'timeout';

export interface BravePlayerPublicState {
  seatIndex: number;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  coins: number;
  connected: boolean;
  ready: boolean;
  status: BravePlayerStatus;
  step: number;
  mistakes: number;
  windHits: number;
  windIdle: number;
  windCleared: number;
  finishRank: number | null; // 1..6
  finishTimeMs: number | null;
  payout: number;
  /** Timestamp of latest shock/fall/step event for client animation triggers */
  lastEventType?: 'step' | 'shock' | 'wind_start' | 'wind_hit' | 'wind_clear' | 'fall' | 'finish' | 'forfeit';
  lastEventAt?: number;
}

export interface BraveRoomSnapshot {
  roomId: string;
  roomCode: string;
  hostUserId: string;
  tier: 'low' | 'mid' | 'high';
  status: 'waiting' | 'playing' | 'finished';
  /** Deterministic seed for current match (0 while waiting) */
  seed: number;
  startedAt: number | null;
  /** Server timestamp when 1st player finished and countdown started */
  countdownStartedAt: number | null;
  countdownEndsAt: number | null;
  countdownSec: number;
  playerCountAtStart: number;
  players: BravePlayerPublicState[];
  myUserId: string;
  voiceEnabled?: boolean;
  voiceSession?: VoiceSessionState | null;
}

// ==================== 地下骰子 · 地下大通铺 (Chinchirorin) ====================
export type DicePhase =
  | 'waiting'
  | 'dealer_offer'
  | 'betting'
  | 'dealer_rolling'
  | 'players_rolling'
  | 'round_settlement';

export interface DiceRollEvent {
  seq: number;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  isDealer: boolean;
  attempt: number; // 1..3
  dice: [number, number, number];
  isOutOfBowl: boolean;
  ohtsukiSkillTriggered: boolean;
  greenBoostTriggered?: boolean;
  chargePower: number; // 0..1
  hand: import('./diceEngine').DiceHandResult;
  isReversal?: boolean;
  ts: number;
}

export interface DicePlayerPublicState {
  seatIndex: number;
  userId: string;
  nickname: string;
  characterId: CharacterId;
  isBot: boolean;
  coins: number;
  connected: boolean;
  ready: boolean;
  bet: number;
  betLocked: boolean;
  attemptsUsed: number;
  finalHand: import('./diceEngine').DiceHandResult | null;
  lastRoundDelta: number;
  lastRoundMult: number;
}

export interface DiceRollAttemptSummary {
  dice: [number, number, number];
  isOutOfBowl: boolean;
  ohtsukiSkill?: boolean;
  greenBoost?: boolean;
}

export interface DiceRoundSettlementRow {
  userId: string;
  nickname: string;
  characterId: CharacterId;
  isDealer: boolean;
  bet: number;
  hand: import('./diceEngine').DiceHandResult | null;
  rollHistory: DiceRollAttemptSummary[];
  delta: number;
  mult: number;
  coinsAfter: number;
}

export interface DiceRoundSettlement {
  roundNumber: number;
  dealerUserId: string;
  dealerNickname: string;
  dealerHand: import('./diceEngine').DiceHandResult | null;
  nextDealerHint: string;
  rows: DiceRoundSettlementRow[];
  settledAt: number;
}

export interface DiceRoomSnapshot {
  roomId: string;
  roomCode: string;
  hostUserId: string;
  maxBet: number; // 2000 | 5000 | 20000
  phase: DicePhase;
  roundNumber: number;
  dealerSeat: number;
  dealerRoundCount: number; // 1 or 2
  dealerOfferSeat: number;
  activeRollSeat: number;
  /** Random 5% (18°) danger zone start angle on the circular charge button for the current turn */
  dangerStartDeg: number;
  /** Random short green lucky arc start angle (non-overlapping with red) */
  greenStartDeg: number;
  /** Green lucky arc angular span (7.2° normal, 10.8° for Hyoudou 1.5x passive) */
  greenSpanDeg: number;
  turnDeadlineAt: number | null;
  players: DicePlayerPublicState[];
  lastRoll: DiceRollEvent | null;
  settlement: DiceRoundSettlement | null;
  myUserId: string;
  voiceEnabled?: boolean;
  voiceSession?: VoiceSessionState | null;
}

export interface DiceMatchRecordSummary {
  id: string;
  roomCode: string;
  roundNumber: number;
  maxBet: number;
  dealerNickname: string;
  myDelta: number;
  myHandLabel: string;
  playerCount: number;
  createdAt: string;
}

export interface DiceMatchReplayData {
  id: string;
  roomCode: string;
  roundNumber: number;
  maxBet: number;
  dealerUserId: string;
  players: {
    seatIndex: number;
    userId: string;
    nickname: string;
    characterId: CharacterId;
    isBot: boolean;
    bet: number;
  }[];
  rolls: DiceRollEvent[];
  settlement: DiceRoundSettlement;
  createdAt: string;
}
