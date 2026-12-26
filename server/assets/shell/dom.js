// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Outils communs des pages du cœur (accueil et panel), chargés avant tous leurs autres scripts.
(() => {
  const $ = (id) => document.getElementById(id);

  // Élément construit sans HTML : « text » est du texte, les autres clés des attributs (null et false : absents).
  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }

  // Texte placé dans du HTML.
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Icône d'une notification ou d'un état : un nom de /core/icons.css (« save »), sinon l'emoji choisi par un outil.
  const isIconName = (i) => /^[a-z][a-z0-9-]+$/.test(i);
  function setIcon(node, icon) {
    const named = isIconName(icon);
    node.textContent = named ? "" : icon;
    if (named) node.dataset.icon = icon; else delete node.dataset.icon;
    return node;
  }
  const iconHtml = (icon) => (isIconName(icon) ? '<span data-icon="' + icon + '"></span>' : "<span>" + esc(icon) + "</span>");

  // Demandes au serveur de Hark! : la réponse JSON, ou une erreur avec le texte du serveur.
  // « ms » : délai au-delà duquel la demande est abandonnée (sinon, elle peut attendre sans fin et sans rien dire).
  async function request(url, options, ms) {
    let res;
    try { res = await fetch(url, ms ? { ...options, signal: AbortSignal.timeout(ms) } : options); }
    catch (err) { throw err.name === "TimeoutError" ? new Error("Hark! ne répond pas. Ferme les autres onglets de Hark!, puis réessaie.") : err; }
    if (!res.ok) throw new Error((await res.text()) || "erreur " + res.status);
    return res.json();
  }
  const get = (url) => request(url, { cache: "no-store" });
  // Un fichier part tel quel, le reste en JSON.
  const post = (url, body, ms) => request(url, {
    method: "POST",
    headers: { "Content-Type": body instanceof Blob ? "application/octet-stream" : "application/json" },
    body: body instanceof Blob ? body : JSON.stringify(body || {}),
  }, ms);

  // Notification (shell.js, chargé après ce fichier).
  const toast = (icon, title, text) => window.HarkShell?.toast?.(icon, title, text);

  // Rendu qui recrée des boutons ou des champs : le clavier reste sur le même (même data-id, sinon même nom,
  // sinon même place). S'il est maintenant inactif (« Descendre » arrivé en bas), le bouton voisin prend la main.
  function keepFocus(root, draw) {
    const FOCUSABLE = "a[href],button,input,select,textarea,summary,[tabindex]";
    const nameOf = (n) => n.tagName + "|" + (n.dataset.id || n.getAttribute("aria-label") || n.textContent.trim());
    const list = () => [...root.querySelectorAll(FOCUSABLE)];
    const active = document.activeElement;
    if (!root?.contains(active) || active === root) return draw();
    const before = list(), index = before.filter((n) => !n.disabled).indexOf(active), name = nameOf(active);
    const rank = before.filter((n) => nameOf(n) === name).indexOf(active); // deux boutons « Réglages » : le même des deux
    draw();
    if (active.isConnected) return;
    const all = list().filter((n) => !n.disabled), same = list().filter((n) => nameOf(n) === name);
    let next = same[Math.min(rank, same.length - 1)];
    if (next?.disabled) {
      const near = [next.previousElementSibling, next.nextElementSibling];
      next = near.find((n) => n?.matches(FOCUSABLE) && !n.disabled);
    }
    (next || all[Math.min(index, all.length - 1)])?.focus({ preventScroll: true });
  }

  window.HarkDom = Object.freeze({ $, el, esc, keepFocus, get, post, toast, setIcon, iconHtml });
})();
