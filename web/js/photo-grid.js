// Find the puzzle board in a photo and straighten it. Plain image processing (no AI), so it is free, works offline
// and takes a fraction of a second. Claude gets the board as an extra, sharp and straight close-up next to the
// photo (on a 12×12 board a square is only ~45 px in a photo sent at 2000 px; in the close-up it is ~130 px).
// When no board is found the scan just uses the photo.
// (Counting the grid and walls this way was tried on 78 photos: the count was off by one too often, and walls
// hidden under name labels and doors were missed, so those are left to Claude.)
//
// Pure functions on RGBA pixel data ({ width, height, data }): they run in the browser and in Node tests.

const lum = (d, i) => (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;

// grayscale, scaled down by an integer factor so the longest side is at most `max` (box filter)
function grayScaled(img, max) {
  const s = Math.max(1, Math.ceil(Math.max(img.width, img.height) / max));
  const w = Math.floor(img.width / s);
  const h = Math.floor(img.height / s);
  const g = new Uint8Array(w * h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let yy = 0; yy < s; yy++) {
        let i = ((y * s + yy) * img.width + x * s) * 4;
        for (let xx = 0; xx < s; xx++, i += 4) sum += lum(d, i);
      }
      g[y * w + x] = sum / (s * s);
    }
  }
  return { w, h, g, s };
}

// mean brightness around each pixel (box of radius r), from an integral image
function localMean(g, w, h, r) {
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

// a mask grown by r pixels in every direction (separable square max filter)
function grow(m, w, h, r) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; if (x - last <= r) tmp[y * w + x] = 1; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) last = x; if (last - x <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

// smooth curve through points (a cubic), robust against a minority of outliers (a picture sticking out over the
// frame, a notch in the board, a finger): least squares, then refit on the points close to the curve.
// Returns u -> v, or null.
function fitCurve(pts) {
  if (pts.length < 8) return null;
  const u0 = Math.min(...pts.map((p) => p[0])), u1 = Math.max(...pts.map((p) => p[0]));
  const span = Math.max(1, u1 - u0);
  const t = (u) => ((u - u0) / span) * 2 - 1;
  let use = pts;
  let coef = [0, 0, 0, 0];
  for (let it = 0; it < 5; it++) {
    if (use.length < 8) return null;
    // normal equations for v = c0 + c1·t + c2·t² + c3·t³
    const A = Array.from({ length: 4 }, () => new Array(5).fill(0));
    for (const [u, v] of use) {
      const p = [1, t(u), t(u) ** 2, t(u) ** 3];
      for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += p[i] * p[j]; A[i][4] += p[i] * v; }
    }
    for (let i = 0; i < 4; i++) {
      let m = i;
      for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
      [A[i], A[m]] = [A[m], A[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 5; c++) A[r][c] -= f * A[i][c]; }
    }
    coef = A.map((row, i) => row[4] / row[i]);
    const at = (u) => coef[0] + coef[1] * t(u) + coef[2] * t(u) ** 2 + coef[3] * t(u) ** 3;
    const res = pts.map(([u, v]) => Math.abs(v - at(u))).sort((a, b) => a - b);
    const lim = Math.max(1.5, res[Math.floor(res.length * 0.6)] * 2.5);
    use = pts.filter(([u, v]) => Math.abs(v - at(u)) <= lim);
  }
  return (u) => coef[0] + coef[1] * t(u) + coef[2] * t(u) ** 2 + coef[3] * t(u) ** 3;
}

const SIDE_POINTS = 33;

