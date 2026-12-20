import React, { useEffect, useRef, useState } from 'react';
import {
  CHARACTER_MAP,
  DiceMatchRecordSummary,
  DiceMatchReplayData,
} from '@guobiao/shared';
import { ChevronLeft, ChevronRight, Film, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { apiFetch } from '../api';
import { useIsTablet } from '../hooks/useIsTablet';
import { DICE_TARGET_ANGLES, drawSeamless3DDie } from './dice3dRenderer';

interface DiceReplayModalProps {
  onClose: () => void;
}

const PAGE_SIZE = 5;

export const DiceReplayModal: React.FC<DiceReplayModalProps> = ({ onClose }) => {
  const isTablet = useIsTablet();
  const [records, setRecords] = useState<DiceMatchRecordSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [activeReplay, setActiveReplay] = useState<DiceMatchReplayData | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ records: DiceMatchRecordSummary[] }>('/api/dice/records')
      .then((res) => setRecords(res.records || []))
      .catch(() => setRecords([]))
      .finally(() => setLoading(false));
  }, []);

  const openReplay = async (id: string) => {
    try {
      const res = await apiFetch<{ replay: DiceMatchReplayData }>(`/api/dice/records/${id}`);
      setActiveReplay(res.replay);
      setStepIdx(0);
      setPlaying(true);
    } catch {
      // ignore
    }
  };

  // Playback timer
  useEffect(() => {
    if (!activeReplay || !playing) return;
    const maxStep = activeReplay.rolls.length; // index == rolls.length shows final settlement
    if (stepIdx >= maxStep) {
      setPlaying(false);
      return;
    }
    const ms = Math.round(1400 / speed);
    const t = window.setTimeout(() => setStepIdx((s) => Math.min(maxStep, s + 1)), ms);
    return () => window.clearTimeout(t);
  }, [activeReplay, playing, stepIdx, speed]);

  // Draw 3D dice for current replay step
  useEffect(() => {
    if (!activeReplay || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = isTablet ? 260 : 200;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const roll = activeReplay.rolls[Math.min(stepIdx, Math.max(0, activeReplay.rolls.length - 1))];
    if (!roll) return;

    const cx = size / 2;
    const cy = size / 2;
    const dieS = isTablet ? 18 : 14;
    const offsets: [number, number, number][] = [
      [-dieS * 1.9, -dieS * 0.7, 0.2],
      [dieS * 1.9, -dieS * 0.9, -0.35],
      [0, dieS * 1.85, 0.45],
    ];
    roll.dice.forEach((val, i) => {
      const tgt = DICE_TARGET_ANGLES[val] || DICE_TARGET_ANGLES[1];
      const [ox, oy, rz] = offsets[i];
      const foulShift = roll.isOutOfBowl && i === 2 ? dieS * 3.1 : 0;
      drawSeamless3DDie(
        ctx,
        cx + ox + foulShift,
        cy + oy + foulShift * 0.6,
        0,
        dieS,
        tgt.rx,
        tgt.ry,
        rz,
        roll.ohtsukiSkillTriggered,
        roll.ohtsukiSkillTriggered
      );
    });
  }, [activeReplay, stepIdx, isTablet]);

  const totalPages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const pageItems = records.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 95,
        background: 'rgba(5, 8, 16, 0.9)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isTablet ? 24 : 12,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: 'min(920px, 96vw)',
          height: isTablet ? 'min(620px, 90vh)' : 'min(365px, 92vh)',
          background: 'linear-gradient(165deg, rgba(16,20,34,0.98) 0%, rgba(9,12,21,0.99) 100%)',
          border: '1.5px solid rgba(212, 166, 74, 0.65)',
          borderRadius: 16,
          boxShadow: '0 24px 64px rgba(0,0,0,0.85)',
          padding: isTablet ? '18px 22px' : '12px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: isTablet ? 14 : 8,
          overflow: 'hidden',
        }}
      >
        {/* Header (Fixed Height) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: 34, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Film size={18} color="#facc15" />
            <span style={{ fontSize: isTablet ? 18 : 15, fontWeight: 900, color: '#fde047', letterSpacing: 1 }}>
              {activeReplay
                ? `地下骰子回放 · 房号 ${activeReplay.roomCode} 第 ${activeReplay.roundNumber} 轮`
                : '地下骰子 · 对局记录与步进回放'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {activeReplay && (
              <button
                onClick={() => {
                  setPlaying(false);
                  setActiveReplay(null);
                }}
                style={{
                  padding: '5px 12px',
                  borderRadius: 8,
                  background: 'rgba(15, 28, 34, 0.9)',
                  border: '1px solid rgba(52, 211, 153, 0.5)',
                  color: '#a7f3d0',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                返回列表
              </button>
            )}
            <button
              onClick={onClose}
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: 'rgba(30, 41, 59, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.35)',
                color: '#e2e8f0',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body (Zero Scrollbar — Fixed Grid / Paginated) */}
        {!activeReplay ? (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
            {loading ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 14 }}>
                正在读取地下骰子对局记录...
              </div>
            ) : records.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 14 }}>
                暂无地下骰子对局记录，完成一轮对局后会自动保存回放。
              </div>
            ) : (
              <div style={{ flex: 1, display: 'grid', gridTemplateRows: `repeat(${PAGE_SIZE}, 1fr)`, gap: 7, minHeight: 0 }}>
                {pageItems.map((rec) => (
                  <div
                    key={rec.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: isTablet ? '0 16px' : '0 12px',
                      borderRadius: 10,
                      background: 'linear-gradient(90deg, rgba(18,24,42,0.92), rgba(12,16,28,0.95))',
                      border: '1px solid rgba(212, 166, 74, 0.32)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: 'rgba(250,204,21,0.16)',
                          border: '1px solid rgba(250,204,21,0.45)',
                          color: '#fef08a',
                          fontSize: 11,
                          fontWeight: 800,
                        }}
                      >
                        房号 {rec.roomCode} · 第{rec.roundNumber}轮
                      </span>
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: '#fff' }}>
                        庄：{rec.dealerNickname}
                      </span>
                      <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                        {rec.playerCount}人局 · 出目：{rec.myHandLabel}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span
                        style={{
                          fontSize: 13.5,
                          fontWeight: 900,
                          color: rec.myDelta > 0 ? '#fde047' : rec.myDelta < 0 ? '#fb7185' : '#94a3b8',
                          minWidth: 74,
                          textAlign: 'right',
                        }}
                      >
                        {rec.myDelta > 0 ? `+${rec.myDelta.toLocaleString()}` : rec.myDelta.toLocaleString()} 金
                      </span>
                      <button
                        onClick={() => openReplay(rec.id)}
                        style={{
                          padding: '5px 14px',
                          borderRadius: 8,
                          border: '1px solid #fef08a',
                          background: 'linear-gradient(90deg, #e11d48, #ea580c)',
                          color: '#fff',
                          fontSize: 12,
                          fontWeight: 900,
                          cursor: 'pointer',
                        }}
                      >
                        ▶ 回放
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pagination Footer (Zero Scrollbar) */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: 32, flexShrink: 0 }}>
              <span style={{ fontSize: 11.5, color: '#94a3b8' }}>共 {records.length} 条记录（保留最近 24 轮）</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  disabled={page <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 7,
                    background: 'rgba(30,41,59,0.85)',
                    border: '1px solid rgba(148,163,184,0.35)',
                    color: '#e2e8f0',
                    cursor: page <= 0 ? 'not-allowed' : 'pointer',
                    opacity: page <= 0 ? 0.4 : 1,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <ChevronLeft size={14} /> 上一页
                </button>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#fde047' }}>
                  {page + 1} / {totalPages}
                </span>
                <button
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 7,
                    background: 'rgba(30,41,59,0.85)',
                    border: '1px solid rgba(148,163,184,0.35)',
                    color: '#e2e8f0',
                    cursor: page >= totalPages - 1 ? 'not-allowed' : 'pointer',
                    opacity: page >= totalPages - 1 ? 0.4 : 1,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  下一页 <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Step-by-Step 3D Bowl Replay View (Strictly Fixed Zero-Overflow Grid) */
          (() => {
            const isSummaryStep = stepIdx >= activeReplay.rolls.length;
            const curRoll = activeReplay.rolls[Math.min(stepIdx, Math.max(0, activeReplay.rolls.length - 1))];
            return (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '44% 1fr', gap: 14 }}>
                  {/* Left: Top-Down Bowl + 3D Dice Replay Stage */}
                  <div
                    style={{
                      position: 'relative',
                      borderRadius: 14,
                      background: 'radial-gradient(circle at 50% 45%, rgba(250,204,21,0.12), rgba(10,13,22,0.94) 72%)',
                      border: '1px solid rgba(212, 166, 74, 0.4)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{ position: 'relative', width: isTablet ? 220 : 165, height: isTablet ? 220 : 165 }}>
                      <img
                        src="/assets/dice/bowl_topdown.png"
                        alt="俯视大碗"
                        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      />
                      <canvas
                        ref={canvasRef}
                        style={{
                          position: 'absolute',
                          top: '50%',
                          left: '50%',
                          transform: 'translate(-50%, -50%)',
                          width: isTablet ? 260 : 200,
                          height: isTablet ? 260 : 200,
                          pointerEvents: 'none',
                        }}
                      />
                    </div>
                    {curRoll && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: '4px 14px',
                          borderRadius: 8,
                          background: curRoll.ohtsukiSkillTriggered ? 'rgba(6,95,70,0.9)' : 'rgba(15,23,42,0.9)',
                          border: `1px solid ${curRoll.ohtsukiSkillTriggered ? '#34d399' : '#facc15'}`,
                          fontSize: 12.5,
                          fontWeight: 900,
                          color: curRoll.ohtsukiSkillTriggered ? '#a7f3d0' : '#fef08a',
                        }}
                      >
                        {isSummaryStep
                          ? '本轮结算完成'
                          : `${curRoll.nickname}（第${curRoll.attempt}掷）· ${curRoll.ohtsukiSkillTriggered ? '456专属技能 · ' : ''}${curRoll.hand.label}`}
                      </div>
                    )}
                  </div>

                  {/* Right: Players & Settlement Breakdown */}
                  <div
                    style={{
                      borderRadius: 14,
                      background: 'rgba(12, 16, 28, 0.9)',
                      border: '1px solid rgba(148,163,184,0.25)',
                      padding: 12,
                      display: 'grid',
                      gridTemplateRows: `repeat(${Math.max(2, activeReplay.settlement.rows.length)}, 1fr)`,
                      gap: 6,
                      overflow: 'hidden',
                    }}
                  >
                    {activeReplay.settlement.rows.map((row) => {
                      const isCurrentRoller = !isSummaryStep && curRoll?.userId === row.userId;
                      return (
                        <div
                          key={row.userId}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '0 10px',
                            borderRadius: 9,
                            background: isCurrentRoller ? 'rgba(250,204,21,0.16)' : 'rgba(15,23,42,0.78)',
                            border: isCurrentRoller ? '1.5px solid #facc15' : '1px solid rgba(148,163,184,0.2)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <img
                              src={(CHARACTER_MAP[row.characterId] || CHARACTER_MAP.kaiji).avatarUrl}
                              alt=""
                              style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', objectPosition: 'top' }}
                            />
                            <span style={{ fontSize: 12.5, fontWeight: 800, color: '#fff' }}>
                              {row.isDealer ? '【庄】' : ''}{row.nickname}
                            </span>
                            {!row.isDealer && (
                              <span style={{ fontSize: 11, color: '#94a3b8' }}>注 {row.bet.toLocaleString()}</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={{ fontSize: 11.5, color: '#cbd5e1', fontWeight: 700 }}>
                              {row.hand?.label ?? '—'}
                            </span>
                            {isSummaryStep && (
                              <span
                                style={{
                                  fontSize: 13,
                                  fontWeight: 900,
                                  color: row.delta > 0 ? '#fde047' : row.delta < 0 ? '#fb7185' : '#94a3b8',
                                  minWidth: 66,
                                  textAlign: 'right',
                                }}
                              >
                                {row.delta > 0 ? `+${row.delta.toLocaleString()}` : row.delta.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Playback Controls Bar (Fixed Height) */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: 36, flexShrink: 0 }}>
                  <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700 }}>
                    步进：{Math.min(stepIdx + 1, activeReplay.rolls.length + 1)} / {activeReplay.rolls.length + 1}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      onClick={() => { setPlaying(false); setStepIdx((s) => Math.max(0, s - 1)); }}
                      style={{ padding: '6px 10px', borderRadius: 8, background: 'rgba(30,41,59,0.9)', border: '1px solid rgba(148,163,184,0.35)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                    >
                      <SkipBack size={14} />
                    </button>
                    <button
                      onClick={() => {
                        if (stepIdx >= activeReplay.rolls.length) setStepIdx(0);
                        setPlaying((p) => !p);
                      }}
                      style={{ padding: '6px 18px', borderRadius: 8, background: 'linear-gradient(90deg, #e11d48, #ea580c)', border: '1px solid #fef08a', color: '#fff', fontWeight: 900, fontSize: 12.5, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
                    >
                      {playing ? <Pause size={14} /> : <Play size={14} />}
                      <span>{playing ? '暂停' : '播放'}</span>
                    </button>
                    <button
                      onClick={() => { setPlaying(false); setStepIdx((s) => Math.min(activeReplay.rolls.length, s + 1)); }}
                      style={{ padding: '6px 10px', borderRadius: 8, background: 'rgba(30,41,59,0.9)', border: '1px solid rgba(148,163,184,0.35)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                    >
                      <SkipForward size={14} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {([0.5, 1, 2] as const).map((sp) => (
                      <button
                        key={sp}
                        onClick={() => setSpeed(sp)}
                        style={{
                          padding: '4px 9px',
                          borderRadius: 7,
                          border: speed === sp ? '1px solid #facc15' : '1px solid rgba(148,163,184,0.3)',
                          background: speed === sp ? 'rgba(250,204,21,0.2)' : 'rgba(15,23,42,0.8)',
                          color: speed === sp ? '#fef08a' : '#94a3b8',
                          fontSize: 11.5,
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
};
