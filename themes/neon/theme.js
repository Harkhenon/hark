// Néon — script de style. Il tourne isolé : il ne voit que le contexte envoyé par Hark!
// (page, mode, heure…) et ne peut que changer des variables CSS et des classes « theme-… ».

// Teinte au fil de la journée : rose le soir, violet la nuit, cyan le matin, corail l'après-midi.
const HUES = [[0, 280], [6, 190], [12, 15], [18, 330], [24, 280]];

function hueAt(hour, minute) {
  const t = hour + minute / 60;
  for (let i = 0; i < HUES.length - 1; i++) {
    const [h1, a] = HUES[i];
    const [h2, b] = HUES[i + 1];
    if (t >= h1 && t < h2) return Math.round(a + ((b - a) * (t - h1)) / (h2 - h1));
  }
  return 330;
}

HarkTheme.onContext((ctx) => {
  HarkTheme.setVar("--theme-hue", String(hueAt(ctx.hour, ctx.minute)));
  HarkTheme.toggleClass("theme-nuit", ctx.hour >= 22 || ctx.hour < 6);
});
