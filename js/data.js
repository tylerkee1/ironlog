// Seed data: exercise library, routine, and logged history.
// Weights are lb. DB weights are per dumbbell; machine weights are stack numbers.

export const MUSCLES = {
  chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps',
  quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves', abs: 'Abs',
};

// type: compound (2–3 min rest) | isolation (60–90 s rest)
// muscles: [primary, ...secondary]  (secondary counts as half a set in weekly volume)
// illus: key into the figure library (js/figures.js)
export const EXERCISES = [
  // ---- Upper A
  { id: 'incline-bench', name: 'Barbell Incline Bench Press', type: 'compound', equipment: 'barbell', increment: 5,
    muscles: ['chest', 'shoulders', 'triceps'], illus: 'incline-bench',
    cues: ['Bench at 30–45°; shoulder blades pinched and down', 'Lower to upper chest, just under the collarbone', 'Elbows ~45–60° from torso, wrists stacked over elbows', 'Drive feet into the floor and press up and slightly back'],
    mistakes: ['Bench set too steep (turns into a shoulder press)', 'Bouncing the bar off the chest', 'Flaring elbows straight out to 90°'] },
  { id: 'lat-pulldown', name: 'Lat Pulldown', type: 'compound', equipment: 'cable', increment: 15,
    muscles: ['back', 'biceps'], illus: 'lat-pulldown',
    cues: ['Grip just outside shoulder width, thighs locked under the pad', 'Start each rep by pulling shoulder blades down', 'Pull the bar to your upper chest, elbows driving to your ribs', 'Control the bar all the way back up to a full stretch'],
    mistakes: ['Leaning way back and turning it into a row', 'Pulling behind the neck', 'Cutting the stretch short at the top'] },
  { id: 'db-shoulder-press', name: 'DB Shoulder Press', type: 'compound', equipment: 'dumbbell', increment: 5,
    muscles: ['shoulders', 'triceps'], illus: 'db-shoulder-press',
    cues: ['Sit tall with the bench upright, back against the pad', 'Start with DBs at ear height, forearms vertical', 'Press up and slightly in until arms are nearly locked', 'Brace your abs; ribs stay down'],
    mistakes: ['Arching the lower back off the pad', 'Half reps that stop above the ears', 'Clanging the DBs together at the top'] },
  { id: 'seated-cable-row', name: 'Seated Cable Row', type: 'compound', equipment: 'cable', increment: 15,
    muscles: ['back', 'biceps'], illus: 'seated-cable-row',
    cues: ['Chest up, slight knee bend, neutral spine', 'Pull the handle to your lower ribs/belly button', 'Squeeze shoulder blades together and hold for a beat', 'Let the arms extend and shoulders reach forward for a stretch'],
    mistakes: ['Rocking the torso back and forth for momentum', 'Shrugging the shoulders up toward the ears', 'Rounding the lower back at the stretch'] },
  { id: 'db-lateral-raise', name: 'DB Lateral Raise', type: 'isolation', equipment: 'dumbbell', increment: 5,
    muscles: ['shoulders'], illus: 'db-lateral-raise',
    cues: ['Slight forward lean, soft bend in the elbows', 'Raise out to the sides, leading with the elbows', 'Stop around shoulder height', 'Lower slowly — 2–3 seconds down'],
    mistakes: ['Swinging the weight up with the hips', 'Shrugging (traps take over)', 'Going too heavy and cutting the range'] },
  { id: 'triceps-pushdown', name: 'Cable Triceps Pushdown', type: 'isolation', equipment: 'cable', increment: 10,
    muscles: ['triceps'], illus: 'triceps-pushdown',
    cues: ['Elbows pinned to your sides', 'Push down until arms are fully locked out', 'Squeeze the triceps hard at the bottom', 'Let the forearms rise to just above parallel'],
    mistakes: ['Elbows drifting forward and back', 'Leaning over the bar and using body weight', 'Partial lockout'] },
  { id: 'db-curl', name: 'DB Curl', type: 'isolation', equipment: 'dumbbell', increment: 5,
    muscles: ['biceps'], illus: 'db-curl',
    cues: ['Stand tall, elbows at your sides', 'Curl while turning the palms up', 'Squeeze at the top without the elbows drifting forward', 'Lower under control to a full stretch'],
    mistakes: ['Swinging with the hips and back', 'Elbows flaring forward at the top', 'Dropping the weight on the way down'] },

  // ---- Lower A
  { id: 'back-squat', name: 'Barbell Back Squat', type: 'compound', equipment: 'barbell', increment: 5,
    muscles: ['quads', 'glutes'], illus: 'back-squat',
    cues: ['Bar on upper traps, hands just outside shoulders', 'Big breath and brace before each rep', 'Sit down between your heels; knees track over toes', 'Hit at least parallel, then drive up through mid-foot'],
    mistakes: ['Knees caving inward', 'Heels lifting / weight shifting to toes', 'Chest collapsing and the hips shooting up first'] },
  { id: 'rdl', name: 'Barbell Romanian Deadlift', type: 'compound', equipment: 'barbell', increment: 5,
    muscles: ['hamstrings', 'glutes', 'back'], illus: 'rdl',
    cues: ['Soft knees that stay fixed through the rep', 'Push the hips straight back; bar slides down the thighs', 'Go until you feel a deep hamstring stretch (about mid-shin)', 'Squeeze the glutes to stand tall'],
    mistakes: ['Rounding the lower back', 'Turning it into a squat (knees bending more)', 'Letting the bar drift away from the legs'] },
  { id: 'leg-press', name: 'Leg Press', type: 'compound', equipment: 'machine', increment: 20,
    muscles: ['quads', 'glutes'], illus: 'leg-press',
    cues: ['Feet shoulder-width, mid-platform', 'Lower until knees reach ~90° or a bit deeper', 'Keep the lower back and hips flat on the pad', 'Press through the whole foot; stop just short of lockout'],
    mistakes: ['Hips rolling up off the seat at the bottom', 'Snapping the knees into lockout', 'Tiny partial reps with a huge stack'] },
  { id: 'leg-extension', name: 'Leg Extension', type: 'isolation', equipment: 'machine', increment: 10,
    muscles: ['quads'], illus: 'leg-extension',
    cues: ['Knee joint lined up with the machine pivot', 'Pad sits just above the ankles', 'Extend fully and squeeze the quads for a beat', 'Lower slowly — don\'t let the stack crash'],
    mistakes: ['Kicking the weight up with momentum', 'Hips lifting off the seat', 'Skipping the full lockout squeeze'] },
  { id: 'calf-raise', name: 'Calf Raise', type: 'isolation', equipment: 'machine', increment: 10,
    muscles: ['calves'], illus: 'calf-raise',
    cues: ['Balls of the feet on the edge of the platform', 'Drop the heels into a deep stretch and pause', 'Rise as high as you can onto your big toes', 'Hold the top for a second'],
    mistakes: ['Bouncing out of the bottom', 'Bending the knees to help', 'Short, fast reps'] },
  { id: 'cable-crunch', name: 'Cable Crunch', type: 'isolation', equipment: 'cable', increment: 10,
    muscles: ['abs'], illus: 'cable-crunch',
    cues: ['Kneel facing the stack, rope beside your head', 'Hips stay fixed — don\'t sit back', 'Curl your ribs toward your hips, rounding the spine', 'Exhale hard and squeeze at the bottom'],
    mistakes: ['Pulling with the arms', 'Hinging at the hips instead of crunching', 'Going too heavy to control'] },

  // ---- Upper B
  { id: 'bench-press', name: 'Barbell Bench Press', type: 'compound', equipment: 'barbell', increment: 5,
    muscles: ['chest', 'triceps', 'shoulders'], illus: 'bench-press',
    cues: ['Eyes under the bar; shoulder blades back and down', 'Slight arch, feet planted, glutes on the bench', 'Lower to mid/lower chest with elbows ~45–70°', 'Press up and back toward your face'],
    mistakes: ['Bouncing off the chest', 'Butt lifting off the bench', 'Wrists bent back'] },
  { id: 'machine-row', name: 'Machine Row', type: 'compound', equipment: 'machine', increment: 15,
    muscles: ['back', 'biceps'], illus: 'machine-row',
    cues: ['Chest against the pad, seat set so handles are at mid-chest', 'Pull elbows back past your torso', 'Squeeze the shoulder blades together', 'Reach forward to a full stretch each rep'],
    mistakes: ['Peeling the chest off the pad', 'Shrugging up', 'Short range of motion'] },
  { id: 'lat-pulldown-neutral', name: 'Lat Pulldown (Neutral Grip)', type: 'compound', equipment: 'cable', increment: 15,
    muscles: ['back', 'biceps'], illus: 'lat-pulldown',
    cues: ['Palms facing each other on the V or neutral handles', 'Lean back slightly, chest up', 'Drive elbows down and in toward your hips', 'Full stretch at the top every rep'],
    mistakes: ['Excessive lean and swinging', 'Pulling with the biceps only', 'Stopping short of the stretch'] },
  { id: 'pec-fly', name: 'Pec Fly (Machine)', type: 'isolation', equipment: 'machine', increment: 15,
    muscles: ['chest'], illus: 'pec-fly',
    cues: ['Seat so handles are at chest height', 'Slight bend in the elbows, locked in place', 'Bring hands together in a hugging arc', 'Open slowly to a deep chest stretch'],
    mistakes: ['Pressing (bending and straightening the elbows)', 'Shoulders rolling forward', 'Letting the stack slam'] },
  { id: 'rear-delt-fly', name: 'Rear Delt Fly', type: 'isolation', equipment: 'machine', increment: 10,
    muscles: ['shoulders', 'back'], illus: 'rear-delt-fly',
    cues: ['Chest on the pad, arms straight out in front', 'Sweep the arms out and back in a wide arc', 'Think "push the hands out", not "pinch the blades"', 'Control the return'],
    mistakes: ['Squeezing the shoulder blades (turns into a row)', 'Bending the elbows a lot', 'Going too heavy and jerking'] },
  { id: 'overhead-triceps-ext', name: 'Overhead Cable Triceps Extension (Rope)', type: 'isolation', equipment: 'cable', increment: 10,
    muscles: ['triceps'], illus: 'overhead-triceps-ext',
    cues: ['Face away from the stack, rope behind your head', 'Staggered stance, slight forward lean', 'Elbows point forward and stay put', 'Extend until arms are straight, then stretch deep'],
    mistakes: ['Elbows flaring out wide', 'Moving the upper arm instead of the forearm', 'Cutting the deep stretch short'] },
  { id: 'incline-db-curl', name: 'Incline DB Curl / Hammer Curl', type: 'isolation', equipment: 'dumbbell', increment: 5, perSide: true,
    muscles: ['biceps'], illus: 'incline-db-curl',
    cues: ['Bench at ~45–60°, arms hanging straight down', 'Keep the upper arm still behind your body', 'Curl up without letting the elbows swing forward', 'Lower to a full stretch every rep'],
    mistakes: ['Shoulders rolling forward', 'Elbows drifting forward to cheat', 'Partial reps at the bottom'] },

  // ---- Lower B
  { id: 'hack-squat', name: 'Hack Squat', type: 'compound', equipment: 'machine', increment: 20,
    muscles: ['quads', 'glutes'], illus: 'hack-squat',
    cues: ['Back and hips flat on the pad, shoulders under the pads', 'Feet shoulder-width, mid-platform', 'Sink deep — hips below knees if you can', 'Drive up through the whole foot'],
    mistakes: ['Heels lifting', 'Knees caving in', 'Locking out hard at the top'] },
  { id: 'hip-thrust', name: 'Barbell Hip Thrust', type: 'compound', equipment: 'barbell', increment: 10,
    muscles: ['glutes', 'hamstrings'], illus: 'hip-thrust',
    cues: ['Upper back on the bench edge, bar over the hip crease (use a pad)', 'Feet flat, shins vertical at the top', 'Tuck the chin and drive the hips up', 'Squeeze the glutes hard at lockout; ribs down'],
    mistakes: ['Over-arching the lower back at the top', 'Feet too far out (hamstrings take over)', 'Pushing through the toes'] },
  { id: 'bulgarian-split-squat', name: 'Bulgarian Split Squat', type: 'compound', equipment: 'dumbbell', increment: 5, perSide: true,
    muscles: ['quads', 'glutes'], illus: 'bulgarian-split-squat',
    cues: ['Rear foot laces-down on the bench', 'Front foot far enough out that the heel stays down', 'Drop straight down until the back knee nearly touches', 'Drive up through the front heel'],
    mistakes: ['Front heel lifting', 'Pushing off the back leg', 'Wobbling knee — slow down'] },
  { id: 'lying-leg-curl', name: 'Lying Leg Curl', type: 'isolation', equipment: 'machine', increment: 10,
    muscles: ['hamstrings'], illus: 'lying-leg-curl',
    cues: ['Knees just off the edge of the pad', 'Hips pressed into the bench', 'Curl heels toward your glutes and squeeze', 'Lower slowly to almost straight'],
    mistakes: ['Hips lifting off the pad', 'Using momentum', 'Not reaching full extension'] },
  { id: 'hanging-knee-raise', name: 'Hanging Knee Raise', type: 'isolation', equipment: 'bodyweight', increment: 0,
    muscles: ['abs'], illus: 'hanging-knee-raise',
    cues: ['Dead hang, shoulders engaged', 'Curl the pelvis up — knees toward the chest', 'Pause at the top', 'Lower slowly without swinging'],
    mistakes: ['Swinging for momentum', 'Only lifting the thighs (no pelvic curl)', 'Dropping fast'] },

  // ---- Alternates (swap-ins). `range` is the default rep range when used outside the plan.
  { id: 'seated-leg-curl', name: 'Seated Leg Curl', type: 'isolation', equipment: 'machine', increment: 15, range: [10, 15],
    muscles: ['hamstrings'], illus: 'seated-leg-curl',
    cues: ['Knees lined up with the machine pivot, thigh pad locked down', 'Lean your torso slightly forward for a bigger hamstring stretch', 'Curl the heels down and back as far as you can; squeeze', 'Let the legs rise slowly to almost straight'],
    mistakes: ['Hips sliding forward off the seat', 'Swinging the weight with momentum', 'Stopping short of the full curl'] },
  { id: 'ab-crunch-machine', name: 'Ab Crunch Machine', type: 'isolation', equipment: 'machine', increment: 15, range: [12, 15],
    muscles: ['abs'], illus: 'ab-crunch-machine',
    cues: ['Seat set so the pads sit on your upper chest/shoulders', 'Exhale and curl your ribs toward your hips', 'Pause and squeeze at the bottom', 'Return slowly; keep tension at the top'],
    mistakes: ['Pulling with the arms', 'Pushing with the legs/hips', 'Letting the stack crash between reps'] },
];

