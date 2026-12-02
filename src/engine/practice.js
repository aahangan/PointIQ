// Practice planner: turn "which rotation and phase moves match win probability most" into a
// timed practice plan with drills, coaching cues and a measurable success target.

const SO_DRILLS = [
  { name: 'Serve-receive wash', how: 'Three passers vs live servers from both sides. Offense must side out in {rot}; score 1 point per first-ball kill, lose 1 per shank.', cue: 'Platform angle to target, setter footwork first.' },
  { name: 'First-ball kill', how: 'Coach serves or tosses tough serves to the {rot} receive pattern; setter runs the full menu. Count kills on the first swing.', cue: 'Hitters ready on the pass, not the set.' },
  { name: 'Out-of-system side-out', how: 'Bad-pass entry (coach tosses a 1-pass) into {rot}; hitters must score off a high ball or tip to open space.', cue: 'High, hittable ball; no forcing the quick.' },
];
const BP_DRILLS = [
  { name: 'Zone serving + transition', how: 'Servers in {rot} serve to called zones; the defense then plays the live side-out attempt and transitions to a kill.', cue: 'Serve the seam, then block-defense read.' },
  { name: 'Block and dig the go-to hitter', how: 'Opponent simulation: coach feeds sets to their primary attacker; front row in {rot} closes the block, back row digs line/angle.', cue: 'Close the seam; dig to target, not just up.' },
  { name: 'Serve-and-score wave', how: 'Six-on-six in {rot} starting with our serve. A wave counts only when we win the rally. First to 5 waves.', cue: 'Serve tough without errors in a row.' },
];

const rotName = (r) => `R${r + 1}`;

// priorities: [{ so, bp }] gain in match-win probability from +3 pts in each rotation (Match sim).
// profile: current { so[6], bp[6] }. minutes: practice length. focus: how many blocks to plan.
export function buildPracticePlan({ priorities, profile, minutes = 120, focus = 4, warmup = 15, scrimmage = 20 }) {
  const items = [];
  priorities.forEach((p, r) => {
    items.push({ rot: r, phase: 'SO', value: p.so, rate: profile.so[r] });
    items.push({ rot: r, phase: 'BP', value: p.bp, rate: profile.bp[r] });
  });
  items.sort((a, b) => b.value - a.value);
  const picks = items.slice(0, Math.max(1, focus));
  const available = Math.max(10 * picks.length, minutes - warmup - scrimmage);
  const total = picks.reduce((s, x) => s + Math.max(x.value, 1e-6), 0);
  // proportional to value, at least 10 minutes each, rounded to 5 minutes
  let blocks = picks.map((x) => ({ ...x, minutes: Math.max(10, Math.round((available * Math.max(x.value, 1e-6) / total) / 5) * 5) }));
  let over = blocks.reduce((s, b) => s + b.minutes, 0) - available;
  for (let i = blocks.length - 1; over > 0 && i >= 0; i--) { const cut = Math.min(over, blocks[i].minutes - 10); blocks[i].minutes -= cut; over -= cut; }
  const used = { SO: 0, BP: 0 };
  blocks = blocks.map((b) => {
    const lib = b.phase === 'SO' ? SO_DRILLS : BP_DRILLS;
    const drill = lib[used[b.phase]++ % lib.length];
    const target = Math.min(0.95, b.rate + 0.05);
    const reps = 10;
    return {
      ...b, title: `${rotName(b.rot)} ${b.phase === 'SO' ? 'side-out' : 'point-scoring'}`,
      drill: drill.name, how: drill.how.replace('{rot}', rotName(b.rot)), cue: drill.cue,
      goal: `${Math.round(target * reps)} of ${reps} ${b.phase === 'SO' ? 'side-outs' : 'rallies won on our serve'} (currently ~${Math.round(b.rate * 100)}%)`,
    };
  });
  const plan = [
    { kind: 'fixed', title: 'Warm-up and ball control', minutes: warmup, how: 'Dynamic warm-up, pepper, serve-receive reps.' },
    ...blocks.map((b) => ({ kind: 'focus', ...b })),
    { kind: 'fixed', title: 'Game-like scrimmage', minutes: scrimmage, how: `Start the scrimmage in ${rotName(blocks[0]?.rot ?? 0)} so the top priority gets live reps under score pressure.` },
  ];
  return { plan, minutes: plan.reduce((s, b) => s + b.minutes, 0), expectedGain: blocks.reduce((s, b) => s + b.value, 0) };
}
