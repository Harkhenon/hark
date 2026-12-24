// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Connexion à OBS : textes d'aide (partagés avec le tableau de bord) et section « Connexion OBS » de l'accueil.
// Le mot de passe saisi ici part au serveur de Hark! (même ordinateur) et n'est jamais renvoyé à la page.
(() => {
  const STATES = {
    off: { icon: "circle-pause", title: "Connexion à OBS désactivée", tone: "idle",
      help: "Active-la pour voir ton live, ton débit et les images perdues sur le tableau de bord." },
    connecting: { icon: "plug", title: "Connexion à OBS…", tone: "idle", help: "Hark! cherche OBS sur cet ordinateur." },
    connected: { icon: "circle-check", title: "Connecté à OBS", tone: "ok", help: "Hark! lit l'état d'OBS toutes les 2 secondes." },
    unreachable: { icon: "unplug", title: "OBS injoignable", tone: "ko",
      help: "OBS est fermé, ou son serveur WebSocket n'est pas activé. Dans OBS : Outils → Paramètres du serveur WebSocket → « Activer le serveur WebSocket »." },
    password: { icon: "key-round", title: "OBS demande un mot de passe", tone: "warn",
      help: "Dans OBS : Outils → Paramètres du serveur WebSocket → « Afficher les informations de connexion », puis copie le mot de passe ici." },
    "auth-failed": { icon: "ban", title: "Mot de passe refusé par OBS", tone: "ko",
      help: "Il ne correspond plus (a-t-il été régénéré dans OBS ?). Recopie-le depuis « Afficher les informations de connexion »." },
    unsupported: { icon: "triangle-exclamation-point", title: "OBS trop ancien", tone: "ko",
      help: "Hark! a besoin d'OBS 28 ou plus récent (obs-websocket 5 intégré). Mets OBS à jour depuis obsproject.com." },
  };

  const post = (action, body) => HarkDom.post("/api/obs/" + action, body);

  window.HarkObs = Object.freeze({ STATES, reconnect: () => post("reconnect") });

  // --- Section « Connexion OBS » ---
  const pane = document.getElementById("obs-pane");
  if (!pane) return;
  const { $, get } = HarkDom;
  const form = $("obs-form");
  let snap = null;

  function render(s) {
    snap = s;
    const st = STATES[s.state] || STATES.unreachable;
    const box = $("obs-state");
    box.className = "obs-state tone-" + st.tone;
    HarkDom.setIcon($("obs-state-icon"), st.icon);
    $("obs-state-title").textContent = st.title + (s.state === "connected" && s.version && s.version.obs ? " · OBS " + s.version.obs : "");
    $("obs-state-help").textContent = st.help;
    $("obs-retry").hidden = s.state === "connected" || !s.enabled;
    $("obs-control").checked = s.allowControl;
    if (s.state === "connected") $("obs-state-help").textContent = st.help + (s.allowControl
      ? " Les plugins autorisés peuvent le piloter (scènes, sources, son)."
      : " Il ne le pilote pas.");
    const dot = $("obs-alert");
    if (dot) dot.hidden = !(s.enabled && ["unreachable", "password", "auth-failed", "unsupported"].includes(s.state));
    if (document.activeElement && form.contains(document.activeElement)) return; // ne pas écraser une saisie en cours
    $("obs-enabled").checked = s.enabled;
    $("obs-port").value = s.port;
    $("obs-password").placeholder = s.hasPassword ? "•••••••• (enregistré, laisse vide pour le garder)" : "aucun";
    // Les étapes d'installation sont mises en avant tant qu'OBS n'est pas joignable : ouvertes ou fermées seulement
    // à l'affichage et quand la connexion change, jamais à chaque relevé (sinon le tuto se referme pendant la lecture).
    const connected = s.state === "connected";
    if (lastConnected !== connected) { $("obs-steps").open = !connected; lastConnected = connected; }
  }

  let lastConnected = null; // dernier état de connexion pour lequel le tuto a été ouvert ou fermé

  async function load() {
    try { render(await get("/api/obs")); } catch {}
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { enabled: $("obs-enabled").checked, port: Number($("obs-port").value) };
    const pw = $("obs-password").value;
    if (pw) body.password = pw;
    if ($("obs-clear").checked) body.password = "";
    const btn = $("obs-save");
    btn.disabled = true;
    try {
      render(await post("settings", body));
      $("obs-password").value = "";
      $("obs-clear").checked = false;
      btn.textContent = "✓ Enregistré";
      setTimeout(() => { btn.textContent = "Enregistrer"; }, 1600);
      setTimeout(load, 1500); // le temps qu'OBS réponde
    } catch (err) { alert("Hark! : " + err.message); } finally { btn.disabled = false; }
  });
  $("obs-retry").addEventListener("click", async () => {
    const btn = $("obs-retry");
    btn.disabled = true;
    try { render(await post("reconnect")); setTimeout(load, 1500); }
    catch (err) { $("obs-state-help").textContent = "Nouvel essai impossible : " + err.message + ". Vérifie que la fenêtre de Hark! est toujours ouverte."; }
    finally { btn.disabled = false; }
  });
  // Pilotage : enregistré tout de suite, sans toucher à la connexion.
  $("obs-control").addEventListener("change", async (e) => {
    try { render(await post("settings", { allowControl: e.target.checked })); } catch (err) { alert("Hark! : " + err.message); load(); }
  });
  $("obs-show").addEventListener("change", (e) => { $("obs-password").type = e.target.checked ? "text" : "password"; });

  load();
  setInterval(() => { if (!pane.hidden && !document.hidden) load(); }, 4000);
})();
