// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglets « Commandes » (commands.html) et « Messages auto » (timers.html) du panel.
// Tout est enregistré par le plugin dans commands.json, via Hark.api("commands").
const { el } = HarkForms;
const FORM_COMMANDS = document.getElementById("form-commands");
const FORM_TIMERS = document.getElementById("form-timers");
const statusEl = document.getElementById("status");

function setStatus(text, cls = "") {
  statusEl.textContent = text;
  statusEl.className = "hark-status " + cls;
}

let cmds = null;
let cmdDefaults = null;
let cmdFilter = "";
let cmdSaveTimer = null;
const openCards = new WeakSet(); // commandes dont les réglages sont dépliés
const PERM_OPTIONS = [
  ["everyone", "Tout le monde"], ["subscriber", "Abonnés et plus"], ["vip", "VIP et plus"],
  ["moderator", "Modos et streamer"], ["broadcaster", "Streamer uniquement"],
];

async function loadCommands() {
  try {
    const data = await Hark.api("commands");
    cmdDefaults = data.defaults;
    const { defaults: _d, ...rest } = data;
    cmds = { counts: {}, ...rest };
    if (FORM_COMMANDS) buildCommands();
    if (FORM_TIMERS) buildTimers();
    setStatus("Les modifications sont enregistrées automatiquement");
  } catch (err) {
    setStatus("Commandes indisponibles : " + err.message, "err");
  }
}

function saveCommandsSoon(extra = {}) {
  setStatus("Modifications en cours…");
  clearTimeout(cmdSaveTimer);
  cmdSaveTimer = setTimeout(() => saveCommandsNow(extra), 400);
}

async function saveCommandsNow(extra = {}) {
  try {
    // Chaque onglet n'envoie que sa partie : l'autre onglet peut être ouvert en même temps.
    const part = FORM_COMMANDS
      ? { enabled: cmds.enabled, list: cmds.list, sendGap: cmds.sendGap, rateMax: cmds.rateMax, queueMax: cmds.queueMax }
      : { timersEnabled: cmds.timersEnabled, timersOffline: cmds.timersOffline, timerGap: cmds.timerGap, timers: cmds.timers,
          timersMode: cmds.timersMode, rotationInterval: cmds.rotationInterval, rotationMinLines: cmds.rotationMinLines };
    const saved = await Hark.api("commands", { ...part, ...extra });
    cmds.counts = saved.counts;
    // Le serveur normalise les noms (minuscules, « ! ») : on reprend sa version sans redessiner le champ en cours.
    if (FORM_COMMANDS) saved.list.forEach((c, i) => { if (cmds.list[i]) cmds.list[i].id = c.id; });
    if (FORM_TIMERS) saved.timers.forEach((t, i) => { if (cmds.timers[i]) cmds.timers[i].id = t.id; });
    if (FORM_COMMANDS) markDuplicates();
    setStatus(FORM_COMMANDS ? "✓ Commandes enregistrées" : "✓ Messages auto enregistrés", "ok");
  } catch (err) {
    setStatus("Erreur d'enregistrement : " + err.message, "err");
  }
}

const triggerOf = s => { const t = String(s || "").trim().toLowerCase().split(/\s+/)[0] || ""; return t && !t.startsWith("!") ? "!" + t : t; };

function markDuplicates() {
  const seen = new Map();
  const others = new Map((extras.others || []).map((o) => [o.name, o.pluginName]));
  document.querySelectorAll(".cmd-card").forEach(card => { card.classList.remove("dup"); card.removeAttribute("title"); });
  cmds.list.forEach((c, i) => {
    const card = document.querySelector(`.cmd-card[data-index="${i}"]`);
    for (const t of [c.name, ...String(c.aliases).split(/[\s,]+/)].map(triggerOf).filter(Boolean)) {
      if (others.has(t)) { card?.classList.add("dup"); card?.setAttribute("title", t + " : déjà une commande du plugin " + others.get(t)); }
      if (seen.has(t) && seen.get(t) !== i) card?.classList.add("dup");
      else seen.set(t, i);
    }
  });
}

