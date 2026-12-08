// Node tests for Striker's Cup: physics, goals, stamina, the clock and the
// keeper. Run with: node --test tests/game.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRandom } from '../game/src/random.js';
import { COLOURS, GOAL, PHYSICS, PITCH_CENTRE, PLAYER_NAMES, STAMINA, STEP, TEAMS } from '../game/src/config.js';
import { bouncePosts, checkGoal, makeBall, stepBall } from '../game/src/physics.js';
import { decidePlayer, goalkeeperDive, pressTackle, shotQuality } from '../game/src/ai.js';
import {
  createWorld, drainStamina, formatClock, passToTeammate, shootBall,
  stepWorld, EVENT_FULLTIME, EVENT_GOAL, EVENT_HALFTIME,
  EVENT_SAVE, PHASE_FULLTIME, PHASE_GOAL, PHASE_HALFTIME, PHASE_PLAY,
  PHASE_TITLE,
} from '../game/src/world.js';
import { createRenderer, SCREEN_FULLTIME, SCREEN_GOAL, SCREEN_HALFTIME, SCREEN_PLAY, SCREEN_TITLE } from '../game/src/render.js';
import { createParticles } from '../game/src/particles.js';
import { stageShot } from '../game/src/shots.js';
import { createAudio, musicLoopNotes } from '../game/src/audio.js';
import { difficultySettings } from '../game/src/ai.js';

// A canvas 2D context that absorbs every call: the renderer only needs a
// surface that never throws, so the full-time and goal screens can be painted
// (and proven not to throw) in node.
function fakeContext() {
  const gradient = { addColorStop() {} };
  return new Proxy({}, {
    get(_target, key) {
      if (key === 'createLinearGradient') return () => gradient;
      if (key === 'measureText') return () => ({ width: 0 });
      return () => {};
    },
    set() { return true; },
  });
}
function fakeCanvas() {
  return { width: 0, height: 0, getContext: () => fakeContext() };
}
function renderScreen(world, screen) {
  const renderer = createRenderer(fakeCanvas());
  const fx = createParticles(createRandom(7));
  renderer.draw(world, screen, fx, 1000);
}
function drawShot(name, seed = 20261207) {
  const world = createWorld(createRandom(seed));
  const fx = createParticles(createRandom(seed + 77));
  const scene = stageShot(name, world, fx);
  renderScreen(world, scene.screen);
  return world;
}

function freshWorld(seed = 42) {
  const world = createWorld(createRandom(seed));
  world.reset();
  world.phase = PHASE_PLAY;
  return world;
}

test('a rolling ball slows down with friction', () => {
  const ball = makeBall();
  ball.vx = 500;
  const start = Math.hypot(ball.vx, ball.vy);
  for (let i = 0; i < 60; i += 1) stepBall(ball, STEP);
  const end = Math.hypot(ball.vx, ball.vy);
  assert.ok(end < start * 0.6, `ball should slow: ${start} -> ${end}`);
  assert.ok(end > 0, 'ball should still be moving after one second');
});

test('a ball crossing the right goal line inside the mouth is a Fox goal', () => {
  const ball = makeBall();
  ball.x = 1180 + PHYSICS.ballRadius + 1;
  ball.y = PITCH_CENTRE.y;
  ball.z = 0;
  // First half: the Foxes attack the right goal (attackLeft is SHK).
  assert.equal(checkGoal(ball, 'SHK'), 'FOX');
  ball.x = 100 - PHYSICS.ballRadius - 1;
  assert.equal(checkGoal(ball, 'SHK'), 'SHK');
});

test('a ball over the crossbar is not a goal', () => {
  const ball = makeBall();
  ball.x = 1180 + PHYSICS.ballRadius + 1;
  ball.y = PITCH_CENTRE.y;
  ball.z = GOAL.crossbarZ + 5;
  assert.equal(checkGoal(ball, 'SHK'), null);
});

test('a ball hitting a post bounces back', () => {
  const ball = makeBall();
  ball.x = 100 + 4; // just right of the left post, running into it
  ball.y = PITCH_CENTRE.y - GOAL.halfHeight;
  ball.vx = -300;
  ball.vy = 0;
  bouncePosts(ball);
  assert.ok(ball.vx > 0, `post should reverse the ball: vx=${ball.vx}`);
  assert.equal(ball.postHit, true);
});

test('kickoff puts the ball at the centre with ten players', () => {
  const world = freshWorld();
  assert.equal(world.players.length, 10);
  assert.equal(world.players.filter((p) => p.team === 'FOX').length, 5);
  assert.equal(world.players.filter((p) => p.team === 'SHK').length, 5);
  assert.equal(world.ball.x, PITCH_CENTRE.x);
  assert.equal(world.ball.y, PITCH_CENTRE.y);
  assert.ok(world.controlled, 'a Fox should be controlled');
  assert.equal(world.controlled.team, 'FOX');
});

test('passToTeammate sends the ball toward a teammate and lights him up', () => {
  const world = freshWorld();
  const passer = world.ballCarrier();
  assert.ok(passer, 'someone should carry the ball at kickoff');
  const receiver = passToTeammate(world, passer, 1180, PITCH_CENTRE.y);
  assert.ok(receiver, 'a pass should find a teammate');
  assert.notEqual(receiver, passer);
  const speed = Math.hypot(world.ball.vx, world.ball.vy);
  assert.ok(speed > 300, `pass should travel: speed=${speed}`);
  assert.equal(world.passTarget.player, receiver);
  assert.ok(world.passArrow, 'the pass lane should be drawn');
});

test('shootBall fires within the shot speed band and counts the shot', () => {
  const world = freshWorld();
  const shooter = world.ballCarrier();
  const speed = shootBall(world, shooter, 0.8, 1180, PITCH_CENTRE.y);
  assert.ok(speed >= PHYSICS.shotMinSpeed && speed <= PHYSICS.shotMaxSpeed,
    `shot speed ${speed} outside band`);
  assert.equal(world.stats.shots[shooter.team], 1);
  assert.ok(world.ball.vz > 0, 'a hard shot should rise');
});

test('a ball already in the net becomes a goal and starts the celebration', () => {
  const world = freshWorld();
  world.ball.x = 1180 + PHYSICS.ballRadius + 1;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  const before = world.score.FOX;
  const events = stepWorld(world, STEP, {});
  assert.equal(world.phase, PHASE_GOAL);
  assert.equal(world.score.FOX, before + 1);
  assert.equal(world.scorers.length, 1);
  assert.ok(world.goalBanner, 'a goal banner should be set');
});

test('sprinting drains stamina and exhaustion blocks the next sprint', () => {
  const player = { stamina: 100, exhausted: false, sprinting: false };
  drainStamina(player, 1, true, true);
  assert.ok(player.stamina < 70, `one second of sprint should cost ~34: ${player.stamina}`);
  drainStamina(player, 2, true, true);
  assert.equal(player.stamina, 0);
  assert.equal(player.exhausted, true);
  drainStamina(player, 1, false, false);
  assert.ok(player.stamina > 0 && player.exhausted, 'resting refills but the lockout holds');
  drainStamina(player, 1, false, false);
  assert.equal(player.exhausted, false);
});

test('the clock reads 02:37 a few seconds after kickoff', () => {
  assert.equal(formatClock(3.489), '02:37');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(120), '90:00');
});

test('the match reaches half time and swaps ends', () => {
  const world = freshWorld();
  let steps = 0;
  while (world.phase !== PHASE_HALFTIME && steps < 60 * 180) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.phase, PHASE_HALFTIME);
  assert.equal(world.half, 1);
  // Play through half time: the second half attacks the other way.
  while (world.phase === PHASE_HALFTIME && steps < 60 * 240) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.half, 2);
  assert.equal(world.attackLeft, 'FOX');
  assert.equal(world.phase, PHASE_PLAY);
});

