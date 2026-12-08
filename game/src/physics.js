// Ball and player physics: friction, height (a shot can rise), post bounces,
// goal-line detection and the dribble that glues a slow ball to a player's feet.
// Pure functions, no DOM — the node tests import this file directly.
import { GOAL, GOAL_LINE_LEFT, GOAL_LINE_RIGHT, PHYSICS, PITCH, PITCH_CENTRE } from './config.js';

const POSTS = [
  { x: GOAL_LINE_LEFT, y: PITCH_CENTRE.y - GOAL.halfHeight },
  { x: GOAL_LINE_LEFT, y: PITCH_CENTRE.y + GOAL.halfHeight },
  { x: GOAL_LINE_RIGHT, y: PITCH_CENTRE.y - GOAL.halfHeight },
  { x: GOAL_LINE_RIGHT, y: PITCH_CENTRE.y + GOAL.halfHeight },
];

export function makeBall() {
  return {
    x: PITCH_CENTRE.x, y: PITCH_CENTRE.y, z: 0,
    vx: 0, vy: 0, vz: 0,
    lastTouch: null, // 'FOX' | 'SHK' | null
    lastTouchPlayer: null, // the player object that touched it last, if any
    isShot: false, // true while the ball is a live shot at goal (see shootBall)
    trail: [], // recent positions, for the speed streak the renderer draws
  };
}

export function makePlayer(team, role, number, x, y) {
  return {
    team, role, number,
    x, y, vx: 0, vy: 0,
    facing: team === 'FOX' ? 0 : Math.PI,
    stamina: 100,
    exhausted: false,
    sprinting: false,
    speed: 0,
  };
}

/** Distance between two points. */
export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Which team scored, if the ball has crossed a goal line inside the mouth and
 * under the crossbar: the left goal is the one the team attacking left scores in.
 * Returns 'FOX', 'SHK' or null. `attackLeft` is the key of the team attacking left.
 * An unknown `attackLeft` scores for nobody — never an invented team name.
 */
export function checkGoal(ball, attackLeft) {
  if (attackLeft !== 'FOX' && attackLeft !== 'SHK') return null;
  const inMouth = Math.abs(ball.y - PITCH_CENTRE.y) < GOAL.halfHeight - 2;
  if (!inMouth || ball.z >= GOAL.crossbarZ) return null;
  if (ball.x - PHYSICS.ballRadius < GOAL_LINE_LEFT) return attackLeft;
  if (ball.x + PHYSICS.ballRadius > GOAL_LINE_RIGHT) return attackLeft === 'FOX' ? 'SHK' : 'FOX';
  return null;
}

/** Bounce the ball off the four posts; returns true when a post was hit. */
export function bouncePosts(ball) {
  let hit = false;
  for (const post of POSTS) {
    const dx = ball.x - post.x;
    const dy = ball.y - post.y;
    const d = Math.hypot(dx, dy);
    const min = PHYSICS.ballRadius + GOAL.postRadius;
    if (d > 0 && d < min && ball.z < GOAL.crossbarZ) {
      const nx = dx / d;
      const ny = dy / d;
      const into = ball.vx * nx + ball.vy * ny;
      if (into < 0) {
        ball.vx -= (1 + PHYSICS.postBounce) * into * nx;
        ball.vy -= (1 + PHYSICS.postBounce) * into * ny;
        hit = true;
      }
      ball.x = post.x + nx * min;
      ball.y = post.y + ny * min;
    }
  }
  if (hit) ball.postHit = true;
  return hit;
}

