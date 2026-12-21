// Dessins « Comment faire ? » calculés (ED-31, EQ-27) : un dessin pour chaque exercice de la bibliothèque qui n'a pas
// de dessin fait à la main dans beginner.js. Chaque position est décrite par des angles, articulation par articulation,
// avec les longueurs des dessins faits à la main : même trait, mêmes proportions, mêmes objets (banc, barre, poulie…).
// Les angles sont convertis en points au chargement, dans le format `Pose` de beginner.js.

/** @typedef {import("./beginner.js").Pose} Pose */

/** @typedef {Record<string, number[]>} Joints  points d'une position calculée, par nom */
/** @typedef {string|number[]|[string, number, number]} Spot  un point : son nom, x,y, ou [nom, dx, dy] (décalé) */
/**
 * @typedef {object} Extras  ce qui accompagne le corps, en points ou en fonction des points (pour coller au corps)
 * @property {Spot[]|((j: Joints) => Spot[])} [w]  haltères (ou kettlebell)
 * @property {Spot[]|((j: Joints) => Spot[])} [d]  disques de barre
 * @property {Spot[]|((j: Joints) => Spot[])} [g]  poignées (ou bâton, barre fixe vue de côté)
 * @property {string[]|((j: Joints) => string[])} [o]  objets, en chemins SVG
 * @property {string[]|((j: Joints) => string[])} [c]  câbles et élastiques, en chemins SVG
 */
/**
 * @typedef {Extras & { at?: [string, number, number], head?: number, leg?: number[], arm?: number[], scale?: number,
 *   armLen?: number[] }} SideOpts  réglages d'une position de profil (voir side)
 */
/**
 * @typedef {Extras & { arm2?: number[], leg?: number[], leg2?: number[], legLen?: number[], armLen?: number[],
 *   trunk?: number, sit?: boolean, y?: number, lift?: number, dx?: number, shrug?: number, tilt?: number, neck?: number,
 *   scale?: number }} FaceOpts  réglages d'une position de face (voir face)
 */

