// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Chillhop · Titre en cours : pochette, titre, artiste et progression du morceau joué par le lecteur.
// Options d'URL : ?style=vinyle (carte, neon, pilule, vinyle, minimal), ?label=Musique (?label= le masque),
// ?cover=0 sans pochette, ?preview=1 (aperçu du panel : exemple si rien ne joue, toujours visible).
(function () {
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.get("preview") === "1";
  const STYLES = ["carte", "neon", "pilule", "vinyle", "minimal"];
  const STYLE_OVERRIDE = params.get("style");
  const LABEL_OVERRIDE = params.has("label") ? params.get("label") : null;
  const NO_COVER = params.get("cover") === "0";
  const DEMO = {
    station: { id: 0, name: "Chillhop Radio" },
    playing: true,
    track: { id: "demo", title: "Morceau d'exemple", artists: "Artiste Chillhop", image: "", duration: 180, startTime: Date.now() - 62000, endTime: Date.now() + 118000 },
  };

  const $ = (id) => document.getElementById(id);
  const np = $("np");
  const root = document.documentElement.style;
  const body = document.body;
  if (PREVIEW) document.documentElement.classList.add("preview-bg");

  let S = null;
  let state = null;
  let skew = 0;
  let shownKey = null;
  let changedAt = 0;

  const serverNow = () => Date.now() + skew;
  const view = () => (state && state.track ? state : PREVIEW ? { ...DEMO, station: state?.station || DEMO.station } : state);

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    const n = m ? parseInt(m[1], 16) : 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const px = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d) + "px";
  const fmt = (s) => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

  function applyStyle() {
    const style = STYLES.includes(STYLE_OVERRIDE) ? STYLE_OVERRIDE : STYLES.includes(S.style) ? S.style : "carte";
    const [r, g, b] = hexToRgb(S.cardColor);
    const [ar, ag, ab] = hexToRgb(S.accentColor);
    root.setProperty("--font", `"${S.fontFamily}", "Segoe UI", Roboto, Arial, sans-serif`);
    Hark.paint(S, "accentColor", "accent"); // --accent (contours, halos) et --accent-bg (barres)
    root.setProperty("--accent-soft", `rgba(${ar}, ${ag}, ${ab}, 0.26)`);
    Hark.paint(S, "cardColor", "card", S.cardOpacity); // fond uni ou en dégradé (--card-bg)
    Hark.radius({ ...S, radius: Number.isFinite(Number(S.radius)) ? S.radius : 16 }); // --radius et --radius-box
    // Couleurs de texte unies ou en dégradé (Hark.fill).
    Hark.fill(S, "labelColor", "label-color");
    root.setProperty("--label-size", px(S.labelSize, 13));
    Hark.fill(S, "titleColor", "title-color");
    root.setProperty("--title-size", px(S.titleSize, 26));
    Hark.fill(S, "artistColor", "artist-color");
    root.setProperty("--artist-size", px(S.artistSize, 17));
    root.setProperty("--justify", { center: "center", right: "flex-end" }[S.align] || "flex-start");

    body.className = [
      "style-" + style,
      "align-" + (["center", "right"].includes(S.align) ? S.align : "left"),
      S.cardWidth === "full" ? "full" : "",
      S.glow ? "glow" : "",
      S.animation ? "anim" : "",
      S.showCover && !NO_COVER ? "" : "no-cover",
      S.showProgress ? "" : "no-progress",
      S.showEq ? "" : "no-eq",
      S.showCredit && String(S.creditText || "").trim() ? "" : "no-credit",
      (LABEL_OVERRIDE ?? (S.showLabel ? S.label : "")) ? "" : "no-label",
      view() && !view().playing ? "paused" : "",
    ].filter(Boolean).join(" ");

    $("custom-css").textContent = S.customCss || "";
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
  }

  // Titre trop long : défilement aller-retour, ou « … ».
  function fit(box) {
    const span = box.firstElementChild;
    box.classList.remove("scroll", "cut");
    box.style.removeProperty("--scroll-by");
    const over = span.scrollWidth - box.clientWidth;
    if (over <= 2) return;
    if (S.marquee) {
      box.style.setProperty("--scroll-by", -over + "px");
      box.style.setProperty("--scroll-time", Math.max(6, over / 25 + 5) + "s");
      box.classList.add("scroll");
    } else box.classList.add("cut");
  }

  function render() {
    if (!S) return;
    applyStyle();
    const v = view();
    const t = v && v.track;
    const key = t ? t.id + "@" + t.startTime : null;

    if (key !== shownKey) {
      shownKey = key;
      changedAt = Date.now();
      if (t) {
        $("title").textContent = t.title;
        $("artist").textContent = t.artists;
        const img = $("cover");
        if (t.image) img.src = t.image; else img.removeAttribute("src");
        np.classList.remove("change");
        void np.offsetWidth; // relance l'animation
        np.classList.add("change");
      }
    }
    const label = LABEL_OVERRIDE ?? (S.showLabel ? S.label : "");
    $("label").textContent = S.showStation && v && v.station ? (label ? label + " · " : "") + v.station.name : label;
    $("credit").textContent = S.showCredit ? S.creditText : "";
    requestAnimationFrame(() => { fit(np.querySelector(".np-title")); fit(np.querySelector(".np-artist")); fit(np.querySelector(".np-credit")); });
    tick();
  }

  function visible() {
    const v = view();
    if (!v || !v.track) return false;
    if (PREVIEW) return true;
    if (!v.playing && S.hideWhenPaused) return false;
    if (S.display === "changement" && Date.now() - changedAt > Math.max(3, Number(S.popSeconds) || 12) * 1000) return false;
    return true;
  }

  function tick() {
    if (!S) return;
    const v = view();
    const t = v && v.track;
    np.classList.toggle("hidden", !visible());
    if (!t) return;
    const total = (t.endTime - t.startTime) / 1000 || t.duration || 1;
    const elapsed = Math.min(total, Math.max(0, (serverNow() - t.startTime) / 1000));
    $("bar").style.width = (elapsed / total) * 100 + "%";
    $("time").textContent = S.showTime ? fmt(elapsed) + " / " + fmt(total) : "";
  }

  function receive(s) {
    if (!s) return;
    if (Number.isFinite(s.serverNow)) skew = s.serverNow - Date.now();
    state = s;
    render();
  }

  if (PREVIEW) {
    window.addEventListener("message", (e) => {
      if (e.source === window.parent && e.origin === location.origin && e.data && e.data.type === "settings") { S = e.data.settings; render(); }
    });
    Hark.settings().then((r) => { S = S || r.settings; render(); });
  } else {
    Hark.on("settings", (s) => { S = s; render(); });
  }
  Hark.on("now", receive);
  const refresh = () => Hark.api("now").then(receive).catch(() => {});
  refresh();
  setInterval(refresh, 30000);
  setInterval(tick, 500);
  window.addEventListener("resize", render);
})();
