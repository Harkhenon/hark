// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Perspective d'un overlay de la Scène Hark! : page de la scène, éditeur et serveur (core/hark-scenes.js).
// persp : décalage de chaque coin [x, y] × 4, dans l'ordre haut gauche, haut droite, bas droite, bas gauche, en part de la
// largeur et de la hauteur (0.1 : 10 %). Elle suit donc l'overlay quand il est déplacé ou redimensionné. null : à plat.
(() => {
  const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const MAX = 4; // décalage le plus grand accepté
  const MIN_AREA = 0.02; // à chaque coin : en dessous, l'overlay serait presque plié ou retourné

  // Coins dans un cadre de 1 sur 1.
  const unit = (persp) => CORNERS.map(([x, y], i) => [x + (persp ? persp[i * 2] : 0), y + (persp ? persp[i * 2 + 1] : 0)]);

  // Perspective propre, ou null : absente, à plat, abîmée, ou impossible à afficher (coins croisés).
  function clean(persp) {
    if (!Array.isArray(persp) || persp.length !== 8 || !persp.every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX)) return null;
    const p = persp.map((v) => Math.round(v * 1e5) / 1e5 || 0);
    if (!p.some(Boolean)) return null;
    const q = unit(p);
    const convex = q.every((b, i) => {
      const a = q[(i + 3) % 4], c = q[(i + 1) % 4];
      return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= MIN_AREA;
    });
    return convex ? p : null;
  }

  // Coins d'un overlay { x, y, w, h, persp }, en pixels de la scène.
  const corners = (it) => unit(it.persp).map(([x, y]) => [it.x + x * it.w, it.y + y * it.h]);

  // Rectangle qui contient l'overlay déformé.
  function bounds(it) {
    if (!it.persp) return { x: it.x, y: it.y, w: it.w, h: it.h };
    const q = corners(it), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  // Le point (px, py) est-il dans l'overlay ? Les coins tournent toujours dans le même sens (voir clean).
  function contains(it, px, py) {
    const q = corners(it);
    return q.every((a, i) => { const b = q[(i + 1) % 4]; return (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]) >= 0; });
  }

  // Transformation CSS (origine en haut à gauche) : un élément de w × h affiché dans un cadre de W × H déformé par persp.
  function matrix(persp, w, h, W, H) {
    const [p0, p1, p2, p3] = unit(persp).map(([x, y]) => [x * W, y * H]);
    const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0];
    const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1];
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
    const m = [
      (p1[0] - p0[0] + g * p1[0]) / w, (p1[1] - p0[1] + g * p1[1]) / w, 0, g / w,
      (p3[0] - p0[0] + k * p3[0]) / h, (p3[1] - p0[1] + k * p3[1]) / h, 0, k / h,
      0, 0, 1, 0,
      p0[0], p0[1], 0, 1,
    ];
    return `matrix3d(${m.map((v) => Number(v.toFixed(10))).join(",")})`;
  }

  const api = Object.freeze({ clean, corners, bounds, contains, matrix });
  if (typeof module === "object" && module.exports) module.exports = api;
  else window.HarkQuad = api;
})();
