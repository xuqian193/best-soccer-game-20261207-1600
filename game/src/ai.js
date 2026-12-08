// Team AI: off-ball runs, pressing, tackling and the goalkeeper.
// Every decision returns a steering wish {dirX, dirY, sprint, act} that the
// world step turns into movement, a pass, a shot or a tackle. No DOM here.
import { AI, DIFFICULTY, GOAL, KEEPER, PHYSICS, PITCH, PITCH_CENTRE } from './config.js';
import { dist } from './physics.js';

/** The difficulty entry for this world; unknown names fall back to Normal. */
export function difficultySettings(world) {
  return DIFFICULTY[world.difficulty] || DIFFICULTY.normal;
}

/** Which way this team attacks right now: +1 toward the right goal, -1 left. */
export function attackSign(world, team) {
  return world.attackLeft === team ? -1 : 1;
}

/** The goal this team is attacking: its centre and its goal-line x. */
export function attackGoal(world, team) {
  const sign = attackSign(world, team);
  return {
    x: sign > 0 ? PITCH.right : PITCH.left,
    y: PITCH_CENTRE.y,
    sign,
  };
}

/** The goal this team is defending. */
export function defendGoal(world, team) {
  return attackGoal(world, team === 'FOX' ? 'SHK' : 'FOX');
}

/**
 * ballHeadingForGoal: is this ball flying at `goal`'s mouth? Projects the ball
 * to the goal line from its velocity, so a slow diagonal shot at the far post
 * counts — and a ball flying wide or over the bar does not. `goal` is an
 * attackGoal/defendGoal result ({x, sign}).
 */
export function ballHeadingForGoal(ball, goal) {
  const towardGoal = (goal.sign < 0 && ball.vx < 0) || (goal.sign > 0 && ball.vx > 0);
  if (!towardGoal || ball.vx === 0 || ball.z >= GOAL.crossbarZ) return null;
  const t = (goal.x - ball.x) / ball.vx;
  if (t < 0 || t > 1.2) return null; // arrives too late for a dive to matter
  const yAtLine = ball.y + ball.vy * t;
  if (Math.abs(yAtLine - PITCH_CENTRE.y) >= GOAL.halfHeight + 6) return null;
  return { t, yAtLine };
}

/**
 * shotQuality: how good a shot from `shooter`'s boots looks right now, 5..97.
 * Render-only — the shot itself is decided by shootBall, never by this number.
 * Closer, straighter and less pressed is better.
 */
export function shotQuality(world, shooter) {
  const goal = attackGoal(world, shooter.team);
  const goalDist = dist(shooter.x, shooter.y, goal.x, goal.y);
  const angle = Math.abs(Math.atan2(PITCH_CENTRE.y - shooter.y, goal.x - shooter.x));
  const otherTeam = shooter.team === 'FOX' ? 'SHK' : 'FOX';
  const { distance: pressDist } = nearestToBall(world, otherTeam);
  const pressure = Math.max(0, 120 - pressDist) / 120;
  const q = 0.55 + 0.45 * (1 - Math.min(goalDist, 1000) / 1000) - angle * 0.25 - pressure * 0.25;
  return Math.max(5, Math.min(97, Math.round(q * 100)));
}


/** Formation home for a shirt: spread across the pitch behind the ball. */
export function formationSpot(world, player) {
  const sign = attackSign(world, player.team);
  const cx = PITCH_CENTRE.x;
  const cy = PITCH_CENTRE.y;
  const w = PITCH.right - PITCH.left;
  const h = PITCH.bottom - PITCH.top;
  const back = -sign; // toward our own goal
  switch (player.role) {
    case 'GK':
      return { x: cx + back * w * 0.46, y: cy };
    case 'DF':
      return {
        x: cx + back * w * 0.30,
        y: cy + (player.number === 2 ? -1 : 1) * h * 0.26,
      };
    case 'MF':
      return { x: cx + back * w * 0.08, y: cy + h * 0.12 };
    default: // FW
      return { x: cx - back * w * 0.16, y: cy - h * 0.1 };
  }
}

/**
 * makeOffBallRun: a teammate without the ball sprints into space ahead of the
 * play — wide when the attack builds, through the middle when a pass is on —
 * and reports the run as an arrow the renderer draws.
 */
