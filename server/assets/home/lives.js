// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Carte « Tes lives » de l'accueil (/api/lives) : chiffres de la période choisie, puis les derniers lives.
// Relue chaque minute, seulement quand le tableau de bord est visible.
(() => {
  const box = document.getElementById("lives-box");
  if (!box) return;
  const { $, el, get } = HarkDom;
  const list = $("lives-list"), figures = $("lives-figures"), period = $("lives-period"), more = $("lives-more"), notice = $("lives-notice");
  const FEW = 4, MISSED = 5 * 60; // secondes sans relevé à partir desquelles on le dit
  const KEY = "hark-lives-periode";
  let data = null, all = false, shown = "";

  try { const v = localStorage.getItem(KEY); if ([...period.options].some((o) => o.value === v)) period.value = v; } catch {}

  const nf = (n) => n.toLocaleString("fr-FR");
  const s = (n) => (Math.abs(n) > 1 ? "s" : "");
  const span = (seconds) => {
    const m = Math.round(seconds / 60), h = Math.floor(m / 60);
    return h ? `${nf(h)} h${m % 60 ? " " + String(m % 60).padStart(2, "0") : ""}` : `${m} min`;
  };
  const day = (iso) => new Date(iso).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  const hour = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  function row(l) {
    const facts = [`Pic observé ${nf(l.peak)}`, l.average === null ? "moyenne non mesurée" : `moyenne ${nf(l.average)}`];
    if (l.followers !== null) facts.push(`${l.followers > 0 ? "+" : l.followers < 0 ? "−" : ""}${nf(Math.abs(l.followers))} follower${s(l.followers)}`);
    const doubts = [];
    if (l.stale) doubts.push(`Twitch ne répond plus, dernier relevé à ${hour(l.lastSeen)}`);
    if (l.missed >= MISSED) doubts.push(`${span(l.missed)} sans relevé`);
    if (!l.open && !l.endSeen) doubts.push("fin non vue par Hark!, durée minimale");
    const about = [l.title, l.category].filter(Boolean).join(" · ");
    return el("li", {}, [
      el("div", { class: "head" }, [
        el("b", { text: `${day(l.startedAt)}, ${hour(l.startedAt)}` }),
        el("span", { class: l.open && !l.stale ? "on" : "", text: l.stale ? `Au moins ${span(l.seconds)}` : l.open ? `En cours, ${span(l.seconds)}` : span(l.seconds) }),
      ]),
      about ? el("p", { text: about }) : null,
      el("p", { text: facts.join(" · ") }),
      doubts.length ? el("p", { class: "lvl-warn", text: doubts.join(" · ") }) : null,
    ]);
  }

  function render() {
    const sig = JSON.stringify([data, all, period.value]);
    if (sig === shown) return;
    shown = sig;
    notice.textContent = data.notice;
    notice.hidden = !data.notice;
    const empty = !data.count;
    period.hidden = figures.hidden = empty;
    const t = data.totals[period.value];
    figures.replaceChildren(...[[t.lives, "live" + s(t.lives)], [t.days, `jour${s(t.days)} streamé${s(t.days)}`], [t.seconds ? span(t.seconds) : "—", "en direct"], [t.peak === null ? "—" : nf(t.peak), "pic observé"]]
      .map(([value, label]) => el("div", { class: "figure" }, [el("b", { text: String(value) }), el("span", { text: label })])));
    list.replaceChildren(...(empty ? [el("li", { class: "none", text: "Ton prochain live apparaîtra ici : durée, spectateurs et évolution des followers. Hark! doit être ouvert pendant le live." })]
      : data.lives.slice(0, all ? undefined : FEW).map(row)));
    more.hidden = data.lives.length <= FEW;
    more.textContent = all ? "Réduire" : `Voir les ${data.lives.length} derniers`;
  }

  const visible = () => !document.hidden && list.closest(".home-pane")?.hidden === false && !box.closest("#home-pool");
  let running = false;
  async function refresh() {
    if (running) return;
    running = true;
    try { data = await get("/api/lives"); render(); }
    catch { if (!data) list.replaceChildren(el("li", { class: "none", text: "Hark! ne répond pas pour l'instant." })); }
    finally { running = false; }
  }
  const soon = () => { if (visible()) refresh(); };

  period.addEventListener("change", () => { try { localStorage.setItem(KEY, period.value); } catch {} if (data) render(); });
  more.addEventListener("click", () => { all = !all; render(); });
  setInterval(soon, 60000);
  document.addEventListener("visibilitychange", soon);
  window.addEventListener("hark-tab", soon);
  window.addEventListener("load", refresh);
})();
