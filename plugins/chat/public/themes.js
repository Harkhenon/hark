// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Thèmes du chat, partagés par le chat (chat.html) et le panel de réglages.
// Chaque thème fixe la police, les couleurs et le fond ; le chat ajoute ensuite
// ses effets propres (bordures, ombres…) via la classe CSS theme-<nom>.
window.CHAT_THEMES = {
  classique: { label: "Classique", fontFamily: "Segoe UI", googleFont: false, textColor: "#f2f2f2", textShadow: true,
    bgMode: "solid", bgColor: "#0f0f14", bgOpacity: 55, radius: 8, gap: 6, nameBold: true },
  minimal: { label: "Minimal (sans fond)", fontFamily: "Segoe UI", googleFont: false, textColor: "#ffffff", textShadow: true,
    bgMode: "solid", bgColor: "#000000", bgOpacity: 0, radius: 0, gap: 4, nameBold: true },
  verre: { label: "Verre", fontFamily: "Segoe UI", googleFont: false, textColor: "#ffffff", textShadow: true,
    bgMode: "solid", bgColor: "#ffffff", bgOpacity: 12, radius: 14, gap: 8, nameBold: true },
  neon: { label: "Néon", fontFamily: "Montserrat", googleFont: true, textColor: "#e8f7ff", textShadow: false,
    bgMode: "solid", bgColor: "#07070d", bgOpacity: 80, radius: 10, gap: 10, nameBold: true },
  clair: { label: "Clair", fontFamily: "Segoe UI", googleFont: false, textColor: "#1f1f23", textShadow: false,
    bgMode: "solid", bgColor: "#ffffff", bgOpacity: 92, radius: 12, gap: 8, nameBold: true },
  twitch: { label: "Façon Twitch (compact)", fontFamily: "Inter", googleFont: true, textColor: "#efeff1", textShadow: false,
    bgMode: "solid", bgColor: "#18181b", bgOpacity: 85, radius: 0, gap: 0, nameBold: true },
  retro: { label: "Rétro terminal", fontFamily: "VT323", googleFont: true, textColor: "#33ff66", textShadow: false,
    bgMode: "solid", bgColor: "#000000", bgOpacity: 80, radius: 0, gap: 6, nameBold: false },
  bd: { label: "Bande dessinée", fontFamily: "Bangers", googleFont: true, textColor: "#111111", textShadow: false,
    bgMode: "solid", bgColor: "#ffffff", bgOpacity: 100, radius: 18, gap: 12, nameBold: false },
};