test('the clock runs out to full time', () => {
  const world = freshWorld(7);
  let steps = 0;
  while (world.phase !== PHASE_FULLTIME && steps < 60 * 300) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.phase, PHASE_FULLTIME);
  assert.ok(world.clockSeconds >= 120, `clock should reach 120s: ${world.clockSeconds}`);
  assert.equal(formatClock(world.clockSeconds), '90:00');
});

test('a fast shot at the goal makes the keeper dive', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  world.ball.x = 950;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 800;
  world.ball.vy = 0;
  world.ball.shotId = 1;
  const result = goalkeeperDive(world, keeper);
  assert.equal(result, 'dive');
  assert.equal(keeper.diving, true);
  assert.ok(keeper.saveChance >= 0.08 && keeper.saveChance <= 0.92);
});

// ---- P0: the second half, and the team that used to be 'HER' ----

test('checkGoal in the second half credits the Sharks, never HER', () => {
  const ball = makeBall();
  ball.y = PITCH_CENTRE.y;
  ball.z = 0;
  // Second half: the Foxes attack the left goal (attackLeft is FOX), so a
  // ball over the right line is a Shark goal.
  ball.x = 1180 + PHYSICS.ballRadius + 1;
  assert.equal(checkGoal(ball, 'FOX'), 'SHK');
  ball.x = 100 - PHYSICS.ballRadius - 1;
  assert.equal(checkGoal(ball, 'FOX'), 'FOX');
  // An unknown end scores for nobody.
  ball.x = 1180 + PHYSICS.ballRadius + 1;
  assert.equal(checkGoal(ball, 'HER'), null);
  assert.equal(checkGoal(ball, 'XXX'), null);
});

test('a second-half Shark goal scores, banners and renders cleanly', () => {
  const world = freshWorld();
  // Play to half time, then through it: the ends change.
  let steps = 0;
  while (world.phase !== PHASE_HALFTIME && steps < 60 * 180) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.phase, PHASE_HALFTIME);
  while (world.phase === PHASE_HALFTIME && steps < 60 * 240) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.phase, PHASE_PLAY);
  assert.equal(world.attackLeft, 'FOX');
  assert.equal(world.half, 2);

  // A Shark attack down the right: the ball crosses the right line.
  const scorersBefore = world.scorers.length;
  const before = world.score.SHK;
  const shark = world.players.find((p) => p.team === 'SHK' && p.role === 'FW');
  world.ball.x = 1180 + PHYSICS.ballRadius + 1;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.z = 0;
  world.ball.vx = 300;
  world.ball.vy = 0;
  world.ball.lastTouch = 'SHK';
  world.ball.lastTouchPlayer = shark;
  const events = stepWorld(world, STEP, {});
  assert.ok(events & EVENT_GOAL, 'a goal event should fire');
  assert.equal(world.phase, PHASE_GOAL);
  assert.equal(world.score.SHK, before + 1);
  assert.ok(Number.isFinite(world.score.FOX) && Number.isFinite(world.score.SHK));
  assert.equal(world.scorers.length, scorersBefore + 1);
  const last = world.scorers[world.scorers.length - 1];
  assert.equal(last.team, 'SHK');
  assert.ok(PLAYER_NAMES.SHK.includes(last.name),
    `scorer should be a real Shark: ${last.name}`);
  assert.equal(world.goalBanner.team, 'SHK');
  assert.ok(world.commentary && world.commentary.includes("GOAL!"));
  // The banner paints without throwing — this used to TypeError on 'HER'.
  renderScreen(world, SCREEN_GOAL);
});

test('a goal at 12:47 is a 13th-minute goal', () => {
  const world = freshWorld();
  // 12:47 on the clock is 17.044 real seconds of play.
  world.clockSeconds = ((12 + 47 / 60) * 120) / 90;
  assert.equal(formatClock(world.clockSeconds), '12:47');
  const fox = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  world.ball.x = 1180 + PHYSICS.ballRadius + 1;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.lastTouchPlayer = fox;
  stepWorld(world, STEP, {});
  assert.equal(world.scorers[0].minute, 13);
  assert.equal(world.goalBanner.minute, 13);
});

test('the goal is credited to the player who actually touched it last', () => {
  const world = freshWorld();
  const mid = world.players.find((p) => p.team === 'FOX' && p.role === 'MF');
  assert.equal(mid.name, 'T. Ash');
  world.ball.x = 1180 + PHYSICS.ballRadius + 1;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.lastTouchPlayer = mid;
  stepWorld(world, STEP, {});
  assert.equal(world.scorers[0].name, 'T. Ash');
  assert.equal(world.goalBanner.scorer, 'T. Ash');
});

test('an own goal is marked (OG) on the board, the banner and the commentary', () => {
  const world = freshWorld();
  // A Shark defender turns it into the goal the Foxes attack (right, first half).
  const defender = world.players.find((p) => p.team === 'SHK' && p.role === 'DF');
  world.ball.x = 1180 + PHYSICS.ballRadius + 1;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'SHK';
  world.ball.lastTouchPlayer = defender;
  stepWorld(world, STEP, {});
  assert.equal(world.score.FOX, 1);
  assert.equal(world.score.SHK, 0);
  assert.equal(world.scorers[0].team, 'FOX');
  assert.equal(world.scorers[0].name, defender.name);
  assert.equal(world.scorers[0].og, true);
  assert.equal(world.goalBanner.og, true);
  assert.ok(world.commentary.includes('OWN GOAL'));
  // The forward who benefits celebrates, not the man who scored it.
  const foxFw = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  assert.ok(foxFw.celebrating > 0);
  assert.equal(defender.celebrating, 0);
  renderScreen(world, SCREEN_GOAL);
});

// ---- Keeper: trajectory, back-passes, deflections, rebounds ----

test('a slow diagonal shot at the far post still draws a dive', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  // A soft shot, mostly sideways: |vx| 200 would never have tripped the old
  // 240 threshold, but it is on target for the far post.
  world.ball.x = 1000;
  world.ball.y = 300;
  world.ball.vx = 200;
  world.ball.vy = 120;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  const result = goalkeeperDive(world, keeper);
  assert.equal(result, 'dive');
  assert.equal(keeper.diving, true);
});

test('a keeper never dives at his own team’s back-pass', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  world.ball.x = 950;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 800;
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'SHK'; // his own team's ball, flying at his goal
  assert.equal(goalkeeperDive(world, keeper), null);
  assert.equal(keeper.diving, false);
});

test('a keeper never dives at a ball flying wide of the mouth', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  world.ball.x = 950;
  world.ball.y = PITCH_CENTRE.y + 200; // far outside the mouth
  world.ball.vx = 800;
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  assert.equal(goalkeeperDive(world, keeper), null);
});

test('a save deflects the ball away from the keeper’s own goal', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1150;
  keeper.y = PITCH_CENTRE.y;
  keeper.diving = true;
  keeper.diveTimer = 0.4;
  keeper.saveRoll = 0; // a certain save
  keeper.saveChance = 0.9;
  world.ball.x = 1140;
  world.ball.y = PITCH_CENTRE.y - 10;
  world.ball.vx = 700; // flying at the right goal, which the Sharks defend
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.shotId = 5;
  const events = stepWorld(world, STEP, {});
  assert.ok(events & EVENT_SAVE, 'the save should fire');
  assert.equal(world.stats.saves.SHK, 1);
  assert.ok(world.ball.vx < 0, `deflection must go away from the Sharks’ goal: vx=${world.ball.vx}`);
});

