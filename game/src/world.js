// The match itself: kickoff, clock, score, halves, goals, stats and the three
// verbs a player uses — passToTeammate, shootBall and drainStamina.
// Pure simulation, no DOM: the node tests drive this file directly.
import {
  AI, GOAL, KEEPER, MATCH, NUMBERS, PHYSICS, PITCH, PITCH_CENTRE, PLAYER_NAMES,
  ROLES, STAMINA, TEAMS,
} from './config.js';
import { createRandom } from './random.js';
import {
  attackGoal, ballHeadingForGoal, decidePlayer, defendGoal, difficultySettings,
  formationSpot, goalkeeperDive, nearestToBall, pressTackle,
} from './ai.js';
import {
  checkGoal, dist, dribbleBall, kickBall, makeBall, makePlayer, movePlayer,
  separatePlayers, stepBall,
} from './physics.js';

export const EVENT_NONE = 0;
export const EVENT_GOAL = 1 << 0;
export const EVENT_HALFTIME = 1 << 1;
export const EVENT_FULLTIME = 1 << 2;
export const EVENT_SAVE = 1 << 3;
export const EVENT_POST = 1 << 4;
export const EVENT_KICKOFF = 1 << 5;
export const EVENT_STEAL = 1 << 6;

export const PHASE_TITLE = 'title';
export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_PLAY = 'play';
export const PHASE_GOAL = 'goal';
export const PHASE_HALFTIME = 'halftime';
export const PHASE_FULLTIME = 'fulltime';

/** Game minutes shown on the clock for `clockSeconds` of real play. */
export function clockMinutes(clockSeconds) {
  return (clockSeconds * MATCH.gameMinutesFull) / MATCH.realSecondsFull;
}

