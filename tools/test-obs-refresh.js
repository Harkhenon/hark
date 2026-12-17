// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de l'actualisation des sources OBS de Hark! après une mise à jour (server/core/obs.js), avec un faux
// obs-websocket : seules les sources navigateur de Hark! sont actualisées, et une seule fois par version.
//   node tools/test-obs-refresh.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const { check, finish, interrupted } = require("./test-lib");

// --- Faux OBS ----------------------------------------------------------------------------------
const INPUTS = {
  "Badge jeux": { url: "http://badges-twitch.localhost:3000/plugins/badges-twitch/stream.html?v=jeux" },
  "Accueil": { url: "http://localhost:3000/" },
  "Autre port": { url: "http://localhost:30001/" },
  "Site externe": { url: "https://example.com/?u=http://localhost:3000/" },
  "Fichier": { url: "", local_file: "C:/chat.html", is_local_file: true },
};
const pressed = [];
class FakeWebSocket {
  constructor() {
    this.readyState = 0;
    setTimeout(() => {
      this.readyState = 1;
      this.onopen && this.onopen();
      this.emit({ op: 0, d: { obsStudioVersion: "31.0.0", obsWebSocketVersion: "5.5.0", rpcVersion: 1 } });
    }, 5);
  }
  emit(msg) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(msg) }), 1); }
  send(raw) {
    const { op, d } = JSON.parse(raw);
    if (op === 1) return this.emit({ op: 2, d: { negotiatedRpcVersion: 1 } });
    if (op !== 6) return;
    let data = {};
    if (d.requestType === "GetCurrentProgramScene") data = { currentProgramSceneName: "Jeu" };
    else if (d.requestType === "GetInputList") data = { inputs: Object.keys(INPUTS).map((inputName) => ({ inputName })) };
    else if (d.requestType === "GetInputSettings") data = { inputSettings: INPUTS[d.requestData.inputName] };
    else if (d.requestType === "PressInputPropertiesButton") pressed.push(d.requestData);
    else if (d.requestType === "GetSourceScreenshot") data = { imageData: "data:image/jpg;base64,AAAA", asked: d.requestData };
    else if (d.requestType === "GetVideoSettings") data = { baseWidth: 1920, baseHeight: 1080 };
    else if (d.requestType === "GetSceneItemList") data = { sceneItems: [
      { sourceName: "Décor", sceneItemEnabled: true, sceneItemTransform: { sourceWidth: 960, sourceHeight: 540, scaleX: 2, scaleY: 2, alignment: 5, positionX: 0, positionY: 0, boundsType: "OBS_BOUNDS_NONE" } },
      { sourceName: "Logo", sceneItemEnabled: false },
      { sourceName: "Cam", sceneItemEnabled: false, sceneItemTransform: { sourceWidth: 0, sourceHeight: 0 } }] };
    this.emit({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: true, code: 100 }, responseData: data } });
  }
  close() { this.readyState = 3; }
}
globalThis.WebSocket = FakeWebSocket;

const { createObsClient, placeOf } = require("../server/core/obs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hark-obs-"));
const ours = new RegExp("^https?://([a-z0-9-]+\\.)?(localhost|127\\.0\\.0\\.1):3000(/|$)", "i");

// Même logique que refreshObsAfterUpdate (server.js) : une fois par version.
function connectOnce(version) {
  return new Promise((resolve) => {
    const file = path.join(tmp, "obs-refresh.json");
    let obs;
    obs = createObsClient({
      file: path.join(tmp, "obs.json"),
      log: () => {},
      onConnected: async () => {
        let done = {};
        try { done = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
        let n = 0;
        if (done.version !== version) {
          n = await obs.refreshBrowserSources((url) => ours.test(url));
          fs.writeFileSync(file, JSON.stringify({ version }));
        }
        obs.stop();
        resolve(n);
      },
    });
    obs.connect();
  });
}

(async () => {
  const n1 = await connectOnce("0.4.2");
  check("2 sources de Hark! actualisées", n1 === 2, String(n1));
  check("les bonnes sources", pressed.map((p) => p.inputName).sort().join(",") === "Accueil,Badge jeux", JSON.stringify(pressed));
  check("bouton « Actualiser le cache »", pressed.every((p) => p.propertyName === "refreshnocache"));
  pressed.length = 0;
  const n2 = await connectOnce("0.4.2");
  check("pas une deuxième fois pour la même version", n2 === 0 && pressed.length === 0);
  const n3 = await connectOnce("0.4.3");
  check("de nouveau à la version suivante", n3 === 2);

  // Fond de l'aperçu de la scène Hark! : image de la scène d'OBS, ou d'une seule de ses sources.
  const ask = (...args) => new Promise((resolve) => {
    const o = createObsClient({ file: path.join(tmp, "obs.json"), log: () => {}, onConnected: async () => { const img = await o.sceneImage(...args).catch((e) => ({ error: e.message })); o.stop(); resolve(img); } });
    o.connect();
  });
  const all = await ask("Jeu");
  check("fond : toute la scène, avec la liste de ses sources (sans l'audio)", all.image && all.place === null && all.sources.map((s) => s.name + s.visible).join() === "Logofalse,Décortrue", JSON.stringify(all));
  const one = await ask("Jeu", "Décor");
  check("fond : une seule source, à sa place", one.source === "Décor" && one.place.x === 0 && one.place.w === 1 && one.place.h === 1, JSON.stringify(one));
  const empty = await ask("Jeu", "Cam");
  check("fond : source sans image signalée", empty.source === "Cam" && empty.image === null, JSON.stringify(empty));
  const gone = await ask("Jeu", "Partie");
  check("fond : source absente, toute la scène", gone.source === "" && !!gone.image, JSON.stringify(gone));

  // Place d'une source dans la scène (fractions d'une scène de 1000×1000).
  const at = (t) => { const p = placeOf({ sourceWidth: 200, sourceHeight: 100, scaleX: 1, scaleY: 1, alignment: 5, positionX: 100, positionY: 100, ...t }, 1000, 1000); return p && [p.x, p.y, p.w, p.h].map((v) => Math.round(v * 1000)).join(); };
  check("place : position et échelle", at({ scaleX: 2, scaleY: 2 }) === "100,100,400,200", at({ scaleX: 2, scaleY: 2 }));
  check("place : rognage", at({ cropLeft: 50, cropTop: 20 }) === "100,100,150,80", at({ cropLeft: 50, cropTop: 20 }));
  check("place : ancrage au centre, en bas à droite", at({ alignment: 0 }) === "0,50,200,100" && at({ alignment: 10 }) === "-100,0,200,100", at({ alignment: 10 }));
  check("place : miroir (la source part de l'autre côté)", at({ scaleX: -1 }) === "-100,100,200,100", at({ scaleX: -1 }));
  const box = { boundsWidth: 400, boundsHeight: 400, boundsAlignment: 0 };
  check("place : cadre, ajusté / rempli / étiré", at({ ...box, boundsType: "OBS_BOUNDS_SCALE_INNER" }) === "100,200,400,200" && at({ ...box, boundsType: "OBS_BOUNDS_SCALE_OUTER" }) === "-100,100,800,400" && at({ ...box, boundsType: "OBS_BOUNDS_STRETCH" }) === "100,100,400,400");
  check("place : source sans taille", at({ sourceWidth: 0 }) === null);

  fs.rmSync(tmp, { recursive: true, force: true });
  finish();
})().catch(interrupted);