function buildCommands() {
  const form = FORM_COMMANDS;
  form.innerHTML = "";

  const enabled = el("input", { type: "checkbox", role: "switch", id: "cmd-enabled" });
  enabled.checked = cmds.enabled;
  enabled.addEventListener("change", () => { cmds.enabled = enabled.checked; saveCommandsSoon(); });
  form.append(HarkForms.group("Général", [
    el("div", { class: "row" }, [el("label", { for: "cmd-enabled", text: "Activer les commandes" }), enabled]),
    el("div", { class: "row wide" }, [el("div", { class: "help info",
      text: "Le serveur lit le chat et répond avec ton compte Twitch. Les modos et toi n'êtes pas soumis aux délais. " +
        "Pour masquer les commandes de l'overlay du chat, coche « Masquer les commandes !xxx » dans l'onglet Chat (plugin Chat). " +
        "Un nom encadré de rouge est déjà pris par une autre commande (nom ou alias, ici ou dans un autre plugin) : une seule répond." })]),
  ], { open: true }));
  // Anti-spam : file d'envoi commune aux réponses et aux messages auto.
  const numSetting = (key, label, help, min, max, step = 1) => {
    const input = el("input", { type: "number", id: "cmd-" + key, min, max, step, value: cmds[key] });
    input.addEventListener("input", () => {
      const n = Number(input.value);
      if (input.value !== "" && Number.isFinite(n)) { cmds[key] = Math.min(max, Math.max(min, n)); saveCommandsSoon(); }
    });
    return el("div", { class: "row" }, [el("label", { for: "cmd-" + key, text: label }), input, el("div", { class: "help", text: help })]);
  };
  form.append(HarkForms.group("Anti-spam", [
    numSetting("sendGap", "Écart entre deux messages (s)", "Les réponses et les messages auto partent l'un après l'autre, jamais plus vite que ça", 0, 30, 0.5),
    numSetting("rateMax", "Messages au plus par 30 secondes", "Au-delà, les suivants attendent. Twitch limite à 20 par 30 s pour un compte qui n'est pas modo", 1, 90),
    numSetting("queueMax", "Messages en attente au plus", "File pleine : les nouvelles réponses sont ignorées plutôt que d'inonder le chat. Une réponse qui attend plus d'une minute est abandonnée", 1, 20),
  ], { open: true }));

  const search = el("input", { type: "search", placeholder: "Rechercher une commande…" });
  search.value = cmdFilter;
  search.addEventListener("input", () => { cmdFilter = search.value.toLowerCase(); filterCards(); });
  const add = el("button", { type: "button", class: "btn primary", text: "+ Nouvelle commande" });
  add.addEventListener("click", () => {
    const created = { id: "", name: "!nouvelle", aliases: "", response: "", permission: "everyone", cooldown: 5, userCooldown: 0, reply: false, enabled: true };
    openCards.add(created);
    cmds.list.unshift(created);
    cmdFilter = "";
    buildCommands();
    document.querySelector('.cmd-card[data-index="0"] .cmd-head input[type=text]')?.select();
    saveCommandsSoon();
  });
  const part = el("div", { "data-section": "Mes commandes" }, [el("div", { class: "cmd-tools" }, [search, add])]);
  cmds.list.forEach((c, i) => part.append(buildCommandCard(c, i)));

  const reset = el("button", { type: "button", class: "reset", text: "Remettre les commandes d'exemple" });
  reset.addEventListener("click", () => {
    if (!confirm("Remplacer toutes tes commandes par les commandes d'exemple ? Les tiennes seront perdues.")) return;
    cmds.list = structuredClone(cmdDefaults.list);
    buildCommands();
    saveCommandsNow({ resetCounts: Object.keys(cmds.counts) });
  });
  part.append(reset);
  form.prepend(part);
  form.append(el("div", { "data-section": "Autres plugins" }, [
    el("p", { class: "help", text: "Commandes du chat des autres plugins actifs. Elles se règlent dans leur plugin ; celles ouvertes à tous apparaissent aussi dans {commands}. Une de tes commandes qui porte le même nom est encadrée de rouge." }),
    el("div", { id: "other-cmds", class: "other-cmds" }),
  ]));
  form.append(el("div", { "data-section": "Statistiques" }, [el("div", { id: "cmd-stats", class: "stats" }, ["Chargement…"])]));
  renderOthers();
  loadStats();
  form.addEventListener("submit", e => e.preventDefault());
  HarkForms.sections?.(form); // une partie à la fois : « Mes commandes », « Autres plugins », « Général »
  filterCards();
  markDuplicates();
}

function filterCards() {
  document.querySelectorAll(".cmd-card").forEach(card => {
    const c = cmds.list[card.dataset.index];
    card.hidden = !!cmdFilter && !(c.name + " " + c.aliases + " " + c.response).toLowerCase().includes(cmdFilter);
  });
}

