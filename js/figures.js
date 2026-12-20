// Parametric SVG figure library: a jointed figure posed by angles, animated start ⇄ end.
// Angles are degrees in SVG space: 0 = right (the way the figure faces), 90 = down, -90 = up.

const D = Math.PI / 180;
const L = { torso: 48, ua: 27, fa: 25, th: 38, sh: 36, ft: 13 };
const v = (a, l) => [Math.cos(a * D) * l, Math.sin(a * D) * l];
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const deg = (r) => r / D;
const f = (n) => Math.round(n * 10) / 10;

const C = {
  body: '#B9DC8F', far: '#5E7A4A', metal: '#8FA582', accent: '#DCC85A', bench: '#2A3125',
  benchEdge: '#3A4433', cable: '#6F8A5C', floor: '#2A3125', trail: '#D4704C',
};
const G = 160; // floor y

/** Two-link inverse kinematics. bend = -1 / +1 picks which side the middle joint goes. */
function ik(root, target, l1, l2, bend = -1) {
  const d0 = sub(target, root);
  const d = Math.min(Math.hypot(...d0), l1 + l2 - 0.01);
  const base = Math.atan2(d0[1], d0[0]);
  const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const a1 = base + bend * A;
  const mid = add(root, v(deg(a1), l1));
  const a2 = Math.atan2(target[1] - mid[1], target[0] - mid[0]);
  return [f(deg(a1)), f(deg(a2))];
}
const legIK = (hip, ankle, bend = -1) => ik(hip, ankle, L.th, L.sh, bend);
const armIK = (sh, hand, bend = 1) => ik(sh, hand, L.ua, L.fa, bend);
const shoulderOf = (hip, t) => add(hip, v(t, L.torso));
const headOf = (hip, t, h = 0) => add(shoulderOf(hip, t), v(t + h, 15));

