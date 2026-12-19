import { soundEngine } from './soundEngine';
import {
  LocalVideoTrack,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';

export interface VoiceClientStatus {
  connected: boolean;
  mode: 'audio' | 'video';
  micEnabled: boolean;
  cameraEnabled: boolean;
  speakerEnabled: boolean;
  videoUserIds: string[];
  error?: string;
}

class VoiceChatClient {
  private room: Room | null = null;
  private remoteAudioEls = new Map<string, HTMLAudioElement>();
  private videoTracks = new Map<string, RemoteTrack | LocalVideoTrack>();
  public connected = false;
  public mode: 'audio' | 'video' = 'audio';
  public micEnabled = true;
  public cameraEnabled = false;
  public speakerEnabled = true;
  private onStatusChange: ((state: VoiceClientStatus) => void) | null = null;

  public setListener(cb: ((state: VoiceClientStatus) => void) | null): void {
    this.onStatusChange = cb;
  }

  private emit(error?: string): void {
    this.onStatusChange?.({
      connected: this.connected,
      mode: this.mode,
      micEnabled: this.micEnabled,
      cameraEnabled: this.cameraEnabled,
      speakerEnabled: this.speakerEnabled,
      videoUserIds: Array.from(this.videoTracks.keys()),
      error,
    });
  }

  public attachVideoElement(userId: string, el: HTMLVideoElement | null): void {
    if (!el) return;
    const track = this.videoTracks.get(userId);
    if (!track) return;
    try {
      if (track.attachedElements && track.attachedElements.includes(el)) {
        if (el.paused) el.play().catch(() => {});
        return;
      }
      track.attach(el);
      el.play().catch(() => {});
    } catch {
      // ignore attach race
    }
  }

  public detachVideoElement(userId: string, el: HTMLVideoElement | null): void {
    if (!el) return;
    const track = this.videoTracks.get(userId);
    if (track) {
      try {
        track.detach(el);
      } catch {
        // ignore
      }
    }
  }

  private syncRemoteVideoForParticipant(identity: string, track: RemoteTrack, muted: boolean): void {
    if (muted) {
      this.videoTracks.delete(identity);
    } else {
      this.videoTracks.set(identity, track);
    }
    this.emit();
  }

  private attachAudioTrack(track: RemoteTrack, pub: RemoteTrackPublication): void {
    if (track.kind !== Track.Kind.Audio) return;
    const key = pub.trackSid || track.sid || String(Date.now());
    this.detachAudioTrack(key);
    const el = track.attach() as HTMLAudioElement;
    el.autoplay = true;
    (el as unknown as { playsInline?: boolean }).playsInline = true;
    el.muted = !this.speakerEnabled;
    el.volume = 1.0;
    el.style.display = 'none';
    document.body.appendChild(el);
    this.remoteAudioEls.set(key, el);
    el.play().catch(() => {});
  }

  private detachAudioTrack(key: string): void {
    const el = this.remoteAudioEls.get(key);
    if (el) {
      el.pause();
      el.srcObject = null;
      el.remove();
      this.remoteAudioEls.delete(key);
    }
  }

  public async connect(url: string, token: string, mode: 'audio' | 'video' = 'audio'): Promise<void> {
    await this.disconnect();
    this.mode = mode;

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      videoCaptureDefaults: {
        facingMode: 'user',
        resolution: { width: 320, height: 320, frameRate: 20 },
      },
    });
    this.room = room;

    room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
      if (track.kind === Track.Kind.Audio) {
        this.attachAudioTrack(track, pub);
      } else if (track.kind === Track.Kind.Video) {
        this.syncRemoteVideoForParticipant(participant.identity, track, Boolean(pub.isMuted));
      }
    });

    room.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
      if (track.kind === Track.Kind.Audio) {
        track.detach().forEach((el) => el.remove());
        this.detachAudioTrack(pub.trackSid || track.sid || '');
      } else if (track.kind === Track.Kind.Video) {
        this.videoTracks.delete(participant.identity);
        this.emit();
      }
    });

    room.on(RoomEvent.TrackMuted, (pub, participant) => {
      if (pub.kind === Track.Kind.Video) {
        this.videoTracks.delete(participant.identity);
        this.emit();
      }
    });

    room.on(RoomEvent.TrackUnmuted, (pub, participant) => {
      if (pub.kind === Track.Kind.Video && pub.track) {
        if (participant.isLocal) {
          this.videoTracks.set(participant.identity, pub.track as LocalVideoTrack);
        } else {
          this.videoTracks.set(participant.identity, pub.track as RemoteTrack);
        }
        this.emit();
      }
    });

    room.on(RoomEvent.LocalTrackPublished, (pub, participant) => {
      if (pub.kind === Track.Kind.Video && pub.track) {
        this.videoTracks.set(participant.identity, pub.track as LocalVideoTrack);
        this.emit();
      }
    });

    room.on(RoomEvent.LocalTrackUnpublished, (pub, participant) => {
      if (pub.kind === Track.Kind.Video) {
        this.videoTracks.delete(participant.identity);
        this.emit();
      }
    });

    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      this.videoTracks.delete(participant.identity);
      this.emit();
    });

    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      soundEngine.setVoiceSpeaking(speakers.length > 0);
    });

    room.on(RoomEvent.Disconnected, () => {
      soundEngine.setVoiceCallActive(false);
      try {
        const nav = navigator as unknown as { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'auto';
      } catch {}
      this.cleanupAudioEls();
      this.videoTracks.clear();
      this.connected = false;
      this.cameraEnabled = false;
      this.mode = 'audio';
      this.room = null;
      this.emit();
    });

    try {
      soundEngine.setVoiceCallActive(true);
      try {
        const nav = navigator as unknown as { audioSession?: { type: string } };
        if (nav.audioSession) {
          nav.audioSession.type = 'play-and-record';
        }
      } catch {
        // Ignore unsupported audioSession
      }
      await room.connect(url, token);
      this.connected = true;
      this.speakerEnabled = true;
      room.startAudio().catch(() => {});

      try {
        await room.localParticipant.setMicrophoneEnabled(true);
        this.micEnabled = true;
      } catch (micErr) {
        // Retry once with minimal audio constraints in case device rejects default constraints
        try {
          await room.localParticipant.setMicrophoneEnabled(true, {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          });
          this.micEnabled = true;
        } catch (retryErr) {
          this.micEnabled = false;
          const e = retryErr instanceof Error ? retryErr : micErr instanceof Error ? micErr : null;
          const detail = e ? `${e.name}${e.message ? ': ' + e.message : ''}` : '';
          this.emit(detail ? `未获取到麦克风权限（${detail}），已以仅收听模式加入` : '未获取到麦克风权限，已以仅收听模式加入');
        }
      }

      if (mode === 'video') {
        try {
          await room.localParticipant.setCameraEnabled(true);
          this.cameraEnabled = true;
        } catch {
          this.cameraEnabled = false;
          this.emit('未获取到摄像头权限，已以纯语音模式加入');
        }
      } else {
        this.cameraEnabled = false;
      }
      this.emit();
    } catch (err) {
      this.cleanupAudioEls();
      this.videoTracks.clear();
      this.connected = false;
      this.cameraEnabled = false;
      this.room = null;
      const msg = err instanceof Error ? err.message : '连接语音服务器失败';
      this.emit(`语音连接失败：${msg}`);
      throw err;
    }
  }

  public async setMicEnabled(enabled: boolean): Promise<boolean> {
    if (!this.room || !this.connected) return false;
    try {
      await this.room.localParticipant.setMicrophoneEnabled(enabled);
      this.micEnabled = enabled;
      this.emit();
      return true;
    } catch (err) {
      this.micEnabled = false;
      const detail = err instanceof Error ? `${err.name}${err.message ? ': ' + err.message : ''}` : '';
      this.emit(detail ? `无法开启麦克风（${detail}）` : '无法开启麦克风，请检查浏览器麦克风权限');
      return false;
    }
  }

  public async setCameraEnabled(enabled: boolean): Promise<boolean> {
    if (!this.room || !this.connected) return false;
    try {
      await this.room.localParticipant.setCameraEnabled(enabled);
      this.cameraEnabled = enabled;
      const localId = this.room.localParticipant.identity;
      if (!enabled) {
        this.videoTracks.delete(localId);
      } else {
        const pub = this.room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (pub?.track) {
          this.videoTracks.set(localId, pub.track as LocalVideoTrack);
        }
      }
      this.emit();
      return true;
    } catch {
      this.cameraEnabled = false;
      this.emit('无法开启摄像头，请检查浏览器摄像头权限');
      return false;
    }
  }

  public setSpeakerEnabled(enabled: boolean): void {
    this.speakerEnabled = enabled;
    for (const el of this.remoteAudioEls.values()) {
      el.muted = !enabled;
      if (enabled) el.play().catch(() => {});
    }
    if (enabled && this.room) {
      this.room.startAudio().catch(() => {});
    }
    this.emit();
  }

  private cleanupAudioEls(): void {
    for (const el of this.remoteAudioEls.values()) {
      el.pause();
      el.srcObject = null;
      el.remove();
    }
    this.remoteAudioEls.clear();
  }

  public async disconnect(): Promise<void> {
    soundEngine.setVoiceCallActive(false);
    try {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'auto';
    } catch {}
    this.cleanupAudioEls();
    this.videoTracks.clear();
    if (this.room) {
      const r = this.room;
      this.room = null;
      this.connected = false;
      try {
        await r.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    } else {
      this.connected = false;
    }
    this.mode = 'audio';
    this.micEnabled = true;
    this.cameraEnabled = false;
    this.speakerEnabled = true;
    this.emit();
  }
}

export const voiceClient = new VoiceChatClient();