function buildCommandCard(c, i) {
  const card = el("fieldset", { class: "cmd-card" + (c.enabled ? "" : " off"), "data-index": i });
  const set = (key, value) => { c[key] = value; saveCommandsSoon(); summary(); };

  const on = el("input", { type: "checkbox", role: "switch", title: "Activer cette commande" });
  on.checked = c.enabled;
  on.addEventListener("change", () => { card.classList.toggle("off", !on.checked); set("enabled", on.checked); });
  const name = el("input", { type: "text", value: c.name, spellcheck: "false", "aria-label": "Nom de la commande" });
  name.addEventListener("input", () => set("name", name.value));
  name.addEventListener("change", () => { name.value = triggerOf(name.value); set("name", name.value); });
  const del = el("button", { type: "button", class: "btn icon danger", title: "Supprimer", "data-icon": "trash" });
  del.addEventListener("click", () => {
    if (!confirm(`Supprimer la commande ${c.name} ?`)) return;
    cmds.list.splice(i, 1);
    buildCommands();
    saveCommandsSoon();
  });

  // Résumé visible quand la commande est repliée : qui, délais, action OBS, conditions.
  const chips = el("span", { class: "cmd-chips" });
  const perms = Object.fromEntries(PERM_OPTIONS);
  function summary() {
    const list = [perms[c.permission]];
    if (c.cooldown || c.userCooldown) list.push("⏱ " + [c.cooldown && c.cooldown + " s", c.userCooldown && c.userCooldown + " s/viewer"].filter(Boolean).join(" · "));
    if (c.aliases) list.push(c.aliases);
    if (c.obs?.action) list.push("OBS");
    if (/\{si\s/i.test(c.response)) list.push("conditions");
    const uses = stats?.commands[c.id]?.uses;
    if (uses) list.push("📊 " + uses);
    chips.replaceChildren(...list.map((t) => el("span", { class: "chip static", text: t })));
  }
  summary();
  card.refreshSummary = summary;

  // Menu déroulant : l'interrupteur, le nom et le résumé restent visibles quand la commande est repliée.
  const body = el("div", { class: "cmd-body" });
  const toggle = el("button", { type: "button", class: "btn icon cmd-toggle", title: "Afficher / masquer les réglages", text: "▸" });
  const setOpen = (open) => {
    if (open && !body.childElementCount) fill(); // réglages construits au premier dépliage
    body.hidden = !open;
    card.classList.toggle("open", open);
    if (open) openCards.add(c); else openCards.delete(c);
  };
  toggle.addEventListener("click", () => setOpen(body.hidden));
  card.append(el("div", { class: "cmd-head" }, [toggle, on, name, chips, del]), body);
  setOpen(openCards.has(c));
  return card;

  function fill() {
    const response = el("textarea", { spellcheck: "true", maxlength: 500, placeholder: "Réponse envoyée dans le chat (500 caractères max). Clique sur une variable pour l'ajouter." });
    response.value = c.response;
    response.addEventListener("input", () => set("response", response.value));
    const { builder, check } = buildBuilder(response);

    const perm = el("select", {}, PERM_OPTIONS.map(([v, t]) => el("option", { value: v, text: t })));
    perm.value = c.permission;
    perm.addEventListener("change", () => set("permission", perm.value));
    const aliases = el("input", { type: "text", value: c.aliases, placeholder: "!autre, !alias", spellcheck: "false" });
    aliases.addEventListener("input", () => set("aliases", aliases.value));
    const num = (key) => {
      const input = el("input", { type: "number", min: 0, step: 1, value: c[key] });
      input.addEventListener("input", () => set(key, Math.max(0, Number(input.value) || 0)));
      return input;
    };
    const reply = el("input", { type: "checkbox", role: "switch" });
    reply.checked = c.reply;
    reply.addEventListener("change", () => set("reply", reply.checked));

  const box = (title, children, cls = "") => el("div", { class: "cmd-box " + cls }, [el("div", { class: "cmd-box-title", text: title }), ...children]);
  const resp = box("Réponse", [builder, response, check]);
  if (/\{count\}/.test(c.response) && c.id) {
    const resetCount = el("button", { type: "button", class: "btn", text: "Remettre à 0" });
    resetCount.addEventListener("click", () => { saveCommandsNow({ resetCounts: [c.id] }).then(buildCommands); });
    resp.append(el("div", { class: "count" }, [`Compteur d'utilisations : ${cmds.counts[c.id] || 0}`, resetCount]));
  }
  body.append(
    resp,
    box("Qui et quand", [el("div", { class: "grid" }, [
      el("label", {}, ["Qui peut l'utiliser", perm]),
      el("label", {}, ["Alias", aliases]),
      el("label", {}, ["Délai entre deux utilisations (s)", num("cooldown")]),
      el("label", {}, ["Délai par viewer (s)", num("userCooldown")]),
      el("label", { class: "check" }, [reply, "Répondre au message (fil de réponse)"]),
    ])]),
    box("Action OBS (facultative)", [buildObsRow(c, set)]),
  );
  }
}

// ---------------------------------------------------------------------------
// Builder des réponses : variables à cliquer, assistant de conditions, contrôle en direct
// ---------------------------------------------------------------------------
// [code, libellé, aide, plugin nécessaire]
const VAR_GROUPS = [
  ["Qui", [
    ["{user}", "Pseudo", "Pseudo de qui tape la commande"],
    ["{touser}", "Pseudo cité", "Pseudo cité (!so @pseudo), sinon l'auteur"],
    ["{role}", "Rôle", "streamer, modo, vip, abonné ou viewer"],
    ["{followage}", "Followage", "Depuis quand l'auteur suit la chaîne"],
  ]],
  ["Message", [
    ["{args}", "Texte après la commande", "Tout ce qui suit la commande"],
    ["{1}", "1er mot", "Premier mot après la commande (mot1 dans une condition)"],
    ["{2}", "2e mot", "Deuxième mot après la commande (mot2 dans une condition)"],
  ]],
  ["Live", [
    ["{uptime}", "Durée du live", "Depuis quand tu es en live"],
    ["{live}", "En live ?", "« oui » en live, vide sinon : pour une condition"],
    ["{viewers}", "Viewers", "Nombre de viewers"],
    ["{game}", "Jeu", "Jeu en cours"],
    ["{title}", "Titre", "Titre du live"],
    ["{channel}", "Ta chaîne", "Nom de ta chaîne"],
    ["{togame}", "Jeu de la chaîne citée", "Dernier jeu de la chaîne citée (pour !so)"],
    ["{touserlogin}", "Identifiant cité", "Identifiant de la chaîne citée (pour un lien)"],
  ]],
  ["Divers", [
    ["{count}", "Compteur d'utilisations", "Augmente à chaque utilisation de la commande"],
    ["{random:1-100}", "Nombre au hasard", "Nombre entre 1 et 100 (change les bornes)"],
    ["{random:pile|face}", "Choix au hasard", "Un des choix séparés par |"],
    ["{heure}", "Heure", "Heure actuelle"],
    ["{date}", "Date", "Date du jour"],
    ["{commands}", "Liste des commandes", "Commandes ouvertes à tous, y compris celles des autres plugins"],
  ]],
  ["Autres plugins", [
    ["{compteur:morts}", "Compteur", "Valeur d'un compteur du plugin Compteurs (nom, commande ou identifiant)", "compteurs"],
    ["{file}", "Taille de la file", "Nombre de personnes dans la file d'attente", "file-attente"],
    ["{place}", "Place dans la file", "Place de l'auteur dans la file (vide s'il n'y est pas)", "file-attente"],
    ["{musique}", "Morceau en cours", "Titre du morceau (vide en pause)", "chillhop"],
    ["{artiste}", "Artiste", "Artiste du morceau en cours", "chillhop"],
    ["{tipeee:live}", "Dons du live", "Total des dons Tipeee depuis le début du live (nombre, sans le €)", "tipeee"],
    ["{tipeee:mois}", "Dons du mois", "Total des dons Tipeee de ce mois-ci", "tipeee"],
    ["{tipeee:depuis}", "Dons depuis la date", "Total des dons Tipeee depuis la date choisie dans l'onglet Tipeee", "tipeee"],
    ["{tipeee:total}", "Total des dons", "Total des dons Tipeee gardés par Hark! (13 mois)", "tipeee"],
    ["{tipeee:dernier}", "Dernier don", "Pseudo et montant du dernier don Tipeee", "tipeee"],
    ["{tipeee:record}", "Plus gros don", "Pseudo et montant du plus gros don Tipeee", "tipeee"],
  ]],
];
const KNOWN_VARS = new Set(VAR_GROUPS.flatMap(([, list]) => list.map(([code]) => code.slice(1, -1).split(":")[0])));
// Variables les plus utilisées, toujours visibles dans la barre.
const QUICK_VARS = ["{user}", "{touser}", "{args}", "{uptime}", "{game}"];
const COND_OPS = [["", "existe (pas vide)"], ["non", "est vide"], ["=", "="], ["!=", "≠"], [">", ">"], ["<", "<"], [">=", "≥"], ["<=", "≤"], ["contient", "contient"]];

let deps = []; // Hark.dependencies() : plugins dont Commandes se sert
let extras = { counters: [], others: [] }; // compteurs et commandes des autres plugins
const depOk = (id) => !id || !!deps.find((d) => d.id === id)?.ok;
const depName = (id) => deps.find((d) => d.id === id)?.name || id;
const builders = new Set(); // builders affichés, mis à jour quand une dépendance change
function refreshBuilders() { builders.forEach((b) => b.isConnected ? b.refresh() : builders.delete(b)); }
Hark.dependencies?.().then((d) => { deps = d; refreshBuilders(); }).catch(() => {});
Hark.on?.("dependencies", (d) => { deps = d; refreshBuilders(); loadExtras(); });
async function loadExtras() {
  try { extras = await Hark.api("extras"); } catch {}
  refreshBuilders();
  if (FORM_COMMANDS && cmds) { renderOthers(); markDuplicates(); }
}

// Toutes les variables à proposer : celles d'un plugin sont rangées sous son nom, une par compteur connu.
function varItems() {
  return VAR_GROUPS.flatMap(([title, list]) => list.flatMap(([code, label, help, dep]) => {
    const group = dep ? depName(dep) : title;
    if (code === "{compteur:morts}" && extras.counters.length) {
      return extras.counters.map((k) => ({ code: "{compteur:" + (k.command || k.label).replace(/^!/, "") + "}", label: "Compteur « " + k.label + " »", help: "Valeur du compteur « " + k.label + " »", dep, group }));
    }
    return [{ code, label, help, dep, group }];
  }));
}
const plain = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Contrôle d'un modèle : {si} et {fin} équilibrés, variables connues.
function checkTemplate(text) {
  const errors = [], unknown = new Set();
  let depth = 0;
  for (const m of String(text).matchAll(/\{([^{}\n]{1,200})\}/g)) {
    const tag = m[1].trim();
    const ctl = /^(si|sinon si|sinon|fin)(?:\s+(.*))?$/i.exec(tag);
    if (ctl) {
      const kw = ctl[1].toLowerCase();
      if (kw === "si") { if (!ctl[2]) errors.push("{si} sans condition"); depth++; }
      else if (!depth) errors.push("{" + kw + "} sans {si} avant");
      else if (kw === "fin") depth--;
      continue;
    }
    const v = /^([a-zà-ÿ]\w*|[1-9])(?::.*)?$/i.exec(tag);
    if (v && !KNOWN_VARS.has(v[1].toLowerCase()) && !/^[1-9]$/.test(v[1])) unknown.add("{" + tag + "}");
  }
  if (depth > 0) errors.push(depth > 1 ? depth + " {si} sans {fin}" : "{si} sans {fin}");
  return { errors, unknown: [...unknown] };
}

// Insère du texte au curseur (ou autour de la sélection) et prévient le champ.
function insertAt(area, before, after = "") {
  const { selectionStart: a, selectionEnd: b, value } = area;
  const picked = value.slice(a, b);
  area.setRangeText(before + picked + after, a, b, "end");
  if (after && !picked) area.setSelectionRange(a + before.length, a + before.length);
  area.focus();
  area.dispatchEvent(new Event("input", { bubbles: true }));
}

function buildBuilder(area) {
  const wrap = el("div", { class: "builder" });
  const varBtn = el("button", { type: "button", class: "chip var-btn", text: "{ } Variables ▾", "aria-haspopup": "listbox", "aria-expanded": "false",
    title: "Toutes les variables, avec une recherche. Astuce : tape { dans le texte pour les proposer." });
  const quick = el("span", { class: "var-quick" });
  const condBtn = el("button", { type: "button", class: "chip cond", text: "+ Condition…", title: "Afficher un texte seulement si une condition est vraie" });
  const cond = el("div", { class: "cond-box", hidden: true });
  const check = el("div", { class: "tpl-check" });

  // Menu des variables : recherche + liste par catégorie. Ouvert par le bouton, ou en tapant « { » dans le texte.
  const search = el("input", { type: "search", placeholder: "Chercher une variable…", "aria-label": "Chercher une variable" });
  const list = el("div", { class: "var-list", role: "listbox" });
  const pop = el("div", { class: "var-pop", hidden: true }, [search, list]);
  let typed = null; // position du « { » tapé dans le texte, quand le menu complète ce qu'on écrit
  let shown = [], active = 0;
  const highlight = () => list.querySelectorAll(".var-item").forEach((b) => {
    const on = +b.dataset.i === active;
    b.classList.toggle("active", on);
    if (on) b.scrollIntoView({ block: "nearest" });
  });
  const renderList = (q) => {
    const want = plain(q || "");
    // En tapant : le nom de la variable ou un mot du libellé commence par ce qui est écrit. Dans la recherche : partout.
    const fits = typed !== null
      ? (v) => plain(v.code).startsWith("{" + want) || plain(v.label).split(/[\s«»']+/).some((w) => w.startsWith(want))
      : (v) => plain(v.label + " " + v.code + " " + v.help + " " + v.group).includes(want);
    shown = varItems().filter((v) => !want || fits(v));
    active = 0;
    const out = [];
    let group = null;
    shown.forEach((v, i) => {
      if (v.group !== group) { group = v.group; out.push(el("div", { class: "var-cat", text: group })); }
      const ok = depOk(v.dep);
      const b = el("button", { type: "button", class: "var-item" + (ok ? "" : " missing"), role: "option",
        title: v.help + (ok ? "" : "\nPlugin nécessaire : " + depName(v.dep) + " (vide en attendant)") }, [el("span", { text: v.label }), el("code", { text: v.code })]);
      b.dataset.i = i;
      b.addEventListener("mousedown", (e) => e.preventDefault()); // le curseur reste dans le texte
      b.addEventListener("mousemove", () => { if (active !== i) { active = i; highlight(); } });
      b.addEventListener("click", () => pick(v));
      out.push(b);
    });
    if (!shown.length) out.push(el("div", { class: "var-empty", text: "Aucune variable ne correspond" }));
    list.replaceChildren(...out);
    highlight();
  };
  const place = () => {
    // Sous le champ quand on tape, sous le bouton sinon ; au-dessus s'il n'y a pas la place.
    const r = (typed !== null ? area : varBtn).getBoundingClientRect();
    const h = Math.min(320, pop.offsetHeight || 320);
    const below = innerHeight - r.bottom > h + 8 || r.top < h + 8;
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + "px";
    pop.style.top = (below ? r.bottom + 4 : r.top - h - 4) + "px";
  };
  const open = (fromText) => {
    pop.hidden = false;
    search.hidden = fromText;
    varBtn.setAttribute("aria-expanded", "true");
    if (!fromText) { typed = null; search.value = ""; renderList(""); search.focus(); }
    place();
  };
  const close = () => { pop.hidden = true; typed = null; varBtn.setAttribute("aria-expanded", "false"); };
  const pick = (v) => {
    if (typed !== null) {
      const from = typed, to = area.selectionStart;
      close();
      area.setRangeText(v.code, from, to, "end");
      area.focus();
      area.dispatchEvent(new Event("input", { bubbles: true }));
    } else { close(); insertAt(area, v.code); }
  };
  const nav = (e) => {
    if (pop.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length) { active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length; highlight(); }
    } else if ((e.key === "Enter" || e.key === "Tab") && shown[active]) { e.preventDefault(); pick(shown[active]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); area.focus(); }
  };
  varBtn.addEventListener("click", () => (pop.hidden || typed !== null ? open(false) : close()));
  search.addEventListener("input", () => renderList(search.value));
  search.addEventListener("keydown", nav);
  area.addEventListener("keydown", (e) => { if (typed !== null) nav(e); });
  area.addEventListener("input", (e) => {
    if (!e.inputType?.startsWith("insert") && typed === null) return;
    // Une accolade ouverte juste avant le curseur, pas encore fermée, et rien de collé après : on propose les variables.
    const at = area.selectionStart;
    const m = /\{([^\s{}]{0,30})$/.exec(area.value.slice(Math.max(0, at - 32), at));
    if (!m || area.selectionEnd !== at || /^[\w:|}]/.test(area.value.slice(at))) return close();
    typed = at - m[0].length;
    renderList(m[1]);
    if (!shown.length) return close(); // « {si », « {fin »… : pas une variable
    open(true);
  });
  area.addEventListener("blur", () => { if (typed !== null) setTimeout(() => { if (document.activeElement !== area) close(); }, 150); });
  document.addEventListener("mousedown", (e) => { if (!pop.hidden && !pop.contains(e.target) && e.target !== varBtn && e.target !== area) close(); });
  window.addEventListener("scroll", (e) => { if (!pop.hidden && !pop.contains(e.target)) place(); }, true);

  // Assistant de conditions : {si variable opérateur valeur}…{sinon}…{fin}
  const varSel = el("select", { "aria-label": "Variable" });
  const opSel = el("select", { "aria-label": "Comparaison" }, COND_OPS.map(([v, t]) => el("option", { value: v, text: t })));
  const val = el("input", { type: "text", placeholder: "valeur (ex. 10, modo, pile)", "aria-label": "Valeur" });
  const withElse = el("input", { type: "checkbox", checked: true });
  const insert = el("button", { type: "button", class: "btn primary", text: "Insérer" });
  const preview = el("code", { class: "cond-preview" });
  const condText = () => {
    const name = varSel.value, op = opSel.value, v = val.value.trim();
    const target = /^\d$/.test(name) ? "mot" + name : name;
    return op === "" ? target : op === "non" ? "non " + target : target + " " + op + " " + (/\s/.test(v) ? '"' + v + '"' : v || "…");
  };
  const showPreview = () => {
    val.hidden = opSel.value === "" || opSel.value === "non";
    preview.textContent = "{si " + condText() + "}" + (area.selectionEnd > area.selectionStart ? "(texte choisi)" : "…") + (withElse.checked ? "{sinon}…" : "") + "{fin}";
  };
  [varSel, opSel, val, withElse].forEach((x) => x.addEventListener("input", showPreview));
  insert.addEventListener("click", () => {
    insertAt(area, "{si " + condText() + "}", (withElse.checked ? "{sinon}" : "") + "{fin}");
    cond.hidden = true;
  });
  cond.append(
    el("span", { text: "Si" }), varSel, opSel, val,
    el("label", { class: "check" }, [withElse, "avec « sinon »"]), insert,
    el("div", { class: "cond-help" }, [
      "Le texte entre ", el("code", { text: "{si …}" }), " et ", el("code", { text: "{sinon}" }), " s'affiche si la condition est vraie, sinon celui entre ",
      el("code", { text: "{sinon}" }), " et ", el("code", { text: "{fin}" }), ". Sélectionne du texte avant pour l'entourer. Aperçu : ", preview,
    ]),
  );
  condBtn.addEventListener("click", () => { cond.hidden = !cond.hidden; if (!cond.hidden) showPreview(); });

  const validate = () => {
    const { errors, unknown } = checkTemplate(area.value);
    const missing = VAR_GROUPS.flatMap(([, l]) => l).filter(([code, , , dep]) => dep && !depOk(dep) && area.value.includes(code.split(":")[0].replace("}", "")))
      .map(([, , , dep]) => depName(dep));
    check.replaceChildren(
      ...errors.map((e) => el("div", { class: "tpl-err", text: "⚠ " + e })),
      ...(unknown.length ? [el("div", { class: "tpl-warn", text: "Inconnu (écrit tel quel) : " + unknown.join(" ") })] : []),
      ...(missing.length ? [el("div", { class: "tpl-warn", text: "Plugin nécessaire : " + [...new Set(missing)].join(", ") + " (variable vide en attendant)" })] : []),
    );
    area.classList.toggle("tpl-bad", errors.length > 0);
  };
  area.addEventListener("input", validate);

  wrap.refresh = () => {
    quick.replaceChildren(...varItems().filter((v) => QUICK_VARS.includes(v.code)).map((v) => {
      const b = el("button", { type: "button", class: "chip", text: v.label, title: v.code + " — " + v.help });
      b.addEventListener("click", () => insertAt(area, v.code));
      return b;
    }));
    if (!pop.hidden) renderList(typed !== null ? area.value.slice(typed + 1, area.selectionStart) : search.value);
    const names = VAR_GROUPS.flatMap(([, l]) => l).filter(([code]) => !/[{]random|[{]compteur/.test(code))
      .map(([code, label]) => [code.slice(1, -1), label]);
    const counters = extras.counters.map((c) => ["compteur:" + (c.command || c.label).replace(/^!/, ""), "Compteur « " + c.label + " »"]);
    const keep = varSel.value;
    varSel.replaceChildren(...[...names, ...counters].map(([v, t]) => el("option", { value: v, text: t + " (" + (/^\d$/.test(v) ? "mot" + v : v) + ")" })));
    if (keep) varSel.value = keep;
    validate();
  };
  wrap.refresh();
  builders.add(wrap);
  wrap.append(el("div", { class: "builder-bar" }, [varBtn, condBtn, el("span", { class: "var-sep", "aria-hidden": "true" }), quick]), cond, pop);
  return { builder: wrap, check };
}

// Commandes des autres plugins, en lecture seule (elles se règlent dans leur plugin).
function renderOthers() {
  const box = document.getElementById("other-cmds");
  if (!box) return;
  const perm = Object.fromEntries(PERM_OPTIONS);
  box.replaceChildren(...(extras.others.length ? extras.others.map((c) => el("div", { class: "other-cmd" }, [
    el("span", { class: "other-name", text: c.name }),
    el("span", { class: "other-desc", text: c.description || "" }),
    el("span", { class: "chip static", text: c.icon + " " + c.pluginName }),
    el("span", { class: "chip static", text: perm[c.permission] || c.permission }),
  ])) : [el("p", { class: "help", text: "Aucun autre plugin actif ne répond à une commande du chat." })]));
}

// Statistiques d'utilisation (stats.json du plugin).
let stats = null;
const ago = (iso) => {
  if (!iso) return "jamais";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return "il y a " + min + " min";
  if (min < 48 * 60) return "il y a " + Math.round(min / 60) + " h";
  return "il y a " + Math.round(min / 1440) + " j";
};
async function loadStats() {
  try { stats = await Hark.api("stats"); } catch { stats = null; }
  if (FORM_COMMANDS) { renderStats(); document.querySelectorAll(".cmd-card").forEach((card) => card.refreshSummary?.()); }
}
function renderStats() {
  const box = document.getElementById("cmd-stats");
  if (!box) return;
  if (!stats) { box.replaceChildren(el("p", { class: "help", text: "Statistiques indisponibles." })); return; }
  const rows = (items, total) => items.map(([name, st, extra]) => el("div", { class: "stat-row" }, [
    el("span", { class: "stat-name", text: name }),
    el("span", { class: "stat-bar" }, [el("span", { style: `width:${total ? Math.round((st.uses || st.sent || 0) / total * 100) : 0}%` })]),
    el("span", { class: "stat-num", text: String(st.uses || st.sent || 0) }),
    el("span", { class: "stat-more", text: extra }),
  ]));
  const cmdItems = cmds.list.filter((c) => c.name)
    .map((c) => [c.name, stats.commands[c.id] || {}])
    .sort((a, b) => (b[1].uses || 0) - (a[1].uses || 0))
    .map(([name, st]) => [name, st, [ago(st.lastAt) + (st.lastUser ? " · " + st.lastUser : ""), st.blocked ? st.blocked + " refus (délai)" : ""].filter(Boolean).join(" · ")]);
  const tmrItems = (cmds.timers || []).filter((t) => t.message.trim())
    .map((t) => [t.message.length > 40 ? t.message.slice(0, 40) + "…" : t.message, stats.timers[t.id] || {}])
    .sort((a, b) => (b[1].sent || 0) - (a[1].sent || 0))
    .map(([name, st]) => [name, st, ago(st.lastAt)]);
  const max = (list) => Math.max(1, ...list.map(([, st]) => st.uses || st.sent || 0));
  const reset = el("button", { type: "button", class: "btn", text: "Remettre les statistiques à zéro" });
  reset.addEventListener("click", async () => {
    if (!confirm("Remettre toutes les statistiques à zéro ? (Les compteurs {count} ne changent pas.)")) return;
    await Hark.api("stats/reset", {});
    loadStats();
  });
  const refresh = el("button", { type: "button", class: "btn", text: "Actualiser" });
  refresh.addEventListener("click", loadStats);
  box.replaceChildren(
    el("p", { class: "help", text: "Depuis le " + new Date(stats.since).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }).replace(/^1 /, "1er ") +
      ". Utilisations comptées quand la commande répond ; un refus (délai) est une commande tapée trop tôt." +
      (stats.dropped ? ` ${stats.dropped} message(s) non envoyé(s) par l'anti-spam depuis le lancement.` : "") }),
    el("h3", { text: "Commandes" }),
    ...(cmdItems.length ? rows(cmdItems, max(cmdItems)) : [el("p", { class: "help", text: "Aucune commande." })]),
    el("h3", { text: "Messages auto" }),
    ...(tmrItems.length ? rows(tmrItems, max(tmrItems)) : [el("p", { class: "help", text: "Aucun message automatique." })]),
    el("div", { class: "stat-tools" }, [refresh, reset]),
  );
}

// Action OBS facultative d'une commande. Les listes de noms viennent d'OBS (s'il est connecté).
const OBS_OPTIONS = [
  ["", "Aucune"], ["scene", "Passer sur la scène…"],
  ["toggle", "Afficher / cacher la source…"], ["show", "Afficher la source…"], ["hide", "Cacher la source…"],
  ["togglemute", "Couper / rétablir le son de…"], ["mute", "Couper le son de…"], ["unmute", "Rétablir le son de…"],
];
let obsInfo = null;
const obsInfoReady = Hark.api("obs").then((r) => { obsInfo = r; }).catch(() => { obsInfo = { connected: false }; });

function datalist(id, values) {
  let list = document.getElementById(id);
  if (!list) { list = el("datalist", { id }); document.body.append(list); }
  list.replaceChildren(...values.map((v) => el("option", { value: v })));
  return id;
}

function buildObsRow(c, set) {
  c.obs = c.obs || { action: "", target: "", scene: "" };
  const action = el("select", {}, OBS_OPTIONS.map(([v, t]) => el("option", { value: v, text: t })));
  action.value = c.obs.action;
  const target = el("input", { type: "text", value: c.obs.target, spellcheck: "false", placeholder: "Nom exact dans OBS" });
  const scene = el("input", { type: "text", value: c.obs.scene, spellcheck: "false", placeholder: "Scène en cours" });
  const sceneLabel = el("label", {}, ["Dans la scène (facultatif)", scene]);
  const targetLabel = el("label", {}, ["Cible", target]);
  const show = (node, on) => { node.style.display = on ? "" : "none"; };
  const note = el("div", { class: "help info" });
  const save = () => set("obs", { action: action.value, target: target.value, scene: scene.value });
  const refresh = () => {
    const a = action.value;
    show(targetLabel, !!a);
    show(sceneLabel, ["show", "hide", "toggle"].includes(a));
    target.setAttribute("list", a === "scene" ? "obs-scenes" : ["mute", "unmute", "togglemute"].includes(a) ? "obs-inputs" : "obs-sources");
    scene.setAttribute("list", "obs-scenes");
    show(note, !!a);
    if (!a || !obsInfo) return;
    note.textContent = !obsInfo.connected
      ? "OBS n'est pas connecté : tape le nom exact de la scène ou de la source. L'action ne marchera que quand OBS sera connecté."
      : !obsInfo.control
        ? "⚠️ Le pilotage d'OBS n'est pas autorisé : accueil de Hark! → Connexion OBS → « Autoriser les plugins à piloter OBS »."
        : "La réponse est facultative : laisse-la vide pour une commande qui agit sans rien écrire.";
  };
  action.addEventListener("change", () => { save(); refresh(); });
  target.addEventListener("input", save);
  scene.addEventListener("input", save);
  obsInfoReady.then(() => {
    if (obsInfo?.connected) {
      datalist("obs-scenes", obsInfo.scenes || []);
      datalist("obs-sources", obsInfo.sources || []);
      datalist("obs-inputs", obsInfo.inputs || []);
    }
    refresh();
  });
  refresh();
  return el("div", { class: "grid obs-row" }, [
    el("label", {}, ["Action OBS", action]),
    targetLabel,
    sceneLabel,
    note,
  ]);
}

// ---------------------------------------------------------------------------
// Onglet Messages auto (timers), enregistré avec les commandes
// ---------------------------------------------------------------------------
function buildTimers() {
  const form = FORM_TIMERS;
  form.innerHTML = "";
  const check = (key, label, help) => {
    const input = el("input", { type: "checkbox", role: "switch", id: "tmr-" + key });
    input.checked = !!cmds[key];
    input.addEventListener("change", () => { cmds[key] = input.checked; saveCommandsSoon(); });
    const row = el("div", { class: "row" }, [el("label", { for: "tmr-" + key, text: label }), input]);
    if (help) row.append(el("div", { class: "help", text: help }));
    return row;
  };
  const gap = el("input", { type: "number", id: "tmr-gap", min: 0, max: 120, step: 1, value: cmds.timerGap });
  gap.addEventListener("input", () => { cmds.timerGap = Math.max(0, Number(gap.value) || 0); saveCommandsSoon(); });

  const rotation = cmds.timersMode === "rotation";
  const mode = el("select", { id: "tmr-mode" }, [
    el("option", { value: "interval", text: "Chaque message à son rythme" }),
    el("option", { value: "rotation", text: "Rotation : à tour de rôle" }),
  ]);
  mode.value = cmds.timersMode || "interval";
  mode.addEventListener("change", () => { cmds.timersMode = mode.value; saveCommandsSoon(); buildTimers(); });
  const numRow = (key, label, help, min, max) => {
    const input = el("input", { type: "number", id: "tmr-" + key, min, max, step: 1, value: cmds[key] });
    input.addEventListener("input", () => { if (input.value !== "") { cmds[key] = Math.min(max, Math.max(min, Math.round(Number(input.value) || min))); saveCommandsSoon(); } });
    return el("div", { class: "row" }, [el("label", { for: "tmr-" + key, text: label }), input, el("div", { class: "help", text: help })]);
  };
  form.append(HarkForms.group("Général", [
    check("timersEnabled", "Activer les messages auto"),
    el("div", { class: "row" }, [el("label", { for: "tmr-mode", text: "Fonctionnement" }), mode,
      el("div", { class: "help", text: rotation
        ? "Les messages passent l'un après l'autre, dans l'ordre de la liste, avec un intervalle commun"
        : "Chaque message a son intervalle ; l'écart minimum évite qu'ils partent ensemble" })]),
    ...(rotation ? [
      numRow("rotationInterval", "Un message toutes les (min)", "Intervalle entre deux messages de la rotation", 1, 1440),
      numRow("rotationMinLines", "Messages du chat requis entre deux", "Rien ne part dans un chat vide", 0, 1000),
    ] : [
      el("div", { class: "row" }, [el("label", { for: "tmr-gap", text: "Écart minimum (min)" }), gap,
        el("div", { class: "help", text: "Temps minimum entre deux messages automatiques, tous messages confondus" })]),
    ]),
    check("timersOffline", "Envoyer aussi hors live", "Décoché : rien n'est envoyé quand tu n'es pas en direct"),
  ], { open: true }));

  const add = el("button", { type: "button", class: "btn primary", text: "+ Nouveau message" });
  add.addEventListener("click", () => {
    cmds.timers.unshift({ id: "", message: "", interval: 15, minLines: 5, scene: "", enabled: true });
    buildTimers();
    document.querySelector('#form-timers .cmd-card textarea')?.focus();
    saveCommandsSoon();
  });
  const part = el("div", { "data-section": "Mes messages" }, [el("div", { class: "cmd-tools" }, [add])]);

  cmds.timers.forEach((t, i) => {
    const card = el("fieldset", { class: "cmd-card" + (t.enabled ? "" : " off"), "data-timer": t.id });
    const set = (key, value) => { t[key] = value; saveCommandsSoon(); };
    const on = el("input", { type: "checkbox", title: "Activer ce message" });
    on.checked = t.enabled;
    on.addEventListener("change", () => { card.classList.toggle("off", !on.checked); set("enabled", on.checked); });
    const sendNow = el("button", { type: "button", class: "btn", text: "Envoyer maintenant" });
    sendNow.addEventListener("click", async () => {
      if (!confirm("Envoyer ce message dans ton chat Twitch maintenant ?")) return;
      await saveCommandsNow();
      try {
        await Hark.api("timers/send", { id: t.id });
        setStatus("✓ Message envoyé dans le chat", "ok");
      } catch (err) {
        setStatus("Erreur : " + err.message, "err");
      }
      refreshTimerStatus();
    });
    const del = el("button", { type: "button", class: "btn icon danger", title: "Supprimer", "data-icon": "trash" });
    del.addEventListener("click", () => {
      if (!confirm("Supprimer ce message automatique ?")) return;
      cmds.timers.splice(i, 1);
      buildTimers();
      saveCommandsSoon();
    });
    const message = el("textarea", { maxlength: 500, placeholder: "Message envoyé dans le chat (500 caractères max)" });
    message.value = t.message;
    message.addEventListener("input", () => set("message", message.value));
    const { builder, check } = buildBuilder(message);
    const num = (key, min, max) => {
      const input = el("input", { type: "number", min, max, step: 1, value: t[key] });
      input.addEventListener("input", () => set(key, Math.max(min, Number(input.value) || min)));
      return input;
    };
    const scene = el("input", { type: "text", list: "obs-scenes", placeholder: "Toutes les scènes", value: t.scene || "" });
    // Rotation : l'ordre de la liste est l'ordre de passage.
    const move = (dir) => {
      const btn = el("button", { type: "button", class: "btn icon timer-move", text: dir < 0 ? "↑" : "↓", title: dir < 0 ? "Passer avant" : "Passer après", disabled: !cmds.timers[i + dir] });
      btn.addEventListener("click", () => { [cmds.timers[i], cmds.timers[i + dir]] = [cmds.timers[i + dir], cmds.timers[i]];
        buildTimers();
        const [up, down] = FORM_TIMERS.querySelectorAll(".cmd-card")[i + dir].querySelectorAll(".timer-move"), same = dir < 0 ? up : down;
        (same.disabled ? (dir < 0 ? down : up) : same).focus(); // le clavier suit le message déplacé
        saveCommandsSoon();
      });
      return btn;
    };
    scene.addEventListener("input", () => set("scene", scene.value.trim()));
    card.append(
      el("div", { class: "cmd-head" }, [on, ...(rotation ? [el("span", { class: "chip static", text: "n° " + (i + 1) }), move(-1), move(1)] : []),
        el("span", { class: "timer-next", text: "" }), sendNow, del]),
      builder, message, check,
      el("div", { class: "grid" }, [
        ...(rotation ? [] : [
          el("label", {}, ["Toutes les (minutes)", num("interval", 1, 1440)]),
          el("label", {}, ["Messages du chat requis entre deux passages", num("minLines", 0, 1000)]),
        ]),
        el("label", { title: "Le message ne part que si cette scène est affichée dans OBS (OBS doit être connecté)" }, ["Seulement sur la scène OBS", scene]),
      ]),
    );
    part.append(card);
  });
  form.prepend(part);
  form.addEventListener("submit", e => e.preventDefault());
  HarkForms.sections?.(form); // une partie à la fois : « Mes messages », « Général »
  obsInfoReady.then(() => { if (obsInfo?.connected) datalist("obs-scenes", obsInfo.scenes || []); });
  refreshTimerStatus();
}

const fmtDelay = sec => sec >= 60 ? Math.floor(sec / 60) + " min " + String(sec % 60).padStart(2, "0") + " s" : sec + " s";
async function refreshTimerStatus() {
  const box = document.getElementById("timer-status");
  if (!cmds || !box) return;
  try {
    const st = await Hark.api("timers/status");
    const lines = [];
    if (!cmds.timersEnabled) lines.push("⏸ Messages auto désactivés.");
    else if (st.live === false && !cmds.timersOffline) lines.push("⏸ Hors live : aucun message ne part (case « Envoyer aussi hors live » pour tester).");
    if (st.gapLeft) lines.push("Écart minimum : encore " + fmtDelay(st.gapLeft) + " avant le prochain message possible.");
    const rotation = st.mode === "rotation";
    if (rotation) {
      const missing = Math.max(0, cmds.rotationMinLines - st.rotation.lines);
      lines.push("Rotation : prochain message " + (st.rotation.nextIn ? "dans " + fmtDelay(st.rotation.nextIn) : "dès que possible") +
        (missing ? ` · encore ${missing} message${missing > 1 ? "s" : ""} du chat requis` : ""));
    }
    if (cmds.timers.some((t) => t.enabled && t.scene)) lines.push("Scène OBS en cours : " + (st.scene || "inconnue (OBS non connecté)"));
    for (const t of cmds.timers) {
      const s = st.timers[t.id];
      const label = (t.message || "(vide)").slice(0, 50) + (t.message.length > 50 ? "…" : "");
      const offScene = t.scene && (!st.scene || st.scene.toLowerCase() !== t.scene.toLowerCase());
      let state;
      if (!t.enabled) state = "désactivé";
      else if (offScene) state = "en attente de la scène « " + t.scene + " »";
      else if (rotation) state = st.rotation.nextId === t.id ? "prochain de la rotation" : "dans la rotation";
      else if (!s) state = "en attente du serveur (connexion Twitch)";
      else {
        const missing = Math.max(0, t.minLines - s.lines);
        state = (s.nextIn ? "dans " + fmtDelay(s.nextIn) : "prêt") +
          (missing ? ` · encore ${missing} message${missing > 1 ? "s" : ""} du chat requis` : "");
      }
      lines.push(`• ${label} — ${state}`);
      const head = document.querySelector(`#form-timers .cmd-card[data-timer="${t.id}"] .timer-next`);
      if (head) head.textContent = state;
    }
    box.textContent = lines.join("\n") || "Aucun message automatique.";
    box.style.whiteSpace = "pre-wrap";
  } catch {
    box.textContent = "État des messages indisponible. Nouvel essai dans quelques secondes ; si rien ne change, vérifie que l'outil Commandes est en marche.";
  }
}
if (FORM_TIMERS) setInterval(refreshTimerStatus, 5000);

if (FORM_COMMANDS) {
  document.getElementById("try-btn").addEventListener("click", tryCommand);
  document.getElementById("try-input").addEventListener("keydown", e => { if (e.key === "Enter") tryCommand(); });
}
async function tryCommand() {
  const out = document.getElementById("try-result");
  const text = document.getElementById("try-input").value;
  if (!text.trim()) return;
  await saveCommandsNow();
  out.textContent = "…";
  try {
    const r = await Hark.api("try", { text });
    out.textContent = !r.found ? "Aucune commande active ne correspond."
      : r.offline ? r.response + "\n\n(Compte Twitch non connecté : variables non remplacées.)"
      : r.response || "(réponse vide : rien ne serait envoyé)";
  } catch (err) {
    out.textContent = "Erreur : " + err.message;
  }
}

loadCommands().then(loadExtras);
