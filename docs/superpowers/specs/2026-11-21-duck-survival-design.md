# Duck survival show — design draft (in the style of Squid Game, our own version)

Status: DRAFT, not approved yet. Written 2026-11-21 when the user's weekly limit was nearly used up. Continue from here.

## What the user asked for (their words, summarised)
- A long game with as many players as we can fit. Players are knocked out in every game until one winner is left.
- All the games of the show, with new names. Extra tie-break games when needed.
- "Same vibe as Squid Game".
- The giant doll that turns round becomes a duck: "almost the same shape, with changes, as a clear reference". Memes in it.
- Two ways to play:
  1. Everyone at home on their own device, with a big screen that only shows the action (a projector at a club event, or a stream).
  2. Everyone at home on their own device, with no big screen.

## Limits found
- Rooms today hold at most 8 players (`MAX_PLAYERS = 8` in src/shared/data.ts). This game needs its own bigger room type.
- The server is Render's free plan: one small instance that sleeps. A test with many sockets is needed before promising a number. 30–50 players is a guess to check.
- Rights: we cannot use the show's name, logo, music, guards' look, or the doll's exact design.
  - The childhood games themselves are fine (red-light/green-light, marbles, tug of war and so on).
  - A parody nod is fine (a giant duck doll that turns its head and sings). Copying the doll's shape and outfit closely is not.
  - We design our own duck doll that people recognise as the joke without being the same character.

## Games (names are proposals, Kuwaiti flavour; user to confirm)
| # | Show game | Our name (proposal) | How it plays on a phone |
|---|-----------|---------------------|-------------------------|
| 1 | Red light, green light | «وقف يا بط!» | Hold to run, let go when the duck doll turns. Moving while it watches = out. |
| 2 | Dalgona (carve the shape) | «نقش الكعك» | Trace the shape with a finger before time runs out. Off the line = cracked = out. |
| 3 | Tug of war | «شد الحبل» | Teams tap in rhythm. The losing team falls. |
| 4 | Marbles | «التيلة» | Pairs, a guessing game (odd/even). The loser of each pair is out. |
| 5 | Glass bridge | «جسر الزجاج» | Pick left or right on each step. Wrong glass = fall. Those behind learn from it. |
| 6 | Final duel | «النزال الأخير» | Last two players, a short 1v1. |

- **Tie-breaks:** when too many players are left, or none, add a quick game such as reaction tap, memory, or musical chairs.
- **Vibe:** the count of players left on a big counter; a prize jar (piggy bank) that fills; dramatic slow music (our own); eliminations shown with a meme (no gore); dorm-hall voting between games (optional).

## Approaches (user chose 1, 2D, on 2026-11-21)
1. **One server-run show, 2D top-down (Phaser) on every phone, big screen = spectator view.** (Recommended.)
   - Cheapest to run on phones with many players, and one code path for both modes.
2. **3D like the kart.** Looks bigger, but heavy with 30+ ducks on old phones and a lot more work per game.
3. **Turn-based / async.** Each game plays on its own and results are compared. Easy on the server, but loses the live tension.

## Open questions for the user
- Players at once: **up to 20** (user, 2026-11-21). A 20-player room on the free Render server is the target.
- The names above: ok, or other ideas?
- What does the winner get (a title on the leaderboard, XP)?
- Duck doll design: show 2–3 sketches first.

## Next steps once approved
Load test of the server with N sockets, then the room type for big games, then game 1 («وقف يا بط!») end to end with a spectator screen.

## 2026-11-28: first build, then the user's change of direction
- **Built (2D):** «وقف يا بط!» with these parts:
  - Server rules: src/server/redlight.ts.
  - 20-seat rooms: seatsFor() in src/shared/rules.ts.
  - The phone pad, the big screen and the phone room.
  - The test tools/redlight-check.ts: 20 phones; careless phones are caught and careful ones never; about 11 frames/s, about 570 bytes per frame.
- **User's verdict:** the 2D look is not liked. The game must be **3D**, as close as possible to the popular Squid Game games on Roblox. The server rules and the room plumbing stay; the view gets rebuilt in 3D.

## Research: what the popular ones have (2026-11-28)
**Roblox games:**
- Squid Game 2 remake: Season One, Season Two and Mingle modes, pentathlon between rounds, a guard role.
- Shrimp Game: story cutscenes and music.
- Red Light Green Light: one long level plus honeycomb, marbles, tug of war and glass bridge, with badges.
- Squid Minigames: 30+ games, and players vote on the next one.
- Fish Game: no pushing, several winners allowed.
- Squid Game X: daily rewards, a guard role, and a random "glass maker" who knows the safe panes.
- Squid Game Tower: a climbing obby with the doll.
- Impossible Squid Game: a glass-bridge obby.

**Crab Game (Steam, 35 to 40 players):**
- Squid Game games, plus original modes: Tag, Bomb Tag, Hide and Seek, Hat King, Lights Out, Stepping Stones, King of the Hill, Color Drive and Floor Is Lava.
- A cash prize for the last one, proximity chat, items to fight with.

**Squid Game: Unleashed (Netflix):**
- 32-player party royale.
- Glass Bridge, Red Light Green Light, Stair Race, Floor is Lava, and later season games.

**The show's games:**
- Season 1: red light green light, honeycomb, tug of war, marbles, glass bridge, the final.
- Season 2: six-legged pentathlon, Mingle.
- Season 3: hide and seek, jump rope, sky squid game.

**What makes them popular:**
- Faithful 3D arenas.
- A giant doll that turns its head, and guards.
- Numbers on matching tracksuits.
- A dorm lobby with the prize jar.
- Voting between games.
- Random roles: guard, glass maker.
- Badges and rewards.
- Spectating after you are out.

Sources:
- https://www.escapistmagazine.com/best-squid-game-experiences-on-roblox/
- https://en.wikipedia.org/wiki/Crab_Game
- https://kosgames.com/crab-game-gamemodes-guide-8549/
- https://www.netflix.com/tudum/articles/squid-game-unleashed-mobile-game-news
- https://www.netflix.com/tudum/articles/squid-game-games-explained
- https://www.bluestacks.com/blog/bluestacks-roundups/top-roblox-squid-game-experiences-en.html

**Open (user):** in 3D, are the contestants the club ducks or tracksuit duck models?
