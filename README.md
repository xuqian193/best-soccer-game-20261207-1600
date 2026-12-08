[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/xuqian193/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/xuqian193/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

# Striker's Cup — charge the shot, beat the keeper, take the cup

A five-a-side soccer game built for the [make.fun](https://make.fun/bounty/best-soccer-game-20261207-1600) best soccer game bounty. Ember Foxes against Tide Sharks at Foxglove Park — ninety minutes in about two, with passing, pressing, charged shots, stamina, diving keepers and a crowd that erupts when the ball crosses the line.

## How to play

- **Move:** WASD or arrow keys — you control the Fox nearest the ball (gold ring).
- **Pass:** J or left click — the ball goes to the highlighted teammate, led by their run.
- **Shoot:** hold K or Space to charge the shot power bar, release to shoot at goal. Harder shots fly faster and rise.
- **Sprint:** Shift — burns stamina; run it dry and you are winded until it refills.
- **Tackle:** X or right click — win the ball, or miss and stand flat-footed for a second.
- **Pause:** P or Esc. **Mute:** M. **Restart after full time:** R. **Difficulty:** 1 Easy, 2 Normal, 3 Hard on the title screen (and after full time, for the next match) — the Sharks get faster and shoot more often on Hard; the Foxes never change.
- **Idle:** leave the keys and mouse alone for 5 seconds and the Fox you're controlling plays on by himself — carrying, passing and shooting like any AI teammate — until you touch a key or the mouse again.

## The match

Kickoff countdown, then a 90:00 clock that runs in about two real minutes. Half time at 45:00 swaps the ends. A goal brings the GOAL! banner, confetti, a crowd wave, a screen shake and a cheer; the conceding team restarts from the centre. Full time shows the score, the scorers board and shots, saves and possession.

## Features

- Original teams, ground and players: Ember Foxes (orange-red) vs Tide Sharks (deep teal) at Foxglove Park, with fictional names such as K. Fox and R. Tide.
- Three difficulties: Easy, Normal and Hard, picked with 1/2/3 on the title screen — the Sharks run faster and pull the trigger more often on Hard.
- Team AI: teammates make off-ball runs into space (one run arrow per runner, so the pitch never fills with a yellow fan) and come to meet a pass, opponents press the carrier in pairs and tackle (a tackle from behind is hard to win, and a won ball pops away from the tackler's own goal), keepers hold their line, rush out at a carrier walking in down the middle, come to meet a team-mate's back-pass, and dive at shots on target — tracking the ball through the dive, and diving at a team-mate's ball too when it is heading for his own goal. A pressed carrier plays it safe back to the keeper's feet, at a speed the keeper can trap. Only a stop on a real shot counts as a save — clearing a back-pass does not — so saves never run past the other side's shots. A ball carried over the line is blocked, not a goal: only a shot counts. Goals are credited to the player who actually touched the ball last, with own goals marked.
- Ball physics: friction, rising shots with a touch of curl, post bounces, a net that catches the ball, and a dribble that glues a slow ball to the carrier's feet.
- Feel: pass lanes drawn with an arrow and a landing ring, a charging shot power bar with a live shot-quality read-out, stamina that gates sprinting — your sprint, your bill: AI runs and presses never drain a player, so the man you take over is always fresh — tackle cooldowns, crowd dots that jump in a wave, confetti, and a commentary line on every goal.
- Synthesised WebAudio only — kick thuds, referee whistles, goal cheers, a crowd bed and a light C–G–Am–F music loop from kickoff, no audio files. Mute with M; audio starts after a user gesture.
- Deterministic seeded staging: `?shot=start|play|goal|end&seed=N` frames the kickoff, an attack, a goal and full time for screenshots (`window.__shotReady` signals readiness).

## How to run

```sh
node serve.ts        # then open http://localhost:8080
```

No build step, no network requests — the game is static files under `game/`, served over HTTP because ES modules do not load from `file://`.

## Tests

```sh
node --test tests/game.test.mjs   # physics, goals, stamina, clock, keeper, own goals, saves, arrows
node shoot.mjs                    # re-render the 4 screenshots in screenshots/
```

## Layout

- `game/index.html` + `game/src/` — the game (config, random, input, audio, physics, ai, world, particles, render, shots, main)
- `main.ts` — submission program: copies `game/` and `screenshots/` to the output dir and writes `dossier.json`
- `vendor/makefun-game.ts` — the kit's dossier library, verbatim
- `screenshots/` — 4 real renders of the game (the title screen at kick-off, a charged shot at 1–0 in the 35th minute, the hat-trick winner that makes it 3–2 at 84:00, full time 3–2 at 90:00 — K. Fox hat-trick)
- `tests/` — node tests for the simulation
