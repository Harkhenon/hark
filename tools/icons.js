// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Fabrique server/assets/core/icons.css à partir des icônes de Lucide (licence ISC, voir NOTICE).
// À relancer à la main après avoir ajouté un nom à la liste (noms : https://lucide.dev/icons) : node tools/icons.js
// Seul ce script va sur Internet : Hark! lit le fichier fabriqué, qui est dans le dépôt.

const fs = require("fs");
const path = require("path");

const VERSION = "1.93.0";
const NAMES = `
  align-center-horizontal align-center-vertical align-end-horizontal align-end-vertical align-start-horizontal align-start-vertical
  ban bot check chevron-down chevron-up circle-check circle-pause circle-stop clapperboard clipboard-list code copy crown
  download ellipsis external-link eye file-text flask-conical face-slightly-smiling flame folder-open gamepad-2 gem gift globe headphones heart
  image info key-round layout-template link lock lock-open maximize message-circle monitor moon package palette party-popper pause pencil pin
  play plug plus power puzzle radio refresh-cw repeat rocket rotate-ccw satellite-dish save search settings shuffle sparkles
  square star sun sun-moon timer trash triangle-exclamation-point trophy undo-2 unplug video volume-x x zap
`.trim().split(/\s+/);

const HEAD = `/* Icônes au trait de Lucide ${VERSION} (https://lucide.dev, licence ISC : voir NOTICE). Fichier fabriqué par tools/icons.js :
   ne pas le modifier à la main.
   Usage : <button data-icon="save">Enregistrer</button>. L'icône prend la couleur et la taille du texte. */

@layer fw, hark;
@layer fw {
  /* Nom inconnu : « --icon-on » reste vide et rien ne s'affiche. */
  [data-icon] { --icon: initial; --icon-on: initial; }
  [data-icon]::before {
    content: var(--icon-on); display: inline-block; flex: none; width: 1.15em; height: 1.15em; margin-inline-end: .5em; vertical-align: -.22em;
    background: currentColor; -webkit-mask: var(--icon) center / contain no-repeat; mask: var(--icon) center / contain no-repeat;
  }
  :is(.btn, [data-icon]:empty)[data-icon]::before { margin: 0; }
  @media (forced-colors: active) { [data-icon]::before { background: CanvasText; } }

`;

(async () => {
  const rules = [];
  for (const name of NAMES) {
    const res = await fetch(`https://raw.githubusercontent.com/lucide-icons/lucide/${VERSION}/icons/${name}.svg`);
    if (!res.ok) throw new Error(`${name} : réponse ${res.status}`);
    const svg = (await res.text()).replace(/<!--.*?-->/gs, "").replace(/\s+/g, " ").replace(/> </g, "><").replace(/ ?\/>/g, "/>").trim();
    // Seulement du dessin : rien qui s'exécute, ni adresse.
    if (!/^<svg [^>]*>(<(path|circle|rect|line|polyline|polygon|ellipse) [^<>]*\/>)+<\/svg>$/.test(svg)) throw new Error(`${name} : contenu inattendu`);
    const clean = svg.replace(/ (width|height)="24"/g, "").replace(/ class="[^"]*"/, "").replace("currentColor", "#000").replace(/"/g, "'").replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E");
    rules.push(`  [data-icon="${name}"] { --icon-on: ""; --icon: url("data:image/svg+xml,${clean}"); }`);
  }
  const file = path.join(__dirname, "..", "server", "assets", "core", "icons.css");
  fs.writeFileSync(file, HEAD + rules.join("\n") + "\n}\n");
  console.log(`${NAMES.length} icônes, ${Math.round(fs.statSync(file).size / 1024)} Ko`);
})().catch((err) => { console.error(err.message); process.exit(1); });
