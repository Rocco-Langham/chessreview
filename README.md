# ChessReview ♞

Type in any chess.com username and get a full review of the account, built live from chess.com's public API.

## Run it

```bash
npm install
npm start
```

Then open http://localhost:5180. You need Node 18 or newer. The only package is [chess.js](https://github.com/jhlywa/chess.js), which handles the rules of chess.

## What it shows

- **Profile:** avatar, title, country, player rating and style, current and best rating for each time control, puzzles, FIDE
- **Overview:** games, score, performance, accuracy, a rating chart for each time control, a summary and results by colour and time control
- **Player ratings:** on the Style tab: five 1–99 ratings (Attack, Defence, Stability, Accuracy, Clock) as bars, an overall number and a style label (Attacker, The Wall, The Rock, Precise, Speedster or All-rounder). Hover or tap a rating to see how it was worked out. Results are measured against what the rating gap predicted and against the player's own usual result, so they describe style rather than strength (50 is typical). Small samples are pulled towards 50. The overall number and style label also show in the profile box (click it to jump to the Style tab), and the ratings appear side by side in Head-to-head.
- **Psychology:** a web chart on the Overview of six traits, each 1–99 with a one-line verdict: tilt control (results after a loss), confidence (after a win), fighting spirit (how soon they resign), patience (game length), risk-taking (draws and quick decisive games) and stamina (late in a long session vs early on). Hover or tap a trait to see how it was worked out.
- **Openings:** their repertoire as White and Black. Click an opening to see its variations, most common lines, accuracy, average length, trend, how they lose it, and recent games. Each opening and line is shown on a chessboard you can step through. The move explorer has a board with arrows for their three most common next moves.
- **How to beat them:** a plan built from their games. It shows the first move they handle worst when you have White, and your best reply to their usual first move when you have Black. It also gives tips on time control, colour, clock pressure, endgames, tilt, time of day and draws, each with how many games it's based on.
- **Play twin:** play against a clone of the player. While the position matches one from their games, the twin picks each move as often as they really played it, and tells you so ("played Nf6 in 32 of 179 games"). Once the game leaves their games, a built-in engine takes over, tuned to roughly their rating. You can play as White, Black or a random colour, click or drag pieces to move, choose which piece to promote to, play with an optional clock (3+2, 5+0, 10+0 or 15+10), and undo moves. When the game ends, **Review this game** opens it in the game viewer with the mistake check, and **Copy PGN** copies it to paste into chess.com or Lichess.
- **Style:** activity heatmap, score by hour, results against weaker and stronger players, how they win, lose and draw, momentum after wins and losses, game length, and their most played opponents
- **Games:** every game, searchable. Click one to open the game viewer.
- **Game viewer:** replay any game on a board with both players' clocks and the time spent on each move. "Check for mistakes" runs the built-in engine over every move, marks blunders (??), mistakes (?) and inaccuracies (?!), shows the better move as an arrow, draws an evaluation graph you can click, and lists the key moments. It's a quick check at low depth, not Stockfish.
- **Head-to-head:** compare the player with anyone else on chess.com: ratings, score, performance, accuracy, streaks, time losses and favourite openings side by side for the same period and filters, plus their record against each other and every game between them.

Use the filters (period, time control, rated) to focus every tab. For example, set the time control you'll actually play them in before reading the game plan.

You can share any review by its link, for example `/u/hikaru`.

## How it works

`server.js` is a small Node server with no dependencies. It serves `public/` and proxies `/api/*` to `https://api.chess.com/pub/*`. The proxy is needed because chess.com's Cloudflare blocks browser-style requests to the API. The server also:

- caches responses: finished months are kept for 30 days and saved to `data/cache/` so they survive restarts, the current month and profiles for 5 minutes
- if chess.com fails, serves the last copy it has instead of an error
- sends at most 3 requests to chess.com at a time, and no more than about 8 a second
- limits each visitor to a burst of 150 lookups that reach chess.com, then 2 a second (cached lookups don't count). Change this with `RATE_BURST` and `RATE_PER_SEC`
- if chess.com rate limits or blocks it, stops sending requests for a while and tells the browser to wait and retry
- only allows the read-only endpoints the app uses

The browser also keeps each player's finished months (in IndexedDB, for 60 days), so going back to someone you've looked at before only fetches the current month.

## Sharing

The address bar always matches what's on screen: the tab, the filters, the head-to-head player and the open game, e.g. `/u/hikaru?tab=openings&period=12&tc=blitz`. Copy it (or use **More → Copy link to this review**) to share exactly what you're looking at. In the game viewer, **Share** copies the PGN or a link to that game.

Only standard chess games are analysed. Variants such as 960, bughouse and crazyhouse are skipped.
