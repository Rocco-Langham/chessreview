# ChessReview ♞

Type in any chess.com username and get a full review of the account, built live from chess.com's public API.

## Run it

```bash
npm install
npm start
```

Then open http://localhost:5180. You need Node 18 or newer. There are two packages: [chess.js](https://github.com/jhlywa/chess.js), which handles the rules of chess, and [Stockfish.js](https://github.com/nmrugg/stockfish.js) (the lite, single-threaded build, about 2 MB), which runs Stockfish in the browser. Stockfish is GPL-3.0 licensed.

## What it shows

- **Profile:** avatar, title, country, games played today (with wins, draws and losses, and how much their rating has gone up or down, updating live every minute; the ‹ › arrows flick between all games and each game mode), total games played, brilliant moves, current and best rating for each time control, puzzles, FIDE
- **Overview:** games, score, performance, accuracy, a rating chart for each time control (last 1 day, 7 days, 30 days or the whole period), a summary and results by colour and time control
- **Openings:** their repertoire as White and Black. Click an opening to see its variations, most common lines, accuracy, average length, trend, how they lose it, and recent games. Each opening and line is shown on a chessboard you can step through. The move explorer has a board with arrows for their three most common next moves. You can drag or click pieces to play any move and see how they do from there.
- **This is me:** in the profile box, **More → This is me** remembers your own account in this browser (no password, nothing sent anywhere). The home screen then shows a "Welcome back" card with links to your review, and a ★ Me button sits in the top bar.
- **How you can improve:** a tab that only appears on your own profile. It finds where you drop the most points (openings, losing on time, tilt, long sessions, time of day, games against lower-rated players, your weaker colour, early losses, blunders, endgames), ranks them by roughly how many game points each cost you, and gives a short "this week, focus on" list with concrete steps. It also lists your strengths and your least accurate losses to review in the game viewer.
- **How to beat them:** a plan built from their games. It shows the first move they handle worst when you have White, and your best reply to their usual first move when you have Black. It also gives tips on time control, colour, clock pressure, endgames, tilt, time of day and draws, each with how many games it's based on.
- **Play twin:** play against a clone of the player. While the position matches one from their games, the twin picks each move as often as they really played it, and tells you so ("played Nf6 in 32 of 179 games"). Once the game leaves their games, a built-in engine takes over, tuned to roughly their rating. You can play as White, Black or a random colour, click or drag pieces to move, choose which piece to promote to, play with an optional clock (3+2, 5+0, 10+0 or 15+10), and undo moves. When the game ends, **Review this game** opens it in the game viewer with the Stockfish review, and **Copy PGN** copies it to paste into chess.com or Lichess.
- **Style:** activity heatmap, score by hour, results against weaker and stronger players, how they win, lose and draw, momentum after wins and losses, game length, and their most played opponents
- **Games:** every game, searchable. Click one to open the game viewer.
- **Game viewer:** replay any game on a board with both players' clocks and the time spent on each move. Stockfish reviews the game as soon as it opens (about 10 seconds; you can keep stepping through moves meanwhile). Every move gets a label like chess.com's Game Review: brilliant (!!), great (!), best, excellent, good, inaccuracy (?!), mistake (?), miss and blunder (??). The label shows on the board and in the move list, with the best move as an arrow for bad moves. You also get a table of labels for each player, accuracy (chess.com's when the game has it, otherwise an estimate), an evaluation graph you can click and the key moments. Reviews are saved in the browser, so a game opens instantly the second time.
- **Brilliant moves:** a tile in the profile box (their brilliant moves in the games reviewed so far, kept between visits) and a card on the Overview tab. **Scan the last 20 games** has Stockfish review the player's most recent games (in the current filters) in the background, then counts their brilliant moves, great moves, mistakes and blunders and lists each brilliant move. Click one to open the game at that move. **Scan 20 older games** goes further back.
  - A move is **brilliant** when it's the best move (or nearly) and gives away material on purpose: after it, the opponent can win at least a piece's worth by capturing, and the position still isn't worse. It doesn't count when the game is already completely won. A move is **great** when it's the only good move: the next best is much worse. These are our own rules, so the numbers are close to chess.com's but won't match exactly.
- **Head-to-head:** compare the player with anyone else on chess.com: ratings, score, performance, accuracy, streaks, time losses and favourite openings side by side for the same period and filters, plus their record against each other and every game between them.

Use the filters (period, time control, rated) to focus every tab. For example, set the time control you'll actually play them in before reading the game plan.

You can share any review by its link, for example `/u/hikaru`.

## How it works

`server.js` is a small Node server with no dependencies. It serves `public/` and proxies `/api/*` to `https://api.chess.com/pub/*`. The proxy is needed because chess.com's Cloudflare blocks browser-style requests to the API. The server also:

- caches responses: finished months are kept for 30 days and saved to `data/cache/` so they survive restarts, the current month for 45 seconds, profiles for 5 minutes
- if chess.com fails, serves the last copy it has instead of an error
- sends at most 3 requests to chess.com at a time, and no more than about 8 a second
- limits each visitor to a burst of 150 lookups that reach chess.com, then 2 a second (cached lookups don't count). Change this with `RATE_BURST` and `RATE_PER_SEC`
- if chess.com rate limits or blocks it, stops sending requests for a while and tells the browser to wait and retry
- only allows the read-only endpoints the app uses

The browser also keeps each player's finished months (in IndexedDB, for 60 days), so going back to someone you've looked at before only fetches the current month.

## Sharing

The address bar always matches what's on screen: the tab, the filters, the head-to-head player and the open game, e.g. `/u/hikaru?tab=openings&period=12&tc=blitz`. Copy it (or use **More → Copy link to this review**) to share exactly what you're looking at. In the game viewer, **Share** copies the PGN or a link to that game.

Only standard chess games are analysed. Variants such as 960, bughouse and crazyhouse are skipped.
