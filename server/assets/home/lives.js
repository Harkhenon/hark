// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Carte « Tes lives » de l'accueil (/api/lives) : chiffres de la période choisie, puis les derniers lives.
// Résumé du live : au-dessus des cartes pendant 24 heures après la fin, jusqu'à « Fermer » ; ensuite depuis la liste.
// Relu chaque minute, seulement quand le tableau de bord est visible.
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

  // --- Résumé d'un live ---------------------------------------------------------------------------
  const recap = $("recap"), SEEN = "hark-resume-vu", FRESH = 24 * 3600000, SHORT = 5 * 60, USUAL = 5;
  let opened = null; // startedAt du live ouvert depuis la liste
  let summed = null; // live affiché
  const signed = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf(Math.abs(n))}`;
  const known = (v) => v !== null && v !== undefined;

  // Moyenne des lives d'avant (cinq au plus), pour situer celui-ci ; rien s'il y en a moins de deux.
  function usual(l, value) {
    const before = data.lives.filter((x) => !x.open && x.startedAt < l.startedAt && x.seconds >= SHORT).map(value).filter(known).slice(0, USUAL);
    return before.length < 2 ? null : Math.round(before.reduce((n, v) => n + v, 0) / before.length);
  }
  // [valeur, libellé, habitude] ; seulement ce qui est connu, et sans les zéros des événements rares.
  function facts(l) {
    const c = l.counts, out = [[span(l.seconds), "en direct", usual(l, (x) => x.seconds), span]];
    const fig = (v, label, value, show = nf) => { if (known(v)) out.push([show(v), label, value ? usual(l, value) : null, show]); };
    fig(l.average, `spectateur${s(l.average)} en moyenne`, (x) => x.average);
    fig(l.peak, "au pic observé", (x) => x.peak);
    fig(l.followers, `follower${s(l.followers)}`, (x) => x.followers, signed);
    if (c.subs) fig(c.subs, c.subs > 1 ? "nouveaux abonnés" : "nouvel abonné");
    if (c.resubs) fig(c.resubs, `réabonnement${s(c.resubs)}`);
    if (c.gifts) fig(c.gifts, `abonnement${s(c.gifts)} offert${s(c.gifts)}`);
    if (c.bits) fig(c.bits, `bit${s(c.bits)}`);
    if (c.raids) fig(c.raids, `raid${s(c.raids)} reçu${s(c.raids)}`);
    fig(c.messages, `message${s(c.messages)} du chat`, (x) => x.counts.messages);
    fig(c.chatters, `viewer${s(c.chatters)} dans le chat`, l.chatPartial ? null : (x) => (x.chatPartial ? null : x.counts.chatters));
    if (l.chatPartial && known(c.chatters)) out.at(-1)[0] = "≥ " + out.at(-1)[0];
    return out;
  }
  // Ce qui manque ou n'est qu'un minimum : dit dans le résumé, et dans le texte copié.
  const notesOf = (l) => [...doubtsOf(l), known(l.counts.messages) ? null : "chat non compté",
    l.chatPartial ? "Hark! a redémarré pendant le live : nombre de viewers du chat au minimum" : null].filter(Boolean);
  function renderRecap() {
    const last = data.lives[0];
    let seen = ""; try { seen = localStorage.getItem(SEEN) || ""; } catch {}
    const fresh = last && !last.open && last.seconds >= SHORT && Date.now() - Date.parse(last.endedAt) < FRESH && last.startedAt > seen;
    const l = data.lives.find((x) => x.startedAt === opened && !x.open) || (fresh ? last : null);
    summed = l;
    recap.hidden = !l;
    if (!l) return;
    $("recap-title").textContent = l === last && fresh ? "Ton live est terminé" : "Résumé du live";
    $("recap-about").textContent = [`${day(l.startedAt)}, ${hour(l.startedAt)} – ${hour(l.endedAt)}`, l.title, l.category].filter(Boolean).join(" · ");
    $("recap-figures").replaceChildren(...facts(l).map(([value, label, mean, show]) => el("div", { class: "figure" }, [
      el("b", { text: value }), el("span", { text: label }), known(mean) ? el("small", { text: `d'habitude ${show(mean)}` }) : null])));
    const notes = notesOf(l);
    $("recap-note").textContent = notes.length ? notes.join(" · ").replace(/^./, (x) => x.toUpperCase()) + "." : "";
    $("recap-note").hidden = !notes.length;
  }
  const recapText = (l) => [`Live du ${new Date(l.startedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}${l.category ? " · " + l.category : ""}`,
    ...facts(l).map(([value, label]) => `• ${value} ${label}`), notesOf(l).length ? `(${notesOf(l).join(" · ")})` : ""].filter(Boolean).join("\n");
  $("recap-copy").addEventListener("click", async () => {
    if (!summed) return;
    try { await navigator.clipboard.writeText(recapText(summed)); $("recap-status").textContent = "✓ Copié, prêt à coller"; }
    catch { $("recap-status").textContent = "Copie refusée par le navigateur"; }
    setTimeout(() => { $("recap-status").textContent = ""; }, 4000);
  });
  $("recap-close").addEventListener("click", () => {
    const last = data.lives.find((x) => !x.open); // fermer un ancien résumé ne fait pas revenir le dernier
    if (last) try { localStorage.setItem(SEEN, last.startedAt); } catch {}
    opened = null;
    renderRecap();
  });

  function doubtsOf(l) {
    const doubts = [];
    if (l.stale) doubts.push(`Twitch ne répond plus, dernier relevé à ${hour(l.lastSeen)}`);
    if (l.missed >= MISSED) doubts.push(`${span(l.missed)} sans relevé`);
    if (!l.open && !l.endSeen) doubts.push("fin non vue par Hark!, durée minimale");
    return doubts;
  }

  function row(l) {
    const facts = [`Pic observé ${nf(l.peak)}`, l.average === null ? "moyenne non mesurée" : `moyenne ${nf(l.average)}`];
    if (l.followers !== null) facts.push(`${l.followers > 0 ? "+" : l.followers < 0 ? "−" : ""}${nf(Math.abs(l.followers))} follower${s(l.followers)}`);
    const doubts = doubtsOf(l);
    let button = null;
    if (!l.open) {
      button = el("button", { type: "button", class: "btn small", text: "Résumé", "aria-label": `Résumé du live du ${day(l.startedAt)}, ${hour(l.startedAt)}` });
      button.addEventListener("click", () => { opened = l.startedAt; renderRecap(); recap.scrollIntoView({ block: "nearest", behavior: "smooth" }); });
    }
    const about = [l.title, l.category].filter(Boolean).join(" · ");
    return el("li", {}, [
      el("div", { class: "head" }, [
        el("b", { text: `${day(l.startedAt)}, ${hour(l.startedAt)}` }),
        el("span", { class: l.open && !l.stale ? "on" : "", text: l.stale ? `Au moins ${span(l.seconds)}` : l.open ? `En cours, ${span(l.seconds)}` : span(l.seconds) }, button ? [button] : []),
      ]),
      about ? el("p", { text: about }) : null,
      el("p", { text: facts.join(" · ") }),
      doubts.length ? el("p", { class: "lvl-warn", text: doubts.join(" · ") }) : null,
    ]);
  }

  function render() {
    const sig = JSON.stringify([data, all, period.value]);
    renderRecap(); // même sans rien de neuf : il disparaît au bout de 24 heures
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

  // Même si la carte n'est pas affichée : le résumé, lui, ne dépend pas de la disposition de l'accueil.
  const visible = () => !document.hidden && document.querySelector('[data-pane="dashboard"]')?.hidden === false;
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
