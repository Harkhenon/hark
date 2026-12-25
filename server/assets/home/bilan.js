// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Carte « Avant le live » de l'accueil : ce qui est prêt et ce qui ne l'est pas (/api/bilan), ce qui demande une action
// en premier. Relue toutes les 30 s, seulement quand le tableau de bord est visible.
(() => {
  const box = document.querySelector('details.home-box[data-box="bilan"]');
  if (!box) return;
  const { $, el, get, post, toast } = HarkDom;
  const list = $("bilan-list"), sum = $("bilan-sum"), again = $("bilan-again");
  const ICONS = { ok: "circle-check", warn: "triangle-exclamation-point", ko: "ban" };
  const RANK = { ko: 0, warn: 1, ok: 2 };

  // « C'est voulu » : cadres petits choisis exprès, retenus par ce navigateur. Un cadre redimensionné est de nouveau vérifié.
  const KEY = "hark-bilan-voulu";
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; } };
  const accept = (id) => { try { localStorage.setItem(KEY, JSON.stringify([...read().filter((x) => x !== id), id].slice(-200))); } catch {} };

  async function fix(button, sources) {
    button.disabled = true;
    try {
      const r = await post("/api/bilan/rafraichir", { sources });
      toast("circle-check", "C'est coché", r.done > 1 ? r.done + " sources réglées dans OBS." : "La source est réglée dans OBS.");
    } catch (err) { toast("triangle-exclamation-point", "OBS n'a pas pu être réglé", err.message); }
    refresh();
  }

  function row(p) {
    const actions = [];
    if (p.action === "refresh") {
      const b = el("button", { type: "button", class: "btn small primary", text: "Cocher pour moi", title: "Coche « Rafraîchir le navigateur quand la scène devient active » dans OBS. L'overlay se recharge une fois." });
      b.addEventListener("click", () => fix(b, p.sources));
      actions.push(b);
    }
    if (p.link) actions.push(el("a", { class: "btn small", href: p.link.href, text: p.link.label }));
    if (p.ignore) {
      const b = el("button", { type: "button", class: "btn small", text: "C'est voulu", title: "Ne plus signaler cette taille" });
      b.addEventListener("click", () => { accept(p.ignore); refresh(); });
      actions.push(b);
    }
    return el("li", { class: "lvl-" + p.level }, [
      el("span", { class: "bilan-ico", "data-icon": ICONS[p.level], role: "img", "aria-label": { ok: "Prêt", warn: "À vérifier", ko: "Problème" }[p.level] }),
      el("div", {}, [el("b", { text: p.title }), p.help ? el("p", { text: p.help }) : null, actions.length ? el("div", { class: "row" }, actions) : null]),
    ]);
  }

  // Même avis répété (cadres petits) : une seule ligne, le détail à la demande. Les points prêts aussi, s'il en reste à voir.
  const open = new Set(); // lignes dépliées, gardées d'une vérification à l'autre
  function group(key, level, title, help, points, all) {
    const d = el("details", { class: "bilan-more" }, [el("summary", { text: "Voir le détail", "aria-label": "Voir le détail : " + title, "data-id": "detail-" + key }), el("ul", { class: "bilan" }, points.map(row))]);
    d.open = open.has(key);
    d.addEventListener("toggle", () => { if (d.open) open.add(key); else open.delete(key); });
    let button = null;
    if (all) {
      button = el("button", { type: "button", class: "btn small", text: "Tout est voulu", title: "Ne plus signaler ces tailles" });
      button.addEventListener("click", () => { points.forEach((p) => accept(p.ignore)); refresh(); });
    }
    return el("li", { class: "lvl-" + level }, [
      el("span", { class: "bilan-ico", "data-icon": ICONS[level], role: "img", "aria-label": { ok: "Prêt", warn: "À vérifier" }[level] }),
      el("div", {}, [el("b", { text: title }), help ? el("p", { text: help }) : null, button ? el("div", { class: "row" }, [button]) : null, d]),
    ]);
  }

  let shown = "";
  function render(points) {
    const ignored = new Set(read());
    const rows = points.filter((p) => !(p.ignore && ignored.has(p.ignore))).sort((a, b) => RANK[a.level] - RANK[b.level]);
    const sig = JSON.stringify(rows);
    if (sig === shown) return; // rien de neuf : un bouton visé ne bouge pas sous la souris
    shown = sig;
    const small = rows.filter((p) => p.ignore), ready = rows.filter((p) => p.level === "ok");
    const together = small.length > 1, others = rows.filter((p) => p.level !== "ok" && !(together && p.ignore));
    const todo = others.length + (together ? 1 : 0);
    sum.textContent = !todo ? "Tout est prêt" : todo > 1 ? todo + " points à voir" : "1 point à voir";
    sum.className = "bilan-sum lvl-" + (rows[0]?.level || "ok");
    HarkDom.keepFocus(list, () => list.replaceChildren(
      ...others.map(row),
      ...(together ? [group("small", "warn", small.length + " cadres plus petits que conseillé", "Vérifie que rien n'est coupé dans OBS.", small, true)] : []),
      ...(todo && ready.length > 1 ? [group("ready", "ok", ready.length + " points déjà prêts", "", ready)] : ready.map(row)),
    ));
  }

  const visible = () => !document.hidden && list.closest(".home-pane")?.hidden === false && !box.closest("#home-pool");
  let running = false;
  async function refresh() {
    if (running) return;
    running = true;
    try {
      const { points } = await get("/api/bilan");
      render(points);
      if (points.some((p) => p.wait)) setTimeout(soon, 4000);
    }
    catch {
      shown = "";
      sum.textContent = "Illisible";
      sum.className = "bilan-sum lvl-ko";
      list.replaceChildren(el("li", { class: "none", text: "Hark! ne répond pas pour l'instant." }));
    } finally { running = false; }
  }
  const soon = () => { if (visible()) refresh(); };

  again.addEventListener("click", async () => { again.disabled = true; shown = ""; await refresh(); again.disabled = false; });
  setInterval(soon, 30000);
  document.addEventListener("visibilitychange", soon);
  window.addEventListener("hark-tab", soon);
  window.addEventListener("load", refresh);
})();