test('a rebound is saveable: the save is not paired to one shot id', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1150;
  keeper.y = PITCH_CENTRE.y;
  keeper.diving = true;
  keeper.diveTimer = 0.4;
  keeper.saveRoll = 0;
  keeper.saveChance = 0.9;
  // A brand-new shot (new shot id) while the keeper is still down.
  world.ball.x = 1140;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 700;
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.shotId = 99;
  const events = stepWorld(world, STEP, {});
  assert.ok(events & EVENT_SAVE, 'the rebound should be saved, not skipped');
});

// ---- Tackles, kickoff, shot quality ----

test('no tackle lands in the two seconds after a kickoff', () => {
  const world = freshWorld();
  const carrier = world.ballCarrier(); // the Fox forward, ball at his feet
  assert.ok(carrier, 'someone should carry the ball at kickoff');
  const defender = world.players.find((p) => p.team !== carrier.team && p.role === 'DF');
  defender.x = world.ball.x + 30; // inside tackle range, but the taker stays the carrier
  defender.y = world.ball.y;
  defender.tackleCooldown = 0;
  // Protection is on: the kickoff has just happened.
  world.kickoffAt = world.time;
  assert.equal(pressTackle(world, defender), null);
  assert.equal(defender.tackleCooldown, 0, 'a blocked tackle costs nothing');
  // Two seconds later the same lunge is a real tackle.
  world.kickoffAt = world.time - 3;
  const result = pressTackle(world, defender);
  assert.ok(result === 'steal' || result === 'miss', `the tackle should resolve: ${result}`);
});

test('a whiffed tackle still costs 0.6–1.1 s of cooldown', () => {
  const world = freshWorld();
  const carrier = world.ballCarrier();
  const defender = world.players.find((p) => p.team !== carrier.team && p.role === 'DF');
  // 60 px away: inside lunge range, outside the steal radius.
  defender.x = world.ball.x + 60;
  defender.y = world.ball.y;
  defender.tackleCooldown = 0;
  const result = pressTackle(world, defender);
  assert.equal(result, null);
  assert.ok(defender.tackleCooldown >= 0.6 && defender.tackleCooldown <= 1.1,
    `whiff should cost cooldown: ${defender.tackleCooldown}`);
});

test('pressing tackle with nobody near still costs the human a cooldown', () => {
  const world = freshWorld();
  const controlled = world.controlled;
  // Move the ball far from the controlled player, then press tackle.
  world.ball.x = 200;
  world.ball.y = 200;
  controlled.tackleCooldown = 0;
  controlled.stunned = 0;
  stepWorld(world, STEP, { tackle: true });
  assert.ok(controlled.tackleCooldown >= 0.6 && controlled.tackleCooldown <= 1.1,
    `a tackle at nothing should cost cooldown: ${controlled.tackleCooldown}`);
});

test('kickoff keeps the taker off the ball and the mate in his own half', () => {
  const world = freshWorld();
  const taker = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  const mate = world.players.find((p) => p.team === 'FOX' && p.role === 'MF');
  // First half the Foxes attack right, so their own half is the left one.
  assert.ok(taker.x < PITCH_CENTRE.x, `taker should be in his own half: x=${taker.x}`);
  assert.ok(mate.x < PITCH_CENTRE.x, `mate should be in his own half: x=${mate.x}`);
  const gap = Math.hypot(taker.x - world.ball.x, taker.y - world.ball.y);
  assert.ok(gap > PHYSICS.playerRadius + PHYSICS.ballRadius,
    `the ball must not sit on the taker: gap=${gap}`);
});

test('shot quality falls with distance and rises up close', () => {
  const world = freshWorld();
  const shooter = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  shooter.x = 1100;
  shooter.y = PITCH_CENTRE.y;
  const close = shotQuality(world, shooter);
  shooter.x = 500;
  shooter.y = PITCH_CENTRE.y;
  const far = shotQuality(world, shooter);
  assert.ok(close > far, `close (${close}) should beat far (${far})`);
  assert.ok(close >= 5 && close <= 97 && far >= 5 && far <= 97);
});

// ---- Round 2: the walk-in, the frozen tackle, the stun, the arrows ----

test('walking the ball over the line is blocked, not a goal', () => {
  const world = freshWorld();
  const carrier = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  // Stand the carrier on the edge of the Shark box with the ball glued.
  carrier.x = 1150;
  carrier.y = PITCH_CENTRE.y;
  carrier.facing = 0;
  world.ball.x = 1164;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.lastTouchPlayer = carrier;
  // Walk straight at the goal for a full second.
  let foxGoals = 0;
  for (let i = 0; i < 60; i += 1) {
    const events = stepWorld(world, STEP, { moveX: 1, moveY: 0 });
    if (events & EVENT_GOAL) foxGoals += 1;
  }
  assert.equal(foxGoals, 0, 'a walked ball must never raise a goal event');
  assert.equal(world.score.FOX, 0, 'a walked ball must not score');
  assert.ok(world.ball.x < 1180, `the ball should be bounced back inside: x=${world.ball.x}`);
});

test('walking straight for ten seconds from kickoff still scores nothing', () => {
  const world = freshWorld();
  for (let i = 0; i < 600; i += 1) {
    stepWorld(world, STEP, { moveX: 1, moveY: 0 });
  }
  assert.equal(world.score.FOX, 0, 'ten seconds of walking straight must not score');
});

test('a shot from outside the box still counts as a goal', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1150;
  keeper.y = PITCH_CENTRE.y - 200; // out of the shot's lane
  world.ball.x = 900;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 900;
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  let goal = false;
  for (let i = 0; i < 60 && !goal; i += 1) {
    const events = stepWorld(world, STEP, {});
    if (events & EVENT_GOAL) goal = true;
  }
  assert.ok(goal, 'a real shot from outside the box must still go in');
  assert.equal(world.score.FOX, 1);
});

test('the keeper rushes out at a carrier walking in down the middle', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'FOX' && p.role === 'GK');
  const carrier = world.players.find((p) => p.team === 'SHK' && p.role === 'FW');
  carrier.x = 300;
  carrier.y = PITCH_CENTRE.y;
  world.ball.x = 314;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'SHK';
  world.ball.lastTouchPlayer = carrier;
  const wish = decidePlayer(world, keeper);
  assert.ok(wish.sprint, 'the keeper should sprint out');
  assert.ok(wish.dirX > 100, `the keeper should close the carrier down: dirX=${wish.dirX}`);
});

test('the keeper holds his line against a fast ball, not a carry', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'FOX' && p.role === 'GK');
  const carrier = world.players.find((p) => p.team === 'SHK' && p.role === 'FW');
  carrier.x = 300;
  carrier.y = PITCH_CENTRE.y;
  world.ball.x = 314;
  world.ball.y = PITCH_CENTRE.y;
  world.ball.vx = 800; // a shot, not a dribble
  world.ball.vy = 0;
  world.ball.lastTouch = 'SHK';
  world.ball.lastTouchPlayer = carrier;
  const wish = decidePlayer(world, keeper);
  assert.equal(wish.sprint, false, 'a fast ball is the dive’s job, not a rush');
  assert.ok(Math.abs(wish.dirX) < 50, 'the keeper should stay near his line');
});

test('a fast ball flying past the keeper stays the shooter’s ball', () => {
  const world = freshWorld();
  const shooter = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  // A shot flying wide of the mouth, past the keeper's feet: the keeper is
  // the nearest player, but the ball is far too fast to be trapped.
  keeper.x = 1120;
  keeper.y = 500;
  keeper.diving = false;
  keeper.diveTimer = 0;
  world.ball.x = 1100;
  world.ball.y = 500;
  world.ball.vx = 400;
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.lastTouchPlayer = shooter;
  stepWorld(world, STEP, {});
  assert.equal(world.ball.lastTouch, 'FOX', 'the touch must stay with the shooting team');
  assert.equal(world.ball.lastTouchPlayer, shooter,
    'a ball the keeper never trapped must not be credited to him');
});

