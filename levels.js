/* ============================================================
   DRIFT ONE-TAP — circuitos
   Cada circuito es un BUCLE CERRADO definido por waypoints {x,y} en
   unidades de mundo (x→derecha, y→abajo). El motor muestrea el polígono
   y lo SUAVIZA (smooth): las rectas quedan rectas (soltar) y las esquinas
   se redondean en arcos (mantener pulsado para derrapar). De ahí deriva
   tangente + curvatura, así sabe en cada punto hacia qué lado tuerce.
     waypoints : vértices del trazado (rectas entre ellos)
     smooth    : [pasadas, ventana] de suavizado → controla el radio de curva
     laps      : vueltas a completar
     halfW     : media anchura de la pista (margen de perdón)
   El radio de giro del coche es ~115; las curvas se diseñan ≥ ese radio.
   El "par" (tiempo objetivo para 3★) lo calcula el motor por longitud.
   ============================================================ */
const CIRCUITS = [
  { // 0 — Bucle Neón: rectángulo redondeado, suave (intro)
    laps: 3, halfW: 104, smooth: [6, 4],
    waypoints: [
      [-720,-460],[720,-460],[860,0],[720,460],[-720,460],[-860,0],
    ],
  },
  { // 1 — Centro en S: curva a derecha e izquierda (chicane)
    laps: 3, halfW: 98, smooth: [7, 5],
    waypoints: [
      [-860,-340],[-120,-440],[260,-150],[640,-440],[880,-300],
      [900,300],[420,470],[40,180],[-360,470],[-880,300],
    ],
  },
  { // 2 — Luces del Puerto: largo y fluido
    laps: 2, halfW: 100, smooth: [5, 4],
    waypoints: [
      [-1040,-340],[-360,-560],[360,-540],[840,-340],[1080,140],
      [720,520],[40,600],[-680,500],[-1100,160],
    ],
  },
  { // 3 — Vuelta Torre: técnico (esquinas más cerradas)
    laps: 3, halfW: 92, smooth: [5, 3],
    waypoints: [
      [-620,-440],[-80,-520],[420,-400],[600,0],
      [420,400],[-80,520],[-560,360],[-720,-60],
    ],
  },
  { // 4 — Milla de Medianoche: rápido y largo
    laps: 2, halfW: 110, smooth: [5, 4],
    waypoints: [
      [-1160,-220],[-620,-500],[20,-560],[640,-470],[1180,-200],
      [1230,200],[700,540],[20,600],[-700,520],[-1230,200],
    ],
  },
];
