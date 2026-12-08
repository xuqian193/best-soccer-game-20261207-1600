// Striker's Cup — every tunable number, colour and team fact in one place.
// The game logic reads only these values, so balancing is editing this file.
export const CANVAS = { width: 1280, height: 720 };

// The pitch rectangle, in canvas pixels. Crowd stands fill the margin around it.
export const PITCH = { left: 100, top: 92, right: 1180, bottom: 628 };
export const PITCH_CENTRE = {
  x: (PITCH.left + PITCH.right) / 2,
  y: (PITCH.top + PITCH.bottom) / 2,
};

// The ground: Foxglove Park, home of the Ember Foxes. Original names only.
export const STADIUM = 'Foxglove Park';
export const GAME_TITLE = "Striker's Cup";

// A goal mouth is 140 px tall, centred on the pitch centre line; the net is 26 px deep.
export const GOAL = { halfHeight: 70, depth: 26, postRadius: 5, crossbarZ: 34 };
export const GOAL_LINE_LEFT = PITCH.left;
export const GOAL_LINE_RIGHT = PITCH.right;

// Teams. Original names, original colours — no real club is named anywhere.
// Keeper shirts must contrast with the grass as well as with their own
// outfield: a keeper who blends into the stripes is invisible at cell size.
export const TEAMS = {
  FOX: {
    key: 'FOX',
    name: 'Ember Foxes',
    short: 'FOX',
    primary: '#e8491d',
    secondary: '#ff9a3c',
    trim: '#ffffff',
    keeper: '#f5c518',
    text: '#ffffff',
  },
  SHK: {
    key: 'SHK',
    name: 'Tide Sharks',
    short: 'SHK',
    primary: '#0e7490',
    secondary: '#22d3ee',
    trim: '#ffffff',
    keeper: '#ec4899', // vivid pink: a lime keeper vanished into the grass at cell size
    text: '#ffffff',
  },
};

// Fictional short names for the scorers board — no real player is named anywhere.
// Names are assigned by shirt order (ROLES): index 0 is the keeper, index 4 the
// forward — so K. Fox and R. Tide are the two forwards who actually score.
export const PLAYER_NAMES = {
  FOX: ['L. Fern', 'M. Ember', 'J. Blaze', 'T. Ash', 'K. Fox'],
  SHK: ['N. Finn', 'S. Wave', 'C. Reef', 'D. Coral', 'R. Tide'],
};

// Squad numbers and the role each shirt plays.
export const ROLES = ['GK', 'DF', 'DF', 'MF', 'FW'];
export const NUMBERS = [1, 2, 3, 4, 5];
export const TEAM_SIZE = 5;

// Physics, in pixels and seconds.
export const PHYSICS = {
  playerRadius: 13,
  ballRadius: 13, // small enough to sit beside a player instead of covering him
  walkSpeed: 235,
  sprintSpeed: 315,
  accel: 1500,
  dribbleSpeed: 205,
  ballFriction: 0.85, // exponential damping per second while rolling
  ballStopSpeed: 6,
  passSpeed: 540,
  shotMinSpeed: 620,
  shotMaxSpeed: 980,
  shotLift: 150, // extra z velocity at full power, so a hard shot rises
  gravityZ: 420, // pulls the ball's height back down
  maxBallZ: 90,
  tackleRadius: 26,
  stealChance: 0.40,
  postBounce: 0.82,
};

// Stamina: sprint drains, rest refills; empty means no sprint until partly refilled.
// The drain below is the HUMAN rate. AI runs and presses do not burn stamina
// (aiDrainPerSecond 0): an AI player the human takes over must be fresh —
// sprint-then-rest is the human's choice, not a bill the AI ran up for them.
export const STAMINA = {
  max: 100,
  drainPerSecond: 34,
  regenPerSecond: 20,
  exhaustedLockout: 25,
  aiDrainPerSecond: 0,
};

// Match timing: 90 game-minutes play out in about 2 real minutes.
export const MATCH = {
  realSecondsFull: 120,
  gameMinutesFull: 90,
  halftimeAtMinutes: 45,
  countdownSeconds: 3,
  goalCelebrationSeconds: 3.2,
  halftimeSeconds: 6,
};

// Goalkeeper tuning: a save is likelier on a slow or long-range shot.
export const KEEPER = {
  baseSave: 0.5,
  closeRangeBonus: 0.22, // close shots are still saveable: reflexes, not luck
  longRangeBonus: 0.22,
  slowShotBonus: 0.25,
  diveSpeed: 430,
  reactDistance: 260,
};

// Difficulty: picked on the title screen with 1 / 2 / 3, and kept for the
// next match after full time. It scales the SHARKS only — the Foxes are the
// human's team — by speed, and by how often their carriers pull the trigger.
export const DIFFICULTY = {
  easy: { label: 'Easy', speed: 0.9, shoot: 0.7 },
  normal: { label: 'Normal', speed: 1.0, shoot: 1.0 },
  hard: { label: 'Hard', speed: 1.09, shoot: 1.4 },
};

// Opponent AI: a touch slower than the player so a good move beats the press.
export const AI = {
  opponentSpeed: 0.97,
  teammateSpeed: 0.97,
  pressDistance: 300,
  markDistance: 120,
  passLead: 0.35, // seconds of the receiver's motion a pass leads by
  shootDistance: 330,
  shootAngle: 0.62, // radians off the goal line the AI still shoots from
  // No input for this long and the AI takes over the controlled Fox — the
  // carrier passes and shoots by the normal AI logic, and off the ball he
  // presses, covers and chases like any AI teammate — until the human
  // touches a key or the mouse again. Active play never reaches the
  // threshold, so the human's game is untouched.
  idleTakeoverSeconds: 5,
};

// Crowd: rows of coloured dots around the pitch, zoned by stand — a home block
// in Fox orange, an away block in Shark teal, and a little neutral colour in
// between, so the stands read as two ends, not random confetti. The dots sit
// at 30% strength and only 3 px wide, on the top and bottom edges only: the
// stands are background, never the brightest thing in the frame.
export const CROWD = {
  rows: 3,
  gap: 15,
  dotRadius: 3,
  home: ['#e8491d', '#ff6b35', '#ff9a3c', '#ffffff'],
  away: ['#0e7490', '#22d3ee', '#67e8f9', '#ffffff'],
  neutral: ['#fbbf24', '#f472b6', '#a78bfa', '#e2e8f0'],
};

// Presentation.
export const COLOURS = {
  grassA: '#2f9e44',
  grassB: '#2a8f3d',
  line: 'rgba(255,255,255,0.92)',
  stand: '#17301d',
  standEdge: '#0f2413',
  board: '#101820',
  boardEdge: '#2b3a46',
  banner: '#e8491d',
  bannerText: '#ffffff',
  text: '#ffffff',
  dimText: '#cbd5e1',
  gold: '#f5c518',
};

export const STEP = 1 / 60;