const it = (exId, sets, repMin, repMax) => ({ exId, sets, repMin, repMax });

// weekday: 0=Sun … 6=Sat
export const ROUTINE = [
  { id: 'upperA', name: 'Upper A', weekday: 1, items: [
    it('incline-bench', 3, 6, 10), it('lat-pulldown', 3, 8, 12), it('db-shoulder-press', 3, 8, 12),
    it('seated-cable-row', 3, 8, 12), it('db-lateral-raise', 3, 12, 20), it('triceps-pushdown', 3, 10, 15), it('db-curl', 3, 10, 15),
  ] },
  { id: 'lowerA', name: 'Lower A', weekday: 2, items: [
    it('back-squat', 3, 6, 10), it('rdl', 3, 8, 10), it('leg-press', 3, 10, 15),
    it('leg-extension', 2, 12, 15), it('calf-raise', 4, 10, 15), it('cable-crunch', 3, 12, 15),
  ] },
  { id: 'upperB', name: 'Upper B', weekday: 4, items: [
    it('bench-press', 3, 6, 10), it('machine-row', 3, 8, 12), it('lat-pulldown-neutral', 3, 8, 12),
    it('pec-fly', 3, 12, 15), it('rear-delt-fly', 3, 15, 20), it('overhead-triceps-ext', 3, 10, 15), it('incline-db-curl', 3, 10, 15),
  ] },
  { id: 'lowerB', name: 'Lower B', weekday: 5, items: [
    it('hack-squat', 3, 8, 12), it('hip-thrust', 3, 8, 12), it('bulgarian-split-squat', 2, 8, 12),
    it('lying-leg-curl', 3, 10, 15), it('calf-raise', 4, 10, 15), it('hanging-knee-raise', 3, 10, 15),
  ] },
];

