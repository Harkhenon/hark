// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Compteurs » : un compteur par carte (valeur et + / − toujours visibles, réglages dépliables en encadrés),
// puis le style de l'overlay.
const { el } = HarkForms;
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const frame = document.getElementById("frame");
const ROLES = [["everyone", "Tout le monde"], ["subscriber", "Abonnés et plus"], ["vip", "VIP et plus"], ["moderator", "Modos et streamer"], ["broadcaster", "Streamer uniquement"]];
const AUTO = [
  ["reward", "Récompense de points de chaîne"], ["follow", "Nouveau follow"], ["sub", "Sub (nouveau, réabo ou offert, par sub)"],
  ["bits", "Bits"], ["raid", "Raid"],
];
const MSG_VARS = ["value", "session", "label", "user", "step", "delta"];
let counters = [];
let saveTimer = null;
let rewards = [];
const openIds = new Set(); // compteurs dépliés (gardés quand la liste est redessinée)
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };

function saveSoon() {
  setStatus("Modifications en cours…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
async function saveNow() {
  clearTimeout(saveTimer);
  try {
    const saved = await Hark.api("counters", counters);
    saved.forEach((c, i) => { if (counters[i]) { counters[i].id = c.id; counters[i].command = c.command; } });
    setStatus("✓ Compteurs enregistrés", "ok");
  } catch (err) { setStatus("Erreur : " + err.message, "err"); }
}

async function bump(c, body) {
  await saveNow();
  try {
    counters = await Hark.api("bump", { id: c.id, ...body });
    render();
  } catch (err) { setStatus("Erreur : " + err.message, "err"); }
}

// Champ de message avec contrôle en direct ({si} sans {fin}, variable inconnue).
function messageField(c, key, placeholder) {
  const input = el("input", { type: "text", value: c[key], spellcheck: "false", placeholder, maxlength: 300 });
  const check = el("div", { class: "tpl-check" });
  const validate = () => {
    const { errors, unknown } = HarkTemplate.check(input.value, MSG_VARS);
    check.replaceChildren(...errors.map((e) => el("div", { class: "tpl-err", text: "⚠ " + e })),
      ...(unknown.length ? [el("div", { class: "tpl-warn", text: "Inconnu (écrit tel quel) : " + unknown.join(" ") })] : []));
  };
  input.addEventListener("input", () => { c[key] = input.value; validate(); saveSoon(); });
  validate();
  return [input, check];
}

function card(c, i) {
  const set = (k, v) => { c[k] = v; saveSoon(); summary(); if (k === "label") nameToggle(); };
  const text = (k, attrs = {}) => {
    const x = el("input", { type: "text", value: c[k] ?? "", spellcheck: "false", ...attrs });
    x.addEventListener("input", () => set(k, x.value));
    return x;
  };
  const num = (k, min, max) => {
    const x = el("input", { type: "number", min, max, step: 1, value: c[k] });
    x.addEventListener("input", () => { if (x.value !== "") set(k, Math.min(max, Math.max(min, Math.round(Number(x.value) || 0)))); });
    return x;
  };
  const check = (k, label) => {
    const x = el("input", { type: "checkbox" });
    x.checked = !!c[k];
    x.addEventListener("change", () => set(k, x.checked));
    return el("label", { class: "check" }, [x, label]);
  };
  const button = (label, title, fn, cls = "btn") => {
    const b = el("button", { type: "button", class: cls, text: label, title });
    b.addEventListener("click", fn);
    return b;
  };
  const box = (title, children) => el("div", { class: "ct-box" }, [el("div", { class: "ct-box-title", text: title }), ...children]);

  // En-tête : toujours visible.
  const fc = el("fieldset", { class: "ct-card" });
  const toggle = button("▸", "Afficher / masquer les réglages", () => setOpen(body.hidden), "btn icon ct-toggle");
  const label = text("label", { class: "lbl", maxlength: 40, "aria-label": "Nom du compteur" });
  const chips = el("span", { class: "ct-chips" });
  function summary() {
    const list = [];
    if (c.command) list.push(c.command);
    if (c.session !== c.value) list.push("ce live : " + c.session);
    if (c.auto.length) list.push("⚡ " + c.auto.length + " auto");
    if (!c.visible) list.push("caché à l'écran");
    chips.replaceChildren(...list.map((t) => el("span", { class: "chip", text: t })));
  }
  summary();
  const head = el("div", { class: "ct-head" }, [
    toggle, el("span", { class: "ct-icon", text: c.icon || "🔢" }), label, chips,
    button("−", "Retirer " + c.step, () => bump(c, { delta: -c.step }), "btn icon"),
    el("span", { class: "val", text: String(c.value) }),
    button("+", "Ajouter " + c.step, () => bump(c, { delta: c.step }), "btn icon"),
    button("", "Supprimer", () => { if (confirm("Supprimer « " + c.label + " » ?")) { counters.splice(i, 1); render(); saveSoon(); } }, "btn icon danger"),
  ]);
  head.lastChild.dataset.icon = "trash";

  // Réglages, construits au premier dépliage.
  const body = el("div", { class: "ct-body" });
  function nameToggle() { toggle.setAttribute("aria-label", (body.hidden ? "Afficher" : "Masquer") + " les réglages : " + c.label); }
  const setOpen = (open) => {
    if (open && !body.childElementCount) fill();
    body.hidden = !open;
    fc.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    nameToggle();
    if (open) openIds.add(c.id); else openIds.delete(c.id);
  };
  fc.append(head, body);
  setOpen(openIds.has(c.id));
  return fc;

  function fill() {
    const setTo = el("input", { type: "number", placeholder: String(c.value), "aria-label": "Nouvelle valeur" });
    // Limite facultative : vide = aucune.
    const bound = (k, label) => {
      const x = el("input", { type: "number", step: 1, value: c[k] ?? "", placeholder: "aucune", "aria-label": label });
      x.addEventListener("input", () => set(k, x.value === "" ? null : Math.round(Number(x.value) || 0)));
      return el("label", {}, [label, x]);
    };
    const perm = el("select", {}, ROLES.map(([v, t]) => el("option", { value: v, text: t })));
    perm.value = c.permission;
    perm.addEventListener("change", () => set("permission", perm.value));
    const [reply, replyCheck] = messageField(c, "reply", "💀 Mort n°{value} !");
    const [autoReply, autoCheck] = messageField(c, "autoReply", "💪 {delta} pompes grâce à {user} ! ({value} au total)");

    const rules = el("div", { class: "ct-rules" });
    const drawRules = () => rules.replaceChildren(...(c.auto.length ? c.auto.map((a, k) => {
      const type = el("select", { "aria-label": "Événement" }, AUTO.map(([v, t]) => el("option", { value: v, text: t })));
      type.value = a.type;
      type.addEventListener("change", () => { a.type = type.value; saveSoon(); summary(); drawRules(); });
      const amount = el("input", { type: "number", value: a.amount, step: 1, "aria-label": "Valeur ajoutée", title: "Négatif pour retirer" });
      amount.addEventListener("input", () => { a.amount = Math.round(Number(amount.value) || 0); saveSoon(); });
      const extra = [];
      if (a.type === "reward") {
        const reward = el("input", { type: "text", list: "ct-rewards", value: a.reward, placeholder: "Nom exact de la récompense", "aria-label": "Récompense" });
        reward.addEventListener("input", () => { a.reward = reward.value; saveSoon(); });
        extra.push(reward);
      }
      if (a.type === "bits") {
        const per = el("input", { type: "number", min: 1, value: a.per, "aria-label": "Tranche de bits" });
        per.addEventListener("input", () => { a.per = Math.max(1, Math.round(Number(per.value) || 1)); saveSoon(); });
        extra.push(el("span", { text: "tous les" }), per, el("span", { text: "bits" }));
      }
      const del = button("", "Retirer cette règle", () => { c.auto.splice(k, 1); saveSoon(); summary(); drawRules(); }, "btn icon danger");
      del.dataset.icon = "trash";
      return el("div", { class: "ct-rule" }, [type, ...extra, el("span", { text: "→" }), amount, del]);
    }) : [el("p", { class: "help", text: "Aucun événement : le compteur n'avance qu'avec le chat, l'accueil et le panel." })]));
    drawRules();
    const addRule = button("+ Événement", "Faire avancer ce compteur sur un événement Twitch", () => {
      c.auto.push({ type: "reward", reward: "", amount: 1, per: 100 });
      saveSoon(); summary(); drawRules();
    });

    const colorPick = (k, label) => {
      const input = el("input", { type: "color", value: c[k] || "#ffffff" });
      const own = el("input", { type: "checkbox", title: "Couleur propre à ce compteur" });
      own.checked = !!c[k];
      input.disabled = !own.checked;
      own.addEventListener("change", () => { input.disabled = !own.checked; set(k, own.checked ? input.value : ""); });
      input.addEventListener("input", () => set(k, input.value));
      return el("label", { class: "check" }, [own, label, input]);
    };
    const icon = text("icon", { maxlength: 8, placeholder: "💀" });
    icon.addEventListener("input", () => { head.querySelector(".ct-icon").textContent = icon.value || "🔢"; });

    body.append(
      box("Valeur", [el("div", { class: "ct-row" }, [
        el("span", { class: "ct-values", text: `Total : ${c.value} · ce live : ${c.session}` }),
        setTo, button("Fixer", "Mettre le total à cette valeur", () => { if (setTo.value !== "") bump(c, { set: Number(setTo.value) }); }),
        button("↩ Annuler", "Revenir sur le dernier changement", () => bump(c, { undo: true })),
        button("Live à 0", "Remettre à zéro la valeur du live (le total ne change pas)", () => bump(c, { resetSession: true })),
        button("Tout à 0", "Remettre le total à zéro", () => { if (confirm("Remettre « " + c.label + " » à 0 ?")) bump(c, { set: 0 }); }),
      ]), el("div", { class: "ct-grid" }, [
        bound("min", "Jamais en dessous de"),
        bound("max", "Jamais au-dessus de"),
        el("span", { class: "help wide", text: "Vide = aucune limite. Arrivé à la limite, « !mort » ne change plus rien (et n'écrit rien dans le chat)." }),
      ])]),
      box("Chat", [el("div", { class: "ct-grid" }, [
        el("label", {}, ["Commande", text("command", { placeholder: "!mort" })]),
        el("label", {}, ["Qui peut le changer", perm]),
        el("label", {}, ["Pas (+ / −)", num("step", 1, 1e6)]),
        el("label", { title: "Deux changements dans ce délai (deux modos sur la même mort) ne comptent qu'une fois. 0 = désactivé" }, ["Anti-doublon (s)", num("antiDouble", 0, 120)]),
        el("label", { class: "wide" }, ["Message après un changement (vide = aucun)", reply, replyCheck]),
      ])]),
      box("Automatique", [
        rules, el("div", { class: "ct-row" }, [addRule]),
        el("div", { class: "ct-grid" }, [
          el("label", { class: "wide" }, ["Message après un changement automatique (vide = aucun)", autoReply, autoCheck]),
          check("resetOnLive", "Remettre la valeur du live à 0 au début de chaque live"),
        ]),
      ]),
      box("Affichage", [el("div", { class: "ct-grid" }, [
        el("label", {}, ["Icône (emoji)", icon]),
        el("span", { class: "help ct-id", text: "Identifiant (pour ?c= dans OBS) : " + c.id }),
        colorPick("labelColor", "Couleur du nom"),
        colorPick("valueColor", "Couleur du nombre"),
        check("visible", "Afficher dans la source « Compteurs »"),
        check("home", "Afficher sur l'accueil (avec + / −)"),
      ])]),
    );
  }
}

function render() {
  listEl.replaceChildren(...counters.map(card));
}

document.getElementById("add").addEventListener("click", () => {
  const c = { id: "", label: "Victoires", icon: "🏆", command: "!win", value: 0, session: 0, step: 1, permission: "moderator",
    reply: "🏆 {value} victoire(s) !", autoReply: "", min: 0, max: null, antiDouble: 5, resetOnLive: true, visible: true, home: true, labelColor: "", valueColor: "", auto: [] };
  counters.push(c);
  render();
  saveNow().then(() => { openIds.add(c.id); render(); });
});
document.getElementById("reset-session").addEventListener("click", async () => {
  if (!confirm("Remettre à 0 la valeur « ce live » de tous les compteurs ? (Les totaux ne changent pas.)")) return;
  await saveNow();
  counters = await Hark.api("session/reset", {});
  render();
});

// Mise à jour en direct (chat, accueil) : on ne redessine pas pendant une saisie.
Hark.on("counters", (c) => {
  if (document.activeElement && listEl.contains(document.activeElement) && document.activeElement.matches("input:not([type=checkbox]), select, textarea")) {
    // Valeurs seules, sans toucher aux champs.
    c.forEach((n) => { const o = counters.find((x) => x.id === n.id); if (o) { o.value = n.value; o.session = n.session; } });
    document.querySelectorAll(".ct-card .val").forEach((v, i) => { if (counters[i]) v.textContent = counters[i].value; });
    return;
  }
  counters = c;
  render();
});
Hark.api("counters").then((c) => { counters = c; render(); setStatus("Les modifications sont enregistrées automatiquement"); }).catch((err) => setStatus(err.message, "err"));
Hark.api("rewards").then((r) => {
  rewards = r || [];
  const dl = el("datalist", { id: "ct-rewards" }, rewards.map((x) => el("option", { value: x.title, label: x.cost + " points" })));
  document.body.append(dl);
}).catch(() => {});

HarkForms.mount({
  form: document.getElementById("form"),
  status: statusEl,
  collapsible: true,
  previews: () => [frame],
  schema: [
    { legend: "Style de l'overlay", fields: [
      { key: "layout", label: "Disposition", type: "select", options: [["ligne", "Côte à côte"], ["colonne", "Les uns sous les autres"], ["grille", "Grille (nom sous le nombre)"]] },
      { key: "gap", label: "Espace entre les compteurs (px)", type: "range", min: 0, max: 60 },
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille (px)", type: "range", min: 14, max: 120 },
      { key: "labelColor", label: "Couleur du nom", type: "color", gradient: true },
      { key: "valueColor", label: "Couleur du nombre", type: "color", gradient: true },
      { key: "bgColor", label: "Couleur du fond", type: "color", gradient: true },
      { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 60 },
      { key: "bump", label: "Animer quand le nombre change", type: "checkbox" },
      { key: "animation", label: "Animation", type: "select", options: [["saut", "Petit saut"], ["flash", "Éclat lumineux"], ["secousse", "Secousse"], ["defile", "Chiffres qui défilent"]] },
      { key: "showSession", label: "Afficher aussi la valeur du live (« 3 ce live »)", type: "checkbox" },
      { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true, help: 'Classes : .counter, .counter[data-id="mort"], .icon, .label, .value, .session' },
    ]},
  ],
});
