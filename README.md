# Drift One-Tap

Juego HTML5 cenital de derrape con **control de un dedo** para CrazyGames.
Mantén pulsado para derrapar en las curvas, suelta para enderezar en las rectas.
Encadena derrapes limpios para sumar combo, humo y velocidad.

- **Stack:** HTML + CSS + JavaScript *vanilla*, un solo `<canvas>`, sin dependencias ni build.
- **Modos:** Circuito (vueltas a contrarreloj con récord) y Endless (pista procedural infinita).
- **Móvil-first:** canvas a pantalla completa (altura de mundo fija, ancho según aspect ratio),
  soporte DPR, safe-areas, *pointer events* + teclado (ESPACIO / R).
- **Audio:** sintetizado con WebAudio (motor, derrape, música synthwave, SFX) + botón de silenciar.
- **CrazyGames SDK v3** envuelto en `CG` (funciona con o sin SDK): `init`, `gameplayStart/Stop`,
  intersticial al reintentar (con tope de frecuencia y anti-soft-lock) y recompensado para
  revivir / x2 puntos / desbloquear coches (maneja adblock/`adsDisabledBasicLaunch` con elegancia).
- **Guardado** en localStorage: récords, estrellas, progreso, mute, coches desbloqueados.
- **i18n:** Inglés por defecto + Español (autodetección), como exige CrazyGames.

## Archivos del juego (lo que se sube)
```
index.html  style.css  game.js  levels.js  i18n.js  icono.png
```

## Cómo jugar
- **Mantén pulsado** (o ESPACIO) en las curvas → el coche derrapa siguiendo la curva.
- **Suelta** en las rectas → endereza. Si te sales de la pista, se acaba (puedes revivir).
- Derrapar limpio carga el **TURBO**: más combo = más velocidad, llamas de escape,
  cámara que se aleja y líneas de velocidad (riesgo/recompensa).
- Recoge los **orbes** dorados de la trazada para puntos extra y turbo.
- **Circuito:** completa las vueltas lo más rápido posible (3★ por debajo del *par*).
- **Endless:** sobrevive y suma la mayor distancia/puntuación.

## Acabado visual
Render neón con **bloom** (glow cinematográfico), rejilla de suelo synthwave, ciudad
cenital con parallax, bordes de pista con luces que fluyen, marcas de derrape, humo
con color según combo, partículas, screen-shake, hitstop dramático y viñeta.

## Generar covers y previews (assets de la tienda)
Requiere Python con `pillow`, `numpy`, `imageio` (+ ffmpeg de `imageio-ffmpeg`):
```
python _make_assets.py    # 3 covers (1920x1080, 800x1200, 800x800) + icono.png
python _make_videos.py    # 2 previews (1920x1080 y 1080x1620, ~18 s, sin sonido)
```
Ambos usan la **física real** del juego (autopiloto de pura persecución que derrapa).

## Desarrollo / pruebas headless
- `node --check game.js levels.js i18n.js` — sintaxis.
- La física (cada circuito y endless completables sin salirse) se validó con un autopiloto
  de pura persecución antes de fijar los radios de curva y `STEER`.