export function formatClock(clockSeconds, half = 2) {
  // Round to the nearest whole game-second so 12:47 shows as 12:47, not 12:46.
  // The clock never shows past 90:00: the final step overshoots it slightly.
  // In the first half it never shows past 45:00 either: the half-time step
  // overshoots 60 real seconds a touch (60.0167 s reads as 45:01).
  const cap = half === 1 ? 45 * 60 : 90 * 60;
  const totalGameSeconds = Math.min(
    cap,
    Math.round(clockSeconds * (MATCH.gameMinutesFull * 60 / MATCH.realSecondsFull)),
  );
  const minutes = Math.floor(totalGameSeconds / 60);
  const seconds = totalGameSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function createWorld(random) {
  const world = {
    random: random || createRandom(1),
    time: 0,
    phase: PHASE_TITLE,
    phaseTime: 0,
    half: 1,
    attackLeft: 'SHK', // first half: the Tide Sharks attack the left goal
    clockSeconds: 0,
    score: { FOX: 0, SHK: 0 },
    scorers: [], // {minute, name, team}
    stats: {
      shots: { FOX: 0, SHK: 0 },
      saves: { FOX: 0, SHK: 0 },
      possession: { FOX: 0, SHK: 0 },
    },
    ball: makeBall(),
    players: [],
    controlled: null,
    passTarget: null, // {player, until} — the highlighted receiver
    passArrow: null, // {x, y, tx, ty, until} — the pass lane the renderer draws
    runArrows: [],
    chargePower: 0, // 0..1 while the human holds the shoot key
    goalBanner: null, // {scorer, team, minute, og, until}
    commentary: null, // last goal event, for the commentary line
    coverTitle: false, // the kickoff cover overlay (screenshot staging only)
    difficulty: 'normal', // 1/2/3 on the title screen; reset() never wipes it
    kickoffAt: 0, // world.time when open play last resumed (tackle protection)
    lastGoalTeam: null,
    shotCounter: 0,
    idleSeconds: 0, // seconds since the human last gave any input (see stepWorld)
    aiTakeover: false, // true while the AI is playing the controlled Fox for an idle human
  };

  /** The player currently carrying the ball, if any. */
  world.ballCarrier = function ballCarrier() {
    const ball = world.ball;
    if (ball.z > 14) return null;
    let best = null;
    let bestD = Infinity;
    for (const p of world.players) {
      const d = dist(p.x, p.y, ball.x, ball.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best && bestD < PHYSICS.playerRadius + PHYSICS.ballRadius + 6) return best;
    return null;
  };

  /** Line the teams up for a kickoff; `team` takes the ball at the centre. */
  world.kickoff = function kickoff(team) {
    world.players = [];
    for (const key of ['FOX', 'SHK']) {
      for (let i = 0; i < ROLES.length; i += 1) {
        const spot = formationSpot(world, { team: key, role: ROLES[i], number: NUMBERS[i] });
        const player = makePlayer(key, ROLES[i], NUMBERS[i], spot.x, spot.y);
        player.name = PLAYER_NAMES[key][i];
        player.tackleCooldown = 0;
        player.shootCooldown = 0;
        player.stunned = 0;
        player.diveTimer = 0;
        player.diving = false;
        player.celebrating = 0;
        player.slumped = false;
        world.players.push(player);
      }
    }
    // The kickoff taker stands on the ball; everyone else takes their half.
    // The taker stands a ball's width off the spot, so the ball never sits on
    // his head, and the supporting midfielder stays in his own half.
    const taker = world.players.find((p) => p.team === team && p.role === 'FW');
    taker.x = PITCH_CENTRE.x - (team === world.attackLeft ? -28 : 28);
    taker.y = PITCH_CENTRE.y;
    const mate = world.players.find((p) => p.team === team && p.role === 'MF');
    mate.x = PITCH_CENTRE.x + (team === world.attackLeft ? 34 : -34);
    mate.y = PITCH_CENTRE.y + 26;
    world.ball = makeBall();
    world.ball.lastTouch = team;
    world.ball.lastTouchPlayer = taker;
    world.passTarget = null;
    world.passArrow = null;
    world.runArrows = [];
    world.chargePower = 0;
    world.selectControlled();
  };

  /** The human controls the outfield Fox nearest the ball. */
  world.selectControlled = function selectControlled() {
    const { player } = nearestToBall(world, 'FOX');
    if (player) world.controlled = player;
  };

  world.reset = function reset() {
    world.time = 0;
    world.phase = PHASE_COUNTDOWN;
    world.phaseTime = 0;
    world.half = 1;
    world.attackLeft = 'SHK';
    world.clockSeconds = 0;
    world.score = { FOX: 0, SHK: 0 };
    world.scorers = [];
    world.stats = {
      shots: { FOX: 0, SHK: 0 },
      saves: { FOX: 0, SHK: 0 },
      possession: { FOX: 0, SHK: 0 },
    };
    world.goalBanner = null;
    world.commentary = null;
    world.coverTitle = false;
    world.kickoffAt = -10; // no protection until play resumes via a transition
    world.lastGoalTeam = null;
    world.idleSeconds = 0;
    world.aiTakeover = false;
    world.kickoff('FOX');
  };

  /** Start a fresh match from the title screen. */
  world.startMatch = function startMatch() {
    world.reset();
  };

  return world;
}

/**
 * drainStamina: sprinting burns stamina fast; standing off refills it. At zero
 * the player is exhausted and cannot sprint again until partly refilled.
 * `drainPerSecond` is the human rate by default; the AI loop passes
 * STAMINA.aiDrainPerSecond (0), so AI runs never burn stamina.
 */
export function drainStamina(player, dt, sprinting, moving, drainPerSecond = STAMINA.drainPerSecond) {
  if (sprinting && moving) {
    player.stamina = Math.max(0, player.stamina - drainPerSecond * dt);
    if (player.stamina <= 0) player.exhausted = true;
  } else {
    player.stamina = Math.min(STAMINA.max, player.stamina + STAMINA.regenPerSecond * dt);
    if (player.exhausted && player.stamina >= STAMINA.exhaustedLockout) player.exhausted = false;
  }
  player.sprinting = sprinting && moving && !player.exhausted;
}

/**
 * passToTeammate: pick the teammate best aligned with the aim point, lead the
 * pass by their motion, and light them up as the target. Returns the receiver.
 */
export function passToTeammate(world, passer, aimX, aimY) {
  const ball = world.ball;
  let best = null;
  let bestScore = -Infinity;
  const aimDx = aimX - passer.x;
  const aimDy = aimY - passer.y;
  const aimLen = Math.hypot(aimDx, aimDy) || 1;
  for (const mate of world.players) {
    if (mate.team !== passer.team || mate === passer) continue;
    const dx = mate.x - passer.x;
    const dy = mate.y - passer.y;
    const d = Math.hypot(dx, dy);
    if (d < 30 || d > 560) continue;
    // A keeper never distributes on a line that crosses his own goal mouth.
    // After a back-pass his mates collapse toward him, and one sprinting at
    // his own goal has a lead point inside his own mouth — a pass to that
    // lead goes straight into his own net. So project the pass to the scoring
    // plane (the goal line, inset by the ball's radius, as checkGoal judges
    // it) and skip the man if the ball would cross it inside the mouth. A
    // lead upfield, or one whose line crosses outside the mouth, is an
    // ordinary distribution and is left alone — so this never changes a
    // keeper's normal distribution.
    if (passer.role === 'GK') {
      const ownGoal = defendGoal(world, passer.team);
      const leadX = mate.x + mate.vx * AI.passLead;
      const leadY = mate.y + mate.vy * AI.passLead;
      const vx = leadX - passer.x;
      const vy = leadY - passer.y;
      const toward = (ownGoal.sign < 0 && vx < 0) || (ownGoal.sign > 0 && vx > 0);
      if (toward && vx !== 0) {
        const planeX = ownGoal.x + (ownGoal.sign < 0 ? PHYSICS.ballRadius : -PHYSICS.ballRadius);
        const t = (planeX - passer.x) / vx;
        if (t > 0) {
          const yAtPlane = passer.y + vy * t;
          if (Math.abs(yAtPlane - PITCH_CENTRE.y) < GOAL.halfHeight - 2) continue;
        }
      }
    }
    const align = (dx * aimDx + dy * aimDy) / (d * aimLen);
    const forward = (dx * (attackGoal(world, passer.team).x - passer.x)) / (d * 540);
    const open = 60 / (60 + nearestOpponentDistance(world, mate));
    const score = align * 2 + forward * 0.8 + open * 0.5 - d / 900;
    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  if (!best) return null;
  const leadX = best.x + best.vx * AI.passLead;
  const leadY = best.y + best.vy * AI.passLead;
  const d = dist(passer.x, passer.y, leadX, leadY);
  let speed = Math.min(PHYSICS.passSpeed, 380 + d * 0.7);
  if (best.role === 'GK') {
    // A ball back to the keeper must arrive slow enough to trap: the dribble
    // only glues a ball under 320, and the ball loses ~0.85 px/s of speed per
    // px travelled, so aim for ~160 on arrival (260..540 at the boot). A fast
    // ball at the keeper's feet used to roll straight past him into the net.
    speed = Math.max(260, Math.min(540, 160 + d * 0.85));
  }
  kickBall(ball, passer.x, passer.y, leadX, leadY, speed, 0, passer.team);
  ball.lastTouchPlayer = passer;
  world.passTarget = { player: best, until: world.time + 0.9 };
  // The lane ends on the receiver himself, not on the lead point ahead of him.
  world.passArrow = {
    x: passer.x, y: passer.y, tx: best.x, ty: best.y,
    until: world.time + 0.55,
  };
  return best;
}

function nearestOpponentDistance(world, player) {
  let best = Infinity;
  for (const p of world.players) {
    if (p.team === player.team) continue;
    best = Math.min(best, dist(p.x, p.y, player.x, player.y));
  }
  return best;
}

/**
 * shootBall: a shot at the goal mouth near the aim point. Power 0..1 sets the
 * speed and the lift, so a hard shot rises; a little error grows with power.
 */
export function shootBall(world, shooter, power, aimX, aimY) {
  const ball = world.ball;
  const goal = attackGoal(world, shooter.team);
  const p = Math.max(0.15, Math.min(1, power));
  const targetY = Math.max(
    PITCH_CENTRE.y - GOAL.halfHeight + 12,
    Math.min(PITCH_CENTRE.y + GOAL.halfHeight - 12, aimY),
  );
  // A shot under pressure is rushed: a defender on the shooter's back makes
  // the finish wilder, so a one-on-one is never a guaranteed goal.
  const pressDist = nearestOpponentDistance(world, shooter);
  const pressure = pressDist < 80 ? 2.5 : 1;
  const error = world.random.range(-1, 1) * (8 + p * 16) * pressure;
  const speed = PHYSICS.shotMinSpeed + (PHYSICS.shotMaxSpeed - PHYSICS.shotMinSpeed) * p;
  world.shotCounter += 1;
  ball.shotId = world.shotCounter;
  kickBall(ball, shooter.x, shooter.y, goal.x, targetY + error, speed, PHYSICS.shotLift * p, shooter.team);
  ball.isShot = true; // a live shot: only a stop on this ball counts as a save
  ball.lastTouchPlayer = shooter;
  // A touch of curl: the ball bends a little sideways as it flies.
  ball.spin = world.random.range(-26, 26);
  world.stats.shots[shooter.team] += 1;
  world.chargePower = 0;
  return speed;
}

/** One fixed step of the match. `controls` is the human's input for this step. */
export function stepWorld(world, dt, controls = {}) {
  let events = EVENT_NONE;
  world.time += dt;
  // The takeover only ever lives inside open play (set below); every other
  // phase reports it off, so a stale flag can never leak across a stoppage.
  world.aiTakeover = false;

  if (world.phase === PHASE_COUNTDOWN) {
    world.phaseTime += dt;
    if (world.phaseTime >= MATCH.countdownSeconds) {
      world.phase = PHASE_PLAY;
      world.phaseTime = 0;
      world.kickoffAt = world.time;
      events |= EVENT_KICKOFF;
    }
    return events;
  }

  if (world.phase === PHASE_GOAL) {
    world.phaseTime += dt;
    stepBall(world.ball, dt);
    if (world.phaseTime >= MATCH.goalCelebrationSeconds) {
      world.phase = PHASE_PLAY;
      world.phaseTime = 0;
      world.goalBanner = null;
      world.kickoff(world.lastGoalTeam === 'FOX' ? 'SHK' : 'FOX');
      world.kickoffAt = world.time;
      events |= EVENT_KICKOFF;
    }
    return events;
  }

  if (world.phase === PHASE_HALFTIME) {
    world.phaseTime += dt;
    if (world.phaseTime >= MATCH.halftimeSeconds) {
      world.half = 2;
      world.attackLeft = 'FOX'; // ends change: the Foxes now attack the left goal
      world.phase = PHASE_PLAY;
      world.phaseTime = 0;
      world.kickoff('SHK');
      world.kickoffAt = world.time;
      events |= EVENT_KICKOFF;
    }
    return events;
  }

  if (world.phase !== PHASE_PLAY) return events;

  // The clock runs only while the ball is in play.
  world.clockSeconds += dt;
  const minutes = clockMinutes(world.clockSeconds);

  // Run arrows live for 0.6 s each: drop the expired ones every step. One
  // arrow per player at most (see ai.js), so the list never grows past the
  // runners on the pitch; 12 is a backstop, not a target.
  if (world.runArrows.length > 0) {
    world.runArrows = world.runArrows.filter((a) => world.time < a.until);
    if (world.runArrows.length > 12) world.runArrows = world.runArrows.slice(-12);
  }

  const carrierBefore = world.ballCarrier();
  if (carrierBefore) world.stats.possession[carrierBefore.team] += dt;

  // Idle takeover: if the human has given no input for AI.idleTakeoverSeconds,
  // the AI plays the controlled Fox — carrying, passing and shooting by the
  // normal AI logic, and pressing, covering and chasing a loose ball like any
  // AI teammate — so a passive game still attacks instead of watching the
  // controlled Fox stand still while the Sharks shoot. Any input at all
  // resets the timer at once: a move, sprint, pass, shot, tackle, a held
  // shoot charge, or a bare key/mouse event the browser reports as
  // `inputActive`. While the human is active the takeover is off, the human
  // branch runs, and the AI loop still skips the controlled player, so active
  // play is exactly the old behaviour — no number, no random call, no
  // decision changes.
  const hadInput = Boolean(
    (controls.moveX || controls.moveY)
    || controls.sprint || controls.pass || controls.shootRelease || controls.tackle
    || (typeof controls.shootPower === 'number' && controls.shootPower > 0)
    || controls.inputActive,
  );
  if (hadInput) world.idleSeconds = 0;
  else world.idleSeconds += dt;
  const controlled = world.controlled;
  const takeover = world.idleSeconds >= AI.idleTakeoverSeconds && Boolean(controlled);
  world.aiTakeover = takeover;

  // Human input: move the controlled Fox, pass, shoot, tackle. Skipped while
  // the AI has him — the AI loop below decides him instead.
  const moveLen = Math.hypot(controls.moveX || 0, controls.moveY || 0);
  if (controlled && !takeover) {
    const wantSprint = Boolean(controls.sprint) && !controlled.exhausted;
    const isCarrier = carrierBefore === controlled;
    let top = wantSprint ? PHYSICS.sprintSpeed : PHYSICS.walkSpeed;
    if (isCarrier) top = Math.min(top, wantSprint ? 268 : PHYSICS.dribbleSpeed);
    drainStamina(controlled, dt, wantSprint && moveLen > 0.1, moveLen > 0.1);
    if (controlled.stunned > 0) {
      // Flat-footed after a failed tackle: the move input does nothing, and
      // no pass, shot or tackle fires until the stun wears off.
      controlled.stunned -= dt;
      movePlayer(controlled, 0, 0, dt, top);
    } else {
      movePlayer(controlled, controls.moveX || 0, controls.moveY || 0, dt, top);
      if (controls.pass && isCarrier) passToTeammate(world, controlled, controls.mouseX ?? 640, controls.mouseY ?? 360);
      if (controls.shootRelease && isCarrier) {
        shootBall(world, controlled, controls.shootPower ?? 0.5, controls.mouseX ?? 640, controls.mouseY ?? 360);
      }
      if (controls.tackle) {
        const tackleResult = pressTackle(world, controlled);
        if (tackleResult === 'steal') events |= EVENT_STEAL;
        else if (tackleResult === null && controlled.tackleCooldown <= 0 && controlled.stunned <= 0) {
          // A lunge at nothing still costs 0.6–1.1 s: no free tackle spam.
          controlled.tackleCooldown = 0.6 + world.random.range(0, 0.5);
        }
      }
    }
  }
  if (typeof controls.shootPower === 'number') world.chargePower = controls.shootPower;

  // Cooldowns and timers tick for everyone — including the human-controlled
  // player, who is skipped by the AI loop below. (Stuns tick where the
  // movement is decided, above for the human and in the AI loop.)
  for (const player of world.players) {
    if (player.tackleCooldown > 0) player.tackleCooldown -= dt;
    if (player.shootCooldown > 0) player.shootCooldown -= dt;
    if (player.tackleFlash > 0) player.tackleFlash -= dt;
    if (player.diveTimer > 0) player.diveTimer -= dt;
    else player.diving = false;
    if (player.celebrating > 0) player.celebrating -= dt;
  }

  // Everyone else plays their AI.
  const diff = difficultySettings(world);
  for (const player of world.players) {
    // The controlled Fox is skipped — unless the AI has taken him over for an
    // idle human, in which case he is decided exactly like any AI teammate:
    // same decidePlayer, same pass/shot execution, same pace and stamina.
    if (player === controlled && !takeover) continue;
    if (player.role === 'GK') {
      goalkeeperDive(world, player);
      // A keeper who has rushed out challenges the carrier like any defender.
      if (!player.diving) {
        const gkCarrier = world.ballCarrier();
        if (gkCarrier && gkCarrier.team !== player.team
          && dist(player.x, player.y, world.ball.x, world.ball.y) < PHYSICS.tackleRadius + 8) {
          pressTackle(world, player);
        }
      }
    }
    const wish = decidePlayer(world, player);
    if (wish.act === 'pass' && world.ballCarrier() === player) {
      const goal = attackGoal(world, player.team);
      passToTeammate(world, player,
        wish.aimX ?? goal.x,
        wish.aimY ?? PITCH_CENTRE.y + world.random.range(-90, 90));
    } else if (wish.act === 'shoot' && world.ballCarrier() === player) {
      const goal = attackGoal(world, player.team);
      const corner = world.random.chance(0.5) ? -1 : 1;
      shootBall(
        world, player, world.random.range(0.55, 0.95),
        goal.x, PITCH_CENTRE.y + corner * (GOAL.halfHeight - 22),
      );
      // A shot costs a decision cooldown: the AI cannot fire every step.
      player.shootCooldown = world.random.range(2.5, 4.5);
    }
    // Difficulty scales the Sharks only: the Foxes are the human's team, so
    // their pace never changes with the setting.
    const speedScale = player.team === 'FOX' ? AI.teammateSpeed : AI.opponentSpeed * diff.speed;
    const wantSprint = Boolean(wish.sprint) && !player.exhausted;
    const isCarrier = world.ballCarrier() === player;
    let top = wantSprint ? PHYSICS.sprintSpeed : PHYSICS.walkSpeed;
    if (isCarrier) top = Math.min(top, wantSprint ? 268 : PHYSICS.dribbleSpeed);
    if (player.role === 'GK' && wish.diving) top = KEEPER.diveSpeed;
    const wishLen = Math.hypot(wish.dirX, wish.dirY);
    // AI sprinting costs no stamina (STAMINA.aiDrainPerSecond): the AI's runs
    // and presses must not hand the human a winded player at the switch.
    drainStamina(player, dt, wantSprint && wishLen > 0.1, wishLen > 0.1, STAMINA.aiDrainPerSecond);
    if (player.role === 'GK' && wish.diving) {
      // A dive is explosive: the keeper leaves at full stretch at once. The
      // normal acceleration ramp would take half a second to reach dive
      // speed, by which time a ball a tenth of a second away has crossed.
      player.vx = 0;
      player.vy = Math.sign(wish.dirY || 1) * top * speedScale;
    }
    if (player.stunned > 0) {
      player.stunned -= dt;
      movePlayer(player, 0, 0, dt, top);
    } else {
      movePlayer(player, wish.dirX, wish.dirY, dt, top * speedScale);
    }
  }

  // The keeper's save: a dive that meets a ball still flying at his goal turns
  // it away. Judged on the ball's trajectory, not on matching a shot id — so a
  // rebound while the keeper is still down can be saved too. Only a stop on a
  // real SHOT counts as a save: a shot is a ball shootBall kicked (isShot), or
  // — for balls placed by hand in tests — an opponent's ball already flying at
  // shot speed. A back-pass the keeper has to clear is a deflection, not a
  // save, so SAVES can never run past the other side's SHOTS.
  for (const keeper of world.players.filter((p) => p.role === 'GK')) {
    if (!keeper.diving) continue;
    const goal = defendGoal(world, keeper.team);
    if (!ballHeadingForGoal(world.ball, goal)) continue;
    if (dist(keeper.x, keeper.y, world.ball.x, world.ball.y) < 34) {
      if (keeper.saveRoll < keeper.saveChance) {
        const ballSpeed = Math.hypot(world.ball.vx, world.ball.vy);
        const isShot = world.ball.isShot === true
          || (world.ball.lastTouch !== keeper.team && ballSpeed >= PHYSICS.shotMinSpeed);
        // Deflect away from the goal we defend, never back into it: the angle
        // stays within ±0.9 rad of straight away from our own goal line.
        const away = goal.sign < 0 ? 0 : Math.PI;
        const lateral = Math.max(-1, Math.min(1, (world.ball.y - PITCH_CENTRE.y) / GOAL.halfHeight));
        const outAngle = away + Math.max(-0.9, Math.min(0.9, lateral * 0.7 + world.random.range(-0.2, 0.2)));
        kickBall(world.ball, world.ball.x, world.ball.y,
          world.ball.x + Math.cos(outAngle) * 200, world.ball.y + Math.sin(outAngle) * 200,
          430, 60, keeper.team);
        world.ball.lastTouchPlayer = keeper;
        world.ball.spin = 0;
        if (isShot) {
          world.stats.saves[keeper.team] += 1;
          keeper.diving = false;
          keeper.diveTimer = 0;
          events |= EVENT_SAVE;
        }
      }
    }
  }

  // Keep bodies apart, then let the carrier glue the ball to his feet. A
  // diving keeper never drags the ball with him: once he is down, the ball
  // is loose. `carried` records whether the ball was actually glued this
  // step — a walked ball can never cross the line for a goal (see below).
  const players = world.players;
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) separatePlayers(players[i], players[j]);
  }
  const carrier = world.ballCarrier();
  let carried = false;
  if (carrier && !carrier.diving) {
    carried = dribbleBall(world.ball, carrier, dt);
    if (carried) {
      // Only a ball actually trapped at a player's feet changes hands. A
      // fast ball flying past a keeper is still the shooter's ball: crediting
      // it to the keeper turns every late save attempt into an own goal.
      world.ball.lastTouch = carrier.team;
      world.ball.lastTouchPlayer = carrier;
      // A trapped ball is no longer a live shot, even if it started as one.
      world.ball.isShot = false;
    }
  }

  // Curl: a spinning ball bends a little as it flies.
  if (world.ball.spin) {
    const speed = Math.hypot(world.ball.vx, world.ball.vy);
    if (speed > 60) {
      const px = -world.ball.vy / speed;
      const py = world.ball.vx / speed;
      world.ball.vx += px * world.ball.spin * dt;
      world.ball.vy += py * world.ball.spin * dt;
      world.ball.spin *= Math.exp(-1.4 * dt);
    }
  }

  stepBall(world.ball, dt);

  // A post hit rings out.
  if (world.ball.postHit) {
    world.ball.postHit = false;
    events |= EVENT_POST;
  }
  const goalTeam = checkGoal(world.ball, world.attackLeft);
  if (goalTeam) {
    if (carried) {
      // Walked in, not shot in: the goal blocks the carried ball and it
      // bounces back into play. No goal, no celebration, play goes on — the
      // keeper's rush is what usually stops the walk before it gets here.
      if (goalTeam === world.attackLeft) {
        world.ball.x = PITCH.left + PHYSICS.ballRadius + 2;
        world.ball.vx = Math.abs(world.ball.vx) + 220;
      } else {
        world.ball.x = PITCH.right - PHYSICS.ballRadius - 2;
        world.ball.vx = -Math.abs(world.ball.vx) - 220;
      }
      world.ball.vy *= 0.5;
      return events;
    }
    if (!TEAMS[goalTeam]) {
      // Defensive: an unknown team can never score. Put the ball back in play
      // instead of recording a phantom goal — this should be unreachable.
      world.ball.x = Math.max(PITCH.left + PHYSICS.ballRadius,
        Math.min(PITCH.right - PHYSICS.ballRadius, world.ball.x));
      world.ball.vx = 0;
      world.ball.vy = 0;
      return events;
    }
    world.score[goalTeam] += 1;
    // The goal belongs to whoever touched the ball last — usually the shooter,
    // sometimes a defender who turned it into his own net.
    const touchPlayer = world.ball.lastTouchPlayer;
    const ownGoal = Boolean(touchPlayer) && touchPlayer.team !== goalTeam;
    const scorer = touchPlayer
      || world.players.find((p) => p.team === goalTeam && p.role === 'FW')
      || world.players.find((p) => p.team === goalTeam);
    // An own goal is not celebrated by the man who scored it: the forward
    // who benefits takes the celebration instead.
    const celebrant = ownGoal
      ? world.players.find((p) => p.team === goalTeam && p.role === 'FW')
      : scorer;
    if (celebrant) celebrant.celebrating = MATCH.goalCelebrationSeconds;
    // A goal at 12:47 is a 13th-minute goal: the minute is floor + 1.
    const minute = Math.floor(minutes) + 1;
    world.scorers.push({ minute, name: scorer ? scorer.name : goalTeam, team: goalTeam, og: ownGoal });
    world.lastGoalTeam = goalTeam;
    world.goalBanner = { scorer: scorer ? scorer.name : goalTeam, team: goalTeam, minute, og: ownGoal, until: world.time + MATCH.goalCelebrationSeconds };
    world.commentary = ownGoal
      ? `${minute}' OWN GOAL! ${scorer ? scorer.name : goalTeam} turns it into his own net!`
      : `${minute}' GOAL! ${scorer ? scorer.name : goalTeam} ${world.random.pick(['finds the bottom corner!', 'finishes the cut-back!', 'smashes it home!', 'curls it into the top corner!'])}`;
    world.phase = PHASE_GOAL;
    world.phaseTime = 0;
    world.chargePower = 0;
    events |= EVENT_GOAL;
    return events;
  }

  // Switch control to the Fox nearest the ball, so the human is always in it.
  world.selectControlled();

  // Half time, then full time.
  if (world.half === 1 && minutes >= MATCH.halftimeAtMinutes) {
    // Pin the clock to exactly 45:00: the step that crosses half time
    // overshoots 60 real seconds a touch, and the board must read 45:00.
    world.clockSeconds = MATCH.realSecondsFull / 2;
    world.phase = PHASE_HALFTIME;
    world.phaseTime = 0;
    events |= EVENT_HALFTIME;
    return events;
  }
  if (world.clockSeconds >= MATCH.realSecondsFull) {
    world.phase = PHASE_FULLTIME;
    world.phaseTime = 0;
    events |= EVENT_FULLTIME;
  }

  return events;
}
