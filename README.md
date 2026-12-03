# NAME-O-MATIC 9000 — Football Platform

A full football simulation platform: real player database, career/manager sims, mini-games, and social features. Everything runs as static HTML/JS — **no backend, no server, no build step**. Host the whole folder anywhere that serves static files (GitHub Pages, Netlify, Vercel, or any web host) and it works.

## ⚠️ Setup — read this first

1. **Upload every file below into the same folder.** Nothing works in isolation — almost every page loads `database.js` directly, and the hub pages link to each other by filename.
2. **Don't just double-click the HTML files locally.** Some features (loading `database.js`, custom 3D models) use browser APIs that are blocked on the `file://` protocol for security reasons. You need a real HTTP server — GitHub Pages is free and takes about two minutes to set up.
3. **`app.html` is large (~640KB).** That's normal — it's the main hub with 25+ tabs built into one file.
4. **Updating:** after you replace files, reload each page once with Ctrl+Shift+R (Cmd+Shift+R on a Mac) so the browser drops its old copy. The Arcade shows its build number under the title (`Build 6 · 28 Nov 2026` at the time of writing); if yours is lower than expected you are looking at an old copy. When the server holds a newer build the Arcade menu also offers an **Update now** button, and every page shows an *Updated: tap to load the new version* pill when a new version arrives while it is open. If the Arcade ever shows *Something went wrong*, its **Reset & reload** button clears saved line-ups and settings (records stay) and fetches a fresh copy.

## 🗺️ Site map

### Entry points
| File | What it is |
|---|---|
| `index.html` | Homepage — Fortnite-style hub linking to everything, item shop grid |
| `login.html` | Sign in / sign up screen |
| `app.html` | Main app — 25+ tabs, Quick Start modal, AI Saver Mode |

### The database
| File | What it is |
|---|---|
| `database.js` | **The shared data layer.** 1,408 real players across 22 leagues (men's + women's), 71 national teams, a 140-phrase commentary bank. Every other file reads from `window.NOMDB`. On load it also applies the *live update overlay* (see "Live database updates" below) if one has been saved in this browser. |
| `database.html` | Browse the whole database — leagues, clubs, squads, nations, phrase bank. The **🔄 Live updates** tab refreshes squads, stadiums, managers and club histories from Wikidata / Wikipedia (see below); club pages then show the manager, a map link and a short history |

