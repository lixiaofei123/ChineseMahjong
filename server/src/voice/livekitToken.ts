import { AccessToken } from 'livekit-server-sdk';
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
