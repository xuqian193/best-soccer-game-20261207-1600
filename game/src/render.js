// Everything on screen: the stands and crowd, the marked pitch, the goals with
// nets, the players and the oversized ball, the scoreboard, the power and
// stamina bars, and every screen from title to full time. Canvas 2D only.
import {
  CANVAS, COLOURS, CROWD, DIFFICULTY, GOAL, MATCH, PHYSICS, PITCH, PITCH_CENTRE, STADIUM,
  GAME_TITLE, TEAMS,
} from './config.js';
import { createRandom } from './random.js';
import { shotQuality } from './ai.js';
import { formatClock } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'play';
export const SCREEN_GOAL = 'goal';
export const SCREEN_HALFTIME = 'halftime';
export const SCREEN_FULLTIME = 'fulltime';
export const SCREEN_PAUSED = 'paused';

const FONT = 'Arial, Helvetica, sans-serif';

export function createRenderer(canvas) {
  canvas.width = CANVAS.width;
  canvas.height = CANVAS.height;
  const ctx = canvas.getContext('2d');

  // The crowd is fixed for the session: seeded dots around the whole ground.
  // The stands split into a home end (Fox orange) and an away end (Shark
  // teal), with a neutral strip down the middle and a little neutral colour
  // sprinkled through both blocks — two ends, not random confetti.
  const crowdRandom = createRandom(20261207);
  const crowd = [];
  const standGap = CROWD.gap;
  function crowdColour(x, y) {
    if (crowdRandom.next() < 0.12) return crowdRandom.pick(CROWD.neutral);
    let home;
    let mid;
    if (y < 92 || y > 628) {
      home = x < 640; // top/bottom stands split left/right
      mid = x > 560 && x < 720;
    } else {
      home = y < 360; // side stands split top/bottom
      mid = y > 300 && y < 420;
    }
    if (mid && crowdRandom.next() < 0.6) return crowdRandom.pick(CROWD.neutral);
    return crowdRandom.pick(home ? CROWD.home : CROWD.away);
  }
  function crowdRow(y, x0, x1, t0, t1) {
    for (let x = x0; x <= x1; x += standGap) {
      crowd.push({
        x: x + crowdRandom.range(-3, 3),
        y: y + crowdRandom.range(-3, 3),
        colour: crowdColour(x, y),
        t: t0 + ((x - x0) / (x1 - x0)) * (t1 - t0),
      });
    }
  }
  // Top and bottom stands only: the side columns were the noisiest thing on
  // the screen and carried no information. The dots sit at 30% strength so
  // the pitch, not the stands, is the brightest thing in the frame.
  for (let row = 0; row < CROWD.rows; row += 1) {
    const yTop = 14 + row * 16;
    const yBottom = 700 - row * 16;
    crowdRow(yTop, 16, 1264, 0, 0.25);
    crowdRow(yBottom, 16, 1264, 0.5, 0.75);
  }

  function drawStands(fx) {
    ctx.fillStyle = COLOURS.stand;
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
    ctx.fillStyle = COLOURS.standEdge;
    ctx.fillRect(0, 0, CANVAS.width, 8);
    ctx.fillRect(0, CANVAS.height - 8, CANVAS.width, 8);
    ctx.save();
    ctx.globalAlpha = 0.3;
    for (const dot of crowd) {
      const lift = fx.crowdLift(dot.t);
      ctx.fillStyle = dot.colour;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y - lift, CROWD.dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPitch() {
    // Mown stripes.
    const stripeW = (PITCH.right - PITCH.left) / 12;
    for (let i = 0; i < 12; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? COLOURS.grassA : COLOURS.grassB;
      ctx.fillRect(PITCH.left + i * stripeW, PITCH.top, stripeW + 1, PITCH.bottom - PITCH.top);
    }
    ctx.strokeStyle = COLOURS.line;
    ctx.lineWidth = 3;
    ctx.strokeRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    // Halfway line, centre circle and spot.
    ctx.beginPath();
    ctx.moveTo(PITCH_CENTRE.x, PITCH.top);
    ctx.lineTo(PITCH_CENTRE.x, PITCH.bottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH_CENTRE.x, PITCH_CENTRE.y, 78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = COLOURS.line;
    ctx.beginPath();
    ctx.arc(PITCH_CENTRE.x, PITCH_CENTRE.y, 4, 0, Math.PI * 2);
    ctx.fill();
    // Penalty boxes, six-yard boxes, arcs and spots, both ends.
    for (const side of [-1, 1]) {
      const gx = side < 0 ? PITCH.left : PITCH.right;
      const dir = -side;
      const boxW = 132;
      const boxH = 300;
      const sixW = 58;
      const sixH = 170;
      ctx.strokeRect(
        side < 0 ? gx : gx - boxW,
        PITCH_CENTRE.y - boxH / 2, boxW, boxH,
      );
      ctx.strokeRect(
        side < 0 ? gx : gx - sixW,
        PITCH_CENTRE.y - sixH / 2, sixW, sixH,
      );
      // Penalty spot and arc.
      const spotX = gx + dir * 96;
      ctx.beginPath();
      ctx.arc(spotX, PITCH_CENTRE.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      const arcCx = spotX;
      const startAngle = side < 0 ? -Math.PI / 3.1 : Math.PI - Math.PI / 3.1;
      const endAngle = side < 0 ? Math.PI / 3.1 : Math.PI + Math.PI / 3.1;
      ctx.arc(arcCx, PITCH_CENTRE.y, 62, startAngle, endAngle, side > 0);
      ctx.stroke();
      // Corner arcs: quarter-circles inside the pitch at each corner.
      for (const cy of [PITCH.top, PITCH.bottom]) {
        const top = cy === PITCH.top;
        let start;
        let end;
        if (side < 0 && top) { start = 0; end = Math.PI / 2; }
        else if (side < 0) { start = -Math.PI / 2; end = 0; }
        else if (top) { start = Math.PI / 2; end = Math.PI; }
        else { start = Math.PI; end = (Math.PI * 3) / 2; }
        ctx.beginPath();
        ctx.arc(gx, cy, 18, start, end, false);
        ctx.stroke();
      }
    }
  }

  function drawGoals() {
    for (const side of [-1, 1]) {
      const gx = side < 0 ? PITCH.left : PITCH.right;
      const x0 = side < 0 ? gx - GOAL.depth : gx;
      const y0 = PITCH_CENTRE.y - GOAL.halfHeight;
      // Net: a pale mesh box behind the line.
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x0, y0, GOAL.depth, GOAL.halfHeight * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      for (let x = x0; x <= x0 + GOAL.depth; x += 8) {
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + GOAL.halfHeight * 2);
        ctx.stroke();
      }
      for (let y = y0; y <= y0 + GOAL.halfHeight * 2; y += 8) {
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + GOAL.depth, y);
        ctx.stroke();
      }
      // Frame and posts.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.strokeRect(x0, y0, GOAL.depth, GOAL.halfHeight * 2);
      ctx.fillStyle = '#ffffff';
      for (const py of [y0, y0 + GOAL.halfHeight * 2]) {
        ctx.beginPath();
        ctx.arc(gx, py, GOAL.postRadius + 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawArrow(x, y, tx, ty, colour, width) {
    const angle = Math.atan2(ty - y, tx - x);
    const len = Math.hypot(tx - x, ty - y);
    if (len < 12) return;
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx - Math.cos(angle) * 14, ty - Math.sin(angle) * 14);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - Math.cos(angle - 0.45) * 16, ty - Math.sin(angle - 0.45) * 16);
    ctx.lineTo(tx - Math.cos(angle + 0.45) * 16, ty - Math.sin(angle + 0.45) * 16);
    ctx.closePath();
    ctx.fill();
  }

  /** A verb pill on an arrow's midpoint — PASS, SHOOT — so the line says
   * what it is, not just where it points. Dark pill, white bold text, 28 px:
   * at 20 px the word was unreadable in a 250 px cell, and the pill is the
   * only label the pass lane gets. */
  function drawVerbPill(text, cx, cy) {
    ctx.font = `bold 28px ${FONT}`;
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    roundRect(cx - tw / 2 - 14, cy - 21, tw + 28, 42, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 1);
  }

  function drawPlayer(player, world, now) {
    const team = TEAMS[player.team];
    const isControlled = world.controlled === player;
    const isKeeper = player.role === 'GK';
    const colour = isKeeper ? team.keeper : team.primary;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(player.x, player.y + 12, 13, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Controlled ring: gold, gently pulsing.
    if (isControlled) {
      const pulse = 3 + Math.sin(now / 180) * 1.5;
      ctx.strokeStyle = COLOURS.gold;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(player.x, player.y, 20 + pulse, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Pass-target ring.
    if (world.passTarget && world.passTarget.player === player && world.time < world.passTarget.until) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(player.x, player.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.save();
    // A celebrating scorer bounces a little off the ground.
    const jump = player.celebrating > 0 ? -Math.abs(Math.sin(now / 160)) * 6 : 0;
    ctx.translate(player.x, player.y + jump);
    if (player.celebrating > 0) {
      // Arms wide in a V: the scorer celebrates.
      ctx.strokeStyle = colour;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5, -6);
      ctx.lineTo(-28, -34);
      ctx.moveTo(5, -6);
      ctx.lineTo(28, -34);
      ctx.stroke();
    }
    if (player.slumped) {
      // Beaten: hands on hips, head down. The arms start at the body's edge
      // so they read past the shirt, not under it.
      ctx.strokeStyle = colour;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-11, 2);
      ctx.lineTo(-18, 12);
      ctx.moveTo(11, 2);
      ctx.lineTo(18, 12);
      ctx.stroke();
    }
    ctx.fillStyle = colour;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    if (player.diving) {
      // A white halo behind the flat-out body, so the keeper reads as a
      // shape on the grass at any size instead of a smudge of shirt
      // colour — the old lime shirt vanished into the stripes at cell size.
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fill();
      // Flat out on the ground: a long horizontal body, not a standing circle.
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      // A white outline keeps the body readable on the grass, and the number
      // stays on the shirt even flat out.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(player.number), 0, 0.5);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Facing tick.
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(player.facing) * 8, Math.sin(player.facing) * 8);
      ctx.lineTo(Math.cos(player.facing) * 15, Math.sin(player.facing) * 15);
      ctx.stroke();
      // Shirt number, white on the kit colour.
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(player.number), 0, 0.5);
    }
    ctx.restore();
    // Tackle flash: a white ring when a tackle connects or misses.
    if (player.tackleFlash > 0) {
      ctx.strokeStyle = `rgba(255,255,255,${player.tackleFlash * 3})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(player.x, player.y, 24, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Stunned: stars over a tackler who missed.
    if (player.stunned > 0) {
      ctx.fillStyle = COLOURS.gold;
      ctx.font = `bold 15px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('✦ ✦', player.x, player.y - 26);
    }
    // Stamina bar over the controlled player.
    if (isControlled) {
      const w = 40;
      const frac = player.stamina / 100;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(player.x - w / 2, player.y - 34, w, 6);
      ctx.fillStyle = player.exhausted ? '#ef4444' : frac < 0.35 ? '#f59e0b' : '#22c55e';
      ctx.fillRect(player.x - w / 2, player.y - 34, w * frac, 6);
    }
  }

  function drawBall(ball) {
    // Speed trail: the fading ghosts of where the ball has been.
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > 200) {
      for (let i = 0; i < ball.trail.length; i += 1) {
        const p = ball.trail[i];
        const alpha = 0.22 * (1 - i / ball.trail.length);
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, PHYSICS.ballRadius * (1 - i / (ball.trail.length * 1.6)), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Ground shadow stays on the grass while the ball rises.
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(ball.x, ball.y + 6, PHYSICS.ballRadius - Math.min(5, ball.z * 0.05), 5, 0, 0, Math.PI * 2);
    ctx.fill();
    const by = ball.y - ball.z;
    const scale = 1 + ball.z / 320;
    const r = PHYSICS.ballRadius * scale;
    // A white ring outside the ball, so it reads as one white dot on the
    // grass, in the net, at any size — even a 250 px cell.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ball.x, by, r + 3, 0, Math.PI * 2);
    ctx.stroke();
    // The ball: white with black patches, outlined hard so it reads at speed
    // and at thumbnail size.
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ball.x, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(ball.x, by, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      ctx.beginPath();
      ctx.arc(ball.x + Math.cos(a) * r * 0.62, by + Math.sin(a) * r * 0.62, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawScoreboard(world, screen) {
    const barW = 540;
    const barH = 86;
    const x0 = (CANVAS.width - barW) / 2;
    const y0 = 4;
    ctx.fillStyle = 'rgba(16,24,32,0.92)';
    ctx.strokeStyle = COLOURS.boardEdge;
    ctx.lineWidth = 2;
    roundRect(x0, y0, barW, barH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.textBaseline = 'middle';
    // Team names and the big score.
    ctx.font = `bold 30px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = TEAMS.FOX.primary;
    ctx.fillText('FOX', x0 + 150, y0 + 26);
    ctx.textAlign = 'left';
    ctx.fillStyle = TEAMS.SHK.primary;
    ctx.fillText('SHK', x0 + barW - 150, y0 + 26);
    ctx.font = `bold 52px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${world.score.FOX} – ${world.score.SHK}`, CANVAS.width / 2, y0 + 28);
    // Clock, half and ground, big enough to read when shrunk. At full time
    // the sub-line says FULL TIME — not a second copy of the half and clock.
    // The ground name used to sit on the right; it reads as noise at cell
    // size, so the right half of the sub-line stays empty.
    ctx.font = `bold 32px ${FONT}`;
    ctx.fillText(formatClock(world.clockSeconds, world.half), CANVAS.width / 2, y0 + 66);
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillStyle = COLOURS.dimText;
    ctx.textAlign = 'left';
    ctx.fillText(
      screen === SCREEN_FULLTIME ? 'FULL TIME'
        : world.half === 1 ? '1ST HALF' : '2ND HALF',
      x0 + 16, y0 + 66,
    );
  }

  function drawPowerBar(world) {
    if (world.chargePower <= 0.02) return;
    const w = 280;
    const h = 20;
    const x0 = (CANVAS.width - w) / 2;
    const y0 = CANVAS.height - 64;
    // The bar and the shot-quality pill only: the 15 px "release to shoot"
    // label was noise at cell size, and the title screen already teaches the
    // key.
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRect(x0 - 10, y0 - 8, w + 20, h + 16, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x0, y0, w, h);
    const grad = ctx.createLinearGradient(x0, 0, x0 + w, 0);
    grad.addColorStop(0, '#facc15');
    grad.addColorStop(0.6, '#f97316');
    grad.addColorStop(1, '#dc2626');
    ctx.fillStyle = grad;
    ctx.fillRect(x0, y0, w * world.chargePower, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, y0, w, h);
    // The bar is the charge, not the shot: label it CHARGE with its own
    // number, so the 90% charge and the SHOT % quality pill beside the bar
    // never read as two numbers for the same thing.
    const chargeLabel = `CHARGE ${Math.round(world.chargePower * 100)}%`;
    ctx.font = `bold 18px ${FONT}`;
    const cw = ctx.measureText(chargeLabel).width;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRect(x0 - 16 - cw - 16, y0 - 4, cw + 16, h + 8, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(chargeLabel, x0 - 24, y0 + h / 2);
    // Shot quality, from distance, angle and pressure — beside the bar, so the
    // player can see what the shot is worth before letting go. It gets its
    // own dark pill: bare white text on the crowd dots is unreadable.
    const shooter = world.controlled;
    if (shooter && world.ballCarrier && world.ballCarrier() === shooter) {
      const label = `SHOT ${shotQuality(world, shooter)}%`;
      ctx.font = `bold 24px ${FONT}`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      roundRect(x0 + w + 8, y0 - 4, tw + 16, h + 8, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x0 + w + 16, y0 + h / 2);
    }
  }

  function drawStaminaBar(world, lift = 0) {
    const player = world.controlled;
    if (!player) return;
    const w = 230;
    const h = 14;
    const x0 = 24;
    const y0 = CANVAS.height - 40 - lift;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRect(x0 - 10, y0 - 24, w + 20, h + 34, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 14px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('STAMINA', x0, y0 - 9);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x0, y0, w, h);
    const frac = player.stamina / 100;
    ctx.fillStyle = player.exhausted ? '#ef4444' : frac < 0.35 ? '#f59e0b' : '#22c55e';
    ctx.fillRect(x0, y0, w * frac, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, y0, w, h);
    if (player.exhausted) {
      ctx.fillStyle = '#fca5a5';
      ctx.fillText('WINDED — rest to sprint again', x0 + w + 14, y0 + 11);
    }
  }

  function drawHints() {
    // A dark pill behind the keys, so the line reads at thumbnail size.
    const text = 'WASD move · J / click pass · hold K / SPACE shoot · SHIFT sprint · X tackle · P pause · M mute';
    ctx.font = `15px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width;
    const y0 = CANVAS.height - 14;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(CANVAS.width - 24 - w - 10, y0 - 12, w + 20, 24, 7);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(text, CANVAS.width - 24, y0 + 1);
  }

  /** The commentary line: the last goal event, on a dark pill, bottom left. */
  function drawCommentary(world) {
    if (!world.commentary) return;
    ctx.font = `bold 24px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(world.commentary).width;
    const x0 = 24;
    const y0 = 600;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(x0 - 10, y0 - 18, w + 20, 36, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(world.commentary, x0, y0 + 1);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function centreText(text, y, size, colour, font = FONT) {
    ctx.fillStyle = colour;
    ctx.font = `bold ${size}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, CANVAS.width / 2, y);
  }

  function drawGoalBanner(world) {
    const banner = world.goalBanner;
    if (!banner) return;
    // One line only: the band hugs the GOAL! word — measured, not full
    // width — and ends above the players and the ball, so the celebration
    // stays visible. The scoreboard already shows the score, and the
    // commentary pill says who scored and how.
    ctx.font = `bold 96px ${FONT}`;
    const tw = ctx.measureText('GOAL!').width;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(CANVAS.width / 2 - tw / 2 - 36, 232, tw + 72, 120, 12);
    ctx.fill();
    centreText('GOAL!', 295, 96, COLOURS.gold);
  }

  function drawCountdown(world) {
    const left = MATCH.countdownSeconds - world.phaseTime;
    const n = Math.ceil(left);
    centreText(String(n), 330, 150, '#ffffff');
    centreText('KICK OFF', 440, 34, COLOURS.dimText);
  }

  function drawHalftime(world) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
    centreText('HALF TIME', 300, 72, '#ffffff');
    centreText(`${TEAMS.FOX.name} ${world.score.FOX} – ${world.score.SHK} ${TEAMS.SHK.name}`, 380, 44, COLOURS.gold);
    centreText('Ends change — the Foxes attack the other way now.', 440, 24, COLOURS.dimText);
  }

  function drawFullTime(world) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
    centreText('FULL TIME', 140, 64, '#ffffff');
    const foxWon = world.score.FOX > world.score.SHK;
    const drawn = world.score.FOX === world.score.SHK;
    centreText(
      drawn ? 'A draw at Foxglove Park'
        : foxWon ? 'Ember Foxes win it!' : 'Tide Sharks take it!',
      192, 30, COLOURS.gold,
    );
    ctx.font = `bold 96px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${world.score.FOX} – ${world.score.SHK}`, CANVAS.width / 2, 272);
    // Man of the match: the name with the most goals (own goals do not count).
    const tally = {};
    for (const s of world.scorers) {
      if (!s.og) tally[s.name] = (tally[s.name] || 0) + 1;
    }
    let motm = null;
    let motmGoals = 0;
    for (const [name, n] of Object.entries(tally)) {
      if (n > motmGoals) {
        motm = name;
        motmGoals = n;
      }
    }
    let y = 338;
    if (motm) {
      centreText(`★ MAN OF THE MATCH — ${motm} (${motmGoals} goal${motmGoals > 1 ? 's' : ''})`, y, 26, COLOURS.gold);
      y += 38;
    }
    // Scorers, one line each — at most five rows, then "and N more", so a
    // 15-goal match still fits the 720 px frame. A tight layout packs the
    // rows, the timeline and the cards when there are many goals.
    const tight = world.scorers.length > 4;
    const rowStep = tight ? 30 : 34;
    const shownScorers = world.scorers.slice(0, 5);
    ctx.font = `bold 24px ${FONT}`;
    ctx.textBaseline = 'middle';
    for (const s of shownScorers) {
      const team = TEAMS[s.team] || TEAMS.FOX;
      ctx.fillStyle = s.team === 'FOX' ? '#ff9a3c' : '#22d3ee';
      ctx.textAlign = 'right';
      ctx.fillText(`${s.minute}'`, CANVAS.width / 2 - 90, y);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(`${s.name}${s.og ? ' (OG)' : ''}  (${team.short})`, CANVAS.width / 2 - 70, y);
      y += rowStep;
    }
    if (world.scorers.length === 0) {
      ctx.fillStyle = COLOURS.dimText;
      ctx.textAlign = 'center';
      ctx.fillText('No goals — a goalless draw.', CANVAS.width / 2, y);
      y += rowStep;
    } else if (world.scorers.length > shownScorers.length) {
      ctx.fillStyle = COLOURS.dimText;
      ctx.textAlign = 'center';
      ctx.font = `20px ${FONT}`;
      ctx.fillText(`and ${world.scorers.length - shownScorers.length} more`, CANVAS.width / 2, y);
      ctx.font = `bold 24px ${FONT}`;
      y += tight ? 28 : 30;
    }
    // Goal timeline: every goal in order, the winner marked on the last goal
    // of the team that won it — at most eight minutes, then an ellipsis. The
    // winner is found over the whole list, so in a blowout no early goal is
    // wrongly crowned the winner.
    if (world.scorers.length > 0) {
      const winner = foxWon ? 'FOX' : drawn ? null : 'SHK';
      const timelineScorers = world.scorers.slice(0, 8);
      let lastWinnerIdx = -1;
      world.scorers.forEach((s, i) => {
        if (s.team === winner) lastWinnerIdx = i;
      });
      let line = timelineScorers
        .map((s, i) => `${s.minute}'${i === lastWinnerIdx ? ' WINNER' : ''}`)
        .join(' — ');
      if (world.scorers.length > timelineScorers.length) line += '  …';
      centreText(line, y + 10, 24, '#ffffff');
      y += tight ? 40 : 44;
    }
    // Match stats as three big-number cards, so the middle stays readable.
    const totalPoss = world.stats.possession.FOX + world.stats.possession.SHK || 1;
    const foxPoss = Math.round((world.stats.possession.FOX / totalPoss) * 100);
    const cards = [
      { label: 'SHOTS', value: `${world.stats.shots.FOX}–${world.stats.shots.SHK}` },
      { label: 'SAVES', value: `${world.stats.saves.FOX}–${world.stats.saves.SHK}` },
      { label: 'POSSESSION', value: `${foxPoss}%–${100 - foxPoss}%` },
    ];
    const cardW = 190;
    const cardH = tight ? 72 : 78;
    const gap = 24;
    const totalW = cards.length * cardW + (cards.length - 1) * gap;
    let cx = (CANVAS.width - totalW) / 2;
    const cy = y + 6;
    for (const card of cards) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1.5;
      roundRect(cx, cy, cardW, cardH, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold 34px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(card.value, cx + cardW / 2, cy + 30);
      ctx.fillStyle = COLOURS.dimText;
      ctx.font = `bold 15px ${FONT}`;
      ctx.fillText(card.label, cx + cardW / 2, cy + 60);
      cx += cardW + gap;
    }
    // Staged frames skip the key hint: the ticker below already says what
    // the frame is, and the line is noise at cell size. Live play keeps it.
    if (!world.staged) {
      centreText('Press R to play again — 1/2/3 to change difficulty', cy + cardH + 30, 22, '#ffffff');
    }
  }

  function drawTitle(world) {
    ctx.fillStyle = 'rgba(8,20,12,0.72)';
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
    // The cover carries the real scoreboard at the top — 0–0, 00:00 at
    // kick-off — so the first frame shows a score and a clock like every
    // other frame, instead of hiding them in the bottom ticker. It is the
    // same board, painted after the overlay so the dimming never touches it.
    drawScoreboard(world, SCREEN_TITLE);
    centreText(GAME_TITLE.toUpperCase(), 168, 92, '#ffffff');
    centreText(`${STADIUM}  •  EMBER FOXES vs TIDE SHARKS`, 232, 28, COLOURS.gold);
    centreText('Charge the shot, beat the keeper, take the cup.', 278, 24, COLOURS.dimText);
    centreText('CHARGED SHOTS · PRESSING PAIRS · DIVING KEEPERS · STAMINA · MUSIC · 3 DIFFICULTIES', 312, 20, COLOURS.gold);
    const lines = [
      ['WASD / ARROWS', 'Move — you control the Fox nearest the ball'],
      ['J or LEFT CLICK', 'Pass to the highlighted teammate'],
      ['HOLD K or SPACE', 'Charge the shot, release to shoot at goal'],
      ['SHIFT', 'Sprint — burns stamina, rest to refill it'],
      ['X or RIGHT CLICK', 'Tackle the carrier — miss and you are flat-footed'],
      ['P / ESC', 'Pause      M  Mute      R  Restart after full time'],
    ];
    ctx.font = `21px ${FONT}`;
    let y = 350;
    for (const [key, desc] of lines) {
      ctx.fillStyle = COLOURS.gold;
      ctx.textAlign = 'right';
      ctx.fillText(key, CANVAS.width / 2 - 130, y);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(desc, CANVAS.width / 2 - 110, y);
      y += 36;
    }
    const diff = DIFFICULTY[world.difficulty] || DIFFICULTY.normal;
    centreText(`DIFFICULTY: ${diff.label.toUpperCase()} — press 1 Easy · 2 Normal · 3 Hard`, 572, 22, COLOURS.gold);
    centreText('Press SPACE to kick off', 620, 30, '#ffffff');
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
    centreText('PAUSED', 330, 64, '#ffffff');
    centreText('Press P or ESC to resume', 400, 24, COLOURS.dimText);
  }

  /**
   * The count ticker: one gold line on a dark bar along the bottom, the same
   * format on every staged shot. The text comes from the staging (shots.js),
   * so it always matches the numbers the frame itself shows.
   */
  function drawTicker(world) {
    if (!world.ticker) return;
    const h = 28;
    const y0 = CANVAS.height - h;
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillRect(0, y0, CANVAS.width, h);
    ctx.fillStyle = COLOURS.gold;
    ctx.font = `bold 18px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(world.ticker, CANVAS.width / 2, y0 + h / 2 + 1);
  }

  /** Paint one frame. `screen` is one of the SCREEN_* constants. */
  function draw(world, screen, fx, now) {
    ctx.save();
    const shake = fx.shakeOffset();
    ctx.translate(shake.x, shake.y);
    drawStands(fx);
    drawPitch();
    drawGoals();

    // Off-ball run arrows, then the pass lane. At most one arrow per runner
    // (ai.js updates each player's arrow in place), fading out over its life,
    // so the screen shows sparse direction hints — never a yellow fan.
    if (screen === SCREEN_PLAY || screen === SCREEN_GOAL) {
      for (const arrow of world.runArrows) {
        if (world.time < arrow.until) {
          const fade = Math.max(0.25, (arrow.until - world.time) / 0.6);
          drawArrow(arrow.x, arrow.y, arrow.tx, arrow.ty, `rgba(245,197,24,${(0.85 * fade).toFixed(2)})`, 7);
        }
      }
      if (world.passArrow && world.time < world.passArrow.until) {
        drawArrow(world.passArrow.x, world.passArrow.y, world.passArrow.tx, world.passArrow.ty, 'rgba(255,255,255,0.95)', 7);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(world.passArrow.tx, world.passArrow.ty, 20, 0, Math.PI * 2);
        ctx.stroke();
        // The verb, on the lane's midpoint: the white line is a pass.
        drawVerbPill('PASS ▶', (world.passArrow.x + world.passArrow.tx) / 2,
          (world.passArrow.y + world.passArrow.ty) / 2);
      }
    }

    for (const player of world.players) drawPlayer(player, world, now);
    drawBall(world.ball);

    // Confetti falls over the pitch.
    for (const piece of fx.state.confetti) {
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.rot);
      ctx.fillStyle = piece.colour;
      ctx.globalAlpha = Math.max(0, 1 - piece.age / piece.life);
      ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // HUD always on top of the world, never shaken.
    if (screen !== SCREEN_TITLE) drawScoreboard(world, screen);
    if (screen === SCREEN_PLAY) {
      drawPowerBar(world);
      // Staged frames lift the stamina bar clear of the ticker; live play
      // keeps it where it was.
      drawStaminaBar(world, world.staged ? 28 : 0);
      // The key hints are noise at cell size and the title screen already
      // teaches them — staged frames drop them, live play keeps them.
      if (!world.staged) drawHints();
      drawCommentary(world);
    }
    if (screen === SCREEN_COUNTDOWN) drawCountdown(world);
    if (screen === SCREEN_GOAL) {
      drawGoalBanner(world);
      // Staged goal frames skip the commentary pill: the ticker already
      // says who scored and how, and the pill is a black band at cell size.
      // Live goal frames keep it.
      if (!world.staged) drawCommentary(world);
    }
    if (screen === SCREEN_HALFTIME) drawHalftime(world);
    if (screen === SCREEN_FULLTIME) drawFullTime(world);
    if (screen === SCREEN_TITLE) drawTitle(world);
    if (screen === SCREEN_PAUSED) drawPaused();
    // The count ticker, on staged frames only, last so it sits on top.
    if (world.staged) drawTicker(world);
  }

  return { draw, canvas };
}
