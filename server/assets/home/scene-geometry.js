// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Calculs de l'éditeur de la Scène Hark! (sans toucher à la page) : déplacer, redimensionner, aligner.
// Tout est en pixels de la scène. « lines » : { x: [...], y: [...] }, les repères sur lesquels un overlay peut s'aligner.
(() => {
  const MIN = 20; // plus petite largeur ou hauteur d'un overlay

  // Repères : bords et centre de la scène, puis bords et centre des autres overlays.
  function linesOf(items, W, H) {
    return {
      x: [0, W / 2, W, ...items.flatMap((i) => [i.x, i.x + i.w / 2, i.x + i.w])],
      y: [0, H / 2, H, ...items.flatMap((i) => [i.y, i.y + i.h / 2, i.y + i.h])],
    };
  }

  // Écart jusqu'au repère le plus proche d'une des valeurs (null : aucun à « tol » près).
  function nearest(values, lines, tol) {
    let best = null;
    for (const v of values) for (const at of lines) {
      const d = at - v;
      if (Math.abs(d) <= tol && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    return best;
  }
  // Une valeur alignée sur un repère, sinon sur la grille (grid : 0 sans aimant).
  function settle(v, offsets, lines, tol, grid) {
    const d = nearest(offsets.map((o) => v + o), lines, tol);
    return Math.round(d !== null ? v + d : grid ? Math.round(v / grid) * grid : v);
  }

  // o : { lines, tol, grid, W, H }. Un overlay peut dépasser de la scène, mais 40 px au moins y restent (pour le rattraper).
  function move(s, dx, dy, o) {
    const x = settle(s.x + dx, [0, s.w / 2, s.w], o.lines.x, o.tol, o.grid);
    const y = settle(s.y + dy, [0, s.h / 2, s.h], o.lines.y, o.tol, o.grid);
    return { x: Math.min(o.W - 40, Math.max(40 - s.w, x)), y: Math.min(o.H - 40, Math.max(40 - s.h, y)), w: s.w, h: s.h };
  }

  // dir : poignée tirée (« n », « se »…) ; le bord ou le coin d'en face ne bouge pas. o.keep : garder les proportions.
  function resize(s, dir, dx, dy, o) {
    const west = dir.includes("w"), east = dir.includes("e"), north = dir.includes("n"), south = dir.includes("s");
    const right = s.x + s.w, bottom = s.y + s.h;
    const edge = (v, lines) => settle(v, [0], lines, o.tol, o.grid);
    const size = (v, max) => Math.min(max * 2, Math.max(MIN, Math.round(v)));
    let w = size(east ? edge(right + dx, o.lines.x) - s.x : west ? right - edge(s.x + dx, o.lines.x) : s.w, o.W);
    let h = size(south ? edge(bottom + dy, o.lines.y) - s.y : north ? bottom - edge(s.y + dy, o.lines.y) : s.h, o.H);
    if (o.keep) {
      // La largeur commande (la hauteur, si on tire le haut ou le bas), dans les tailles permises.
      const k = Math.min(o.W * 2 / s.w, o.H * 2 / s.h, Math.max(MIN / s.w, MIN / s.h, west || east ? w / s.w : h / s.h));
      w = Math.round(s.w * k); h = Math.round(s.h * k);
    }
    return {
      x: west ? right - w : east ? s.x : Math.round(s.x + (s.w - w) / 2),
      y: north ? bottom - h : south ? s.y : Math.round(s.y + (s.h - h) / 2),
      w, h,
    };
  }

  // Repères à montrer : ceux que l'overlay touche vraiment. dir : seulement les bords que l'on tire.
  function touching(r, lines, dir) {
    const xs = !dir ? [r.x, r.x + r.w / 2, r.x + r.w] : dir.includes("w") ? [r.x] : dir.includes("e") ? [r.x + r.w] : [];
    const ys = !dir ? [r.y, r.y + r.h / 2, r.y + r.h] : dir.includes("n") ? [r.y] : dir.includes("s") ? [r.y + r.h] : [];
    const hit = (vals, all) => [...new Set(all.filter((at) => vals.some((v) => Math.abs(v - at) <= 0.5)))];
    return { x: hit(xs, lines.x), y: hit(ys, lines.y) };
  }

  // Overlay suivant sous le point (px, py), en descendant dans la pile puis en repartant du dessus.
  function below(items, id, px, py) {
    const under = items.filter((i) => px >= i.x && px <= i.x + i.w && py >= i.y && py <= i.y + i.h).reverse();
    const at = under.findIndex((i) => i.id === id);
    return at < 0 || under.length < 2 ? null : under[(at + 1) % under.length];
  }

  window.HarkSceneGeometry = Object.freeze({ linesOf, move, resize, touching, below });
})();