export function makeOffBallRun(world, player) {
  const sign = attackSign(world, player.team);
  const ball = world.ball;
  const hasBall = ball.lastTouch === player.team;
  const spot = formationSpot(world, player);
  let tx = spot.x;
  let ty = spot.y;
  if (hasBall) {
    // Push up and wide: drag a defender away and open a lane.
    const lane = player.number % 2 === 0 ? -1 : 1;
    tx = ball.x + sign * 190;
    ty = ball.y + lane * 150;
    if (player.role === 'FW') {
      tx = ball.x + sign * 260;
      ty = PITCH_CENTRE.y + lane * 60;
    }
  } else {
    // Drift toward the ball's side so a switch of play finds us.
    tx = spot.x + (ball.x - PITCH_CENTRE.x) * 0.25;
    ty = spot.y + (ball.y - PITCH_CENTRE.y) * 0.3;
  }
  tx = Math.max(PITCH.left + 20, Math.min(PITCH.right - 20, tx));
  ty = Math.max(PITCH.top + 20, Math.min(PITCH.bottom - 20, ty));
  const d = dist(player.x, player.y, tx, ty);
  const running = hasBall && d > 40;
  if (running) {
    // The drawn arrow is a hint, not the run itself: cap it at 120 px so the
    // arrows never tangle into a knot over the play — and keep exactly one
    // arrow per player, the latest, updating it in place. Pushing a fresh
    // arrow every step used to pile 30+ yellow arrows into a fan over the
    // play; now the screen holds at most one arrow per runner.
    const arrowLen = Math.min(d, 120);
    const ax = player.x + ((tx - player.x) / d) * arrowLen;
    const ay = player.y + ((ty - player.y) / d) * arrowLen;
    const existing = world.runArrows.find((a) => a.player === player);
    if (existing) {
      existing.x = player.x;
      existing.y = player.y;
      existing.tx = ax;
      existing.ty = ay;
      existing.until = world.time + 0.6;
    } else {
      world.runArrows.push({
        player,
        x: player.x, y: player.y,
        tx: ax, ty: ay,
        until: world.time + 0.6,
      });
    }
  }
  return {
    dirX: tx - player.x,
    dirY: ty - player.y,
    sprint: running,
    act: null,
    running,
  };
}

/**
 * pressTackle: a defender lunges at the ball carrier. On a win the ball pops
 * loose; on a miss the tackler is flat-footed for a second (cooldown).
 * Any lunge costs 0.6–1.1 s of cooldown — even one that never reaches the
 * carrier — so spamming the tackle button leaves the tackler behind the play.
 * Returns 'steal' | 'miss' | null.
 */
export function pressTackle(world, defender) {
  if (defender.tackleCooldown > 0 || defender.stunned > 0) return null;
  // Right after a kickoff the taker's team has two seconds to settle: nobody
  // may tackle the ball away before the play has even started.
  if (world.time - (world.kickoffAt || 0) < 2) return null;
  const ball = world.ball;
  const carrier = world.ballCarrier();
  if (!carrier || carrier.team === defender.team) return null;
  const d = dist(defender.x, defender.y, ball.x, ball.y);
  if (d > PHYSICS.tackleRadius + 8) {
    // A lunge from too far away: it never reaches, but it still costs.
    if (d <= 120) defender.tackleCooldown = 0.6 + world.random.range(0, 0.5);
    return null;
  }
  defender.tackleCooldown = 0.6 + world.random.range(0, 0.5);
  // A tackle from behind the carrier is much harder to win: the tackler has
  // to reach around the ball, and the carrier shields it with his body.
  const toDefX = defender.x - carrier.x;
  const toDefY = defender.y - carrier.y;
  const toDefLen = Math.hypot(toDefX, toDefY) || 1;
  const facingX = Math.cos(carrier.facing);
  const facingY = Math.sin(carrier.facing);
  const fromBehind = (toDefX * facingX + toDefY * facingY) / toDefLen < -0.2;
  const win = world.random.chance(fromBehind ? PHYSICS.stealChance * 0.5 : PHYSICS.stealChance);
  if (win) {
    // The ball pops loose in front of the tackler — away from the goal he is
    // defending, never into it. Popping it in the carrier's direction would
    // hand the attacker a goal off his own tackle.
    const goal = defendGoal(world, defender.team);
    const away = goal.sign < 0 ? 0 : Math.PI;
    const pop = away + world.random.range(-0.9, 0.9);
    ball.vx = Math.cos(pop) * 260;
    ball.vy = Math.sin(pop) * 260;
    ball.isShot = false; // a popped-loose ball is not a shot at goal
    ball.lastTouch = defender.team;
    ball.lastTouchPlayer = defender;
    defender.tackleFlash = 0.25;
    return 'steal';
  }
  defender.stunned = 1.0; // a failed lunge leaves the tackler behind the play
  defender.tackleFlash = 0.25;
  return 'miss';
}