/** Advance the ball one step: friction, height, walls, posts. */
export function stepBall(ball, dt) {
  const damp = Math.exp(-PHYSICS.ballFriction * dt);
  ball.vx *= damp;
  ball.vy *= damp;
  if (Math.hypot(ball.vx, ball.vy) < PHYSICS.ballStopSpeed) {
    ball.vx = 0;
    ball.vy = 0;
  }
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.vz -= PHYSICS.gravityZ * dt;
  ball.z += ball.vz * dt;
  if (ball.z < 0) {
    ball.z = 0;
    ball.vz = 0;
  }
  if (ball.z > PHYSICS.maxBallZ) ball.z = PHYSICS.maxBallZ;

  // Touchlines and the goal lines outside the mouth: the ball stays in play.
  const inMouth = Math.abs(ball.y - PITCH_CENTRE.y) < GOAL.halfHeight;
  const r = PHYSICS.ballRadius;
  if (ball.y < PITCH.top + r) {
    ball.y = PITCH.top + r;
    ball.vy = Math.abs(ball.vy) * 0.6;
  }
  if (ball.y > PITCH.bottom - r) {
    ball.y = PITCH.bottom - r;
    ball.vy = -Math.abs(ball.vy) * 0.6;
  }
  if (!inMouth || ball.z >= GOAL.crossbarZ) {
    if (ball.x < PITCH.left + r) {
      ball.x = PITCH.left + r;
      ball.vx = Math.abs(ball.vx) * 0.6;
    }
    if (ball.x > PITCH.right - r) {
      ball.x = PITCH.right - r;
      ball.vx = -Math.abs(ball.vx) * 0.6;
    }
  } else {
    // Inside the mouth the net catches the ball: it stops at the back of the net.
    if (ball.x < PITCH.left - GOAL.depth) {
      ball.x = PITCH.left - GOAL.depth;
      ball.vx = Math.abs(ball.vx) * 0.25;
    }
    if (ball.x > PITCH.right + GOAL.depth) {
      ball.x = PITCH.right + GOAL.depth;
      ball.vx = -Math.abs(ball.vx) * 0.25;
    }
  }
  bouncePosts(ball);

  ball.trail.unshift({ x: ball.x, y: ball.y });
  if (ball.trail.length > 10) ball.trail.pop();
}

/** Kick the ball from (x, y) toward (tx, ty) at `speed`, with optional lift. */
export function kickBall(ball, x, y, tx, ty, speed, lift = 0, team = null) {
  const dx = tx - x;
  const dy = ty - y;
  const len = Math.hypot(dx, dy) || 1;
  ball.vx = (dx / len) * speed;
  ball.vy = (dy / len) * speed;
  ball.vz = lift;
  ball.spin = 0; // a pass flies straight; shootBall adds curl afterwards
  // A kick is a pass or a deflection until shootBall says otherwise: a ball
  // that was a shot stops being one the moment it is passed or cleared, so a
  // keeper's stop on it is never counted as a save (see world.js).
  ball.isShot = false;
  if (team) ball.lastTouch = team;
  ball.trail.length = 0;
}

/**
 * Move a player toward a direction vector with acceleration, and clamp them to
 * the pitch (goalkeepers may step a little into their own net). Returns the
 * speed actually reached. `topSpeed` is already stamina-adjusted by the caller.
 */
export function movePlayer(player, dirX, dirY, dt, topSpeed) {
  const len = Math.hypot(dirX, dirY);
  if (len > 0.01) {
    const tx = (dirX / len) * topSpeed;
    const ty = (dirY / len) * topSpeed;
    player.vx += (tx - player.vx) * Math.min(1, (PHYSICS.accel / topSpeed) * dt);
    player.vy += (ty - player.vy) * Math.min(1, (PHYSICS.accel / topSpeed) * dt);
    player.facing = Math.atan2(dirY, dirX);
  } else {
    player.vx *= Math.exp(-8 * dt);
    player.vy *= Math.exp(-8 * dt);
    if (Math.hypot(player.vx, player.vy) < 4) {
      player.vx = 0;
      player.vy = 0;
    }
  }
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  const margin = player.role === 'GK' ? GOAL.depth + 6 : 0;
  player.x = Math.max(PITCH.left - margin, Math.min(PITCH.right + margin, player.x));
  player.y = Math.max(PITCH.top, Math.min(PITCH.bottom, player.y));
  player.speed = Math.hypot(player.vx, player.vy);
  return player.speed;
}

/**
 * Dribble: a slow ball at a moving player's feet follows just ahead of them,
 * so carrying the ball is slower than running free (PHYSICS.dribbleSpeed caps
 * the carrier in the world step). Returns true when the ball is being carried.
 */
export function dribbleBall(ball, player, dt) {
  const d = dist(ball.x, ball.y, player.x, player.y);
  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  if (d < PHYSICS.playerRadius + PHYSICS.ballRadius + 4 && ball.z < 14 && ballSpeed < 320) {
    const lead = 14;
    const fx = Math.cos(player.facing);
    const fy = Math.sin(player.facing);
    const targetX = player.x + fx * lead;
    const targetY = player.y + fy * lead;
    ball.x += (targetX - ball.x) * Math.min(1, 18 * dt);
    ball.y += (targetY - ball.y) * Math.min(1, 18 * dt);
    ball.vx = player.vx * 0.9;
    ball.vy = player.vy * 0.9;
    return true;
  }
  return false;
}

/** Soft body collision between two players: push them apart, no bounce. */
export function separatePlayers(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = PHYSICS.playerRadius * 2;
  if (d > 0.01 && d < min) {
    const push = (min - d) / 2;
    const nx = dx / d;
    const ny = dy / d;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
  }
}
