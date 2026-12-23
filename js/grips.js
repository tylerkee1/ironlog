// Where to put your hands: a to-scale picture (3.4 px = 1 inch) for every exercise done with a bar.
// Hands are coral, the dotted lines drop from the outside of the shoulders.
const C = { body: '#5E7A4A', arm: '#B9DC8F', metal: '#A9BD98', ring: '#0F110D', plate: '#DCC85A', bench: '#2A3125', edge: '#3A4433', cable: '#6F8A5C', hand: '#E08A66' };
const M = 120, SH = 27, OUT = 33; // centre line, shoulder joint, outside of the shoulder
const ln = (x1, y1, x2, y2, w, c, x = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" ${x}/>`;
const box = (x, y, w, h, c, r = 3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const both = (fn) => fn(-1) + fn(1);
const head = (y) => `<circle cx="${M}" cy="${y}" r="12" fill="${C.body}"/>`;
const torso = (top, hip) => `<path d="M${M - 24} ${top}H${M + 24}L${M + 17} ${hip}H${M - 17}Z" fill="${C.body}" stroke="${C.body}" stroke-width="15" stroke-linejoin="round"/>`;
const legs = (hip, end) => both((s) => ln(M + s * 12, hip, M + s * 15, end, 17, C.body));
const arms = (sy, hx, hy, ex, ey) => both((s) => `<polyline points="${M + s * SH},${sy} ${M + s * ex},${ey} ${M + s * hx},${hy}" fill="none" stroke="${C.arm}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
const barbell = (y) => ln(M - 110, y, M + 110, y, 5, C.metal) + both((s) => ln(M + s * 54.4, y - 2.5, M + s * 54.4, y + 2.5, 2.4, C.ring) + box(M + s * 92 - 4, y - 25, 8, 50, C.plate) + box(M + s * 101 - 3, y - 17, 6, 34, C.plate));
const straight = (y, half) => ln(M - half, y, M + half, y, 5, C.metal);
const hands = (hx, y) => both((s) => box(M + s * hx - 7, y - 7, 14, 14, C.hand, 5) + [-3, 0, 3].map((d) => ln(M + s * hx + d, y - 3.5, M + s * hx + d, y + 3.5, 1, C.ring, 'opacity=".45"')).join(''));
const guide = (from, to) => both((s) => `<line x1="${M + s * OUT}" y1="${from}" x2="${M + s * OUT}" y2="${to}" stroke="${C.arm}" stroke-width="1.4" stroke-dasharray="1.5 4" stroke-linecap="round" opacity=".85"/>`);
const span = (hx, y) => ln(M - hx, y, M + hx, y, 1.6, C.hand) + both((s) => ln(M + s * hx, y - 4, M + s * hx, y + 4, 1.6, C.hand));

const press = (hx, y) => box(M - 19, 18, 38, 150, C.bench, 6) + head(38) + torso(66, 142) + arms(64, hx, y + 3, hx - 2, y + 7) + guide(64, 162) + barbell(y) + hands(hx, y) + span(hx, 162);
const GRIPS = {
  'bench-press': { eq: 'barbell', view: 'Seen from above', short: 'About 1.5× shoulder width', palms: 'Palms toward your feet, thumbs wrapped around the bar',
    find: 'Start with your pinkies on the smooth rings in the bar’s grip, or just inside them.', check: 'With the bar on your chest, your forearms should point straight up. If they lean in, go wider. If they lean out, go narrower.', draw: () => press(47, 92) },
  'incline-bench': { eq: 'barbell', view: 'Seen from above', short: 'A little narrower than flat bench', palms: 'Palms toward your feet, thumbs wrapped around the bar',
    find: 'Start with your pinkies one or two finger-widths inside the smooth rings.', check: 'With the bar on your upper chest, your forearms should point straight up, wrists over elbows.', draw: () => press(43, 80) },
  'back-squat': { eq: 'barbell', view: 'Seen from behind', short: 'Just outside your shoulders', palms: 'Palms forward, hands pressing the bar into your upper back',
    find: 'Go as close to your shoulders as you can without pain, the same distance from the ring on each side.', check: 'Your upper back should feel tight and hold the bar. If your wrists or shoulders hurt, move your hands wider.',
    draw: () => legs(122, 172) + head(28) + torso(64, 118) + arms(64, 41, 56, 39, 93) + guide(62, 162) + barbell(54) + hands(41, 54) + span(41, 162) },
  rdl: { eq: 'barbell', view: 'Seen from the front', short: 'Just outside your thighs', palms: 'Palms facing you, both hands over the bar',
    find: 'Stand with feet hip-width and let your arms hang. Grab the bar where your hands land, about shoulder width.', check: 'Your arms hang straight down and your thumbs just clear your legs.',
    draw: () => legs(112, 172) + head(22) + torso(48, 104) + arms(46, 36, 122, 33, 84) + guide(46, 160) + barbell(122) + hands(36, 122) + span(36, 160) },
  'hip-thrust': { eq: 'barbell', view: 'Seen from above', short: 'Just outside your hips', palms: 'Palms down, both hands over the bar',
    find: 'Center the bar and pad over your hip crease, then hold the bar just outside your hips.', check: 'Your hands only keep the bar from rolling. Your arms stay straight and don’t lift.',
    draw: () => box(M - 82, 38, 164, 24, C.bench, 6) + legs(122, 158) + head(26) + torso(52, 110) + arms(50, 40, 116, 37, 84) + guide(50, 162) + barbell(116) + box(M - 25, 108, 50, 16, C.edge, 8) + hands(40, 116) + span(40, 162) },
  'lat-pulldown': { eq: 'cable', view: 'Seen from behind', short: 'Just outside shoulder width', palms: 'Palms away from you, thumbs around or on top',
    find: 'On a long bar, hold the straight part, just inside where it bends down.', check: 'At the bottom, your forearms should still point close to straight up at the bar.',
    draw: () => ln(M, 2, M, 22, 2.5, C.cable) + legs(142, 164) + head(62) + torso(88, 140) + box(M - 40, 150, 80, 12, C.edge, 6) + arms(86, 42, 26, 43, 56) + guide(26, 170) + `<path d="M${M - 82} 38L${M - 58} 22H${M + 58}L${M + 82} 38" fill="none" stroke="${C.metal}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` + hands(42, 22) + span(42, 172) },
  'triceps-pushdown': { eq: 'cable', view: 'Seen from the front', short: 'Slightly inside shoulder width', palms: 'Palms down',
    find: 'On a straight bar, put your hands the same distance from the cable. Using a rope? Hold just above the end knobs, palms facing each other.', check: 'Your elbows stay against your sides and your wrists stay straight.',
    draw: () => legs(116, 172) + head(24) + torso(52, 110) + arms(50, 21, 128, 33, 92) + guide(50, 160) + ln(M, 2, M, 126, 2.5, C.cable) + straight(128, 36) + hands(21, 128) + span(21, 160) },
  'hanging-knee-raise': { eq: 'bodyweight', view: 'Seen from behind', short: 'About shoulder width', palms: 'Palms away from you, thumbs wrapped around the bar',
    find: 'Reach straight up from your shoulders and grab the bar there, or slightly wider.', check: 'Your arms hang in a straight line and your shoulders stay away from your ears.',
    draw: () => legs(138, 164) + head(62) + torso(88, 136) + arms(86, 34, 22, 33, 52) + guide(20, 170) + straight(18, 104) + hands(34, 18) + span(34, 172) },
};
/** Hand placement for an exercise, or null if it isn't done with a straight bar. */
export function gripOf(e) {
  const g = GRIPS[e?.illus];
  return g && g.eq === e.equipment && !/neutral|rope|v-bar|smith|trap bar|dumbbell|\bDB\b/i.test(e.name) ? g : null;
}
export const gripSVG = (g) => `<svg viewBox="0 0 240 180" role="img" aria-label="Hand placement: ${g.short}">${g.draw()}</svg>`;
