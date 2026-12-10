// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Section « Bot du chat » de l'accueil :
//   - style des messages de Hark! (préfixe, /me), avec un aperçu, utile même sans bot ;
//   - compte bot facultatif : un second compte Twitch qui écrit à la place du streamer (voir core/chat-bot.js).
// Les jetons restent sur le serveur, jamais dans la page.
(() => {
  const pane = document.getElementById("bot-pane");
  if (!pane) return;
  const $ = (id) => document.getElementById(id);
  const SAMPLE = "Pas de musique en ce moment.";

  async function post(action, body) {
    const res = await fetch("/api/bot/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  let state = null;
  let note = "";
  let firstRender = true;
  const styleInputs = ["style-prefix-on", "style-prefix", "style-action", "style-with-bot"];
  const editing = () => styleInputs.includes(document.activeElement && document.activeElement.id);

  // Style lu dans le formulaire (pour l'aperçu, avant même l'enregistrement).
  const formStyle = () => ({
    prefixEnabled: $("style-prefix-on").checked,
    prefix: $("style-prefix").value,
    action: $("style-action").checked,
    withBot: $("style-with-bot").value === "true",
  });

  function preview() {
    if (!state) return;
    const st = formStyle();
    const bot = state.connected && state.enabled;
    const applies = !bot || st.withBot;
    $("cp-name").textContent = bot ? state.name : state.streamer || "toi";
    $("cp-sep").textContent = applies && st.action ? " " : ": ";
    $("cp-text").textContent = (applies && st.prefixEnabled ? st.prefix : "") + SAMPLE;
    pane.querySelector(".cp-line").classList.toggle("action", applies && st.action);
    $("style-prefix").disabled = !st.prefixEnabled;

    // /me : il faut l'autorisation « chat:edit » sur le compte qui écrit.
    const warn = [];
    if (st.action && applies && !bot && state.streamer && !state.streamerCanAction) {
      warn.push('Les messages /me demandent une autorisation de plus à ton compte : <a href="/auth">reconnecte ton compte Twitch</a> une fois. En attendant, les messages partent normalement (avec le préfixe).');
    }
    if (st.action && st.withBot && bot && !state.botCanAction) {
      warn.push('Ton bot a été connecté avant l\'ajout des messages /me : <a href="/auth/bot">reconnecte-le</a> une fois pour les autoriser.');
    }
    $("style-warn").innerHTML = warn.join("<br>");
    $("style-warn").hidden = !warn.length;
  }

  function render(s) {
    state = s;
    const box = $("bot-state");
    let icon, title, help, tone;
    if (!s.connected) {
      icon = "💬"; tone = "idle";
      title = "Hark! écrit dans le chat avec ton compte" + (s.streamer ? " (" + s.streamer + ")" : "");
      help = "Ajoute un préfixe ou des messages /me pour distinguer ses messages des tiens, ou connecte un compte bot pour qu'il ait son propre pseudo.";
    } else if (!s.enabled) {
      icon = "⏸️"; tone = "warn";
      title = "Bot " + s.name + " connecté, mais désactivé";
      help = "Hark! écrit avec ton compte. Coche « Envoyer les messages de Hark! avec le compte bot » pour utiliser le bot.";
    } else {
      icon = "🟢"; tone = "ok";
      title = "Les messages de Hark! partent avec " + s.name;
      help = "Commandes, Chillhop et tous les plugins qui écrivent dans le chat utilisent ce compte. Pense à le nommer modérateur : /mod " + s.login;
    }
    if (s.error) { tone = "ko"; help = s.error; }
    box.className = "obs-state tone-" + tone;
    $("bot-state-icon").textContent = icon;
    $("bot-state-title").textContent = title;
    $("bot-state-help").textContent = help;

    if (!editing()) {
      $("style-prefix-on").checked = s.style.prefixEnabled;
      $("style-prefix").value = s.style.prefix;
      $("style-action").checked = s.style.action;
      $("style-with-bot").value = String(s.style.withBot);
    }
    $("bot-enabled").checked = s.enabled;
    $("bot-enabled").disabled = !s.connected;
    $("bot-connect").textContent = s.connected ? "🔑 Changer de compte bot" : "🔑 Connecter un compte bot";
    $("bot-disconnect").hidden = !s.connected;
    $("bot-test").disabled = !s.streamer;
    $("bot-test").title = s.streamer ? "" : "Connecte d'abord ton compte Twitch";
    $("bot-note").textContent = note;
    $("bot-note").style.display = note ? "" : "none";
    if (firstRender) { $("bot-steps").open = false; firstRender = false; }
    const dot = $("bot-alert");
    if (dot) dot.hidden = !s.error;
    preview();
  }

  async function load() {
    try { render(await fetch("/api/bot", { cache: "no-store" }).then((r) => r.json())); } catch {}
  }

  const act = (fn) => async () => {
    try { render(await fn()); } catch (err) { note = "Erreur : " + err.message; load(); }
  };

  // Style : enregistré tout seul, 400 ms après la dernière modification.
  let saveTimer = null;
  const saveStyle = () => {
    preview();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(act(() => { note = "✓ Style enregistré"; return post("style", formStyle()); }), 400);
  };
  for (const id of styleInputs) $(id).addEventListener(id === "style-prefix" ? "input" : "change", saveStyle);

  $("bot-enabled").addEventListener("change", act(() => { note = ""; return post("enabled", { enabled: $("bot-enabled").checked }); }));
  $("bot-disconnect").addEventListener("click", act(() => { note = "Bot déconnecté : Hark! écrit de nouveau avec ton compte."; return post("disconnect"); }));
  $("bot-test").addEventListener("click", act(async () => {
    note = "Envoi…";
    render(state);
    const r = await post("test");
    const viaBot = r.bot.connected && r.bot.enabled;
    note = !r.sent ? "Twitch a refusé le message : " + (r.reason || "raison inconnue")
      : viaBot && r.sender !== r.bot.login ? "Message envoyé, mais avec ton compte (" + r.sender + ") : voir l'avertissement en haut."
      : "✓ Message envoyé par " + r.sender + " : regarde ton chat.";
    return r.bot;
  }));

  load();
  setInterval(() => { if (!pane.hidden && !editing()) load(); }, 5000);
  window.addEventListener("hark-tab", () => { if (!pane.hidden) load(); });
})();