### Game modes
| File | What it is |
|---|---|
| `career.html` | 3D club management — pick a real club, run a season, interactive shooting moments during big chances |
| `manager.html` | Multi-season strategic management — board confidence, job security, press conferences, youth academy, staff hires, any club in any league |
| `referee.html` | **Referee Career (3D, 11 v 11)**: a real match with 22 players, a ball and two assistant referees plays out by itself and you officiate it from a third-person camera (follow, TV or the referee's own eyes). When something happens the whistle goes, the camera cuts in and the incident is staged on the pitch: challenges, handballs, penalty-area contact, dives, last-man fouls, dissent, offside goals and goals that need a check. Make the call before the timer runs out, or review it with **3D VAR** (Championship and up, three reviews a match): the incident replays with play/pause, a scrubbing slider with the key moment marked, ¼×/½×/1× slow motion and three camera angles (main, high, close), with the measured offside line, the gap to the ball for handballs and contact marks drawn on the pitch. Your decision then plays out for real: free kick, cards, a penalty that is taken (and can be saved, missed or scored), a goal given or ruled out; scores come from what actually happens on the pitch. Career progression through 6 tiers, each with its own stadium and atmosphere (Sunday League mud to a night Champions League Final), accuracy, rating, reputation and achievements saved in your browser. Keys: 1–5 decide, V VAR, C camera; in VAR Space plays/pauses, 1–3 change angle, ← → step, Esc returns. Works on phones (portrait and landscape); without WebGL it falls back to text descriptions of each incident. |
| `fantasy.html` | Fantasy football — build an XI under a budget, simulate gameweeks |
| `packs.html` | FUT-style card pack opening with a persistent collection binder |
| `radio.html` | Pick any 2 real clubs, listen to a full match unfold as live text commentary |
| `worldcup.html` | Knockout tournament bracket simulator using the 71 real national teams |
| `arcade.html` | **Arcade Cup**: a top-down five-a-side football game with real squads. Quick match against the CPU (4 difficulties, or a **Custom** one with eight sliders), 2-player on one keyboard, watch-the-CPU mode and an 8-team knockout cup that ends in interactive penalty shootouts. Full rules, the same for both sides: fouls, yellow and red cards, free kicks with a wall, penalties you take or save, offside, and VAR reviews that replay the incident with the offside line or the box drawn on it (each rule can be switched off in the menu). You control your goalkeeper on goal kicks and after a catch (hold shoot to punt, pass to roll it out), and nobody can tackle a keeper who has the ball. **Aim lines you can trust:** on throw-ins, corners, free kicks and goal kicks the line starts at the ball and turns slowly (hold the stick to turn it, let go and it stays where it is, so you can place it exactly), and the ball goes where it points: a shot lands within about a degree of it, a throw-in or corner cannot be aimed out of play, holding shoot on a throw-in makes it a long throw, and a team-mate ring only locks the line on when he is almost exactly on it. **3D views** (Three.js, on by default, the 🎥 chip in the menu switches them off), set in a covered five-a-side arena drawn to the game's own pitch markings: two-tier stands with a crowd that roars when you score, scrolling ad boards, floodlights, benches, corner flags, nets that ripple and real shadows. The players are the shared jointed 3D figures from `nom3d.js` with kit styles, trim colours, shirt numbers and names; they really kick, dive, slide, fall and get up, celebrate and turn their heads to follow the ball. Goal replays run from a broadcast camera, then from behind the net, then a **scorer close-up orbit** with a spotlight and a name plate; goals bring confetti and a camera shake, and hard shots leave a comet trail. **3D VAR** dims the arena and puts a spotlight on the incident: the offside line and the last defender are drawn as glowing walls on the grass and seen square-on, goal-line technology draws the goal line as a plane, and handballs, fouls, dives and mistaken identity get a close-up dolly. The checks the game runs are offside, handball (penalty or no handball, also on the build-up to a goal), fouls (penalty or free kick, red card or yellow only), dives, wrong-player bookings, ball-still-in-play checks before a goal, and goal-line technology (goal or no goal). Penalties and shootouts are shown from behind the taker, free kicks from behind the ball and goal kicks from behind the keeper. A slow device first loses the shadows, then the sharpness and the ball trail, and only then drops back to the 2D view; the 2D view is also used if WebGL is missing or `nom3d.js` cannot load. Keyboard, gamepad and touch controls, goal replays, half-time tactics, 17 achievements and records saved in your browser. Lines up the real 5 best players of any club or nation in `database.js` by default. **Make it yours:** a *game speed* slider (0.4× slow-motion to 1.6×, also on the pause screen and with the `[` and `]` keys); *Custom difficulty* with eight sliders for the computer (reactions, decisions, shooting, passing, keeper, pressing, pace, tackling) that you can start from any preset; *rebindable keys* for one player and for both players in two-player mode (two keys per action, clashes are sorted out for you, everything is saved); and a *squad editor* (✏️ on the line-up panel): pick any five players (keeper plus four) and three substitutes from the club or nation's full database squad, or use Auto-pick (best five, attacking, defensive, random). Squads are remembered per team and also work in the cup. Open the pause menu (or half time) to make substitutions: rolling changes, the player who comes off rests and recovers energy on the bench, and the computer makes its own changes. A red-carded player cannot be replaced. |

### Football tools
| File | What it is |
|---|---|
| `tacticsim.html` | **Tactics Simulator 11 v 11** (3D): pick any club or nation, set the shape, roles and 30 team instructions, then watch and change the match live. See the section below |
| `tactics.html` | Drag-and-drop formation board, draw arrows/runs, save tactics |
| `quiz.html` | Football trivia pulling questions from the real database |
| `physics.html` | FC26-style shooting/passing practice drills |
| `stadium-explorer.html` | First-person 3D stadium walkthrough |
| `compare.html` | Radar-chart stat comparison between any two real players |
| `guessr.html` | Daily Wordle-style player guessing game |
| `mgrquiz.html` | 8-question quiz matching your decisions to a real manager's known style |
| `transfer.html` | Transfer Market: a 20-day window with negotiation, offers for your players, deadline day and a graded verdict. Fees are model estimates, not real market values |
| `penalties.html` | Penalty Shootout: take five, keep five, sudden death. Real takers and keepers, aim with a moving reticle, dive by zone. Record saved in your browser |
| `kit.html` | Kit Lab: design a fictional shirt (colours, pattern, crest, name, number), save designs in your browser and download as SVG |
| `bingo.html` | Matchday Bingo: a simulated match, tap squares when their event happens. Right calls score, wrong calls cost you |
| `hangman.html` | Football Hangman: guess real player or club names from the database. Hints unlock as you miss |
| `lucky.html` | Feeling Lucky: a spinning wheel that picks a game from the site, with a random challenge |
| `trophy.html` | Unified dashboard pulling your saved stats from 13 games: Career, Manager Mode, Arcade Cup, Transfer Market, Referee, Fantasy, Daily Baller, Packs, Penalty Shootout, Quiz, Hangman, Bingo and Kit Lab. Works out an overall rank from all of them |

### Shared engine files (not pages)
| File | What it is |
|---|---|
| `nom3d.js` | The shared 3D kit (global `N3`): pitch, stadium, players with a full pose rig, ball, cameras, sound effects, WebGL checks. Used by the referee simulator, the Practice Lab and the Arcade 3D views. |
| `ref3d.js`, `ref3d_inc.js` | The referee simulator's engine (global `W3`): the live 11 v 11 match, then the staged incidents, the 3D VAR replay and how each decision plays out. |
| `lab.js` | The Practice Lab's drills and physics (used by `physics.html`). |
| `dbupdate.js` | The live database updater: asks Wikidata and Wikipedia (straight from your browser) for squads, stadiums, managers and histories and keeps the result in a local overlay that `database.js` applies. Powers the Live updates tab; with `data-auto` on its script tag (as in `index.html`, `app.html` and `database.html`) it also refreshes a few leagues at a time in the background (each league about weekly, at most one quiet run every 20 minutes). |
| `nom-net.js`, `sw.js`, `version.json` | Offline cache, update pill and the build number the Arcade compares against. |
| `vendor/three.min.js` | Three.js r128, bundled locally. |

### Social / utility
| File | What it is |
|---|---|
| `multiplayer.html` | Prediction battles, leaderboards (Firebase-backed) |
| `community.html` | Live chat channels (Firebase-backed) |
| `connect.html` | AI provider key manager for AI Saver Mode in `app.html` |
| `firebase-config.js` | Firebase credentials used by multiplayer/community |

### Custom 3D models (optional)
| Path | What it is |
|---|---|
| `models/README.txt` | Instructions for dropping your own `.glb` player models (`player_home.glb`, `player_away.glb`) into `career.html`'s match-day scene. Fully optional — everything works with built-in placeholder mannequins if you skip this. The referee simulator, Arcade and Practice Lab draw their own players with the shared 3D kit and do not read this folder. |

## 🔗 How the linking works

Every page's navigation is hardcoded by filename — `index.html`'s shop grid and quick-links sidebar, and `app.html`'s tab bar and Quick Start modal, both link to every file listed above. As long as filenames aren't changed and everything sits in one folder, nothing needs reconfiguring.

## 📊 Data freshness

`database.js` includes a `meta` object with a `lastFullReview` date and per-league verification timestamps (`window.NOMDB.meta`); that is the *built-in* data, researched by hand. `database.html` shows its date, and the date of the last live update if there is one.

## 🔄 Live database updates

There is no server behind this site, so the update runs **in your browser**: open `database.html` → **🔄 Live updates**, pick leagues and press **Update now**. You do not have to: the Database page also starts a quiet update by itself a moment after it opens (up to three leagues that are due), and a status line under the title says what it is doing, what it found, or why it could not run. If nothing seems to happen, press **🩺 Test connection** in that tab: it checks Wikidata search, the Wikidata query service and Wikipedia one by one and names the one that is blocked (offline, an ad blocker, a school or work network). It asks Wikidata (and, for the history text, Wikipedia) directly, one club at a time and politely (rate-limited, retried, stoppable), and stores the result in this browser (`localStorage`, key `nom_db_overlay`). `database.js` applies it on top of the built-in data on every page, so Career, Arcade, Manager, Transfer Market and the rest see it too, offline as well.

What it brings in:
- **Clubs:** current stadium, capacity (only if it is close to the reviewed figure), coordinates (a map link on the club page), manager, founding year and a short Wikipedia history.
- **Squads:** players Wikidata lists at a club that the database does not have are added (squads are filled up to about 24, keeping a sensible mix of keepers, defenders, midfielders and forwards). Lower-division clubs that had no players at all get a squad this way.
- **Transfers:** a player the database has at club A whom Wikidata now lists at club B, with a start date after the database's last review, is moved to B (marked ↔ on the club page).

What it does *not* do, so nothing is misleading:
- **Ratings are estimates.** Wikidata has no ratings. Added players get an estimated overall and stats from their club's level and position, always marked *est.* Players already in the database keep their own ratings.
- **Nobody is deleted.** Players who left for clubs outside the database, retired, or were released stay until you reset (Wikidata's "left the club" data is too patchy to trust).
- It is only as current as Wikidata's volunteer editors, and a club it cannot match to a Wikidata page is left exactly as it was.
- Players are matched by name, age and position; unusual spellings can occasionally cause a missed match.

Controls: league picker; tick boxes for the three kinds of data; **Stop**; **Reset to built-in data**; **Save live data to a file / Load a saved file** (to carry an update to another device, since browser storage is per device); and *Keep it up to date automatically*, which refreshes the two stalest leagues in the background at most every six hours (top leagues weekly, others every three weeks, skipped when offline or on data-saver) and shows a small notice when it does. Switch it off there. If the connection is down or Wikidata is busy, the built-in data is simply used and a message says so.

**Tested how:** the matching, estimating, transfer, retry, offline, storage-full, stop, import/export and page code were tested against a *simulated* Wikidata and Wikipedia (the build environment cannot reach the real services). The queries use standard Wikidata properties, but they have not yet been run against the live service, so the first real run is the real test; if a club is not found or a query times out you will see it in the "not found" and "request errors" counts.

## 🌍 Current database scope

- **22 leagues**: Premier League, Championship, League One/Two, Scottish Premiership/Championship/League One/League Two (England + Scotland full pyramids), La Liga, Bundesliga, Serie A, Ligue 1, Eredivisie, Primeira Liga, Brasileirão, Liga Profesional (Argentina), Liga MX, MLS, Saudi Pro League, J1 League, Women's Super League, Egyptian Premier League
- **71 national teams** across UEFA, CONMEBOL, CONCACAF, AFC, CAF
- **1408 players listed** across **318 clubs**. Only **31 clubs** have a full squad (11+ players). Most clubs have only a handful of players, so the database is far from complete. See the coverage table below.
- **Known gap**: Oceania has no domestic league yet, and Africa is covered by Egypt only so far. Ask to have a specific league added if it matters to you.

## Database coverage (current)

| League | Clubs | Players listed | Clubs with a full squad (11+) |
|---|---|---:|---:|
| Premier League | 20 | 355 | 17 |
| EFL Championship | 24 | 192 | 3 |
| La Liga | 20 | 148 | 3 |
| Bundesliga | 18 | 79 | 1 |
| Serie A | 20 | 114 | 2 |
| Ligue 1 | 18 | 76 | 1 |
| Eredivisie | 18 | 80 | 2 |
| Primeira Liga | 18 | 48 | 0 |
| MLS | 8 | 22 | 0 |
| J1 League | 8 | 18 | 0 |
| Saudi Pro League | 8 | 24 | 0 |
| Scottish Premiership | 12 | 57 | 1 |
| EFL League One | 24 | 0 | 0 |
| EFL League Two | 24 | 0 | 0 |
| Scottish Championship | 10 | 0 | 0 |
| Scottish League One | 10 | 0 | 0 |
| Scottish League Two | 10 | 0 | 0 |
| Brasileirão Série A | 10 | 51 | 1 |
| Liga Profesional | 8 | 25 | 0 |
| Liga MX | 8 | 25 | 0 |
| Women's Super League | 12 | 57 | 0 |
| Egyptian Premier League | 10 | 37 | 0 |
| **Total** | **318** | **1408** | **31** |

## 🧠 Tactics Simulator 11 v 11 (`tacticsim.html`)

A full 90-minute 11 v 11 match that you steer with tactics. Pick two sides (clubs or nations from the database), go to the dressing room, set your plan, kick off, and keep changing it while it plays out in 3D.

**What you can set**
- **11 style presets** (Balanced, Tiki-taka, Gegenpress, Low block, Route one, Total football, Counter-attack, Wing play, Possession, Offside trap, Park the bus) and **16 formations**.
- **30 team instructions**: mentality, work rate, tempo, passing style, width, risk, build-up, focus of attack, final ball, crossing, dribbling, long shots, overlaps, team shape, counter-attack, time-wasting, defensive line, pressing and where it starts, tackling, offside trap, marking, counter-press, which foot/side to force, corner/free-kick/throw-in routines and more.
- **34 roles** (Sweeper keeper, Ball-playing defender, Wing-back, Regista, Box-to-box, Trequartista, Inside forward, Poacher, False nine…) plus **9 individual instructions per player** (duty, roaming, shooting, passing, dribbling, crossing, closing down, tackling, width).
- **Starting XI and bench** (free swaps before kick-off), up to 3, 5 or 6 substitutions, and an optional **assistant manager** who makes changes for you.
- **Save your own tactics** by name (stored in this browser) and load them in any match.
- The opponent is an **AI manager**: it picks a style from team rating and style, and changes mentality, shape and subs during the match depending on the score and the clock. In the Tactics tab you can view its current plan (read-only).

**While it plays**: speeds ½× to 32×, pause (the match pauses while a tactics panel is open, switchable), skip to the next goal / +5 / +15 minutes / half-time / full-time, seven camera modes (Auto, Broadcast, Tactical, Touchline, Behind the ball, Behind goal, Follow a player), a 2D radar with each side's defensive line, live stats (possession, shots, xG, passes, tackles…), xG timeline, shot map, heatmaps (team or single player), average positions and a pass network, a match feed, player ratings and man of the match.

**Keys**: Space pause · 1–7 speed · C camera · T tactics · P players · B bench · S stats · H heatmaps · F feed · Esc close.

**Squads**: clubs use their database players; **nations are built from every database player of that nationality** (best 24 by position). Teams with fewer than 16 real players are topped up with weaker "Academy" fill-ins so there is always an XI plus a bench. The team lists show this on every row (green = full squad, yellow/red = fill-ins), and the lists put full squads first.

**Honest notes (beta)**
- The engine is a real simulation (22 players with positions, stamina, passing lanes, offsides, fouls, cards, set pieces, shot quality), not a random-number scoreline, and tactics do change the match. But the balance is **still being tuned**: some extreme styles (Gegenpress against Gegenpress, Tiki-taka) are far more frantic than real football, passes per match are about double real life, and corners are too rare. Read the numbers as a game, not a prediction.
- It was tested in a headless browser (set-up, tactic changes, kick-off, all cameras, skip to half-time and full-time, summaries, rematch). It was not tested on a phone, with a real GPU, or with sound.
- Without WebGL the page falls back to the flat 2D pitch.
- Files: `tacticsim.html` (page), `tacui.js` (flow and loop), `tacpanels.js` (panels, stats, heatmaps), `tac3d.js` (3D view), `tacsim.js` (formations, roles, instructions, presets), `tacengine.js` (the match engine).

## 🐛 Known limitations (stated plainly)

- No real backend — all progress (career saves, pack collections, quiz streaks) is stored in **your browser's localStorage**, per-device, per-browser. Clearing browser data erases it.
- The built-in squad data is manually researched and verified per league. Live updates (above) can add players, managers and stadium facts from Wikidata, but their ratings are estimates and they were only tested against a simulated Wikidata, not the real one.
- Most clubs have only a handful of players. Lower divisions (League One/Two in England, Scottish League One/Two and the Scottish Championship) have club names and stadiums but no player squads yet.
- Player ratings (ovr, pac, sho and so on) are estimates, not official ratings. Squad names come from research, not a live feed, so they can be out of date.
- The Arcade's 3D arena was tried in a software-rendered desktop Chromium (every view, all the VAR checks, a phone-sized window, the slow-device downgrade and the 2D fallback) but not on a real graphics card or a real phone, so the frame rate on your own device is unproven. If it stutters, switch the 🎥 chip off; the game plays the same in 2D.
- The Arcade's slow aim line was checked with scripted sticks in a headless browser (throw-ins and corners from every angle, hundreds of free-kick shots, goal kicks, two players on one keyboard), not with a real controller, so how the turn speed feels in your hands is unproven. It is two numbers (`AIM_SET` for restarts, `AIM_CHG` while a shot charges, in radians a second) just above `looseFromOwner` in `arcade.html` if you want it faster or slower.

## Running offline

Everything here works with no connection after the first visit: the service worker (`sw.js`) caches every page and asset, and `fonts/` and `vendor/` hold the fonts and Three.js locally.

- **Works offline:** all single-player games, the database, Trophy Cabinet, Manager Mode, Transfer Market, Referee Career, Career Mode, Fantasy, Packs, Radio, Quiz, Tactics, Penalty Shootout, Arcade Cup, Kit Lab, Matchday Bingo, Football Hangman and the 3D pages.
- **Needs internet:** sign-in and cloud saves (`login.html`), community chat (`community.html`), online multiplayer (`multiplayer.html`), the AI Connect page and the AI features in `app.html`. These show a clear message offline; the rest of the site still works.
- Service workers need the site served over `http://localhost` or `https://`. Opening the files straight from disk (`file://`) skips the offline cache.
- Clearing site data removes the cache and your saved progress. Each page updates its cache on the next online visit.

## Adding real squads (tools/import-squads.js)

The importer puts squads into `database.js` from a CSV you provide. It doesn't fetch data itself.

```
node tools/import-squads.js template champ      # CSV skeleton with the league's club names
node tools/import-squads.js check   my.csv      # validate only
node tools/import-squads.js apply   my.csv      # dry run: shows what would change
node tools/import-squads.js apply   my.csv --write   # save (a database.js.bak backup is made first)
node tools/import-squads.js coverage            # per-league coverage report
```

- Columns: `league,club,name,pos,age,nat,ovr,pac,sho,pas,dri,def,phy`. `ovr` and the stats are optional. If you leave them blank, the player is marked `est:1` and the stats are estimates.
- A club's squad is replaced by the rows given for it. The dry run shows how many existing players would be dropped, so check that before you use `--write`.
- Nationality uses ISO codes such as `GB-ENG`, `GB-SCT`, `NL`, `IE`.
- Ages and nationalities should come from a source you're allowed to use. The tool doesn't check them against the internet.
