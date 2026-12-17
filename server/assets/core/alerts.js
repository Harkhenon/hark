// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Overlay d'alertes animées, commun aux plugins « Alertes » et « Tipeee » (et à ceux qui veulent le même) : une file
// d'attente, une image ou une vidéo, un son et un texte par type d'alerte. La page contient #alert, #media, #text et
// #message, charge /core/alerts.css et /core/client.js, puis appelle :
//   HarkAlerts.start({ ignore: (alerte, réglages) => booléen, message: (alerte) => texte });   (les deux sont facultatifs)
// Réglages utilisés : <type>Enabled, <type>Text, <type>Image, <type>Sound (panel : /core/alerts-panel.js).
(() => {
  const alertEl = document.getElementById("alert");
  const mediaEl = document.getElementById("media");
  const textEl = document.getElementById("text");
  const messageEl = document.getElementById("message");

  let S = null;          // réglages du plugin
  const queue = [];
  let playing = false;
  let ignore = () => false;
  let messageOf = (a) => a.message || "";

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  const safeHex = (c, fallback) => (/^#[0-9a-f]{6}$/i.test(String(c).trim()) ? String(c).trim() : fallback);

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
      ? Hark.gradient({ from: Hark.rgba(safeHex(s.bgColor, "#0f0f14"), s.bgOpacity), to: Hark.rgba(safeHex(s.bgColor2, "#9147ff"), s.bgOpacity),
        angle: Number(s.bgAngle) || 0, anim: s.bgAnim, speed: s.bgSpeed, shine: s.bgOpacity / 100 })
      : Hark.rgba(s.bgColor, s.bgOpacity));
    Hark.radius(s); // --radius et --radius-box (coin par coin)
    root.setProperty("--text-offset", (Number(s.textOffset) || 0) + "px");
    Hark.look(s, "400;800");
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
    if (ignore(a, S)) return;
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

    textEl.innerHTML = renderTemplate(S[a.type + "Text"] || "{name}", a);
    messageEl.textContent = S.showMessage ? messageOf(a) : "";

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

  function start(options = {}) {
    if (options.ignore) ignore = options.ignore;
    if (options.message) messageOf = options.message;
    if (new URLSearchParams(location.search).get("preview") === "1") {
      // Aperçu du panel : réglages et alertes de test envoyés par la page de réglages.
      Hark.fromPanel("settings", (m) => applySettings(m.settings));
      Hark.fromPanel("alert", (m) => enqueue(m.alert));
    } else {
      Hark.on("settings", applySettings);
      Hark.on("alert", enqueue);
    }
  }

  window.HarkAlerts = Object.freeze({ start });
})();
