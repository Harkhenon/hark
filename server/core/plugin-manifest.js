// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Fiche d'un plugin (plugin.json) : contrôle et nettoyage, autorisations qu'il peut demander, et leur description
// pour l'utilisateur.

const crypto = require("crypto");
const path = require("path");
const { ID_RE, str, readIdentity } = require("./packages");

const HELIX_RE = /^(GET|POST|PATCH|PUT|DELETE) (\/[a-z0-9_/]+)$/;
const OUTPUT_RE = /^[\w.-]{1,60}\.txt$/;
const HOST_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
// Pilotage d'OBS qu'un plugin peut demander (permission « obs »), et leur description pour l'utilisateur.
const OBS_PERMS = {
  watch: "savoir quelle scène est affichée",
  game: "savoir quel jeu OBS montre",
  scene: "changer de scène",
  source: "afficher ou cacher des sources",
  audio: "couper ou rétablir le son des sources audio",
};

// Événements Twitch (EventSub) qu'un plugin peut demander, et comment s'y abonner.
const EVENT_TYPES = {
  "channel.follow": { label: "les nouveaux follows", version: "2", condition: (id) => ({ broadcaster_user_id: id, moderator_user_id: id }) },
  "channel.subscribe": { label: "les nouveaux abonnements", version: "1" },
  "channel.subscription.message": { label: "les réabonnements (avec leur message)", version: "1" },
  "channel.subscription.gift": { label: "les subs offerts", version: "1" },
  "channel.cheer": { label: "les bits (cheers)", version: "1" },
  "channel.raid": { label: "les raids reçus", version: "1", condition: (id) => ({ to_broadcaster_user_id: id }) },
  // Même abonnement Twitch (« twitch »), dans l'autre sens : les raids lancés par la chaîne.
  "channel.raid.out": { label: "les raids que tu lances", version: "1", twitch: "channel.raid", condition: (id) => ({ from_broadcaster_user_id: id }) },
  "channel.channel_points_custom_reward_redemption.add": { label: "les récompenses de points de chaîne", version: "1" },
  "channel.chat.message": { label: "les messages du chat", version: "1", condition: (id) => ({ broadcaster_user_id: id, user_id: id }) },
  "stream.online": { label: "le début du live", version: "1" },
  "stream.offline": { label: "la fin du live", version: "1" },
  "channel.update": { label: "les changements de titre, de catégorie et de tags de la chaîne", version: "2" },
  // Objectifs créés sur Twitch (tableau de bord › Objectifs). scope : autorisation facultative ; sans elle (compte
  // pas encore reconnecté), Hark! ne s'y abonne pas, sans erreur.
  "channel.goal.begin": { label: "le début d'un objectif Twitch", version: "1", scope: "channel:read:goals" },
  "channel.goal.progress": { label: "l'avancée d'un objectif Twitch", version: "1", scope: "channel:read:goals" },
  "channel.goal.end": { label: "la fin d'un objectif Twitch", version: "1", scope: "channel:read:goals" },
  // Sondages et prédictions de Twitch (chaînes affiliées ou partenaires), lancés depuis Hark! ou sur Twitch.
  "channel.poll.begin": { label: "le début d'un sondage Twitch", version: "1", scope: "channel:manage:polls" },
  "channel.poll.progress": { label: "les votes d'un sondage Twitch", version: "1", scope: "channel:manage:polls" },
  "channel.poll.end": { label: "la fin d'un sondage Twitch", version: "1", scope: "channel:manage:polls" },
  "channel.prediction.begin": { label: "le début d'une prédiction Twitch", version: "1", scope: "channel:manage:predictions" },
  "channel.prediction.progress": { label: "les mises d'une prédiction Twitch", version: "1", scope: "channel:manage:predictions" },
  "channel.prediction.lock": { label: "le verrouillage d'une prédiction Twitch", version: "1", scope: "channel:manage:predictions" },
  "channel.prediction.end": { label: "la fin d'une prédiction Twitch", version: "1", scope: "channel:manage:predictions" },
};

const CATEGORIES = ["ecran", "chat", "interaction", "live", "musique", "dons", "autre"];