test('a diving keeper never drags the ball with him', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1100;
  keeper.y = PITCH_CENTRE.y;
  keeper.diving = true;
  keeper.diveTimer = 0.4;
  keeper.diveDir = 1;
  world.ball.x = 1100;
  world.ball.y = PITCH_CENTRE.y + 60;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.lastTouch = 'FOX';
  for (let i = 0; i < 12; i += 1) stepWorld(world, STEP, {});
  assert.ok(keeper.y > 372, `the keeper should have dived toward the ball: y=${keeper.y}`);
  assert.ok(Math.abs(world.ball.y - (PITCH_CENTRE.y + 60)) < 5,
    `the ball must stay where it was, not follow the keeper: y=${world.ball.y}`);
});

test('the controlled player’s tackle cooldown ticks down', () => {
  const world = freshWorld();
  const controlled = world.controlled;
  controlled.tackleCooldown = 1.1;
  stepWorld(world, STEP, {});
  assert.ok(controlled.tackleCooldown < 1.1 && controlled.tackleCooldown > 0.9,
    `cooldown must tick for the human too: ${controlled.tackleCooldown}`);
  for (let i = 0; i < 70; i += 1) stepWorld(world, STEP, {});
  assert.ok(controlled.tackleCooldown <= 0, 'the cooldown must clear');
});

test('a stunned human cannot move, pass, shoot or tackle', () => {
  const world = freshWorld();
  const controlled = world.controlled;
  const x0 = controlled.x;
  const y0 = controlled.y;
  controlled.stunned = 1.0;
  controlled.tackleCooldown = 0;
  stepWorld(world, STEP, { moveX: 1, moveY: 0, tackle: true });
  assert.ok(Math.abs(controlled.x - x0) < 0.5 && Math.abs(controlled.y - y0) < 0.5,
    `a stunned player must stand still: moved to (${controlled.x}, ${controlled.y})`);
  assert.ok(controlled.stunned < 1.0, 'the stun must wear off');
  assert.equal(controlled.tackleCooldown, 0, 'no tackle may fire while stunned');
});

test('run arrows never accumulate past a second of runs', () => {
  const world = freshWorld();
  for (let i = 0; i < 480; i += 1) stepWorld(world, STEP, {});
  assert.ok(world.runArrows.length <= 12,
    `run arrows must stay bounded: ${world.runArrows.length}`);
});

test('a fifteen-goal full-time screen fits the frame', () => {
  const world = createWorld(createRandom(5));
  const fx = createParticles(createRandom(5));
  const scene = stageShot('end', world, fx);
  assert.equal(scene.screen, SCREEN_FULLTIME);
  world.score = { FOX: 9, SHK: 6 };
  world.scorers = [];
  for (let i = 0; i < 15; i += 1) {
    world.scorers.push({
      minute: 3 + i * 6,
      name: i % 2 === 0 ? 'K. Fox' : 'R. Tide',
      team: i % 2 === 0 ? 'FOX' : 'SHK',
    });
  }
  const drawn = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => {
      const gradient = { addColorStop() {} };
      return new Proxy({}, {
        get(_t, key) {
          if (key === 'createLinearGradient') return () => gradient;
          if (key === 'measureText') return () => ({ width: 400 });
          if (key === 'fillText') return (...args) => { drawn.push(args); };
          return () => {};
        },
        set() { return true; },
      });
    },
  };
  const renderer = createRenderer(canvas);
  renderer.draw(world, SCREEN_FULLTIME, fx, 1000);
  assert.ok(drawn.length > 0, 'the screen should draw text');
  for (const [, , y] of drawn) {
    assert.ok(y >= 0 && y <= 712, `drawn text must fit the frame: y=${y}`);
  }
  assert.ok(
    drawn.some(([text]) => String(text).includes('and 10 more')),
    'the board should say how many more scorers there are',
  );
});

// ---- Full matches: no NaN, real scorers, renderable full time ----

test('full no-input matches across seeds: no NaN, real scorers, renderable end', () => {
  const allNames = new Set([...PLAYER_NAMES.FOX, ...PLAYER_NAMES.SHK]);
  for (const seed of [1, 2, 3, 42, 7, 11]) {
    const world = createWorld(createRandom(seed));
    world.reset();
    let steps = 0;
    while (world.phase !== PHASE_FULLTIME && steps < 60 * 400) {
      stepWorld(world, STEP, {});
      steps += 1;
    }
    assert.equal(world.phase, PHASE_FULLTIME, `seed ${seed} should reach full time`);
    assert.ok(Object.values(world.score).every((v) => Number.isFinite(v)),
      `seed ${seed}: score must have no NaN: ${JSON.stringify(world.score)}`);
    assert.ok(!('HER' in world.score), `seed ${seed}: no phantom team in the score`);
    for (const s of world.scorers) {
      assert.ok(allNames.has(s.name), `seed ${seed}: scorer must be a real player: ${s.name}`);
      assert.ok(s.team === 'FOX' || s.team === 'SHK', `seed ${seed}: bad scorer team ${s.team}`);
      assert.ok(s.minute >= 1 && s.minute <= 90, `seed ${seed}: bad minute ${s.minute}`);
      const scorer = world.players.find((p) => p.name === s.name);
      assert.ok(scorer, `seed ${seed}: scorer ${s.name} must exist`);
      assert.equal(s.og, scorer.team !== s.team, `seed ${seed}: og flag must match ${s.name}`);
    }
    assert.equal(world.scorers.length, world.score.FOX + world.score.SHK,
      `seed ${seed}: scorer rows must match the score`);
    // The full-time screen paints without throwing.
    renderScreen(world, SCREEN_FULLTIME);
  }
});

test('a second-half kickoff puts the Fox keeper on the right goal', () => {
  const world = freshWorld();
  world.attackLeft = 'FOX'; // ends have changed
  world.kickoff('SHK');
  const keeper = world.players.find((p) => p.team === 'FOX' && p.role === 'GK');
  assert.ok(keeper.x > PITCH_CENTRE.x, `the Fox keeper guards the right goal now: x=${keeper.x}`);
  const shkKeeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  assert.ok(shkKeeper.x < PITCH_CENTRE.x, `the Shark keeper guards the left goal now: x=${shkKeeper.x}`);
});

