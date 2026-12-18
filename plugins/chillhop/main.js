// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Chillhop » : le fond musical Chillhop Music.
//
// Les radios Chillhop (https://app.chillhop.com) sont des programmes synchronisés : pour chaque station,
// stream.chillhop.com/live/<id> donne les morceaux de la demi-heure à venir, avec leur heure de début et de fin
// et le lien du MP3. Tous les auditeurs entendent le même morceau au même moment, comme une vraie radio.
//
// Ce code suit ce programme et envoie le morceau en cours aux pages :
//   - player.html (source OBS « Lecteur ») joue le MP3 à la bonne position ;
//   - now-playing.html (source « Titre en cours ») affiche pochette, titre et artiste ;
//   - output/chillhop.txt reçoit « artiste — titre » (source « Texte (GDI+) ») ;
//   - !musique dans le chat donne le morceau en cours.

const API = "https://stream.chillhop.com";
const REFRESH_MS = 5 * 60 * 1000; // relecture du programme, par sécurité
const AHEAD_MS = 8 * 60 * 1000; // relire le programme quand il reste moins de 8 min de morceaux connus
const RETRY_MS = 20 * 1000;

// Stations connues (si la liste de Chillhop ne répond pas au démarrage).
const FALLBACK_STATIONS = [
  [12355, "Chillhop Radio"], [12351, "Headbop Beats"], [12352, "Late Night Vibes"], [12354, "Lofi Hip Hop Beats"],
  [12363, "Chill Study Beats"], [12349, "Endless Sunday"], [12356, "Melancholic Mood"], [12357, "Sunshine Beats"],
  [13230, "CH Essentials Spring"], [13231, "CH Essentials Summer"], [13232, "CH Essentials Fall"], [13229, "CH Essentials Winter"],
].map(([id, name]) => ({ id, name, description: "" }));

const str = (v, max = 300) => String(v ?? "").slice(0, max);

