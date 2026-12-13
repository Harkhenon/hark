// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Dans OBS » de l'accueil : une carte par plugin, avec ses versions et les scènes d'OBS où elles sont.
// L'ajout passe par HarkSources.add (assets/shell/sources.js).
(() => {
  const list = document.getElementById("sources-list");
  if (!list || !window.HarkSources) return;
  const obsLine = document.getElementById("sources-obs");
  const el = (tag, attrs = {}, children = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  };

  let loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    try { render(await HarkSources.state()); }
    catch (err) { list.replaceChildren(el("div", { class: "empty", text: "Impossible de lire les sources : " + err.message })); }
    finally { loading = false; }
  }

  function render(data) {
    const o = data.obs;
    obsLine.textContent = o.connected ? `🟢 OBS connecté · ${o.scenes.length} scène${o.scenes.length > 1 ? "s" : ""}`
      : o.error ? "🟠 OBS : " + o.error
      : "⚪ OBS n'est pas connecté : les liens restent disponibles, mais Hark! ne voit pas où sont tes sources.";
    if (!data.plugins.length) {
      return list.replaceChildren(el("div", { class: "empty", text: "Aucune source : active un outil dans « Mes outils »." }));
    }
    list.replaceChildren(...data.plugins.map((p) => card(p, o.connected)));
  }

  function card(p, connected) {
    const multi = p.sources.length > 1;
    const label = (page) => p.sources.find((s) => s.page === page)?.label || page;
    // Version selon la scène : « Jeu (auto : Jeu, Pause) », et la Principale « (auto : autres scènes) ».
    const auto = (vid) => {
      if (!p.follow) return "";
      if (!vid) return p.versions.some((v) => v.scenes.length) ? " (auto : autres scènes)" : "";
      const sc = p.versions.find((v) => v.id === vid)?.scenes || [];
      return sc.length ? " (auto : " + sc.join(", ") + ")" : "";
    };
    const vname = (vid) => (vid ? p.versions.find((v) => v.id === vid)?.name || vid : "Principale") + auto(vid);
    const lines = [];
    const line = (on, title, detail, add) => {
      const row = el("div", { class: "src-line" + (on ? " on" : "") }, [
        el("i", { "aria-hidden": "true" }),
        el("span", { class: "src-name", text: title }),
        el("span", { class: "src-where", text: detail }),
      ]);
      if (add) {
        const b = el("button", { type: "button", class: "btn small", text: on ? "+ Autre scène" : "Ajouter" });
        b.addEventListener("click", () => HarkSources.add({ ...add, plugin: p.id, onDone: load }));
        row.append(b);
      }
      lines.push(row);
    };

    // Ce qui est dans OBS, regroupé par (widget, version).
    const groups = new Map();
    for (const u of p.used) {
      const key = u.page + "\n" + (u.version || "");
      if (!groups.has(key)) groups.set(key, { page: u.page, version: u.version, scenes: new Set() });
      u.scenes.forEach((s) => groups.get(key).scenes.add(s));
    }
    for (const g of groups.values()) {
      const scenes = [...g.scenes];
      line(true, (multi ? label(g.page) + " · " : "") + vname(g.version),
        scenes.length ? "dans " + scenes.join(", ") : "dans OBS, mais dans aucune scène", { page: g.page, version: g.version });
    }
    // Versions pas encore dans OBS (pour un plugin à plusieurs widgets : versions sans aucun widget dans OBS).
    for (const vid of [null, ...p.versions.map((v) => v.id)]) {
      if (p.used.some((u) => u.version === vid)) continue;
      if (vid === null && multi && groups.size) continue; // Principale de badges, objectifs… : via « Ajouter un widget »
      line(false, vname(vid), connected ? "pas encore dans OBS" : "", { version: vid });
    }

    // Plusieurs widgets (badges, objectifs…) : choix du widget dans la fenêtre. Un seul : boutons des lignes.
    let add = null;
    if (multi) {
      add = el("button", { type: "button", class: "btn small primary", text: "+ Ajouter un widget" });
      add.addEventListener("click", () => HarkSources.add({ plugin: p.id, onDone: load }));
    }
    const settings = p.tab ? el("a", { class: "btn small", href: "/panel#" + p.tab, text: "Réglages" }) : null;
    let follow = null;
    if (p.versions.length) {
      follow = el("button", { type: "button", class: "btn small" + (p.follow ? " on" : ""), title: "Changer de version selon la scène d'OBS", text: "🔀 Selon la scène" + (p.follow ? " ✓" : "") });
      follow.addEventListener("click", () => HarkSources.scenes({ plugin: p.id, onDone: load }));
    }
    return el("div", { class: "src-card" }, [
      el("div", { class: "src-head" }, [
        el("span", { class: "src-icon", text: p.icon }),
        el("b", { text: p.name }),
        el("span", { class: "sub", text: multi ? `${p.sources.length} widgets` : "" }),
        el("span", { class: "src-actions" }, [follow, settings, add]),
      ]),
      ...lines,
    ]);
  }

  document.getElementById("sources-refresh").addEventListener("click", load);
  // Chargé à l'ouverture de l'onglet (OBS a pu changer entre-temps).
  const visible = () => !list.closest(".home-pane")?.hidden;
  window.addEventListener("hark-tab", () => { if (visible()) load(); });
  if (visible()) load();

  // Plugin tout juste activé : proposer une fois de l'ajouter dans OBS.
  let offer = null;
  try { offer = sessionStorage.getItem("hark-offer-obs"); sessionStorage.removeItem("hark-offer-obs"); } catch {}
  if (offer) {
    HarkSources.state().then((data) => {
      const p = data.plugins.find((x) => x.id === offer);
      if (p && !p.used.length) HarkSources.add({ plugin: p.id, title: `Ajouter ${p.name} dans OBS ?`, onDone: load });
    }).catch(() => {});
  }
})();
