/* Hark! — Copyright (c) 2026 Harkhenon
   Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE. */

// Cartes et blocs qui se replient (<details>) : ouverture et fermeture en douceur, sur l'accueil, le panel et les pages
// des plugins. En JavaScript (animation de la hauteur) pour marcher aussi dans le dock d'OBS, dont le moteur est trop
// ancien pour l'animation en CSS. Instantané avec « réduire les animations », et quand une page ouvre une carte
// elle-même (recherche, « tout déplier »).
(() => {
  if (window.__harkDetails || typeof Element.prototype.animate !== "function") return;
  window.__harkDetails = true;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const height = (el) => el.getBoundingClientRect().height;

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey || reduce.matches) return;
    const summary = e.target.closest && e.target.closest("summary");
    const d = summary && summary.parentElement;
    if (!(d instanceof HTMLDetailsElement) || d.querySelector(":scope > summary") !== summary) return;
    // Bouton, lien ou champ dans l'en-tête : on laisse faire la page.
    const ctl = e.target.closest("a, button, input, select, textarea, label");
    if (ctl && ctl !== summary && summary.contains(ctl)) return;
    e.preventDefault();

    const opening = d._harkAnim ? !d._harkOpening : !d.open;
    const start = height(d);
    const old = d._harkAnim;
    d._harkAnim = null;
    if (old) old.cancel();
    // Hauteurs ouverte et fermée, mesurées sans animation.
    d.open = false;
    const closed = height(d);
    d.open = true;
    const end = opening ? height(d) : closed;
    d.style.overflow = "hidden";
    d.style.boxSizing = "border-box";
    const a = d.animate({ height: [start + "px", end + "px"] }, { duration: 220, easing: "ease" });
    d._harkAnim = a;
    d._harkOpening = opening;
    const done = () => {
      if (d._harkAnim !== a) return; // remplacée par un clic en cours d'animation
      d._harkAnim = null;
      d.style.overflow = "";
      d.style.boxSizing = "";
      if (!opening) d.open = false;
    };
    a.onfinish = done;
    a.oncancel = done;
  });
})();
