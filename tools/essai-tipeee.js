// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Essai de la connexion temps réel de Tipeee, à lancer soi-même (Node 22 ou plus) :
//   node tools/essai-tipeee.js
// Colle l'adresse de ton widget « Alerte de Tip » quand on te la demande (elle n'est ni enregistrée ni envoyée
// ailleurs qu'à Tipeee), puis clique sur « Relancer l'animation » dans ton tableau de bord Tipeee.
// Tout ce qui est affiché a la clé masquée : tu peux copier la sortie telle quelle.

const readline = require("readline");

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a.trim()); }));
}

(async () => {
  const input = await ask("Adresse du widget Tipeee (https://fr.tipeee.com/widgets/…?api_key=…) : ");
  if (process.stdout.isTTY) process.stdout.write("\x1b[1A\x1b[2K\r(adresse collée, effacée de l'écran)\n");
  let key = "";
  try { key = new URL(input).searchParams.get("api_key") || ""; } catch {}
  if (!/^[A-Za-z0-9_\-]{8,200}$/.test(key)) { console.log("✗ Pas de clé « api_key » dans cette adresse."); process.exit(1); }
  const mask = (s) => String(s).split(key).join("••••" + key.slice(-4));
  const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a.map(mask));

  // 1. Poignée de main en HTTPS : la clé est-elle acceptée, et quel protocole ?
  for (const eio of [3, 4]) {
    try {
      const r = await fetch(`https://sso.tipeee.com/socket.io/?EIO=${eio}&transport=polling&access_token=${encodeURIComponent(key)}`);
      log(`Poignée de main EIO=${eio} : HTTP ${r.status} →`, (await r.text()).slice(0, 200));
    } catch (err) { log(`Poignée de main EIO=${eio} : erreur réseau (${err.name})`); }
  }

  // 2. Connexion WebSocket, comme le plugin, pendant 2 minutes.
  for (const eio of [3, 4]) {
    log(`--- WebSocket EIO=${eio} ---`);
    await new Promise((done) => {
      const ws = new WebSocket(`wss://sso.tipeee.com/socket.io/?EIO=${eio}&transport=websocket&access_token=${encodeURIComponent(key)}`);
      let ping = null;
      let opened = false;
      const end = setTimeout(() => { try { ws.close(); } catch {} }, eio === 3 ? 120000 : 15000);
      ws.onopen = () => log("ouvert");
      ws.onmessage = (m) => {
        const s = String(m.data);
        // Les événements sont longs (fiche complète du projet) : on retire « project » pour voir tout le reste.
        let shown = s;
        if (s.startsWith("42")) {
          try { const p = JSON.parse(s.slice(2)); if (p?.[1]?.event?.project) p[1].event.project = "(retiré)"; shown = "42" + JSON.stringify(p); } catch {}
        }
        log("reçu :", shown.slice(0, 1500));
        if (s[0] === "0") {
          opened = true;
          if (eio === 4) ws.send("40");
          else ping = setInterval(() => ws.send("2"), 25000);
          if (eio === 3) log("→ Connecté. Clique maintenant sur « Relancer l'animation » dans ton tableau de bord Tipeee (2 minutes).");
        }
        if (s === "2") ws.send("3");
      };
      ws.onerror = () => log("erreur WebSocket");
      ws.onclose = (e) => { clearInterval(ping); clearTimeout(end); log(`fermé (code ${e.code})`, opened ? "" : "avant l'ouverture"); done(); };
    });
  }
  log("Terminé. Tu peux copier tout ce qui est au-dessus (clé masquée) et réinitialiser ta clé sur Tipeee si tu le souhaites.");
  process.exit(0);
})();
