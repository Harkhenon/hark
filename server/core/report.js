// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// « Signaler un problème » (page À propos, avis de plantage de l'accueil) : un texte à coller dans un signalement,
// avec les versions, le système, les outils actifs, les derniers plantages et la fin des journaux.
// Tout passe par redact() : jetons, clés, mots de passe, adresses e-mail et nom du compte de l'ordinateur sont masqués.

const os = require("os");

// Ordre important : les motifs les plus précis d'abord.
const RULES = [
  // En-têtes et paramètres d'adresse : Authorization: Bearer …, OAuth …, ?access_token=…, &code=…
  [/\b(Bearer|OAuth)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [masqué]"],
  [/([?&#](?:access_token|refresh_token|token|code|key|apikey|api_key|client_secret|password|secret|state)=)[^&#\s"']+/gi, "$1[masqué]"],
  // Clés JSON ou « clé = valeur » : "clientSecret": "…", password=…, apiKey: …
  [/((?:["']?)(?:[A-Za-z_]*(?:token|secret|password|passwd|apikey|api_key|apiKey|authorization|cookie|key))(?:["']?)\s*[:=]\s*)(["']?)[^"',\s}&]{4,}\2/gi, "$1$2[masqué]$2"],
  // Jetons Twitch (30 caractères a-z0-9) et longues suites qui ressemblent à des secrets.
  [/\boauth:[a-z0-9]{20,}\b/gi, "oauth:[masqué]"],
  [/\b(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{30}\b/g, "[jeton masqué]"],
  [/\b[A-Za-z0-9_-]{40,}\b/g, "[masqué]"],
  // Adresses e-mail.
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-mail masqué]"],
];

function redact(text, { userName = safeUser(), homeDir = safeHome() } = {}) {
  let out = String(text || "");
  for (const [re, by] of RULES) out = out.replace(re, by);
  // Dossier personnel et nom du compte : C:\Users\Prénom\…, /home/prenom/…
  const homes = [homeDir, homeDir && homeDir.replace(/\\/g, "/")].filter((h) => h && h.length > 3);
  for (const h of homes) out = out.split(h).join("~");
  if (userName && userName.length > 2) {
    const esc = userName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`([\\\\/])${esc}(?=[\\\\/])`, "gi"), "$1[utilisateur]");
  }
  return out;
}
function safeUser() { try { return os.userInfo().username; } catch { return ""; } }
function safeHome() { try { return os.homedir(); } catch { return ""; } }

// Fin d'un texte, en lignes entières.
const tailLines = (text, n) => String(text || "").split(/\r?\n/).filter(Boolean).slice(-n).join("\n");

function engine() {
  if (typeof Deno !== "undefined" && Deno.version) return "Deno " + Deno.version.deno;
  return "Node.js " + process.versions.node;
}

// info : { version, launcher, port, obs: { state, version }, plugins: [{ id, version, status }], twitch: { connected, eventSub },
//          crashes: texte de plantages.log, log: journal actuel, previousLog: journal du lancement précédent, problem: texte libre }
function buildReport(info, opts) {
  const lines = [];
  const add = (s = "") => lines.push(s);
  add("## Signalement Hark!");
  add();
  if (info.problem) { add("### Ce qui s'est passé"); add(String(info.problem).slice(0, 4000)); add(); }
  add("### Versions");
  add(`- Hark! ${info.version || "?"} (lanceur : ${info.launcher || "manuel"}, port ${info.port || "?"})`);
  add(`- Moteur : ${engine()}`);
  add(`- Système : ${os.type()} ${os.release()} (${os.arch()}), ${Math.round(os.totalmem() / 2 ** 30)} Go de mémoire`);
  const o = info.obs || {};
  add(`- OBS : ${o.version?.obs ? o.version.obs + " (WebSocket " + (o.version.websocket || "?") + ")" : "version inconnue"}, état : ${o.state || "?"}`);
  add(`- Twitch : ${info.twitch?.connected ? "connecté" : "non connecté"}${info.twitch?.eventSub ? ", temps réel : " + info.twitch.eventSub : ""}`);
  add();
  const pl = (info.plugins || []).filter((p) => p.status !== "disabled");
  add(`### Outils actifs (${pl.length})`);
  add(pl.length ? pl.map((p) => [p.id, p.version, p.status !== "active" ? "[" + p.status + "]" : ""].filter(Boolean).join(" ")).join(", ") : "aucun");
  add();
  if (info.crashes) { add("### Derniers plantages"); add("```"); add(String(info.crashes).trim()); add("```"); add(); }
  add("### Journal (fin)");
  add("```");
  add(tailLines(info.log, 120) || "(vide)");
  add("```");
  if (info.previousLog) {
    add();
    add("### Journal du lancement précédent (fin)");
    add("```");
    add(tailLines(info.previousLog, 60));
    add("```");
  }
  return redact(lines.join("\n"), opts);
}

module.exports = { buildReport, redact };
