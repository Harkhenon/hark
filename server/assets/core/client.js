// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Outil commun pour les pages des plugins (overlays, onglets du panel).
// Dans une page de plugin : <script src="/core/client.js"></script>, puis l'objet « Hark » :
//   Hark.settings()            -> { settings, defaults }
//   Hark.saveSettings({...})   -> réglages enregistrés (seules les clés données changent)
//   Hark.on("settings", fn)    -> appelé à chaque changement de réglage (et au chargement)
//                                 Page ouverte avec ?v=<version> : réglages de cette version (Principale + ses différences) ;
//                                 sans ?v= dans OBS : version de la scène en cours, si le plugin suit la scène
//   Hark.versions()            -> { versions, shared, sources } (versions d'affichage du plugin)
//   Hark.versionAction({...})  -> créer / renommer / supprimer / enregistrer une version (pages de réglages)
//   Hark.on("mon-event", fn)   -> événements envoyés par le code du plugin (hark.broadcast)
//   Hark.api("chemin", data?)  -> appelle hark.http.get / hark.http.post du plugin
//   Hark.media.list(), Hark.media.upload(fichier)   (plugins avec l'autorisation « media »)
// Pour un overlay :
//   Hark.overlay(fn)           -> fn(réglages) au chargement, à chaque modification, et pendant les essais dans le panel
//   Hark.look(s, "400;700")    -> police Google Fonts (fontFamily, googleFont ; graisses voulues) et CSS personnalisé
//                                 (customCss, dans <style id="custom-css">)
//   Hark.fill, Hark.paint, Hark.radius -> couleurs unies ou en dégradé (animé ou non), arrondis (variables CSS, voir plus bas)
//   Hark.gradient({ from, to, angle, anim, speed }) -> image CSS d'un dégradé, animé ou non (voir plus bas)
//   Hark.fromPanel(type, fn)   -> messages de la page de réglages qui affiche cet overlay en aperçu
//   Hark.onShown(fn, caché?)   -> fn() quand OBS se met à montrer l'overlay à l'antenne (sa scène passe au programme),
//                                 qu'il soit une source à lui seul ou dans une scène Hark! ; caché() quand il cesse
//   Hark.muted                 -> true : deuxième copie de l'overlay (scène verticale) ou éditeur, rien ne doit s'entendre
//   Hark.sound(url, volume, depuis) -> joue un son (volume 0-100) ; « depuis » (ms) : le reprend en route, ou ne joue rien
//                                 s'il est déjà fini (« ended » part quand même)
(() => {
  // Cartes qui se replient en douceur (voir /core/details.js), comme sur l'accueil et le panel.
  if (!window.__harkDetails && document.head) {
    const sc = document.createElement("script");
    sc.src = "/core/details.js";
    document.head.append(sc);
  }
  // Page muette (?muet=1 : aperçu de l'éditeur de la scène Hark!, version verticale affichée en plus de l'horizontale) :
  // aucun son ni vidéo sonore, quel que soit l'outil (Hark.muted).
  const muted = new URLSearchParams(location.search).get("muet") === "1";
  if (muted && typeof HTMLMediaElement === "function") {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { this.muted = true; return play.apply(this, arguments); };
  }

  // Pages de réglages (celles qui chargent /core/forms.css) : mode clair / sombre et thème de Hark!.
  // Les overlays affichés dans OBS n'en chargent jamais.
  if (document.querySelector('link[href*="/core/forms.css"]') && !document.querySelector('script[src*="/core/appearance.js"]')) {
    // Moitié d'écran (comme /core/appearance.js), posée tout de suite pour éviter un saut de mise en page.
    const avail = (window.screen && screen.availWidth) || 0;
    if (innerWidth < 900 || (avail > 0 && Math.max(outerWidth || 0, innerWidth) <= avail * 0.62)) document.documentElement.classList.add("half-screen");
    const script = document.createElement("script");
    script.src = "/core/appearance.js";
    document.head.append(script);
  }

  // Exemple (?exemple=1, éditeur de la scène Hark!) : un overlay vide tant qu'il ne se passe rien montre un faux contenu, avec
  // les vrais réglages et sans fond ajouté. Jamais dans OBS.
  const example = new URLSearchParams(location.search).get("exemple") === "1";

  const id = (location.pathname.match(/^\/plugins\/([a-z0-9-]+)\//) || [])[1] || "";
  const base = "/plugins/" + id;
  const handlers = {};
  let source = null;

  // Version d'affichage de cette page (?v=gaming) : ses réglages remplacent ceux de la Principale.
  const VERSION = (/^[a-z0-9][a-z0-9-]{0,39}$/.exec(new URLSearchParams(location.search).get("v") || "") || [""])[0];
  // Sans ?v= : la version de la scène d'OBS en cours, si le plugin « change de version selon la scène ». Seulement
  // pour une page ouverte seule (source OBS) : pas pour les pages de réglages ni leurs aperçus (dans un cadre).
  const SETTINGS_PAGE = !!document.querySelector('link[href*="/core/forms.css"]');
  // hark-scene=1 : page placée dans une scène Hark! (plusieurs overlays dans une seule source OBS) : elle suit aussi la scène.
  const IN_HARK_SCENE = new URLSearchParams(location.search).get("hark-scene") === "1";
  const FOLLOW = !VERSION && !SETTINGS_PAGE && (window.top === window || IN_HARK_SCENE);
  // Aperçu d'une page de réglages (?preview=1 ou ?demo=1, dans un cadre) : ce qui dépasse du cadre se fait défiler.
  // Jamais dans OBS (pas de cadre, pas de paramètre d'aperçu).
  const PREVIEW_PARAMS = new URLSearchParams(location.search);
  if (window.top !== window && (PREVIEW_PARAMS.get("preview") === "1" || PREVIEW_PARAMS.get("demo") === "1")) {
    const scroll = document.createElement("style");
    scroll.textContent = "html, body { overflow: auto !important; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.35) transparent; }";
    document.head.append(scroll);
  }
  let lastBase = null;
  let lastVersions = null; // { versions: { id: différences }, auto }
  const chosen = () => VERSION || (FOLLOW && lastVersions?.auto) || "";
  const merged = () => {
    const o = chosen() && lastVersions?.versions?.[chosen()];
    return o ? { ...lastBase, ...o } : lastBase;
  };
  const versioned = () => !!(VERSION || FOLLOW);

  async function check(res) {
    if (!res.ok) throw new Error((await res.text()) || "Erreur " + res.status);
    const type = res.headers.get("content-type") || "";
    return type.includes("json") ? res.json() : res.text();
  }

  let firstBuild = null; // empreinte des fichiers à l'ouverture de la page
  let port = null; // connexion partagée par toutes les pages du plugin (voir /core/events-worker.js)

  const dispatch = (event, raw) => {
    let data = null;
    try { data = JSON.parse(raw); } catch {}
    // Réglages : ceux de la version de la page (le serveur envoie les versions avant les réglages).
    if (event === "versions") {
      lastVersions = data && typeof data === "object" ? data : {};
      // Hark! ou le plugin a changé (mise à jour) pendant que la page était ouverte : on la recharge.
      if (typeof lastVersions.build === "string") {
        if (firstBuild === null) firstBuild = lastVersions.build;
        else if (lastVersions.build !== firstBuild) return location.reload();
      }
      if (versioned() && lastBase) (handlers.settings || []).forEach((h) => h(merged()));
      return (handlers.versions || []).forEach((h) => h(data));
    }
    if (event === "settings") {
      lastBase = data;
      if (versioned() && lastVersions === null) return; // attendre les versions
      return (handlers.settings || []).forEach((h) => h(merged()));
    }
    (handlers[event] || []).forEach((h) => h(data));
  };

  // Connexion directe : navigateurs sans SharedWorker, ou si le relais n'a pas pu démarrer.
  function connectDirect() {
    port = null;
    source = new EventSource(base + "/events");
    source.onmessage = () => {};
    for (const event of Object.keys(handlers)) source.addEventListener(event, (e) => dispatch(event, e.data));
  }

  function connect() {
    if (source || port) return;
    if (typeof SharedWorker === "function" && id) {
      try {
        const worker = new SharedWorker("/core/events-worker.js?base=" + encodeURIComponent(base), { name: "hark-events:" + base });
        port = worker.port;
        // Relais muet (navigateur qui bloque le réseau des workers…) : connexion directe après 5 s.
        const fallback = setTimeout(() => { if (port) { port.postMessage({ type: "bye" }); connectDirect(); } }, 5000);
        port.onmessage = (m) => {
          if (m.data.event === "hark:ready") return clearTimeout(fallback);
          if (port) dispatch(m.data.event, m.data.data);
        };
        worker.onerror = () => { clearTimeout(fallback); if (port) connectDirect(); };
        port.start();
        addEventListener("pagehide", () => port && port.postMessage({ type: "bye" }));
        addEventListener("pageshow", (e) => { if (e.persisted && port) for (const ev of Object.keys(handlers)) port.postMessage({ type: "listen", event: ev }); });
        return;
      } catch {
        port = null;
      }
    }
    connectDirect();
  }

  // Couleur de texte unie ou en dégradé (réglage color avec gradient: true). Pose sur el (la page par défaut) :
  // --nom (1re couleur, toujours), et en dégradé --nom-ink: transparent, --nom-fill (le dégradé),
  // --nom-shadow: none et --nom-drop (ombre qui remplace text-shadow, invisible sous un dégradé).
  // CSS du texte : color: var(--nom-ink, var(--nom)); background-image: var(--nom-fill, none);
  //   -webkit-background-clip: text; background-clip: text;  (+ text-shadow: var(--nom-shadow); filter: var(--nom-drop, none))
  // L'élément reçoit aussi la classe fill-<nom> pendant un dégradé, pour les ombres propres à un style.
  const HEX = /^#[0-9a-f]{6}$/i;

  // Dans un texte en dégradé, les emoji deviendraient des silhouettes : dès qu'un dégradé est utilisé,
  // chaque emoji de la page est placé dans un <span class="hark-emoji"> qui garde ses vraies couleurs.
  const EMOJI = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\p{Regional_Indicator}|\u200D\p{Extended_Pictographic})*/gu;
  let emojiWatch = null;
  function wrapEmoji(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const p = node.parentElement;
      if (!p || p.closest(".hark-emoji, script, style, textarea, input")) return;
      if (node.data.search(EMOJI) < 0) return; // search() ne dépend pas de lastIndex (test() avec /g, si)
      const frag = document.createDocumentFragment();
      let at = 0;
      for (const m of node.data.matchAll(EMOJI)) {
        if (m.index > at) frag.append(node.data.slice(at, m.index));
        const span = document.createElement("span");
        span.className = "hark-emoji";
        span.textContent = m[0];
        frag.append(span);
        at = m.index + m[0].length;
      }
      if (!at) return; // rien à envelopper : ne pas remplacer le texte (sinon l'observateur repasserait sans fin)
      if (at < node.data.length) frag.append(node.data.slice(at));
      node.replaceWith(frag);
    } else if (node.nodeType === Node.ELEMENT_NODE && !node.matches(".hark-emoji, script, style, textarea")) {
      [...node.childNodes].forEach(wrapEmoji);
    }
  }
  function watchEmoji() {
    if (emojiWatch || !document.body) return;
    const style = document.createElement("style");
    style.textContent = ".hark-emoji { color: #fff !important; -webkit-text-fill-color: currentColor !important; background: none !important; text-shadow: none !important; filter: none !important; }";
    document.head.append(style);
    wrapEmoji(document.body);
    emojiWatch = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") wrapEmoji(m.target);
        else m.addedNodes.forEach(wrapEmoji);
      }
    });
    emojiWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // Dégradé animé : <base>Anim ("none" | "flow" défilement | "shine" reflet | "spin" rotation) et <base>Speed
  // (secondes par tour, 1 à 20), réglés dans la même fenêtre que le dégradé. L'animation passe par une variable CSS
  // animée sur la page (--hark-flow-4…), partagée par tous les dégradés de même animation et de même vitesse.
  const ANIMS = ["flow", "shine", "spin"];
  const clocks = new Map(); // "flow-4" -> animation CSS
  let clockStyle = null;
  function clock(anim, speed) {
    const sec = Math.min(20, Math.max(1, Math.round((Number(speed) || 4) * 2) / 2));
    const id = anim + "-" + String(sec).replace(".", "_");
    const name = "--hark-" + id;
    if (clocks.has(id)) return name;
    const deg = anim === "spin";
    try { CSS.registerProperty({ name, syntax: deg ? "<angle>" : "<percentage>", inherits: true, initialValue: deg ? "0deg" : "0%" }); } catch { /* déjà enregistrée */ }
    // Reflet : passe en 60 % du tour, puis une pause avant le suivant.
    const frames = anim === "shine" ? `0% { ${name}: -30%; } 60%, 100% { ${name}: 130%; }`
      : deg ? `from { ${name}: 0deg; } to { ${name}: 360deg; }` : `from { ${name}: 0%; } to { ${name}: 100%; }`;
    clocks.set(id, { frames: `@keyframes hark-${id} { ${frames} }`, run: `hark-${id} ${sec}s ${anim === "shine" ? "ease-in-out" : "linear"} infinite` });
    if (!clockStyle) { clockStyle = document.createElement("style"); clockStyle.id = "hark-gradient-clocks"; (document.head || document.documentElement).append(clockStyle); }
    const all = [...clocks.values()];
    clockStyle.textContent = all.map((c) => c.frames).join("\n") + `\nhtml { animation: ${all.map((c) => c.run).join(", ")}; }`;
    return name;
  }
  // Image CSS d'un dégradé de from vers to (couleurs CSS), dans la direction angle (degrés), animé ou non.
  // shine : opacité du reflet (0 à 1, suit celle du fond).
  function gradient({ from, to, angle = 90, anim = "none", speed = 4, shine = 1 }) {
    const a = Number.isFinite(Number(angle)) ? Math.round(Number(angle)) % 361 : 90;
    if (!ANIMS.includes(anim) || typeof CSS === "undefined" || !CSS.registerProperty) return `linear-gradient(${a}deg, ${from}, ${to})`;
    const t = `var(${clock(anim, speed)})`;
    if (anim === "spin") return `linear-gradient(calc(${a}deg + ${t}), ${from}, ${to})`;
    if (anim === "flow") return `repeating-linear-gradient(${a}deg, ${from} ${t}, ${to} calc(${t} + 50%), ${from} calc(${t} + 100%))`;
    const glow = `rgba(255, 255, 255, ${(0.75 * Math.min(1, Math.max(0, shine))).toFixed(2)})`;
    return `linear-gradient(110deg, transparent calc(${t} - 14%), ${glow} ${t}, transparent calc(${t} + 14%)), linear-gradient(${a}deg, ${from}, ${to})`;
  }
  // Réglages d'animation d'un dégradé (base : la clé de la couleur, ou celle du mode sans « Mode »).
  const animOf = (s, base) => ({ anim: s[base + "Anim"], speed: s[base + "Speed"] });

  function fill(settings, key, name, el = document.documentElement) {
    const s = settings || {};
    const st = el.style;
    const first = String(s[key] ?? "");
    st.setProperty("--" + name, first);
    if (s[key + "Mode"] === "gradient" && HEX.test(first)) {
      const second = HEX.test(String(s[key + "2"])) ? s[key + "2"] : first;
      st.setProperty("--" + name + "-ink", "transparent");
      st.setProperty("--" + name + "-fill", gradient({ from: first, to: second, angle: s[key + "Angle"], ...animOf(s, key) }));
      st.setProperty("--" + name + "-shadow", "none");
      st.setProperty("--" + name + "-drop", "drop-shadow(0 2px 3px rgba(0, 0, 0, 0.8))");
      el.classList.add("fill-" + name);
      if (document.body) watchEmoji();
      else addEventListener("DOMContentLoaded", watchEmoji, { once: true });
    } else {
      for (const p of ["-ink", "-fill", "-shadow", "-drop"]) st.removeProperty("--" + name + p);
      el.classList.remove("fill-" + name);
    }
  }

  // Couleur de fond (ou d'accent) unie ou en dégradé, avec une opacité en % (100 par défaut). Pose sur el :
  // --nom (1re couleur, pour les contours, ombres et halos), --nom-bg (dégradé, ou la couleur) pour les fonds,
  // et la classe grad-<nom> pendant un dégradé. CSS : background: var(--nom-bg, var(--nom));
  function rgba(hex, opacity) {
    if (!HEX.test(String(hex))) return hex;
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${Math.min(100, Math.max(0, Number(opacity))) / 100})`;
  }
  function paint(settings, key, name, opacity = 100, el = document.documentElement) {
    const s = settings || {};
    const first = String(s[key] ?? "");
    const st = el.style;
    const op = Number.isFinite(Number(opacity)) ? Number(opacity) : 100;
    const c1 = rgba(first, op);
    st.setProperty("--" + name, c1);
    const isGradient = s[key + "Mode"] === "gradient" && HEX.test(first);
    if (isGradient) {
      const second = HEX.test(String(s[key + "2"])) ? s[key + "2"] : first;
      st.setProperty("--" + name + "-bg", gradient({ from: c1, to: rgba(second, op), angle: s[key + "Angle"], ...animOf(s, key), shine: op / 100 }));
    } else {
      st.setProperty("--" + name + "-bg", c1);
    }
    el.classList.toggle("grad-" + name, isGradient);
  }

  // Arrondi commun ou coin par coin (réglage <clé>Corners). Pose --nom (valeur commune, pour les calculs) et
  // --nom-box (les quatre coins, ou la valeur commune). CSS : border-radius: var(--nom-box, var(--nom));
  function radius(settings, key = "radius", name = "radius", el = document.documentElement) {
    const s = settings || {};
    const n = (v, d) => (Number.isFinite(Number(v)) && v !== "" && v !== null ? Math.max(0, Number(v)) : d);
    const common = n(s[key], 0);
    el.style.setProperty("--" + name, common + "px");
    const box = s[key + "Corners"] === true
      ? ["TL", "TR", "BR", "BL"].map((c) => n(s[key + c], common) + "px").join(" ")
      : common + "px";
    el.style.setProperty("--" + name + "-box", box);
  }

  // Police chargée depuis Google Fonts si demandé, et CSS personnalisé de l'utilisateur.
  function look(settings, weights) {
    const s = settings || {};
    const css = document.getElementById("custom-css");
    if (css) css.textContent = s.customCss || "";
    let link = document.getElementById("google-font");
    if (!s.googleFont || !s.fontFamily) return link?.remove();
    if (!link) {
      link = document.createElement("link");
      link.id = "google-font";
      link.rel = "stylesheet";
      document.head.append(link);
    }
    const href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(s.fontFamily).replace(/%20/g, "+") + `:wght@${weights}&display=swap`;
    if (link.href !== href) link.href = href;
  }

  // Aperçu : seule la page de réglages du même plugin, celle qui contient ce cadre, est écoutée.
  function fromPanel(type, fn) {
    addEventListener("message", (e) => {
      if (e.source === window.parent && e.origin === location.origin && e.data?.type === type) fn(e.data);
    });
  }

  const settings = () => fetch(base + "/settings" + (VERSION ? "?v=" + VERSION : FOLLOW ? "?v=auto" : ""), { cache: "no-store" }).then(check);

  function on(event, fn) {
    connect();
    const subscribe = (ev) => {
      if (handlers[ev]) return;
      handlers[ev] = [];
      if (port) port.postMessage({ type: "listen", event: ev });
      else source.addEventListener(ev, (e) => dispatch(ev, e.data));
    };
    if (event === "settings") subscribe("versions"); // avant les réglages : la version est connue à leur arrivée
    subscribe(event);
    handlers[event].push(fn);
  }

  // Overlay montré à l'antenne. Source OBS à lui seul : événement du navigateur d'OBS. Dans une scène Hark! : la page
  // de la scène (sur l'adresse de Hark!) le reçoit et le relaie à ses cadres.
  function onShown(fn, hidden = () => {}) {
    addEventListener("obsSourceActiveChanged", (e) => { if (e.detail?.active) fn(); else hidden(); });
    const core = location.protocol + "//localhost" + (location.port ? ":" + location.port : "");
    addEventListener("message", (e) => {
      if (e.source === window.parent && e.origin === core && e.data?.type === "hark:obs-active") { if (e.data.active) fn(); else hidden(); }
    });
  }

  function sound(url, volume, from = 0) {
    const a = new Audio(url);
    a.volume = Math.min(100, Math.max(0, Number(volume) || 0)) / 100;
    const play = () => a.play().catch(() => {}); // lecture bloquée (navigateur classique sans clic) : on ignore
    if (!(from > 0)) { play(); return a; }
    a.preload = "auto";
    a.addEventListener("loadedmetadata", () => {
      if (from / 1000 >= a.duration) return a.dispatchEvent(new Event("ended"));
      a.currentTime = from / 1000;
      play();
    }, { once: true });
    return a;
  }

  // Promesse : réglages appliqués une première fois (ou serveur injoignable).
  function overlay(apply) {
    on("settings", apply);
    fromPanel("settings", (m) => apply(m.settings));
    return settings().then((r) => apply(r.settings)).catch(() => {});
  }

  window.Hark = Object.freeze({
    id,
    muted,
    base,
    example,
    fill,
    paint,
    gradient,
    radius,
    rgba,
    look,
    overlay,
    fromPanel,
    onShown,
    sound,
    on,
    version: VERSION || null,
    settings,
    saveSettings: (partial) =>
      fetch(base + "/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(partial) }).then(check),
    versions: () => fetch(base + "/versions", { cache: "no-store" }).then(check),
    // Plugins dont celui-ci se sert (« dependencies » de plugin.json) et leur état ; Hark.on("dependencies", fn) pour suivre.
    dependencies: () => fetch(base + "/dependencies", { cache: "no-store" }).then(check),
    versionAction: (body) =>
      fetch(base + "/versions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(check),
    api(route, data) {
      const url = base + "/api/" + String(route).replace(/^\/+/, "");
      if (data === undefined) return fetch(url, { cache: "no-store" }).then(check);
      return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }).then(check);
    },
    media: Object.freeze({
      list: () => fetch(base + "/media", { cache: "no-store" }).then(check),
      upload: (file) =>
        fetch(base + "/media", {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name) },
          body: file,
        }).then(check),
    }),
  });
})();
