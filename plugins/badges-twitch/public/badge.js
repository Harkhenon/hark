// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Badges Twitch : dessine une carte (page <body data-badge="viewers">…) ou toutes les cartes
// (galerie de l'aperçu, <body data-gallery>). Les données viennent du plugin (main.js), les réglages
// de l'onglet du panel. L'horloge, le temps de live et le compte à rebours avancent dans la page.
//
// Options d'URL d'une source OBS :
//   ?label=Merci     change le titre (?label= le masque)
//   ?mod=reverse     inverse le titre et la valeur (titre en dessous)
//   ?style=neon      style de cette source seulement (carte, neon, hud, pilule, minimal)
//   ?icon=0          sans icône
(() => {
  const PARAMS = new URLSearchParams(location.search);
  const LABEL_OVERRIDE = PARAMS.has("label") ? PARAMS.get("label") : null;
  const REVERSE = PARAMS.get("mod") === "reverse";
  const STYLE_OVERRIDE = PARAMS.get("style");
  const NO_ICON = PARAMS.get("icon") === "0";
  const PREVIEW = PARAMS.get("preview") === "1";
  const GALLERY = document.body.hasAttribute("data-gallery");
  const STYLES = ["carte", "neon", "hud", "pilule", "minimal"];

  const TYPES = [
    ["follower", "Dernier follower"],
    ["subscriber", "Dernier abonné"],
    ["viewers", "Spectateurs"],
    ["followers", "Followers"],
    ["subscribers", "Abonnés"],
    ["newFollowers", "Nouveaux followers"],
    ["uptime", "Temps de live"],
    ["stream", "Infos du stream"],
    ["clock", "Horloge"],
    ["countdown", "Compte à rebours"],
    ["text", "Texte libre"],
    ["socials", "Réseaux sociaux"],
  ];

  // Données d'exemple pour la galerie, quand la chaîne n'a pas (encore) de valeur.
  const DEMO = {
    follower: { name: "PseudoDuFollow", date: new Date().toISOString() },
    subscriber: { name: "PseudoDuSub", tier: "Tier 1", months: 3, date: new Date().toISOString() },
    live: { online: true, startedAt: new Date(Date.now() - 4995000).toISOString(), viewers: 128 },
    channel: { title: "Soirée découverte : on teste des jeux indés !", game: "Just Chatting", boxArt: null },
    counts: { followers: 1337, subscribers: 42, subPoints: 51, newFollowers: 12 },
    login: "tachaine",
  };

  // --- Réseaux sociaux : pictogrammes stylisés ----------------------------------------------

  const NETWORKS = {
    twitch: { name: "Twitch", color: "#9146ff", url: "twitch.tv/",
      svg: '<path d="M5 3h15v10l-5 5h-4l-3 3H6v-3H3V6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M11 7v5M16 7v5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
    youtube: { name: "YouTube", color: "#ff0033", url: "youtube.com/@",
      svg: '<rect x="2" y="5" width="20" height="14" rx="4.5" fill="currentColor"/><path d="M10 9l5 3-5 3z" fill="#fff"/>' },
    x: { name: "X", color: "#ffffff", url: "x.com/",
      svg: '<path d="M4 4l16 16M20 4L4 20" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' },
    instagram: { name: "Instagram", color: "#e1306c", url: "instagram.com/",
      svg: '<rect x="3" y="3" width="18" height="18" rx="5.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.3" fill="currentColor"/>' },
    tiktok: { name: "TikTok", color: "#25f4ee", url: "tiktok.com/@",
      svg: '<path d="M13 3v11.5a3.5 3.5 0 1 1-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M13 3c.5 3 2.5 5 6 5.2" fill="none" stroke="#fe2c55" stroke-width="2.4" stroke-linecap="round"/>' },
    discord: { name: "Discord", color: "#5865f2", url: "discord.gg/",
      svg: '<path d="M6.5 6.5C9.8 5 14.2 5 17.5 6.5c1.8 2.8 2.6 5.8 2.4 9.2-1.6 1.2-3.2 2-4.9 2.3l-1-1.7M6.5 6.5C4.7 9.3 3.9 12.3 4.1 15.7c1.6 1.2 3.2 2 4.9 2.3l1-1.7M8 16c2.6 1 5.4 1 8 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.3" cy="12" r="1.5" fill="currentColor"/><circle cx="14.7" cy="12" r="1.5" fill="currentColor"/>' },
    bluesky: { name: "Bluesky", color: "#1185fe", url: "bsky.app/profile/",
      svg: '<path d="M12 11C10 7 6.5 4.5 4.5 4.5 3 4.5 3 6 3 7.5c0 1.5.8 5 3.8 5.4-2.8.6-3.2 2.6-1.5 4.2C7.6 19.3 10.6 17 12 13.5c1.4 3.5 4.4 5.8 6.7 3.6 1.7-1.6 1.3-3.6-1.5-4.2 3-.4 3.8-3.9 3.8-5.4 0-1.5 0-3-1.5-3C17.5 4.5 14 7 12 11z" fill="currentColor"/>' },
    kick: { name: "Kick", color: "#53fc18", url: "kick.com/",
      svg: '<path d="M4 3h6v5h2V6h2V3h6v6h-2v2h-2v2h2v2h2v6h-6v-3h-2v-2h-2v5H4z" fill="currentColor"/>' },
    facebook: { name: "Facebook", color: "#1877f2", url: "facebook.com/",
      svg: '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M13.2 21v-7h2.4l.4-2.9h-2.8V9.4c0-.8.3-1.4 1.4-1.4H16V5.5c-.3 0-1.2-.1-2.2-.1-2.2 0-3.6 1.3-3.6 3.7v2H7.8V14h2.4v7" fill="#fff"/>' },
    threads: { name: "Threads", color: "#ffffff", url: "threads.net/@",
      svg: '<path d="M16.5 11.3c-.3-2.4-1.9-3.6-4.3-3.6-2.1 0-3.4 1-3.9 2.3M16.5 11.3c.1 3-1.3 4.6-3.6 4.6-1.8 0-3-1-3-2.4 0-1.6 1.6-2.5 4-2.5 2.8 0 5.2 1.4 5.2 4 0 2.8-2.9 5-7 5-4.8 0-7.6-3.4-7.6-8s2.8-8 7.6-8c3.8 0 6.4 2 7.3 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
    site: { name: "Site", color: null, url: "",
      svg: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" fill="none" stroke="currentColor" stroke-width="1.7"/>' },
  };
  const glyph = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(NETWORKS[n] || NETWORKS.site).svg}</svg>`;

  // --- Outils ---------------------------------------------------------------------------------

  const nf = (n) => Number(n).toLocaleString("fr-FR");
  const pad = (n) => String(n).padStart(2, "0");
  const hms = (ms, alwaysHours) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    return h || alwaysHours ? `${h}:${pad(m)}:${pad(t % 60)}` : `${pad(m)}:${pad(t % 60)}`;
  };
  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return [20, 20, 28];
    const v = parseInt(m[1], 16);
    return [v >> 16, (v >> 8) & 255, v & 255];
  }
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const replay = (node, cls) => {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  };

  // --- Une carte -------------------------------------------------------------------------------

  function createCard(type, host) {
    const card = el("div", `badge type-${type} enter`);
    const icon = el("div", "b-icon");
    const body = el("div", "b-body");
    const label = el("div", "b-label");
    const value = el("div", "b-value");
    const sub = el("div", "b-sub");
    const progress = el("div", "b-progress", "<i></i>");
    const list = el("div", "b-list");
    body.append(label, value, sub);
    card.append(icon, body);
    host.append(card);

    let lastKey = null;
    let shown = null; // nombre affiché (pour le défilement des chiffres)
    let countFrame = null;
    let socialIndex = 0;
    let socialTimer = null;
    let lastSocialKey = null;

    function setText(text, { pop = false, key = text } = {}) {
      if (value.textContent !== text) value.textContent = text;
      if (pop && lastKey !== null && key !== lastKey && S.animation) {
        replay(value, "pop");
        replay(card, "flash");
      }
      lastKey = key;
    }

    // Les chiffres défilent jusqu'à la nouvelle valeur.
    function setNumber(n, prefix = "") {
      if (n == null) { cancelAnimationFrame(countFrame); shown = null; return setText("—"); }
      if (shown === null || !S.animation) { shown = n; return setText(prefix + nf(n), { pop: true, key: n }); }
      if (shown === n) return;
      const from = shown;
      const start = performance.now();
      const up = n > from;
      cancelAnimationFrame(countFrame);
      const step = (t) => {
        const k = Math.min(1, (t - start) / 900);
        const eased = 1 - Math.pow(1 - k, 3);
        const cur = Math.round(from + (n - from) * eased);
        value.textContent = prefix + nf(cur);
        if (k < 1) countFrame = requestAnimationFrame(step);
      };
      shown = n;
      countFrame = requestAnimationFrame(step);
      if (up) { replay(value, "pop"); replay(card, "flash"); }
      lastKey = n;
    }

    function setIcon(html, isArt) {
      if (icon.dataset.html !== html) { icon.innerHTML = html; icon.dataset.html = html; }
      icon.classList.toggle("art", !!isArt);
    }

    function setProgress(current, goal) {
      if (!(goal > 0) || current == null) { progress.remove(); return ""; }
      if (!progress.isConnected) body.append(progress);
      progress.firstChild.style.width = Math.min(100, (current / goal) * 100).toFixed(1) + "%";
      return `Objectif : ${nf(current)} / ${nf(goal)}`;
    }

    const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    // Réseaux sociaux renseignés (Twitch vide = la chaîne connectée).
    function socialsList(d) {
      return (Array.isArray(S.socials) ? S.socials : [])
        .map((x) => ({ network: NETWORKS[x && x.network] ? x.network : "site", handle: String((x && x.handle) || "").trim() || (x && x.network === "twitch" ? d.login || "" : "") }))
        .filter((x) => x.handle);
    }

    function renderSocials(d) {
      const items = socialsList(d);
      const key = JSON.stringify([items, S.socialsMode, S.socialsInterval]);
      label.textContent = LABEL_OVERRIDE ?? S.socialsLabel;
      if (S.socialsMode === "liste") {
        if (key === lastSocialKey) return;
        lastSocialKey = key;
        clearInterval(socialTimer);
        value.remove();
        sub.textContent = "";
        if (!list.isConnected) body.insertBefore(list, sub);
        list.innerHTML = items.map((x) => `<span style="color:${NETWORKS[x.network].color || "var(--accent)"}">${glyph(x.network)}<b style="color:var(--name-color)">${escapeHtml(x.handle)}</b></span>`).join("") || "<span>Ajoute tes réseaux dans le panel</span>";
        setIcon("🌐");
        return;
      }
      list.remove();
      if (!value.isConnected) body.insertBefore(value, sub);
      const show = () => {
        if (!items.length) { setIcon("🌐"); setText("Ajoute tes réseaux"); sub.textContent = "Onglet « Badges Twitch » du panel"; return; }
        const x = items[socialIndex % items.length];
        const n = NETWORKS[x.network];
        icon.style.setProperty("--net", n.color || "var(--accent)");
        icon.style.setProperty("--net-ink", n.color === "#ffffff" ? "#111" : n.color || "var(--accent)");
        setIcon(glyph(x.network));
        setText(x.handle);
        sub.textContent = n.name;
        if (items.length > 1 && S.animation) { replay(value, "swap"); replay(icon, "swap"); }
      };
      if (key !== lastSocialKey) {
        lastSocialKey = key;
        socialIndex = 0;
        clearInterval(socialTimer);
        if (items.length > 1) socialTimer = setInterval(() => { socialIndex++; show(); }, Math.max(2, Number(S.socialsInterval) || 6) * 1000);
        show();
      }
    }

    // Dessine la carte avec les données d (état du plugin) ; appelé à chaque changement et chaque seconde.
    function render(d) {
      const now = Date.now();
      let hidden = false;
      let iconHtml = escapeHtml(S[type + "Icon"] || "");
      let labelText = S[type + "Label"] ?? "";
      let subHtml = "";
      let art = false;

      switch (type) {
        case "follower":
        case "subscriber": {
          const info = d[type];
          setText(info ? info.name : "—", { pop: true, key: info ? info.name + info.date : "" });
          if (type === "subscriber" && info) subHtml = escapeHtml([info.isGift ? "Sub offert" : info.tier, info.months > 1 ? info.months + " mois" : ""].filter(Boolean).join(" · "));
          break;
        }
        case "viewers": {
          const on = d.live.online;
          setNumber(on ? d.live.viewers ?? 0 : null);
          value.classList.toggle("dim", !on);
          subHtml = on ? "" : `<span class="dot"></span>${escapeHtml(S.uptimeOffText)}`;
          hidden = !on && S.viewersHideOffline && !GALLERY;
          break;
        }
        case "followers":
          setNumber(d.counts.followers);
          subHtml = escapeHtml(setProgress(d.counts.followers, Number(S.followersGoal)));
          break;
        case "subscribers": {
          const n = S.subscribersCount === "points" ? d.counts.subPoints : d.counts.subscribers;
          setNumber(n);
          subHtml = n == null ? "Réservé aux affiliés et partenaires" : escapeHtml(setProgress(n, Number(S.subscribersGoal)));
          break;
        }
        case "newFollowers":
          setNumber(d.counts.newFollowers, d.counts.newFollowers ? "+" : "");
          subHtml = escapeHtml(S.newFollowersSub);
          break;
        case "uptime": {
          const on = d.live.online && d.live.startedAt;
          setText(on ? hms(now - Date.parse(d.live.startedAt), true) : "0:00:00");
          value.classList.toggle("dim", !on);
          subHtml = `<span class="dot${on ? " on" : ""}"></span>${escapeHtml(on ? S.uptimeOnText : S.uptimeOffText)}`;
          break;
        }
        case "stream":
          setText(d.channel.title || "—", { pop: true });
          subHtml = escapeHtml(d.channel.game || "");
          if (S.streamBoxArt && d.channel.boxArt) { iconHtml = `<img src="${escapeHtml(d.channel.boxArt)}" alt="">`; art = true; }
          break;
        case "clock": {
          const date = new Date(now);
          const opts = { hour: "2-digit", minute: "2-digit", hour12: !!S.clock12h };
          if (S.clockSeconds) opts.second = "2-digit";
          setText(date.toLocaleTimeString("fr-FR", opts));
          if (S.clockDate === "long") {
            const t = date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
            subHtml = escapeHtml(t.charAt(0).toUpperCase() + t.slice(1));
          } else if (S.clockDate === "court") subHtml = escapeHtml(date.toLocaleDateString("fr-FR"));
          break;
        }
        case "countdown": {
          const c = d.countdown || {};
          let left;
          if (c.status === "running") left = Date.parse(c.endsAt) - now;
          else if (c.status === "paused") left = c.remaining;
          else left = (Number(S.countdownMinutes) || 0) * 60000;
          const done = c.status === "done" || (c.status === "running" && left <= 0);
          setText(done ? S.countdownEndText : hms(left), { pop: true, key: done ? "done" : "run" });
          value.classList.toggle("dim", c.status === "paused");
          subHtml = escapeHtml(c.status === "paused" ? "En pause" : S.countdownSub);
          break;
        }
        case "text":
          setText(S.textValue || "", { pop: true });
          subHtml = escapeHtml(S.textSub || "");
          break;
        case "socials":
          renderSocials(d);
          card.classList.toggle("hidden", false);
          return;
      }
      if (LABEL_OVERRIDE !== null && !GALLERY) labelText = LABEL_OVERRIDE;
      if (label.textContent !== labelText) label.textContent = labelText;
      if (sub.innerHTML !== subHtml) sub.innerHTML = subHtml;
      setIcon(iconHtml, art);
      card.classList.toggle("hidden", hidden);
    }

    function applyStyle() {
      const style = !GALLERY && STYLES.includes(STYLE_OVERRIDE) ? STYLE_OVERRIDE : STYLES.includes(S.style) ? S.style : "carte";
      card.className = card.className.replace(/\bstyle-\S+/g, "").trim() + " style-" + style;
      lastSocialKey = null; // réseaux : redessinés avec les nouveaux réglages
    }

    return { render, applyStyle };
  }

  // --- Réglages, données, boucle ------------------------------------------------------------

  let S = {};
  let loaded = false;
  let data = null;
  const cards = [];
  const realData = () => data || { follower: null, subscriber: null, live: { online: false }, channel: {}, counts: {}, countdown: { status: "idle" }, login: null };

  // Galerie : exemple à la place des valeurs absentes, pour voir à quoi ressemble chaque carte.
  function withDemo(d) {
    const live = d.live.online ? d.live : DEMO.live;
    return {
      ...d,
      follower: d.follower || DEMO.follower,
      subscriber: d.subscriber || DEMO.subscriber,
      live,
      channel: { ...DEMO.channel, ...Object.fromEntries(Object.entries(d.channel).filter(([, v]) => v)) },
      counts: Object.fromEntries(Object.keys(DEMO.counts).map((k) => [k, d.counts[k] ?? DEMO.counts[k]])),
      login: d.login || DEMO.login,
    };
  }

  function draw() {
    if (!loaded) return; // en attente des réglages
    const d = GALLERY ? withDemo(realData()) : realData();
    for (const c of cards) c.render(d);
  }

  function applySettings(s) {
    S = s || {};
    loaded = true;
    const root = document.documentElement.style;
    const [r, g, b] = hexToRgb(S.cardColor);
    const [ar, ag, ab] = hexToRgb(S.accentColor);
    root.setProperty("--font", `"${S.fontFamily}", "Segoe UI", Roboto, Arial, sans-serif`);
    Hark.paint(S, "accentColor", "accent"); // --accent (contours, halos) et --accent-bg (barres, pastilles)
    root.setProperty("--accent-soft", `rgba(${ar}, ${ag}, ${ab}, 0.24)`);
    const alpha = Math.min(100, Math.max(0, Number(S.cardOpacity))) / 100;
    root.setProperty("--card", `rgba(${r}, ${g}, ${b}, ${alpha})`);
    // Dégradé : --card-bg remplace le fond ; --card (1re couleur) reste pour les effets qui demandent une couleur.
    if (S.cardMode === "gradient") {
      const [r2, g2, b2] = hexToRgb(S.cardColor2);
      root.setProperty("--card-bg", `linear-gradient(${(Math.round(Number(S.cardAngle)) || 0) % 360}deg, rgba(${r}, ${g}, ${b}, ${alpha}), rgba(${r2}, ${g2}, ${b2}, ${alpha}))`);
    } else root.removeProperty("--card-bg");
    root.setProperty("--radius", (Number(S.radius) || 0) + "px");
    // Couleurs de texte unies ou en dégradé (Hark.fill).
    Hark.fill(S, "labelColor", "label-color");
    root.setProperty("--label-size", S.labelSize + "px");
    root.setProperty("--label-transform", S.labelUppercase ? "uppercase" : "none");
    Hark.fill(S, "nameColor", "name-color");
    root.setProperty("--name-size", S.nameSize + "px");
    Hark.fill(S, "subColor", "sub-color");
    root.setProperty("--sub-size", S.subSize + "px");
    root.setProperty("--numbers", S.monoNumbers ? "tabular-nums" : "normal");
    root.setProperty("--justify", { center: "center", right: "flex-end" }[S.align] || "flex-start");
    const cl = document.body.classList;
    cl.toggle("anim", !!S.animation);
    cl.toggle("glow", !!S.glow);
    cl.toggle("no-icon", !S.showIcon || NO_ICON);
    cl.toggle("no-sub", !S.showSub);
    cl.toggle("full", S.cardWidth === "full");
    cl.toggle("align-center", S.align === "center");
    cl.toggle("align-right", S.align === "right");
    cl.toggle("label-bottom", (S.labelPosition === "bottom") !== REVERSE);
    document.getElementById("custom-css").textContent = S.customCss || "";

    let link = document.getElementById("google-font");
    if (S.googleFont && S.fontFamily) {
      if (!link) {
        link = document.createElement("link");
        link.id = "google-font";
        link.rel = "stylesheet";
        document.head.appendChild(link);
      }
      link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(S.fontFamily).replace(/%20/g, "+") + ":wght@400;600;700;800&display=swap";
    } else if (link) link.remove();

    for (const c of cards) c.applyStyle();
    draw();
  }

  // Création des cartes.
  if (GALLERY) {
    for (const [type, name] of TYPES) {
      document.body.append(el("div", "tile-name", name));
      const tile = el("div", "tile");
      tile.dataset.type = type;
      document.body.append(tile);
      cards.push(createCard(type, tile));
    }
  } else {
    cards.push(createCard(document.body.dataset.badge, document.body));
  }

  const setData = (d) => { if (d) { data = d; draw(); } };
  const refresh = () => Hark.api("state").then(setData).catch(() => {});

  if (PREVIEW) {
    // Aperçu du panel : réglages envoyés par la page de réglages, avant même d'être enregistrés.
    window.addEventListener("message", (e) => {
      if (e.source !== window.parent || !e.data) return;
      if (e.data.type === "settings") applySettings(e.data.settings);
      if (e.data.type === "focus" && GALLERY) {
        const tile = document.querySelector(`.tile[data-type="${CSS.escape(String(e.data.badge))}"]`);
        if (tile) {
          tile.previousElementSibling.scrollIntoView({ behavior: "smooth", block: "start" });
          replay(tile.querySelector(".badge"), "flash");
        }
      }
    });
    Hark.settings().then((r) => applySettings(r.settings)).catch(() => {});
  } else {
    Hark.on("settings", applySettings);
  }
  Hark.on("state", setData);
  refresh();
  setInterval(refresh, 30000); // filet de sécurité si la connexion en direct a été coupée
  setInterval(draw, 1000); // horloge, temps de live, compte à rebours
})();
