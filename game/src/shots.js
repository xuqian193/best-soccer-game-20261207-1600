// Screenshot staging behind ?shot=start|play|goal|end.
// Each scene sets the real world state directly (score, clock, positions) and
// returns the screen to draw over it, so the frame is exactly what the game
// shows in that moment. The four scenes tell one match in order:
//   0–0 at 02:37 → an attack builds at 0–0 → a goal makes it 1–0 at 12:47
//   → full time 2–1 at 90:00, scorers 13' K. Fox, 42' R. Tide, 79' K. Fox.
// &seed=N re-seeds the world; the staging itself is deterministic.
import { PITCH_CENTRE } from './config.js';
import { PHASE_FULLTIME, PHASE_GOAL, PHASE_PLAY } from './world.js';
import { SCREEN_FULLTIME, SCREEN_GOAL, SCREEN_PLAY } from './render.js';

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

/** The kickoff frame: both teams in formation, the ball big at the centre. */
function stageStart(world) {
  world.reset();
  world.phase = PHASE_PLAY;
  world.phaseTime = 0;
  world.clockSeconds = clockSecondsFor(2, 37);
  world.time = 10;
  // The cover: the kickoff title and a big countdown 3 over the play screen —
  // never the full title screen, so the scoreboard stays visible. The teams
  // stand in tight, so the centre circle and the ball stay in view, and the
  // taker stands clear of the ball instead of under it.
  world.coverTitle = true;
  for (const player of world.players) {
    player.x = PITCH_CENTRE.x + (player.x - PITCH_CENTRE.x) * 0.6;
    player.y = PITCH_CENTRE.y + (player.y - PITCH_CENTRE.y) * 0.6;
  }
  const taker = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  taker.x = PITCH_CENTRE.x + 30;
  taker.y = PITCH_CENTRE.y;
  const mate = world.players.find((p) => p.team === 'FOX' && p.role === 'MF');
  mate.x = PITCH_CENTRE.x + 34;
  mate.y = PITCH_CENTRE.y + 34;
  world.controlled = taker;
  return { screen: SCREEN_PLAY };
}

/** The attack frame: the Fox forward carries it to the edge of the box. */
function stagePlay(world) {
  world.reset();
  world.phase = PHASE_PLAY;
  world.phaseTime = 0;
  world.clockSeconds = clockSecondsFor(6, 12);
  world.time = 10;

  // Foxes: keeper home, a defender and the midfielder breaking forward.
  placeByNumber(world, 'FOX', 1, 140, PITCH_CENTRE.y);
  placeByNumber(world, 'FOX', 2, 430, 230);
  const runnerBack = placeByNumber(world, 'FOX', 3, 700, 520);
  const runnerMid = placeByNumber(world, 'FOX', 4, 880, 250);
  const carrier = placeByNumber(world, 'FOX', 5, 1010, PITCH_CENTRE.y);
  carrier.facing = 0;

  // Sharks: keeper on his line, two men pressing the carrier.
  placeByNumber(world, 'SHK', 1, 1150, PITCH_CENTRE.y);
  placeByNumber(world, 'SHK', 2, 958, 318);
  placeByNumber(world, 'SHK', 3, 966, 404);
  placeByNumber(world, 'SHK', 4, 820, 300);
  placeByNumber(world, 'SHK', 5, 640, 430);

  // The ball, moving with a trail, at the carrier's feet.
  world.ball.x = 1028;
  world.ball.y = PITCH_CENTRE.y + 2;
  world.ball.z = 0;
  world.ball.vx = 280;
  world.ball.vy = -36;
  world.ball.lastTouch = 'FOX';
  world.ball.trail = [
    { x: 1020, y: 361 }, { x: 1008, y: 363 }, { x: 994, y: 365 },
    { x: 978, y: 367 }, { x: 960, y: 369 },
  ];

  // The move, drawn on the pitch: one short off-ball run, a pass target lit
  // up, and a shot already two-thirds charged. The pass lane ends on the
  // receiver himself, and the run arrow is capped at 120 px, so the arrows
  // never tangle into a knot over the play.
  world.runArrows = [
    { x: 880, y: 250, tx: 998, ty: 227, until: 30 },
  ];
  world.passTarget = { player: runnerMid, until: 30 };
  world.passArrow = { x: 1010, y: 360, tx: 880, ty: 250, until: 30 };
  world.chargePower = 0.66;
  world.controlled = carrier;
  return { screen: SCREEN_PLAY };
}

