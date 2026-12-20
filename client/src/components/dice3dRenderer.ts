// Seamless 3-pass rounded-bevel 3D projected cube die renderer (zero corner seams, zero protruding backing circle!)

const VERTS: [number, number, number][] = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1,  1], [1, -1,  1], [1, 1,  1], [-1, 1,  1],
];

const FACES: { idx: [number, number, number, number]; val: number }[] = [
  { idx: [4, 5, 6, 7], val: 1 }, // +Z
  { idx: [0, 3, 2, 1], val: 6 }, // -Z
  { idx: [1, 2, 6, 5], val: 2 }, // +X
  { idx: [0, 4, 7, 3], val: 5 }, // -X
  { idx: [3, 7, 6, 2], val: 3 }, // +Y
  { idx: [0, 1, 5, 4], val: 4 }, // -Y
];

export const DICE_TARGET_ANGLES: Record<number, { rx: number; ry: number }> = {
  1: { rx: 0,            ry: 0 },
  6: { rx: Math.PI,      ry: 0 },
  2: { rx: 0,            ry: -Math.PI / 2 },
  5: { rx: 0,            ry: Math.PI / 2 },
  3: { rx: Math.PI / 2,  ry: 0 },
  4: { rx: -Math.PI / 2, ry: 0 },
};

const PIP_LAYOUT: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-0.48, -0.48], [0.48, 0.48]],
  3: [[-0.48, -0.48], [0, 0], [0.48, 0.48]],
  4: [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]],
  5: [[-0.48, -0.48], [0.48, -0.48], [0, 0], [-0.48, 0.48], [0.48, 0.48]],
  6: [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0], [0.48, 0], [-0.48, 0.48], [0.48, 0.48]],
};

function rot3D(v: [number, number, number], rx: number, ry: number, rz: number): [number, number, number] {
  let [x, y, z] = v;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const y1 = y * cx - z * sx;
  const z1 = y * sx + z * cx;
  y = y1;
  z = z1;

  const cy = Math.cos(ry), sy = Math.sin(ry);
  const x2 = x * cy + z * sy;
  const z2 = -x * sy + z * cy;
  x = x2;
  z = z2;

  const cz = Math.cos(rz), sz = Math.sin(rz);
  return [x * cz - y * sz, x * sz + y * cz, z];
}

export function drawSeamless3DDie(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  zHeight: number,
  halfSize: number,
  rx: number,
  ry: number,
  rz: number,
  isEmerald = false,
  only456 = false
): void {
  const persp = 1 + zHeight * 0.008;
  const s = halfSize * persp;

  // Soft ground shadow shifting with height
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.14, 0.42 - zHeight * 0.004)})`;
  ctx.beginPath();
  ctx.ellipse(
    cx + 4 + zHeight * 0.22,
    cy + 5 + zHeight * 0.24,
    halfSize * 1.15,
    halfSize * 0.92,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  const rv = VERTS.map((v) => rot3D(v, rx, ry, rz));
  const proj = rv.map(([x, y, z]): [number, number, number] => [cx + x * s, cy + y * s - zHeight * 0.75, z]);

  const visFaces: { f: (typeof FACES)[number]; nz: number; avgZ: number }[] = [];
  for (const f of FACES) {
    const p0 = rv[f.idx[0]], p1 = rv[f.idx[1]], p2 = rv[f.idx[2]];
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nzRaw = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nzRaw) || 1;
    const nz = nzRaw / nLen;
    if (nz > 0.04) {
      const avgZ = (rv[f.idx[0]][2] + rv[f.idx[1]][2] + rv[f.idx[2]][2] + rv[f.idx[3]][2]) / 4;
      visFaces.push({ f, nz, avgZ });
    }
  }
  visFaces.sort((a, b) => a.avgZ - b.avgZ);

  const traceSharpQuad = (pts: [number, number, number][]) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.lineTo(pts[3][0], pts[3][1]);
    ctx.closePath();
  };

  const traceRoundedQuad = (pts: [number, number, number][], rFrac = 0.16) => {
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const prev = pts[(k + 3) % 4];
      const curr = pts[k];
      const next = pts[(k + 1) % 4];
      const ax = curr[0] + (prev[0] - curr[0]) * rFrac;
      const ay = curr[1] + (prev[1] - curr[1]) * rFrac;
      const bx = curr[0] + (next[0] - curr[0]) * rFrac;
      const by = curr[1] + (next[1] - curr[1]) * rFrac;
      if (k === 0) ctx.moveTo(ax, ay);
      else ctx.lineTo(ax, ay);
      ctx.quadraticCurveTo(curr[0], curr[1], bx, by);
    }
    ctx.closePath();
  };

  const bevelW = Math.max(4, s * 0.34);

  // Pass 1: Continuous dark anime ink outline with smooth rounded corners
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (isEmerald) {
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 12;
  }
  for (const { f } of visFaces) {
    traceSharpQuad(f.idx.map((i) => proj[i]));
    ctx.strokeStyle = isEmerald ? '#064e3b' : '#1c1917';
    ctx.lineWidth = bevelW + 3.6;
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // Pass 2: Seamless ivory/emerald rounded bevel rim bridging all visible faces
  for (const { f } of visFaces) {
    traceSharpQuad(f.idx.map((i) => proj[i]));
    ctx.strokeStyle = isEmerald ? '#6ee7b7' : '#e4dac4';
    ctx.lineWidth = bevelW;
    ctx.stroke();
  }
  ctx.restore();

  // Pass 3: Shaded faces + crisp normalized pips
  for (const { f, nz } of visFaces) {
    const pts = f.idx.map((i) => proj[i]);
    const light = 0.74 + 0.26 * Math.min(1, nz);
    ctx.save();
    traceRoundedQuad(pts, 0.16);

    if (isEmerald) {
      const r = Math.round(170 * light), g = Math.round(252 * light), b = Math.round(218 * light);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.strokeStyle = 'rgba(6, 78, 59, 0.35)';
    } else {
      const r = Math.round(252 * light), g = Math.round(246 * light), b = Math.round(234 * light);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.24)';
    }
    ctx.lineWidth = 1.1;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();

    if (nz > 0.16) {
      const displayVal = only456 ? 4 + ((f.val - 1) % 3) : f.val;
      const pips = PIP_LAYOUT[displayVal];
      const [A, B, C, D] = pts;
      const ex = Math.hypot(B[0] - A[0], B[1] - A[1]) * 0.5;
      const ey = Math.hypot(D[0] - A[0], D[1] - A[1]) * 0.5;
      const pipR = Math.max(1.6, Math.min(ex, ey) * (displayVal === 1 ? 0.28 : 0.175));

      for (const [pu, pv] of pips) {
        const u = (pu + 1) * 0.5;
        const v = (pv + 1) * 0.5;
        const px = (1 - u) * (1 - v) * A[0] + u * (1 - v) * B[0] + u * v * C[0] + (1 - u) * v * D[0];
        const py = (1 - u) * (1 - v) * A[1] + u * (1 - v) * B[1] + u * v * C[1] + (1 - u) * v * D[1];
        ctx.fillStyle = displayVal === 1 || displayVal === 4 ? '#dc2626' : '#18181b';
        ctx.beginPath();
        ctx.arc(px, py, pipR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
