/* ============================================================
   DRIFT ONE-TAP — i18n (Inglés por defecto + Español)
   CrazyGames exige localización en inglés con fallback a inglés.
   Detecta el idioma del SDK/navegador; si es español → ES, si no → EN.
   Expone globals: LANG, T (tabla activa), applyI18n().
   ============================================================ */
const I18N = {
  en: {
    htmlLang: "en",
    splashSub: "Warming up the tires…",
    touchhint: "HOLD to drift · release to straighten",
    hudMenu: "‹ Menu",
    tagline: "One finger. Hold in the corners to drift,<br>release to straighten. Chain clean drifts.",
    btnCircuit: "🏁 CIRCUIT",
    btnEndless: "♾️ ENDLESS",
    btnSkins: "🎨 Cars",
    btnHow: "❔ How to play",
    btnFull: "⛶ Fullscreen",
    credits: "One finger · rhythm · nerves of steel",
    howTitle: "How to play",
    how1: "👆 <b>Hold</b> (or <b>SPACE</b>) to drift: the car turns following the curve.",
    how2: "✋ <b>Release</b> to straighten and stay on the straights.",
    how3: "🔥 <b>Clean, long</b> drifts = combo, smoke and more speed.",
    how4: "💥 Go <b>off track</b> and it's over (you can revive).",
    how5: "🏁 <b>Circuit</b>: timed laps · <b>Endless</b>: infinite track.",
    howBack: "Got it!",
    selectTitle: "Choose a track",
    lsBack: "‹ Back",
    skinsTitle: "Garage",
    reviveTitle: "Off track! 💥",
    reviveSub: "Get back on the track where you crashed and keep your combo and points.",
    reviveBtn: "▶ Revive · ad",
    reviveRetry: "↻ Retry",
    adLoading: "Loading ad…",
    adUnavailable: "Ad unavailable · retry",
    btnX2: "✦ x2 points · ad",
    x2Done: "✓ x2 applied!",
    retry: "↻ Again",
    share: "📤 Share",
    endMenu: "Menu",
    crashed: "Crashed!",
    finished: "Race finished!",
    bestLap: "Best lap", total: "Total", dist: "Distance", score: "Score",
    par: "Par", lap: "Lap",
    newRecord: "🏆 New record!", yourRecord: "Your best",
    shareCopied: "✓ Copied",
    clean: "CLEAN!", great: "GREAT!", insane: "INSANE!", perfect: "PERFECT!",
    lapWord: "LAP",
    unlockSkin: "▶ Unlock · ad",
    equipped: "Equipped", equip: "Equip",
    shareMsg: (mode, val, extra) => `🏎️ Drift One-Tap — ${mode}: ${val} (${extra}). Can you beat me?`,
    circuitName: "Circuit", endlessName: "Endless",
    levels: ["Neon Loop", "Downtown S", "Harbor Lights", "Tower Run", "Midnight Mile"],
    skinNames: ["Emerald", "Gold Rush", "Heatwave", "Violet", "Ice", "Phantom"],
  },
  es: {
    htmlLang: "es",
    splashSub: "Calentando neumáticos…",
    touchhint: "MANTÉN pulsado para derrapar · suelta para enderezar",
    hudMenu: "‹ Menú",
    tagline: "Un dedo. Mantén pulsado en las curvas para derrapar,<br>suelta para enderezar. Encadena derrapes limpios.",
    btnCircuit: "🏁 CIRCUITO",
    btnEndless: "♾️ ENDLESS",
    btnSkins: "🎨 Coches",
    btnHow: "❔ Cómo jugar",
    btnFull: "⛶ Pantalla",
    credits: "Un dedo · ritmo · nervios de acero",
    howTitle: "Cómo se juega",
    how1: "👆 <b>Mantén pulsado</b> (o <b>ESPACIO</b>) para derrapar: el coche gira siguiendo la curva.",
    how2: "✋ <b>Suelta</b> para enderezar y seguir recto en las rectas.",
    how3: "🔥 Derrapes <b>limpios y largos</b> = combo, humo y más velocidad.",
    how4: "💥 Si te <b>sales de la pista</b>, se acaba (puedes revivir).",
    how5: "🏁 <b>Circuito</b>: vueltas a contrarreloj · <b>Endless</b>: pista infinita.",
    howBack: "¡Entendido!",
    selectTitle: "Elige circuito",
    lsBack: "‹ Volver",
    skinsTitle: "Garaje",
    reviveTitle: "¡Te saliste! 💥",
    reviveSub: "Vuelve a la pista justo donde caíste y conserva combo y puntos.",
    reviveBtn: "▶ Revivir · anuncio",
    reviveRetry: "↻ Reintentar",
    adLoading: "Cargando anuncio…",
    adUnavailable: "Anuncio no disponible · reintenta",
    btnX2: "✦ x2 puntos · anuncio",
    x2Done: "✓ ¡x2 aplicado!",
    retry: "↻ Otra vez",
    share: "📤 Compartir",
    endMenu: "Menú",
    crashed: "¡Te estrellaste!",
    finished: "¡Carrera completada!",
    bestLap: "Mejor vuelta", total: "Total", dist: "Distancia", score: "Puntos",
    par: "Objetivo", lap: "Vuelta",
    newRecord: "🏆 ¡Nuevo récord!", yourRecord: "Tu mejor",
    shareCopied: "✓ Copiado",
    clean: "¡LIMPIO!", great: "¡GENIAL!", insane: "¡BRUTAL!", perfect: "¡PERFECTO!",
    lapWord: "VUELTA",
    unlockSkin: "▶ Desbloquear · anuncio",
    equipped: "Equipado", equip: "Equipar",
    shareMsg: (mode, val, extra) => `🏎️ Drift One-Tap — ${mode}: ${val} (${extra}). ¿Puedes superarme?`,
    circuitName: "Circuito", endlessName: "Endless",
    levels: ["Bucle Neón", "Centro en S", "Luces del Puerto", "Vuelta Torre", "Milla de Medianoche"],
    skinNames: ["Esmeralda", "Oro", "Brasa", "Violeta", "Hielo", "Fantasma"],
  },
};

let LANG = "en", T = I18N.en;
(function detectLang() {
  let code = "";
  try {
    if (window.CrazyGames && window.CrazyGames.SDK && window.CrazyGames.SDK.user) {
      code = window.CrazyGames.SDK.user.systemInfo?.countryCode || "";
    }
  } catch {}
  const nav = (navigator.language || navigator.userLanguage || "").toLowerCase();
  if (nav.startsWith("es")) { LANG = "es"; T = I18N.es; }
})();

function applyI18n() {
  document.documentElement.lang = T.htmlLang;
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const k = el.getAttribute("data-i18n");
    if (T[k] != null) el.innerHTML = T[k];
  });
}
applyI18n();