// Vérifie plugin.json. Renvoie le manifeste nettoyé, ou lance une erreur lisible.
function validateManifest(raw, dir) {
  const identity = readIdentity(raw, "plugin.json", "🧩");
  const { name } = identity;
  const m = {
    ...identity,
    // Rayon de la page « Mes outils » (filtres) : une valeur connue, sinon « autre ».
    category: CATEGORIES.includes(raw.category) ? raw.category : "autre",
    main: null,
    permissions: { events: [], helix: [], chat: [], output: [], media: false },
    panel: [],
    sources: [],
    homePanel: null,
    settings: raw.settings && typeof raw.settings === "object" && !Array.isArray(raw.settings) ? raw.settings : {},
    shared: [],
    dependencies: [],
  };
  // Autres plugins dont ce plugin se sert : { plugin, name, features, required }. Sans eux, les fonctionnalités
  // « features » sont coupées (required : le plugin entier). Hark! le signale à l'utilisateur et au plugin.
  for (const d of Array.isArray(raw.dependencies) ? raw.dependencies.slice(0, 10) : []) {
    const id = String(d?.plugin ?? "");
    if (!ID_RE.test(id)) throw new Error("Dépendance invalide (« plugin » : identifiant d'un outil) : " + id);
    if (id === identity.id) throw new Error("Un outil ne peut pas dépendre de lui-même");
    if (m.dependencies.some((x) => x.plugin === id)) continue;
    m.dependencies.push({ plugin: id, name: str(d.name, 40) || id, features: str(d.features, 160), required: d.required === true });
  }
  // Réglages communs à toutes les versions d'affichage (comportement du plugin, données) : clés de « settings ».
  for (const k of Array.isArray(raw.sharedSettings) ? raw.sharedSettings : []) {
    if (typeof k === "string" && Object.prototype.hasOwnProperty.call(m.settings, k) && !m.shared.includes(k)) m.shared.push(k);
  }
  if (raw.main != null) {
    const main = str(raw.main, 200);
    const file = path.resolve(dir, main);
    if (!main.endsWith(".js") || !file.startsWith(path.resolve(dir) + path.sep)) throw new Error("« main » doit être un fichier .js de l'outil");
    m.main = path.relative(dir, file);
  }
  const p = raw.permissions || {};
  for (const e of Array.isArray(p.events) ? p.events : []) {
    if (!EVENT_TYPES[e]) throw new Error("Événement Twitch inconnu : " + e);
    if (!m.permissions.events.includes(e)) m.permissions.events.push(e);
  }
  for (const h of Array.isArray(p.helix) ? p.helix : []) {
    const match = HELIX_RE.exec(String(h));
    if (!match || match[2].startsWith("/eventsub")) throw new Error("Route de l'API Twitch refusée : " + h);
    m.permissions.helix.push(match[1] + " " + match[2]);
  }
  for (const c of Array.isArray(p.chat) ? p.chat : []) {
    if (c !== "send") throw new Error("Autorisation de chat inconnue : " + c);
    m.permissions.chat = ["send"];
  }
  for (const o of Array.isArray(p.output) ? p.output : []) {
    if (!OUTPUT_RE.test(o)) throw new Error("Fichier output refusé : " + o);
    m.permissions.output.push(o);
  }
  m.permissions.media = p.media === true;
  // Sites Internet que le code du plugin peut contacter, en HTTPS (port 443) uniquement.
  // Ajouté seulement s'il est déclaré : l'accord déjà donné aux plugins sans réseau reste valable.
  const network = [];
  for (const h of Array.isArray(p.network) ? p.network.slice(0, 10) : []) {
    const host = String(h).trim().toLowerCase();
    if (!HOST_RE.test(host) || /^[\d.]+$/.test(host) || host === "localhost" || host.endsWith(".localhost")) {
      throw new Error("Site refusé dans « network » (nom de domaine attendu, sans adresse locale ni IP) : " + h);
    }
    if (!network.includes(host)) network.push(host);
  }
  if (network.length) m.permissions.network = network;
  // Pilotage d'OBS, ajouté seulement s'il est déclaré (même raison que « network »).
  const obsPerms = [];
  for (const o of Array.isArray(p.obs) ? p.obs : []) {
    if (!OBS_PERMS[o]) throw new Error("Permission OBS inconnue : " + o + " (watch, game, scene, source ou audio)");
    if (!obsPerms.includes(o)) obsPerms.push(o);
  }
  if (obsPerms.length) m.permissions.obs = obsPerms;
  const page = (v) => {
    const s = str(v, 200);
    const file = path.resolve(dir, "public", s);
    if (!s || !file.startsWith(path.resolve(dir, "public") + path.sep)) throw new Error("Page invalide : " + v);
    return path.relative(path.join(dir, "public"), file).split(path.sep).join("/");
  };
  for (const t of Array.isArray(raw.panel) ? raw.panel.slice(0, 6) : []) {
    m.panel.push({ id: str(t.id, 30) || "reglages", label: str(t.label, 30) || name, page: page(t.page) });
  }
  // Boîte dépliable sur l'accueil, qui affiche une page du plugin (réglages rapides, à portée de main).
  if (raw.homePanel && typeof raw.homePanel === "object") {
    m.homePanel = {
      title: str(raw.homePanel.title, 40) || name,
      icon: str(raw.homePanel.icon, 8) || m.icon,
      page: page(raw.homePanel.page),
      height: Math.min(1200, Math.max(80, Number(raw.homePanel.height) || 300)),
    };
  }
  for (const s of Array.isArray(raw.sources) ? raw.sources.slice(0, 12) : []) {
    m.sources.push({
      label: str(s.label, 40) || name,
      description: str(s.description, 160),
      icon: str(s.icon, 8) || m.icon,
      page: page(s.page),
      width: Number(s.width) || 800,
      height: Number(s.height) || 600,
    });
  }
  return m;
}