/** The goal frame: the ball is in the net, the keeper is down, the scorer celebrates. */
function stageGoal(world, fx) {
  world.reset();
  world.phase = PHASE_GOAL;
  world.phaseTime = 0.6;
  world.clockSeconds = clockSecondsFor(12, 47);
  world.time = 10;
  world.score = { FOX: 1, SHK: 0 };
  world.scorers = [{ minute: 13, name: 'K. Fox', team: 'FOX' }];
  world.goalBanner = { scorer: 'K. Fox', team: 'FOX', minute: 13, until: 30 };
  world.commentary = "13' GOAL! K. Fox finishes the cut-back!";

  // The ball, already in the right-hand net — inside it, not past the net's
  // back line: at x 1192 its right edge stops just short of the net.
  world.ball.x = 1192;
  world.ball.y = PITCH_CENTRE.y - 18;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';

  // The scorer, arms out, and the beaten keeper on the ground.
  const scorer = placeByNumber(world, 'FOX', 5, 1000, 390);
  scorer.celebrating = 3;
  scorer.facing = 0;
  placeByNumber(world, 'FOX', 4, 900, 300);
  placeByNumber(world, 'FOX', 2, 760, 470);
  const keeper = placeByNumber(world, 'SHK', 1, 1140, 410);
  keeper.diving = true;
  keeper.diveDir = 1;
  keeper.diveTimer = 0.4;
  placeByNumber(world, 'SHK', 2, 1080, 300);
  placeByNumber(world, 'SHK', 3, 1090, 470);

  if (fx) {
    fx.goalBurst(10, world.ball.x, world.ball.y);
    fx.crowdCheer(10, 3.2);
  }
  return { screen: SCREEN_GOAL };
}

/** The full-time frame: 2–1, the scorers board and the match stats. */
function stageEnd(world) {
  world.reset();
  world.phase = PHASE_FULLTIME;
  world.phaseTime = 0;
  world.clockSeconds = clockSecondsFor(90, 0);
  world.half = 2;
  world.time = 10;
  world.score = { FOX: 2, SHK: 1 };
  world.scorers = [
    { minute: 13, name: 'K. Fox', team: 'FOX' },
    { minute: 42, name: 'R. Tide', team: 'SHK' },
    { minute: 79, name: 'K. Fox', team: 'FOX' },
  ];
  world.stats = {
    shots: { FOX: 11, SHK: 8 },
    saves: { FOX: 4, SHK: 5 },
    possession: { FOX: 68, SHK: 32 }, // shares of the match: they must add to 100
  };
  world.commentary = "79' GOAL! K. Fox smashes it home!";
  // Second half: the ends have changed, so re-lay the kickoff — the Fox
  // keeper now guards the right goal — then line the teams up in two columns
  // at the sides, winners celebrating, losers slumped, the middle left clear
  // for the story.
  world.attackLeft = 'FOX';
  world.kickoff('SHK');
  const foxCol = world.players.filter((p) => p.team === 'FOX');
  const shkCol = world.players.filter((p) => p.team === 'SHK');
  foxCol.forEach((p, i) => {
    p.x = 120;
    p.y = 250 + i * 68;
    p.celebrating = 3;
    p.facing = 0;
  });
  shkCol.forEach((p, i) => {
    p.x = 1160;
    p.y = 250 + i * 68;
    p.slumped = true;
    p.facing = Math.PI;
  });
  // The ball sits out of the story, bottom left — inside the pitch, not in
  // the stands.
  world.ball.x = 180;
  world.ball.y = 600;
  world.ball.vx = 0;
  world.ball.vy = 0;
  return { screen: SCREEN_FULLTIME };
}

/**
 * Set `world` to the named scene (start, play, goal or end; any other name is
 * start) and return the screen to draw over it. `fx` is the particles object,
 * used only by the goal scene for confetti and the crowd wave.
 */
export function stageShot(name, world, fx) {
  if (name === 'play') return stagePlay(world);
  if (name === 'goal') return stageGoal(world, fx);
  if (name === 'end') return stageEnd(world);
  return stageStart(world);
}
