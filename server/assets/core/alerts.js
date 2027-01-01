// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Overlay d'alertes animées, commun aux plugins « Alertes » et « Tipeee » (et à ceux qui veulent le même) : une file
// d'attente, une image ou une vidéo, un son et un texte par type d'alerte. La page contient #alert, #media, #text et
// #message, charge /core/alerts.css et /core/client.js, puis appelle :
//   HarkAlerts.start({ ignore: (alerte, réglages) => booléen, message: (alerte) => texte,
//     variant: (alerte, réglages) => "tier2" });   (tous facultatifs)
// Réglages utilisés : <type>Enabled, <type>Text, <type>Image, <type>Sound (panel : /core/alerts-panel.js).
// variant : autres réglages pour cette alerte (<variante>Text, <variante>Image, <variante>Sound, <variante>Duration) ; ceux
// qui sont vides (ou une durée à 0) reprennent ceux du type.
// Événements du plugin : « alert », et « skip » (passer l'alerte en cours). alert.speak = { text, voice, rate, volume, max } :
// texte lu à voix haute, en « max » ms au plus ; l'alerte reste affichée jusqu'à la fin de la lecture.
// Page chargée (ou rechargée par OBS) pendant une alerte : GET /en-cours du plugin, facultatif, donne { id, alert, elapsed,
// left } et l'alerte reprend où elle en est ; « alert » porte alors le même identifiant (playId).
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
  let variant = () => "";
  const pick = (a, key) => { const v = variant(a, S); return (v && S[v + key]) || S[a.type + key] || ""; };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let skipNow = null; // passe l'alerte en cours
  let audio = null;

  // Lecture à voix haute : les voix installées dans Windows, par le navigateur (donc aussi dans OBS).
  const synth = window.speechSynthesis;
  try { synth?.getVoices(); } catch {} // les voix se chargent au premier appel
  let spoken = null; // gardé tant qu'il parle (sinon le navigateur peut oublier de dire que c'est fini)
  function speak(sp) {
    if (!sp?.text || !synth) return Promise.resolve();
    return new Promise((done) => {
      try {
        const u = spoken = new SpeechSynthesisUtterance(sp.text);
        const voices = synth.getVoices();
        const voice = voices.find((v) => v.name === sp.voice) || voices.find((v) => v.localService && /^fr/i.test(v.lang)) || voices.find((v) => /^fr/i.test(v.lang));
        if (voice) u.voice = voice;
        u.lang = voice?.lang || "fr-FR";
        u.rate = Math.min(2, Math.max(0.5, Number(sp.rate) || 1));
        u.volume = Hark.muted ? 0 : Math.min(1, Math.max(0, Number(sp.volume) / 100 || 0));
        u.onend = u.onerror = done;
        synth.speak(u);
      } catch { done(); }
    });
  }
  function silence() {
    try { if (spoken) synth.cancel(); } catch {}
    spoken = null;
    if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); audio = null; }
  }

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

  let lastId = ""; // dernière alerte reçue : pas deux fois la même, par l'événement et par /en-cours
  function enqueue(a) {
    if (!S || !S[a.type + "Enabled"]) return;
    if (a.playId) { if (a.playId === lastId) return; lastId = a.playId; }
    if (ignore(a, S)) return;
    queue.push(a);
    if (!playing) playNext();
  }

  // Image (ou vidéo), texte et message d'une alerte. L'image n'est recréée que si elle change (pas de clignotement
  // quand une alerte gardée à l'écran est redessinée à chaque réglage).
  function render(a) {
    const image = pick(a, "Image");
    if (mediaEl.dataset.src !== image || (image && !mediaEl.firstChild)) {
      mediaEl.innerHTML = "";
      mediaEl.dataset.src = image;
      if (image) {
        const m = document.createElement(isVideo(image) ? "video" : "img");
        m.src = image;
        if (m.tagName === "VIDEO") { m.autoplay = true; m.muted = true; m.loop = true; m.playsInline = true; }
        mediaEl.appendChild(m);
      }
    }
    textEl.innerHTML = renderTemplate(pick(a, "Text") || "{name}", a);
    messageEl.textContent = S.showMessage ? messageOf(a) : "";
  }

  // Durée à l'écran d'une alerte, en ms (sans l'animation de sortie).
  const lengthOf = (a) => Math.max(1, Number(pick(a, "Duration")) || Number(S.duration) || 6) * 1000;

  // Alerte en cours au chargement de la page : la fin de son affichage, le son repris en route. La voix ne peut pas être
  // reprise : le texte est relu s'il n'avait sûrement pas été dit en entier (environ 65 ms par caractère).
  async function resume() {
    let r;
    try { r = await Hark.api("en-cours"); } catch { return; }
    if (!r?.alert || playing || held) return;
    const from = Math.max(0, Number(r.elapsed) || 0);
    const a = { ...r.alert, playId: r.id, from };
    if (a.speak) {
      const said = from >= 1000 + String(a.speak.text || "").length * 65 / (Number(a.speak.rate) || 1);
      const max = (Number(r.left) || 0) - 2250; // 1 s avant la voix, 1,25 s de sortie
      a.speak = said || max < 1500 ? null : { ...a.speak, max };
    }
    if (a.speak || lengthOf(a) - from >= 500) enqueue(a);
  }

  // Aperçu du panel : alerte gardée à l'écran (levier « Garder l'alerte affichée »), redessinée à chaque réglage.
  let held = null;
  function showHeld() {
    if (!held || !S) return;
    render(held);
    alertEl.hidden = false;
    const cls = `alert in ${S.animation || "zoom"}`;
    if (alertEl.className !== cls) alertEl.className = cls;
  }
  function hold(a) {
    held = a || null;
    queue.length = 0;
    if (held) return showHeld();
    if (playing) return; // l'alerte en cours se termine normalement
    alertEl.hidden = true;
    alertEl.className = "alert";
    mediaEl.innerHTML = "";
    delete mediaEl.dataset.src;
  }

  async function playNext() {
    const a = queue.shift();
    if (!a) { playing = false; return; }
    playing = true;

    const sound = pick(a, "Sound");
    delete mediaEl.dataset.src;
    render(a);

    if (sound) {
      try { audio = Hark.sound(sound, S.volume, a.from); } catch {}
    }

    const anim = S.animation || "zoom";
    alertEl.hidden = false;
    alertEl.style.animation = a.from ? "none" : ""; // reprise : déjà entrée
    alertEl.className = `alert in ${anim}`;
    const skipped = new Promise((r) => { skipNow = () => r(true); });
    const talk = a.speak ? sleep(1000).then(() => (skipNow ? Promise.race([speak(a.speak), sleep(Number(a.speak.max) || 20000)]) : null)) : null;
    const cut = await Promise.race([skipped, Promise.all([sleep(Math.max(0, lengthOf(a) - (a.from || 0))), talk])]);
    skipNow = null;
    if (cut === true) silence(); // passée : le son et la voix s'arrêtent aussi
    else if (a.speak) { try { synth?.cancel(); } catch {} }
    alertEl.style.animation = "";
    if (held) { playing = false; return showHeld(); } // levier mis entre-temps : l'alerte gardée prend la place
    alertEl.className = `alert out ${anim}`;
    await sleep(600);
    if (held) { playing = false; return showHeld(); }
    alertEl.hidden = true;
    alertEl.className = "alert";
    mediaEl.innerHTML = "";
    delete mediaEl.dataset.src;
    await sleep(500); // petite pause entre deux alertes
    playNext();
  }

  function start(options = {}) {
    if (options.ignore) ignore = options.ignore;
    if (options.message) messageOf = options.message;
    if (options.variant) variant = options.variant;
    if (new URLSearchParams(location.search).get("preview") === "1") {
      // Aperçu du panel : réglages et alertes de test envoyés par la page de réglages.
      Hark.fromPanel("settings", (m) => { applySettings(m.settings); showHeld(); });
      Hark.fromPanel("alert", (m) => enqueue(m.alert));
      Hark.fromPanel("hold", (m) => hold(m.alert));
    } else {
      // Éditeur de la scène Hark! : une alerte d'exemple gardée à l'écran, sans son ni vraies alertes.
      if (Hark.example) {
        Hark.on("settings", (s) => { applySettings(s); showHeld(); });
        return Hark.api("sample?type=" + (options.example || "")).then((a) => a && hold(a)).catch(() => {});
      }
      let ready = false;
      Hark.on("settings", (s) => { applySettings(s); if (!ready) { ready = true; resume(); } });
      Hark.on("alert", enqueue);
      Hark.on("skip", () => skipNow?.());
    }
  }

  window.HarkAlerts = Object.freeze({ start });
})();
