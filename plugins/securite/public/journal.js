// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Une ligne du journal et ses boutons : partagé par le panel et la page d'alertes (dock OBS).
const Journal = (() => {
  const ICONS = { message: "💬", mode: "🛡️", attack: "🚨" };
  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function when(at) {
    const d = new Date(at), time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " " + time;
  }
  // act(id, quoi) : appelé par les boutons. timeout : minutes d'exclusion.
  function row(e, act, timeout) {
    const r = node("div", `jr ${e.level}${e.seen ? "" : " new"}`), head = node("div", "jr-head"), body = node("div", "jr-text", e.text);
    head.append(node("span", "", ICONS[e.kind] || "•"), node("b", "jr-user", e.user || e.label));
    if (e.user) head.append(node("span", "jr-label", e.label));
    head.append(node("span", "jr-status" + (e.status === "échec" ? " bad" : ""), e.status + (e.escalated ? " (récidive)" : "")), node("time", "", when(e.at)));
    r.append(head, body);
    if (e.found && e.kind === "message") r.append(node("div", "jr-found", "Repéré : " + e.found));
    if (e.error) r.append(node("div", "jr-error", "⚠️ " + e.error));
    const bar = node("div", "jr-bar");
    const button = (text, what, title) => { const b = node("button", "btn small", text); b.type = "button"; b.title = title; b.addEventListener("click", () => act(e.id, what, e)); bar.append(b); };
    if (!e.seen) button("Vu", "seen", "Ranger cette alerte");
    if (e.userId && !e.test) {
      const out = /^(exclu|banni)/.test(e.status), kept = /^(signalé|essai|échec|pardonné)/.test(e.status);
      if (kept && e.messageId) button("Effacer", "delete", "Effacer ce message du chat");
      if (!out) button(`Exclure ${timeout} min`, "timeout", "Empêcher cette personne d'écrire pendant un moment");
      if (e.status !== "banni") button("Bannir", "ban", "Exclure pour toujours");
      if (out) button("Pardonner", "pardon", "Lever l'exclusion ou le bannissement");
      if (e.status !== "de confiance") button("Faire confiance", "trust", "Ne plus jamais filtrer cette personne (et lever sa sanction)");
    }
    if (bar.children.length) r.append(bar);
    return r;
  }
  return { row };
})();