// The board: the biggest dark, closed frame in the photo. A photographed page bends, so its sides are measured as
// curves. Returns { corners, top, right, bottom, left }: corners [top-left, top-right, bottom-right, bottom-left] and
// each side as points from corner to corner (top and bottom left→right, left and right top→bottom), in the photo's
// pixels. Null when there is no board.
export function findBoard(img) {
  const { w, h, g, s } = grayScaled(img, 1000);
  const mean = localMean(g, w, h, Math.round(Math.max(w, h) / 40));
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = g[i] < 115 && g[i] < mean[i] * 0.6 ? 1 : 0;
  // pictures are drawn over the frame in places and break it into pieces: join dark bits that lie close together
  const joined = grow(dark, w, h, Math.max(2, Math.round(Math.max(w, h) / 160)));
  // connected dark areas
  const label = new Int32Array(w * h);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (!joined[start] || label[start]) continue;
    const id = comps.length + 1;
    let sp = 0, n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[sp++] = start;
    label[start] = id;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && joined[p - 1] && !label[p - 1]) { label[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && joined[p + 1] && !label[p + 1]) { label[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && joined[p - w] && !label[p - w]) { label[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && joined[p + w] && !label[p + w]) { label[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ id, n, x0, y0, x1, y1 });
  }
  const minSide = Math.min(w, h) * 0.15;
  const cands = comps.filter((c) => c.x1 - c.x0 >= minSide && c.y1 - c.y0 >= minSide && c.n < (c.x1 - c.x0) * (c.y1 - c.y0) * 0.85)
    .sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 6);
  for (const c of cands) {
    const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && label[y * w + x] === c.id && dark[y * w + x] === 1;
    // outermost dark pixels, per row (left/right) and per column (top/bottom)
    const L = [], R = [], T = [], B = [];
    const bh = c.y1 - c.y0, bw = c.x1 - c.x0;
    for (let y = Math.round(c.y0 + bh * 0.03); y <= c.y0 + bh * 0.97; y++) {
      let x = c.x0; while (x <= c.x1 && !at(x, y)) x++;
      if (x <= c.x1) L.push([y, x]);
      x = c.x1; while (x >= c.x0 && !at(x, y)) x--;
      if (x >= c.x0) R.push([y, x + 1]);
    }
    for (let x = Math.round(c.x0 + bw * 0.03); x <= c.x0 + bw * 0.97; x++) {
      let y = c.y0; while (y <= c.y1 && !at(x, y)) y++;
      if (y <= c.y1) T.push([x, y]);
      y = c.y1; while (y >= c.y0 && !at(x, y)) y--;
      if (y >= c.y0) B.push([x, y + 1]);
    }
    const [l, r, t, b] = [L, R, T, B].map(fitCurve);
    if (!l || !r || !t || !b) continue;
    // corner = where a side (x = f(y)) meets the next (y = f(x))
    const meet = (side, edge, x, y) => { for (let i = 0; i < 8; i++) { y = edge(x); x = side(y); } return [x, y]; };
    const tl = meet(l, t, c.x0, c.y0), tr = meet(r, t, c.x1, c.y0), br = meet(r, b, c.x1, c.y1), bl = meet(l, b, c.x0, c.y1);
    const pts = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
    const outline = {
      top: pts(SIDE_POINTS, (k) => { const x = tl[0] + (tr[0] - tl[0]) * k; return [x, t(x)]; }),
      bottom: pts(SIDE_POINTS, (k) => { const x = bl[0] + (br[0] - bl[0]) * k; return [x, b(x)]; }),
      left: pts(SIDE_POINTS, (k) => { const y = tl[1] + (bl[1] - tl[1]) * k; return [l(y), y]; }),
      right: pts(SIDE_POINTS, (k) => { const y = tr[1] + (br[1] - tr[1]) * k; return [r(y), y]; }),
    };
    // a frame: dark along almost its whole outline, not the edge of the photo, and a sensible shape
    let ok = true;
    for (const side of Object.values(outline)) {
      let hit = 0;
      for (const [x, y] of side) {
        let found = false;
        for (let dy = -3; dy <= 3 && !found; dy++) for (let dx = -3; dx <= 3 && !found; dx++) if (at(Math.round(x) + dx, Math.round(y) + dy)) found = true;
        if (found) hit++;
      }
      const onEdge = side.every(([x, y]) => x < 2 || y < 2 || x > w - 3 || y > h - 3);
      if (hit < side.length * 0.7 || onEdge) { ok = false; break; }
    }
    const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [top, right, bottom, left] = [len(tl, tr), len(tr, br), len(bl, br), len(tl, bl)];
    if (!ok || Math.min(top, bottom) / Math.max(top, bottom) < 0.7 || Math.min(left, right) / Math.max(left, right) < 0.7) continue;
    const aspect = (top + bottom) / (left + right);
    if (aspect < 0.4 || aspect > 2.5) continue;
    // a board fills a fair part of the photo but not all of it: anything else is a wrong find (a picture's frame,
    // corners that ran off, the edge of the page)
    const quad = [tl, tr, br, bl];
    const area = Math.abs(quad.reduce((sum, [x1, y1], i) => { const [x2, y2] = quad[(i + 1) % 4]; return sum + x1 * y2 - x2 * y1; }, 0)) / 2;
    if (area < w * h * 0.04 || area > w * h * 0.6) continue;
    const scale = (side) => side.map(([x, y]) => [x * s, y * s]);
    return {
      corners: [tl, tr, br, bl].map(([x, y]) => [x * s, y * s]),
      top: scale(outline.top), right: scale(outline.right), bottom: scale(outline.bottom), left: scale(outline.left),
    };
  }
  return null;
}

