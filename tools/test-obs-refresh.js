// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de l'actualisation des sources OBS de Hark! après une mise à jour (server/core/obs.js), avec un faux
// obs-websocket : seules les sources navigateur de Hark! sont actualisées, et une seule fois par version.
//   node tools/test-obs-refresh.js

const fs = require("fs");
const os = require("os");
const path = require("path");

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}${!ok && detail ? " — " + detail : ""}`);
}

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
    this.emit({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: true, code: 100 }, responseData: data } });
  }
  close() { this.readyState = 3; }
}
globalThis.WebSocket = FakeWebSocket;

const { createObsClient } = require("../server/core/obs");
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

  // Fond de l'aperçu de la scène Hark! : image de la scène d'OBS (JPEG, 960 px).
  const shot = await new Promise((resolve) => {
    const o = createObsClient({ file: path.join(tmp, "obs.json"), log: () => {}, onConnected: async () => { const img = await o.screenshot("Jeu").catch((e) => e.message); o.stop(); resolve(img); } });
    o.connect();
  });
  check("capture d'une scène (fond de l'éditeur)", shot === "data:image/jpg;base64,AAAA", shot);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} réussi(s), ${failed} échec(s)`);
  process.exit(failed ? 1 : 0);
})();
