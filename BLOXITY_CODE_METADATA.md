---
canDie: true
hasScore: true
---

# Lucky Block Race: Boxity integration

Lucky Block Race: a block-world race and battle over the sea, in two stages. **Race:**
everyone starts in a glass cage floating over their own rainbow lane; when the cages
open you drop in and run it, breaking the Lucky Blocks in your way for random items
(swords, bows, armor, potions, TNT, warp pearls, blocks - or an unlucky surprise), past
five checkpoints to the finish portal. The first finisher starts a 45 s clock for
everyone else; falling before the battle just sends you back to your last checkpoint,
and nobody can hurt anybody yet. Each section of the lanes has an obstacle, the same in
every lane: a low hurdle, stone pillars, a two-block gap to jump (or bridge), a jump pad that
throws you over a three-high wall, or speed strips. Lucky blocks can also give one-tap
building items - a Pop Wall (a 3x3 wall in front of you), a Sky Tower (lifts you on a column
with a platform) and a Bridge Orb (thrown, it lays a bridge three wide at your level) - and
fun surprises: a rocket boost down your lane, a few seconds as a giant, or the floor ahead
turned to bounce gel. Loot flies out of the block into your hotbar, coloured and chimed by
its rarity; hits land with a little zoom punch and the target freezes for a blink. In first
person your item is big in a fist at the lower right and a blade swings in a real slash
(wind-up, cut, recovery); the bow is held by its grip, upright with the string toward you,
and drawing it pulls the string back in three steps with an arrow on it, lifted toward the
crosshair (a little tremble at full draw); held items are bigger on avatars too. Every weapon sounds its
own: swords cut sharper and their blades ring (blaze breathes fire), a pickaxe whooshes
heavier; a hit you land thwacks with a crisp tick, kills in a streak ring higher, the bow
creaks and twangs, and sounds from others come from their side (stereo), all through a
limiter so a big fight never crackles. Only real players race; mobs climb out of the blocks
as often as good loot does. **Battle:** when the race clock runs out everyone goes
straight into a glass cage round the arena (with 5 bonus hearts), and bots join to make
it a fight of four (none once four people are in the room); the cages open, a pink zone closes in and hurts anyone outside it,
and the last one (or team) standing wins. The room can vote NO BOTS (a lone player
always gets bots), and once every real player is out the round ends. Players arriving
mid-round can WATCH it, or join on a free lane while the race is young; while watching,
V (or FREE CAM) switches from following a fighter to a free camera that flies anywhere
(WASD, Space up, C down, Shift fast) - only the view moves, nothing goes to the server.
The arena changes every round; one of them, Wild Hills, has natural ground made from the
round's seed (gentle hills, sandy dips, rocks, trees and boulders for cover - never a
step of more than one block). Armor (iron and diamond pieces, and rarely whole Diamond or Lucky sets, from lucky blocks) is
worn, not carried, and takes a share off hits; the full Lucky set also heals. It isn't
drawn on the body: only its protection shows, as a shield bar above the hearts. What
doesn't fit the 9-slot hotbar goes into a 27-slot bag (E, or the ••• button by the
hotbar), where stacks can be moved between the bag and the hotbar. Controls: WASD move,
Space jump, Shift sprint, C crouch, E bag, F fullscreen (inside the Boxity portal it
asks the portal through the SDK, on its own page the browser). Settings has a Show FPS
switch (the counter also shows when Boxity's show_fps setting is on). On phones and
tablets the game draws at most 60 frames a second (a 90/120 Hz phone doesn't chase 120:
cooler, longer battery, steadier); a phone that can't hold 45 even at the lowest
resolution switches to a steady 30 for the session, and Settings has a Battery saver
(30 FPS) switch on touch devices. Desktop is uncapped, as before. While the loading
screen is still up the game compiles the shaders of everything it can show (effects,
mobs, held items...), loads the emoji and symbol fonts the HUD uses and builds the audio
engine (suspended until the first tap), so the first seconds of play and the start of a
round don't freeze; item icons and models are built a few at a time in idle moments.
Behind the loading screen only one frame in eight is drawn (it covers the game), so a
phone's time goes to what's still loading; it waits for your avatar at most 1.2 s after
the world is drawn, and the automatic quality drop only starts watching once the game is
on show (loading hitches don't count). Held upright, the corner buttons sit under your
name tag and the rest of the top HUD starts below them; sideways, the hotbar is sized so
it never runs under the action buttons.
Touch players get aim
help (Settings, on by default; touch only): while HIT is held the view turns gently
towards the enemy nearest the crosshair (within 6 blocks and 30 degrees, in sight, never a
teammate; fighters only in the battle, mobs in your lane), and enemies in reach are a
little fatter for their swings. The host checks every hit as for anyone (reach, lane,
team): it only helps them point. In the battle, bots build walls of cover and
towers block by block. Unlucky
blocks can also let out a Brute (a slow, tough stone giant) or a pair of spiders (quick
and weak) that chase you down your lane - beat them or outrun them. Mobs move at their own
size, as drawn (a wide spider never walks half into a wall): they climb out only where they
fit, step apart instead of melting into one, a mob a block ends up inside steps out, and
nothing can be built into one. Up to 8 players a
room. The lobby is a little village square right in front of the start of the lanes (the
whole course is in view): a worn path from the spawn to the start line round a fountain
plaza, the sword case in a red-roofed toy shop, a cottage with a pumpkin patch, the
leaderboard on a roofed notice board, cherry-blossom trees, a pond with giant toadstools,
flower pots with the shop's best items floating over them, and a low hedge with an
invisible wall over it round the edge; when the round starts everyone is in a glass cage floating over their own
lane and drops in as the cages open. A countdown runs at the bottom of the lobby with
PLAYING / AFK and MODES. Then the room votes on the mode (Solo free-for-all,
2 Teams, Max Luck, Speed Run) and the bots (none / Easy /
Normal / Hard) in the mode picker, which opens by itself when the vote starts, and the
round starts. The arena's theme is one of twelve (Sunny Meadow, Frosty Peaks, Candy
Clouds, Dune Isles, Sky Castle, Ember Isles, Autumn Woods, Marble Temple, Jungle Ruins,
Mushroom Grove, Tropical Bay, Brick Town), at random and never the last one played. The
vote ends as soon as everyone has voted. Players who arrive
mid-round can spectate or join it on a free lane any time the race has 20 seconds or more
to go (even after someone has finished); the lobby says roughly when the next round
starts, and its four lucky blocks can be popped while you wait (no loot - a burst, maybe a
few seconds as a giant - and they come back). Racing alone still has a goal: gold, silver
and bronze medals by your run's time (cash and XP), your best time, and a see-through
ghost of your best run in your lane to race (kept on your device). Once the battle is down
to two sides the final duel starts: the zone closes fast and a minute at most is left.
Knocked out, NEXT ROUND takes you back to the lobby; 2nd and 3rd get a shown bonus. A win
shows a gold-framed card with a trophy crest, light turning behind it and confetti (not on
LOW), what you earned popping in as coloured chips (cash, XP, kills, the win, your race
medal and a new best, a level-up, quests done) and a bar running down to the lobby. In team modes
players are dealt evenly across the teams; there is no friendly fire and the whole
winning team wins. Cases unlock sword skins with the cash you earn (there are no
capes).

Progression: rounds give XP (playing, kills, lucky blocks, placement, wins); every level
pays cash and every fifth a free case. Three daily quests per player pay cash and XP the
moment they're done. Levels show on name tags. Fifteen titles are earned by playing (Rookie,
Champion, Speedster for a gold medal, Mob Slayer, Star Collector, Legend...): the first is
worn at once, any earned one can be picked in the backpack (with what earns the rest), and
everyone sees it under your name; a round that earns one shows a NEW TITLE chip. Trails
(Sparkles, Hearts, Bubbles, Flames, Rainbow) unlock at levels 2, 4, 7, 10 and 15 and follow
you as you run for everyone to see (one instanced mesh; not on LOW). While you wait in the
lobby, lucky stars sit about the village paths (a new one every 3 s, six at most): running
into one pays 5 cash and 2 XP, up to 10 a round, with a counter by your cash. Arrows hit mobs
in your lane too. Waiting is short: 25 s in the lobby after a round (35 s before the first),
a battle of at most 2:45 with the zone from 15 s. PLAY WITH FRIENDS (a wide button in the
lobby menu; FRIENDS in the phone's menu bar) gives a link straight into your server -
Boxity's invite link (`social.getInviteFriendsLink`, after `game.updateRoom`), or this
page with `?roomId=` without the SDK - to copy, or on a phone share to a chat app; it says
how many seats are free, and lists your Boxity friends (online first) with an INVITE button
each (guests get a SIGN IN button). A friend who opens the link lands in your server and is
told so; if it's full or gone they're told they're in a new one. Quick chat (T or the chat button) sends
one of ten fixed lines to everyone in your zone, so guests and offline players can talk
too; Boxity chat bubbles still show over names.

The game runs in `shared/host.js` (rounds, rules, bots), the same code in the Colyseus
room (`server/src/rooms/GameRoom.js`) and in the offline stand-in in the browser
(`client/src/net/localServer.js`). Player saves are `shared/logic.js` profiles. The host
checks every reported position (`shared/movecheck.js`: speed budget, flying, walking
through walls) and puts cheaters back; reach, attack speed and dig time were already
checked. `npm run loadtest` in `server/` drives fake players against a local server.

## Leaderboards

Scores are reported by the **game server**, never by the client
(`server/src/bloxityLeaderboards.js`, `BLOXITY_LEADERBOARDS`). Every ~20 s and when a
player leaves, each pod sends the changed scores of its verified players to
`POST {api}/v1/leaderboards/hosted/{BLOXITY_GAME_ID}/report` as `legion_<userId>`.

| Board      | Label          | Score                                | Format |
|------------|----------------|--------------------------------------|--------|
| `wins`     | Wins           | `profile.wins`                       | number |
| `kills`    | Kills          | `profile.kills`                      | number |
| `games`    | Rounds Played  | `profile.games`                      | number |
| `playtime` | Minutes Played | `floor(profile.stats.playtime / 60)` | number |

All four are `order: desc`, `mode: best`, `reset: none`.

## Gems purchases

Boxity's purchase webhook goes to `POST /api/gems/webhook` on the game server. It is
recorded in the database by `transactionId` (idempotent) and applied exactly once by
the pod the buyer plays on. Unknown skus are answered 400 so Boxity refunds them.

| Sku          | Grant                                          |
|--------------|------------------------------------------------|
| `cash_small` | +1,500 cash                                    |
| `cash_big`   | +8,000 cash                                    |
| `vip`        | x2 cash from every round (permanent)           |
| `starter`    | Inferno sword skin + 1,500 cash                |

## Rewarded ads

The client sends `adReward { placement, rewardToken }`; the server verifies the token
with `POST {api}/v1/ads/reward/verify` before granting anything. Placement:
`free-cash` (+150 cash, 3 min cooldown).

## Open Rooms

Each pod reports its rooms every 2 s to `POST {MATCHMAKER_REPORT_URL}/{BLOXITY_GAME_ID}/rooms`
(`server/src/legionRoomReporter.js`, installed after `listen()`), so they show under
"Open Rooms" on the game page. The client joins `?roomId=` at launch and falls back to
normal matchmaking if that room is gone or full.

## Avatars

Everyone plays as their Bloxity avatar (`client/src/game/avatar/`): the base
`player.glb` rig with the player's skin (shirt, pants and face composited by Boxity),
body parts, hats / hair / masks / back items / accessories, body proportions, or their
own uploaded character (`characterId`). The client sends `look { equipped, proportions }`
when it joins and whenever the outfit changes; the host cleans it (small objects of short
strings and numbers) and shares it in the roster, so every client dresses everyone the
same. Bots wear the base body. Each avatar is posed in code: breathing and glancing
around when standing, a bouncing walk, a leaning sprint, crouching, jumping, a sword slash
with a wind-up and follow-through, a flinch when hit, and looking up and down; it carries
the held item in its right hand. Capes are not shown in the game. Until an avatar has loaded (or if its
assets fail), a blocky stand-in is drawn. The nearest 4 / 10 / 12 characters (LOW /
MEDIUM / HIGH) are avatars; anyone further away is a blocky figure.

## Server environment

Hosted on Bloxity Legion as game `lucky-block-race` (`.github/workflows/deploy.yml`: the
`dev` branch to the dev channel, `main` to prod; seatCap 8 = the room's maxClients). On a
deploy or scale-in (SIGTERM) each room locks, lets a round being played finish (8 min at
most, `GameRoom.onBeforeShutdown`), starts no new one, saves everyone and lets them go:
their client rejoins through the matchmaker onto the fresh pod. The workflow's calls to
Bloxity (`.github/scripts/bloxity-call.sh`) retry for about 10 minutes while the platform
is down or busy (no answer, 429, 5xx); a refusal fails at once with the reason on the PR.

An error in a message handler, the game loop or a timer is never fatal:
`GameRoom.onUncaughtException` logs it (one line with where it happened, so Boxity's Game
Health shows the place; `server/src/errors.js`) and the room carries on. Without it
Colyseus shut the whole server down on the first error. A game loop failing for 2 s in a
row calls the round off (`GameHost.abortRound`): everyone back to the lobby.

| Variable                | Purpose                                                       |
|-------------------------|---------------------------------------------------------------|
| `BLOXITY_REPORT_TOKEN`  | Token for leaderboard and room reports (none set = no reports) |
| `MATCHMAKER_REPORT_URL` | Where the Open Rooms reporter posts (injected by Boxity hosting) |
| `BLOXITY_GAME_ID`       | Hosted game id for reports (default `lucky-block-race`)           |
| `LEGION_WEBHOOK_SECRET` | Must match the webhook's `x-legion-webhook-secret` header     |
| `MONGODB_URI`           | Shared database for profiles and Gems grants (SQLite without) |
| `BLOXITY_API_URL` etc.  | Platform URLs; production defaults (`server/src/bloxityEnv.js`) |