/**
 * keeperCarrying: is the keeper actually carrying the ball — glued to his feet
 * by the dribble, not merely standing next to a fast ball? ballCarrier() alone
 * is proximity: a ball flying past the keeper at 400 counts as "his" by
 * distance, and acting on that would make him pass a shot away. The trap
 * conditions are dribbleBall's: within reach, slow (under 320) and on the
 * ground.
 */
function keeperCarrying(world, keeper) {
  const ball = world.ball;
  return world.ballCarrier() === keeper
    && Math.hypot(ball.vx, ball.vy) < 320 && ball.z < 14;
}

/**
 * goalkeeperDive: when a ball is actually flying at the keeper's goal, the
 * keeper throws himself sideways at the ball's line. A save deflects the ball
 * wide; a dive that arrives too late is a goal. The trigger is the ball's
 * trajectory — where it will cross the goal line — not a sideways-speed
 * threshold, so a slow diagonal shot at the far post still draws a dive.
 * A keeper never dives at his own team's ball: no jumping at a back-pass.
 * Returns 'save' | 'dive' | null.
 */
export function goalkeeperDive(world, keeper) {
  const ball = world.ball;
  const goal = defendGoal(world, keeper.team);
  const flight = ballHeadingForGoal(ball, goal);
  if (!flight) return null;
  if (keeper.diveTimer > 0) return 'dive';
  // A keeper carrying the ball toward his own goal is not a threat: a carried
  // ball can never be walked over the line (world.js blocks it), so diving at
  // it only releases the dribble — and the ball then drifts over the line off
  // the keeper's own touch. That was the last own-goal mechanism: the keeper
  // diving at a ball he himself had just collected from a back-pass.
  if (keeperCarrying(world, keeper)) return null;
  // An opponent's ball is always a shot to save. Our own team's ball is a
  // back-pass the keeper collects by standing there — unless it is heading
  // for the mouth away from him, in which case it is an own goal in the
  // making and he dives for it like any shot.
  if (ball.lastTouch && ball.lastTouch === keeper.team
    && Math.abs(flight.yAtLine - keeper.y) < 40) return null;

  const shotDistance = dist(ball.x, ball.y, goal.x, goal.y);
  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  let saveChance = KEEPER.baseSave;
  if (shotDistance < 150) saveChance += KEEPER.closeRangeBonus;
  if (shotDistance > 300) saveChance += KEEPER.longRangeBonus;
  if (ballSpeed < 700) saveChance += KEEPER.slowShotBonus;
  keeper.diveTimer = 0.55;
  keeper.diving = true;
  // The dive carries the keeper across the mouth toward the ball's line.
  keeper.diveDir = flight.yAtLine > keeper.y ? 1 : -1;
  keeper.saveRoll = world.random.next();
  keeper.saveChance = Math.max(0.08, Math.min(0.92, saveChance));
  return 'dive';
}