test('all four staged shots render without throwing', () => {
  for (const name of ['title', 'play', 'goal', 'end']) {
    const world = drawShot(name);
    if (name === 'title') {
      assert.equal(world.phase, PHASE_TITLE);
      assert.equal(world.score.FOX, 0);
      assert.equal(world.score.SHK, 0);
    }
    if (name === 'play') {
      // The shot at 35', Foxes 1–0 up on K. Fox's 13' opener: nine-tenths
      // charged, stamina down to 32, the ball 24 px ahead of the carrier's
      // boots, the pass lane on to the runner wide right.
      assert.equal(formatClock(world.clockSeconds), '35:00');
      assert.equal(world.score.FOX, 1);
      assert.equal(world.score.SHK, 0);
      assert.deepEqual(world.scorers, [{ minute: 13, name: 'K. Fox', team: 'FOX' }]);
      assert.equal(world.chargePower, 0.9);
      assert.equal(world.controlled.stamina, 32);
      assert.equal(world.ball.x - world.controlled.x, 24);
      assert.ok(world.passArrow, 'the pass lane should be drawn');
      assert.equal(world.runArrows.length, 1);
      assert.ok(world.ticker.includes('SHOTS 5–3'), `ticker should carry the match numbers: ${world.ticker}`);
      assert.ok(world.ticker.includes(`SHOT ${shotQuality(world, world.controlled)}%`),
        'the ticker SHOT figure must be the computed one, not hand-written');
    }
    if (name === 'goal') {
      // The 84' winner: K. Fox completes his hat-trick, 3–2, the scorers
      // board identical to the full-time board.
      assert.equal(world.score.FOX, 3);
      assert.equal(world.score.SHK, 2);
      assert.equal(world.half, 2, '84′ is second half');
      assert.equal(formatClock(world.clockSeconds, world.half), '84:00');
      assert.equal(world.goalBanner.minute, 84);
      assert.deepEqual(world.scorers.map((s) => s.minute), [13, 42, 58, 71, 84]);
      assert.equal(world.ball.x, 1150);
      assert.equal(world.ball.y, PITCH_CENTRE.y - 18);
      assert.ok(world.commentary.startsWith("84' K. Fox"));
      assert.ok(world.ticker.includes("84' K. FOX HAT-TRICK"), `ticker should name the hat-trick: ${world.ticker}`);
      // Ball in the net, keeper down on his line, scorer celebrating —
      // three separate shapes, none under the GOAL! band.
      const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
      assert.equal(keeper.diving, true);
      assert.ok(Math.abs(keeper.x - 1180) < 40, `the keeper should be on his line: x=${keeper.x}`);
      const scorer = world.players.find((p) => p.team === 'FOX' && p.number === 5);
      assert.ok(scorer.celebrating > 0, 'the scorer should be celebrating');
      const gap = Math.hypot(scorer.x - world.ball.x, scorer.y - world.ball.y);
      assert.ok(gap <= 170, `the scorer should celebrate within 170 px of the ball: ${gap}`);
    }
    if (name === 'end') {
      assert.equal(world.attackLeft, 'FOX');
      assert.deepEqual(world.scorers.map((s) => s.minute), [13, 42, 58, 71, 84]);
      // The teams line up in two columns pulled in off the goal lines, the
      // Foxes converging on their man of the match in a shallow chevron.
      const foxXs = world.players.filter((p) => p.team === 'FOX').map((p) => p.x);
      const shkXs = world.players.filter((p) => p.team === 'SHK').map((p) => p.x);
      assert.ok(foxXs.every((x) => x >= 300 && x <= 370), 'the Foxes line up inside the left third');
      assert.ok(shkXs.every((x) => x >= 940 && x <= 980), 'the Sharks line up inside the right third');
      // The ball sits centred under the stat cards, not alone in a corner.
      assert.equal(world.ball.x, 640);
      assert.equal(world.ball.y, 668);
    }
  }
});

// ---- Audit fixes: own goals, saves, run arrows, stamina, half-time clock ----

test('keeper jerseys stand out from the grass and their own outfield', () => {
  for (const team of [TEAMS.FOX, TEAMS.SHK]) {
    assert.notEqual(team.keeper, team.primary,
      'the keeper must not wear the outfield shirt');
    assert.notEqual(team.keeper, COLOURS.grassA,
      'the keeper must not wear the grass');
    assert.notEqual(team.keeper, COLOURS.grassB,
      'the keeper must not wear the grass');
  }
  assert.notEqual(TEAMS.SHK.keeper, '#a3e635',
    'the Shark keeper must not be lime on lime grass');
});

test('the PASS verb pill is drawn big enough to read in a 250 px cell', () => {
  const fonts = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(_t, key) {
      if (key === 'createLinearGradient') return () => gradient;
      if (key === 'measureText') return () => ({ width: 120 });
      return () => {};
    },
    set(_t, key, value) {
      if (key === 'font') fonts.push(value);
      return true;
    },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const world = createWorld(createRandom(20261207));
  const fx = createParticles(createRandom(20261207 + 77));
  const scene = stageShot('play', world, fx);
  const renderer = createRenderer(canvas);
  renderer.draw(world, scene.screen, fx, 1000);
  assert.ok(fonts.some((f) => f.startsWith('bold 28px')),
    `the verb pill should be 28 px bold: ${fonts.join(' | ')}`);
});

test('the title screen carries a readable scoreboard', () => {
  const drawn = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(_t, key) {
      if (key === 'createLinearGradient') return () => gradient;
      if (key === 'measureText') return () => ({ width: 120 });
      if (key === 'fillText') return (...args) => { drawn.push(args); };
      return () => {};
    },
    set() { return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const world = createWorld(createRandom(20261207));
  const fx = createParticles(createRandom(20261207 + 77));
  const scene = stageShot('title', world, fx);
  const renderer = createRenderer(canvas);
  renderer.draw(world, scene.screen, fx, 1000);
  assert.ok(drawn.some(([text]) => String(text).includes('0 – 0')),
    'the title screen should show the kick-off score');
  assert.ok(drawn.some(([text]) => String(text) === '00:00'),
    'the title screen should show the kick-off clock');
});

function playFullMatch(seed) {
  const world = createWorld(createRandom(seed));
  world.reset();
  let steps = 0;
  while (world.phase !== PHASE_FULLTIME && steps < 60 * 400) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.phase, PHASE_FULLTIME, `seed ${seed} should reach full time`);
  return world;
}

test('a keeper carrying the ball never dives at it — he passes it out', () => {
  const world = freshWorld(8);
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1150;
  keeper.y = PITCH_CENTRE.y;
  // The keeper has just collected a back-pass and is carrying it toward his
  // own line: the ball's projected line-crossing point is 48 px off him, so
  // the old dive logic would have thrown itself at its own ball, released
  // the dribble, and let it drift over the line for an own goal.
  world.ball.x = keeper.x + 14;
  world.ball.y = keeper.y;
  world.ball.vx = 100;
  world.ball.vy = -300;
  world.ball.z = 0;
  world.ball.lastTouch = 'SHK';
  world.ball.lastTouchPlayer = keeper;
  assert.equal(world.ballCarrier(), keeper, 'the keeper should be carrying the ball');
  assert.equal(goalkeeperDive(world, keeper), null, 'never dive at a ball a team-mate is carrying');
  const wish = decidePlayer(world, keeper);
  assert.equal(wish.act, 'pass', 'a keeper with the ball distributes it at once');
  for (let i = 0; i < 300; i += 1) stepWorld(world, STEP, {});
  assert.equal(world.scorers.filter((s) => s.og).length, 0, 'no own goal off the keeper’s collection');
  assert.equal(world.score.FOX, 0, 'the Sharks must not concede off their keeper’s collection');
});

test('own goals are rare: ten no-input AI matches average at most 0.1', () => {
  let ownGoals = 0;
  let totalGoals = 0;
  for (let seed = 101; seed <= 110; seed += 1) {
    const world = playFullMatch(seed);
    const ogs = world.scorers.filter((s) => s.og).length;
    ownGoals += ogs;
    totalGoals += world.score.FOX + world.score.SHK;
  }
  assert.ok(ownGoals <= 1, `ten matches must have at most 1 own goal: ${ownGoals} in ${totalGoals} goals`);
});

