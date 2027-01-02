// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Calculs de l'éditeur de la Scène Hark! (sans toucher à la page) : déplacer, redimensionner, aligner.
// Tout est en pixels de la scène. « lines » : { x: [...], y: [...] }, les repères sur lesquels un overlay peut s'aligner.
(() => {
  const Quad = HarkQuad;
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

  // Place (x, y) où 40 px restent dans la scène. b : la partie visible, comptée depuis (x, y) (perspective comprise).
  const keepIn = (x, y, b, W, H) => ({
    x: Math.min(Math.floor(W - 40 - b.x), Math.max(Math.ceil(40 - b.x - b.w), x)),
    y: Math.min(Math.floor(H - 40 - b.y), Math.max(Math.ceil(40 - b.y - b.h), y)),
  });

  // o : { lines, tol, grid, W, H, seen }. seen : la partie qui s'aligne, si ce n'est pas le cadre (perspective). Un overlay peut dépasser de la scène, mais 40 px au moins de ce qu'on voit y restent (pour le rattraper).
  function move(s, dx, dy, o) {
    const b = o.seen || s, bx = b.x - s.x, by = b.y - s.y;
    const x = settle(s.x + dx, [bx, bx + b.w / 2, bx + b.w], o.lines.x, o.tol, o.grid);
    const y = settle(s.y + dy, [by, by + b.h / 2, by + b.h], o.lines.y, o.tol, o.grid);
    return { ...keepIn(x, y, { x: bx, y: by, w: b.w, h: b.h }, o.W, o.H), w: s.w, h: s.h };
  }

  // --- Plusieurs overlays. Les écarts { dx, dy } sont entiers, un par overlay (sauf moveAll : le même pour tous).
  function union(items) {
    const b = items.map(Quad.bounds), x = Math.min(...b.map((r) => r.x)), y = Math.min(...b.map((r) => r.y));
    return { x, y, w: Math.max(...b.map((r) => r.x + r.w)) - x, h: Math.max(...b.map((r) => r.y + r.h)) - y };
  }
  // L'ensemble s'aligne sur les repères, et chaque overlay garde 40 px dans la scène.
  function moveAll(items, dx, dy, o) {
    const all = union(items), to = move(all, dx, dy, o);
    const boxes = items.map(Quad.bounds);
    const hold = (d, pos, size, max) => boxes.reduce((v, b) => Math.min(Math.max(0, Math.floor(max - 40 - b[pos])), Math.max(Math.min(0, Math.ceil(40 - b[size] - b[pos])), v)), Math.round(d));
    return { dx: hold(to.x - all.x, "x", "w", o.W), dy: hold(to.y - all.y, "y", "h", o.H) };
  }
  // Place corrigée pour que 40 px de ce qu'on voit restent dans la scène.
  const hold = (it, W, H) => keepIn(it.x, it.y, Quad.bounds({ ...it, x: 0, y: 0 }), W, H);
  // side : left, center, right (en largeur), top, middle, bottom (en hauteur), dans le cadre « area ».
  function align(items, side, area) {
    const at = { left: 0, center: 0.5, right: 1, top: 0, middle: 0.5, bottom: 1 }[side], wide = ["left", "center", "right"].includes(side);
    return items.map(Quad.bounds).map((b) => ({
      dx: wide ? Math.round(area.x + (area.w - b.w) * at - b.x) : 0,
      dy: wide ? 0 : Math.round(area.y + (area.h - b.h) * at - b.y),
    }));
  }
  // Même espace entre chacun (axis : « x » ou « y ») ; les bords de l'ensemble ne bougent pas.
  function spread(items, axis) {
    const size = axis === "x" ? "w" : "h", all = union(items), boxes = items.map(Quad.bounds), out = items.map(() => ({ dx: 0, dy: 0 }));
    const gap = (all[size] - boxes.reduce((n, b) => n + b[size], 0)) / Math.max(1, items.length - 1);
    let at = all[axis];
    for (const i of boxes.map((_, n) => n).sort((a, b) => boxes[a][axis] - boxes[b][axis] || a - b)) {
      out[i]["d" + axis] = Math.round(at - boxes[i][axis]);
      at += boxes[i][size] + gap;
    }
    return out;
  }
  const within = (items, area) => items.filter((i) => {
    const b = Quad.bounds(i);
    return b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h;
  });
  // Place dans une scène d'un autre format : position à la même proportion, taille à l'échelle.
  function fitTo(it, kx, ky, W, H) {
    if (kx === 1 && ky === 1) return { x: it.x, y: it.y, w: it.w, h: it.h };
    const k = Math.min(kx, ky), w = Math.max(MIN, Math.round(it.w * k)), h = Math.max(MIN, Math.round(it.h * k));
    return { ...keepIn(Math.round(it.x * kx), Math.round(it.y * ky), Quad.bounds({ x: 0, y: 0, w, h, persp: it.persp }), W, H), w, h };
  }

  // --- Version verticale (1080×1920) -----------------------------------------------------------------
  // Ce que l'application du téléphone recouvre pendant un live : pseudo et titre en haut, boutons à droite, commentaires dans
  // le tiers du bas. Ni TikTok, ni YouTube, ni Twitch ne donnent de mesure pour les lives : valeurs prudentes, communes aux trois.
  const PHONE = { top: 200, right: 140, bottom: 640 };
  const SAFE = { x: 40, y: PHONE.top, w: 1080 - 40 - PHONE.right, h: 1920 - PHONE.top - PHONE.bottom };
  const GAP = 20;
  const INFO = ["badges-twitch", "objectifs", "compteurs", "chillhop", "file-attente"]; // toujours à l'écran

  // Modèle de départ, entre ces zones : ce qui est toujours là en haut (badges, objectifs…), ce qui passe au milieu (alertes,
  // sondages…), le chat en bas, le générique en plein écran. items : { plugin, w, h (taille à l'horizontale), full, hidden }.
  // Renvoie une place par overlay, sans perspective : { x, y, w, h, fit, bw, bh }. fit : le contenu suit la taille du cadre.
  function vertical(items) {
    const kind = (i) => (i.full ? "full" : i.plugin === "chat" ? "chat" : INFO.includes(i.plugin) || i.h <= 260 ? "info" : "event");
    const shown = (k) => items.filter((i) => kind(i) === k && !i.hidden);
    const scaled = (i, k) => ({ w: Math.round(i.w * k), h: Math.round(i.h * k), fit: true, bw: i.w, bh: i.h });
    const places = new Map();

    // En haut : en lignes centrées, deux badges de front. Trop d'overlays : tout rétrécit, jusqu'à tenir dans la hauteur prévue.
    // Les barres très allongées (objectifs) prennent toute la largeur, sous les badges.
    const slot = (i) => (i.w / i.h >= 5 || i.w / i.h < 2.2 ? SAFE.w : (SAFE.w - GAP) / 2);
    const info = shown("info").sort((a, b) => slot(a) - slot(b)), room = shown("event").length || shown("chat").length ? 340 : SAFE.h;
    const rows = (k) => {
      const out = [];
      for (const i of info) {
        const p = scaled(i, Math.min(1.6, slot(i) / i.w) * k), row = out.at(-1);
        if (row && row.w + GAP + p.w <= SAFE.w) { row.list.push([i, p]); row.w += GAP + p.w; row.h = Math.max(row.h, p.h); } else out.push({ list: [[i, p]], w: p.w, h: p.h });
      }
      return out;
    };
    const tall = (list) => list.reduce((n, r) => n + r.h, 0) + GAP * Math.max(0, list.length - 1);
    let k = 1;
    while (k > 0.25 && tall(rows(k)) > room) k -= 0.05;
    let y = SAFE.y;
    for (const row of rows(k)) {
      let x = SAFE.x + Math.round((SAFE.w - row.w) / 2);
      for (const [i, p] of row.list) { places.set(i, { x, y, ...p }); x += p.w + GAP; }
      y += row.h + GAP;
    }

    // Chat : toute la largeur, en bas de la zone libre ; son texte garde sa taille (pas d'adaptation).
    const end = SAFE.y + SAFE.h, chatH = shown("event").length ? 320 : Math.min(700, end - y);
    const chat = { x: SAFE.x, y: end - chatH, w: SAFE.w, h: chatH, fit: false, bw: 800, bh: 1000 };
    // Au milieu, l'un devant l'autre : ils ne s'affichent qu'un moment.
    const floor = shown("chat").length ? chat.y - GAP : end;
    for (const i of items) {
      if (places.has(i)) continue;
      const what = kind(i);
      if (what === "full") { places.set(i, { x: 0, y: 0, w: 1080, h: 1920, fit: false, bw: 1080, bh: 1920 }); continue; }
      if (what === "chat") { places.set(i, { ...chat }); continue; }
      const p = scaled(i, Math.min(1.6, SAFE.w / i.w, (floor - y) / i.h));
      places.set(i, { x: SAFE.x + Math.round((SAFE.w - p.w) / 2), y: y + Math.round((floor - y - p.h) / 2), ...p });
    }
    return items.map((i) => places.get(i));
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

  // Perspective : le coin i (0 à 3, voir quad.js) tiré de (dx, dy). null : position impossible (coins croisés).
  function corner(s, i, dx, dy, o) {
    const [x, y] = Quad.corners(s)[i];
    const nx = settle(x + dx, [0], o.lines.x, o.tol, o.grid), ny = settle(y + dy, [0], o.lines.y, o.tol, o.grid);
    const flat = Quad.corners({ x: s.x, y: s.y, w: s.w, h: s.h })[i];
    const persp = s.persp ? [...s.persp] : Array(8).fill(0);
    persp[i * 2] = (nx - flat[0]) / s.w; persp[i * 2 + 1] = (ny - flat[1]) / s.h;
    const p = Quad.clean(persp);
    return p || persp.every((v) => Math.abs(v) < 1e-5) ? { persp: p, x: nx, y: ny } : null;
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
    const under = items.filter((i) => Quad.contains(i, px, py)).reverse();
    const at = under.findIndex((i) => i.id === id);
    return at < 0 || under.length < 2 ? null : under[(at + 1) % under.length];
  }

  window.HarkSceneGeometry = Object.freeze({ linesOf, union, move, moveAll, hold, align, spread, within, fitTo, vertical, PHONE, SAFE, resize, corner, touching, below });
})();