// ---------- equipment primitives
const ln = (p, q, w = 3, c = C.metal, extra = '') => `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
const circ = (p, r, fill, extra = '') => `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${r}" fill="${fill}" ${extra}/>`;
const rect = (x, y, w, h, fill = C.bench, rx = 3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${C.benchEdge}" stroke-width="1"/>`;
const plate = (p, r = 17) => circ(p, r, C.accent, 'opacity="0.92"') + circ(p, r - 5, 'none', 'stroke="#000" stroke-opacity=".22" stroke-width="2"') + circ(p, 3, '#0F110D');
const dbEnd = (p) => circ(p, 7, C.accent) + circ(p, 2.5, '#0F110D');
const dbSide = (p) => ln(add(p, [-9, 0]), add(p, [9, 0]), 3, C.metal) + `<rect x="${f(p[0] - 13)}" y="${f(p[1] - 6.5)}" width="6" height="13" rx="2" fill="${C.accent}"/><rect x="${f(p[0] + 7)}" y="${f(p[1] - 6.5)}" width="6" height="13" rx="2" fill="${C.accent}"/>`;
const cable = (p, q) => ln(p, q, 1.6, C.cable) + circ(q, 4.5, C.bench, `stroke="${C.metal}" stroke-width="1.5"`);
const handle = (p, a = 90, len = 7) => ln(add(p, v(a, -len)), add(p, v(a, len)), 4, C.metal);
const pad = (p, q, w = 9) => ln(p, q, w, C.bench) + ln(p, q, w - 4, C.benchEdge, 'stroke-opacity=".6"');
const column = (x, top = 6, w = 14) => rect(x, top, w, G - top, '#1C2219', 2);

// ---------- figure solving
function solve(def, P) {
  const view = def.view || 'side';
  const J = {};
  const as = P.as ?? 1, ls = P.ls ?? 1;
  if (view === 'side') {
    const t = P.t ?? -90, h = P.h ?? 0;
    J.hip = [0, 0]; J.sh = v(t, L.torso);
    J.neck = add(J.sh, v(t + h, 6)); J.head = add(J.sh, v(t + h, 15));
    const a = P.a, af = P.af || a, l = P.l, lf = P.lf || l;
    const ua = L.ua * as * (P.uas ?? 1);
    J.elN = add(J.sh, v(a[0], ua)); J.hN = add(J.elN, v(a[1], L.fa * as));
    J.elF = add(J.sh, v(af[0], ua)); J.hF = add(J.elF, v(af[1], L.fa * as));
    J.knN = v(l[0], L.th * ls); J.anN = add(J.knN, v(l[1], L.sh)); J.toN = add(J.anN, v(P.ft ?? l[1] - 90, L.ft));
    J.knF = v(lf[0], L.th * ls); J.anF = add(J.knF, v(lf[1], L.sh)); J.toF = add(J.anF, v(P.ftf ?? P.ft ?? lf[1] - 90, L.ft));
  } else if (view === 'front') {
    const m = (x) => 180 - x;
    J.hip = [0, 0]; J.shC = [0, -46]; J.shN = [14, -46]; J.shF = [-14, -46]; J.head = [0, -61]; J.neck = [0, -50];
    J.hipN = [8, 0]; J.hipF = [-8, 0];
    const a = P.a, l = P.l || [90, 90];
    J.elN = add(J.shN, v(a[0], L.ua * as)); J.hN = add(J.elN, v(a[1], L.fa * as));
    J.elF = add(J.shF, v(m(a[0]), L.ua * as)); J.hF = add(J.elF, v(m(a[1]), L.fa * as));
    J.knN = add(J.hipN, v(l[0], L.th * ls)); J.anN = add(J.knN, v(l[1], L.sh));
    J.knF = add(J.hipF, v(m(l[0]), L.th * ls)); J.anF = add(J.knF, v(m(l[1]), L.sh));
    J.toN = add(J.anN, [7, 2]); J.toF = add(J.anF, [-7, 2]);
  } else { // top view, facing up the screen
    const m = (x) => 180 - x;
    J.hip = [0, 0]; J.shN = [16, 0]; J.shF = [-16, 0]; J.head = [0, -2];
    const a = P.a;
    J.elN = add(J.shN, v(a[0], L.ua * as)); J.hN = add(J.elN, v(a[1], L.fa * as));
    J.elF = add(J.shF, v(m(a[0]), L.ua * as)); J.hF = add(J.elF, v(m(a[1]), L.fa * as));
  }
  const [name, x, y] = P.at || ['hip', 120, 90];
  const off = sub([x, y], J[name]);
  for (const k in J) J[k] = add(J[k], off);
  return J;
}

function lerpPose(A, B, t) {
  if (typeof A === 'number') return A + ((B ?? A) - A) * t;
  if (typeof A === 'string') return A;
  if (Array.isArray(A)) return A.map((x, i) => lerpPose(x, B?.[i], t));
  if (A && typeof A === 'object') {
    const o = {};
    for (const k of new Set([...Object.keys(A), ...Object.keys(B || {})])) o[k] = lerpPose(A[k] ?? B[k], B?.[k] ?? A[k], t);
    return o;
  }
  return A;
}

function drawBody(def, J) {
  const view = def.view || 'side';
  const seg = (p, q, w, c) => ln(p, q, w, c);
  let s = '';
  if (view === 'side') {
    s += seg(J.hip, J.knF, 11, C.far) + seg(J.knF, J.anF, 9, C.far) + seg(J.anF, J.toF, 6, C.far);
    s += seg(J.sh, J.elF, 8.5, C.far) + seg(J.elF, J.hF, 7, C.far);
    s += seg(J.hip, J.sh, 16, C.body) + seg(J.sh, J.neck, 7, C.body) + circ(J.head, 9.5, C.body);
    s += seg(J.hip, J.knN, 12, C.body) + seg(J.knN, J.anN, 9.5, C.body) + seg(J.anN, J.toN, 6, C.body);
    s += seg(J.sh, J.elN, 9, C.body) + seg(J.elN, J.hN, 7.5, C.body);
  } else if (view === 'front') {
    s += seg(J.hipF, J.knF, 11, C.body) + seg(J.knF, J.anF, 9, C.body) + seg(J.anF, J.toF, 6, C.body);
    s += seg(J.hipN, J.knN, 11, C.body) + seg(J.knN, J.anN, 9, C.body) + seg(J.anN, J.toN, 6, C.body);
    s += `<polygon points="${[J.shF, J.shN, J.hipN, J.hipF].map((p) => p.map(f).join(',')).join(' ')}" fill="${C.body}" stroke="${C.body}" stroke-width="9" stroke-linejoin="round"/>`;
    s += seg(J.neck, J.shC, 7, C.body) + circ(J.head, 9.5, C.body);
    s += seg(J.shF, J.elF, 8.5, C.body) + seg(J.elF, J.hF, 7, C.body);
    s += seg(J.shN, J.elN, 8.5, C.body) + seg(J.elN, J.hN, 7, C.body);
  } else {
    s += `<ellipse cx="${f(J.hip[0])}" cy="${f(J.hip[1] + 3)}" rx="22" ry="10" fill="${C.body}"/>`;
    s += seg(J.shF, J.elF, 8.5, C.body) + seg(J.elF, J.hF, 7, C.body);
    s += seg(J.shN, J.elN, 8.5, C.body) + seg(J.elN, J.hN, 7, C.body);
    s += circ(J.head, 9.5, '#B9DC8F');
  }
  return s;
}

/** Barbell press seen from the side: forearm stays vertical (wrist over elbow) while the elbow
 *  swings from lockout over the shoulder (k=0) to below the bench (k=1). Mid-rep the upper arm
 *  points partly toward the camera (elbows flared ~45-60°), so its projected length shortens. */
const pressArm = (thEnd, rEnd = 1) => (k) => {
  const th = -90 + (thEnd + 90) * k;
  const r = 1 + (rEnd - 1) * k - 0.5 * Math.sin(Math.PI * k);
  return { a: [f(th), -90], uas: Math.round(r * 100) / 100 };
};

// ---------- exercise definitions
// Each: { view, vb, A: start pose, B: end pose, bg(J,P), fg(J,P), trail: joint name, label }
const standLegs = { l: [90, 90], ft: 0 };
const defs = {};

// Flat bench: bar from over the shoulders down to mid-chest
{
  const arm = pressArm(47, 0.76);
  const base = { at: ['hip', 96, 116], t: 180, l: [15, 86] };
  defs['bench-press'] = {
    trail: 'hN', note: 'Bar path: lower to mid-chest, press up and back over the shoulders.',
    A: { ...base, ...arm(0) }, B: { ...base, ...arm(1) },
    pose: (P, k) => ({ ...P, ...arm(k) }),
    bg: () => ln([36, G], [36, 50], 4, '#3A4433') + ln([36, 62], [46, 62], 4, '#3A4433') + rect(26, 123, 108, 8) + ln([40, 131], [40, G], 4, C.bench) + ln([120, 131], [120, G], 4, C.bench),
    fg: (J) => plate(J.hN, 15),
  };
}

// Incline bench. Coaching cue: forearms stay vertical, wrists stacked over elbows.
// The elbow swings from lockout (straight over the shoulder) down to below the bench line;
// mid-rep the upper arm points partly toward the camera (elbows flared), so it foreshortens.
{
  const hip = [112, 120], t = -145;
  const legs = { l: [8, 90] };
  const elbowAt = pressArm(50);
  defs['incline-bench'] = {
    trail: 'hN', note: 'Lower to upper chest, press straight up over the shoulders.',
    A: { at: ['hip', ...hip], t, ...elbowAt(0), ...legs },
    B: { at: ['hip', ...hip], t, ...elbowAt(1), ...legs },
    pose: (P, k) => ({ ...P, ...elbowAt(k) }),
    bg: (J) => {
      const n = v(t - 90, 9);
      return ln([60, G], [60, 26], 4, '#3A4433') + ln([60, 36], [72, 36], 4, '#3A4433') +
        pad(add(add(J.hip, n), v(t, -8)), add(add(J.sh, n), v(t, 12)), 10) + rect(94, 124, 36, 8) + ln([112, 132], [112, G], 5, C.bench);
    },
    fg: (J) => plate(J.hN, 15),
  };
}

// DB shoulder press (front)
const seatedFront = { l: [100, 90], ls: 0.35 };
defs['db-shoulder-press'] = {
  view: 'front', trail: 'hN', note: 'Front view — press up and slightly in; forearms vertical.',
  A: { at: ['hip', 120, 112], a: [0, -90], ...seatedFront },
  B: { at: ['hip', 120, 112], a: [-76, -86], ...seatedFront },
  bg: () => rect(100, 44, 40, 70, C.bench, 6) + rect(94, 112, 52, 9) + ln([120, 121], [120, G], 5, C.bench),
  fg: (J) => dbSide(J.hN) + dbSide(J.hF),
};

// Lat pulldown (front)
defs['lat-pulldown'] = {
  view: 'front', trail: 'hN', note: 'Front view — drive elbows down to your sides.',
  A: { at: ['hip', 120, 122], a: [-62, -72], ...seatedFront },
  B: { at: ['hip', 120, 122], a: [64, -98], ...seatedFront },
  bg: () => rect(92, 122, 56, 9) + ln([120, 131], [120, G], 5, C.bench) + ln([120, 6], [120, 2], 6, C.metal),
  fg: (J) => {
    const y = (J.hN[1] + J.hF[1]) / 2;
    return cable([120, y], [120, 8]) + ln([J.hF[0] - 10, y], [J.hN[0] + 10, y], 4.5, C.metal) + rect(98, 124, 44, 6, '#3A4433');
  },
};

// Seated cable row
{
  const legs = { l: [-8, 22] };
  defs['seated-cable-row'] = {
    trail: 'hN', note: 'Pull to the lower ribs, squeeze, then stretch forward.',
    A: { at: ['hip', 82, 122], t: -73, a: [8, 6], ...legs },
    B: { at: ['hip', 82, 122], t: -94, a: [112, 2], ...legs },
    bg: () => column(182) + rect(48, 128, 70, 8) + ln([60, 136], [60, G], 5, C.bench) + ln([106, 136], [106, G], 5, C.bench) + rect(162, 104, 6, 40, '#3A4433', 2),
    fg: (J) => cable(J.hN, [184, 132]) + handle(J.hN, 90, 6),
  };
}

// Lateral raise (front)
defs['db-lateral-raise'] = {
  view: 'front', trail: 'hN', note: 'Front view — lead with the elbows, stop at shoulder height.',
  A: { at: ['hip', 120, 86], a: [84, 87], l: [87, 92] },
  B: { at: ['hip', 120, 86], a: [-2, -10], l: [87, 92] },
  fg: (J) => dbEnd(J.hN) + dbEnd(J.hF),
};

// Triceps pushdown
defs['triceps-pushdown'] = {
  trail: 'hN', note: 'Elbows stay pinned; only the forearms move.',
  A: { at: ['hip', 104, 86], t: -84, a: [86, -22], ...standLegs },
  B: { at: ['hip', 104, 86], t: -84, a: [86, 82], ...standLegs },
  bg: () => column(172),
  fg: (J) => cable(J.hN, [172, 14]) + handle(J.hN, 0, 7),
};

// DB curl
defs['db-curl'] = {
  trail: 'hN', note: 'Upper arm stays still at your side.',
  A: { at: ['hip', 110, 86], t: -90, a: [92, 90], ...standLegs },
  B: { at: ['hip', 110, 86], t: -90, a: [92, -80], ...standLegs },
  fg: (J) => dbEnd(J.hN),
};

// Back squat
defs['back-squat'] = {
  trail: 'hN', note: 'Bar stays over mid-foot the whole way.',
  A: { at: ['anN', 112, G - 2], t: -88, a: [130, -55], l: [90, 90], ft: 0 },
  B: { at: ['anN', 112, G - 2], t: -50, a: [168, -17], l: [5, 115], ft: 0 },
  under: (J) => plate(add(J.hN, [-3, 0]), 18),
};

// RDL
defs['rdl'] = {
  trail: 'hN', note: 'Hips go back, knees stay soft, bar slides down the legs.',
  A: { at: ['anN', 112, G - 2], t: -88, a: [90, 90], l: [90, 90], ft: 0 },
  B: { at: ['anN', 112, G - 2], t: -22, a: [90, 90], l: [46, 92], ft: 0 },
  fg: (J) => plate(J.hN, 18),
};

// Leg press (45°)
{
  const hip = [74, 128], t = -150;
  const top = add(hip, v(-45, 70)), bottom = add(hip, v(-45, 40));
  defs['leg-press'] = {
    trail: 'anN', note: 'Lower under control to ~90° knees; hips stay down.',
    A: { at: ['hip', ...hip], t, a: [50, 10], l: legIK(hip, top), ft: -135 },
    B: { at: ['hip', ...hip], t, a: [50, 10], l: legIK(hip, bottom), ft: -135 },
    bg: (J) => {
      const n = v(t - 90, 9);
      const r0 = add(add(hip, v(-45, 28)), v(45, 16)), r1 = add(add(hip, v(-45, 112)), v(45, 16));
      return ln(r0, r1, 5, '#323B2D') + ln(r0, [r0[0], G], 5, '#323B2D') + pad(add(add(J.hip, n), v(t, -10)), add(add(J.sh, n), v(t, 10)), 11) + rect(56, 132, 40, 9) + ln([70, 141], [70, G], 6, C.bench);
    },
    fg: (J) => {
      const c = add(J.anN, v(-45, 6));
      return ln(add(c, v(45, 14)), add(c, v(-135, 26)), 7, C.metal);
    },
  };
}

// Leg extension
defs['leg-extension'] = {
  trail: 'anN', note: 'Full lockout, squeeze, slow on the way down.',
  A: { at: ['hip', 98, 112], t: -98, a: [100, 40], l: [0, 95] },
  B: { at: ['hip', 98, 112], t: -98, a: [100, 40], l: [0, -5] },
  bg: () => rect(66, 118, 76, 9) + pad([84, 118], [80, 56], 10) + ln([104, 127], [104, G], 6, C.bench) + circ([136, 112], 4, C.metal),
  fg: (J) => ln([136, 112], add(J.anN, v(J.anN[0] > 160 ? 90 : 0, 5)), 3, C.metal) + circ(add(J.anN, [3, 3]), 6.5, C.accent),
};

// Seated leg curl
defs['seated-leg-curl'] = {
  trail: 'anN', note: 'Thigh pad locked down; curl the heels under the seat.',
  A: { at: ['hip', 98, 112], t: -98, a: [100, 40], l: [0, -4] },
  B: { at: ['hip', 98, 112], t: -98, a: [100, 40], l: [0, 108] },
  bg: () => rect(66, 118, 76, 9) + pad([84, 118], [80, 56], 10) + ln([104, 127], [104, G], 6, C.bench) + circ([136, 112], 4, C.metal),
  fg: (J, P) => { const pd = add(J.anN, v(P.l[1] + 90, 7)); return rect(110, 98, 30, 7, C.bench, 3) + ln([136, 112], pd, 3, C.metal) + circ(pd, 6.5, C.accent); },
};

// Ab crunch machine
{
  const hip = [96, 116];
  const mk = (t, h) => { const sh = shoulderOf(hip, t); return { at: ['hip', ...hip], t, h, a: armIK(sh, add(add(sh, v(t, 2)), v(t + 90, 15)), 1), l: [0, 92], ft: 0 }; };
  defs['ab-crunch-machine'] = {
    trail: 'sh', note: 'Curl the ribs toward the hips — arms just hold on.',
    A: mk(-94, 0), B: mk(-42, 30),
    bg: () => rect(66, 121, 60, 9) + pad([76, 121], [72, 60], 10) + ln([96, 130], [96, G], 6, C.bench) + circ([70, 52], 4, C.metal),
    fg: (J) => ln([70, 52], J.hN, 3, C.metal) + rect(f(J.hN[0] - 6), f(J.hN[1] - 4), 12, 8, C.accent, 3) + rect(126, 150, 16, 8, C.bench, 3),
  };
}

// Calf raise
defs['calf-raise'] = {
  vb: '0 -24 240 190', trail: 'hip', note: 'Deep stretch at the bottom, pause at the top.',
  A: { at: ['toN', 128, 146], t: -90, a: [92, 90], l: [90, 90], ft: -22 },
  B: { at: ['toN', 128, 146], t: -90, a: [92, 90], l: [90, 90], ft: 36 },
  bg: () => rect(104, 147, 64, G - 147, '#2A3125', 3),
  fg: (J) => dbSide(J.hN),
};

// Cable crunch
{
  const hip = [104, 119];
  const handFor = (t, h) => add(headOf(hip, t, h), v(t + h + 90, 9));
  const mk = (t, h) => { const sh = shoulderOf(hip, t); return { at: ['hip', ...hip], t, h, a: armIK(sh, handFor(t, h), -1), l: [90, 180], ft: 180 }; };
  defs['cable-crunch'] = {
    trail: 'hN', note: 'Hips stay put — curl the ribs down toward the hips.',
    A: mk(-80, 0), B: mk(-22, 35),
    bg: () => column(196),
    fg: (J) => cable(J.hN, [196, 10]) + ln(J.hN, add(J.hN, [4, 8]), 3, C.metal),
  };
}

// Bench (flat) already; Machine row (chest supported)
defs['machine-row'] = {
  trail: 'hN', note: 'Chest stays on the pad; drive elbows back.',
  A: { at: ['hip', 84, 118], t: -90, a: [2, 0], l: [0, 90], ft: 0 },
  B: { at: ['hip', 84, 118], t: -90, a: [146, 12], l: [0, 90], ft: 0 },
  bg: () => rect(58, 123, 54, 8) + ln([84, 131], [84, G], 5, C.bench) + rect(98, 62, 9, 40, C.bench, 4) + ln([107, 82], [128, 82], 4, C.bench) + ln([128, 82], [128, G], 5, C.bench),
  fg: (J) => ln(J.hN, [156, 150], 3, C.metal) + circ([156, 150], 4, C.metal) + handle(J.hN, 90, 6),
};

// Pec fly (top view)
defs['pec-fly'] = {
  view: 'top', vb: '20 10 200 150', trail: 'hN', note: 'Top view — hug a big tree; elbows stay softly bent.',
  A: { at: ['hip', 120, 100], a: [-6, -28] },
  B: { at: ['hip', 120, 100], a: [-75, -150] },
  bg: () => rect(92, 104, 56, 12, C.bench, 5),
  fg: (J) => circ(J.hN, 5, C.accent) + circ(J.hF, 5, C.accent),
};

// Rear delt fly (top view)
defs['rear-delt-fly'] = {
  view: 'top', vb: '20 10 200 150', trail: 'hN', note: 'Top view — sweep the arms wide; push the hands out.',
  A: { at: ['hip', 120, 100], a: [-80, -96] },
  B: { at: ['hip', 120, 100], a: [6, 12] },
  bg: () => rect(100, 76, 40, 10, C.bench, 5),
  fg: (J) => circ(J.hN, 5, C.accent) + circ(J.hF, 5, C.accent),
};

// Overhead cable triceps extension
defs['overhead-triceps-ext'] = {
  trail: 'hN', note: 'Elbows point forward and stay put.',
  A: { at: ['hip', 100, 88], t: -58, a: [-30, 168], l: [72, 102], lf: [110, 104], ft: 0 },
  B: { at: ['hip', 100, 88], t: -58, a: [-30, -28], l: [72, 102], lf: [110, 104], ft: 0 },
  bg: () => column(4),
  fg: (J) => cable(J.hN, [18, 70]) + ln(J.hN, add(J.hN, [-3, 9]), 3, C.metal),
};

// Incline DB curl
{
  const hip = [118, 122], t = -118;
  defs['incline-db-curl'] = {
    trail: 'hN', note: 'Arms hang behind the body — keep them there.',
    A: { at: ['hip', ...hip], t, a: [96, 96], l: [0, 92] },
    B: { at: ['hip', ...hip], t, a: [96, -72], l: [0, 92] },
    bg: (J) => {
      const n = v(t - 90, 9);
      return pad(add(add(J.hip, n), v(t, -6)), add(add(J.sh, n), v(t, 14)), 10) + rect(96, 126, 40, 8) + ln([112, 134], [112, G], 5, C.bench);
    },
    fg: (J) => dbEnd(J.hN),
  };
}

// Hack squat
{
  const ankle = [150, 150], t = -112;
  const hipTop = sub(ankle, v(68, 74)); const hipBot = add(hipTop, v(68, 36));
  defs['hack-squat'] = {
    trail: 'hip', note: 'Back flat on the pad; sink deep.',
    A: { at: ['hip', ...hipTop], t, a: [72, -100], l: legIK(hipTop, ankle), ft: -12 },
    B: { at: ['hip', ...hipBot], t, a: [72, -100], l: legIK(hipBot, ankle), ft: -12 },
    bg: () => { const p = add(hipTop, v(t - 90, 18)); return ln(sub(p, v(68, 50)), add(p, v(68, 92)), 5, '#323B2D'); },
    fg: (J) => {
      const n = v(t - 90, 9);
      return pad(add(add(J.hip, n), v(t, -10)), add(add(J.sh, n), v(t, 10)), 10) + rect(f(J.sh[0] - 4), f(J.sh[1] - 10), 16, 8, C.accent, 3) +
        ln(add(ankle, v(-12, -18)), add(ankle, v(-12, 30)), 6, C.metal);
    },
  };
}

// Hip thrust
{
  const sh = [52, 116], ankle = [146, 157];
  const mk = (ang) => {
    const hip = add(sh, v(ang, L.torso)); const t = ang + 180;
    const bar = add(hip, v(t + 90, 13));
    return { at: ['hip', ...hip], t, h: -10, a: armIK(sh, bar, 1), l: legIK(hip, ankle), ft: 0 };
  };
  defs['hip-thrust'] = {
    trail: 'hip', note: 'Shins vertical at the top; ribs down, squeeze the glutes.',
    A: mk(36), B: mk(3),
    bg: () => rect(8, 121, 52, 10) + ln([20, 131], [20, G], 5, C.bench) + ln([50, 131], [50, G], 5, C.bench),
    fg: (J, P) => plate(add(J.hip, v(P.t + 90, 13)), 18),
  };
}

// Bulgarian split squat
{
  const front = [140, 157], rear = [64, 121];
  const mk = (hip, t) => ({ at: ['hip', ...hip], t, a: [92, 90], l: legIK(hip, front, -1), lf: legIK(hip, rear, -1), ft: 0, ftf: 168 });
  defs['bulgarian-split-squat'] = {
    trail: 'hip', note: 'Drop straight down; front heel stays planted.',
    A: mk([110, 90], -85), B: mk([100, 121], -78),
    bg: () => rect(20, 126, 60, 10) + ln([32, 136], [32, G], 5, C.bench) + ln([68, 136], [68, G], 5, C.bench),
    fg: (J) => dbSide(J.hN),
  };
}

// Lying leg curl
defs['lying-leg-curl'] = {
  trail: 'anN', note: 'Hips pinned to the pad; curl heels to glutes.',
  A: { at: ['hip', 100, 106], t: 180, a: [110, 150], l: [2, 2], ft: 92 },
  B: { at: ['hip', 100, 106], t: 180, a: [110, 150], l: [2, -112], ft: -22 },
  bg: () => rect(18, 113, 124, 9) + ln([40, 122], [40, G], 5, C.bench) + ln([126, 122], [126, G], 5, C.bench) + circ([139, 106], 4, C.metal),
  fg: (J, P) => ln([139, 106], add(J.anN, v(P.l[1] - 90, 8)), 3, C.metal) + circ(add(J.anN, v(P.l[1] - 90, 8)), 6.5, C.accent),
};

// Hanging knee raise
defs['hanging-knee-raise'] = {
  vb: '0 0 240 200', floorY: 198, trail: 'knN', note: 'Curl the pelvis up — no swinging.',
  A: { at: ['hN', 120, 16], t: -91, a: [-90, -90], l: [92, 92] },
  B: { at: ['hN', 120, 16], t: -101, a: [-92, -90], l: [-18, 82] },
  bg: () => ln([70, 14], [170, 14], 5, C.metal) + ln([70, 14], [70, 198], 5, '#323B2D') + ln([170, 14], [170, 198], 5, '#323B2D'),
};

// ---------- public API
export const FIGURE_KEYS = Object.keys(defs);
export const FIGURE_LABELS = {
  'bench-press': 'Flat press', 'incline-bench': 'Incline press', 'db-shoulder-press': 'Overhead press', 'lat-pulldown': 'Pulldown',
  'seated-cable-row': 'Cable row', 'db-lateral-raise': 'Lateral raise', 'triceps-pushdown': 'Pushdown', 'db-curl': 'Curl',
  'back-squat': 'Squat', 'rdl': 'Hinge / RDL', 'leg-press': 'Leg press', 'leg-extension': 'Leg extension', 'calf-raise': 'Calf raise',
  'cable-crunch': 'Cable crunch', 'machine-row': 'Machine row', 'pec-fly': 'Fly', 'rear-delt-fly': 'Reverse fly',
  'overhead-triceps-ext': 'Overhead extension', 'incline-db-curl': 'Incline curl', 'hack-squat': 'Hack squat', 'hip-thrust': 'Hip thrust',
  'bulgarian-split-squat': 'Split squat', 'lying-leg-curl': 'Leg curl (lying)', 'seated-leg-curl': 'Leg curl (seated)', 'hanging-knee-raise': 'Knee raise', 'ab-crunch-machine': 'Crunch machine',
};
export const figureNote = (key) => defs[key]?.note || '';

/** Pose at progress t: blend A -> B, then let the exercise override (e.g. a straight bar path). */
const poseAt = (def, t) => { const P = lerpPose(def.A, def.B, t); return def.pose ? def.pose(P, t) : P; };

function render(def, t, trail) {
  const P = poseAt(def, t);
  const J = solve(def, P);
  let s = '';
  if (def.view !== 'top') s += ln([0, def.floorY ?? G], [240, def.floorY ?? G], 2, C.floor);
  if (def.bg) s += def.bg(J, P);
  if (def.under) s += def.under(J, P);
  if (trail) s += trail;
  s += drawBody(def, J);
  if (def.fg) s += def.fg(J, P);
  return s;
}

function trailPath(def) {
  if (!def.trail) return '';
  const pts = [];
  for (let i = 0; i <= 24; i++) pts.push(solve(def, poseAt(def, i / 24))[def.trail]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join(' ');
  return `<path d="${d}" fill="none" stroke="${C.trail}" stroke-width="1.6" stroke-dasharray="2 4" stroke-linecap="round" opacity=".55"/>`;
}

/** Static SVG markup at progress t (0 = start, 1 = end). */
export function figureSVG(key, t = 0, cls = '') {
  const def = defs[key] || defs['bench-press'];
  return `<svg class="${cls}" viewBox="${def.vb || '0 0 240 180'}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${render(def, t, trailPath(def))}</svg>`;
}

const ease = (x) => 0.5 - Math.cos(Math.PI * x) / 2;

/** Animated player. mode: 'loop' | 'start' | 'end'. Returns controller. */
export function mountFigure(el, key, onPhase) {
  const def = defs[key] || defs['bench-press'];
  const trail = trailPath(def);
  el.innerHTML = `<svg viewBox="${def.vb || '0 0 240 180'}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Movement illustration"></svg>`;
  const svg = el.firstChild;
  // timeline (s): hold start, move to end (concentric), hold end, return (eccentric)
  const seg = [0.5, 1.0, 0.45, 1.4]; const total = seg.reduce((a, b) => a + b);
  let mode = 'loop', raf = 0, t0 = performance.now(), lastPhase = '';
  const draw = (t) => { svg.innerHTML = render(def, t, trail); };
  const frame = (now) => {
    let x = ((now - t0) / 1000) % total, t, phase;
    if (x < seg[0]) { t = 0; phase = 'start'; }
    else if ((x -= seg[0]) < seg[1]) { t = ease(x / seg[1]); phase = 'up'; }
    else if ((x -= seg[1]) < seg[2]) { t = 1; phase = 'end'; }
    else { x -= seg[2]; t = 1 - ease(x / seg[3]); phase = 'down'; }
    draw(t);
    if (phase !== lastPhase) { lastPhase = phase; onPhase?.(phase); }
    raf = requestAnimationFrame(frame);
  };
  const ctl = {
    setMode(m) {
      mode = m; cancelAnimationFrame(raf);
      if (m === 'loop') { t0 = performance.now(); lastPhase = ''; raf = requestAnimationFrame(frame); }
      else { draw(m === 'end' ? 1 : 0); onPhase?.(m); }
    },
    destroy() { cancelAnimationFrame(raf); },
  };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  ctl.setMode(reduce ? 'start' : 'loop');
  return ctl;
}
