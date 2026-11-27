---
canDie: true
hasScore: true
---

# Lucky Sky Brawl: Boxity integration

Lucky Block Race: a block-world race and battle over the sea, in two stages. **Race:**
everyone starts in a glass cage floating over their own rainbow lane; when the cages
open you drop in and run it, breaking the Lucky Blocks in your way for random items
(swords, bows, armor, potions, TNT, warp pearls, blocks - or an unlucky surprise), past
five checkpoints to the finish portal. The first finisher starts a 45 s clock for
everyone else; falling before the battle just sends you back to your last checkpoint,
and nobody can hurt anybody yet. Only real players race; mobs climb out of the blocks
as often as good loot does. **Battle:** when the race clock runs out everyone goes
straight into a glass cage round the arena (with 5 bonus hearts), and bots join to make
it a fight of four (none once four people are in the room); the cages open, a pink zone closes in and hurts anyone outside it,
and the last one (or team) standing wins. The room can vote NO BOTS (a lone player
always gets bots), and once every real player is out the round ends. Players arriving
mid-round can WATCH it, or join on a free lane while the race is young. Armor (iron and diamond pieces, and rarely whole Diamond or Lucky sets, from lucky blocks) is
worn, not carried, and takes a share off hits; the full Lucky set also heals. It isn't
drawn on the body: only its protection shows, as a shield bar above the hearts. What
doesn't fit the 9-slot hotbar goes into a 27-slot bag (E, or the ••• button by the
hotbar), where stacks can be moved between the bag and the hotbar. Controls: WASD move,
Space jump, Shift sprint, C crouch, E bag. In the battle, bots build walls of cover and
towers block by block. Unlucky
blocks can also let out a Brute (a slow, tough stone giant) or a pair of spiders (quick
and weak) that chase you down your lane - beat them or outrun them. Up to 8 players a
room. The lobby is a small plaza right in front of the start of the lanes (the whole
course is in view: a gold runway, case stalls, the leaderboard, showcase pedestals, a
fountain); when the round starts everyone is in a glass cage floating over their own
lane and drops in as the cages open. A countdown runs at the bottom of the lobby with
PLAYING / AFK and MODES. Then the room votes on the mode (Solo free-for-all,
2 Teams, Max Luck, Speed Run) and the bots (none / Easy /
Normal / Hard) in the mode picker, which opens by itself when the vote starts, and the
round starts. The arena's theme is one of twelve (Sunny Meadow, Frosty Peaks, Candy
Clouds, Dune Isles, Sky Castle, Ember Isles, Autumn Woods, Marble Temple, Jungle Ruins,
Mushroom Grove, Tropical Bay, Brick Town), at random and never the last one played. The
vote ends as soon as everyone has voted. Players who arrive
mid-round can spectate or join it, taking over a bot (or a free lane) while the race is young. In team modes
players are dealt evenly across the teams; there is no friendly fire and the whole
winning team wins. Cases unlock sword skins with the cash you earn (there are no
capes).

Progression: rounds give XP (playing, kills, lucky blocks, placement, wins); every level
pays cash and every fifth a free case. Three daily quests per player pay cash and XP the
moment they're done. Levels show on name tags. Quick chat (T or the chat button) sends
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

| Variable                | Purpose                                                       |
|-------------------------|---------------------------------------------------------------|
| `BLOXITY_REPORT_TOKEN`  | Token for leaderboard and room reports (none set = no reports) |
| `MATCHMAKER_REPORT_URL` | Where the Open Rooms reporter posts (injected by Boxity hosting) |
| `BLOXITY_GAME_ID`       | Hosted game id for reports (default `lucky-islands`)              |
| `LEGION_WEBHOOK_SECRET` | Must match the webhook's `x-legion-webhook-secret` header     |
| `MONGODB_URI`           | Shared database for profiles and Gems grants (SQLite without) |
| `BLOXITY_API_URL` etc.  | Platform URLs; production defaults (`server/src/bloxityEnv.js`) |