/** Steer a keeper: hold the line between the ball and the goal, dive when told. */
export function keeperSteer(world, keeper) {
  const ball = world.ball;
  const goal = defendGoal(world, keeper.team);
  if (keeper.diveTimer > 0) {
    // Track the ball while diving: a dive in one fixed direction for a
    // fixed time overshoots the ball's line, so by the time the ball arrives
    // the keeper has flown ninety pixels past it and can never meet it.
    const dy = ball.y - keeper.y;
    return {
      dirX: 0,
      dirY: Math.abs(dy) < 8 ? 0 : Math.sign(dy),
      sprint: true,
      act: null,
      diving: true,
    };
  }
  // Distribute at once: a keeper who has collected the ball passes it out to
  // a team-mate upfield. Standing on it by his own line invites a tackle —
  // and carrying it toward the line invites an own goal — so he never holds
  // it. This comes before meeting a pass: a keeper already carrying the ball
  // has nothing left to meet.
  if (keeperCarrying(world, keeper)) {
    const target = attackGoal(world, keeper.team);
    return {
      dirX: 0, dirY: 0, sprint: false,
      act: 'pass', aimX: target.x, aimY: PITCH_CENTRE.y,
      diving: false,
    };
  }
  // Meet a team-mate's back-pass: when our own team has passed to the
  // keeper, he runs out to meet the ball instead of standing on his line
  // watching it roll past him into the net. Without this, a pressed
  // team-mate's "safe" ball became an own goal (see decidePlayer below).
  if (world.passTarget && world.passTarget.player === keeper
    && world.time < world.passTarget.until
    && ball.lastTouch === keeper.team && !ball.isShot) {
    return {
      dirX: ball.x + ball.vx * 0.25 - keeper.x,
      dirY: ball.y + ball.vy * 0.25 - keeper.y,
      sprint: true,
      act: null,
      diving: false,
    };
  }
  // Rush out: an opponent carrying the ball down the middle toward our goal
  // gets closed down before he can walk it in — a keeper who only holds his
  // line never stops a dribble. A fast ball is a shot, not a carry: that is
  // the dive's job. Wide of the corridor, the keeper holds his line.
  const carrier = world.ballCarrier();
  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  if (carrier && carrier.team !== keeper.team && ballSpeed < 400
    && Math.abs(carrier.y - PITCH_CENTRE.y) < GOAL.halfHeight + 80
    && dist(carrier.x, carrier.y, goal.x, goal.y) < 240) {
    return {
      dirX: ball.x - keeper.x,
      dirY: ball.y - keeper.y,
      sprint: true,
      act: null,
      diving: false,
    };
  }
  // Stand a few steps off the line, shading toward the ball.
  const gx = goal.x + (goal.sign < 0 ? 26 : -26);
  const gy = PITCH_CENTRE.y + (ball.y - PITCH_CENTRE.y) * 0.32;
  return {
    dirX: gx - keeper.x,
    dirY: gy - keeper.y,
    sprint: false,
    act: null,
    diving: false,
  };
}

/** The nearest player of `team` to the ball, for the press. `exclude` (usually
 * the human-controlled player) never counts: the AI must press on its own. */
