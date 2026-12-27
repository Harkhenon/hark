// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

(() => {
  const params = new URLSearchParams(location.search);
  const DEMO = params.get("demo") === "1" || Hark.example;
  // Réglages par défaut (identiques à ceux du serveur), remplacés par ceux du panel dès réception.
  let S = {
    channel: "", max: 20, fade: 0, fadeOldest: false, fadeOldestOpacity: 50, hide: "", hideCmd: false,
    fontFamily: "Segoe UI", googleFont: false, fontSize: 48, textColor: "#f2f2f2", textShadow: true,
    nameSize: 38, nameBold: true, twitchColors: true, nameColor: "#bf94ff",
    bgMode: "solid", bgColor: "#0f0f14", bgColor2: "#9147ff", bgAngle: 135, bgOpacity: 55, radius: 8, gap: 6, animation: true, showBadges: true,
    badgeBroadcaster: "#e91916", badgeModerator: "#00ad03", badgeVip: "#e005b9", badgeSubscriber: "#8205b4",
    badgeImages: true, highlightEnabled: true, highlightColor: "#755ebc", giantEmotes: true, giantScale: 3,
    cheermotes: true, firstMsgEnabled: true, firstMsgColor: "#00c8af", showReplies: true,
    showEvents: true, eventColor: "#9147ff", showAnnouncements: true,
    emotes7tv: true, emotesBttv: true, emotesFfz: true, animatedMessages: true, showGifs: true,
    theme: "classique", layout: "bottom", align: "left", bubbleWidth: "full", nameLayout: "inline",
    entryAnimation: "slide-left",
    nameOffsetX: 0, nameOffsetY: 0, nameBg: false, nameBgMode: "custom", nameBgColor: "#9147ff",
    nameBgOpacity: 100, nameBgRadius: 6, nameBgTextColor: "#ffffff", nameBgTextMode: "auto",
    customCss: "",
  };

  // Ce que les messages gardés attendent pour réapparaître (réglages, images) : voir « Messages gardés » plus bas.
  const ready = {};
  const readiness = Object.fromEntries(["settings", "assets", "global", "channel"].map((k) => [k, new Promise((r) => { ready[k] = r; })]));

  // Emotes 7TV / BTTV / FFZ : listes globales + listes de la chaîne (chargées quand on rejoint le chat).
  const thirdParty = { global: { ffz: {}, bttv: {}, seventv: {} }, channel: { ffz: {}, bttv: {}, seventv: {} } };
  const PROVIDER_SETTING = { ffz: "emotesFfz", bttv: "emotesBttv", seventv: "emotes7tv" };
  let thirdPartyMap = {};

  // Ordre de priorité en cas de nom identique : chaîne > global, puis 7TV > BTTV > FFZ.
  function rebuildThirdParty() {
    const map = {};
    for (const scope of ["global", "channel"]) {
      for (const p of ["ffz", "bttv", "seventv"]) {
        if (S[PROVIDER_SETTING[p]]) Object.assign(map, thirdParty[scope][p]);
      }
    }
    thirdPartyMap = map;
  }

  async function getJson(url) {
    try {
      const res = await fetch(url);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  // Emotes en grande taille (3x / 4x) : nettes même quand le chat est grand ou agrandi dans OBS.
  const from7tv = (emotes) => Object.fromEntries((emotes || []).map((e) => [e.name, {
    url: "https:" + e.data.host.url + "/4x.webp",
    zeroWidth: ((e.data.flags || 0) & 256) !== 0, // emote « superposée » (se place sur la précédente)
  }]));
  const fromBttv = (emotes) => Object.fromEntries((emotes || []).map((e) => [e.code, {
    url: `https://cdn.betterttv.net/emote/${e.id}/3x`,
    zeroWidth: ["cvHazmat", "cvMask", "IceCold", "SoSnowy", "SantaHat", "TopHat", "ReinDeer", "CandyCane"].includes(e.code),
  }]));
  const fromFfz = (emotes) => Object.fromEntries((emotes || []).map((e) => [e.code, {
    url: e.images["4x"] || e.images["2x"] || e.images["1x"], zeroWidth: false,
  }]));

  async function loadGlobalEmotes() {
    const [seventv, bttv, ffz] = await Promise.all([
      getJson("https://7tv.io/v3/emote-sets/global"),
      getJson("https://api.betterttv.net/3/cached/emotes/global"),
      getJson("https://api.betterttv.net/3/cached/frankerfacez/emotes/global"),
    ]);
    thirdParty.global = { seventv: from7tv(seventv?.emotes), bttv: fromBttv(bttv), ffz: fromFfz(ffz) };
    rebuildThirdParty();
    ready.global();
  }

  async function loadChannelEmotes(roomId) {
    const [seventv, bttv, ffz] = await Promise.all([
      getJson("https://7tv.io/v3/users/twitch/" + roomId),
      getJson("https://api.betterttv.net/3/cached/users/twitch/" + roomId),
      getJson("https://api.betterttv.net/3/cached/frankerfacez/users/twitch/" + roomId),
    ]);
    thirdParty.channel = {
      seventv: from7tv(seventv?.emote_set?.emotes),
      bttv: fromBttv([...(bttv?.channelEmotes || []), ...(bttv?.sharedEmotes || [])]),
      ffz: fromFfz(ffz),
    };
    rebuildThirdParty();
    ready.channel();
  }

  // Images des badges et cheermotes, fournies par le serveur (vide sans serveur : badges texte).
  let assets = { badges: {}, cheermotes: {} };
  async function loadAssets() {
    let retryIn = 30 * 60 * 1000;
    try {
      const data = await Hark.api("assets");
      const cheermotes = {};
      for (const c of data.cheermotes || []) cheermotes[c.prefix] = c.tiers;
      assets = { badges: data.badges || {}, cheermotes };
      if (!Object.keys(assets.badges).length) retryIn = 5 * 60 * 1000; // compte Twitch pas encore connecté
    } catch {
      retryIn = 60 * 1000; // serveur pas encore lancé
    }
    ready.assets();
    setTimeout(loadAssets, retryIn);
  }

  const DEFAULTS = { ...S };

  // Paramètres d'URL : prioritaires sur le panel.
  const overrides = {};
  if (params.has("channel")) overrides.channel = params.get("channel");
  if (params.has("max")) overrides.max = parseInt(params.get("max"), 10);
  if (params.has("fade")) overrides.fade = parseInt(params.get("fade"), 10);
  if (params.has("hide")) overrides.hide = params.get("hide");
  if (params.has("hidecmd")) overrides.hideCmd = params.get("hidecmd") === "1";
  if (params.has("size")) {
    overrides.fontSize = parseInt(params.get("size"), 10);
    overrides.nameSize = Math.round(overrides.fontSize * 0.8);
  }

  // Thème et disposition propres à une source (ex : ?theme=neon&layout=horizontal) :
  // le reste des réglages vient toujours du panel.
  const THEMES = window.CHAT_THEMES || {};
  const pick = (name, allowed) => (allowed.includes(params.get(name)) ? params.get(name) : null);
  let themePreset = {};
  const urlTheme = pick("theme", Object.keys(THEMES));
  if (urlTheme) {
    const { label, ...preset } = THEMES[urlTheme];
    themePreset = { ...preset, theme: urlTheme }; // la police et les couleurs du thème remplacent celles du panel
  }
  const urlLayout = pick("layout", ["bottom", "top", "horizontal"]);
  const urlAlign = pick("align", ["left", "center", "right"]);
  const urlWidth = pick("width", ["full", "fit"]);
  const urlName = pick("name", ["inline", "above", "tab", "outside"]);
  const urlAnim = pick("anim", ["slide-left", "slide-right", "slide-up", "fade", "pop", "none"]);
  if (urlLayout) overrides.layout = urlLayout;
  if (urlAlign) overrides.align = urlAlign;
  if (urlWidth) overrides.bubbleWidth = urlWidth;
  if (urlName) overrides.nameLayout = urlName;
  if (urlAnim === "none") overrides.animation = false;
  else if (urlAnim) Object.assign(overrides, { animation: true, entryAnimation: urlAnim });

  const chatEl = document.getElementById("chat");
  const DEFAULT_COLORS = ["#FF0000", "#0000FF", "#00FF00", "#B22222", "#FF7F50", "#9ACD32", "#FF4500",
    "#2E8B57", "#DAA520", "#D2691E", "#5F9EA0", "#1E90FF", "#FF69B4", "#8A2BE2", "#00FF7F"];

  // Chaîne lue : celle réglée dans le panel, sinon celle du compte Twitch connecté à Hark!.
  let accountChannel = "";
  const channel = () => String(S.channel || accountChannel).toLowerCase().replace(/^#/, "").trim();
  function setAccountChannel(login) {
    const previous = channel();
    accountChannel = String(login || "");
    if (!DEMO && channel() !== previous && ws) ws.close(); // reconnexion sur la bonne chaîne
  }
  const hiddenUsers = () => String(S.hide || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  let excluded = new Set(); // bots et pseudos exclus dans Hark!
  const setExcluded = (names) => { excluded = new Set((Array.isArray(names) ? names : []).map((n) => String(n).toLowerCase())); };
  const isHidden = (login, name) => hiddenUsers().includes(login) || (S.hideExcluded && (excluded.has(login) || excluded.has(String(name || "").toLowerCase())));

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  const safeHex = (c, fallback) => (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(c).trim()) ? String(c).trim() : fallback);
  function hexToRgba(hex, opacityPercent) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return hex;
    let h = m[1];
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h, 16);
    const a = Math.min(100, Math.max(0, opacityPercent)) / 100;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }

  // Applique les réglages reçus du panel (appelé au chargement puis à chaque modification).
  function applySettings(next) {
    const previousChannel = channel();
    // Réglages complets à chaque fois : un réglage retiré (version supprimée, dégradé repassé en uni) ne reste pas.
    S = { ...DEFAULTS, ...next, ...themePreset, ...overrides };
    const root = document.documentElement.style;
    root.setProperty("--font", `"${S.fontFamily}", "Segoe UI", Roboto, Arial, sans-serif`);
    root.setProperty("--font-size", S.fontSize + "px");
    root.setProperty("--name-size", S.nameSize + "px");
    root.setProperty("--name-weight", S.nameBold ? "700" : "400");
    // Couleurs de texte unies ou en dégradé (Hark.fill) ; sans « Ombre du texte », pas d'ombre non plus en dégradé.
    Hark.fill(S, "textColor", "text");
    Hark.fill(S, "eventColor", "event");
    // Couleur unie trop proche du fond des bulles (noir sur noir…) : noir ou blanc à la place.
    if (S.textColorMode !== "gradient") root.setProperty("--text", readable(S.textColor));
    // Message mis en avant : son fond teinté (45 %) remplace celui de la bulle, l'image du live passe à travers.
    if (S.textColorMode !== "gradient") root.setProperty("--highlight-text", readableOver(S.textColor, S.highlightColor, S.highlightColorMode === "gradient" ? S.highlightColor2 : null, 0.45));
    else root.removeProperty("--highlight-text");
    if (S.eventColorMode !== "gradient") root.setProperty("--event", readable(S.eventColor));
    if (!S.textShadow) { root.removeProperty("--text-drop"); root.removeProperty("--event-drop"); }
    // Fond des bulles : couleur unie, ou dégradé entre deux couleurs (même opacité).
    root.setProperty("--bg", S.bgMode === "gradient"
      ? Hark.gradient({ from: hexToRgba(safeHex(S.bgColor, "#0f0f14"), S.bgOpacity), to: hexToRgba(safeHex(S.bgColor2, "#9147ff"), S.bgOpacity),
        angle: Number(S.bgAngle) || 0, anim: S.bgAnim, speed: S.bgSpeed, shine: S.bgOpacity / 100 })
      : hexToRgba(S.bgColor, S.bgOpacity));
    Hark.radius(S); // --radius et --radius-box (coin par coin)
    root.setProperty("--gap", S.gap + "px");
    root.setProperty("--shadow", S.textShadow ? "0 1px 2px rgba(0, 0, 0, 0.8)" : "none");
    // Couleurs unies ou en dégradé : badges (fond), mise en avant (fond teinté + étiquette), premier message (étiquette).
    // Les bordures gardent la 1re couleur.
    Hark.paint(S, "badgeBroadcaster", "badge-broadcaster");
    Hark.paint(S, "badgeModerator", "badge-moderator");
    Hark.paint(S, "badgeVip", "badge-vip");
    Hark.paint(S, "badgeSubscriber", "badge-subscriber");
    Hark.paint(S, "highlightColor", "highlight-tint", 45);
    Hark.fill(S, "highlightColor", "highlight");
    root.setProperty("--giant-scale", S.giantScale);
    Hark.fill(S, "firstMsgColor", "first");
    document.body.classList.toggle("no-badges", !S.showBadges);
    const ENTER = { "slide-left": "slideIn", "slide-right": "slideInRight", "slide-up": "slideUp", fade: "fadeIn", pop: "popIn" };
    root.setProperty("--enter", S.animation ? (ENTER[S.entryAnimation] || "slideIn") : "none");
    // Thème et disposition : une classe par réglage sur <body>, le reste est en CSS.
    document.body.className = document.body.className.replace(/\b(theme|layout|align|width|name)-[\w-]+\s*/g, "").trim();
    document.body.classList.add(
      "theme-" + S.theme, "layout-" + S.layout, "align-" + S.align,
      "width-" + S.bubbleWidth, "name-" + S.nameLayout,
    );
    document.body.classList.toggle("name-bg", !!S.nameBg);
    root.setProperty("--oldest-opacity", Math.min(100, Math.max(0, Number.isFinite(Number(S.fadeOldestOpacity)) ? Number(S.fadeOldestOpacity) : 50)) / 100);
    queueOldest();
    root.setProperty("--name-x", S.nameOffsetX + "px");
    root.setProperty("--name-y", S.nameOffsetY + "px");
    root.setProperty("--name-radius", S.nameBgRadius + "px");
    Hark.look(S, "400;700");
    rebuildThirdParty();
    chatEl.querySelectorAll(".msg").forEach(paintName);
    trimMessages();
    if (!DEMO && channel() !== previousChannel && ws) ws.close(); // reconnexion sur la nouvelle chaîne
  }

  function paintName(el) {
    const color = S.twitchColors ? el.dataset.color : S.nameColor;
    el.style.setProperty("--user-color", color); // utilisé par le thème Néon
    // Fond du pseudo : couleur choisie, ou couleur du viewer (le pseudo passe alors dans la couleur de texte réglée).
    // Fond du pseudo : couleur choisie, couleur du viewer, ou couleur de son rang (streamer, modo, VIP, sub).
    // Pseudo dans la bulle (même ligne ou au-dessus) : lisible sur son fond. Dehors, il est sur l'image du live.
    let nameText = S.nameLayout === "inline" || S.nameLayout === "above" ? readable(color) : color;
    if (S.nameBg) {
      const bg = S.nameBgMode === "user" ? color : S.nameBgMode === "role" ? roleColor(el, color) : S.nameBgColor;
      // Dégradé : couleur choisie en dégradé, ou couleur du rang quand ce rang est réglé en dégradé.
      const bgKey = S.nameBgMode === "custom" ? "nameBgColor" : S.nameBgMode === "role" ? ROLE_KEYS[el.dataset.role] : null;
      const g = bgKey && gradientOf(bgKey, S.nameBgOpacity);
      el.style.setProperty("--name-bg", g || hexToRgba(bg, S.nameBgOpacity));
      if (S.nameBgTextMode === "fixed") nameText = S.nameBgTextColor;
      // « Couleur du viewer » n'a de sens que sur un fond fixe ; sinon noir ou blanc selon le fond.
      else if (S.nameBgTextMode === "auto" || S.nameBgMode !== "custom") nameText = contrastText(bg);
    } else {
      el.style.setProperty("--name-bg", "transparent");
    }
    // Pseudo en dégradé : couleur unique (si le pseudo la garde) ou couleur fixe sur le fond du pseudo.
    const textKey = S.nameBg && S.nameBgTextMode === "fixed" ? "nameBgTextColor" : !S.twitchColors && nameText === S.nameColor ? "nameColor" : null;
    const grad = textKey && gradientOf(textKey, 100);
    el.querySelectorAll(".name").forEach(n => {
      n.style.color = grad ? "transparent" : nameText;
      n.style.backgroundImage = grad || "";
      n.style.webkitBackgroundClip = n.style.backgroundClip = grad ? "text" : "";
      n.style.textShadow = grad ? "none" : "";
      n.style.filter = grad && S.textShadow ? "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8))" : "";
    });
    el.querySelectorAll(".action .text").forEach(n => { n.style.color = readable(color); });
  }

  // Rang le plus élevé d'après les badges : streamer > modo > VIP > sub.
  function topRole(badgesTag) {
    const sets = String(badgesTag || "").split(",").map(b => b.split("/")[0]);
    return ["broadcaster", "moderator", "vip", "subscriber"].find(r => sets.includes(r)) || "";
  }

  // Couleur du rang le plus élevé du viewer (couleurs des badges réglées dans le panel), sinon la sienne.
  const ROLE_KEYS = { broadcaster: "badgeBroadcaster", moderator: "badgeModerator", vip: "badgeVip", subscriber: "badgeSubscriber" };
  // Dégradé d'un réglage couleur (<clé>Mode/<clé>2/<clé>Angle), ou null s'il est uni.
  function gradientOf(key, opacity) {
    if (!key || S[key + "Mode"] !== "gradient" || !/^#[0-9a-f]{6}$/i.test(String(S[key])) || !/^#[0-9a-f]{6}$/i.test(String(S[key + "2"]))) return null;
    return Hark.gradient({ from: hexToRgba(S[key], opacity), to: hexToRgba(S[key + "2"], opacity), angle: S[key + "Angle"],
      anim: S[key + "Anim"], speed: S[key + "Speed"], shine: opacity / 100 });
  }

  function roleColor(el, fallback) {
    const colors = { broadcaster: S.badgeBroadcaster, moderator: S.badgeModerator, vip: S.badgeVip, subscriber: S.badgeSubscriber };
    return colors[el.dataset.role] || fallback;
  }

  // Luminance relative WCAG d'une couleur #rgb / #rrggbb (null si ce n'en est pas une).
  function luminance(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const [r, g, b] = [0, 2, 4].map(i => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

  // Couleur de texte lisible sur le fond des bulles : gardée si elle contraste assez avec lui (les deux couleurs d'un
  // fond en dégradé), sinon noir ou blanc, le plus lisible des deux. Fond surtout transparent (moins de 50 %) : c'est
  // l'image du live derrière, inconnue, la couleur reste celle choisie.
  const READABLE = 2.2;
  function readable(color) {
    const L = luminance(color);
    if (L === null || Number(S.bgOpacity) < 50) return color;
    const fonds = [S.bgColor, ...(S.bgMode === "gradient" ? [S.bgColor2] : [])].map(luminance).filter(v => v !== null);
    if (!fonds.length || Math.min(...fonds.map(f => contrast(L, f))) >= READABLE) return color;
    const score = (l) => Math.min(...fonds.map(f => contrast(l, f)));
    return score(0) >= score(1) ? "#000000" : "#ffffff";
  }

  // Même chose sur un fond coloré en partie transparent (message mis en avant) : le live derrière peut être sombre
  // ou clair, la couleur doit rester lisible dans les deux cas (fond mélangé au noir, puis au blanc).
  function readableOver(color, bg, bg2, alpha) {
    const L = luminance(color);
    const hexes = [bg, bg2].filter(h => luminance(h) !== null);
    if (L === null || !hexes.length) return color;
    const mix = (h, under) => {
      const n = parseInt(h.replace("#", "").replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3"), 16);
      const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * alpha + under * (1 - alpha)));
      return luminance("#" + c.map(v => v.toString(16).padStart(2, "0")).join(""));
    };
    const fonds = hexes.flatMap(h => [mix(h, 0), mix(h, 255)]);
    const score = (l) => Math.min(...fonds.map(f => contrast(l, f)));
    if (score(L) >= READABLE) return color;
    return score(0) >= score(1) ? "#000000" : "#ffffff";
  }

  // Noir ou blanc : celui qui contraste le plus avec la couleur de fond (luminance relative WCAG).
  function contrastText(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return "#ffffff";
    let h = m[1];
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const [r, g, b] = [0, 2, 4].map(i => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Seuil volontairement au-dessus du point WCAG (0.18) : sur les couleurs vives
    // (rouge, vert, violet), le blanc reste plus lisible à l'œil que le noir.
    return L > 0.33 ? "#000000" : "#ffffff";
  }

  function trimMessages() {
    const max = Math.max(1, S.max || 20);
    while (chatEl.children.length > max) chatEl.firstElementChild.remove();
  }

  // « Estomper le plus ancien message » : quand la liste est pleine (nombre de messages atteint, ou les plus anciens
  // déjà sortis du cadre), le plus ancien message encore visible, prochain à partir, passe à l'opacité choisie.
  let oldestFrame = 0;
  function markOldest() {
    oldestFrame = 0;
    const msgs = [...chatEl.children].filter((e) => !e.classList.contains("fading"));
    let oldest = null;
    if (S.fadeOldest) {
      const inside = (e) => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1;
      };
      const i = msgs.findIndex(inside);
      if (i > 0 || (i === 0 && msgs.length >= Math.max(1, S.max || 20))) oldest = msgs[i];
    }
    for (const e of chatEl.children) e.classList.toggle("oldest", e === oldest);
  }
  const queueOldest = () => { if (!oldestFrame) oldestFrame = requestAnimationFrame(markOldest); };
  new MutationObserver(queueOldest).observe(chatEl, { childList: true });
  addEventListener("resize", queueOldest);

  // Couleur par défaut stable pour les utilisateurs sans couleur définie.
  function colorFor(name) {
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return DEFAULT_COLORS[h % DEFAULT_COLORS.length];
  }

  function parseTags(raw) {
    const tags = {};
    for (const part of raw.split(";")) {
      const i = part.indexOf("=");
      const key = part.slice(0, i);
      const val = part.slice(i + 1).replace(/\\s/g, " ").replace(/\\:/g, ";").replace(/\\\\/g, "\\");
      tags[key] = val;
    }
    return tags;
  }

  // Analyse une ligne IRC : @tags :prefix COMMAND params :trailing
  function parseLine(line) {
    const msg = { tags: {}, prefix: "", command: "", params: [] };
    let rest = line;
    if (rest.startsWith("@")) {
      const sp = rest.indexOf(" ");
      msg.tags = parseTags(rest.slice(1, sp));
      rest = rest.slice(sp + 1);
    }
    if (rest.startsWith(":")) {
      const sp = rest.indexOf(" ");
      msg.prefix = rest.slice(1, sp);
      rest = rest.slice(sp + 1);
    }
    const trailingIdx = rest.indexOf(" :");
    let trailing = null;
    if (trailingIdx !== -1) {
      trailing = rest.slice(trailingIdx + 2);
      rest = rest.slice(0, trailingIdx);
    }
    const parts = rest.split(" ").filter(Boolean);
    msg.command = parts.shift() || "";
    msg.params = parts;
    if (trailing !== null) msg.params.push(trailing);
    return msg;
  }

  // Texte simple : échappé, avec les cheermotes (Cheer100…) remplacés par leur image si le message contient des bits.
  // Les emotes 7TV / BTTV / FFZ sont aussi remplacées ici (mot exact, sensible à la casse).
  function renderPlain(text, bits) {
    const withCheers = bits && S.cheermotes && Object.keys(assets.cheermotes).length;
    return text.split(/(\s+)/).map((word) => {
      const third = word && Object.prototype.hasOwnProperty.call(thirdPartyMap, word) ? thirdPartyMap[word] : null;
      if (third) {
        return `<img class="emote third${third.zeroWidth ? " zw" : ""}" alt="${escapeHtml(word)}" title="${escapeHtml(word)}" src="${escapeHtml(third.url)}">`;
      }
      const m = withCheers && /^([a-z]+)(\d+)$/i.exec(word);
      const tiers = m && assets.cheermotes[m[1].toLowerCase()];
      if (!tiers) return escapeHtml(word);
      const amount = Number(m[2]);
      const tier = tiers.filter((t) => amount >= t.min).pop() || tiers[0];
      return `<img class="cheermote" alt="${escapeHtml(word)}" src="${escapeHtml(tier.url)}">` +
        `<span class="cheer-amount" style="color:${escapeHtml(tier.color)}">${amount}</span>`;
    }).join("");
  }

  // Remplace les emotes Twitch (positions en points de code) par des images.
  // giant : la dernière emote du message est agrandie (power-up « emote géante »).
  // gifs : tag Twitch « début-fin|id|url » séparés par des virgules (GIF envoyés dans le chat).
  function renderText(text, emotesTag, { bits = 0, giant = false, gifs = "" } = {}) {
    const chars = Array.from(text);
    const ranges = [];
    if (emotesTag) {
      for (const group of emotesTag.split("/")) {
        const [id, positions] = group.split(":");
        if (!positions) continue;
        for (const pos of positions.split(",")) {
          const [start, end] = pos.split("-").map(Number);
          ranges.push({ id, start, end });
        }
      }
    }
    if (gifs && S.showGifs) {
      for (const entry of gifs.split(",")) {
        const [pos, , ...urlParts] = entry.split("|");
        const [start, end] = (pos || "").split("-").map(Number);
        const gifUrl = urlParts.join("|");
        if (Number.isFinite(start) && Number.isFinite(end) && /^https:\/\//.test(gifUrl)) ranges.push({ start, end, gifUrl });
      }
    }
    ranges.sort((a, b) => a.start - b.start);
    const lastEmote = ranges.filter((r) => r.id).pop();

    let html = "";
    let cursor = 0;
    for (const r of ranges) {
      if (r.start < cursor) continue; // chevauchement improbable : on ignore
      html += renderPlain(chars.slice(cursor, r.start).join(""), bits);
      const name = escapeHtml(chars.slice(r.start, r.end + 1).join(""));
      if (r.gifUrl) {
        html += `<img class="chat-gif" alt="GIF" src="${escapeHtml(r.gifUrl)}">`;
      } else {
        const isGiant = giant && r === lastEmote;
        html += `<img class="emote${isGiant ? " giant" : ""}" alt="${name}" src="https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(r.id)}/default/dark/3.0">`;
      }
      cursor = r.end + 1;
    }
    html += renderPlain(chars.slice(cursor).join(""), bits);
    return html;
  }

  // Badges : vraies images Twitch si disponibles (abos personnalisés, bits, Prime…), sinon badges texte.
  function renderBadges(badgesTag) {
    if (!badgesTag) return "";
    const labels = { broadcaster: "Streamer", moderator: "Modo", vip: "VIP", subscriber: "Sub" };
    return badgesTag.split(",").filter(Boolean).map((b) => {
      const image = S.badgeImages && assets.badges[b];
      // alt vide : rien ne s'affiche si l'image ne se charge pas.
      if (image) return `<img class="badge-img" alt="" title="${escapeHtml(image.title)}" src="${escapeHtml(image.url)}" onerror="this.remove()">`;
      const set = b.split("/")[0];
      return labels[set] ? `<span class="badge ${set}">${labels[set]}</span>` : "";
    }).join("");
  }

  function addMessage(tags, login, text) {
    let isAction = false;
    const actionMatch = text.match(/^\u0001ACTION (.*)\u0001$/);
    if (actionMatch) {
      isAction = true;
      text = actionMatch[1];
    }

    const displayName = tags["display-name"] || login;
    const msgId = tags["msg-id"] || "";
    const highlighted = S.highlightEnabled && msgId === "highlighted-message";
    const first = S.firstMsgEnabled && tags["first-msg"] === "1";
    const giant = S.giantEmotes && msgId === "gigantified-emote-message";
    // Message animé (power-up payé en bits). Twitch ne documente pas ces valeurs : noms connus
    // des clients tiers, et un effet générique pour tout autre nom.
    const animated = S.animatedMessages && (msgId === "animated-message" || !!tags["animation-id"]);
    const fxName = String(tags["animation-id"] || "").toLowerCase();
    const fxClass = animated ? " fx " + (KNOWN_FX.includes(fxName) ? "fx-" + fxName : "fx-generic") : "";

    const el = document.createElement("div");
    el.className = "msg" + (isAction ? " action" : "") + (highlighted ? " highlight" : "") + (first ? " first" : "") + fxClass;
    el.dataset.id = tags["id"] || "";
    el.dataset.user = login;
    el.dataset.role = topRole(tags["badges"]);
    el.dataset.color = tags["color"] || colorFor(login);

    let header = "";
    if (highlighted) header += `<span class="tag highlight-tag">✨ Message mis en avant</span>`;
    if (first) header += `<span class="tag first-tag">👋 Premier message</span>`;
    if (S.showReplies && tags["reply-parent-display-name"]) {
      header += `<span class="reply">↪ ${escapeHtml(tags["reply-parent-display-name"])} : ` +
        `${escapeHtml(tags["reply-parent-msg-body"] || "")}</span>`;
    }

    el.innerHTML = header +
      // .author regroupe badges + pseudo : c'est ce bloc qui reçoit le fond et qui se déplace.
      `<span class="author">${renderBadges(tags["badges"])}<span class="name">${escapeHtml(displayName)}</span></span>` +
      (isAction ? " " : "<span class=\"sep\">: </span>") +
      `<span class="text">${renderText(text, tags["emotes"], { bits: Number(tags["bits"] || 0), giant, gifs: tags["gifs"] })}</span>`;
    paintName(el);
    stackZeroWidth(el);
    appendMessage(el);
  }

  const KNOWN_FX = ["simmer", "rainbow-eclipse", "cosmic-abyss"];

  // Emotes « superposées » (7TV/BTTV) : posées sur l'emote qui les précède.
  function stackZeroWidth(el) {
    el.querySelectorAll(".emote.zw").forEach((zw) => {
      let prev = zw.previousSibling;
      while (prev && prev.nodeType === Node.TEXT_NODE && !prev.textContent.trim()) prev = prev.previousSibling;
      if (!prev || prev.nodeType !== Node.ELEMENT_NODE) return;
      let stack = prev.classList.contains("emote-stack") ? prev : null;
      if (!stack && prev.classList.contains("emote")) {
        stack = document.createElement("span");
        stack.className = "emote-stack";
        prev.replaceWith(stack);
        stack.appendChild(prev);
      }
      if (!stack) return;
      // retire l'espace entre les deux emotes
      while (stack.nextSibling && stack.nextSibling !== zw) stack.nextSibling.remove();
      stack.appendChild(zw);
    });
  }

  const ANNOUNCEMENT_COLORS = { BLUE: "#2e7cf6", GREEN: "#00b5ad", ORANGE: "#ffb31a", PURPLE: "#9147ff" };
  const PLANS = { Prime: "Prime", 1000: "Tier 1", 2000: "Tier 2", 3000: "Tier 3" };

  // Événements affichés dans le chat (USERNOTICE) : subs, resubs, subs offerts, raids, annonces.
  function addNotice(tags, login, text) {
    const type = tags["msg-id"];
    const name = escapeHtml(tags["display-name"] || login);
    const plan = PLANS[tags["msg-param-sub-plan"]] || "";
    let title = "";
    let color = "";

    if (type === "announcement") {
      if (!S.showAnnouncements) return;
      title = "📢 Annonce";
      color = ANNOUNCEMENT_COLORS[tags["msg-param-color"]] || "";
    } else {
      if (!S.showEvents) return;
      if (type === "sub") title = `⭐ ${name} s'abonne (${plan})`;
      else if (type === "resub") title = `⭐ ${name} se réabonne : ${escapeHtml(tags["msg-param-cumulative-months"] || "?")} mois (${plan})`;
      else if (type === "subgift") {
        if (tags["msg-param-community-gift-id"]) return; // fait partie d'un pack : déjà annoncé par submysterygift
        title = `🎁 ${name} offre un sub à ${escapeHtml(tags["msg-param-recipient-display-name"] || "?")}`;
      } else if (type === "submysterygift") title = `🎁 ${name} offre ${escapeHtml(tags["msg-param-mass-gift-count"] || "?")} subs à la communauté`;
      else if (type === "raid") title = `🚀 ${escapeHtml(tags["msg-param-displayName"] || name)} arrive en raid avec ${escapeHtml(tags["msg-param-viewerCount"] || "?")} viewers`;
      else return; // autres événements ignorés
    }

    const el = document.createElement("div");
    el.className = "msg notice";
    el.dataset.id = tags["id"] || "";
    el.dataset.user = login;
    el.dataset.color = tags["color"] || colorFor(login);
    if (color) el.style.setProperty("--notice-color", color);

    let html = `<span class="notice-title">${title}</span>`;
    if (text) {
      // Annonce ou message joint au resub : affiché comme un message normal.
      html += `<span class="text">${renderBadges(tags["badges"])}<span class="name">${name}</span><span>: </span>` +
        `${renderText(text, tags["emotes"])}</span>`;
    }
    el.innerHTML = html;
    paintName(el);
    stackZeroWidth(el);
    appendMessage(el);
  }

  let replayAge = -1; // message gardé en train de réapparaître : son âge en ms (-1 : message reçu en direct)
  function appendMessage(el) {
    if (replayAge >= 0) el.style.setProperty("--enter", "none"); // déjà arrivé avant le rechargement
    chatEl.appendChild(el);
    trimMessages();

    if (S.fade > 0) {
      setTimeout(() => {
        el.classList.add("fading");
        setTimeout(() => el.remove(), 600);
      }, Math.max(0, S.fade * 1000 - Math.max(0, replayAge)));
    }
  }

  // --- Messages gardés ---------------------------------------------------------------------------
  // OBS recharge la page à chaque changement de scène (« Rafraîchir le navigateur quand la scène devient active ») : les
  // derniers messages sont gardés dans le navigateur, et réapparaissent aussitôt. Ceux que la modération efface en
  // sortent. Si aucune page du chat n'était ouverte (plus de FRESH ms), une suppression a pu être manquée : on repart de zéro.
  const KEEP_KEY = "hark-chat", FRESH = 15000;
  let kept = [], keptChannel = "";
  let restored = DEMO; // avant la reprise, les messages en direct attendent dans « early »
  const early = [];
  let saveTimer = null;
  const readKept = () => { try { return JSON.parse(localStorage.getItem(KEEP_KEY)) || {}; } catch { return {}; } };
  function saveKept() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (DEMO || !restored) return;
    try { localStorage.setItem(KEEP_KEY, JSON.stringify({ at: Date.now(), channel: keptChannel, lines: kept })); } catch {}
  }
  const queueSave = () => { if (!saveTimer) saveTimer = setTimeout(saveKept, 400); };
  function keep(line, msg, user) {
    const chan = String(msg.params[0] || "").replace(/^#/, "").toLowerCase();
    if (chan !== keptChannel) { keptChannel = chan; kept = []; }
    kept.push({ line, at: Date.now(), id: msg.tags["id"] || "", user });
    kept.splice(0, kept.length - Math.min(200, Math.max(50, Number(S.max) || 20)));
    queueSave();
  }
  function forget(test) { kept = kept.filter((m) => !test(m)); queueSave(); }

  const lastVisit = DEMO ? {} : readKept();
  const fresh = Date.now() - (Number(lastVisit.at) || 0) < FRESH;
  if (!DEMO) {
    addEventListener("pagehide", saveKept);
    setInterval(saveKept, 5000);
  }
  async function restore() {
    const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
    const known = Array.isArray(lastVisit.lines) && lastVisit.lines.length > 0;
    if (fresh && known) {
      await within(readiness.settings, 4000);
      // Images des emotes et des badges : on les attend un peu, sinon leur nom s'afficherait à la place.
      await within(Promise.all([readiness.assets, readiness.global, readiness.channel]), 1500);
      const last = readKept(); // relu : une autre page du chat a pu continuer entre-temps
      if (last.channel && last.channel === channel() && Array.isArray(last.lines)) {
        keptChannel = last.channel;
        kept = last.lines.filter((m) => m && typeof m.line === "string");
        for (const m of kept) {
          replayAge = Math.max(0, Date.now() - (Number(m.at) || 0));
          if (!(S.fade > 0 && replayAge >= S.fade * 1000)) showLine(parseLine(m.line));
        }
        replayAge = -1;
      }
    }
    restored = true;
    const have = new Set(kept.map((m) => m.id).filter(Boolean));
    for (const line of early.splice(0)) {
      const msg = parseLine(line);
      if (!have.has(msg.tags["id"])) handleChat(line, msg);
    }
    saveKept();
  }

  // Affiche une ligne du chat (message ou événement). Pseudos masqués et commandes : non.
  function showLine(msg) {
    const notice = msg.command === "USERNOTICE";
    const login = notice ? msg.tags["login"] || "" : msg.prefix.split("!")[0];
    const text = msg.params[1] || "";
    if (isHidden(login, msg.tags["display-name"])) return;
    if (notice) return addNotice(msg.tags, login, text);
    if (S.hideCmd && text.startsWith("!")) return;
    addMessage(msg.tags, login, text);
  }

  function handleChat(line, msg) {
    if (!restored) { early.push(line); return; }
    if (msg.command === "PRIVMSG" || msg.command === "USERNOTICE") {
      keep(line, msg, msg.command === "PRIVMSG" ? msg.prefix.split("!")[0] : msg.tags["login"] || "");
      showLine(msg);
    } else if (msg.command === "CLEARMSG") {
      // Un modérateur a supprimé un message précis.
      const id = msg.tags["target-msg-id"];
      if (!id) return;
      chatEl.querySelectorAll(`.msg[data-id="${CSS.escape(id)}"]`).forEach(e => e.remove());
      forget((m) => m.id === id);
    } else {
      // CLEARCHAT : timeout/ban d'un utilisateur, ou /clear complet.
      const user = msg.params[1];
      if (user) chatEl.querySelectorAll(`.msg[data-user="${CSS.escape(user)}"]`).forEach(e => e.remove());
      else chatEl.innerHTML = "";
      forget((m) => !user || m.user === user);
    }
  }

  let ws = null;
  let currentRoomId = null;

  function connect() {
    const socket = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
    ws = socket;

    socket.onopen = () => {
      socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      socket.send("PASS SCHMOOPIIE");
      socket.send("NICK justinfan" + Math.floor(10000 + Math.random() * 80000));
      // Sans chaîne (compte Twitch pas encore connecté, aucun réglage) : on attend les réglages.
      if (channel()) socket.send("JOIN #" + channel());
    };

    socket.onmessage = (event) => {
      for (const line of event.data.split("\r\n")) {
        if (!line) continue;
        const msg = parseLine(line);
        switch (msg.command) {
          case "PING":
            socket.send("PONG :" + (msg.params[0] || "tmi.twitch.tv"));
            break;
          case "PRIVMSG":
          case "USERNOTICE":
          case "CLEARMSG":
          case "CLEARCHAT":
            handleChat(line, msg);
            break;
          case "ROOMSTATE": {
            // Envoyé en rejoignant le chat : donne l'identifiant de la chaîne pour ses emotes 7TV/BTTV/FFZ.
            const roomId = msg.tags["room-id"];
            if (roomId && roomId !== currentRoomId) {
              currentRoomId = roomId;
              loadChannelEmotes(roomId);
            }
            break;
          }
          case "RECONNECT":
            socket.close();
            break;
        }
      }
    };

    socket.onclose = () => {
      if (ws === socket) setTimeout(connect, 3000);
    };
    socket.onerror = () => socket.close();
  }

  // Faux messages pour l'aperçu du panel.
  function startDemo() {
    // [badges, pseudo, couleur, texte, emotes, tags supplémentaires]
    const samples = [
      ["broadcaster/1", "Streamer", "#9146ff", "Bienvenue sur le live !", ""],
      ["moderator/1", "ModoSympa", "#00ad03", "Pensez à lire les règles du chat 😉", ""],
      ["vip/1,premium/1", "VipDuJour", "#e005b9", "GG pour cette partie !", ""],
      ["subscriber/12", "AbonneFidele", "#1E90FF", "Ça fait 12 mois que je suis là Kappa", "25:31-35" /* Kappa */],
      ["", "Viewer42", "", "Salut tout le monde", "", { "first-msg": "1" }],
      ["subscriber/3", "Pointeur", "#FF69B4", "Regardez mon message !", "", { "msg-id": "highlighted-message" }],
      ["subscriber/1", "NouvelAbo", "#FF7F50", "\u0001ACTION danse de joie\u0001", ""],
      ["bits/100", "Cheerer", "#DAA520", "Cheer100 Allez on y croit !", "", { bits: "100" }],
      ["", "Viewer42", "", "Trop fort Kappa", "25:10-14", { "msg-id": "gigantified-emote-message" }],
      ["moderator/1", "ModoSympa", "#00ad03", "@Viewer42 bienvenue !", "",
        { "reply-parent-display-name": "Viewer42", "reply-parent-msg-body": "Salut tout le monde" }],
      [null, "NouvelAbo", "#FF7F50", "", "", { "msg-id": "sub", "msg-param-sub-plan": "1000" }],
      [null, "AbonneFidele", "#1E90FF", "Toujours là !", "", { "msg-id": "resub", "msg-param-sub-plan": "1000", "msg-param-cumulative-months": "12" }],
      [null, "Genereux", "#2E8B57", "", "", { "msg-id": "submysterygift", "msg-param-mass-gift-count": "5" }],
      [null, "StreamerAmi", "#5F9EA0", "", "", { "msg-id": "raid", "msg-param-displayName": "StreamerAmi", "msg-param-viewerCount": "42" }],
      ["broadcaster/1", "Streamer", "#9146ff", "Concours ce soir à 21 h !", "", { "msg-id": "announcement", "msg-param-color": "ORANGE" }],
      ["subscriber/6", "FanDe7TV", "#00FF7F", "Quelle ambiance PepePls Clap KKona", ""],
      ["", "Superposeur", "#1E90FF", "Il pleut ici peepoSad RainTime", ""],
      ["subscriber/24", "Mecene", "#FFD700", "Merci pour ce live incroyable !", "", { "msg-id": "animated-message", "animation-id": "simmer" }],
      ["bits/1000", "ArcEnCiel", "#FF4500", "Un peu de couleur dans le chat !", "", { "msg-id": "animated-message", "animation-id": "rainbow-eclipse" }],
      ["", "Astronaute", "#8A2BE2", "Vers l'infini et au-delà !", "", { "msg-id": "animated-message", "animation-id": "cosmic-abyss" }],
    ];
    let i = 0;
    const push = () => {
      const [badges, name, color, text, emotes, extra] = samples[i++ % samples.length];
      const tags = { badges: badges || "", "display-name": name, color, emotes, id: "demo" + i, ...extra };
      if (badges === null || extra?.["msg-id"] === "announcement") addNotice(tags, name.toLowerCase(), text);
      else addMessage(tags, name.toLowerCase(), text);
    };
    for (let k = 0; k < 4; k++) push();
    setInterval(push, 2500);
  }

  if (DEMO) {
    // Aperçu du panel : les réglages arrivent directement de la page de réglages.
    Hark.fromPanel("settings", (m) => applySettings(m.settings || {}));
    if (Hark.example) Hark.on("settings", (s) => applySettings(s || {})); // éditeur de la scène Hark!
  } else {
    const account = Promise.all([Hark.api("channel").then(setAccountChannel).catch(() => {}), Hark.api("excluded").then(setExcluded).catch(() => {})]);
    Hark.on("settings", (s) => { applySettings(s || {}); account.then(ready.settings); });
    Hark.on("channel", setAccountChannel);
    Hark.on("excluded", setExcluded);
  }

  applySettings({});
  loadAssets();
  loadGlobalEmotes();
  if (DEMO) startDemo();
  else { connect(); restore(); }
})();
