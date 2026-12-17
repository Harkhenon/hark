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
      ? { enabled: cmds.enabled, list: cmds.list }
      : { timersEnabled: cmds.timersEnabled, timersOffline: cmds.timersOffline, timerGap: cmds.timerGap, timers: cmds.timers };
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
  document.querySelectorAll(".cmd-card").forEach(card => card.classList.remove("dup"));
  cmds.list.forEach((c, i) => {
    for (const t of [c.name, ...String(c.aliases).split(/[\s,]+/)].map(triggerOf).filter(Boolean)) {
      if (seen.has(t) && seen.get(t) !== i) {
        document.querySelector(`.cmd-card[data-index="${i}"]`)?.classList.add("dup");
      } else seen.set(t, i);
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
        "Un nom encadré de rouge est déjà pris par une autre commande (nom ou alias) : seule la première répond." })]),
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
  form.addEventListener("submit", e => e.preventDefault());
  HarkForms.sections?.(form); // une partie à la fois : « Mes commandes », « Général »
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
  const set = (key, value) => { c[key] = value; saveCommandsSoon(); };

  const on = el("input", { type: "checkbox", title: "Activer cette commande" });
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

  const response = el("textarea", { spellcheck: "true", maxlength: 500, placeholder: "Réponse envoyée dans le chat (500 caractères max)" });
  response.value = c.response;
  response.addEventListener("input", () => set("response", response.value));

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
  const reply = el("input", { type: "checkbox" });
  reply.checked = c.reply;
  reply.addEventListener("change", () => set("reply", reply.checked));

  // Menu déroulant : l'interrupteur et le nom restent visibles quand la commande est repliée.
  const body = el("div", { class: "cmd-body" });
  const toggle = el("button", { type: "button", class: "btn icon cmd-toggle", title: "Afficher / masquer les réglages", text: "▸" });
  const setOpen = (open) => {
    body.hidden = !open;
    card.classList.toggle("open", open);
    if (open) openCards.add(c); else openCards.delete(c);
  };
  toggle.addEventListener("click", () => setOpen(body.hidden));
  setOpen(openCards.has(c));

  card.append(el("div", { class: "cmd-head" }, [toggle, on, name, del]), body);
  body.append(
    response,
    el("div", { class: "grid" }, [
      el("label", {}, ["Qui peut l'utiliser", perm]),
      el("label", {}, ["Alias", aliases]),
      el("label", {}, ["Délai entre deux utilisations (s)", num("cooldown")]),
      el("label", {}, ["Délai par viewer (s)", num("userCooldown")]),
      el("label", { class: "check" }, [reply, "Répondre au message (fil de réponse)"]),
    ]),
  );

  body.append(buildObsRow(c, set));

  if (c.response.includes("{count}") && c.id) {
    const resetCount = el("button", { type: "button", class: "btn icon", text: "Remettre à 0" });
    resetCount.addEventListener("click", () => { saveCommandsNow({ resetCounts: [c.id] }).then(buildCommands); });
    body.append(el("div", { class: "count" }, [`Compteur : ${cmds.counts[c.id] || 0}`, resetCount]));
  }
  return card;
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

  form.append(HarkForms.group("Général", [
    check("timersEnabled", "Activer les messages auto"),
    el("div", { class: "row" }, [el("label", { for: "tmr-gap", text: "Écart minimum (min)" }), gap,
      el("div", { class: "help", text: "Temps minimum entre deux messages automatiques, tous messages confondus" })]),
    check("timersOffline", "Envoyer aussi hors live", "Décoché : rien n'est envoyé quand tu n'es pas en direct"),
  ], { open: true }));

  const add = el("button", { type: "button", class: "btn primary", text: "+ Nouveau message" });
  add.addEventListener("click", () => {
    cmds.timers.unshift({ id: "", message: "", interval: 15, minLines: 5, enabled: true });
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
    const num = (key, min, max) => {
      const input = el("input", { type: "number", min, max, step: 1, value: t[key] });
      input.addEventListener("input", () => set(key, Math.max(min, Number(input.value) || min)));
      return input;
    };
    card.append(
      el("div", { class: "cmd-head" }, [on, el("span", { class: "timer-next", text: "" }), sendNow, del]),
      message,
      el("div", { class: "grid" }, [
        el("label", {}, ["Toutes les (minutes)", num("interval", 1, 1440)]),
        el("label", {}, ["Messages du chat requis entre deux passages", num("minLines", 0, 1000)]),
      ]),
    );
    part.append(card);
  });
  form.prepend(part);
  form.addEventListener("submit", e => e.preventDefault());
  HarkForms.sections?.(form); // une partie à la fois : « Mes messages », « Général »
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
    for (const t of cmds.timers) {
      const s = st.timers[t.id];
      const label = (t.message || "(vide)").slice(0, 50) + (t.message.length > 50 ? "…" : "");
      let state;
      if (!t.enabled) state = "désactivé";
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
    box.textContent = "Plugin injoignable.";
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

loadCommands();