test('a hard-pressed carrier plays it safe to the keeper, not into his own net', () => {
  for (const seed of [5, 17, 42, 99]) {
    const world = freshWorld(seed);
    // Sharks carry in their own half (they defend the right goal, first half).
    const carrier = world.players.find((p) => p.team === 'SHK' && p.role === 'DF');
    const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
    const presser = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
    carrier.x = 900;
    carrier.y = PITCH_CENTRE.y;
    world.ball.x = carrier.x + 14;
    world.ball.y = carrier.y;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.ball.lastTouch = 'SHK';
    world.ball.lastTouchPlayer = carrier;
    presser.x = carrier.x - 40; // hard press, inside 60 px
    presser.y = carrier.y;
    // Loop the decision until the carrier plays the pressed safe ball.
    let aim = null;
    for (let i = 0; i < 40 && !aim; i += 1) {
      const wish = decidePlayer(world, carrier);
      if (wish.act === 'pass' && wish.aimX !== undefined) aim = wish;
    }
    assert.ok(aim, `seed ${seed}: a pressed carrier must eventually play safe`);
    // The safe ball is aimed at the keeper's feet — never at the own goal.
    assert.ok(Math.abs(aim.aimX - keeper.x) < 1 && Math.abs(aim.aimY - keeper.y) < 1,
      `seed ${seed}: safe ball must aim at the keeper (${keeper.x}, ${keeper.y}), not the goal: (${aim.aimX}, ${aim.aimY})`);
    const receiver = passToTeammate(world, carrier, aim.aimX, aim.aimY);
    assert.ok(receiver, `seed ${seed}: the safe ball must find a team-mate`);
    if (receiver.role === 'GK') {
      const speed = Math.hypot(world.ball.vx, world.ball.vy);
      assert.ok(speed <= 540, `seed ${seed}: a ball to the keeper must be catchable: speed=${speed}`);
    }
    const ogsBefore = world.scorers.filter((s) => s.og).length;
    for (let i = 0; i < 240; i += 1) stepWorld(world, STEP, {});
    const ogsAfter = world.scorers.filter((s) => s.og).length;
    assert.equal(ogsAfter, ogsBefore, `seed ${seed}: the safe ball must not become an own goal`);
  }
});

test('a pass back to the keeper arrives slow enough to trap', () => {
  const world = freshWorld(3);
  const passer = world.players.find((p) => p.team === 'SHK' && p.role === 'DF');
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  passer.x = 800;
  passer.y = PITCH_CENTRE.y;
  keeper.x = 1130;
  keeper.y = PITCH_CENTRE.y;
  keeper.vx = 0;
  keeper.vy = 0;
  // Everyone else far away or out of pass range, so the keeper is the pick.
  for (const p of world.players) {
    if (p === passer || p === keeper) continue;
    p.x = 250;
    p.y = 120;
  }
  world.ball.x = passer.x + 14;
  world.ball.y = passer.y;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'SHK';
  world.ball.lastTouchPlayer = passer;
  const receiver = passToTeammate(world, passer, keeper.x, keeper.y);
  assert.equal(receiver, keeper, 'the keeper must be the receiver of a ball aimed at him');
  const speed = Math.hypot(world.ball.vx, world.ball.vy);
  assert.ok(speed >= 260 && speed <= 540, `keeper ball speed must be trappable: ${speed}`);
  for (let i = 0; i < 240; i += 1) stepWorld(world, STEP, {});
  assert.equal(world.scorers.filter((s) => s.og).length, 0, 'the back-pass must not be an own goal');
  assert.ok(world.score.FOX === 0, 'the Sharks must not concede off their own back-pass');
});

test('saves never outnumber the other side’s shots across full matches', () => {
  for (const seed of [21, 22, 23, 24, 25, 26]) {
    const world = playFullMatch(seed);
    assert.ok(world.stats.saves.FOX <= world.stats.shots.SHK,
      `seed ${seed}: Fox saves ${world.stats.saves.FOX} must not exceed Shark shots ${world.stats.shots.SHK}`);
    assert.ok(world.stats.saves.SHK <= world.stats.shots.FOX,
      `seed ${seed}: Shark saves ${world.stats.saves.SHK} must not exceed Fox shots ${world.stats.shots.FOX}`);
  }
});

test('clearing a team-mate’s back-pass is a deflection, not a save', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1150;
  keeper.y = PITCH_CENTRE.y;
  keeper.diving = true;
  keeper.diveTimer = 0.4;
  keeper.saveRoll = 0; // a certain stop
  keeper.saveChance = 0.9;
  world.ball.x = 1140;
  world.ball.y = PITCH_CENTRE.y - 10;
  world.ball.vx = 300; // a back-pass rolling at the goal, not a shot
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.isShot = false;
  world.ball.lastTouch = 'SHK';
  const events = stepWorld(world, STEP, {});
  assert.equal(events & EVENT_SAVE, 0, 'a back-pass clearance must not raise a save event');
  assert.equal(world.stats.saves.SHK, 0, 'a back-pass clearance must not count as a save');
  assert.ok(world.ball.vx < 0, `the ball must still be deflected away: vx=${world.ball.vx}`);
});

test('a slow shot that has travelled still counts as a save', () => {
  const world = freshWorld();
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 1150;
  keeper.y = PITCH_CENTRE.y;
  keeper.diving = true;
  keeper.diveTimer = 0.4;
  keeper.saveRoll = 0;
  keeper.saveChance = 0.9;
  world.ball.x = 1140;
  world.ball.y = PITCH_CENTRE.y - 10;
  world.ball.vx = 300; // a long-range shot, slowed by the time it arrives
  world.ball.vy = 0;
  world.ball.z = 0;
  world.ball.isShot = true;
  world.ball.lastTouch = 'FOX';
  const events = stepWorld(world, STEP, {});
  assert.ok(events & EVENT_SAVE, 'a real shot must still raise a save event');
  assert.equal(world.stats.saves.SHK, 1, 'a real shot must still count as a save');
});

test('run arrows peak at one per runner over a long match', () => {
  const world = freshWorld();
  let peak = 0;
  for (let i = 0; i < 600; i += 1) {
    stepWorld(world, STEP, {});
    peak = Math.max(peak, world.runArrows.length);
    const owners = new Set(world.runArrows.map((a) => a.player));
    assert.equal(owners.size, world.runArrows.length, 'each run arrow must belong to a different player');
  }
  assert.ok(peak <= 12, `run arrows must peak at 12 or fewer: ${peak}`);
});

test('one second in, nobody is winded: AI runs cost no stamina', () => {
  const world = freshWorld();
  for (let i = 0; i < 60; i += 1) stepWorld(world, STEP, {});
  for (const p of world.players) {
    assert.ok(p.stamina >= 95, `${p.team} ${p.name} should be fresh after 1 s: stamina=${p.stamina}`);
  }
});

test('an AI sprint costs no stamina, a human sprint costs the full rate', () => {
  const ai = { stamina: 100, exhausted: false, sprinting: false };
  drainStamina(ai, 5, true, true, STAMINA.aiDrainPerSecond);
  assert.equal(ai.stamina, 100, 'five seconds of AI sprinting must cost nothing');
  const human = { stamina: 100, exhausted: false, sprinting: false };
  drainStamina(human, 3, true, true); // the human rate: 34/s for 3 s
  assert.equal(human.stamina, 0, 'three seconds of human sprint must empty the tank');
  assert.equal(human.exhausted, true);
  drainStamina(human, 2, false, false); // rest refills 20/s
  assert.ok(human.stamina >= 39 && human.stamina <= 41, `two seconds of rest must refill ~40: ${human.stamina}`);
  assert.equal(human.exhausted, false, 'the winded lockout must clear once refilled');
});

test('the human sprinting for a second in-game loses about a third of his stamina', () => {
  const world = freshWorld(42);
  const player = world.controlled;
  assert.ok(player, 'someone should be controlled');
  // The first two seconds after kickoff are tackle-protected, so the carrier
  // keeps the ball and stays controlled through this sprint.
  for (let i = 0; i < 60; i += 1) stepWorld(world, STEP, { moveX: 1, sprint: true });
  assert.ok(player.stamina >= 60 && player.stamina <= 72,
    `one second of sprint should cost ~34: stamina=${player.stamina}`);
  for (let i = 0; i < 120; i += 1) stepWorld(world, STEP, {});
  assert.ok(player.stamina >= 60, `resting must refill, not drain: stamina=${player.stamina}`);
});

