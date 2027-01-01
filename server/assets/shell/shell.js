// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Coquille commune à l'accueil et au panel : horloge, notifications, et quelques secrets
// (le « ! » du logo n'aime pas trop qu'on le chatouille).
(() => {
  const root = document.documentElement;

  // --- Notifications : HarkShell.toast("🏆", "Succès débloqué", "texte") ---
  // untilSeen : reste affichée tant que la personne n'est pas revenue sur la page.
  let box = null;
  function toast(icon, title, text, { untilSeen = false } = {}) {
    if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("role", "status"); document.body.append(box); }
    const t = document.createElement("div");
    t.className = "toast";
    const i = document.createElement("span"); i.className = "toast-ico"; HarkDom.setIcon(i, icon);
    const body = document.createElement("div");
    const b = document.createElement("b"); b.textContent = title;
    body.append(b, text);
    t.append(i, body);
    box.append(t);
    const leave = () => { t.classList.remove("wait"); setTimeout(() => t.remove(), 3600); };
    if (!untilSeen || document.hasFocus()) leave();
    else {
      t.classList.add("wait");
      const seen = new AbortController();
      for (const type of ["focus", "pointermove"]) addEventListener(type, () => { seen.abort(); leave(); }, { signal: seen.signal });
    }
    return t;
  }

  // --- Horloge de la barre du haut ---
  const clock = document.getElementById("clock");
  if (clock) {
    const tick = () => { clock.textContent = new Date().toLocaleTimeString("fr-FR"); };
    tick();
    setInterval(tick, 1000);
  }

  // --- État du live, de Twitch et d'OBS dans la barre du haut (rien n'est demandé quand la page est cachée) ---
  const states = document.getElementById("top-states");
  if (states) {
    let live = null; // { ms, at } pendant un live : la durée avance ici chaque seconde
    const OBS_STATE = { connected: "OBS", connecting: "OBS : connexion…", password: "OBS : mot de passe", "auth-failed": "OBS : mot de passe refusé", unsupported: "OBS trop ancien", off: "OBS désactivé" };
    const item = (cls, text, href, title) => {
      const a = document.createElement("a");
      a.className = "top-state " + cls; a.href = href; a.title = title; a.textContent = text;
      return a;
    };
    const clockText = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), p = (n) => String(n).padStart(2, "0"); return Math.floor(s / 3600) + ":" + p(Math.floor(s / 60) % 60) + ":" + p(s % 60); };
    const liveText = () => "En live" + (live.ms == null ? "" : " " + clockText(live.ms + Date.now() - live.at)); // null : durée inconnue
    const show = async () => {
      if (document.hidden) return;
      let s;
      try {
        const r = await fetch("/api/stats", { cache: "no-store" });
        if (!r.ok) throw new Error();
        s = await r.json();
      } catch {
        live = null;
        return states.replaceChildren(item("", "Hark! ne répond pas", "/", "Relance Hark! (ou OBS) si rien ne bouge"));
      }
      const t = s.twitch || {}, o = s.obs || {};
      live = o.stream && o.stream.active ? { ms: o.stream.duration, at: Date.now() } : null;
      const rt = t.eventSub === "connecté";
      states.replaceChildren(
        ...(live ? [item("on-air", liveText(), "/#dashboard", "Durée du live")] : []),
        t.connected ? item(rt && !t.refused ? "ok" : "", "Twitch", "/#connexions", "Compte : " + t.login + " · temps réel : " + t.eventSub + (t.refused ? " · " + t.refused + " type(s) d'événements non reçus" : ""))
          : item("", "Twitch non connecté", "/#connexions", "Connecter le compte Twitch"),
        item(o.state === "connected" ? "ok" : o.state === "off" ? "off" : "", OBS_STATE[o.state] || "OBS fermé", "/#connexions", o.state === "connected" ? "Scène en cours : " + (o.scene || "?") : "Connexion à OBS"),
      );
    };
    show();
    setInterval(show, 10000);
    setInterval(() => { const e = live && states.querySelector(".on-air"); if (e) e.textContent = liveText(); }, 1000);
    document.addEventListener("visibilitychange", show);
  }

  // --- Version dans la barre du haut du panel : à jour, ou nouvelle version sortie (sur l'accueil : assets/home/backup.js) ---
  const versionChip = document.getElementById("hero-version");
  if (versionChip && !document.getElementById("update-state")) HarkDom.get("/api/update").then((u) => {
    if (u.available && u.latest) { versionChip.classList.add("new"); versionChip.lastChild.textContent = `Hark! v${u.current} · ${u.latest.version} disponible`; }
    else if (u.enabled && u.configured && !u.error && u.checkedAt) versionChip.classList.add("ok");
  }).catch(() => {});

  // --- Le « ! » du logo : un clic le fait sauter, plusieurs clics rapides font un combo ---
  let combo = 0, comboTimer = null;
  const COMBOS = { 5: ["🔥", "Combo ×5", "Le « ! » commence à avoir le tournis."], 10: ["⚡", "Combo ×10", "Doigts de speedrunner détectés."],
    25: ["👑", "Combo ×25", "Légende du clic. Le « ! » demande une pause."] };
  document.addEventListener("click", (e) => {
    const bang = e.target.closest(".logo span, .brand span");
    if (!bang) return;
    e.preventDefault();
    bang.classList.remove("jump");
    void bang.offsetWidth; // relance l'animation
    bang.classList.add("jump");
    combo++;
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => { combo = 0; }, 900);
    if (COMBOS[combo]) toast(...COMBOS[combo]);
  });
  document.addEventListener("animationend", (e) => { if (e.animationName === "jump") e.target.classList.remove("jump"); });

  // --- Code Konami : mode turbo pendant 10 secondes ---
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
  let pos = 0;
  document.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    pos = e.key.toLowerCase() === KONAMI[pos].toLowerCase() ? pos + 1 : (e.key === KONAMI[0] ? 1 : 0);
    if (pos < KONAMI.length) return;
    pos = 0;
    root.classList.add("hark-turbo");
    toast("🎮", "Mode turbo", "↑↑↓↓←→←→BA : tu connais tes classiques.");
    setTimeout(() => root.classList.remove("hark-turbo"), 10000);
  });

  // --- Menu principal réduit aux icônes : bouton en haut du menu, choix retenu (accueil et panel) ---
  const side = document.querySelector(".sidebar .side-brand");
  if (side) {
    const root = document.documentElement;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "side-toggle";
    const sync = () => {
      const mini = root.classList.contains("side-mini");
      btn.textContent = mini ? "»" : "«";
      btn.title = mini ? "Agrandir le menu" : "Réduire le menu aux icônes";
      btn.setAttribute("aria-label", btn.title);
      btn.setAttribute("aria-expanded", String(!mini));
    };
    btn.addEventListener("click", () => {
      const mini = root.classList.toggle("side-mini");
      try { localStorage.setItem("hark-side", mini ? "mini" : "full"); } catch {}
      sync();
      window.dispatchEvent(new Event("resize")); // aperçus et cadres : nouvelle largeur
    });
    sync();
    side.append(btn);
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["class"] }); // réduit d'office sur une demi-largeur d'écran
    // Menu réduit : le nom de chaque entrée en bulle d'aide (entrées ajoutées en direct comprises).
    document.querySelector(".sidebar").addEventListener("mouseover", (e) => {
      const item = e.target.closest(".nav-item, .tab");
      if (!item || item.title) return;
      const text = (item.querySelector(".nav-text") || item).textContent.trim();
      if (text) item.title = text;
    });
  }

  // --- Bouton « Raccourcis » (montré par certains thèmes) : ouvre la liste des outils épinglés. Se referme au choix,
  // avec Échap, ou dès qu'on clique ou que le clavier passe ailleurs (réglages d'un outil compris : c'est un cadre) ---
  const more = document.querySelector(".side-more");
  if (more) {
    const group = more.parentElement;
    const open = (on) => more.setAttribute("aria-expanded", String(on));
    const isOpen = () => more.getAttribute("aria-expanded") === "true";
    more.addEventListener("click", () => open(!isOpen()));
    group.addEventListener("click", (e) => { if (e.target.closest("#side-plugin-tabs :is(a, button)")) open(false); });
    document.addEventListener("pointerdown", (e) => { if (!group.contains(e.target)) open(false); });
    document.addEventListener("focusin", (e) => { if (!group.contains(e.target)) open(false); });
    window.addEventListener("blur", () => { if (document.activeElement?.tagName === "IFRAME") open(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !isOpen()) return;
      open(false);
      more.focus();
    });
  }

  // --- Outils épinglés dans le menu (accueil et panel, même origine : même choix) ---
  // Tant que l'utilisateur n'a rien choisi, les premiers outils actifs de cette liste sont épinglés.
  const PIN_KEY = "hark-pins";
  const PIN_DEFAULT = ["alertes", "chat", "objectifs", "compteurs", "commandes", "badges-twitch"];
  const PIN_MAX_DEFAULT = 5;
  const isOn = (p) => p.status === "active" || p.status === "starting";
  function readPins() {
    try { const v = JSON.parse(localStorage.getItem(PIN_KEY)); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : null; } catch { return null; }
  }
  const pins = Object.freeze({
    // Identifiants des plugins épinglés, parmi list (résumés de /api/plugins).
    get(list) {
      const saved = readPins();
      const on = list.filter((p) => isOn(p) && p.panel && p.panel.length);
      if (saved) return new Set(saved.filter((id) => on.some((p) => p.id === id)));
      const ids = PIN_DEFAULT.filter((id) => on.some((p) => p.id === id));
      for (const p of on) if (!ids.includes(p.id)) ids.push(p.id);
      return new Set(ids.slice(0, PIN_MAX_DEFAULT));
    },
    toggle(id, list) {
      const cur = pins.get(list);
      if (cur.has(id)) cur.delete(id); else cur.add(id);
      try { localStorage.setItem(PIN_KEY, JSON.stringify([...cur])); } catch {}
      window.dispatchEvent(new Event("hark-pins"));
      return cur.has(id);
    },
  });
  // Choix fait dans un autre onglet (accueil ↔ panel) : menu à jour ici aussi.
  window.addEventListener("storage", (e) => { if (e.key === PIN_KEY) window.dispatchEvent(new Event("hark-pins")); });

  // --- Bouton « Redémarrer » de la barre du haut (présent seulement si un lanceur relance Hark!) ---
  // Hark! s'arrête puis le lanceur le relance : on attend qu'il réponde de nouveau, puis on recharge la page.
  const restartBtn = document.getElementById("hark-restart");
  if (restartBtn) restartBtn.addEventListener("click", async () => {
    if (!confirm("Redémarrer Hark! ?\n\nLes overlays et les outils se coupent quelques secondes (pendant un live aussi), puis reprennent tout seuls.")) return;
    restartBtn.disabled = true;
    try {
      const r = await fetch("/api/restart", { method: "POST" });
      if (!r.ok) throw new Error(await r.text());
    } catch (err) {
      restartBtn.disabled = false;
      return toast("triangle-exclamation-point", "Redémarrage impossible", err.message);
    }
    toast("refresh-cw", "Redémarrage de Hark!", "La page se recharge dès que Hark! répond de nouveau.");
    const started = Date.now();
    let down = false;
    const tick = async () => {
      try {
        const r = await fetch("/api/update", { cache: "no-store" });
        if (r.ok && down) return location.reload();
      } catch { down = true; }
      if (Date.now() - started > 60000) {
        restartBtn.disabled = false;
        return toast("triangle-exclamation-point", "Hark! ne répond pas", "Si rien ne bouge, relance-le à la main (ou redémarre OBS).");
      }
      setTimeout(tick, 700);
    };
    setTimeout(tick, 700);
  });

  // --- Bouton I/O : arrête Hark! pour de bon (aucun lanceur ne le relance) ---
  const stopBtn = document.getElementById("hark-stop");
  const relaunch = {
    obs: "Pour le relancer : dans OBS, Outils › Scripts › hark.lua › « Démarrer Hark! », ou redémarre OBS.",
    sh: "Pour le relancer : lance de nouveau Hark! (Lancer Hark.bat ou lancer-hark.sh).",
  }[stopBtn?.dataset.launcher] || "Pour le relancer : lance de nouveau Hark!.";
  if (stopBtn) stopBtn.addEventListener("click", async () => {
    if (!confirm("Arrêter Hark! ?\n\nLes overlays, les alertes, le bot et tous les outils s'arrêtent, pendant un live aussi.\n\n" + relaunch)) return;
    stopBtn.disabled = true;
    try {
      const r = await fetch("/api/stop", { method: "POST" });
      if (!r.ok) throw new Error(await r.text());
    } catch (err) {
      stopBtn.disabled = false;
      return toast("triangle-exclamation-point", "Arrêt impossible", err.message);
    }
    toast("power", "Hark! s'arrête", relaunch);
  });

  window.HarkShell = Object.freeze({ toast, pins });
})();
