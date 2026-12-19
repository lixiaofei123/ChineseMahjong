import { AccessToken } from 'livekit-server-sdk';

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

export function getLiveKitConfig(): LiveKitConfig | null {
  const url = (process.env.LIVEKIT_URL || '').trim();
  const apiKey = (process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = (process.env.LIVEKIT_API_SECRET || '').trim();
  if (!url || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret };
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
      error: '服务端尚未配置开源语音服务（LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET）',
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