// Empreinte de ce qui demande l'accord de l'utilisateur : si elle change (mise à jour du
// plugin qui réclame plus de droits), le plugin attend une nouvelle approbation.
const fingerprint = (m) => crypto.createHash("sha1").update(JSON.stringify({ main: !!m.main, permissions: m.permissions })).digest("hex");

// Autorisations en clair, pour l'accueil et la fenêtre d'installation.
function describePermissions(m) {
  const out = [];
  if (m.main) {
    // Deno est obligatoire : l'isolation réseau est toujours active. « offline » = pas de permission réseau déclarée.
    const offline = !m.permissions.network;
    out.push({ icon: "settings", text: "Exécute du code, isolé : il ne peut écrire que dans son propre dossier de données" + (offline ? ", sans accès à Internet" : "") });
  }
  if (m.permissions.events.length) out.push({ icon: "satellite-dish", text: "Reçoit " + m.permissions.events.map((e) => EVENT_TYPES[e].label).join(", ") });
  if (m.permissions.chat.includes("send")) out.push({ icon: "message-circle", text: "Écrit dans le chat avec ton compte Twitch (ou ton compte bot)", warn: true });
  for (const h of m.permissions.helix) out.push({ icon: "plug", text: "API Twitch : " + h, warn: !h.startsWith("GET ") });
  if (m.permissions.output.length) out.push({ icon: "file-text", text: "Écrit dans output/ : " + m.permissions.output.join(", ") });
  if (m.permissions.media) out.push({ icon: "image", text: "Enregistre des images et des sons que tu choisis" });
  if (m.permissions.obs) {
    // « watch » et « game » ne font que lire : pas d'avertissement pour eux.
    const drive = m.permissions.obs.filter((o) => o !== "watch" && o !== "game");
    if (drive.length) out.push({ icon: "clapperboard", text: "Pilote OBS, si tu l'autorises dans « Connexion OBS » : " + drive.map((o) => OBS_PERMS[o]).join(", "), warn: true });
    else if (m.permissions.obs.includes("watch")) out.push({ icon: "clapperboard", text: "Sait quelle scène d'OBS est affichée" });
    if (m.permissions.obs.includes("game")) out.push({ icon: "gamepad-2", text: "Sait quel jeu OBS montre : nom du programme et titre de sa fenêtre" });
  }
  if (m.permissions.network) out.push({ icon: "globe", text: "Contacte ces sites Internet (HTTPS) : " + m.permissions.network.join(", "), warn: true });
  if (!out.length) out.push({ icon: "circle-check", text: "Aucune autorisation particulière (pages seulement)" });
  return out;
}

module.exports = { EVENT_TYPES, validateManifest, fingerprint, describePermissions };
