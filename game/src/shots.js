// Screenshot staging behind ?shot=title|play|goal|end.
// Each scene sets the real world state directly (score, clock, positions) and
// returns the screen to draw over it, so the frame is exactly what the game
// shows in that moment. The four scenes tell one match in order:
//   title screen at kick-off 00:00 → Foxes lead 1–0 at 35' after K. Fox's
//   13' opener, pressing for a second → K. Fox completes his hat-trick at
//   84' to win it 3–2 → full time 3–2 at 90:00, K. Fox hat-trick 13'/58'/84',
//   R. Tide 42'/71'.
// &seed=N re-seeds the world; the staging itself is deterministic.
import { PITCH_CENTRE } from './config.js';
import { shotQuality } from './ai.js';
import { PHASE_FULLTIME, PHASE_GOAL, PHASE_PLAY, PHASE_TITLE } from './world.js';
import { SCREEN_FULLTIME, SCREEN_GOAL, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

/** Real seconds of play that show as `minutes:seconds` on the match clock. */
function clockSecondsFor(minutes, seconds) {
  return ((minutes + seconds / 60) * 120) / 90;
}

function placeByNumber(world, team, number, x, y) {
  const player = world.players.find((p) => p.team === team && p.number === number);
  if (!player) return null;
  player.x = x;
  player.y = y;
  player.vx = 0;
  player.vy = 0;
  return player;
}

/** The cover: the real title screen — name, hook, features, six control lines. */
function stageTitle(world) {
  world.reset();
  world.phase = PHASE_TITLE;
  world.ticker = "KICK-OFF 00:00 · FOX 0–0 SHK · 5-A-SIDE · TWO 45' HALVES · 3 DIFFICULTIES";
  return { screen: SCREEN_TITLE };
}

/**
 * The shot frame, at 35' with the Foxes 1–0 up: K. Fox opened the scoring
 * at 13' and the Foxes are pressing for a second before the Sharks level at
 * 42'. The carrier holds the ball in the middle of the pitch, nine-tenths
 * charged, his stamina down to 32 (amber), two Sharks pressing him from
 * either side — the pass is on to the runner wide right, the shot is on
 * straight ahead. Everything that matters sits in the central third, so it
 * still reads in a 250 px cell.
 */
function stagePlay(world) {
  world.reset();
  world.phase = PHASE_PLAY;
  world.phaseTime = 0;
  world.clockSeconds = clockSecondsFor(35, 0);
  world.time = 10;
  world.score = { FOX: 1, SHK: 0 };
  world.scorers = [{ minute: 13, name: 'K. Fox', team: 'FOX' }];

  // Foxes: keeper home, a defender and the midfielder breaking forward, the
  // runner (3) already wide on the right, waiting for the pass.
  placeByNumber(world, 'FOX', 1, 140, PITCH_CENTRE.y);
  placeByNumber(world, 'FOX', 2, 430, 230);
  const target = placeByNumber(world, 'FOX', 3, 950, 300);
  placeByNumber(world, 'FOX', 4, 520, 480);
  const carrier = placeByNumber(world, 'FOX', 5, 640, PITCH_CENTRE.y);
  carrier.facing = 0;
  // A long shift already spent: stamina 32, amber, one sprint from winded.
  carrier.stamina = 32;

  // Sharks: keeper on his line, two men pressing the carrier from either
  // side — both inside 90 px of the ball — one tracking the runner, one
  // holding midfield.
  placeByNumber(world, 'SHK', 1, 1154, PITCH_CENTRE.y);
  placeByNumber(world, 'SHK', 2, 600, 330);
  placeByNumber(world, 'SHK', 3, 730, 390);
  placeByNumber(world, 'SHK', 4, 860, 440);
  placeByNumber(world, 'SHK', 5, 470, 300);

  // The ball, still, 24 px in front of the carrier's boots — the shot has
  // not left his feet yet. No trail: nothing has been kicked.
  world.ball.x = 664;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.trail = [];
  world.ball.lastTouch = 'FOX';
  world.ball.lastTouchPlayer = carrier;

  // The move, drawn on the pitch: a white pass lane from the carrier to the
  // runner wide right (with a PASS pill on it, and the runner ringed), and
  // one yellow run arrow showing the runner breaking toward the box. The
  // pass is the story here as much as the shot: two options, one frame.
  // The run arrow stops short of the receiver's ring (905, not 944), so
  // its 16 px head shows clear of the circle instead of hiding behind it.
  world.runArrows = [
    { x: 820, y: 300, tx: 905, ty: 300, until: 30 },
  ];
  world.passTarget = { player: target, until: 30 };
  world.passArrow = { x: 664, y: PITCH_CENTRE.y, tx: 950, ty: 300, until: 30 };
  // Nine-tenths charged: the power bar is burning in its red segment.
  world.chargePower = 0.9;
  world.controlled = carrier;

  // The match so far, in numbers: five Fox shots to three, one save each,
  // Foxes with the ball. The SHOT figure is computed from this exact spot,
  // so the ticker and the SHOT pill on the power bar always agree.
  world.stats = {
    shots: { FOX: 5, SHK: 3 },
    saves: { FOX: 1, SHK: 1 },
    possession: { FOX: 58, SHK: 42 }, // shares of the match: they must add to 100
  };
  world.ticker = `SHOTS 5–3 · SAVES 1–1 · POSSESSION 58–42 · SHOT ${shotQuality(world, carrier)}%`;
  return { screen: SCREEN_PLAY };
}

/**
 * The goal frame: the winner at 84' — K. Fox completes his hat-trick, low
 * into the far corner, and the Foxes lead 3–2. The ball is in the net, the
 * keeper is down on his line, the scorer celebrates. The scorers board is
 * the full-time board, so this frame and the full-time frame agree goal for
 * goal. Scorer and keeper stand below the GOAL! band, so the band never
 * covers them, and the ball sits in the net, clear of the band too.
 *
 * Note on the minute: the UI-learning note's §(d) D3 says 79', but the
 * full-time board this frame must match has no 79' goal — the goals are
 * 13'/42'/58'/71'/84', and 84' is the hat-trick winner. 79' would
 * contradict the final scorers list, so this frame is 84'.
 */
function stageGoal(world, fx) {
  world.reset();
  world.phase = PHASE_GOAL;
  world.phaseTime = 0.6;
  world.clockSeconds = clockSecondsFor(84, 0);
  world.half = 2; // 84' is second half: without this the clock clamps to 45:00
  world.time = 10;
  world.score = { FOX: 3, SHK: 2 };
  world.scorers = [
    { minute: 13, name: 'K. Fox', team: 'FOX' },
    { minute: 42, name: 'R. Tide', team: 'SHK' },
    { minute: 58, name: 'K. Fox', team: 'FOX' },
    { minute: 71, name: 'R. Tide', team: 'SHK' },
    { minute: 84, name: 'K. Fox', team: 'FOX' },
  ];
  world.goalBanner = { scorer: 'K. Fox', team: 'FOX', minute: 84, until: 30 };
  // The banner says GOAL! — the commentary says who and how, not the same
  // words twice.
  world.commentary = "84' K. Fox completes his hat-trick — the winner, low into the far corner.";

  // The ball, in the right-hand net: inside the goalmouth, off the net's
  // back line (1206) and off the right post (1180), high in the net so it
  // reads as a white dot in the net even in a 250 px cell.
  world.ball.x = 1150;
  world.ball.y = PITCH_CENTRE.y - 18;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';

  // The scorer, arms out, 170 px from the ball, facing the goal — and the
  // beaten keeper flat out on his line. The keeper dives low, to the far
  // side from the ball (the ball is high in the net at y342; he is down at
  // y388), so the three elements — ball in the net, keeper down, scorer
  // celebrating — stay three separate shapes instead of one blob.
  const scorer = placeByNumber(world, 'FOX', 5, 981, 359);
  scorer.celebrating = 3;
  scorer.facing = 0;
  placeByNumber(world, 'FOX', 4, 880, 470);
  placeByNumber(world, 'FOX', 2, 740, 480);
  const keeper = placeByNumber(world, 'SHK', 1, 1172, 388);
  keeper.diving = true;
  keeper.diveDir = 1;
  keeper.diveTimer = 0.4;
  placeByNumber(world, 'SHK', 2, 1020, 480);
  placeByNumber(world, 'SHK', 3, 1050, 550);
  // The fifth Shark jogs back through midfield — below the band, not dimmed
  // under it like his kickoff spot was.
  placeByNumber(world, 'SHK', 5, 560, 500);

  // The match so far, in numbers — the same numbers the full-time frame
  // closes with: fourteen Fox shots to nine, five saves to six.
  world.stats = {
    shots: { FOX: 14, SHK: 9 },
    saves: { FOX: 5, SHK: 6 },
    possession: { FOX: 61, SHK: 39 },
  };
  world.ticker = "84' K. FOX HAT-TRICK · FOX 3–2 SHK · SHOTS 14–9 · SAVES 5–6";

  if (fx) {
    fx.goalBurst(10, world.ball.x, world.ball.y, 2);
    fx.crowdCheer(10, 3.2);
  }
  return { screen: SCREEN_GOAL };
}

/**
 * The full-time frame: 3–2, K. Fox hat-trick, the scorers board and the
 * match stats. The teams stand in two columns pulled in off the goal lines
 * — the Foxes converging on their man of the match in a shallow chevron,
 * the Sharks standing apart and slumped — and the ball sits centred under
 * the stat cards.
 */
function stageEnd(world) {
  world.reset();
  world.phase = PHASE_FULLTIME;
  world.phaseTime = 0;
  world.clockSeconds = clockSecondsFor(90, 0);
  world.half = 2;
  world.time = 10;
  world.score = { FOX: 3, SHK: 2 };
  world.scorers = [
    { minute: 13, name: 'K. Fox', team: 'FOX' },
    { minute: 42, name: 'R. Tide', team: 'SHK' },
    { minute: 58, name: 'K. Fox', team: 'FOX' },
    { minute: 71, name: 'R. Tide', team: 'SHK' },
    { minute: 84, name: 'K. Fox', team: 'FOX' },
  ];
  world.stats = {
    shots: { FOX: 14, SHK: 9 },
    saves: { FOX: 5, SHK: 6 },
    possession: { FOX: 61, SHK: 39 }, // shares of the match: they must add to 100
  };
  world.commentary = "84' GOAL! K. Fox completes his hat-trick!";
  world.ticker = "K. FOX 13' · 58' · 84' — HAT-TRICK · FOX 3–2 SHK · SHOTS 14–9";
  // Second half: the ends have changed, so re-lay the kickoff — the Fox
  // keeper now guards the right goal — then line the teams up in two columns
  // pulled in off the goal lines, so the middle is not a parade at the
  // edges. The Foxes drift toward the centre as the column descends, a
  // shallow chevron converging on their man of the match at the bottom;
  // the Sharks stay a straight, slumped line, standing apart.
  world.attackLeft = 'FOX';
  world.kickoff('SHK');
  const foxCol = world.players.filter((p) => p.team === 'FOX');
  const shkCol = world.players.filter((p) => p.team === 'SHK');
  foxCol.forEach((p, i) => {
    p.x = 300 + (i % 2) * 40 + i * 10;
    p.y = 250 + i * 68;
    p.celebrating = 3;
    p.facing = 0;
  });
  shkCol.forEach((p, i) => {
    p.x = 940 + (i % 2) * 40;
    p.y = 250 + i * 68;
    p.slumped = true;
    p.facing = Math.PI;
  });
  // The ball, centred under the stat cards: the old spot at the man of the
  // match's feet sat alone in the bottom-left corner once the columns moved
  // in, and the middle of the cards is taken — the strip below them, with
  // the "Press R" line skipped on staged frames, is the free spot.
  world.ball.x = 640;
  world.ball.y = 668;
  world.ball.vx = 0;
  world.ball.vy = 0;
  return { screen: SCREEN_FULLTIME };
}

/**
 * Set `world` to the named scene (title, play, goal or end; any other name is
 * title) and return the screen to draw over it. `fx` is the particles object,
 * used only by the goal scene for confetti and the crowd wave. Staged frames
 * are marked so the renderer swaps the gameplay hints for the count ticker.
 */
export function stageShot(name, world, fx) {
  let scene;
  if (name === 'play') scene = stagePlay(world);
  else if (name === 'goal') scene = stageGoal(world, fx);
  else if (name === 'end') scene = stageEnd(world);
  else scene = stageTitle(world);
  world.staged = true;
  return scene;
}
