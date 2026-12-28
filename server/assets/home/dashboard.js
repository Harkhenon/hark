// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tableau de bord de l'accueil : consommation de Hark! et activité du live, relevées par le serveur
// toutes les 5 s (/api/stats, /api/channel). Rien n'est demandé quand l'onglet du navigateur ou le tableau de bord est caché.
(() => {
  const root = document.getElementById("dashboard-cards");
  if (!root) return;

  const EVENTS = {
    "channel.chat.message": ["message-circle", "Messages du chat"],
    "channel.follow": ["heart", "Nouveaux followers"],
    "channel.subscribe": ["star", "Abonnements"],
    "channel.subscription.message": ["repeat", "Réabonnements"],
    "channel.subscription.gift": ["gift", "Abonnements offerts"],
    "channel.cheer": ["gem", "Bits"],
    "channel.raid": ["rocket", "Raids"],
    "channel.channel_points_custom_reward_redemption.add": ["trophy", "Points de chaîne"],
    "stream.online": ["radio", "Début du live"],
    "stream.offline": ["circle-stop", "Fin du live"],
  };
  // Hype-mètre : messages et événements de la dernière minute.
  const HYPE = [
    { min: 0, icon: "moon", label: "Calme plat", desc: "Le chat fait la sieste.", color: "var(--c6)" },
    { min: 1, icon: "face-slightly-smiling", label: "Ça frémit", desc: "Quelques signes de vie.", color: "var(--c2)" },
    { min: 6, icon: "flame", label: "Ça chauffe", desc: "Le chat se réveille.", color: "var(--c5)" },
    { min: 20, icon: "rocket", label: "En feu", desc: "Ambiance de folie !", color: "var(--c4)" },
    { min: 50, icon: "zap", label: "Hype totale", desc: "Tiens bon la manette.", color: "var(--c3)" },
    { min: 100, icon: "crown", label: "Légendaire", desc: "Ce live entre dans l'histoire.", color: "var(--c1)" },
  ];
  const COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)", "var(--c7)"];

  const nf = (n, d = 1) => Number(n || 0).toLocaleString("fr-FR", { maximumFractionDigits: d });
  const bytes = (b) => (b >= 1073741824 ? nf(b / 1073741824, 1) + " Go" : nf(b / 1048576, 0) + " Mo");
  const duration = (s) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
    return (h ? h + " h " : "") + String(m).padStart(h ? 2 : 1, "0") + " min " + String(sec).padStart(2, "0") + " s";
  };
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ico = (cls, icon) => HarkDom.setIcon(h("span", cls), icon);
  const SVG = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  // --- Construction des cartes ---
  function kpi(id, icon, label, color) {
    const c = h("div", "panel-card kpi");
    c.style.setProperty("--kc", color);
    const body = h("div");
    body.append(h("div", "kpi-label", label), Object.assign(h("div", "kpi-value", "—"), { id }));
    c.append(ico("kpi-ico", icon), body);
    return c;
  }

  // Graphique rond : cercles SVG (périmètre ramené à 100), un par segment. arc = part du cercle utilisée (1 = tour complet).
  function makeDonut(arc = 1) {
    const wrap = h("div", "donut");
    const s = svg("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" });
    s.append(svg("circle", { class: "track", cx: 50, cy: 50, r: 42, pathLength: 100, "stroke-dasharray": `${arc * 100} 100` }));
    const center = h("div", "donut-center");
    const value = h("div", "donut-value", "—");
    const sub = h("div", "donut-sub");
    center.append(value, sub);
    wrap.append(s, center);
    const segs = [];
    return {
      el: wrap, value, sub,
      // parts : [{ value (0..1 du cercle), color }]
      set(parts) {
        let offset = 0;
        parts.forEach((p, i) => {
          let c = segs[i];
          if (!c) {
            c = svg("circle", { class: "seg", cx: 50, cy: 50, r: 42, pathLength: 100, "stroke-dasharray": "0 100", "stroke-dashoffset": "0" });
            s.append(c);
            segs.push(c);
          }
          const len = Math.max(0, Math.min(1, p.value)) * arc * 100;
          c.style.color = p.color;
          c.style.stroke = p.color;
          // Petit espace entre deux segments, sauf s'il n'y en a qu'un.
          const gap = parts.length > 1 && len > 1.2 ? 0.6 : 0;
          c.setAttribute("stroke-dasharray", `${Math.max(0, len - gap)} 100`);
          c.setAttribute("stroke-dashoffset", String(-offset));
          offset += len;
        });
        for (let i = parts.length; i < segs.length; i++) segs[i].setAttribute("stroke-dasharray", "0 100");
      },
    };
  }

  function chartCard(title, opts = {}) {
    const card = h("section", "panel-card chart-card" + (opts.cls ? " " + opts.cls : ""));
    const head = h("div", "chart-head");
    head.append(h("h3", null, title));
    const donut = makeDonut(opts.arc);
    const body = h("div", "chart-body");
    const side = opts.legend === false ? h("div", "chart-side") : h("ul", "legend");
    body.append(donut.el, side);
    card.append(head, body);
    let spark = null, foot = null;
    if (opts.spark) { spark = svg("svg", { class: "spark", viewBox: "0 0 100 30", preserveAspectRatio: "none" }); card.append(spark); }
    if (opts.foot) { foot = h("div", "chart-foot"); card.append(foot); }
    return { card, donut, side, spark, foot };
  }

  function legend(ul, items) {
    ul.replaceChildren(...(items.length ? items.map((it) => {
      const li = h("li");
      const dot = h("i");
      dot.style.color = it.color;
      const name = h("span", "name", it.name);
      if (it.icon) name.prepend(ico("", it.icon), " ");
      li.append(dot, name, h("span", "val", it.val));
      if (it.title) li.title = it.name + " : " + it.title;
      return li;
    }) : [h("li", "none", "Rien pour l'instant")]));
  }

  // Courbe : séries [{ values, color, max, area }]
  function sparkline(el, series) {
    el.replaceChildren();
    for (const s of series) {
      const v = s.values;
      if (v.length < 2) continue;
      const max = Math.max(s.max || 0, ...v, 1);
      const pts = v.map((y, i) => [(i / (v.length - 1)) * 100, 29 - (y / max) * 27]);
      const d = "M" + pts.map((p) => p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" L");
      if (s.area) el.append(svg("path", { class: "area", d: d + " L100 30 L0 30 Z", fill: s.color, style: "fill:" + s.color }));
      el.append(svg("path", { d, style: "stroke:" + s.color }));
    }
  }

  const kpis = h("div", "kpis");
  kpis.append(
    kpi("kpi-uptime", "timer", "Session en cours", "var(--c2)"),
    kpi("kpi-plugins", "puzzle", "Outils actifs", "var(--c1)"),
    kpi("kpi-events", "zap", "Événements reçus", "var(--c4)"),
    kpi("kpi-live", "satellite-dish", "Temps réel Twitch", "var(--c5)"),
  );
  const cpu = chartCard("Processeur", { spark: true });
  const mem = chartCard("Mémoire", { spark: true });
  const hark = chartCard("Hark! en détail", { foot: true });
  const events = chartCard("Événements du live", { spark: true });
  const hype = chartCard("Hype-mètre", { arc: 0.75, legend: false, cls: "hype" });
  const hypeLevel = h("div", "hype-level"), hypeDesc = h("div", "hype-desc"), hypeSteps = h("div", "hype-steps");
  HYPE.slice(1).forEach(() => hypeSteps.append(h("span")));
  hype.side.append(hypeLevel, hypeDesc, hypeSteps);
  const row1 = h("div", "charts"), row2 = h("div", "charts");
  row1.append(cpu.card, mem.card, hark.card);
  row2.append(events.card, hype.card);

  // --- OBS : live, débit, santé du stream ---
  const obsLive = h("section", "panel-card chart-card obs-live");
  const obsLiveHead = h("div", "chart-head");
  const obsLiveTag = h("span", "live", "OBS");
  obsLiveHead.append(h("h3", null, "Live OBS"), obsLiveTag);
  const obsLiveBody = h("div", "obs-live-body");
  obsLive.append(obsLiveHead, obsLiveBody);

  const rate = h("section", "panel-card chart-card obs-rate");
  const rateHead = h("div", "chart-head");
  rateHead.append(h("h3", null, "Débit du stream"));
  const rateNow = h("div", "rate-now"), rateSub = h("div", "rate-sub");
  const rateSpark = svg("svg", { class: "spark rate-spark", viewBox: "0 0 100 30", preserveAspectRatio: "none" });
  const congestion = h("div", "congestion"), congBar = h("i"), congLabel = h("span");
  congestion.append(h("span", null, "Congestion"), h("div", "cong-track"), congLabel);
  congestion.children[1].append(congBar);
  rate.append(rateHead, rateNow, rateSub, rateSpark, congestion);

  const health = chartCard("Santé du stream");
  const obsRow = h("div", "charts obs-row");
  obsRow.append(obsLive, rate, health.card);
  // Boîtes dépliables de l'accueil (ouvertes ou fermées au choix, retenu par assets/home/start.js).
  const box = (id, title, open, ...children) => {
    const d = h("details", "home-box");
    d.dataset.box = id;
    d.open = open;
    const sum = h("summary");
    sum.append(h("h2", null, title));
    d.append(sum, ...children);
    return d;
  };
  // « Ta chaîne » : les chiffres, puis ce qui vient de se passer. « Détails techniques » : graphiques d'OBS, de l'activité et
  // de Hark!, fermés par défaut ; l'essentiel (OBS, débit, images perdues) se lit dans le titre.
  const figures = h("div", "figures");
  const figure = (label) => {
    const f = h("div", "figure"), value = h("b", null, "—");
    f.append(value, h("span", null, label));
    figures.append(f);
    return value;
  };
  const fig = { viewers: figure("spectateurs"), followers: figure("followers"), subscribers: figure("abonnés"), chat: figure("messages / min") };
  const latest = h("ul", "latest");
  root.append(box("live", "Ta chaîne", true, figures, latest));
  obsRow.hidden = true;
  const obsHelp = h("div", "obs-help");
  const techBox = box("tech", "Détails techniques", false, obsHelp, obsRow, row2, kpis, row1);
  const techSum = h("span", "tech-sum");
  techBox.querySelector("summary").append(techSum);
  document.getElementById("home-tech").append(techBox);

  // Phrase d'un événement : [icône, pseudo en gras, suite].
  const s = (n) => (n > 1 ? "s" : "");
  const SAY = {
    "channel.follow": () => ["heart", " suit la chaîne"],
    "channel.subscribe": (e) => ["star", e.gift ? " reçoit un abonnement" : " s'abonne"],
    "channel.subscription.message": (e) => ["star", " se réabonne" + (e.amount ? ", " + e.amount + (e.amount > 1 ? "e" : "er") + " mois" : "")],
    "channel.subscription.gift": (e) => ["gift", ` offre ${e.amount || 1} abonnement${s(e.amount)}`],
    "channel.cheer": (e) => ["gem", ` envoie ${nf(e.amount, 0)} bit${s(e.amount)}`],
    "channel.raid": (e) => ["rocket", ` arrive en raid, ${nf(e.amount, 0)} personne${s(e.amount)}`],
    "channel.channel_points_custom_reward_redemption.add": (e) => ["trophy", ` : « ${e.reward} »`],
    "stream.online": () => ["radio", "Le live commence"],
    "stream.offline": () => ["circle-stop", "Le live est terminé"],
  };
  const ago = (t) => {
    const min = Math.floor((Date.now() - t) / 60000);
    return min < 1 ? "à l'instant" : min < 60 ? min + " min" : Math.floor(min / 60) + " h";
  };
  // En live selon Twitch ou OBS : l'accueil change de moment (assets/home/layout.js).
  const onAir = { twitch: false, obs: false };
  const tellLive = (who, on) => { onAir[who] = !!on; window.HarkLayout?.setLive(onAir.twitch || onAir.obs); };
  function renderChannel(c) {
    tellLive("twitch", c.online);
    const n = (v) => (v == null ? "—" : nf(v, 0));
    fig.viewers.textContent = c.online ? n(c.viewers) : "—";
    fig.viewers.title = c.online ? "" : "Pas de live en cours";
    fig.followers.textContent = n(c.followers);
    fig.subscribers.textContent = n(c.subscribers);
    fig.chat.textContent = nf(c.chatPerMinute, 0);
    const list = c.latest.filter((e) => SAY[e.type]).slice(0, 5);
    latest.replaceChildren(...(list.length ? list.map((e) => {
      const [icon, text] = SAY[e.type](e);
      const li = h("li"), body = h("span"), who = !e.type.startsWith("stream.") && e.name;
      if (who) body.append(h("b", null, e.name));
      body.append(text);
      if (e.test) body.append(" ", h("span", "tag", "test"));
      li.append(ico("latest-ico", icon), body, h("time", null, ago(e.at)));
      return li;
    }) : [h("li", "none", "Rien depuis le démarrage de Hark!. Les follows, abonnements, raids et bits s'affichent ici.")]));
  }

  // Résumé dans le titre des détails techniques : ce qu'il faut savoir sans l'ouvrir.
  function renderSummary(o) {
    const parts = [];
    let bad = false;
    if (o && o.state === "connected" && o.stream) {
      const perf = o.perf || {}, st = o.stream;
      if (st.active) { // hors live, le compte des images perdues d'OBS ne dit rien d'utile
        const lost = (st.skipped || 0) + (perf.encoderSkipped || 0) + (perf.renderSkipped || 0);
        bad = (o.alerts || []).length > 0 || pct(st.skipped, st.total) + pct(perf.encoderSkipped, perf.encoderTotal) + pct(perf.renderSkipped, perf.renderTotal) >= 1;
        parts.push(kbps(o.bitrate.now), nf(lost, 0) + (lost > 1 ? " images perdues" : " image perdue"));
      }
      parts.push("OBS : " + nf(perf.cpu, 1) + " % du processeur");
      if ((o.record || {}).active) parts.push("enregistrement en cours");
    } else if (o && o.enabled) parts.push("OBS non connecté");
    techSum.textContent = parts.join(" · ");
    techSum.classList.toggle("ko", bad);
  }

  const clock = (ms) => {
    const t = Math.floor(ms / 1000);
    return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, "0")).join(":");
  };
  const kbps = (n) => (n >= 1000 ? nf(n / 1000, 2) + " Mb/s" : nf(n, 0) + " kb/s");
  const pct = (a, b) => (b ? (100 * a) / b : 0);
  let obsWasLive = null, perfectShown = false, liveBase = null, recBase = null, helpKey = null;

  // Alertes du live (core/stream-health.js) : la plus grave en haut de l'accueil, les autres à la suite.
  let alertKey = "";
  function renderAlerts(list) {
    const key = JSON.stringify(list);
    if (key === alertKey) return; // rien de neuf : pas relu par un lecteur d'écran
    const known = alertKey ? JSON.parse(alertKey) : [];
    alertKey = key;
    const card = document.getElementById("live-alert"), a = list[0];
    card.hidden = !a;
    if (!a) return;
    const detail = (x) => (x.value == null ? "" : x.id === "bitrate" ? ` : ${x.value} % du débit habituel` : ` : ${nf(x.value, 1)} % en 30 s`);
    card.className = "obs-state tone-" + a.level;
    document.getElementById("live-alert-title").textContent = a.title + detail(a);
    document.getElementById("live-alert-help").textContent = a.help + (list.length > 1 ? " Aussi : " + list.slice(1).map((x) => "« " + x.title + " »" + detail(x)).join(", ") + "." : "");
    if (!known.some((x) => x.id === a.id)) HarkDom.toast("triangle-exclamation-point", a.title, a.help);
  }

  function renderObs(o) {
    tellLive("obs", o?.state === "connected" && o.stream?.active);
    renderAlerts((o && o.alerts) || []);
    const S = (window.HarkObs && HarkObs.STATES) || {};
    const connected = o && o.state === "connected" && o.stream;
    const dot = document.getElementById("obs-alert");
    if (dot) dot.hidden = !(o && o.enabled && ["unreachable", "password", "auth-failed", "unsupported"].includes(o.state));
    obsLive.classList.toggle("on-air", !!(connected && o.stream.active));
    obsLiveTag.textContent = connected ? (o.version && o.version.obs ? "OBS " + o.version.obs : "OBS") : "Non connecté";
    obsLiveTag.classList.toggle("off", !connected);

    if (!connected) {
      // Pas d'OBS : on explique quoi faire, dans les détails techniques (reconstruit seulement si l'état change).
      const key = o ? o.state + ":" + o.enabled : "none";
      if (helpKey === key) return;
      helpKey = key;
      const st = S[o ? o.state : "unreachable"] || { icon: "unplug", title: "OBS injoignable", help: "" };
      obsRow.hidden = true;
      obsHelp.hidden = false;
      const title = h("div", "obs-help-title");
      title.append(ico("obs-help-ico", st.icon), h("b", null, st.title));
      const actions = h("div", "obs-help-actions");
      const cfg = Object.assign(h("a", "btn small primary", "Configurer"), { href: "#obs" });
      actions.append(cfg);
      if (o && o.enabled && o.state !== "connecting") {
        const retry = h("button", "btn small", "Réessayer");
        retry.dataset.icon = "refresh-cw";
        retry.type = "button";
        retry.addEventListener("click", () => { retry.disabled = true; HarkObs.reconnect().finally(() => setTimeout(refresh, 1500)); });
        actions.append(retry);
      }
      obsHelp.replaceChildren(title, h("p", null, st.help), actions);
      liveBase = recBase = null;
      obsWasLive = null;
      return;
    }

    helpKey = null;
    obsRow.hidden = false;
    obsHelp.hidden = true;
    const st = o.stream, rec = o.record || {}, perf = o.perf || {};
    // Toasts : début du live, et un succès après une heure sans image perdue.
    if (obsWasLive === false && st.active && window.HarkShell) HarkShell.toast("radio", "C'est parti !", "Le live est lancé. Bon stream !");
    if (st.active && st.duration >= 3600000 && st.skipped === 0 && !perfectShown && window.HarkShell) {
      perfectShown = true;
      HarkShell.toast("gem", "Succès débloqué", "Stream parfait : une heure sans aucune image perdue.");
    }
    obsWasLive = st.active;
    liveBase = st.active && st.duration != null ? { ms: st.duration, at: Date.now() } : null;
    recBase = rec.active && !rec.paused ? { ms: rec.duration, at: Date.now() } : null;

    const state = h("div", "on-air-state");
    state.append(h("span", "dot"), h("b", null, st.active ? (st.reconnecting ? "Reconnexion…" : "En direct") : "Hors ligne"));
    const timer = h("div", "on-air-time", !st.active ? "00:00:00" : liveBase ? clock(st.duration) : "--:--:--");
    if (st.active && !liveBase) timer.title = "Début du live inconnu : Hark! le demande à Twitch";
    timer.id = "obs-live-time";
    const rows = h("ul", "obs-facts");
    const fact = (k, v, id) => { const li = h("li"); const val = h("b", null, v); if (id) val.id = id; li.append(h("span", null, k), val); rows.append(li); };
    fact("Enregistrement", rec.active ? (rec.paused ? "en pause · " : "● REC · ") + clock(rec.duration) : "non", "obs-rec-time");
    fact("Scène", o.scene || "—");
    fact("Images / s", nf(perf.fps, 1) + " · rendu " + nf(perf.renderTime, 1) + " ms");
    fact("OBS", nf(perf.cpu, 1) + " % CPU · " + nf(perf.memory, 0) + " Mo");
    obsLiveBody.replaceChildren(state, timer, rows);

    // Débit
    const b = o.bitrate;
    rateNow.replaceChildren(st.active ? kbps(b.now) : "—");
    rateSub.textContent = st.active ? "moyenne " + kbps(b.avg) + " · pointe " + kbps(b.max) : "Lance ton live dans OBS pour voir le débit.";
    sparkline(rateSpark, [{ values: o.history.map((x) => x.kbps), color: "var(--c2)", area: true }]);
    const cg = Math.round(st.congestion * 100);
    congBar.style.width = cg + "%";
    congBar.style.background = cg < 15 ? "var(--ok)" : cg < 50 ? "var(--c4)" : "var(--ko)";
    congLabel.textContent = st.active ? cg + " %" : "—";

    // Santé : images perdues par le réseau, ratées par l'encodeur, ratées au rendu.
    const net = pct(st.skipped, st.total), enc = pct(perf.encoderSkipped, perf.encoderTotal), ren = pct(perf.renderSkipped, perf.renderTotal);
    const ok = Math.max(0, 100 - net - enc - ren);
    health.donut.set([
      { value: ok / 100, color: "var(--c5)" }, { value: net / 100, color: "var(--c3)" },
      { value: enc / 100, color: "var(--c4)" }, { value: ren / 100, color: "var(--c7)" },
    ]);
    health.donut.value.replaceChildren(nf(ok, ok >= 99.95 ? 0 : 1), h("small", null, " %"));
    health.donut.sub.textContent = "images OK";
    legend(health.side, [
      { name: "Réseau", val: nf(st.skipped, 0), title: nf(net, 2) + " % des images", color: "var(--c3)" },
      { name: "Encodeur", val: nf(perf.encoderSkipped, 0), title: nf(enc, 2) + " % des images", color: "var(--c4)" },
      { name: "Rendu", val: nf(perf.renderSkipped, 0), title: nf(ren, 2) + " % des images", color: "var(--c7)" },
    ]);
  }

  // Chronos du live et de l'enregistrement, mis à jour chaque seconde entre deux relevés.
  setInterval(() => {
    const lt = document.getElementById("obs-live-time");
    if (lt && liveBase) lt.textContent = clock(liveBase.ms + Date.now() - liveBase.at);
    const rt = document.getElementById("obs-rec-time");
    if (rt && recBase) rt.textContent = "● REC · " + clock(recBase.ms + Date.now() - recBase.at);
  }, 1000);

  // --- Mise à jour ---
  let uptimeBase = null, uptimeAt = 0, lastLevel = 0, timer = null, every = 5000;

  function render(s) {
    every = s.every || 5000;
    uptimeBase = s.uptime; uptimeAt = Date.now();

    // Tuiles
    document.getElementById("kpi-plugins").textContent = s.plugins.length;
    const ev = document.getElementById("kpi-events");
    ev.replaceChildren(nf(s.events.total, 0) + " ", h("small", null, nf(s.events.perMinute, 0) + "/min"));
    document.getElementById("kpi-live").textContent = s.twitch.eventSub;
    renderObs(s.obs);
    renderSummary(s.obs);

    // Processeur : Hark!, autres programmes, libre
    const other = Math.max(0, s.cpu.system - s.cpu.hark);
    cpu.donut.set([{ value: s.cpu.hark / 100, color: "var(--c1)" }, { value: other / 100, color: "var(--c2)" }]);
    cpu.donut.value.replaceChildren(nf(s.cpu.system, 0), h("small", null, " %"));
    cpu.donut.sub.textContent = s.cpu.cores + " cœurs";
    legend(cpu.side, [
      { name: "Hark!", val: nf(s.cpu.hark) + " %", color: "var(--c1)" },
      { name: "Autres", val: nf(other) + " %", color: "var(--c2)" },
      { name: "Libre", val: nf(100 - s.cpu.system) + " %", color: "var(--line-strong)" },
    ]);
    sparkline(cpu.spark, [
      { values: s.history.map((x) => x.cpu), color: "var(--c2)", max: 100, area: true },
      { values: s.history.map((x) => x.hark), color: "var(--c1)", max: 100 },
    ]);

    // Mémoire de l'ordinateur
    const m = s.memory, harkMem = m.core + m.plugins, used = m.total - m.free;
    mem.donut.set([{ value: harkMem / m.total, color: "var(--c1)" }, { value: Math.max(0, used - harkMem) / m.total, color: "var(--c3)" }]);
    mem.donut.value.replaceChildren(nf((100 * used) / m.total, 0), h("small", null, " %"));
    mem.donut.sub.textContent = "sur " + bytes(m.total);
    legend(mem.side, [
      { name: "Hark!", val: bytes(harkMem), color: "var(--c1)" },
      { name: "Autres", val: bytes(Math.max(0, used - harkMem)), color: "var(--c3)" },
      { name: "Libre", val: bytes(m.free), color: "var(--line-strong)" },
    ]);
    sparkline(mem.spark, [{ values: s.history.map((x) => x.mem), color: "var(--c1)", area: true }]);

    // Hark! en détail : le cœur et chaque plugin
    const parts = [{ name: "Cœur de Hark!", icon: "settings", memory: m.core, cpu: s.cpu.core }, ...s.plugins.map((p) => ({ ...p, name: p.name }))];
    const total = parts.reduce((n, p) => n + p.memory, 0) || 1;
    hark.donut.set(parts.map((p, i) => ({ value: p.memory / total, color: COLORS[i % COLORS.length] })));
    hark.donut.value.replaceChildren(nf(total / 1048576, 0), h("small", null, " Mo"));
    hark.donut.sub.textContent = parts.length + " processus";
    legend(hark.side, parts.map((p, i) => ({ icon: p.icon, name: p.name, val: bytes(p.memory), color: COLORS[i % COLORS.length] })));
    const busiest = parts.slice().sort((a, b) => b.cpu - a.cpu)[0];
    hark.foot.replaceChildren(h("span", null, "Le plus actif"), Object.assign(h("b"), { textContent: busiest ? busiest.name + " · " + nf(busiest.cpu) + " %" : "—" }));

    // Événements par type
    const types = Object.entries(s.events.byType).sort((a, b) => b[1] - a[1]);
    const evTotal = s.events.total || 1;
    events.donut.set(types.map(([, n], i) => ({ value: n / evTotal, color: COLORS[i % COLORS.length] })));
    events.donut.value.textContent = nf(s.events.total, 0);
    events.donut.sub.textContent = "reçus";
    legend(events.side, types.slice(0, 6).map(([t, n], i) => {
      const [icon, label] = EVENTS[t] || ["zap", t];
      return { icon, name: label, val: nf(n, 0), color: COLORS[i % COLORS.length] };
    }));
    sparkline(events.spark, [{ values: s.history.map((x) => x.events), color: "var(--c4)", area: true }]);

    // Hype-mètre
    const pm = s.events.perMinute;
    let level = 0;
    HYPE.forEach((l, i) => { if (pm >= l.min) level = i; });
    const L = HYPE[level];
    hype.donut.set([{ value: Math.min(1, Math.log10(1 + pm) / Math.log10(151)), color: L.color }]);
    hype.donut.value.replaceChildren(nf(pm, 0));
    hype.donut.sub.textContent = "par minute";
    hypeLevel.textContent = L.label;
    hypeLevel.dataset.icon = L.icon;
    hypeLevel.style.color = L.color;
    hypeDesc.textContent = L.desc;
    hypeSteps.style.setProperty("--hc", L.color);
    [...hypeSteps.children].forEach((sp, i) => sp.classList.toggle("on", i < level));
    hype.card.classList.toggle("legendary", level === HYPE.length - 1);
    if (level >= 3 && level > lastLevel && window.HarkShell) HarkShell.toast(L.icon, "Succès débloqué", "« " + L.label + " » : " + L.desc);
    lastLevel = level;
  }

  // Durée de la session, mise à jour chaque seconde entre deux relevés.
  setInterval(() => {
    if (uptimeBase == null) return;
    document.getElementById("kpi-uptime").textContent = duration(uptimeBase + (Date.now() - uptimeAt) / 1000);
  }, 1000);

  const pane = root.closest(".home-pane"); // les cartes changent de place (assets/home/layout.js) : c'est le volet qui compte
  // Les détails techniques peuvent être dans Paramètres › Serveur.
  const visible = () => !document.hidden && [pane || root, techBox.closest(".home-pane")].some((p) => p && !p.closest("[hidden]"));

  async function refresh() {
    clearTimeout(timer);
    if (!visible()) return;
    await Promise.allSettled([HarkDom.get("/api/stats").then(render), HarkDom.get("/api/channel").then(renderChannel)]);
    timer = setTimeout(refresh, every);
  }

  document.addEventListener("visibilitychange", () => { if (visible()) refresh(); });
  window.addEventListener("hark-tab", () => { if (visible()) refresh(); });
  refresh();
})();