/** Longueurs de profil : pied, tibia, cuisse, tronc, bras, avant-bras, et de l'épaule au centre de la tête. */
const LEN = Object.freeze({ foot: 9, shin: 20, thigh: 21, trunk: 28, arm: 14, fore: 12, head: 12 });
const RAD = Math.PI / 180;
/** Point à `len` de `p` dans la direction `a` (degrés : 0 vers la droite, 90 vers le bas, -90 vers le haut). @param {number[]} p @param {number} len @param {number} a */
const toward = (p, len, a) => [p[0] + len * Math.cos(a * RAD), p[1] + len * Math.sin(a * RAD)];
/** @param {number[]} p @returns {number[]} */
const rnd = p => [Math.round(p[0]), Math.round(p[1])];
/** @param {number[][]} pts */
const line = pts => pts.map(p => `${Math.round(p[0])},${Math.round(p[1])}`).join(" ");
/** « x y » d'un point, pour un chemin SVG. @param {number[]} q */
const xy = q => `${Math.round(q[0])} ${Math.round(q[1])}`;
/** Point entre a (t = 0) et b (t = 1). @param {number[]} a @param {number[]} b @param {number} t */
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** Segment de a à b. @param {number[]} a @param {number[]} b */
const seg = (a, b) => `M${xy(a)}L${xy(b)}`;
/** Segment parallèle à a → b, décalé de `off` (à droite du sens a → b) et prolongé de `ext` à chaque bout. @param {number[]} a @param {number[]} b @param {number} off @param {number} [ext] */
function beside(a, b, off, ext = 0) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1], u[0]];
  return seg([a[0] - u[0] * ext + n[0] * off, a[1] - u[1] * ext + n[1] * off], [b[0] + u[0] * ext + n[0] * off, b[1] + u[1] * ext + n[1] * off]);
}
/** Cercle (ballon, roue, rouleau). @param {number[]} c @param {number} r */
const ring = (c, r) => `M${xy([c[0] - r, c[1]])}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** Équipement et objets d'une position. @param {Joints} j @param {Extras} opt @param {Pose} out @returns {Pose} */
function withExtras(j, opt, out) {
  /** @param {any} s @returns {number[]} */
  const spot = s => (typeof s === "string" ? j[s] : typeof s[0] === "string" ? [j[s[0]][0] + s[1], j[s[0]][1] + s[2]] : s);
  /** @param {any} v @returns {any[]} */
  const list = v => (typeof v === "function" ? v(j) : v);
  if (opt.w) out.w = list(opt.w).map(s => rnd(spot(s)));
  if (opt.d) out.d = list(opt.d).map(s => rnd(spot(s)));
  if (opt.g) out.g = list(opt.g).map(s => rnd(spot(s)));
  if (opt.o) out.o = [...list(opt.o)];
  if (opt.c) out.c = [...list(opt.c)];
  return out;
}

/**
 * Position de profil, tournée vers la droite. `a` : angles du pied (talon → pointe), du tibia (talon → genou), de la
 * cuisse (genou → hanche), du tronc (hanche → épaule), du bras (épaule → coude) et de l'avant-bras (coude → main).
 * Points : toe, heel, knee, hip, sh, el, hand, head ; knee2, heel2, toe2, el2, hand2 pour les membres éloignés.
 * `at` [point, x, y] : le point posé (défaut : talon en 56,91) ; `head` : angle épaule → tête (défaut : le tronc) ;
 * `leg` [pied, tibia, cuisse] et `arm` [bras, avant-bras] : jambe et bras éloignés (mêmes sens), plus pâles ;
 * `scale` : un peu plus petit, pour une position qui monte (saut, pointe des pieds) et doit tenir dans le cadre ;
 * `armLen` : longueurs du bras et de l'avant-bras, plus courtes quand le bras pointe vers nous.
 * @param {number[]} a
 * @param {SideOpts} [opt]
 * @returns {Pose}
 */
function side(a, opt = {}) {
  const [foot, shin, thigh, trunk, arm, fore] = a;
  const k = opt.scale || 1;
  /** @type {Joints} */
  const p = { heel: [0, 0] };
  p.toe = toward(p.heel, LEN.foot * k, foot);
  p.knee = toward(p.heel, LEN.shin * k, shin);
  p.hip = toward(p.knee, LEN.thigh * k, thigh);
  p.sh = toward(p.hip, LEN.trunk * k, trunk);
  const [ul, fl] = opt.armLen || [LEN.arm, LEN.fore];
  p.el = toward(p.sh, ul * k, arm);
  p.hand = toward(p.el, fl * k, fore);
  p.head = toward(p.sh, LEN.head * k, opt.head ?? trunk);
  if (opt.leg) {
    const [f2, s2, t2] = opt.leg;
    p.knee2 = toward(p.hip, LEN.thigh * k, t2 + 180);
    p.heel2 = toward(p.knee2, LEN.shin * k, s2 + 180);
    p.toe2 = toward(p.heel2, LEN.foot * k, f2);
  }
  if (opt.arm) {
    p.el2 = toward(p.sh, ul * k, opt.arm[0]);
    p.hand2 = toward(p.el2, fl * k, opt.arm[1]);
  }
  const [name, x, y] = opt.at || ["heel", 56, 91];
  const dx = x - p[name][0], dy = y - p[name][1];
  for (const k of Object.keys(p)) p[k] = [p[k][0] + dx, p[k][1] + dy];
  /** @type {Pose} */
  const out = { h: rnd(p.head), n: [line([p.toe, p.heel, p.knee, p.hip, p.sh, p.el, p.hand])] };
  const far = [];
  if (opt.leg) far.push(line([p.hip, p.knee2, p.heel2, p.toe2]));
  if (opt.arm) far.push(line([p.sh, p.el2, p.hand2]));
  if (far.length) out.f = far;
  return withExtras(p, opt, out);
}

/**
 * Position de face. `arm` : le bras à gauche du dessin [épaule → coude, coude → main] ; l'autre en miroir, ou `arm2`
 * donné comme s'il était à gauche. `leg`, `leg2` : de même pour les jambes [hanche → genou, genou → talon].
 * Options : `legLen` (cuisse vue de face plus courte quand on est assis), `armLen`, `trunk` (tronc plus court buste
 * penché), `sit` (bassin au sol), `y` (hauteur du bassin : assis sur un banc ou une machine), `lift` (talons en l'air :
 * saut, suspension), `dx` (décalage), `shrug` (épaules montées), `tilt` (tête penchée, en degrés), `neck` (hauteur
 * de la tête au-dessus des épaules : plus basse buste penché vers nous), `scale` (comme de profil). Points : head, top (haut du tronc), pelvis, shL, shR, elL, elR, handL,
 * handR, hipL, hipR, kneeL, kneeR, heelL, heelR, mid (entre les mains).
 * @param {number[]} arm
 * @param {FaceOpts} [opt]
 * @returns {Pose}
 */
function face(arm, opt = {}) {
  const dx = opt.dx || 0;
  const k = opt.scale || 1;
  const [tl, sl] = (opt.legLen || [16, 15]).map(v => v * k);
  const [ul, fl] = (opt.armLen || [14, 14]).map(v => v * k);
  const [t, s] = opt.leg || [94, 94];
  const [t2, s2] = opt.leg2 || [t, s];
  /** @type {Joints} */
  const p = { hipL: [52 + dx, 0], hipR: [68 + dx, 0] };
  p.kneeL = toward(p.hipL, tl, t); p.heelL = toward(p.kneeL, sl, s);
  p.kneeR = toward(p.hipR, tl, 180 - t2); p.heelR = toward(p.kneeR, sl, 180 - s2);
  const shift = opt.y ?? (opt.sit ? 88 : 91 - (opt.lift || 0) - Math.max(p.heelL[1], p.heelR[1]));
  for (const k of Object.keys(p)) p[k] = [p[k][0], p[k][1] + shift];
  p.pelvis = [60 + dx, shift];
  p.top = [60 + dx, shift - (opt.trunk ?? 26) * k];
  const tilt = (opt.tilt || 0) * RAD, neck = (opt.neck ?? 12) * k;
  p.head = [p.top[0] + neck * Math.sin(tilt), p.top[1] - neck * Math.cos(tilt)];
  p.shL = [48 + dx, p.top[1] - (opt.shrug || 0)]; p.shR = [72 + dx, p.top[1] - (opt.shrug || 0)];
  const [a1, a2] = arm, [b1, b2] = opt.arm2 || arm;
  p.elL = toward(p.shL, ul, a1); p.handL = toward(p.elL, fl, a2);
  p.elR = toward(p.shR, ul, 180 - b1); p.handR = toward(p.elR, fl, 180 - b2);
  p.mid = [(p.handL[0] + p.handR[0]) / 2, (p.handL[1] + p.handR[1]) / 2];
  /** @type {Pose} */
  const out = {
    h: rnd(p.head),
    n: [line([p.top, p.pelvis]), line([p.handL, p.elL, p.shL, p.shR, p.elR, p.handR]),
      line([[p.heelL[0] - 5, p.heelL[1]], p.heelL, p.kneeL, p.hipL, p.hipR, p.kneeR, p.heelR, [p.heelR[0] + 5, p.heelR[1]]])],
  };
  return withExtras(p, opt, out);
}

/** Banc d'appui, au même endroit que celui du rowing haltère dessiné à la main. */
const BENCH = "M80 65H112M84 65V94M108 65V94";

/* Postures de base, reprises par plusieurs exercices. */
/** Debout de profil ; bras le long du corps par défaut. @param {number} [arm] @param {number} [fore] @param {SideOpts} [opt] */
const stand = (arm = 90, fore = 90, opt = {}) => side([0, -90, -90, -90, arm, fore], opt);
/** Bas d'un squat, buste penché. @param {number} [arm] @param {number} [fore] @param {SideOpts} [opt] */
const squatLow = (arm = 0, fore = 0, opt = {}) => side([0, -71, 175, -50, arm, fore], { head: -60, ...opt });
/** Barre posée sur le haut du dos. */
const BAR_BACK = /** @type {Spot[]} */ ([["sh", -6, 3]]);
/** Barre vue de face : une ligne qui passe par les mains, un disque à chaque bout. */
const barFront = /** @type {Extras} */ ({ o: j => [`M8 ${Math.round(j.mid[1])}H112`], d: j => [[13, j.mid[1]], [107, j.mid[1]]] });

/* ---------- Squats, soulevés de terre, ponts et hanches ---------- */

/** Presse à cuisses : assis incliné, pieds sur le plateau. @param {number} shin @param {number} thigh */
const legPress = (shin, thigh) => side([-120, shin, thigh, -145, 60, 20], { at: ["hip", 46, 78], head: -135, g: ["hand"],
  o: j => [beside(j.hip, j.sh, -5, 4), `M${xy([j.hip[0] - 2, j.hip[1] + 6])}V94`, beside(j.heel, j.toe, 4, 5)] });
/** Hack squat : dos contre l'appui incliné. @param {number} shin @param {number} thigh */
const hack = (shin, thigh) => side([0, shin, thigh, -106, 140, -45], { at: ["heel", 74, 91], head: -100, g: ["hand"],
  o: j => [beside(j.hip, j.sh, -5, 5)] });
/** Squat à la machine guidée : la barre glisse le long d'un rail vertical. */
const SMITH = /** @type {Extras} */ ({ d: BAR_BACK, o: j => [`M${Math.round(j.sh[0] - 6)} 4V94`] });
/** Squat sumo, de face, kettlebell entre les jambes. @param {number} t @param {number} s */
const sumo = (t, s) => face([80, 78], { leg: [t, s], w: [["mid", 0, 7]] });
const BOX_BEHIND = "M22 94V77H46V94";
/** Extension lombaire au banc, bras croisés sur la poitrine. @param {number} trunk */
const backExt = trunk => side([-125, -35, -35, trunk, trunk + 155, trunk - 20], { at: ["heel", 14, 72], head: trunk + 8,
  o: j => [beside(j.knee, j.hip, 5, 3), `M${xy([(j.knee[0] + j.hip[0]) / 2 + 3, (j.knee[1] + j.hip[1]) / 2 + 4])}V94`, `M${xy([j.heel[0] + 2, j.heel[1] + 5])}L${xy([j.heel[0] + 6, 94])}`] });
const HT_BENCH = "M10 77H44M14 77V94M40 77V94";
/** Extension de hanche à la poulie, jambe éloignée attachée. @param {number} thigh2 @param {number} shin2 @param {number} foot2 */
const kick = (thigh2, shin2, foot2) => side([0, -90, -95, -72, -10, 10], { at: ["heel", 54, 91], head: -70, leg: [foot2, shin2, thigh2],
  g: ["hand"], c: j => [`M${xy(j.heel2)}L88 90`], o: ["M90 8V94"] });
const SEAT_FRONT = "M38 71H82M42 71V94M78 71V94";
/** Abduction ou adduction à la machine, de face ; `pad` : coussins à l'extérieur (-5) ou à l'intérieur (5) des genoux. @param {number} t @param {number} pad */
const hipMachine = (t, pad) => face([100, 70], { y: 66, legLen: [11, 16], leg: [t, 94], g: ["handL", "handR"],
  o: j => [SEAT_FRONT, `M${xy([j.kneeL[0] + pad, j.kneeL[1] - 6])}V${Math.round(j.kneeL[1] + 6)}`, `M${xy([j.kneeR[0] - pad, j.kneeR[1] - 6])}V${Math.round(j.kneeR[1] + 6)}`] });
/** Allongé sur le côté, la jambe du dessus montée de `lift` degrés. @param {number} lift */
const sideLying = lift => side([-lift, 180 - lift, 180 - lift, 180, -15, 15], { at: ["hip", 62, 86], head: -165, leg: [0, 180, 180], arm: [180, 180] });

const SQUAT_HINGE = {
  "squat": [stand(140, -40, { d: BAR_BACK }), squatLow(150, -30, { d: BAR_BACK })],
  "presse-cuisses": [legPress(203, 96), legPress(150, 150)],
  "squat-avant": [stand(15, -165, { d: [["sh", 7, -1]] }), side([0, -65, 175, -70, -5, -170], { head: -75, d: [["sh", 7, -1]] })],
  "hack-squat": [hack(-104, -105), hack(-55, 172)],
  "squat-smith": [stand(140, -40, { at: ["heel", 62, 91], ...SMITH }), side([0, -60, 175, -62, 150, -30], { at: ["heel", 62, 91], head: -70, ...SMITH })],
  "squat-sumo": [sumo(118, 98), sumo(160, 100)],
  "squat-boite": [stand(140, -40, { d: BAR_BACK, o: [BOX_BEHIND] }), side([0, -78, 178, -52, 150, -30], { head: -62, d: BAR_BACK, o: [BOX_BEHIND] })],
  "chaise-murale": [side([0, -90, 180, -90, 80, 85], { at: ["heel", 70, 91], o: ["M44 6V94"] })],
  "souleve-de-terre": [side([0, -75, -165, -25, 92, 90], { head: -20, d: [["hand", 0, 3]] }), stand(90, 90, { d: ["hand"] })],
  "sdt-sumo": [face([88, 88], { leg: [160, 100], trunk: 18, ...barFront }), face([90, 90], { leg: [118, 98], ...barFront })],
  "sdt-trap-bar": [
    side([0, -60, -170, -35, 92, 90], { head: -30, d: ["hand"], o: j => [`M${xy([j.hand[0] - 14, j.hand[1]])}H${Math.round(j.hand[0] + 14)}`] }),
    stand(90, 90, { d: ["hand"], o: j => [`M${xy([j.hand[0] - 14, j.hand[1]])}H${Math.round(j.hand[0] + 14)}`] }),
  ],
  "sdt-une-jambe": [stand(90, 90, { w: ["hand"] }), side([0, -94, -98, -8, 90, 90], { head: -4, leg: [95, 0, 2], w: ["hand"] })],
  "souleve-de-terre-kettlebell": [side([0, -65, -160, -20, 100, 100], { head: -15, w: [["hand", 0, 6]] }), stand(90, 90, { w: [["hand", 0, 6]] })],
  "good-morning": [stand(140, -40, { d: BAR_BACK }), side([0, -96, -110, -12, 150, -30], { head: -8, d: BAR_BACK })],
  "kettlebell-swing": [side([0, -78, -128, -18, 118, 118], { head: -12, w: ["hand"] }), stand(-8, 0, { w: ["hand"] })],
  "extension-lombaires": [backExt(55), backExt(-35)],
  "hip-thrust": [
    side([0, -100, 150, 200, 0, 3], { at: ["heel", 87, 91], head: -150, d: [["hip", 0, -9]], o: [HT_BENCH] }),
    side([0, -90, 180, 180, -18, -18], { at: ["heel", 88, 91], head: -160, d: [["hip", 0, -9]], o: [HT_BENCH] }),
  ],
  "pont-fessier-une-jambe": [
    side([0, -121, 133, 180, 3, 0], { at: ["heel", 82, 90], head: 198, leg: [-110, 145, 145] }),
    side([0, -95, 175, 145, 0, 0], { at: ["heel", 82, 90], head: 190, leg: [-100, 175, 175] }),
  ],
  "kickback-poulie": [kick(-80, -75, 0), kick(-50, -55, 60)],
  "abduction-machine": [hipMachine(98, -5), hipMachine(150, -5)],
  "abduction-allongee": [sideLying(4), sideLying(35)],
};

const CAPS_SQUAT_HINGE = { "extension-lombaires": ["En bas", "Corps aligné"] };

/* ---------- Fentes, cuisses, mollets et sauts ---------- */

/** Fente basse, jambe avant à droite, genou arrière près du sol. @param {number} arm @param {number} fore @param {SideOpts} [opt] */
const lungeLow = (arm, fore, opt = {}) => side([0, -88, 180, -90, arm, fore], { at: ["heel", 70, 91], leg: [130, 8, -62], ...opt });
/** Fente basse, jambe avant éloignée (l'autre jambe devant). */
const lungeOther = (arm, fore, opt = {}) => side([129, 6, -61, -90, arm, fore], { at: ["hip", 50, 70], leg: [0, -85, 180], ...opt });
const DB = /** @type {Extras} */ ({ w: ["hand"] });
const STEP_R = "M62 94V90H84V94";
/** Debout sur l'avant du pied, sur une marche ; `foot` : angle du pied (talon bas : négatif). */
const onStep = (foot, opt = {}) => side([foot, -90, -90, -90, opt.armA ?? 90, opt.foreA ?? 90], { at: ["toe", 68, 88], scale: 0.9, ...opt });
/** Mollets debout à la machine : appuis sur les épaules, montant derrière. */
const CALF_MACHINE = /** @type {any} */ ({ armA: 120, foreA: -70, g: ["hand"],
  o: j => [STEP_R, `M${xy([j.sh[0] - 12, j.sh[1] - 2])}H${Math.round(j.sh[0] + 8)}`, `M${xy([j.sh[0] - 12, j.sh[1] - 2])}V94`] });
/** Mollets assis : siège, cale sous l'avant des pieds, coussin sur les genoux. */
const CALF_SEAT = ["M28 73H50M38 73V94", "M64 94V88H82V94"];
/** @param {Joints} j */
const kneePad = j => `M${xy([j.knee[0] - 14, j.knee[1] - 5])}H${Math.round(j.knee[0] + 2)}`;
/** Machine assise de profil : siège et dossier. */
const SEAT_SIDE = "M28 69H64M46 69V94M32 69L29 34";
/** Extension des jambes : `shin` = 90 jambes pliées, 0 jambes tendues. @param {number} shin */
const legExt = shin => side([shin - 90, shin + 180, 180, -95, 75, 20], { at: ["hip", 44, 64], head: -92, g: ["hand"],
  o: j => [SEAT_SIDE, ring(toward(mix(j.heel, j.knee, 0.15), 4, shin - 90 + 0), 3)] });
/** Allongé sur le ventre, machine à ischios ; `bend` : angle du genou. @param {number} bend */
const legCurl = bend => side([90 - bend, -bend, 0, 0, 60, 30], { at: ["hip", 50, 62], head: -10, g: ["hand"],
  o: j => ["M32 67H86M36 67V94M82 67V94", ring(toward(mix(j.heel, j.knee, 0.15), 5, -bend - 90), 3)] });
/** Pont, talons sur un ballon. @param {number[]} a @param {number[]} ball */
const ballCurl = (a, ball) => side(a, { at: ["sh", 26, 88], head: 195, o: [ring(ball, 8)] });
/** Flexion nordique : `lean` = inclinaison du corps depuis la verticale. @param {number} lean */
const nordicAt = lean => side([160, 0, -90 + lean, -90 + lean, 70 + lean * 0.4, -80 + lean * 2], { at: ["knee", 60, 89], o: ["M34 84H46"] });
/** Gainage, une jambe sur un appui. */
const COPEN = "M4 72H40M8 72V94M36 72V94";

const LEGS = {
  "marche-laterale-elastique": [
    face([100, 92], { leg: [100, 94], trunk: 24, c: j => [seg(toward(j.heelL, 6, -80), toward(j.heelR, 6, -100))] }),
    face([100, 92], { leg: [120, 100], trunk: 24, c: j => [seg(toward(j.heelL, 6, -80), toward(j.heelR, 6, -100))] }),
  ],
  "adduction-machine": [hipMachine(150, 5), hipMachine(98, 5)],
  "copenhague": [side([230, 12, 12, 12, 90, 0], { at: ["el", 82, 90], head: 0, arm: [-150, 130], o: [COPEN] })],
  "fentes-marchees": [stand(92, 90, DB), lungeLow(92, 90, DB)],
  "fentes-avant": [stand(92, 90, { at: ["heel", 44, 91], ...DB }), lungeLow(92, 90, DB)],
  "split-squat": [
    side([0, -100, -125, -90, 92, 90], { at: ["heel", 72, 91], leg: [155, -50, -60], ...DB }),
    lungeLow(92, 90, DB),
  ],
  "squat-une-jambe": [
    stand(0, 0, { at: ["heel", 60, 91], leg: [-45, -135, -135], o: ["M20 44V94M20 76H42V94"] }),
    side([0, -90, 180, -72, -5, 0], { at: ["heel", 62, 91], head: -78, leg: [-80, 170, 170], o: ["M20 44V94M20 76H42V94"] }),
  ],
  "fentes-laterales": [
    face([90, 90], { leg: [93, 92], w: ["handL", "handR"] }),
    face([88, 90], { leg: [128, 100], leg2: [116, 116], trunk: 22, dx: 4, w: ["handL", "handR"] }),
  ],
  "leg-extension": [legExt(90), legExt(5)],
  "leg-curl": [legCurl(0), legCurl(115)],
  "leg-curl-ballon": [
    ballCurl([-100, 172, 172, 172, 2, 0], [95, 86]),
    ballCurl([-60, -125, 150, 150, 2, 0], [82, 86]),
  ],
  "nordic": [nordicAt(0), nordicAt(48)],
  "mollets-debout": [onStep(-22, CALF_MACHINE), onStep(40, CALF_MACHINE)],
  "mollets-assis": [
    side([-20, -90, 180, -90, 55, 0], { at: ["toe", 70, 85], o: j => [...CALF_SEAT, kneePad(j)] }),
    side([35, -90, 159, -90, 55, 0], { at: ["toe", 70, 85], o: j => [...CALF_SEAT, kneePad(j)] }),
  ],
  "mollets-une-jambe": [
    onStep(-22, { armA: 15, foreA: 15, leg: [40, -30, -85], o: [STEP_R, "M86 6V94"] }),
    onStep(40, { armA: 15, foreA: 15, leg: [40, -30, -85], o: [STEP_R, "M86 6V94"] }),
  ],
  "squat-saute": [squatLow(125, 110, { scale: 0.88 }), side([62, -90, -90, -90, 110, 100], { at: ["toe", 64, 86], scale: 0.88 })],
  "fentes-sautees": [lungeLow(60, -40), lungeOther(120, 60)],
  "box-jump": [
    side([0, -80, -115, -55, 140, 130], { at: ["heel", 46, 91], head: -62, o: ["M72 94V82H106V94"] }),
    side([0, -65, 175, -50, 10, -20], { at: ["heel", 80, 80], head: -60, o: ["M72 94V82H106V94"] }),
  ],
  "pogo": [side([28, -90, -90, -90, 80, 60], { at: ["toe", 64, 91], scale: 0.9 }), side([50, -90, -90, -90, 80, 60], { at: ["toe", 64, 87], scale: 0.9 })],
  "sauts-lateraux": [
    face([105, 95], { leg: [92, 90], leg2: [150, 60], dx: -10 }),
    face([105, 95], { leg: [150, 60], leg2: [92, 90], dx: 10 }),
  ],
};

/* ---------- Poussées : pectoraux, épaules, triceps aux barres ---------- */

const FLAT_BENCH = "M10 64H70M14 64V94M66 64V94";
/** Allongé sur un banc plat, tête à gauche, pieds au sol. @param {number} arm @param {number} fore @param {SideOpts} [opt] */
const onBench = (arm, fore, opt = {}) => side([0, -90, 210, 180, arm, fore], { at: ["heel", 80, 91], head: 185, ...opt, o: [FLAT_BENCH, ...(/** @type {string[]} */ (opt.o || []))] });
/** Assis sur un banc incliné (à 30° par défaut). @param {number} arm @param {number} fore @param {SideOpts} [opt] @param {number} [trunk] */
const onIncline = (arm, fore, opt = {}, trunk = -150) => side([0, -90, 198, trunk, arm, fore], { at: ["heel", 80, 91], head: trunk, ...opt,
  o: j => [beside(j.hip, j.sh, -5, 6), `M${xy([j.hip[0] - 6, j.hip[1] + 5])}H${Math.round(j.hip[0] + 8)}`, `M${xy([j.hip[0], j.hip[1] + 5])}V94`, `M${xy(mix(j.hip, j.sh, 0.8))}L${xy([j.hip[0] - 22, 94])}`] });
/** Assis sur une machine, de face. */
const seatedFront = /** @type {FaceOpts} */ ({ y: 66, legLen: [11, 16], leg: [100, 94], o: [SEAT_FRONT] });
/** Allongé au sol, genoux pliés (comme le pont fessier). @param {number} arm @param {number} fore @param {SideOpts} [opt] */
const onFloor = (arm, fore, opt = {}) => side([0, -121, 133, 180, arm, fore], { at: ["heel", 82, 90], head: 198, ...opt });
const ROPE_POST = "M106 6V94";

const PUSH = {
  "developpe-couche": [onBench(-90, -90, { d: ["hand"] }), onBench(45, -82, { d: [["hand", 0, -3]] })],
  "developpe-couche-halteres": [onBench(-90, -90, { w: ["hand"] }), onBench(75, -95, { w: [["hand", 0, -3]] })],
  "developpe-couche-serre": [onBench(-90, -90, { d: ["hand"] }), onBench(30, -90, { d: [["hand", 0, -3]] })],
  "developpe-incline": [onIncline(-90, -90, { d: ["hand"] }), onIncline(70, -95, { d: [["hand", 0, -3]] })],
  "developpe-incline-halteres": [onIncline(80, -95, { w: [["hand", 0, -3]] }), onIncline(-90, -90, { w: ["hand"] })],
  "developpe-machine": [
    side([0, 90, 180, -92, 100, 0], { at: ["hip", 44, 64], o: [SEAT_SIDE], g: ["hand"] }),
    side([0, 90, 180, -92, 22, 8], { at: ["hip", 44, 64], o: [SEAT_SIDE], g: ["hand"] }),
  ],
  "developpe-sol": [onFloor(-90, -90, { w: ["hand"] }), onFloor(0, -90, { w: ["hand"] })],
  "pompes-pieds-sureleves": [
    { h: [103, 54], n: ["8,60 13,58 36,57 60,56 94,56 94,73 94,91"], o: ["M2 64H28M6 64V94M24 64V94"] },
    { h: [100, 75], n: ["8,60 12,56 35,66 59,71 92,78 80,80 94,91"], o: ["M2 64H28M6 64V94M24 64V94"] },
  ],
  "dips": [
    side([150, 20, -88, -80, 90, 90], { at: ["hand", 60, 50], head: -82, o: ["M44 50H78M74 50V94"] }),
    side([150, 20, -85, -70, 190, 80], { at: ["hand", 60, 50], head: -75, o: ["M44 50H78M74 50V94"] }),
  ],
  "dips-banc": [
    side([0, -110, 205, -94, 90, 90], { at: ["hand", 40, 62], o: ["M8 64H40M12 64V94M36 64V94"] }),
    side([0, -84, 148, -92, 200, 80], { at: ["hand", 40, 62], o: ["M8 64H40M12 64V94M36 64V94"] }),
  ],
  "pec-deck": [
    face([180, -90], { ...seatedFront, g: ["handL", "handR"] }),
    face([15, -90], { ...seatedFront, armLen: [10, 14], g: ["handL", "handR"] }),
  ],
  "ecarte-halteres": [onBench(-90, -90, { w: ["hand"] }), onBench(60, 75, { armLen: [9, 8], w: ["hand"] })],
  "ecarte-poulie": [
    face([180, 175], { leg: [96, 92], g: ["handL", "handR"], o: ["M4 6V94", "M116 6V94"], c: j => [seg(j.handL, [6, j.top[1] - 4]), seg(j.handR, [114, j.top[1] - 4])] }),
    face([35, 60], { leg: [96, 92], armLen: [10, 8], g: ["handL", "handR"], o: ["M4 6V94", "M116 6V94"], c: j => [seg(j.handL, [6, j.top[1] - 4]), seg(j.handR, [114, j.top[1] - 4])] }),
  ],
  "developpe-militaire": [face([135, -82], { scale: 0.94, ...barFront, d: j => [[13, j.mid[1]], [107, j.mid[1]]] }), face([-103, -94], { scale: 0.94, ...barFront })],
  "developpe-epaules-machine": [face([135, -82], { ...seatedFront, g: ["handL", "handR"] }), face([-103, -94], { ...seatedFront, g: ["handL", "handR"] })],
  "developpe-arnold": [face([62, -96], { armLen: [8, 14], w: ["handL", "handR"] }), face([-103, -94], { w: ["handL", "handR"] })],
  "developpe-landmine": [
    side([0, -96, -100, -84, 115, -75], { at: ["heel", 70, 91], leg: [150, -55, -62], o: j => [seg([114, 92], toward(j.hand, 4, 180 + Math.atan2(92 - j.hand[1], 114 - j.hand[0]) / RAD))], g: ["hand"] }),
    side([0, -96, -100, -82, -35, -30], { at: ["heel", 70, 91], leg: [150, -55, -62], o: j => [seg([114, 92], toward(j.hand, 4, 180 + Math.atan2(92 - j.hand[1], 114 - j.hand[0]) / RAD))], g: ["hand"] }),
  ],
  "pompes-pike": [
    { h: [69, 80], n: ["24,91 16,87 29,69 42,52 62,72 71,81 80,90"] },
    { h: [68, 86], n: ["24,91 16,87 30,68 44,49 62,77 70,80 80,90"] },
  ],
  "elevations-laterales": [face([95, 90], { w: ["handL", "handR"] }), face([178, 182], { w: ["handL", "handR"] })],
  "elevations-laterales-poulie": [
    face([70, 40], { arm2: [95, 90], g: ["handL"], o: ["M112 6V94"], c: j => [seg(j.handL, [110, 90])] }),
    face([182, 178], { arm2: [95, 90], g: ["handL"], o: ["M112 6V94"], c: j => [seg(j.handL, [110, 90])] }),
  ],
  "elevations-frontales": [stand(80, 85, { w: ["hand"] }), stand(-15, -15, { w: ["hand"] })],
  "oiseau": [
    face([92, 90], { leg: [100, 86], trunk: 12, neck: 3, w: ["handL", "handR"] }),
    face([178, 182], { leg: [100, 86], trunk: 12, neck: 3, w: ["handL", "handR"] }),
  ],
  "reverse-pec-deck": [
    face([40, 60], { ...seatedFront, armLen: [9, 8], g: ["handL", "handR"] }),
    face([180, 178], { ...seatedFront, g: ["handL", "handR"] }),
  ],
  "face-pull": [
    stand(-12, -6, { g: ["hand"], o: [ROPE_POST], c: j => [seg(j.hand, [104, 12])] }),
    stand(-160, -15, { armLen: [6, 12], g: ["hand"], o: [ROPE_POST], c: j => [seg(j.hand, [104, 12])] }),
  ],
  "ecarte-elastique": [
    face([60, -60], { armLen: [7, 8], c: j => [seg(j.handL, j.handR)] }),
    face([180, 180], { c: j => [seg(j.handL, j.handR)] }),
  ],
  "rotation-externe": [
    face([90, 0], { arm2: [92, 90], o: ["M114 6V94"], c: j => [seg(j.handL, [112, j.handL[1]])] }),
    face([90, 180], { arm2: [92, 90], o: ["M114 6V94"], c: j => [seg(j.handL, [112, j.handL[1]])] }),
  ],
  "ytw": [
    { h: [96, 84], n: ["11,86 16,89 36,89 56,89 84,89 98,84 110,79"] },
    { h: [96, 84], n: ["11,86 16,89 36,89 56,89 84,89 74,83 85,79"] },
  ],
  "shrug": [face([92, 90], { w: ["handL", "handR"] }), face([92, 90], { shrug: 5, w: ["handL", "handR"] })],
  "rowing-menton": [face([80, 85], { ...barFront }), face([190, 50], { ...barFront })],
};

const CAPS_PUSH = {
  "ecarte-halteres": ["Bras au-dessus de la poitrine", "Bras ouverts sur les côtés"],
  "ytw": ["En Y", "En W"],
};

/* ---------- Tirages, biceps et triceps ---------- */

/** Buste penché à 45°, genoux fléchis. @param {number} arm @param {number} fore @param {SideOpts} [opt] */
const bentOver = (arm, fore, opt = {}) => side([0, -80, -125, -40, arm, fore], { head: -35, ...opt });
/** Allongé poitrine contre un banc incliné. @param {number} arm @param {number} fore */
const chestSupported = (arm, fore) => side([50, -46, -46, -40, arm, fore], { at: ["toe", 22, 91], head: -35, w: ["hand"],
  o: j => [beside(toward(j.hip, 4, -40), toward(j.sh, 6, 140), 6), `M${xy(toward(mix(j.hip, j.sh, 0.4), 8, 50))}V94`, `M${xy(toward(j.hip, 7, 50))}L${xy([j.hip[0] - 4, 94])}`] });
/** Rowing barre en T : la barre part du sol derrière toi. */
const TBAR = /** @type {Extras} */ ({ g: ["hand"], o: j => [seg([6, 92], j.hand)], d: j => [toward(j.hand, 8, Math.atan2(j.hand[1] - 92, j.hand[0] - 6) / RAD)] });
const PULL_BAR = "M8 16H112";
const PULLEY_HIGH = "M106 4V94";
/** Assis sur un banc, de profil, pieds au sol. */
const BENCH_LOW = "M32 76H64M36 76V94M60 76V94";
/** Assis au bord d'un banc, pieds au sol. @param {number} trunk @param {number} arm @param {number} fore @param {SideOpts} [opt] */
const seatedSide = (trunk, arm, fore, opt = {}) => side([0, -90, 180, trunk, arm, fore], { at: ["hip", 46, 71], ...opt, o: [BENCH_LOW, ...(/** @type {string[]} */ (opt.o || []))] });

const PULL_ARMS = {
  "rowing-barre": [bentOver(90, 90, { d: ["hand"] }), bentOver(150, 80, { d: ["hand"] })],
  "rowing-poitrine-appuyee": [chestSupported(90, 90), chestSupported(160, 80)],
  "rowing-t": [bentOver(92, 92, TBAR), bentOver(150, 75, TBAR)],
  "rowing-inverse": [
    side([-60, -30, -30, -30, -75, -75], { at: ["heel", 14, 91], g: ["hand"], o: ["M98 22V94M84 30H98"] }),
    side([-75, -45, -45, -45, 2.5, -72.5], { at: ["heel", 14, 91], g: ["hand"], o: ["M98 22V94M84 30H98"] }),
  ],
  "rowing-trx": [
    side([-30, -58, -58, -58, -39, -39], { at: ["heel", 30, 91], g: ["hand"], c: j => [seg(j.hand, [104, 2])] }),
    side([-45, -66, -66, -66, 150, -20], { at: ["heel", 30, 91], g: ["hand"], c: j => [seg(j.hand, [104, 2])] }),
  ],
  "rowing-elastique": [
    stand(5, 0, { g: ["hand"], o: ["M112 6V94"], c: j => [seg(j.hand, [110, 26])] }),
    stand(150, 0, { g: ["hand"], o: ["M112 6V94"], c: j => [seg(j.hand, [110, 26])] }),
  ],
  "tractions": [
    face([-115, -115], { scale: 0.85, y: 60, legLen: [16, 9], g: ["handL", "handR"], o: [PULL_BAR] }),
    face([145, -80], { scale: 0.85, y: 42, legLen: [16, 9], g: ["handL", "handR"], o: [PULL_BAR] }),
  ],
  "tractions-supination": [
    face([-95, -95], { scale: 0.85, y: 62, legLen: [16, 9], g: ["handL", "handR"], o: [PULL_BAR] }),
    face([100, -80], { scale: 0.85, y: 44, legLen: [16, 9], g: ["handL", "handR"], o: [PULL_BAR] }),
  ],
  "tractions-assistees": [
    side([-150, 0, -90, -90, -86, -88], { at: ["knee", 56, 84], scale: 0.9, g: ["hand"], o: ["M28 88H62M58 88V94", "M40 16H76"] }),
    side([-150, 0, -90, -90, 60, -100], { at: ["knee", 56, 62], scale: 0.9, g: ["hand"], o: ["M28 66H62M58 66V94", "M40 16H76"] }),
  ],
  "tirage-vertical-serre": [
    { h: [44, 30], n: ["78,91 70,90 68,64 46,67 47,41 58,28 60,14"], g: [[60, 14]], o: ["M36 94V70H60V94"], c: ["M60 14L60 1"] },
    { h: [44, 29], n: ["78,91 70,90 68,64 46,67 45,41 48,55 54,44"], g: [[54, 44]], o: ["M36 94V70H60V94"], c: ["M54 44L60 1"] },
  ],
  "pullover-poulie": [
    side([0, -90, -90, -78, -35, -30], { g: ["hand"], o: [PULLEY_HIGH], c: j => [seg(j.hand, [104, 6])] }),
    side([0, -90, -90, -78, 72, 76], { g: ["hand"], o: [PULLEY_HIGH], c: j => [seg(j.hand, [104, 6])] }),
  ],
  "pullover-haltere": [onBench(-90, -90, { w: ["hand"] }), onBench(195, 190, { w: ["hand"] })],
  "curl-biceps-barre": [stand(92, 88, { d: ["hand"] }), stand(95, -70, { d: ["hand"] })],
  "curl-halteres": [stand(92, 88, { w: ["hand"] }), stand(95, -70, { w: ["hand"] })],
  "curl-marteau": [stand(92, 88, { w: ["hand"] }), stand(95, -75, { w: ["hand"] })],
  "curl-poulie": [
    stand(88, 80, { g: ["hand"], o: ["M108 6V94"], c: j => [seg(j.hand, [106, 90])] }),
    stand(95, -70, { g: ["hand"], o: ["M108 6V94"], c: j => [seg(j.hand, [106, 90])] }),
  ],
  "curl-incline": [onIncline(90, 90, { w: ["hand"] }, -128), onIncline(90, -50, { w: ["hand"] }, -128)],
  "curl-pupitre": [
    seatedSide(-80, 45, 60, { d: ["hand"], o: [`M48 34L78 64`, "M66 52V94"] }),
    seatedSide(-80, 45, -70, { d: ["hand"], o: [`M48 34L78 64`, "M66 52V94"] }),
  ],
  "curl-elastique": [
    stand(92, 88, { g: ["hand"], c: j => [seg([j.heel[0] + 4, 91], j.hand)] }),
    stand(95, -70, { g: ["hand"], c: j => [seg([j.heel[0] + 4, 91], j.hand)] }),
  ],
  "extension-triceps-poulie": [
    stand(95, -40, { g: ["hand"], o: [PULLEY_HIGH], c: j => [seg(j.hand, [104, 6])] }),
    stand(95, 85, { g: ["hand"], o: [PULLEY_HIGH], c: j => [seg(j.hand, [104, 6])] }),
  ],
  "barre-front": [onBench(-90, -90, { d: ["hand"] }), onBench(-100, 160, { d: ["hand"] })],
  "extension-triceps-nuque": [seatedSide(-90, -88, -90, { w: ["hand"] }), seatedSide(-90, -95, 120, { w: ["hand"] })],
  "kickback-triceps": [
    { h: [78, 38], n: ["41,91 32,91 36,72 40,52 68,44 54,38 58,52"], f: ["40,52 48,72 52,91 61,91", "68,44 76,54 84,62"], w: [[58, 52]], o: [BENCH] },
    { h: [78, 38], n: ["41,91 32,91 36,72 40,52 68,44 54,38 43,33"], f: ["40,52 48,72 52,91 61,91", "68,44 76,54 84,62"], w: [[43, 33]], o: [BENCH] },
  ],
  "extension-triceps-elastique": [
    stand(95, -40, { g: ["hand"], o: [PULLEY_HIGH], c: j => [seg(j.hand, [104, 6])] }),
    stand(95, 85, { g: ["hand"], o: [PULLEY_HIGH], c: j => [seg(j.hand, [104, 6])] }),
  ],
  "curl-poignets": [seatedSide(-35, 120, 0, { head: -30, w: [["hand", 3, 6]] }), seatedSide(-35, 120, 0, { head: -30, w: [["hand", 3, -6]] })],
};

const CAPS_PULL_ARMS = { "curl-poignets": ["Poignet vers le bas", "Poignet vers le haut"] };

/* ---------- Gainage, abdos, porters et mouvements complets ---------- */

/** Corde ondulée de a à b : `n` vagues, hauteur `amp` (le signe choisit le sens de la première). @param {number[]} a @param {number[]} b @param {number} n @param {number} amp */
function wave(a, b, n, amp) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], v = [-u[1], u[0]];
  let d = `M${xy(a)}`;
  for (let i = 0; i < n; i++) {
    const p = mix(a, b, (i + 1) / n), m = mix(a, b, (i + 0.5) / n), s = (i % 2 ? -1 : 1) * amp;
    d += `Q${xy([m[0] + v[0] * s * 2, m[1] + v[1] * s * 2])} ${xy(p)}`;
  }
  return d;
}
/** Suspendu à une barre, de profil (cadre de barre fixe à droite). @param {number[]} a @param {SideOpts} [opt] */
const hang = (a, opt = {}) => side(a, { at: ["hand", 56, 9], scale: 0.82, g: ["hand"], o: ["M56 9H104M104 9V94"], ...opt });
/** À genoux, tibias au sol derrière. @param {number} thigh @param {number} trunk @param {number} arm @param {number} fore @param {SideOpts} [opt] */
const kneel = (thigh, trunk, arm, fore, opt = {}) => side([-140, 0, thigh, trunk, arm, fore], { at: ["knee", 52, 89], ...opt });
const PLANK = { h: [94, 51], n: ["8,92 12,88 33,79 55,69 86,56 86,73 86,91"] };
/** Traîneau poussé : un montant sous les mains, le patin au sol, les disques. */
const SLED_PUSH = /** @type {Extras} */ ({ o: j => [`M${xy([j.hand[0] - 1, j.hand[1] - 4])}L${xy([j.hand[0] + 5, 90])}`, `M${Math.round(j.hand[0] - 6)} 90H116`, "M101 90V80H113V90"] });
/** Traîneau tiré : bas, devant ; les sangles des mains au traîneau. */
const SLED_PULL = /** @type {Extras} */ ({ o: ["M92 90H116", "M98 90V80H110V90"], c: j => [`M${xy(j.hand)}L98 84`] });
/** Debout de face, jambes écartées, pour les mouvements en diagonale. */
const WIDE_LEGS = "39,91 44,91 48,76 52,60 68,60 72,76 76,91 81,91";
const WIDE_LEGS_BENT = "39,91 44,91 46,78 52,64 68,64 70,78 76,91 81,91";
/** Assis au sol de face, genoux montés. */
const SIT_LEGS = "43,91 48,91 50,77 52,88 68,88 70,77 72,91 77,91";

const CORE_FULL = {
  "gainage-lateral-genoux": [{ h: [92, 58], n: ["16,85 22,90 40,90 60,79 84,66 84,90 98,90"], f: ["84,66 72,60 62,74"] }],
  "pallof": [
    face([100, -20], { leg: [104, 94], g: ["mid"], o: ["M4 6V94"], c: j => [seg(j.mid, [6, j.mid[1]])] }),
    face([60, 30], { leg: [104, 94], armLen: [9, 8], g: ["mid"], o: ["M4 6V94"], c: j => [seg(j.mid, [6, j.mid[1]])] }),
  ],
  "roue-abdos": [
    kneel(-75, -20, 90, 90, { o: j => [ring([j.hand[0], 88], 6)] }),
    kneel(-30, -8, 38, 40, { o: j => [ring([j.hand[0], 88], 6)] }),
  ],
  "hollow": [side([-20, 160, 160, -160, -165, -165], { at: ["hip", 60, 88], head: -160 })],
  "shoulder-taps": [PLANK, { h: [94, 51], n: ["8,92 12,88 33,79 55,69 86,56 78,68 88,61"], f: ["86,56 86,73 86,91"] }],
  "crunch": [onFloor(-100, 150), side([0, -121, 133, -160, -110, 170], { at: ["heel", 82, 90], head: -150 })],
  "crunch-velo": [
    side([0, 180, 90, -165, -100, 150], { at: ["hip", 60, 88], head: -160, leg: [0, 180, 90] }),
    side([-60, 150, 60, -145, -90, 160], { at: ["hip", 60, 88], head: -140, leg: [-15, 165, 165] }),
  ],
  "crunch-oblique": [onFloor(-100, 150), side([0, -121, 133, -155, -40, 175], { at: ["heel", 82, 90], head: -145 })],
  "releve-jambes": [
    side([-98, 172, 172, 180, 0, 0], { at: ["hip", 62, 88], head: 190 }),
    side([200, 90, 90, 180, 0, 0], { at: ["hip", 62, 88], head: 190 }),
  ],
  "releve-genoux-suspendu": [hang([90, -70, -90, -90, -90, -90]), hang([60, -90, 180, -92, -88, -90])],
  "releve-jambes-suspendu": [hang([90, -70, -90, -90, -90, -90]), hang([-60, 180, 180, -95, -88, -90])],
  "toes-to-bar": [hang([90, -70, -90, -90, -90, -90]), hang([-120, 90, 110, -120, -60, -60], { head: -120 })],
  "crunch-poulie": [
    kneel(-90, -85, -60, 150, { o: ["M104 2V94"], c: j => [seg(j.hand, [102, 4])] }),
    kneel(-90, 20, -40, 120, { o: ["M104 2V94"], c: j => [seg(j.hand, [102, 4])] }),
  ],
  "russian-twist": [
    { h: [62, 50], n: ["60,62 60,88", "76,82 74,71 72,62 48,62 61,73 75,82", SIT_LEGS] },
    { h: [58, 50], n: ["60,62 60,88", "44,82 46,71 48,62 72,62 59,73 45,82", SIT_LEGS] },
  ],
  "bucheron-poulie": [
    { h: [60, 22], n: ["60,34 60,60", "50,14 42,24 48,34 72,34 62,21 50,14", WIDE_LEGS], g: [[50, 14]], o: ["M4 4V94"], c: ["M50 14L6 6"] },
    { h: [61, 26], n: ["60,38 60,64", "64,58 55,48 48,38 72,38 72,50 64,58", WIDE_LEGS_BENT], g: [[64, 58]], o: ["M4 4V94"], c: ["M64 58L6 6"] },
  ],
  "contraction-perinee": [onFloor(0, 0)],
  "farmer-walk": [stand(92, 90, DB), side([-15, -105, -100, -90, 92, 90], { at: ["heel", 68, 90], leg: [20, -60, -75], ...DB })],
  "suitcase-carry": [face([95, 92], { arm2: [92, 90], w: ["handR"] })],
  // Traîneau : poussé bras tendus, buste penché (une foulée, puis l'autre) ; tiré à reculons, sangles tendues.
  "poussee-traineau": [
    side([0, -60, -160, -35, 20, 0], { at: ["heel", 56, 91], head: -35, leg: [15, -32, -35], ...SLED_PUSH }),
    side([15, -32, -35, -35, 20, 0], { at: ["toe", 22, 91], head: -35, leg: [0, -60, -160], ...SLED_PUSH }),
  ],
  "tirage-traineau": [
    side([0, -70, -120, -100, 25, 20], { at: ["heel", 52, 91], head: -95, leg: [0, -59.6, -70], ...SLED_PULL }),
    side([0, -59.6, -70, -100, 25, 20], { at: ["heel", 25, 91], head: -95, leg: [0, -70, -120], ...SLED_PULL }),
  ],
  "thruster": [
    face([135, -82], { leg: [150, 100], trunk: 20, w: ["handL", "handR"] }),
    face([-103, -94], { w: ["handL", "handR"] }),
  ],
  "wall-ball": [
    squatLow(60, -60, { scale: 0.9, at: ["heel", 52, 91], o: j => ["M104 4V94", ring([j.hand[0] + 5, j.hand[1]], 6)] }),
    stand(-40, -40, { scale: 0.9, at: ["heel", 56, 91], o: ["M104 4V94", ring([88, 7], 6)] }),
  ],
  "power-clean": [
    side([0, -75, -165, -25, 92, 90], { head: -20, d: [["hand", 0, 3]] }),
    side([0, -70, -112, -84, 15, -165], { head: -86, d: [["sh", 7, -1]] }),
  ],
  "arrache": [
    side([0, -75, -165, -25, 100, 95], { head: -20, d: [["hand", 0, 3]] }),
    side([0, -60, 175, -80, -100, -95], { head: -84, d: ["hand"] }),
  ],
  "burpees": [side([0, -60, 175, -20, 80, 85], { head: -25 }), PLANK],
  "burpees-sans-saut": [
    side([0, -60, 175, -20, 80, 85], { head: -25 }),
    { h: [94, 51], n: ["59,91 50,90 66,80 55,69 86,56 86,73 86,91"], f: ["55,69 33,79 12,88 8,92"] },
  ],
  "mountain-climbers": [PLANK, { h: [94, 51], n: ["52,88 56,84 72,80 55,69 86,56 86,73 86,91"], f: ["55,69 33,79 12,88 8,92"] }],
  "jumping-jacks": [face([92, 90], { leg: [92, 90] }), face([-112, -100], { leg: [116, 104], lift: 4, scale: 0.92 })],
  "jacks-sans-saut": [face([92, 90], { leg: [92, 90] }), face([-112, -100], { leg: [92, 90], leg2: [122, 112], scale: 0.95 })],
  "high-knees": [
    side([30, -90, 180, -90, 120, 60], { at: ["toe2", 56, 91], scale: 0.92, leg: [40, -90, -90], arm: [60, -60] }),
    side([40, -90, -90, -90, 60, -60], { at: ["toe", 56, 91], scale: 0.92, leg: [30, -90, 180], arm: [120, 60] }),
  ],
  "medecine-ball-slam": [
    stand(-50, -60, { scale: 0.9, o: j => [ring([j.hand[0] + 2, j.hand[1] - 2], 6)] }),
    side([0, -75, -130, -30, 80, 85], { head: -25, o: j => [ring([j.hand[0] + 2, 88], 6)] }),
  ],
  "battle-rope": [
    side([0, -80, -115, -70, 50, -20], { g: ["hand"], o: j => [wave(j.hand, [112, 90], 4, 4), "M112 84V94"] }),
    side([0, -80, -115, -70, 70, 20], { g: ["hand"], o: j => [wave(j.hand, [112, 90], 4, -4), "M112 84V94"] }),
  ],
};

const CAPS_CORE_FULL = {
  "pallof": ["Mains contre la poitrine", "Mains poussées devant toi"],
  "shoulder-taps": ["Planche bras tendus", "Une main touche l'épaule"],
  "russian-twist": ["Mains d'un côté", "Mains de l'autre côté"],
  "contraction-perinee": ["Sur le dos, ventre relâché"],
  "farmer-walk": ["Une charge dans chaque main", "Marche à petits pas"],
  "suitcase-carry": ["Une charge d'un seul côté"],
  "poussee-traineau": ["Bras tendus, buste penché", "Pousse le sol, à petits pas"],
  "tirage-traineau": ["Sangles tendues, genoux fléchis", "Recule à petits pas"],
  "burpees": ["Mains au sol", "Pieds en arrière"],
  "burpees-sans-saut": ["Mains au sol", "Un pied après l'autre"],
  "mountain-climbers": ["Planche", "Un genou vers la poitrine"],
  "high-knees": ["Un genou levé", "L'autre genou levé"],
  "battle-rope": ["Bras en haut", "Bras en bas"],
};

/* ---------- Cardio ---------- */

/** Foulée de course, jambe proche en appui ; `lean` : buste penché vers l'avant. @param {number} lean @param {number} back @param {SideOpts} [opt] */
const runStride = (lean, back, opt = {}) => side([10, -80, -98, -90 + lean, 120, -30], { at: ["heel", 60, 91], leg: [110, 20, -back], arm: [60, -60], head: -90 + lean, ...opt });
/** Pas de marche, jambe proche devant. @param {number[]} arm @param {number[]} arm2 */
const walkStep = (arm, arm2) => side([-15, -105, -100, -90, arm[0], arm[1]], { at: ["heel", 68, 90], leg: [20, -60, -75], arm: arm2 });
const BIKE = ["M30 94H86", "M58 94V78", "M44 52L56 78", "M56 78L74 46", "M68 44H80", "M38 50H50"];
const ROWER = ["M8 92H112", "M84 92V82", "M104 92V70"];
/** Corde à sauter, de face : au-dessus de la tête ou sous les pieds. @param {boolean} over @param {number} lift */
const ropeJump = (over, lift) => face([100, 150], { lift, scale: 0.94, leg: [94, 92], g: ["handL", "handR"],
  c: j => [`M${xy(j.handL)}C${xy([j.handL[0] - 8, over ? -6 : 104])} ${xy([j.handR[0] + 8, over ? -6 : 104])} ${xy(j.handR)}`] });
const STAIRS = "M36 94V88H54V82H72V76H90V70H108V94";

const CARDIO = {
  "course": [runStride(8, 70)],
  "course-fractionnee": [runStride(4, 80, { arm: [70, -40] }), runStride(12, 55, { at: ["heel", 62, 91] })],
  "sprint": [side([40, -70, 188, -72, 140, 80], { at: ["toe2", 40, 91], head: -78, scale: 0.95, leg: [50, -55, -60], arm: [-20, -70] })],
  "marche": [walkStep([105, 95], [75, 80])],
  "marche-rapide": [walkStep([125, 30], [60, -30])],
  "marche-inclinee": [
    side([-25, -105, -100, -90, 100, 95], { at: ["heel", 68, 85], scale: 0.92, leg: [0, -60, -75], arm: [80, 85], o: ["M18 93L104 83", "M104 83L108 38", "M100 42H114"] }),
  ],
  "velo": [
    { h: [70, 17], n: ["63,86 55,86 52,67 44,48 62,26 69,38 79,44"], f: ["44,48 61,57 52,70 60,70"], g: [[79, 44]], o: [...BIKE, ring([56, 78], 9)] },
    { h: [70, 17], n: ["57,70 48,69 63,57 44,48 62,26 69,38 79,44"], f: ["44,48 53,68 56,87 64,87"], g: [[79, 44]], o: [...BIKE, ring([56, 78], 9)] },
  ],
  "velo-air": [
    { h: [70, 17], n: ["63,86 55,86 52,67 44,48 62,26 72,34 84,36"], f: ["44,48 61,57 52,70 60,70", "62,26 62,40 72,46"], g: [[84, 36]], o: [...BIKE.slice(0, 4), "M84 36L64 84", "M72 46L58 84", ring([88, 70], 12)] },
    { h: [70, 17], n: ["57,70 48,69 63,57 44,48 62,26 62,40 72,46"], f: ["44,48 53,68 56,87 64,87", "62,26 72,34 84,36"], g: [[72, 46]], o: [...BIKE.slice(0, 4), "M84 36L64 84", "M72 46L58 84", ring([88, 70], 12)] },
  ],
  "rameur": [
    { h: [64, 45], n: ["88,82 80,84 67,70 50,82 60,56 72,59 85,62"], g: [[85, 62]], o: [...ROWER, "M44 87H56", ring([104, 76], 8)], c: ["M85 62L100 72"] },
    { h: [31, 43], n: ["88,82 80,84 60,80 40,82 33,55 28,66 40,64"], g: [[40, 64]], o: [...ROWER, "M34 87H46", ring([104, 76], 8)], c: ["M40 64L100 72"] },
  ],
  "elliptique": [
    side([0, -100, -98, -88, 40, -40], { at: ["heel", 64, 86], scale: 0.9, leg: [10, -55, -70], arm: [100, -20], g: ["hand"],
      o: j => ["M18 94H104", `M${xy([j.heel[0] - 4, j.heel[1] + 4])}H${Math.round(j.heel[0] + 14)}`, `M${xy([j.heel2[0] - 6, j.heel2[1] + 4])}H${Math.round(j.heel2[0] + 10)}`, `M${xy(j.hand)}L96 92`, "M96 92V30"] }),
  ],
  "ski-erg": [
    stand(-55, -50, { scale: 0.9, at: ["heel", 52, 91], g: ["hand"], o: ["M98 4V94"], c: j => [seg(j.hand, [96, 6])] }),
    side([0, -70, -120, -45, 95, 95], { scale: 0.9, at: ["heel", 52, 91], head: -40, g: ["hand"], o: ["M98 4V94"], c: j => [seg(j.hand, [96, 6])] }),
  ],
  "corde-a-sauter": [ropeJump(true, 0), ropeJump(false, 4)],
  "double-unders": [ropeJump(true, 2), ropeJump(false, 7)],
  "stepper": [side([0, -50, -130, -86, 60, -10], { scale: 0.9, at: ["heel", 58, 80], leg: [0, -68.7, -68.7], g: ["hand"], o: [STAIRS, "M24 58L112 29"] })],
  "natation": [side([180, 0, 0, 0, 0, 0], { at: ["hip", 54, 56], head: -20, leg: [175, -5, -5], arm: [-60, 40], o: [wave([4, 47], [116, 47], 8, 1.5)] })],
};

const CAPS_CARDIO = {
  "course": ["Petits pas, bras relâchés"],
  "course-fractionnee": ["Récupère", "Accélère"],
  "sprint": ["Bras actifs, épaules relâchées"],
  "marche": ["Dos droit, bras relâchés"],
  "marche-rapide": ["Pas rapides, bras pliés"],
  "marche-inclinee": ["Sans te tenir aux poignées"],
  "velo": ["Jambe presque tendue en bas", "Pédale à rythme régulier"],
  "velo-air": ["Pousse d'un bras", "Tire de l'autre"],
  "rameur": ["Jambes pliées, bras tendus", "Jambes tendues, poignée aux côtes"],
  "elliptique": ["Buste droit, pousse dans les talons"],
  "corde-a-sauter": ["Corde au-dessus", "Corde sous les pieds"],
  "double-unders": ["Corde au-dessus", "Deux tours par saut"],
  "stepper": ["Pose tout le pied sur la marche"],
  "natation": ["Nage à allure régulière"],
};

/* ---------- Mobilité, étirements, respiration et équilibre ---------- */

/** Allongé sur le côté, vu de face, genoux pliés devant ; `arm` : le bras du dessus, plus court quand il pointe vers nous. @param {number} arm @param {number} fore @param {number} head @param {number[]} armLen */
const sideLyingOpen = (arm, fore, head, armLen) => side([0, 180, 150, 180, arm, fore], { at: ["hip", 62, 84], head, armLen });
/** Assis au sol de face : tronc, tête et bras posés au sol. */
const SIT_TRUNK = "60,60 60,88";
const SIT_ARMS = "40,88 42,74 48,60 72,60 78,74 80,88";

const MOBILITY = {
  "rotation-thoracique": [sideLyingOpen(70, 60, 190, [5, 4]), sideLyingOpen(-90, -90, -150, [12, 12])],
  "extension-thoracique": [
    side([0, -121, 133, -158, -110, 160], { at: ["heel", 84, 90], head: -130, o: [ring([46, 87], 6)] }),
    side([0, -121, 133, -158, -150, 175], { at: ["heel", 84, 90], head: 175, o: [ring([46, 87], 6)] }),
  ],
  "mobilite-hanches": [
    { h: [60, 48], n: [SIT_TRUNK, SIT_ARMS, "31,91 36,91 62,80 52,88 68,88 88,84 84,91 89,91"] },
    { h: [60, 48], n: [SIT_TRUNK, SIT_ARMS, "31,91 36,91 32,84 52,88 68,88 58,80 84,91 89,91"] },
  ],
  "fente-basse": [
    side([0, -90, 175, -90, 75, 10], { at: ["heel", 72, 91], leg: [-150, 0, -75], o: ["M36 94H54"] }),
    side([0, -70, 165, -90, 75, 10], { at: ["heel", 72, 91], leg: [-150, 0, -50], o: ["M36 94H54"] }),
  ],
  "etirement-ischios": [
    side([-90, 180, 180, -90, 60, 20], { at: ["hip", 36, 88], leg: [0, -120, 130] }),
    side([-90, 180, 180, -38, 20, 10], { at: ["hip", 36, 88], head: -30, leg: [0, -120, 130] }),
  ],
  "etirement-fessiers": [
    { h: [18, 85], n: ["91,90 82,90 72,73 57,88 29,88 43,88 55,88"], f: ["57,88 64,79 72,70 78,65"] },
    { h: [18, 84], n: ["90,70 85,76 67,69 57,88 29,88 42,80 56,76"], f: ["57,88 60,76 66,66 70,60"] },
  ],
  "etirement-quadriceps": [stand(0, 0, { leg: [-60, 75, -80], arm: [115, 115], o: ["M85 6V94"] })],
  "etirement-mollets": [side([0, -75, -120, -68, 10, 10], { at: ["heel", 64, 91], head: -70, leg: [0, -54, -54], o: ["M96 6V94"] })],
  "cercles-epaules": [face([92, 90], { shrug: 6 }), face([96, 92])],
  "passage-baton": [
    face([125, 110], { o: j => [seg(toward(j.handL, 7, 180), toward(j.handR, 7, 0))] }),
    face([-125, -110], { scale: 0.95, o: j => [seg(toward(j.handL, 7, 180), toward(j.handR, 7, 0))] }),
  ],
  "glissements-muraux": [face([172, -90], { scale: 0.95 }), face([-125, -110], { scale: 0.95 })],
  "etirement-pectoraux": [face([180, -90], { arm2: [92, 90], o: ["M30 6V94"] })],
  "etirement-nuque": [face([92, 90], { tilt: -22 }), face([92, 90], { tilt: 22 })],
  "posture-enfant": [{ h: [72, 86], n: ["22,92 30,89 50,89 34,80 62,84 76,89 90,90"] }],
  "genoux-poitrine": [{ h: [18, 85], n: ["76,56 70,62 52,68 58,88 30,88 40,78 52,70"] }],
  "squat-profond-tenu": [face([100, -20], { leg: [160, 100], trunk: 22 })],
  "respiration": [onFloor(-60, 30)],
  "equilibre-une-jambe": [stand(70, 80, { leg: [0, -85, -150], o: ["M14 40V94M14 68H34V94"] })],
  "marche-talon-pointe": [side([0, -88, -92, -90, 60, 70], { at: ["heel", 62, 91], leg: [35, -80, -85], arm: [120, 100] })],
};

const CAPS_MOBILITY = {
  "rotation-thoracique": ["Bras tendus devant toi", "Ouvre le bras du dessus"],
  "extension-thoracique": ["Mains derrière la tête", "Bascule doucement en arrière"],
  "mobilite-hanches": ["Genoux d'un côté", "Genoux de l'autre côté"],
  "cercles-epaules": ["Monte les épaules", "Fais-les tourner vers l'arrière"],
  "passage-baton": ["Bâton devant toi", "Passe au-dessus de la tête"],
  "glissements-muraux": ["Dos et bras contre le mur", "Glisse les bras vers le haut"],
  "etirement-nuque": ["Oreille vers une épaule", "Oreille vers l'autre épaule"],
  "etirement-fessiers": ["Cheville sur le genou", "Rapproche la cuisse"],
  "respiration": ["Une main sur le ventre"],
  "marche-talon-pointe": ["Talon juste devant la pointe"],
};

/**
 * Positions calculées, par exercice : départ puis arrivée, ou une seule position (tenue, ou geste qui se répète).
 * @type {Readonly<Record<string, Pose[]>>}
 */
export const COMPUTED_DRAWINGS = Object.freeze({ ...SQUAT_HINGE, ...LEGS, ...PUSH, ...PULL_ARMS, ...CORE_FULL, ...CARDIO, ...MOBILITY });

/** Légendes de ces dessins quand « Départ » et « Arrivée » ne disent pas assez. @type {Readonly<Record<string, string[]>>} */
export const COMPUTED_CAPS = Object.freeze({ ...CAPS_SQUAT_HINGE, ...CAPS_PUSH, ...CAPS_PULL_ARMS, ...CAPS_CORE_FULL, ...CAPS_CARDIO, ...CAPS_MOBILITY });
