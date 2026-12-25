// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Objectifs » : un objectif par carte (progression et + / − toujours visibles, réglages dépliables en
// encadrés : source, paliers, chat, affichage), puis le style de l'overlay.
const { el } = HarkForms;
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const frame = document.getElementById("frame");
const SOURCES = [
  ["follows", "💜 Followers"], ["subs", "⭐ Abonnés"], ["bits", "💎 Bits"], ["tipeee", "💸 Dons Tipeee"],
  ["twitch", "🟣 Objectif créé sur Twitch"], ["counter", "🔢 Un compteur"], ["manual", "✋ À la main"],
];
const MODES = {
  follows: [["session", "Depuis le début du live"], ["total", "Total de la chaîne"]],
  subs: [["session", "Depuis le début du live"], ["total", "Total de la chaîne"]],
  bits: [["session", "Depuis le début du live"]],
  tipeee: [["session", "Depuis le début du live"], ["month", "Ce mois-ci"], ["since", "Depuis une date"], ["total", "Depuis toujours (13 mois gardés)"]],
  counter: [["value", "Son total"], ["session", "Sa valeur du live"]],
};
const TWITCH_TYPES = [
  ["any", "Le premier objectif actif"], ["follow", "Followers"], ["subscription", "Abonnés (en points)"], ["subscription_count", "Abonnés (nombre)"],
  ["new_subscription", "Nouveaux abonnés (points)"], ["new_subscription_count", "Nouveaux abonnés (nombre)"], ["new_bit", "Bits"], ["new_cheerer", "Nouveaux cheerers"],
];
const NEEDS = { counter: "compteurs", tipeee: "tipeee" };
const MSG_VARS = ["label", "current", "target", "restant", "pourcent", "palier", "atteint", "niveau"];
const ADJUSTABLE = (g) => g.source === "manual" || (["follows", "subs", "bits"].includes(g.source) && g.mode === "session");
let goals = [];
let live = {}; // id → état publié par le serveur (current, target…)
let counters = [];
let deps = [];
let twitch = { goals: [], scope: null };
let saveTimer = null;
const openIds = new Set();
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };
const fmt = (g, n) => (n ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + (g.money ? " €" : "");
const depOk = (id) => !!deps.find((d) => d.id === id)?.ok;

function saveSoon() {
  setStatus("Modifications en cours…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 500);
}
async function saveNow() {
  clearTimeout(saveTimer);
  try {
    const saved = await Hark.api("config", goals);
    saved.forEach((g, i) => { if (goals[i]) goals[i].id = g.id; });
    setStatus("✓ Objectifs enregistrés", "ok");
  } catch (err) { setStatus("Erreur : " + err.message, "err"); }
}
async function adjust(body) {
  await saveNow();
  try { onGoals(await Hark.api("adjust", body)); } catch (err) { setStatus("Objectifs : " + err.message, "err"); }
}

function messageField(g, key, placeholder) {
  const input = el("input", { type: "text", value: g[key] || "", spellcheck: "false", placeholder, maxlength: 300 });
  const check = el("div", { class: "tpl-check" });
  const validate = () => {
    const { errors, unknown } = HarkTemplate.check(input.value, MSG_VARS);
    check.replaceChildren(...errors.map((e) => el("div", { class: "tpl-err", text: "⚠ " + e })),
      ...(unknown.length ? [el("div", { class: "tpl-warn", text: "Inconnu (écrit tel quel) : " + unknown.join(" ") })] : []));
  };
  input.addEventListener("input", () => { g[key] = input.value; validate(); saveSoon(); });
  validate();
  return [input, check];
}

// Ce qu'on montre sous la barre de la carte : valeur, palier, source.
function progress(g, box) {
  const v = live[g.id];
  const bar = el("i", { style: "width:" + (v ? v.pct : 0) + "%" });
  const meta = [];
  if (v) {
    meta.push(el("b", { text: `${fmt(v, v.current)} / ${fmt(v, v.target)}` }), el("span", { text: v.pct + " %" }));
    if (v.steps > 1 || v.level) meta.push(el("span", { text: `palier ${Math.min(v.level + 1, v.steps)} / ${v.steps}` + (v.done ? " ✓" : "") }));
    if (v.next) meta.push(el("span", { text: "→ " + v.next }));
    if (v.missing) meta.push(el("span", { class: "warn", text: g.source === "counter" ? "compteur introuvable" : g.source === "twitch" ? "aucun objectif actif sur Twitch" : "source indisponible" }));
    else if (!v.known) meta.push(el("span", { class: "warn", text: "pas encore relu" }));
    if (v.test) meta.push(el("span", { text: "(test)" }));
  }
  box.replaceChildren(el("div", { class: "bar" }, [bar]), el("div", { class: "meta" }, meta));
}

function card(g, i) {
  const set = (k, v, redraw) => { g[k] = v; saveSoon(); if (redraw) { render(); } else if (k === "label") nameToggle(); };
  const text = (k, attrs = {}) => {
    const x = el("input", { type: "text", value: g[k] ?? "", spellcheck: "false", ...attrs });
    x.addEventListener("input", () => set(k, x.value));
    return x;
  };
  const check = (k, label, redraw) => {
    const x = el("input", { type: "checkbox" });
    x.checked = !!g[k];
    x.addEventListener("change", () => set(k, x.checked, redraw));
    return el("label", { class: "check" }, [x, label]);
  };
  const select = (k, options, redraw) => {
    const x = el("select", {}, options.map(([v, t]) => el("option", { value: v, text: t })));
    x.value = g[k];
    x.addEventListener("change", () => set(k, x.value, redraw));
    return x;
  };
  const button = (label, title, fn, cls = "btn") => {
    const b = el("button", { type: "button", class: cls, text: label, title });
    b.addEventListener("click", fn);
    return b;
  };
  const box = (title, children) => el("div", { class: "og-box" }, [el("div", { class: "og-box-title", text: title }), ...children]);

  const fc = el("fieldset", { class: "og-card" + (g.enabled ? "" : " off") });
  fc.dataset.id = g.id;
  const toggle = button("▸", "Afficher / masquer les réglages", () => setOpen(body.hidden), "btn icon og-toggle");
  const label = text("label", { class: "lbl", maxlength: 60, placeholder: "Titre", "aria-label": "Titre de l'objectif" });
  const prog = el("div", { class: "og-progress" });
  progress(g, prog);
  const tools = [];
  if (ADJUSTABLE(g)) {
    tools.push(button("−", "Retirer 1", () => adjust({ goal: g.id, delta: -1 }), "btn icon"),
      button("+", "Ajouter 1", () => adjust({ goal: g.id, delta: 1 }), "btn icon"));
  }
  const del = button("", "Supprimer", () => { if (confirm("Supprimer « " + (g.label || "cet objectif") + " » ?")) { goals.splice(i, 1); render(); saveSoon(); } }, "btn icon danger");
  del.dataset.icon = "trash";
  const onOff = el("input", { type: "checkbox", title: "Activer / désactiver" });
  onOff.checked = g.enabled;
  onOff.addEventListener("change", () => { g.enabled = onOff.checked; fc.classList.toggle("off", !g.enabled); saveSoon(); });
  fc.append(el("div", { class: "og-head" }, [toggle, onOff, el("span", { class: "og-icon", text: g.icon || "🎯" }), label, prog, ...tools, del]));

  const body = el("div", { class: "og-body" });
  function nameToggle() { toggle.setAttribute("aria-label", (body.hidden ? "Afficher" : "Masquer") + " les réglages : " + g.label); }
  const setOpen = (open) => {
    if (open && !body.childElementCount) fill();
    body.hidden = !open;
    fc.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    nameToggle();
    if (open) openIds.add(g.id); else openIds.delete(g.id);
  };
  fc.append(body);
  setOpen(openIds.has(g.id));
  return fc;

  function fill() {
    // --- Source ---
    const src = el("div", { class: "og-grid" });
    const srcSelect = el("select", {}, SOURCES.map(([v, t]) => el("option", { value: v, text: t })));
    srcSelect.value = g.source;
    srcSelect.addEventListener("change", () => {
      g.source = srcSelect.value;
      g.mode = (MODES[g.source] || [[""]])[0][0];
      saveSoon(); render();
    });
    src.append(el("label", {}, ["Ce qui fait avancer la barre", srcSelect]));
    if (MODES[g.source]) src.append(el("label", {}, ["Compter", select("mode", MODES[g.source], true)]));
    if (g.source === "subs") src.append(check("subPoints", "Compter en points comme Twitch (niveau 2 = 2, niveau 3 = 6)"));
    if (g.source === "tipeee" && g.mode === "since") {
      const d = el("input", { type: "date", value: g.since });
      d.addEventListener("change", () => set("since", d.value));
      src.append(el("label", {}, ["Depuis le", d]));
    }
    if (g.source === "counter") {
      const opts = [["", "— Choisir un compteur —"], ...counters.map((c) => [c.id, (c.icon ? c.icon + " " : "") + c.label])];
      if (g.counter && !counters.some((c) => c.id === g.counter)) opts.push([g.counter, `« ${g.counter} » (introuvable)`]);
      src.append(el("label", {}, ["Compteur", select("counter", opts, true)]));
    }
    if (g.source === "twitch") {
      src.append(el("label", {}, ["Objectif Twitch suivi", select("twitchType", TWITCH_TYPES, true)]));
      const actifs = twitch.goals.length ? "Actifs sur Twitch : " + twitch.goals.map((t) => `${t.description || t.type} (${t.current} / ${t.target})`).join(", ")
        : "Aucun objectif actif sur Twitch (tableau de bord Twitch › Objectifs).";
      src.append(el("p", { class: "help wide", text: twitch.scope === false
        ? "Il faut reconnecter ton compte Twitch (accueil de Hark!) pour que Hark! puisse lire tes objectifs Twitch."
        : actifs + " Le seuil vient de Twitch : les paliers ci-dessous ne servent pas." }));
    }
    const need = NEEDS[g.source];
    if (need && !depOk(need)) {
      src.append(el("p", { class: "help wide tpl-warn", text: `Il faut l'outil ${need === "tipeee" ? "Tipeee" : "Compteurs"} (installé et actif) pour cette source.` }));
    }
    if (g.source === "manual") src.append(el("p", { class: "help wide", text: "Il avance avec + / − ici et sur l'accueil." }));
    const adj = [];
    if (ADJUSTABLE(g)) {
      const setTo = el("input", { type: "number", min: 0, placeholder: "valeur", "aria-label": "Nouvelle valeur" });
      adj.push(el("div", { class: "og-row" }, [setTo,
        button("Fixer", "Mettre l'objectif à cette valeur", () => { if (setTo.value !== "") adjust({ goal: g.id, set: Number(setTo.value) }); })]));
    }

    // --- Paliers ---
    const steps = el("div", { class: "og-steps" });
    const drawSteps = () => {
      const lvl = live[g.id]?.level || 0;
      steps.replaceChildren(...g.steps.map((s, k) => {
        const at = el("input", { type: "number", min: 1, step: "any", value: s.at, "aria-label": "Seuil" });
        at.addEventListener("change", () => { s.at = Math.max(1, Number(at.value) || 1); g.steps.sort((a, b) => a.at - b.at); saveSoon(); drawSteps(); });
        const txt = el("input", { type: "text", value: s.text, maxlength: 60, placeholder: "Récompense (facultatif) : je chante une chanson", "aria-label": "Récompense" });
        txt.addEventListener("input", () => { s.text = txt.value; saveSoon(); });
        const rm = button("", "Retirer ce palier", () => { g.steps.splice(k, 1); saveSoon(); drawSteps(); }, "btn icon danger");
        rm.dataset.icon = "trash";
        rm.disabled = g.steps.length < 2;
        return el("div", { class: "og-step" + (k < lvl ? " reached" : "") }, [el("span", { class: "n", text: (k < lvl ? "✓" : k + 1) }), at, txt, rm]);
      }));
    };
    drawSteps();
    const addStep = button("+ Palier", "Ajouter un seuil après le dernier", () => {
      const last = g.steps[g.steps.length - 1]?.at || 0;
      const prev = g.steps[g.steps.length - 2]?.at || 0;
      g.steps.push({ at: last + Math.max(1, last - prev || last || 10), text: "" });
      saveSoon(); drawSteps();
    });
    const repeat = el("input", { type: "number", min: 0, step: "any", value: g.repeat || "", placeholder: "non", "aria-label": "Ensuite tous les" });
    repeat.addEventListener("input", () => set("repeat", Math.max(0, Number(repeat.value) || 0)));
    const [announce, announceCheck] = messageField(g, "announce", "🎉 {label} : palier atteint ({target}) ! {atteint}");

    const icon = text("icon", { maxlength: 8, placeholder: "🎯" });
    icon.addEventListener("input", () => { fc.querySelector(".og-icon").textContent = icon.value || "🎯"; });
    const address = location.origin + Hark.base + "/goal.html?goal=" + encodeURIComponent(g.id);
    const url = el("code", { text: address });
    const copy = button("Copier", "Copier l'adresse de la source OBS", () => navigator.clipboard.writeText(address)
      .then(() => setStatus("✓ Adresse copiée : colle-la dans une source « Navigateur » d'OBS", "ok"), () => setStatus("Copie impossible : sélectionne l'adresse à la main", "err")));

    body.append(
      box("Source", [src, ...adj]),
      box("Paliers", [steps, el("div", { class: "og-row" }, [addStep, el("span", { text: "puis tous les" }), repeat, el("span", { text: "de plus, sans fin" })]),
        el("p", { class: "help", text: "Seuil franchi : la barre passe au suivant et célèbre à l'écran. Un seul palier = un objectif simple." })]),
      box("Chat", [el("div", { class: "og-grid" }, [
        el("label", { class: "wide" }, ["Message quand un palier est franchi (vide = aucun)", announce, announceCheck]),
      ])]),
      box("Affichage", [el("div", { class: "og-grid" }, [
        el("label", {}, ["Icône (emoji)", icon]),
        check("home", "Afficher sur l'accueil"),
        el("div", { class: "og-url wide" }, [el("span", { class: "help", text: "Source OBS :" }), url, copy]),
      ])]),
    );
  }
}

function render() {
  listEl.replaceChildren(...goals.map(card));
}
// Valeurs en direct : on met à jour les barres sans redessiner les cartes (saisie en cours).
function onGoals(snap) {
  live = Object.fromEntries((snap.goals || []).map((g) => [g.id, g]));
  for (const fc of listEl.querySelectorAll(".og-card")) {
    const g = goals.find((x) => x.id === fc.dataset.id);
    const box = fc.querySelector(".og-progress");
    if (g && box) progress(g, box);
  }
  document.getElementById("session-start").textContent = snap.sessionStart
    ? "Live compté depuis le " + new Date(snap.sessionStart).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "";
}

document.getElementById("add").addEventListener("click", async () => {
  const g = { id: "", label: "Nouvel objectif", icon: "🎯", enabled: true, source: "manual", mode: "manual", steps: [{ at: 10, text: "" }], repeat: 0, announce: "", home: true };
  goals.push(g);
  await saveNow();
  openIds.add(g.id);
  render();
});
document.getElementById("reset-session").addEventListener("click", () => {
  if (confirm("Remettre à zéro les followers, abonnés, bits et dons comptés depuis le début du live ?")) adjust({ reset: true });
});

async function loadLists() {
  deps = await Hark.dependencies().catch(() => []);
  counters = await Hark.api("counters").catch(() => []);
  twitch = await Hark.api("twitch").catch(() => ({ goals: [], scope: null }));
}
Promise.all([Hark.api("config"), Hark.api("goals"), loadLists()]).then(([cfg, snap]) => {
  goals = cfg;
  onGoals(snap);
  render();
  setStatus("Les modifications sont enregistrées automatiquement");
}).catch((err) => setStatus(err.message, "err"));
Hark.on("goals", onGoals);
Hark.on("dependencies", () => loadLists().then(render));

// --- Réglages communs et style de l'overlay -----------------------------------------------------
HarkForms.mount({
  form: document.getElementById("form"),
  status: statusEl,
  collapsible: true,
  previews: () => [frame],
  schema: [
    { legend: "Général", fields: [
      { key: "autoReset", label: "Remettre le live à zéro au début de chaque live", type: "checkbox" },
      { key: "command", label: "Commande du chat", type: "text", placeholder: "!objectif", help: "Donne où en sont les objectifs activés. Vide = pas de commande." },
      { key: "commandText", label: "Réponse (pour chaque objectif)", type: "text", showIf: (s) => !!s.command, help: "Les objectifs sont séparés par « · »." },
    ]},
    { legend: "Texte", fields: [
      { key: "labelTemplate", label: "Texte de la barre", type: "text", help: "Ex : « {label} — encore {restant} ! ». Vide = le titre seul." },
      { key: "doneText", label: "Texte quand c'est atteint", type: "text", help: "Vide = le texte de la barre reste affiché" },
      { key: "showIcon", label: "Afficher l'icône", type: "checkbox" },
      { key: "showNumbers", label: "Afficher « 12 / 20 »", type: "checkbox" },
      { key: "showPercent", label: "Afficher le pourcentage", type: "checkbox" },
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille du texte (px)", type: "range", min: 10, max: 60 },
      { key: "textColor", label: "Couleur du texte", type: "color", gradient: true },
    ]},
    { legend: "Barre", fields: [
      { key: "style", label: "Disposition", type: "select", options: [["barre", "Texte dans la barre"], ["dessus", "Texte au-dessus"], ["fin", "Barre fine, texte au-dessus"]] },
      { key: "barColor", label: "Couleur de la barre", type: "color", gradient: { mode: "barMode", second: "barColor2", angle: "barAngle" } },
      { key: "trackColor", label: "Couleur du fond", type: "color", gradient: true },
      { key: "trackOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      { key: "height", label: "Hauteur (px)", type: "range", min: 12, max: 120 },
      { key: "barScale", label: "Longueur de la barre", type: "select", options: [["palier", "Jusqu'au prochain palier"], ["tous", "Jusqu'au dernier palier (avec repères)"]] },
      { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 60 },
    ]},
    { legend: "Animations", fields: [
      { key: "fillAnim", label: "Quand la barre avance", type: "select", options: [["glisse", "Elle glisse (et un reflet passe)"], ["ressort", "Elle rebondit"], ["compte", "Les nombres défilent"], ["aucune", "Aucune animation"]] },
      { key: "celebrate", label: "Célébrer quand un palier est franchi", type: "checkbox" },
      { key: "celebration", label: "Célébration", type: "select", options: [["brille", "La barre brille"], ["confettis", "Confettis"], ["les-deux", "Confettis et barre qui brille"]], showIf: (s) => s.celebrate },
      { key: "celebrateSeconds", label: "Durée (s)", type: "range", min: 2, max: 20, showIf: (s) => s.celebrate },
      { key: "doneSound", label: "Son", type: "media", accept: "audio/*,.mp3,.ogg,.wav,.m4a", showIf: (s) => s.celebrate },
      { key: "doneVolume", label: "Volume (%)", type: "range", min: 0, max: 100, showIf: (s) => s.celebrate && s.doneSound },
    ]},
    { legend: "CSS personnalisé", fields: [
      { key: "customCss", type: "textarea", wide: true, placeholder: ".goal-label { text-transform: uppercase; }",
        help: "Classes : .goal, .goal.done, .goal.celebrating, .goal-track, .goal-fill, .goal-mark, .goal-text, .goal-icon, .goal-label, .goal-count, .confetti" },
    ]},
  ],
});