test('the first-half clock never reads past 45:00', () => {
  assert.equal(formatClock(60.0167, 1), '45:00');
  assert.equal(formatClock(119, 1), '45:00');
  assert.equal(formatClock(60.0167, 2), '45:01', 'without a half the raw value is unchanged');
  assert.equal(formatClock(120), '90:00');
  const world = freshWorld();
  let steps = 0;
  while (world.phase !== PHASE_HALFTIME && steps < 60 * 180) {
    stepWorld(world, STEP, {});
    steps += 1;
  }
  assert.equal(world.phase, PHASE_HALFTIME);
  assert.equal(world.clockSeconds, 60, 'half time pins the clock to exactly 60 real seconds');
  assert.equal(formatClock(world.clockSeconds, world.half), '45:00');
});

test('the half-time scoreboard reads 45:00, never 45:01', () => {
  const world = freshWorld();
  world.phase = PHASE_HALFTIME;
  world.half = 1;
  world.clockSeconds = 60.0167; // the overshoot, as it used to arrive
  const drawn = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => {
      const gradient = { addColorStop() {} };
      return new Proxy({}, {
        get(_t, key) {
          if (key === 'createLinearGradient') return () => gradient;
          if (key === 'measureText') return () => ({ width: 100 });
          if (key === 'fillText') return (...args) => { drawn.push(String(args[0])); };
          return () => {};
        },
        set() { return true; },
      });
    },
  };
  const renderer = createRenderer(canvas);
  const fx = createParticles(createRandom(7));
  renderer.draw(world, SCREEN_HALFTIME, fx, 1000);
  assert.ok(drawn.some((t) => t === '45:00'), 'the board must show 45:00 at half time');
  assert.ok(!drawn.some((t) => t === '45:01'), 'the board must never show 45:01');
});

// ---- P1: the music loop ----

test('the music loop is four bars of C–G–Am–F, sorted and in range', () => {
  const loop = musicLoopNotes();
  assert.equal(loop.bpm, 100);
  assert.ok(Math.abs(loop.loopSeconds - 9.6) < 0.001, `loop should be 9.6 s: ${loop.loopSeconds}`);
  assert.equal(loop.notes.length, 40, '4 bars × (2 bass + 8 arp) notes');
  let prevAt = -1;
  for (const note of loop.notes) {
    assert.ok(note.at >= prevAt, 'notes must be sorted by onset');
    assert.ok(note.at >= 0 && note.at < loop.loopSeconds, `note onset in the loop: ${note.at}`);
    assert.ok(note.freq >= 65 && note.freq <= 900, `note in an audible range: ${note.freq}`);
    assert.ok(note.dur > 0 && note.dur <= 1.2, `note length sane: ${note.dur}`);
    assert.ok(note.gain > 0 && note.gain <= 0.5, `note gain quiet: ${note.gain}`);
    assert.ok(note.kind === 'bass' || note.kind === 'arp');
    prevAt = note.at;
  }
  // The bass roots walk C–G–Am–F, one chord per bar.
  const bass = loop.notes.filter((n) => n.kind === 'bass');
  assert.equal(bass.length, 8);
  const roots = [...new Set(bass.map((n) => Math.round(n.freq)))];
  assert.deepEqual(roots, [131, 98, 110, 87], `bass roots should be C G A F: ${roots}`);
});

test('the audio object exposes a start/stop music loop that is safe to stop cold', () => {
  const audio = createAudio();
  assert.equal(typeof audio.startMusic, 'function');
  assert.equal(typeof audio.stopMusic, 'function');
  assert.doesNotThrow(() => audio.stopMusic(), 'stopping a loop that never started must not throw');
});

// ---- P1: difficulty select ----

test('difficulty settings map by name and fall back to Normal', () => {
  assert.deepEqual(difficultySettings({ difficulty: 'easy' }), { label: 'Easy', speed: 0.9, shoot: 0.7 });
  assert.deepEqual(difficultySettings({ difficulty: 'normal' }), { label: 'Normal', speed: 1.0, shoot: 1.0 });
  assert.deepEqual(difficultySettings({ difficulty: 'hard' }), { label: 'Hard', speed: 1.09, shoot: 1.4 });
  assert.deepEqual(difficultySettings({ difficulty: 'nightmare' }), { label: 'Normal', speed: 1.0, shoot: 1.0 });
  assert.deepEqual(difficultySettings({}), { label: 'Normal', speed: 1.0, shoot: 1.0 });
});

test('difficulty defaults to Normal and survives a restart', () => {
  const world = createWorld(createRandom(9));
  assert.equal(world.difficulty, 'normal');
  world.difficulty = 'hard';
  world.reset();
  assert.equal(world.difficulty, 'hard', 'reset must not wipe the picked difficulty');
  world.startMatch();
  assert.equal(world.difficulty, 'hard', 'starting the match must keep it too');
});

test('difficulty scales Shark outfield pace, never the Foxes’', () => {
  const caps = {};
  for (const diff of ['easy', 'normal', 'hard']) {
    let maxShk = 0;
    let maxFox = 0;
    for (const seed of [42, 7]) {
      const world = createWorld(createRandom(seed));
      world.difficulty = diff;
      world.reset();
      let steps = 0;
      while (world.phase !== PHASE_FULLTIME && steps < 60 * 400) {
        stepWorld(world, STEP, {});
        steps += 1;
        for (const p of world.players) {
          if (p.role === 'GK') continue; // keeper dives run at dive speed, not sprint speed
          if (p.team === 'SHK') maxShk = Math.max(maxShk, p.speed);
          else maxFox = Math.max(maxFox, p.speed);
        }
      }
    }
    caps[diff] = { shk: maxShk, fox: maxFox };
  }
  assert.ok(caps.easy.shk <= 276, `Easy Sharks must top out near 275: ${caps.easy.shk}`);
  assert.ok(caps.normal.shk >= 304 && caps.normal.shk <= 307, `Normal Sharks must top out near 305: ${caps.normal.shk}`);
  assert.ok(caps.hard.shk >= 330, `Hard Sharks must top out near 333: ${caps.hard.shk}`);
  assert.ok(Math.abs(caps.easy.fox - caps.hard.fox) < 1, `Fox pace must not move with difficulty: ${caps.easy.fox} vs ${caps.hard.fox}`);
});

test('the title screen names the picked difficulty', () => {
  for (const [name, label] of [['easy', 'EASY'], ['normal', 'NORMAL'], ['hard', 'HARD']]) {
    const world = createWorld(createRandom(5));
    world.difficulty = name;
    const drawn = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => {
        const gradient = { addColorStop() {} };
        return new Proxy({}, {
          get(_t, key) {
            if (key === 'createLinearGradient') return () => gradient;
            if (key === 'measureText') return () => ({ width: 100 });
            if (key === 'fillText') return (...args) => { drawn.push(String(args[0])); };
            return () => {};
          },
          set() { return true; },
        });
      },
    };
    const renderer = createRenderer(canvas);
    const fx = createParticles(createRandom(7));
    renderer.draw(world, SCREEN_TITLE, fx, 1000);
    assert.ok(drawn.some((t) => t === `DIFFICULTY: ${label} — press 1 Easy · 2 Normal · 3 Hard`),
      `the title must name ${label}: drew ${drawn.join(' | ')}`);
  }
});

// ---- Idle takeover: no input for 5 s and the AI plays the Fox carrier ----

function idleTakeoverWorld(seed = 42) {
  const world = freshWorld(seed);
  // The Fox forward carries it on the edge of the box, in range and facing goal.
  const carrier = world.players.find((p) => p.team === 'FOX' && p.role === 'FW');
  carrier.x = 1010;
  carrier.y = PITCH_CENTRE.y;
  carrier.facing = 0;
  carrier.shootCooldown = 0;
  world.ball.x = carrier.x + 14;
  world.ball.y = carrier.y;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.lastTouch = 'FOX';
  world.ball.lastTouchPlayer = carrier;
  world.selectControlled();
  assert.equal(world.controlled, carrier, 'the carrier should be the controlled Fox');
  return { world, carrier };
}