export function nearestToBall(world, team, exclude = null) {
  let best = null;
  let bestD = Infinity;
  for (const p of world.players) {
    if (p.team !== team || p.role === 'GK' || p === exclude) continue;
    const d = dist(p.x, p.y, world.ball.x, world.ball.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return { player: best, distance: bestD };
}

/** The two nearest outfield players of `team` to the ball: the presser and
 * the cover man. `exclude` (the human) never counts as either. */
export function pressPair(world, team, exclude = null) {
  let first = null;
  let firstD = Infinity;
  let second = null;
  let secondD = Infinity;
  for (const p of world.players) {
    if (p.team !== team || p.role === 'GK' || p === exclude) continue;
    const d = dist(p.x, p.y, world.ball.x, world.ball.y);
    if (d < firstD) {
      second = first;
      secondD = firstD;
      first = p;
      firstD = d;
    } else if (d < secondD) {
      second = p;
      secondD = d;
    }
  }
  return { first, firstD, second, secondD };
}

/**
 * Decide one AI player's wish for this step. The controlled player (the human)
 * is never decided here. Returns {dirX, dirY, sprint, act} where act is
 * 'pass' | 'shoot' | 'tackle' | null.
 */
export function decidePlayer(world, player) {
  const ball = world.ball;
  const sign = attackSign(world, player.team);
  const hasBall = ball.lastTouch === player.team;
  const carrier = world.ballCarrier();
  const iAmCarrier = carrier === player;

  if (player.role === 'GK') return keeperSteer(world, player);

  if (player.stunned > 0) return { dirX: 0, dirY: 0, sprint: false, act: null };

  if (!hasBall) {
    // Defending: the closest AI outfield player presses — the human never
    // counts, so the AI teammates defend on their own — and the next one
    // covers, dropping goal-side of the ball instead of jogging upfield.
    const { first: presser, firstD: distance, second, secondD } = pressPair(world, player.team, world.controlled);
    if (presser === player && distance < AI.pressDistance) {
      const tackle = pressTackle(world, player);
      return {
        dirX: ball.x - player.x,
        dirY: ball.y - player.y,
        sprint: distance > 60,
        act: tackle === 'steal' ? 'steal' : null,
      };
    }
    if (presser === player) {
      return {
        dirX: ball.x - player.x,
        dirY: ball.y - player.y,
        sprint: false,
        act: null,
      };
    }
    // Second man in: when the cover man is close to the carrier he presses
    // too, so a carrier faces two tacklers instead of jogging past one.
    if (second === player && secondD < 140) {
      const tackle = pressTackle(world, player);
      return {
        dirX: ball.x - player.x,
        dirY: ball.y - player.y,
        sprint: secondD > 60,
        act: tackle === 'steal' ? 'steal' : null,
      };
    }
    if (second === player && secondD < AI.pressDistance * 1.4) {
      // Cover: hold a spot goal-side of the ball, between it and our goal.
      const goal = defendGoal(world, player.team);
      const coverX = ball.x + (goal.x - ball.x) * 0.3;
      const coverY = ball.y + (goal.y - ball.y) * 0.3;
      return {
        dirX: coverX - player.x,
        dirY: coverY - player.y,
        sprint: secondD > 140,
        act: null,
      };
    }
    return makeOffBallRun(world, player);
  }

  // Our ball.
  if (iAmCarrier) {
    const goal = attackGoal(world, player.team);
    const goalDist = dist(player.x, player.y, goal.x, goal.y);
    const angle = Math.abs(Math.atan2(PITCH_CENTRE.y - player.y, goal.x - player.x));
    // How close is the nearest presser? A hard press means pass, not shoot.
    const otherTeam = player.team === 'FOX' ? 'SHK' : 'FOX';
    const { distance: pressDist } = nearestToBall(world, otherTeam);
    if (pressDist < 60 && world.random.chance(0.65)) {
      // Hard pressed: play it safe — back to a team-mate, not forward into
      // the press. The ball moves faster than any chaser. The "safe" ball is
      // aimed at the keeper's feet, never at our own goal: aiming at the goal
      // mouth used to pick the keeper as receiver and then roll straight past
      // him — he never ran to meet it — for an own goal.
      const keeper = world.players.find((p) => p.team === player.team && p.role === 'GK');
      return {
        dirX: 0, dirY: 0, sprint: false, act: 'pass',
        aimX: keeper ? keeper.x : defendGoal(world, player.team).x,
        aimY: keeper ? keeper.y : PITCH_CENTRE.y,
      };
    }
    // Shoot when close and roughly facing the goal — but not every step: a
    // shot costs a 2.5–4.5 s decision cooldown, and a presser nearby makes
    // the carrier likelier to hold the ball than to fire. On Hard the Sharks
    // pull the trigger more often; the Foxes always shoot at the Normal rate.
    const shootScale = player.team === 'SHK' ? difficultySettings(world).shoot : 1;
    if (goalDist < AI.shootDistance && angle < AI.shootAngle
      && !(player.shootCooldown > 0)
      && world.random.chance(Math.min(0.9, (pressDist < 120 ? 0.3 : 0.5) * shootScale))) {
      return { dirX: 0, dirY: 0, sprint: false, act: 'shoot' };
    }
    // Pass when a presser is close and a teammate is open.
    if (pressDist < 70 && world.random.chance(0.6)) {
      return { dirX: 0, dirY: 0, sprint: false, act: 'pass' };
    }
    // Otherwise carry it up the pitch.
    return {
      dirX: sign,
      dirY: (PITCH_CENTRE.y - player.y) * 0.004,
      sprint: goalDist > 320,
      act: null,
    };
  }

  // The pass receiver runs to meet the ball. A pass is only as good as its
  // reception: if the lit-up receiver keeps running his off-ball route, the
  // ball rolls loose and the fastest chaser — usually the human — picks it
  // up for free in front of our goal.
  if (player.receiveGlow > 0) {
    return {
      dirX: ball.x + ball.vx * 0.25 - player.x,
      dirY: ball.y + ball.vy * 0.25 - player.y,
      sprint: true,
      act: null,
    };
  }

  // Loose ball, our touch: the nearest team-mate goes and gets it instead
  // of running upfield and leaving it to the press.
  if (!carrier) {
    const mates = world.players.filter((p) => p.team === player.team && p.role !== 'GK');
    const nearest = mates.reduce((a, b) =>
      (dist(a.x, a.y, ball.x, ball.y) < dist(b.x, b.y, ball.x, ball.y) ? a : b));
    if (nearest === player) {
      return {
        dirX: ball.x + ball.vx * 0.25 - player.x,
        dirY: ball.y + ball.vy * 0.25 - player.y,
        sprint: true,
        act: null,
      };
    }
  }

  return makeOffBallRun(world, player);
}