// Champ « meta » des stations : JSON encodé en base64 (description courte…).
function decodeMeta(meta) {
  try {
    const bin = atob(String(meta || ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) || {};
  } catch {
    return {};
  }
}

function normalizeTrack(t) {
  const start = Date.parse(t.startTime);
  const end = Date.parse(t.endTime);
  if (!t || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const fallback = t.fileId ? `${API}/mp3/${encodeURIComponent(t.fileId)}` : "";
  const url = /^https:\/\//.test(t.streamUrl || "") ? t.streamUrl : fallback;
  if (!url) return null;
  return {
    id: str(t.id, 40),
    title: str(t.title, 200),
    artists: str(t.artists, 200),
    image: /^https:\/\//.test(t.image || "") ? str(t.image, 500) : "",
    duration: Number(t.duration) || (end - start) / 1000,
    startTime: start,
    endTime: end,
    streamUrl: str(url, 500),
    fallbackUrl: str(fallback, 500),
    spotify: /^[A-Za-z0-9]{10,40}$/.test(t.spotifyId || "") ? "https://open.spotify.com/track/" + t.spotifyId : "",
    releaseDate: str(t.releaseDate, 20),
  };
}

function fill(template, track, station) {
  return String(template || "")
    .replace(/\{titre\}/gi, track ? track.title : "")
    .replace(/\{artiste\}/gi, track ? track.artists : "")
    .replace(/\{station\}/gi, station ? station.name : "")
    .replace(/\{spotify\}/gi, track ? track.spotify : "")
    .trim();
}

module.exports = {
  start(hark) {
    let stations = FALLBACK_STATIONS.slice();
    let schedule = []; // morceaux de la station en cours, triés par heure de début
    let scheduleFor = null; // id de la station de ce programme
    let error = null;
    let lastKey = null;
    let lastText = null;
    let timer = null;
    let loading = null;
    let lastChatAt = 0;

    const S = () => hark.settings.get();
    const station = () => stations.find((s) => s.id === Number(S().station)) || { id: Number(S().station), name: "Station " + S().station, description: "" };
    const current = (now = Date.now()) => (scheduleFor === Number(S().station) ? schedule.find((t) => t.startTime <= now && now < t.endTime) || null : null);
    const nextOf = (track) => (track ? schedule.find((t) => t.startTime >= track.endTime - 1000 && t !== track) || null : null);

    const state = () => {
      const track = current();
      return {
        station: station(),
        playing: !!S().playing,
        volume: Number(S().volume),
        track,
        next: nextOf(track),
        serverNow: Date.now(),
        error,
      };
    };

    async function getJson(path) {
      const res = await fetch(API + path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error(`${path} -> ${res.status}`);
      return res.json();
    }

    async function loadStations() {
      try {
        const data = await getJson("/presets");
        const list = (Array.isArray(data?.stations) ? data.stations : [])
          .filter((s) => Number.isFinite(Number(s.id)) && s.name)
          .map((s) => ({ id: Number(s.id), name: str(s.name, 80), description: str(decodeMeta(s.meta).shortDescription, 200) }));
        if (list.length) stations = list;
      } catch (err) {
        hark.log("Liste des stations indisponible :", err.message);
      }
    }

    // Lit le programme de la station choisie, puis prévient les pages.
    function loadSchedule() {
      if (loading) return loading;
      const id = Number(S().station);
      lastLoad = Date.now();
      loading = (async () => {
        try {
          const list = await getJson("/live/" + encodeURIComponent(id));
          if (!Array.isArray(list)) throw new Error("réponse inattendue");
          const tracks = list.map(normalizeTrack).filter(Boolean).sort((a, b) => a.startTime - b.startTime);
          if (id !== Number(S().station)) return; // station changée entre-temps : le programme suivant arrive
          // On garde les morceaux déjà connus qui ne sont pas finis (le programme peut repartir du morceau en cours).
          const keep = scheduleFor === id ? schedule.filter((t) => t.endTime > Date.now() && t.startTime < (tracks[0]?.startTime ?? Infinity)) : [];
          schedule = [...keep, ...tracks];
          scheduleFor = id;
          if (error) hark.log("Programme Chillhop retrouvé.");
          error = null;
        } catch (err) {
          if (!error) hark.log("Programme Chillhop indisponible :", err.message);
          error = "Chillhop ne répond pas, nouvel essai dans quelques secondes";
        } finally {
          loading = null;
        }
      })();
      return loading.then(() => { publish(true); schedule_(); });
    }

    // Prochain réveil : fin du morceau en cours, ou nouvel essai.
    let lastLoad = 0;
    function schedule_() {
      clearTimeout(timer);
      const now = Date.now();
      const track = current(now);
      const knownUntil = schedule.length ? schedule[schedule.length - 1].endTime : 0;
      // Pas de morceau en cours (ou erreur) : on relit le programme bientôt.
      if (error || !track) {
        timer = setTimeout(loadSchedule, error ? RETRY_MS : 15000);
        return;
      }
      // Programme bientôt épuisé : relecture, au plus une fois par minute.
      const reloadIn = knownUntil - now < AHEAD_MS ? Math.max(0, lastLoad + 60000 - now) : Infinity;
      const endIn = Math.max(200, track.endTime - now + 150);
      if (reloadIn < endIn) timer = setTimeout(loadSchedule, reloadIn);
      else timer = setTimeout(() => { publish(); schedule_(); }, endIn);
    }

    function publish(force = false) {
      const s = state();
      const key = JSON.stringify([s.track?.id, s.track?.startTime, s.station.id, s.playing, s.volume, s.error]);
      if (force || key !== lastKey) {
        lastKey = key;
        hark.broadcast("now", s);
      }
      const text = s.playing && s.track ? fill(S().textFormat, s.track, s.station) : "";
      if (text !== lastText) {
        lastText = text;
        hark.output.write("chillhop.txt", text).catch((err) => hark.log("chillhop.txt :", err.message));
      }
    }

    // Version 1.0.0 : le crédit affiché était « Chillhop Music ». On passe au crédit complet demandé par Chillhop.
    if (String(S().creditText).trim() === "Chillhop Music") {
      hark.settings.set({ creditText: "Music provided by Chillhop Music - https://chillhop.com/creatorcred" }).catch((err) => hark.log("Crédit :", err.message));
    }

    let lastStation = Number(S().station);
    hark.on("settings", (s) => {
      if (Number(s.station) !== lastStation) {
        lastStation = Number(s.station);
        hark.log("Station :", station().name);
        loadSchedule();
      } else {
        publish();
      }
    });

    hark.on("twitch:channel.chat.message", async (e) => {
      const s = S();
      if (!s.chatEnabled) return;
      const word = String(e?.message?.text || "").trim().split(/\s+/)[0].toLowerCase();
      const cmd = String(s.chatCommand || "").trim().toLowerCase();
      if (!cmd || word !== cmd) return;
      if (Date.now() - lastChatAt < Math.max(0, Number(s.chatCooldown) || 0) * 1000) return;
      lastChatAt = Date.now();
      const st = state();
      const reply = st.playing && st.track ? fill(s.chatReply, st.track, st.station) : String(s.chatPausedReply || "").trim();
      if (!reply) return;
      if (e._test) { lastChatAt = 0; hark.log("Test de " + cmd + " : réponse non envoyée :", reply.slice(0, 120)); return; }
      const r = await hark.chat.send(reply.slice(0, 500), e.message_id);
      if (!r.sent) hark.log("!musique non envoyé :", r.reason || "refusé");
    });

    // Partagée : le plugin Commandes s'en sert pour {musique} et {artiste}.
    hark.http.get("/now", () => ({ json: state() }), { shared: true });
    // Commande connue des autres plugins (liste et doublons dans « Commandes »).
    const announce = () => hark.chat.commands(S().chatEnabled && S().chatCommand ? [{ name: S().chatCommand, description: "Morceau en cours" }] : []);
    hark.on("settings", announce);
    announce();
    hark.http.get("/stations", () => ({ json: stations }));
    hark.http.get("/schedule", () => ({ json: schedule.filter((t) => t.endTime > Date.now()) }));
    hark.http.post("/control", async ({ json }) => {
      const a = json?.action;
      if (a === "play" || a === "pause") await hark.settings.set({ playing: a === "play" });
      else if (a === "toggle") await hark.settings.set({ playing: !S().playing });
      else if (a === "station" && Number.isFinite(Number(json.station))) await hark.settings.set({ station: Number(json.station) });
      else if (a === "volume" && Number.isFinite(Number(json.volume))) await hark.settings.set({ volume: Math.max(0, Math.min(100, Number(json.volume))) });
      else if (a === "reload") await loadSchedule();
      else return { status: 400, text: "action inconnue" };
      return { json: state() };
    });

    loadStations().then(() => publish(true));
    loadSchedule();
    setInterval(() => { if (!loading) loadSchedule(); }, REFRESH_MS);
  },
};