// Pin the Sharks far upfield so the press cannot reach the carrier while the
// timer runs out: these tests isolate the takeover, not the tackle.
function pinSharksFar(world) {
  for (const p of world.players) {
    if (p.team !== 'SHK') continue;
    p.x = 200;
    p.y = p.role === 'GK' ? PITCH_CENTRE.y : 150 + p.number * 60;
    p.vx = 0;
    p.vy = 0;
  }
}

test('five seconds with no input hands the Fox carrier to the AI, which shoots', () => {
  const { world } = idleTakeoverWorld();
  for (let i = 0; i < 299; i += 1) {
    stepWorld(world, STEP, {});
    pinSharksFar(world);
    assert.equal(world.aiTakeover, false, `takeover must stay off before 5 s: step ${i}`);
    assert.equal(world.stats.shots.FOX, 0, 'nobody shoots while the human is merely idle');
  }
  assert.ok(world.idleSeconds > 4.9 && world.idleSeconds < 5,
    `idle timer must still be under 5 s: ${world.idleSeconds}`);
  // The 300th idle step crosses the line; the AI carrier is in range, so he
  // pulls the trigger within a few steps. A goal ends open play, and the shot
  // has already counted by then.
  let shot = false;
  for (let i = 0; i < 180 && !shot; i += 1) {
    stepWorld(world, STEP, {});
    pinSharksFar(world);
    if (world.stats.shots.FOX > 0) shot = true;
    if (world.phase !== PHASE_PLAY) break;
  }
  assert.ok(shot, 'once the AI has the carrier it must pull the trigger');
});

test('one input hands control straight back to the human', () => {
  const { world, carrier } = idleTakeoverWorld();
  // Keep the carrier out of shooting range, so the AI carries the ball
  // upfield instead of firing the moment it takes over.
  carrier.x = 700;
  carrier.y = PITCH_CENTRE.y;
  world.ball.x = carrier.x + 14;
  world.ball.y = carrier.y;
  for (let i = 0; i < 300; i += 1) {
    stepWorld(world, STEP, {});
    pinSharksFar(world);
  }
  // The timer crosses 5 s on step 300 or 301 (300 × 1/60 sums a hair under 5
  // in floating point): wait for the takeover, bounded, instead of assuming
  // the exact step.
  let took = world.aiTakeover;
  for (let i = 0; i < 30 && !took; i += 1) {
    stepWorld(world, STEP, {});
    pinSharksFar(world);
    took = world.aiTakeover;
  }
  assert.equal(took, true, 'the AI should have the carrier after 5 s idle');
  const shotsBefore = world.stats.shots.FOX;
  const x0 = carrier.x;
  const y0 = carrier.y;
  // Ten steps of human input: up, away from the AI's upfield carry.
  for (let i = 0; i < 10; i += 1) {
    stepWorld(world, STEP, { moveX: 0, moveY: -1 });
    assert.equal(world.aiTakeover, false, `control must stay human on input step ${i}`);
    assert.equal(world.idleSeconds, 0, 'the idle timer must reset on input');
  }
  assert.ok(carrier.y < y0 - 5, `the human's move must steer the carrier up: y ${y0} -> ${carrier.y}`);
  // A little +x drift is the AI carry's leftover momentum decaying under the
  // human's move — not the carry running on: a carry still under AI orders
  // would be sprinting upfield at 150+ px/s by now.
  assert.ok(Math.abs(carrier.x - x0) < 5, `the AI's upfield carry must not run: x ${x0} -> ${carrier.x}`);
  assert.ok(carrier.vx < 40, `the carrier's upfield speed must be decaying, not building: vx=${carrier.vx}`);
  assert.equal(world.stats.shots.FOX, shotsBefore, 'no AI shot may fire on the human’s steps');
});

test('a bare key or mouse event counts as input and resets the idle timer', () => {
  const { world } = idleTakeoverWorld();
  for (let i = 0; i < 240; i += 1) {
    stepWorld(world, STEP, {});
    pinSharksFar(world);
  }
  assert.ok(world.idleSeconds > 3.9 && world.idleSeconds < 4.1,
    `four idle seconds should read ~4: ${world.idleSeconds}`);
  // A mouse move with no game action: the browser reports it as inputActive.
  stepWorld(world, STEP, { inputActive: true });
  assert.equal(world.idleSeconds, 0, 'any input must reset the idle timer');
  assert.equal(world.aiTakeover, false);
  // Four more idle seconds still leave the AI out of it.
  for (let i = 0; i < 240; i += 1) {
    stepWorld(world, STEP, {});
    pinSharksFar(world);
  }
  assert.equal(world.aiTakeover, false, 'takeover must wait for a full five idle seconds');
  assert.equal(world.stats.shots.FOX, 0, 'no shot before the full five seconds');
});

test('steady human input never triggers a takeover', () => {
  const world = freshWorld();
  for (let i = 0; i < 600; i += 1) {
    stepWorld(world, STEP, { moveX: 1, moveY: 0 });
    assert.equal(world.aiTakeover, false, `takeover must never fire under input: step ${i}`);
    assert.equal(world.idleSeconds, 0, 'the idle timer must stay at zero under input');
  }
});

// ---- Keeper own goals, exposed once the Foxes actually attack ----

test('a keeper never distributes to a team-mate goal-side of him', () => {
  const world = freshWorld();
  world.attackLeft = 'FOX'; // the Sharks defend the left goal
  const keeper = world.players.find((p) => p.team === 'SHK' && p.role === 'GK');
  keeper.x = 126;
  keeper.y = PITCH_CENTRE.y;
  const resetBall = () => {
    world.ball.x = keeper.x + 14;
    world.ball.y = keeper.y;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.ball.lastTouch = 'SHK';
    world.ball.lastTouchPlayer = keeper;
  };
  resetBall();
  // One team-mate has chased a back-pass goal-side of the keeper; the other
  // is upfield. Everyone else is out of pass range.
  const goalSide = world.players.find((p) => p.team === 'SHK' && p.role === 'DF');
  goalSide.x = 110;
  goalSide.y = PITCH_CENTRE.y - 60;
  const upfield = world.players.find((p) => p.team === 'SHK' && p.role === 'MF');
  upfield.x = 500;
  upfield.y = PITCH_CENTRE.y;
  for (const p of world.players) {
    if (p === keeper || p === goalSide || p === upfield) continue;
    p.x = 900;
    p.y = 150;
  }
  const receiver = passToTeammate(world, keeper, 1180, PITCH_CENTRE.y);
  assert.equal(receiver, upfield, 'the keeper must distribute upfield, never goal-side');
  // And with nobody upfield at all, he holds the ball rather than passing it
  // into his own net.
  upfield.x = 900;
  upfield.y = 150;
  resetBall();
  assert.equal(passToTeammate(world, keeper, 1180, PITCH_CENTRE.y), null,
    'with no upfield man the keeper must hold it, not pass goal-side');
  // A team-mate sprinting at the keeper's own goal is skipped too, even
  // though he himself is still upfield of the keeper: the pass is aimed at
  // his lead point, which is already inside his own mouth.
  upfield.x = 200;
  upfield.y = PITCH_CENTRE.y - 60;
  upfield.vx = -400;
  upfield.vy = 0;
  resetBall();
  assert.equal(passToTeammate(world, keeper, 1180, PITCH_CENTRE.y), null,
    'a lead point inside his own mouth must not be passed to either');
});
