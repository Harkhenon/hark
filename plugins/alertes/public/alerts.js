// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

(() => {
  const PREVIEW = new URLSearchParams(location.search).get("preview") === "1";
  const alertEl = document.getElementById("alert");
  const mediaEl = document.getElementById("media");
  const textEl = document.getElementById("text");
  const messageEl = document.getElementById("message");

  let S = null;          // réglages du plugin (onglet « Alertes » du panel)
  const queue = [];
  let playing = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  const safeHex = (c, fallback) => (/^#[0-9a-f]{6}$/i.test(String(c).trim()) ? String(c).trim() : fallback);
  function hexToRgba(hex, opacityPercent) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.min(100, Math.max(0, opacityPercent)) / 100})`;
  }

  function applySettings(s) {
    S = s;
    const root = document.documentElement.style;
    root.setProperty("--font", `"${s.fontFamily}", "Segoe UI", Roboto, Arial, sans-serif`);
    root.setProperty("--text-size", s.textSize + "px");
    // Couleurs de texte unies ou en dégradé (Hark.fill).
    Hark.fill(s, "textColor", "text-color");
    Hark.fill(s, "accentColor", "accent");
    Hark.fill(s, "messageColor", "message-color");
    root.setProperty("--message-size", s.messageSize + "px");
    root.setProperty("--image-size", s.imageSize + "px");
    // Fond de la boîte : couleur unie, ou dégradé entre deux couleurs (même opacité).
    root.setProperty("--bg", s.bgMode === "gradient"
      ? `linear-gradient(${(Math.round(Number(s.bgAngle)) || 0) % 360}deg, ${hexToRgba(safeHex(s.bgColor, "#0f0f14"), s.bgOpacity)}, ${hexToRgba(safeHex(s.bgColor2, "#9147ff"), s.bgOpacity)})`
      : hexToRgba(s.bgColor, s.bgOpacity));
    Hark.radius(s); // --radius et --radius-box (coin par coin)
    root.setProperty("--text-offset", (Number(s.textOffset) || 0) + "px");
    document.getElementById("custom-css").textContent = s.customCss || "";

    let link = document.getElementById("google-font");
    if (s.googleFont && s.fontFamily) {
      if (!link) {
        link = document.createElement("link");
        link.id = "google-font";
        link.rel = "stylesheet";
        document.head.appendChild(link);
      }
      link.href = "https://fonts.googleapis.com/css2?family=" +
        encodeURIComponent(s.fontFamily).replace(/%20/g, "+") + ":wght@400;800&display=swap";
    } else if (link) {
      link.remove();
    }
  }

  // Remplace {name}, {amount}, {months}, {tier}, {reward}, {message} ; le pseudo est mis en couleur.
  function renderTemplate(template, a) {
    return escapeHtml(template).replace(/\{(\w+)\}/g, (match, key) => {
      if (!(key in a) || a[key] === undefined || a[key] === null) return key === "name" ? "" : match;
      const value = escapeHtml(a[key]);
      return key === "name" || key === "amount" || key === "reward" ? `<span class="accent">${value}</span>` : value;
    });
  }

  function isVideo(url) { return /\.(webm|mp4)(\?|$)/i.test(url); }

  function enqueue(a) {
    if (!S || !S[a.type + "Enabled"]) return;
    if (a.type === "cheer" && Number(a.amount) < Number(S.minBits || 0)) return;
    queue.push(a);
    if (!playing) playNext();
  }

  async function playNext() {
    const a = queue.shift();
    if (!a) { playing = false; return; }
    playing = true;

    const image = S[a.type + "Image"];
    const sound = S[a.type + "Sound"];
    mediaEl.innerHTML = "";
    if (image) {
      const m = document.createElement(isVideo(image) ? "video" : "img");
      m.src = image;
      if (m.tagName === "VIDEO") { m.autoplay = true; m.muted = true; m.loop = true; m.playsInline = true; }
      mediaEl.appendChild(m);
    }

    // Les cheermotes (Cheer100, Kappa100…) sont retirés du message affiché.
    let message = a.message || "";
    if (a.type === "cheer") message = message.replace(/(^|\s)[A-Za-z]+\d+(?=\s|$)/g, " ").trim();
    textEl.innerHTML = renderTemplate(S[a.type + "Text"] || "{name}", a);
    messageEl.textContent = S.showMessage ? message : "";

    if (sound) {
      try {
        const audio = new Audio(sound);
        audio.volume = Math.min(100, Math.max(0, S.volume)) / 100;
        audio.play().catch(() => {}); // lecture bloquée (navigateur classique sans clic) : on ignore
      } catch {}
    }

    const anim = S.animation || "zoom";
    alertEl.hidden = false;
    alertEl.className = `alert in ${anim}`;
    await sleep(Math.max(1, Number(S.duration) || 6) * 1000);
    alertEl.className = `alert out ${anim}`;
    await sleep(600);
    alertEl.hidden = true;
    alertEl.className = "alert";
    mediaEl.innerHTML = "";
    await sleep(500); // petite pause entre deux alertes
    playNext();
  }

  if (PREVIEW) {
    // Aperçu du panel : réglages et alertes de test envoyés par la page du panel.
    window.addEventListener("message", (e) => {
      if (e.source !== window.parent || !e.data) return;
      if (e.data.type === "settings") applySettings(e.data.settings);
      if (e.data.type === "alert") enqueue(e.data.alert);
    });
  } else {
    Hark.on("settings", applySettings);
    Hark.on("alert", enqueue);
  }
})();
