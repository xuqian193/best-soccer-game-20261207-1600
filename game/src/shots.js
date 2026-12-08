// Screenshot staging behind ?shot=title|play|goal|end.
// Each scene sets the real world state directly (score, clock, positions) and
// returns the screen to draw over it, so the frame is exactly what the game
// shows in that moment. The four scenes tell one match in order:
//   title screen at kick-off 00:00 → a charged shot at 0–0, 12:31
//   → K. Fox scores at 12:47 to make it 1–0 (13')
//   → full time 3–2 at 90:00, K. Fox hat-trick 13'/58'/84', R. Tide 42'/71'.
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
  world.ticker = 'KICK-OFF 00:00 · FOX 0–0 SHK · 5-A-SIDE · 90 MINUTES IN TWO · 3 DIFFICULTIES';
  return { screen: SCREEN_TITLE };
}

/**
 * The shot frame, one minute before the opener: the Fox forward carries it
 * into the middle of the pitch at 12:31, 0–0, the shot already nine-tenths
 * charged, his stamina down to 32 (amber), two Sharks pressing him from the
 * front — the instant before the 13' goal. Everything that matters sits in
 * the central third, so it still reads in a 250 px cell.
 */
function stagePlay(world) {
  world.reset();
  world.phase = PHASE_PLAY;
  world.phaseTime = 0;
  world.clockSeconds = clockSecondsFor(12, 31);
  world.time = 10;

  // Foxes: keeper home, a defender and the midfielder breaking forward, the
  // runner (3) already moving toward the box.
  placeByNumber(world, 'FOX', 1, 140, PITCH_CENTRE.y);
  placeByNumber(world, 'FOX', 2, 430, 230);
  placeByNumber(world, 'FOX', 3, 880, 300);
  placeByNumber(world, 'FOX', 4, 520, 480);
  const carrier = placeByNumber(world, 'FOX', 5, 640, PITCH_CENTRE.y);
  carrier.facing = 0;
  // A long shift already spent: stamina 32, amber, one sprint from winded.
  carrier.stamina = 32;

  // Sharks: keeper half a step off his line, two men pressing the carrier
  // from the front, one tracking the runner, one holding midfield.
  placeByNumber(world, 'SHK', 1, 1120, PITCH_CENTRE.y);
  placeByNumber(world, 'SHK', 2, 706, 312);
  placeByNumber(world, 'SHK', 3, 706, 408);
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

  // The move, drawn on the pitch: one yellow run arrow only — the runner
  // breaking toward the box. No white pass lane: the pass is not the story
  // here, the shot is.
  world.runArrows = [
    { x: 790, y: 340, tx: 872, ty: 306, until: 30 },
  ];
  world.passTarget = null;
  world.passArrow = null;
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
 * The goal frame: the ball is in the net, the keeper is down, the scorer
 * celebrates. Scorer and keeper stand below the GOAL! band, so the band
 * never covers them, and the ball sits in the lower half of the net, clear
 * of the band too.
 */
function stageGoal(world, fx) {
  world.reset();
  world.phase = PHASE_GOAL;
  world.phaseTime = 0.6;
  world.clockSeconds = clockSecondsFor(12, 47);
  world.time = 10;
  world.score = { FOX: 1, SHK: 0 };
  world.scorers = [{ minute: 13, name: 'K. Fox', team: 'FOX' }];
  world.goalBanner = { scorer: 'K. Fox', team: 'FOX', minute: 13, until: 30 };
  // The banner says GOAL! — the commentary says who and how, not the same
  // words twice.
  world.commentary = "13' K. Fox finishes the cut-back — low into the far corner.";

  // The ball, in the right-hand net's lower half: inside the net, off the
  // net's back line, below the banner band.
  world.ball.x = 1188;
  world.ball.y = 390;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';

  // The scorer, arms out, and the beaten keeper on the ground — both below
  // the banner band (y235–352), both clear of the goalmouth.
  const scorer = placeByNumber(world, 'FOX', 5, 980, 500);
  scorer.celebrating = 3;
  scorer.facing = 0;
  placeByNumber(world, 'FOX', 4, 880, 470);
  placeByNumber(world, 'FOX', 2, 740, 480);
  const keeper = placeByNumber(world, 'SHK', 1, 1120, 500);
  keeper.diving = true;
  keeper.diveDir = 1;
  keeper.diveTimer = 0.4;
  placeByNumber(world, 'SHK', 2, 1020, 480);
  placeByNumber(world, 'SHK', 3, 1050, 550);
  // The fifth Shark jogs back through midfield — below the band, not dimmed
  // under it like his kickoff spot was.
  placeByNumber(world, 'SHK', 5, 560, 500);

  // One more Fox shot than a minute ago: this goal was shot number six.
  world.stats = {
    shots: { FOX: 6, SHK: 3 },
    saves: { FOX: 1, SHK: 1 },
    possession: { FOX: 58, SHK: 42 },
  };
  world.ticker = "13' K. FOX SCORES · FOX 1–0 SHK · SHOTS 6–3 · SAVES 1–1";

  if (fx) {
    fx.goalBurst(10, world.ball.x, world.ball.y);
    fx.crowdCheer(10, 3.2);
  }
  return { screen: SCREEN_GOAL };
}

/**
 * The full-time frame: 3–2, K. Fox hat-trick, the scorers board and the
 * match stats. The teams stand in two columns pulled in off the goal lines,
 * winners celebrating, losers slumped, and the ball sits at the man of the
 * match's feet.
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
  // pulled in off the goal lines, so the middle is not a parade at the edges.
  world.attackLeft = 'FOX';
  world.kickoff('SHK');
  const foxCol = world.players.filter((p) => p.team === 'FOX');
  const shkCol = world.players.filter((p) => p.team === 'SHK');
  foxCol.forEach((p, i) => {
    p.x = 220 + (i % 2) * 40;
    p.y = 250 + i * 68;
    p.celebrating = 3;
    p.facing = 0;
  });
  shkCol.forEach((p, i) => {
    p.x = 1020 + (i % 2) * 40;
    p.y = 250 + i * 68;
    p.slumped = true;
    p.facing = Math.PI;
  });
  // The ball at the man of the match's feet: K. Fox is the fifth Fox, at
  // (220, 522) — the ball sits just down and right of his boots.
  world.ball.x = 248;
  world.ball.y = 552;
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
