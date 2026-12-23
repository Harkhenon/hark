// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Carte « Répétition générale » de l'accueil (/api/repetition) : lance un faux live et suit son déroulé.
(() => {
  const box = document.getElementById("rehearsal-box");
  if (!box) return;
  const { $, el, get, post, toast } = HarkDom;
  const list = $("rehearsal-list"), sum = $("rehearsal-sum"), go = $("rehearsal-go"), help = $("rehearsal-help");
  const LOOK = {
    wait: ["ellipsis", "En attente", ""], run: ["play", "En cours", "lvl-run"], ok: ["circle-check", "Fait", "lvl-ok"], none: ["circle-check", "Rien à montrer", ""],
    skip: ["ellipsis", "Non joué", ""], warn: ["triangle-exclamation-point", "À vérifier", "lvl-warn"], ko: ["ban", "Problème", "lvl-ko"],
  };
  let running = false, shown = "", timer = null;

  function render(run) {
    const sig = JSON.stringify(run);
    if (sig === shown) return;
    shown = sig;
    running = !!run?.running;
    go.textContent = running ? "Arrêter" : run ? "Recommencer" : "Lancer la répétition";
    go.classList.toggle("primary", !running);
    go.dataset.icon = running ? "square" : "play";
    help.hidden = !!run;
    const steps = run?.steps || [], done = steps.filter((s) => s.state !== "wait" && s.state !== "run").length;
    const bad = steps.some((s) => s.state === "ko") ? "lvl-ko" : steps.some((s) => s.state === "warn") ? "lvl-warn" : "lvl-ok";
    sum.textContent = !run ? "" : running ? `${done} sur ${steps.length}` : run.message;
    sum.className = "bilan-sum " + (!run || running || steps.some((s) => s.state === "skip") ? "" : bad);
    list.hidden = !run;
    list.replaceChildren(...steps.map((s) => {
      const [icon, label, cls] = LOOK[s.state] || LOOK.wait;
      return el("li", { class: cls }, [
        el("span", { class: "bilan-ico", "data-icon": icon, role: "img", "aria-label": label }),
        el("div", {}, [el("b", { text: s.title }), s.detail ? el("p", { text: s.detail }) : null]),
      ]);
    }));
  }

  const visible = () => !document.hidden && go.closest(".home-pane")?.hidden === false && !box.closest("#home-pool");
  async function refresh() {
    clearTimeout(timer);
    try { render((await get("/api/repetition")).run); } catch {} // serveur en redémarrage : l'état d'avant reste affiché
    if (running && visible()) timer = setTimeout(refresh, 1000);
  }
  const soon = () => { if (visible()) refresh(); };

  go.addEventListener("click", async () => {
    go.disabled = true;
    try { render((await post(running ? "/api/repetition/stop" : "/api/repetition/start", {})).run); }
    catch (err) { toast("triangle-exclamation-point", "Répétition impossible", err.message); }
    finally { go.disabled = false; }
    refresh();
  });
  document.addEventListener("visibilitychange", soon);
  window.addEventListener("hark-tab", soon);
  window.addEventListener("load", refresh);
})();
