// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Page d'une scène Hark! (/scene/<id>) : les overlays des outils, chacun dans un cadre placé sur une scène 1920×1080.
// Les changements faits dans l'éditeur arrivent en direct (événement « hark-scene ») : un overlay déplacé ou
// redimensionné n'est pas rechargé ; seul celui dont l'adresse change l'est.
// /scene/@auto : la mise en page suit la scène d'OBS. Un overlay présent dans les deux est déplacé, pas rechargé (le chat
// garde ses messages). /scene/@auto-vertical : sa version verticale, muette (voir core/hark-scenes.js).
(() => {
  const id = document.body.dataset.scene;
  const stage = document.getElementById("stage");
  const AUTO = id === "@auto" || id === "@auto-vertical";
  const EDIT = new URLSearchParams(location.search).get("edit") === "1";
  const EXAMPLES = new URLSearchParams(location.search).get("exemples") === "1"; // éditeur : faux contenu dans les overlays vides
  if (EDIT) document.body.classList.add("edit");
  const frames = new Map(); // id de l'overlay → élément

  // Taille de la source différente du format de la scène (1920×1080 par défaut) : la scène entière est mise à l'échelle.
  let size = { width: 1920, height: 1080 };
  function fit() {
    stage.style.width = size.width + "px";
    stage.style.height = size.height + "px";
    const k = Math.min(innerWidth / size.width, innerHeight / size.height) || 1;
    stage.style.transform = k === 1 ? "" : `scale(${k})`;
  }
  addEventListener("resize", fit);
  fit();

  let editGame = false; // éditeur : disposition affichée, avec ou sans jeu
  let shown = false; // quelque chose a déjà été affiché
  function render(scene) {
    shown = true;
    // Jeu détecté : chaque overlay prend sa disposition « avec un jeu », s'il en a une.
    if (EDIT ? editGame : scene.playing) scene = { ...scene, items: scene.items.map((it) => (it.game ? { ...it, ...it.game } : it)) };
    if (scene.width && scene.height && (scene.width !== size.width || scene.height !== size.height)) {
      size = { width: scene.width, height: scene.height };
      fit();
    }
    const seen = new Set();
    if (AUTO) keepSame(scene.items);
    scene.items.forEach((it, z) => {
      seen.add(it.id);
      let el = frames.get(it.id);
      // Dans l'éditeur, les overlays sont muets (une alerte ou la musique ne doit pas jouer pendant qu'on les place).
      const url = it.url && EDIT ? it.url + (/[?&]muet=1/.test(it.url) ? "" : (it.url.includes("?") ? "&" : "?") + "muet=1") + (EXAMPLES ? "&exemple=1" : "") : it.url;
      const kind = url ? "iframe" : "div";
      if (el && (el.tagName.toLowerCase() !== kind || (url && el.dataset.src !== url))) { el.remove(); el = null; }
      if (!el) {
        el = document.createElement(kind);
        if (url) {
          el.dataset.src = url;
          el.src = url;
          el.setAttribute("allow", "autoplay");
          el.setAttribute("scrolling", "no");
          el.title = it.label;
        } else el.className = "missing";
        frames.set(it.id, el);
      }
      if (!it.url) el.textContent = "Outil désactivé ou introuvable : " + it.label;
      // « Adapter le contenu » : la page garde sa taille prévue (bw×bh) et elle est mise à l'échelle pour remplir le
      // cadre sans être déformée (le côté en trop reçoit un peu plus de place).
      const k = url && it.fit && it.bw && it.bh ? Math.min(it.w / it.bw, it.h / it.bh) : 1;
      Object.assign(el.style, {
        left: it.x + "px", top: it.y + "px", width: it.w / k + "px", height: it.h / k + "px", zIndex: String(z + 1),
        transform: it.persp ? HarkQuad.matrix(it.persp, it.w / k, it.h / k, it.w, it.h) : k === 1 ? "" : `scale(${k})`, transformOrigin: "0 0",
      });
      el.hidden = !!it.hidden;
      if (el.parentNode !== stage) stage.append(el);
    });
    for (const [k, el] of frames) if (!seen.has(k)) { el.remove(); frames.delete(k); }
  }

  // Changement de mise en page : les cadres dont l'adresse est aussi dans la nouvelle prennent sa place (même élément, donc
  // pas de rechargement), les autres partent au rendu.
  function keepSame(items) {
    const free = new Map(frames);
    frames.clear();
    const take = (it, test) => {
      for (const [k, el] of free) if (test(k, el)) { free.delete(k); frames.set(it.id, el); return true; }
      return false;
    };
    const left = items.filter((it) => it.url && !take(it, (k, el) => k === it.id && el.dataset.src === it.url));
    for (const it of left) take(it, (k, el) => el.dataset.src === it.url);
    for (const el of free.values()) el.remove();
  }

  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const r = await fetch("/api/hark-scenes/" + encodeURIComponent(id), { cache: "no-store" });
      if (my !== seq) return;
      if (r.status === 404) return render({ items: [] }); // mise en page supprimée : scène vide
      if (!r.ok) return;
      const scene = await r.json();
      if (my !== seq || (scene.hold && shown)) return; // scène d'OBS inconnue pour l'instant : on ne touche à rien
      render(scene);
    } catch {}
  }

  // L'éditeur envoie aussi la mise en page en cours de modification, pour un aperçu sans attendre l'enregistrement.
  addEventListener("message", (e) => {
    if (e.origin === location.origin && e.data && e.data.type === "hark:scene-preview" && e.data.scene) { seq++; editGame = !!e.data.scene.playing; render(e.data.scene); }
  });

  // OBS montre (ou cache) la scène Hark! à l'antenne : chaque overlay est prévenu (Hark.onShown), par exemple pour
  // relancer le générique de fin.
  addEventListener("obsSourceActiveChanged", (e) => {
    for (const el of frames.values()) {
      if (!el.dataset.src) continue;
      try { el.contentWindow?.postMessage({ type: "hark:obs-active", active: !!e.detail?.active }, new URL(el.dataset.src).origin); } catch {}
    }
  });

  load();
  HarkLive.on("hark-scene", (e) => {
    let d = null; try { d = JSON.parse(e.data); } catch {}
    if (!d || !d.id || d.id === id || AUTO) load();
  });
  HarkLive.on("open", () => load()); // Hark! relancé : on relit la mise en page
})();
