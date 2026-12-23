import React, { useEffect, useRef, useState } from 'react';

interface ImageCropModalProps {
  file: File;
  targetWidth: number;
  targetHeight: number;
  title: string;
  allowRemoveBg?: boolean;
  onCancel: () => void;
  onConfirm: (dataUrl: string) => Promise<void> | void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  file,
  targetWidth,
  targetHeight,
  title,
  allowRemoveBg = false,
  onCancel,
  onConfirm,
}) => {
  const [imgSrc, setImgSrc] = useState<string>('');
  const [origSrc, setOrigSrc] = useState<string>('');
  const [bgRemoved, setBgRemoved] = useState(false);
  const [removingBg, setRemovingBg] = useState(false);
  const [removeBgStatus, setRemoveBgStatus] = useState('');
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [scale, setScale] = useState<number>(1);
  const [minScale, setMinScale] = useState<number>(0.2);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number }>({ x: 0, y: 0, ox: 0, oy: 0 });
  const imgRef = useRef<HTMLImageElement | null>(null);

  const maxBoxW = Math.min(340, typeof window !== 'undefined' ? window.innerWidth - 72 : 320);
  const maxBoxH = Math.min(360, typeof window !== 'undefined' ? window.innerHeight - 240 : 340);
  const boxRatio = Math.min(maxBoxW / targetWidth, maxBoxH / targetHeight);
  const frameW = Math.round(targetWidth * boxRatio);
  const frameH = Math.round(targetHeight * boxRatio);

  const stageW = Math.min(frameW + 120, typeof window !== 'undefined' ? window.innerWidth - 48 : frameW + 120);
  const stageH = Math.min(frameH + 100, typeof window !== 'undefined' ? window.innerHeight - 210 : frameH + 100);

  const loadIntoStage = (src: string, resetTransform: boolean) => {
    const im = new Image();
    im.onload = () => {
      imgRef.current = im;
      setImgSize({ w: im.naturalWidth, h: im.naturalHeight });
      if (resetTransform) {
        const cover = Math.max(frameW / im.naturalWidth, frameH / im.naturalHeight);
        setMinScale(Math.max(0.05, cover * 0.5));
        setScale(cover);
        setOffset({ x: 0, y: 0 });
      }
      setImgSrc(src);
    };
    im.src = src;
  };

  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || '');
      setOrigSrc(src);
      setBgRemoved(false);
      setRemoveBgStatus('');
      loadIntoStage(src, true);
    };
    reader.readAsDataURL(file);
  }, [file, frameW, frameH]);

  const handlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setScale((prev) => Math.max(minScale, Math.min(minScale * 8, prev * factor)));
  };

  const renderCroppedDataUrl = (): string | null => {
    if (!imgRef.current) return null;
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, targetWidth, targetHeight);

    const dispW = imgSize.w * scale;
    const dispH = imgSize.h * scale;
    const imgLeftInFrame = (frameW - dispW) / 2 + offset.x;
    const imgTopInFrame = (frameH - dispH) / 2 + offset.y;
    const ratioX = targetWidth / frameW;
    const ratioY = targetHeight / frameH;
    ctx.drawImage(
      imgRef.current,
      imgLeftInFrame * ratioX,
      imgTopInFrame * ratioY,
      dispW * ratioX,
      dispH * ratioY
    );
    return canvas.toDataURL('image/png');
  };

  const handleRemoveBg = async () => {
    const currentCrop = renderCroppedDataUrl();
    if (!currentCrop) return;
    setRemovingBg(true);
    setRemoveBgStatus('正在加载本地抠图模型（首次较慢）…');
    try {
      const mod = await import('@imgly/background-removal');
      const resBlob = await mod.removeBackground(currentCrop, {
        progress: (_key: string, current: number, total: number) => {
          if (total > 0) {
            setRemoveBgStatus(`正在抠图 ${Math.min(100, Math.round((current / total) * 100))}%…`);
          }
        },
      });
      const reader = new FileReader();
      reader.onload = () => {
        const transparentUrl = String(reader.result || '');
        loadIntoStage(transparentUrl, true);
        setBgRemoved(true);
        setRemoveBgStatus('✓ 抠图完成（透明背景）');
        setRemovingBg(false);
      };
      reader.onerror = () => {
        setRemoveBgStatus('抠图结果读取失败，可直接使用原图上传');
        setRemovingBg(false);
      };
      reader.readAsDataURL(resBlob);
    } catch (err) {
      setRemoveBgStatus(`抠图失败：${err instanceof Error ? err.message : '未知错误'}（可直接上传原图）`);
      setRemovingBg(false);
    }
  };

  const handleUndoBg = () => {
    if (!origSrc) return;
    setBgRemoved(false);
    setRemoveBgStatus('');
    loadIntoStage(origSrc, true);
  };

  const handleExport = async () => {
    const dataUrl = renderCroppedDataUrl();
    if (!dataUrl) return;
    setSaving(true);
    try {
      await onConfirm(dataUrl);
    } finally {
      setSaving(false);
    }
  };

  const frameLeft = (stageW - frameW) / 2;
  const frameTop = (stageH - frameH) / 2;

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        background: 'rgba(15,23,42,0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 12,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#0f172a',
          color: '#f8fafc',
          borderRadius: 12,
          padding: 16,
          border: '1px solid rgba(251,191,36,0.45)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          alignItems: 'center',
          maxWidth: '96vw',
        }}
      >
        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <strong style={{ fontSize: 14, color: '#fde047' }}>
            {title}（固定尺寸 {targetWidth}×{targetHeight}px）
          </strong>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>拖动移动 · 滚轮缩放</span>
        </div>

        {/* Crop Stage (subtle checkerboard when transparent) */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          style={{
            position: 'relative',
            width: stageW,
            height: stageH,
            backgroundImage: bgRemoved
              ? 'linear-gradient(45deg, #334155 25%, transparent 25%), linear-gradient(-45deg, #334155 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #334155 75%), linear-gradient(-45deg, transparent 75%, #334155 75%)'
              : undefined,
            backgroundSize: bgRemoved ? '16px 16px' : undefined,
            backgroundPosition: bgRemoved ? '0 0, 0 8px, 8px -8px, -8px 0px' : undefined,
            backgroundColor: bgRemoved ? '#1e293b' : '#020617',
            borderRadius: 8,
            overflow: 'hidden',
            cursor: dragging ? 'grabbing' : 'grab',
            touchAction: 'none',
          }}
        >
          {imgSrc && (
            <img
              src={imgSrc}
              alt="待裁剪图片"
              draggable={false}
              style={{
                position: 'absolute',
                left: stageW / 2 + offset.x,
                top: stageH / 2 + offset.y,
                width: imgSize.w * scale,
                height: imgSize.h * scale,
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'none',
                userSelect: 'none',
              }}
            />
          )}

          {/* Fixed crop frame with outer dark shadow mask */}
          <div
            style={{
              position: 'absolute',
              left: frameLeft,
              top: frameTop,
              width: frameW,
              height: frameH,
              border: '2px solid #fde047',
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.62)',
              pointerEvents: 'none',
            }}
          />
        </div>

        {/* Zoom slider */}
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
          <span style={{ color: '#cbd5e1', whiteSpace: 'nowrap' }}>缩放</span>
          <input
            type="range"
            min={minScale}
            max={minScale * 6}
            step={0.01}
            value={scale}
            onChange={(e) => setScale(Number(e.target.value))}
            style={{ flex: 1, accentColor: '#fbbf24' }}
          />
          <button
            type="button"
            onClick={() => {
              const cover = Math.max(frameW / imgSize.w, frameH / imgSize.h);
              setScale(cover);
              setOffset({ x: 0, y: 0 });
            }}
            style={{
              padding: '3px 8px',
              borderRadius: 5,
              border: '1px solid #475569',
              background: '#1e293b',
              color: '#e2e8f0',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            重置
          </button>
        </div>

        {/* Optional browser-side background removal (portrait only) */}
        {allowRemoveBg && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={removingBg || saving || !imgSrc}
                onClick={() => void handleRemoveBg()}
                style={{
                  padding: '5px 12px',
                  borderRadius: 6,
                  border: '1px solid #38bdf8',
                  background: 'rgba(14,116,144,0.45)',
                  color: '#bae6fd',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: removingBg ? 'wait' : 'pointer',
                }}
              >
                {removingBg ? '正在本地抠图…' : '✨ 一键抠图（浏览器端，可选）'}
              </button>
              {bgRemoved && (
                <button
                  type="button"
                  disabled={removingBg || saving}
                  onClick={handleUndoBg}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: '1px solid #64748b',
                    background: '#1e293b',
                    color: '#e2e8f0',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  撤销恢复原图
                </button>
              )}
            </div>
            {removeBgStatus && (
              <span style={{ fontSize: 11, color: bgRemoved ? '#4ade80' : '#fde68a' }}>{removeBgStatus}</span>
            )}
          </div>
        )}

        <div style={{ width: '100%', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            disabled={removingBg}
            onClick={onCancel}
            style={{
              padding: '7px 14px',
              borderRadius: 6,
              border: '1px solid #475569',
              background: '#1e293b',
              color: '#e2e8f0',
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || removingBg || !imgSrc}
            onClick={() => void handleExport()}
            style={{
              padding: '7px 18px',
              borderRadius: 6,
              border: 'none',
              background: '#f59e0b',
              color: '#0f172a',
              fontWeight: 900,
              cursor: 'pointer',
              fontSize: 13,
            }}
          >
            {saving ? '上传中…' : '确认裁剪并上传'}
          </button>
        </div>
      </div>
    </div>
  );
};
