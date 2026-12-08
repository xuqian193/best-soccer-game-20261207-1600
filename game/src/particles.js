// Celebration effects: confetti, the crowd wave and the screen shake.
// The particles know nothing about the match; the main loop feeds them events
// (a goal, a post hit) and the renderer asks them what to draw each frame.

const CONFETTI_COLOURS = ['#f5c518', '#e8491d', '#22d3ee', '#ffffff', '#a3e635', '#f472b6'];

export function createParticles(random) {
  const state = {
    confetti: [],
    shake: 0, // remaining shake strength, decays every frame
    crowdJump: 0, // 0..1, how high the crowd is bouncing right now
    crowdWave: 0, // the wave's phase as it travels around the stands
    crowdExcitedUntil: 0,
  };

  /** crowdCheer: the stands erupt — a wave runs around the ground and the crowd jumps. */
  function crowdCheer(now, seconds = 3) {
    state.crowdExcitedUntil = now + seconds;
    state.crowdJump = 1;
    state.shake = Math.max(state.shake, 7);
  }

  function burst(x, y, count, colours = CONFETTI_COLOURS) {
    for (let i = 0; i < count; i += 1) {
      const angle = random.next() * Math.PI * 2;
      const speed = random.range(60, 340);
      state.confetti.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 140,
        life: random.range(1.2, 2.4),
        age: 0,
        colour: random.pick(colours),
        size: random.range(4, 9),
        spin: random.range(-6, 6),
        rot: random.next() * Math.PI,
      });
    }
  }

  /** A goal's confetti: bursts from both goals and the centre of the pitch.
   * `scale` multiplies the piece count — the staged goal frame doubles it
   * so the celebration reads in a 250 px cell; live goals keep scale 1. */
  function goalBurst(now, goalX, goalY, scale = 1) {
    burst(goalX, goalY, Math.round(90 * scale));
    burst(640, 200, Math.round(50 * scale));
    burst(goalX, goalY - 120, Math.round(40 * scale));
    crowdCheer(now, 3.2);
  }

  function update(dt, now) {
    state.shake = Math.max(0, state.shake - dt * 16);
    const excited = now < state.crowdExcitedUntil;
    state.crowdJump += ((excited ? 1 : 0) - state.crowdJump) * Math.min(1, dt * 3);
    if (excited) state.crowdWave += dt * 5;
    for (const piece of state.confetti) {
      piece.age += dt;
      piece.vy += 300 * dt;
      piece.vx *= Math.exp(-0.6 * dt);
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.rot += piece.spin * dt;
    }
    state.confetti = state.confetti.filter((p) => p.age < p.life && p.y < 760);
  }

  /** The shake offset for this frame: a small random jolt, scaled by strength. */
  function shakeOffset() {
    if (state.shake <= 0.2) return { x: 0, y: 0 };
    return {
      x: (random.next() - 0.5) * state.shake,
      y: (random.next() - 0.5) * state.shake,
    };
  }

  /** How high a crowd dot at stand position `t` (0..1 around the ground) jumps. */
  function crowdLift(t) {
    if (state.crowdJump < 0.05) return 0;
    const wave = Math.sin(t * Math.PI * 6 - state.crowdWave);
    return Math.max(0, wave) * 9 * state.crowdJump;
  }

  return {
    state,
    crowdCheer,
    burst,
    goalBurst,
    update,
    shakeOffset,
    crowdLift,
  };
}