const s = (w, r, warmup = false) => ({ w, r, warmup, done: true });
export const HISTORY = [
  { id: 'seed-2026-12-17', date: '2026-12-17', dayId: 'upperB', entries: [
    { exId: 'bench-press', sets: [s(45, 12, true), s(65, 10, true), s(85, 8), s(85, 8), s(85, 10)] },
    { exId: 'pec-fly', sets: [s(100, 10), s(100, 12), s(115, 12)] },
    { exId: 'machine-row', sets: [s(100, 10), s(115, 10), s(115, 9)] },
    { exId: 'lat-pulldown-neutral', sets: [s(85, 10), s(100, 10), s(100, 8)] },
    { exId: 'incline-db-curl', sets: [s(25, 8), s(25, 8), s(25, 6)] },
    { exId: 'overhead-triceps-ext', sets: [s(17.5, 10), s(27.5, 8), s(27.5, 6)] },
  ] },
  // Lower A done on a Friday, with RDL → seated leg curl and cable crunch → ab crunch machine.
  // `next` = the target you set for next time; `sub` = the plan exercise it replaced (today only).
  { id: 'seed-2026-12-18', date: '2026-12-18', dayId: 'lowerA', entries: [
    { exId: 'back-squat', sets: [s(95, 10), s(115, 10), s(115, 12)], next: { w: 135, rMin: 6, rMax: 10, note: 'Next session: 135 lb, aim for 6–10 reps.' } },
    { exId: 'seated-leg-curl', sub: 'rdl', sets: [s(85, 15), s(100, 10), s(100, 8)], next: { w: 100, rMin: 10, rMax: 15, note: '100 lb, aim for 10+ reps on every set.' } },
    { exId: 'leg-press', sets: [s(70, 15), s(100, 10), s(115, 15), s(130, 15)], next: { w: 150, rMin: 10, rMax: 15, note: '150 lb, aim for 10–15 reps.' } },
    { exId: 'leg-extension', sets: [s(85, 10), s(85, 10), s(85, 10)] },
    { exId: 'calf-raise', sets: [s(130, 15), s(150, 15), s(170, 12)], next: { w: 170, rMin: 12, rMax: 15, note: '170 lb for all 4 sets, aim for 12–15 reps.' } },
    { exId: 'ab-crunch-machine', sub: 'cable-crunch', sets: [s(70, 20), s(100, 10), s(100, 10)], next: { w: 100, rMin: 12, rMax: 15, note: '100 lb, aim for 12–15 reps.' } },
  ] },
];

export const DEFAULT_SETTINGS = {
  restCompound: 150, restIsolation: 75, restWarmup: 60,
  sound: true, vibrate: true, wakeLock: true,
  nutrition: { cal: 3000, p: 170, c: 375, f: 90 },
  gainTarget: [0.5, 1], autoCal: true,
};
