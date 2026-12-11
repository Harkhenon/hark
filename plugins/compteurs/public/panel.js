// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Onglet « Compteurs » : liste des compteurs (+ / −, réglages) et style de l'overlay.
const { el } = HarkForms;
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const frame = document.getElementById("frame");
document.querySelectorAll(".obs-url").forEach((c) => { c.textContent = location.origin + Hark.base + "/" + c.dataset.page; });
const ROLES = [["everyone", "Tout le monde"], ["subscriber", "Abonnés et plus"], ["vip", "VIP et plus"], ["moderator", "Modos et streamer"], ["broadcaster", "Streamer uniquement"]];
let counters = [];
let saveTimer = null;
const setStatus = (t, cls = "") => { statusEl.textContent = t; statusEl.className = "hark-status " + cls; };

function saveSoon() {
  setStatus("Modifications en cours…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const saved = await Hark.api("counters", counters);
      saved.forEach((c, i) => { if (counters[i]) { counters[i].id = c.id; counters[i].command = c.command; } });
      document.querySelectorAll(".ct-id").forEach((n, i) => { n.textContent = "identifiant : " + (counters[i]?.id || ""); });
      setStatus("✓ Compteurs enregistrés", "ok");
    } catch (err) { setStatus("Erreur : " + err.message, "err"); }
  }, 400);
}

async function bump(c, body) {
  clearTimeout(saveTimer);
  await Hark.api("counters", counters);
  counters = await Hark.api("bump", { id: c.id, ...body });
  render();
}

function card(c, i) {
  const set = (k, v) => { c[k] = v; saveSoon(); };
  const input = (k, attrs = {}) => {
    const x = el("input", { type: "text", value: c[k], spellcheck: "false", ...attrs });
    x.addEventListener("input", () => set(k, attrs.type === "number" ? Number(x.value) || 0 : x.value));
    return x;
  };
  const minus = el("button", { type: "button", class: "btn icon", text: "−" });
  const plus = el("button", { type: "button", class: "btn icon", text: "+" });
  const reset = el("button", { type: "button", class: "btn", text: "0" , title: "Remettre à zéro" });
  minus.addEventListener("click", () => bump(c, { delta: -c.step }));
  plus.addEventListener("click", () => bump(c, { delta: c.step }));
  reset.addEventListener("click", () => { if (confirm("Remettre « " + c.label + " » à 0 ?")) bump(c, { set: 0 }); });
  const del = el("button", { type: "button", class: "btn icon danger", title: "Supprimer", text: "🗑" });
  del.addEventListener("click", () => { if (confirm("Supprimer « " + c.label + " » ?")) { counters.splice(i, 1); render(); saveSoon(); } });
  const perm = el("select", {}, ROLES.map(([v, t]) => el("option", { value: v, text: t })));
  perm.value = c.permission;
  perm.addEventListener("change", () => set("permission", perm.value));
  const vis = el("input", { type: "checkbox" });
  vis.checked = c.visible;
  vis.addEventListener("change", () => set("visible", vis.checked));
  return el("fieldset", { class: "ct-card" }, [
    el("div", { class: "ct-head" }, [input("label", { class: "lbl", maxlength: 40 }), minus, el("span", { class: "val", text: String(c.value) }), plus, reset, del]),
    el("div", { class: "ct-grid" }, [
      el("label", {}, ["Commande du chat", input("command", { placeholder: "!mort" })]),
      el("label", {}, ["Qui peut le changer", perm]),
      el("label", {}, ["Pas (+ / −)", input("step", { type: "number", min: 1 })]),
      el("label", { class: "check" }, [vis, "Afficher dans la source « Compteurs »"]),
      el("label", { class: "wide" }, ["Message après un changement", input("reply", { placeholder: "💀 Mort n°{value} !" })]),
      el("span", { class: "help ct-id", text: "identifiant : " + c.id }),
    ]),
  ]);
}

function render() {
  listEl.replaceChildren(...counters.map(card));
}

document.getElementById("add").addEventListener("click", () => {
  counters.push({ id: "", label: "Victoires", command: "!win", value: 0, step: 1, permission: "moderator", reply: "🏆 {value} victoire(s) !", visible: true });
  render();
  saveSoon();
});

Hark.on("counters", (c) => { if (!document.activeElement || !listEl.contains(document.activeElement)) { counters = c; render(); } });
Hark.api("counters").then((c) => { counters = c; render(); setStatus("Les modifications sont enregistrées automatiquement"); }).catch((err) => setStatus(err.message, "err"));

HarkForms.mount({
  form: document.getElementById("form"),
  status: statusEl,
  collapsible: true,
  previews: () => [frame],
  schema: [
    { legend: "Style de l'overlay", fields: [
      { key: "layout", label: "Disposition", type: "select", options: [["ligne", "Côte à côte"], ["colonne", "Les uns sous les autres"]] },
      { key: "fontFamily", label: "Police", type: "font" },
      { key: "googleFont", label: "Charger depuis Google Fonts", type: "checkbox" },
      { key: "textSize", label: "Taille (px)", type: "range", min: 14, max: 120 },
      { key: "labelColor", label: "Couleur du nom", type: "color", gradient: true },
      { key: "valueColor", label: "Couleur du nombre", type: "color", gradient: true },
      { key: "bgColor", label: "Couleur du fond", type: "color", gradient: true },
      { key: "bgOpacity", label: "Opacité du fond (%)", type: "range", min: 0, max: 100 },
      { key: "radius", label: "Arrondi (px)", type: "range", corners: true, min: 0, max: 60 },
      { key: "bump", label: "Petit saut quand le nombre change", type: "checkbox" },
      { key: "customCss", label: "CSS personnalisé", type: "textarea", wide: true, help: 'Classes : .counter, .counter[data-id="mort"], .label, .value' },
    ]},
  ],
});
