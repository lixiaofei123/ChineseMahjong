import {
  Meld,
  PendingClaimOption,
  RoomRules,
  TileCode,
  WIND_NAMES,
  Wind,
  findWaitingTiles,
} from '@guobiao/shared';
import { getLlmBotById } from '../db';

export interface LlmOpponentPublicInfo {
  relation: '上家' | '对家' | '下家';
  wind: string;
  score: number;
  isTing: boolean;
  melds: { type: string; tiles: string[] }[];
  flowers: TileCode[];
  discards: TileCode[];
}

export interface LlmDecisionContext {
  botId: string;
  roundWind: Wind;
  seatWind: Wind;
  isDealer: boolean;
  handNumber: number;
  totalHands: number;
  wallRemaining: number;
  rules: RoomRules;
  hand: TileCode[];
  lastDrawn?: TileCode;
  melds: Meld[];
  flowers: TileCode[];
  isTing: boolean;
  tingDiscardTiles?: TileCode[];
  opponents: LlmOpponentPublicInfo[];
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl || '').trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callOpenAiCompatible(
  botId: string,
  systemPrompt: string,
  userPayload: Record<string, unknown>,
  timeoutMs = 45000
): Promise<Record<string, unknown> | null> {
  const bot = getLlmBotById(botId);
  if (!bot || !bot.enabled || !bot.baseUrl || !bot.modelName) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = normalizeEndpoint(bot.baseUrl);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (bot.apiKey) {
      headers['Authorization'] = `Bearer ${bot.apiKey}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: bot.modelName,
        temperature: 0.25,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(userPayload) },
        ],
      }),
    });

    if (!res.ok) {
      console.warn(`[LLM Bot:${bot.name}] HTTP ${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    return extractJsonObject(content);
  } catch (err) {
    console.warn(`[LLM Bot:${botId}] request failed:`, err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildPublicSummary(ctx: LlmDecisionContext) {
  return {
    meta: {
      roundWind: `${WIND_NAMES[ctx.roundWind]}风圈`,
      myWind: `${WIND_NAMES[ctx.seatWind]}风`,
      isDealer: ctx.isDealer,
      hand: `${ctx.handNumber}/${ctx.totalHands}`,
      wallRemaining: ctx.wallRemaining,
      extendedRules: Boolean(ctx.rules.extendedRules),
      minFan: ctx.rules.minFan,
      includeFlowers: ctx.rules.includeFlowers,
    },
    self: {
      hand: ctx.hand,
      lastDrawn: ctx.lastDrawn || null,
      melds: ctx.melds.map((m) => ({ type: m.type, tiles: m.tiles })),
      flowers: ctx.flowers,
      isTing: ctx.isTing,
      tingDiscardTiles: ctx.tingDiscardTiles || [],
      currentWaits: ctx.hand.length + ctx.melds.length * 3 === 13 ? findWaitingTiles(ctx.hand, ctx.melds) : [],
    },
    opponents: ctx.opponents,
  };
}

export async function askLlmDiscard(
  ctx: LlmDecisionContext
): Promise<{ tile: TileCode; declareTing?: boolean; reason?: string } | null> {
  const uniqueTiles = Array.from(new Set(ctx.hand));
  if (uniqueTiles.length === 0) return null;

  const systemPrompt = [
    '你是一名精通中国国标麻将（MCR 81番）的高手玩家。',
    '请根据当前公开桌面信息和自己的手牌，选择最优的一张出牌。',
    '牌代码说明：W1-W9=一万~九万，T1-T9=一条~九条，B1-B9=一筒~九筒，F1-F4=东南西北，J1-J3=中发白。',
    '你必须严格只返回合法的 JSON 对象，不要包含任何多余文字。',
    '格式：{"action":"discard","tile":"<牌代码>","declareTing":false,"reason":"<简短理由>"}',
    '注意：tile 必须严格来自 legalTiles 列表；仅当 tile 在 self.tingDiscardTiles 中且 meta.extendedRules 为 true 时，才可将 declareTing 设为 true。',
  ].join('\n');

  const payload = {
    decisionType: 'discard',
    legalTiles: uniqueTiles,
    ...buildPublicSummary(ctx),
  };

  const parsed = await callOpenAiCompatible(ctx.botId, systemPrompt, payload);
  if (!parsed) return null;

  const tile = String(parsed.tile || '') as TileCode;
  if (!uniqueTiles.includes(tile)) return null;

  const wantTing =
    Boolean(parsed.declareTing) &&
    Boolean(ctx.rules.extendedRules) &&
    Boolean(ctx.tingDiscardTiles?.includes(tile));

  return {
    tile,
    declareTing: wantTing,
    reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 60) : undefined,
  };
}

export async function askLlmClaim(
  ctx: LlmDecisionContext,
  options: PendingClaimOption[]
): Promise<{ type: 'chi' | 'pong' | 'kong' | 'pass'; tiles?: TileCode[]; reason?: string } | null> {
  const nonHu = options.filter((o) => o.type !== 'hu');
  if (nonHu.length === 0) return null;

  const legalClaims = nonHu.map((o, idx) => ({
    index: idx,
    type: o.type,
    tiles: o.tiles || [],
  }));
  legalClaims.push({ index: -1, type: 'pass' as any, tiles: [] });

  const systemPrompt = [
    '你是一名精通中国国标麻将（MCR 81番）的高手玩家。',
    '请决定是否响应其他玩家打出的牌（吃/碰/明杠 或 过）。',
    '你必须严格只返回合法的 JSON 对象，不要包含任何多余文字。',
    '格式：{"index":<来自 legalClaims 的 index>,"reason":"<简短理由>"}',
    '选择 -1 表示「过」。',
  ].join('\n');

  const payload = {
    decisionType: 'claim',
    legalClaims,
    ...buildPublicSummary(ctx),
  };

  const parsed = await callOpenAiCompatible(ctx.botId, systemPrompt, payload);
  if (!parsed) return null;

  const idx = Number(parsed.index);
  if (!Number.isFinite(idx) || idx === -1) {
    return { type: 'pass', reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 60) : undefined };
  }
  const picked = nonHu[idx];
  if (!picked) return null;
  if (picked.type === 'chi' || picked.type === 'pong' || picked.type === 'kong') {
    return {
      type: picked.type,
      tiles: picked.tiles,
      reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 60) : undefined,
    };
  }
  return { type: 'pass' };
}
