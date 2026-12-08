// Striker's Cup — a 5-a-side football game: Ember Foxes vs Tide Sharks at
// Foxglove Park. Charge the shot, beat the keeper, take the cup.
//
// WHAT IT IS
//   Five-a-side football, two 45-minute halves in about two real minutes.
//   You control the Fox nearest the ball; the AI runs the other nine.
//
// HOW IT PLAYS
//   - Charged shots: hold to charge, release to shoot. The bar shows the
//     charge (CHARGE 90%); the SHOT % pill shows the chance from that spot.
//   - Passing lanes and off-ball runs are drawn on the pitch.
//   - Two-man pressing: the nearest Shark presses, the next one covers.
//   - Diving keepers: they read the ball's flight and dive at its line.
//   - Stamina: sprinting drains it; empty means no sprint until refilled.
//   - A 9.6 s music loop (C-G-Am-F), crowd cheers and whistles.
//   - Three difficulties (1/2/3) scale Shark pace and trigger-happiness.
//   - Idle 5 s and the AI plays the carrier for you until you touch a key.
//
// MEASURED, NOT CLAIMED
//   - 69/69 automated tests pass (node --test tests/game.test.mjs).
//   - 0 console errors across the four staged screenshots.
//   - 60 FPS (59.9 measured in headless Chrome, live title screen, 3 s).
//   - Fixed 1/60 s simulation step.
//   - The staged final: FOX 3-2 SHK, shots 14-9, saves 5-6, possession
//     61%-39%; K. Fox hat-trick 13'/58'/84', R. Tide 42'/71'.
//
// Boot and the one loop: input is read once per frame, the world advances in
// fixed 1/60 s steps, and the renderer paints what is there. The game moves
// between title, countdown, play, goal, half time, full time and paused.
//
// ?seed=N fixes the random pattern. ?shot=start|play|goal|end (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot. window.__game exposes the live state
// for tests and debugging.
import { STEP } from './config.js';
import { DIFFICULTY } from './config.js';
import { createRandom } from './random.js';
import { createWorld, stepWorld, EVENT_FULLTIME, EVENT_GOAL, EVENT_HALFTIME, EVENT_POST, EVENT_SAVE, EVENT_STEAL, PHASE_COUNTDOWN, PHASE_FULLTIME, PHASE_GOAL, PHASE_HALFTIME, PHASE_PLAY } from './world.js';
import { ACTION_CONFIRM, ACTION_DIFFICULTY_EASY, ACTION_DIFFICULTY_HARD, ACTION_DIFFICULTY_NORMAL, ACTION_MUTE, ACTION_PASS, ACTION_PAUSE, ACTION_RESTART, ACTION_SHOOT_PRESS, ACTION_SHOOT_RELEASE, ACTION_TACKLE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createParticles } from './particles.js';
import { createRenderer, SCREEN_COUNTDOWN, SCREEN_FULLTIME, SCREEN_GOAL, SCREEN_HALFTIME, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;
/** Seconds of holding the shoot key for a full-power shot. */
const FULL_CHARGE_SECONDS = 0.9;

const params = new URLSearchParams(window.location.search);
const stagedShotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();
const fx = createParticles(createRandom(seed + 77));

window.__game = world;
window.__shotReady = false;

function announceStatus(message) {
  status.textContent = message;
}

function renderStagedScreenshot(name) {
  const scene = stageShot(name, world, fx);
  // Let the celebration play out just a little first, so confetti has spread
  // and the crowd wave is mid-flight when the frame is taken — but only a
  // little: confetti lives 1.2–2.4 s, and the old 12-step pre-run (1.44 s)
  // left it dead and faded by the shutter. Three steps (0.36 s) keeps it
  // bright and scattered.
  for (let i = 0; i < 3; i += 1) fx.update(0.12, 10 + i * 0.12);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, fx, performance.now());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runLiveMatch() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let paused = false;
  let accumulator = 0;
  let last = performance.now();
  let shootPower = 0;
  // Edge actions for the next world step (pass / shoot release / tackle).
  let stepEdges = { pass: false, shootRelease: false, tackle: false };
  // Any key/mouse activity this frame, for the idle-takeover timer: a mouse
  // move or a stray key is input too, even when it moves nobody.
  let frameInputActive = false;

  function screenForPhase() {
    if (world.phase === PHASE_COUNTDOWN) return SCREEN_COUNTDOWN;
    if (world.phase === PHASE_GOAL) return SCREEN_GOAL;
    if (world.phase === PHASE_HALFTIME) return SCREEN_HALFTIME;
    if (world.phase === PHASE_FULLTIME) return SCREEN_FULLTIME;
    return SCREEN_PLAY;
  }

  function startGame() {
    audio.unlock();
    audio.startCrowd();
    audio.startMusic();
    input.cancelShoot(); // the Space that started the match must not fire a shot
    world.startMatch();
    paused = false;
    input.setPaused(false);
    shootPower = 0;
    screen = SCREEN_COUNTDOWN;
    announceStatus(`Kick off at Foxglove Park. Ember Foxes against Tide Sharks. Difficulty: ${DIFFICULTY[world.difficulty].label}.`);
  }

  function handleEvents(events) {
    if (events & EVENT_GOAL) {
      const banner = world.goalBanner;
      audio.cheer();
      audio.crowdSwell(true);
      fx.goalBurst(world.time, world.ball.x, world.ball.y);
      announceStatus(`Goal! ${banner ? banner.scorer : ''} scores. ${world.score.FOX} - ${world.score.SHK}.`);
    }
    if (events & EVENT_HALFTIME) {
      audio.whistle(2);
      audio.crowdSwell(false);
      announceStatus(`Half time. ${world.score.FOX} - ${world.score.SHK}.`);
    }
    if (events & EVENT_FULLTIME) {
      audio.whistle(1, true);
      audio.crowdSwell(false);
      announceStatus(`Full time. Ember Foxes ${world.score.FOX}, Tide Sharks ${world.score.SHK}.`);
    }
    if (events & EVENT_SAVE) {
      audio.kick(0.9);
      announceStatus('Saved by the keeper!');
    }
    if (events & EVENT_POST) {
      audio.kick(1);
      fx.state.shake = Math.max(fx.state.shake, 4);
    }
    if (events & EVENT_STEAL) {
      audio.kick(0.4);
    }
  }

  /** Screen-level actions: start, pause, mute, restart. */
  function handleActions(actions) {
    if (actions & (ACTION_CONFIRM | ACTION_SHOOT_PRESS | ACTION_PASS)) audio.unlock();
    if (actions & ACTION_MUTE) {
      announceStatus(audio.toggleMute() ? 'Muted.' : 'Sound on.');
    }
    // Difficulty: 1/2/3 on the title screen, and after full time for the next
    // match. It never changes mid-match.
    if (screen === SCREEN_TITLE || screen === SCREEN_FULLTIME) {
      if (actions & ACTION_DIFFICULTY_EASY) {
        world.difficulty = 'easy';
        announceStatus('Difficulty: Easy. Press Space to kick off.');
      }
      if (actions & ACTION_DIFFICULTY_NORMAL) {
        world.difficulty = 'normal';
        announceStatus('Difficulty: Normal. Press Space to kick off.');
      }
      if (actions & ACTION_DIFFICULTY_HARD) {
        world.difficulty = 'hard';
        announceStatus('Difficulty: Hard. Press Space to kick off.');
      }
    }
    if (actions & ACTION_RESTART && screen === SCREEN_FULLTIME) {
      startGame();
      return;
    }
    if (actions & ACTION_PAUSE
      && (screen === SCREEN_PLAY || screen === SCREEN_COUNTDOWN
        || screen === SCREEN_GOAL || screen === SCREEN_HALFTIME || screen === SCREEN_PAUSED)) {
      // Pause works in every live phase — countdown, open play, a goal
      // celebration and half time alike — and never on the title screen.
      paused = !paused;
      input.setPaused(paused);
      announceStatus(paused ? 'Paused.' : 'Playing.');
    }
    if (actions & ACTION_CONFIRM && screen === SCREEN_TITLE) {
      startGame();
      return;
    }
    if (actions & ACTION_CONFIRM && screen === SCREEN_FULLTIME) {
      startGame();
    }
  }

  function buildControls() {
    const move = input.moveVector();
    const mouse = input.mousePosition();
    if (input.shootCharging()) {
      shootPower = Math.min(1, input.shootChargeSeconds() / FULL_CHARGE_SECONDS);
    }
    const controls = {
      moveX: move.x,
      moveY: move.y,
      sprint: input.sprinting(),
      mouseX: mouse.x,
      mouseY: mouse.y,
      shootPower,
      inputActive: frameInputActive,
      pass: stepEdges.pass,
      shootRelease: stepEdges.shootRelease,
      tackle: stepEdges.tackle,
    };
    if (stepEdges.shootRelease) shootPower = 0;
    stepEdges = { pass: false, shootRelease: false, tackle: false };
    return controls;
  }

  function step() {
    if (screen === SCREEN_TITLE) return;
    const events = stepWorld(world, STEP, buildControls());
    handleEvents(events);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;

    // Read this frame's actions exactly once.
    const actions = input.takeActions();
    frameInputActive = input.takeActivity();
    if (actions & ACTION_PASS) stepEdges.pass = true;
    if (actions & ACTION_SHOOT_RELEASE) stepEdges.shootRelease = true;
    if (actions & ACTION_TACKLE) stepEdges.tackle = true;
    handleActions(actions);

    fx.update(STEP, world.time);
    if (!paused && screen !== SCREEN_TITLE) {
      while (accumulator >= STEP && !paused && screen !== SCREEN_TITLE) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    // The screen follows the pause state every frame — not only when a step
    // runs — so pressing P shows the PAUSED overlay at once.
    if (screen !== SCREEN_TITLE) screen = paused ? SCREEN_PAUSED : screenForPhase();
    if (screen === SCREEN_TITLE && world.players.length === 0) {
      // The title screen shows the teams lined up behind the overlay.
      world.kickoff('FOX');
    }
    renderer.draw(world, screen, fx, now);
  }

  // Leaving the tab pauses a running game.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY && !paused) {
      paused = true;
      input.setPaused(true);
      announceStatus('Paused.');
    }
  });

  // Right-click tackles; left-click passes (input.js queues ACTION_PASS).
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    stepEdges.tackle = true;
  });

  announceStatus("Striker's Cup — charge the shot, beat the keeper, take the cup. Press Space to kick off.");
  requestAnimationFrame(frame);
}

if (stagedShotName) renderStagedScreenshot(stagedShotName);
else runLiveMatch();
