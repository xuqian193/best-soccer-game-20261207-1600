// Keyboard + mouse input. The game polls this once per fixed step, so a held key
// and a tapped key behave the same at any frame rate. Actions are edge-triggered
// (takeActions consumes them) while movement is level-triggered.
export const ACTION_CONFIRM = 1 << 0;
export const ACTION_PAUSE = 1 << 1;
export const ACTION_MUTE = 1 << 2;
export const ACTION_RESTART = 1 << 3;
export const ACTION_PASS = 1 << 4;
export const ACTION_SHOOT_PRESS = 1 << 5;
export const ACTION_SHOOT_RELEASE = 1 << 6;
export const ACTION_TACKLE = 1 << 7;
export const ACTION_DIFFICULTY_EASY = 1 << 8;
export const ACTION_DIFFICULTY_NORMAL = 1 << 9;
export const ACTION_DIFFICULTY_HARD = 1 << 10;

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export function createInput(canvas) {
  const held = new Set();
  let queued = 0;
  let mouse = { x: 640, y: 360, down: false };
  let shootHeld = false;
  let shootTime = 0;
  // Any key or mouse event at all, including one that does nothing in-game
  // (a mouse move that only re-aims, a stray key): the world step counts it
  // as input, so an idle human's 5 s timer resets on any sign of life, not
  // only on a move or an action. Read once per frame via takeActivity().
  let activityFlag = false;
  function noteActivity() {
    activityFlag = true;
  }
  // While paused, a held shoot key must not keep charging: freeze the clock.
  let pausedFlag = false;
  let chargeFrozenAt = null;

  /** Tell input whether the game is paused, so a held shot freezes mid-charge. */
  function setPaused(value) {
    if (value === pausedFlag) return;
    pausedFlag = value;
    if (value) {
      if (shootHeld && chargeFrozenAt === null) chargeFrozenAt = performance.now();
    } else if (chargeFrozenAt !== null) {
      shootTime += performance.now() - chargeFrozenAt;
      chargeFrozenAt = null;
    }
  }

  function press(action) {
    queued |= action;
  }

  function onKeyDown(event) {
    noteActivity();
    if (event.repeat) {
      // Holding Space must not re-fire the shoot press.
      if (event.code === 'Space') event.preventDefault();
      return;
    }
    held.add(event.code);
    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault();
      press(ACTION_CONFIRM);
    }
    if (event.code === 'KeyP' || event.code === 'Escape') press(ACTION_PAUSE);
    if (event.code === 'KeyM') press(ACTION_MUTE);
    if (event.code === 'KeyR') press(ACTION_RESTART);
    if (event.code === 'KeyJ') press(ACTION_PASS);
    if (event.code === 'KeyX') press(ACTION_TACKLE);
    if (event.code === 'Digit1') press(ACTION_DIFFICULTY_EASY);
    if (event.code === 'Digit2') press(ACTION_DIFFICULTY_NORMAL);
    if (event.code === 'Digit3') press(ACTION_DIFFICULTY_HARD);
    if (event.code === 'KeyK' || event.code === 'Space') {
      if (!shootHeld && !pausedFlag) {
        shootHeld = true;
        shootTime = performance.now();
        press(ACTION_SHOOT_PRESS);
      }
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    noteActivity();
    held.delete(event.code);
    if (event.code === 'KeyK' || event.code === 'Space') {
      if (shootHeld) {
        shootHeld = false;
        press(ACTION_SHOOT_RELEASE);
      }
    }
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 1280,
      y: ((event.clientY - rect.top) / rect.height) * 720,
    };
  }

  function onMouseMove(event) {
    noteActivity();
    mouse = { ...canvasPoint(event), down: mouse.down };
  }

  function onMouseDown(event) {
    noteActivity();
    mouse = { ...canvasPoint(event), down: true };
    if (event.button === 0) press(ACTION_PASS);
  }

  function onMouseUp(event) {
    noteActivity();
    mouse = { ...mouse, down: false };
  }

  function onBlur() {
    held.clear();
    shootHeld = false;
    mouse = { ...mouse, down: false };
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);

  return {
    /** Normalised movement vector from WASD / arrows, (0,0) when idle. */
    moveVector() {
      let x = 0;
      let y = 0;
      for (const code of held) {
        const dir = MOVE_KEYS[code];
        if (dir) {
          x += dir[0];
          y += dir[1];
        }
      }
      const len = Math.hypot(x, y);
      return len > 0 ? { x: x / len, y: y / len } : { x: 0, y: 0 };
    },
    /** True while Shift (either side) is held. */
    sprinting() {
      return held.has('ShiftLeft') || held.has('ShiftRight');
    },
    /** Mouse position in canvas coordinates. */
    mousePosition() {
      return { x: mouse.x, y: mouse.y };
    },
    /** True while the shoot key is held down. */
    shootCharging() {
      return shootHeld;
    },
    /** Seconds the shoot key has been held (0 when not held). Frozen while paused. */
    shootChargeSeconds() {
      if (!shootHeld) return 0;
      if (chargeFrozenAt !== null) return (chargeFrozenAt - shootTime) / 1000;
      return (performance.now() - shootTime) / 1000;
    },
    /** Drop a shoot charge without firing: used when Space starts the match. */
    cancelShoot() {
      shootHeld = false;
      chargeFrozenAt = null;
    },
    /** Pause or resume the shoot-charge clock (see setPaused). */
    setPaused,
    /** Consume and return the queued edge-triggered actions. */
    takeActions() {
      const actions = queued;
      queued = 0;
      return actions;
    },
    /** True if any key or mouse event arrived since the last call; consumes it. */
    takeActivity() {
      const had = activityFlag;
      activityFlag = false;
      return had;
    },
  };
}