// a point along a side, k from 0 to 1
function along(side, k) {
  const f = Math.min(side.length - 1.000001, Math.max(0, k * (side.length - 1)));
  const i = Math.floor(f), a = f - i;
  return [side[i][0] * (1 - a) + side[i + 1][0] * a, side[i][1] * (1 - a) + side[i + 1][1] * a];
}

// The board cut out of the photo and straightened along its (curved) sides, at most `maxSide` px, never enlarged.
// RGBA { width, height, data }.
export function straighten(img, outline, maxSide = 1600) {
  const { top, right, bottom, left } = outline;
  const plen = (side) => side.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - side[i][0], p[1] - side[i][1]), 0);
  const bw = (plen(top) + plen(bottom)) / 2, bh = (plen(left) + plen(right)) / 2;
  const k = Math.min(1, maxSide / Math.max(bw, bh));
  const W = Math.max(1, Math.round(bw * k)), H = Math.max(1, Math.round(bh * k));
  const [p00, p10, p11, p01] = [top[0], top[top.length - 1], bottom[bottom.length - 1], bottom[0]];
  const out = new Uint8ClampedArray(W * H * 4);
  const src = img.data, sw = img.width, sh = img.height;
  const T = Array.from({ length: W }, (_, x) => along(top, (x + 0.5) / W));
  const B = Array.from({ length: W }, (_, x) => along(bottom, (x + 0.5) / W));
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const Lp = along(left, v), Rp = along(right, v);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      // Coons patch: blend of the four sides, minus the corners counted twice
      const fx = (1 - v) * T[x][0] + v * B[x][0] + (1 - u) * Lp[0] + u * Rp[0]
        - ((1 - u) * (1 - v) * p00[0] + u * (1 - v) * p10[0] + u * v * p11[0] + (1 - u) * v * p01[0]);
      const fy = (1 - v) * T[x][1] + v * B[x][1] + (1 - u) * Lp[1] + u * Rp[1]
        - ((1 - u) * (1 - v) * p00[1] + u * (1 - v) * p10[1] + u * v * p11[1] + (1 - u) * v * p01[1]);
      const px = Math.min(sw - 1.001, Math.max(0, fx - 0.5)), py = Math.min(sh - 1.001, Math.max(0, fy - 0.5));
      const ix = Math.floor(px), iy = Math.floor(py), ax = px - ix, ay = py - iy;
      const i00 = (iy * sw + ix) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        out[o + ch] = (src[i00 + ch] * (1 - ax) + src[i10 + ch] * ax) * (1 - ay) + (src[i01 + ch] * (1 - ax) + src[i11 + ch] * ax) * ay;
      }
      out[o + 3] = 255;
    }
  }
  return { width: W, height: H, data: out };
}

// The board found and straightened (null when no board is found).
export function boardFromPhoto(img, maxSide = 1600) {
  const outline = findBoard(img);
  return outline ? { outline, board: straighten(img, outline, maxSide) } : null;
}
