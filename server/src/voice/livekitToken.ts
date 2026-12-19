import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) {
  (globalThis as unknown as { crypto: typeof webcrypto }).crypto = webcrypto;
}
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { getSystemConfig } from '../db';

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

/** Read LiveKit SFU config dynamically from Admin system_config in SQLite */
export function getLiveKitConfig(): LiveKitConfig | null {
  const cfg = getSystemConfig();
  const url = (cfg.livekitUrl || '').trim();
  const apiKey = (cfg.livekitApiKey || '').trim();
  const apiSecret = (cfg.livekitApiSecret || '').trim();
  if (!url || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret };
}

export function isLiveKitConfigured(): boolean {
  return getLiveKitConfig() !== null;
}

/**
 * Verify live connectivity AND API Key/Secret validity against a LiveKit server
 * by executing an authenticated RoomServiceClient.listRooms() RPC call.
 */
export async function verifyLiveKitConnection(
  url: string,
  apiKey: string,
  apiSecret: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanUrl = url.trim();
  const cleanKey = apiKey.trim();
  const cleanSecret = apiSecret.trim();

  if (!/^wss?:\/\/.+/i.test(cleanUrl) && !/^https?:\/\/.+/i.test(cleanUrl)) {
    return { ok: false, error: 'LiveKit 地址格式不正确，请以 wss:// 或 ws:// 开头' };
  }

  const httpUrl = cleanUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
  const client = new RoomServiceClient(httpUrl, cleanKey, cleanSecret);

  try {
    await Promise.race([
      client.listRooms(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('连接 LiveKit 超时（8秒）')), 8000)
      ),
    ]);
    return { ok: true };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const lower = rawMsg.toLowerCase();
    if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('invalid') || lower.includes('token') || lower.includes('signature')) {
      return { ok: false, error: `LiveKit API Key 或 Secret 校验失败（鉴权未通过：${rawMsg}），请检查是否与服务器 /var/lib/livekit/livekit.yaml 一致` };
    }
    return { ok: false, error: `无法连接到 LiveKit 服务（${rawMsg}）` };
  }
}

export async function createLiveKitJoinToken(params: {
  roomName: string;
  userId: string;
  nickname: string;
}): Promise<{ ok: true; url: string; token: string; roomName: string } | { ok: false; error: string }> {
  const cfg = getLiveKitConfig();
  if (!cfg) {
    return {
      ok: false,
      error: '管理员尚未在后台配置 LiveKit 语音服务，暂无法开启语音',
    };
  }

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: params.userId,
    name: params.nickname,
    ttl: '2h',
  });
  at.addGrant({
    roomJoin: true,
    room: params.roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
  });

  const token = await at.toJwt();
  return {
    ok: true,
    url: cfg.url,
    token,
    roomName: params.roomName,
  };
}
