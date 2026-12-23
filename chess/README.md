# gk chess

play chess against **gk engine**, a chess engine written from scratch for this page, and get every move graded the
way review tools do: brilliant, great, tricky, best, excellent, good, book, forced, inaccuracy, mistake, miss, blunder.

everything runs on your machine. no server, no network, no account.

## run it

open `chess/index.html` in a browser. that's it. (serving the folder with any static server works too.)

## what's in it

- **the engine** (`js/core.js`): 0x88 move generator (perft-verified), PeSTO evaluation with pawn structure, alpha-beta
  with a transposition table, null-move pruning, late-move reductions, killers, history and quiescence search.
- **strength dial 0 to 10000.** below 2000 it plays like a person: shallow search, noise, the odd careless move.
  from 2000 it plays properly, deeper as the number goes up, and above about 2600 it's at full strength and extra
  points buy more thinking time per move (up to about 6 seconds at 10000). the number is a dial, not a fide rating:
  a javascript engine in a browser tab is strong, but nothing plays at a real 10000.
- **grades on the board, instantly.** after every move (yours and the engine's) a badge appears on the top-right of
  the square the piece landed on. the position is graded while it's being thought about, by two background
  graders, so the grade is ready the moment the move lands. if a move comes faster than that, a quick first grade
  shows within about a tenth of a second and sharpens as the deeper search finishes.
- **one-grade mode.** instead of a strength, the engine can play only one kind of move: brilliants only, tricky only,
  blunders only, or any of the ten grades. it grades all its moves each turn and plays that grade when one exists,
  otherwise the nearest it can find (for blunders only, the worst move on the board).
- **three game types:** you vs gk engine, you vs ai, and ai vs ai.
- **built-in ai.** language models from 4b to 16b (qwen3, llama 3.1, mistral, gemma 2 and more) run inside the
  browser on your graphics card through webgpu (webllm, bundled in `vendor/`). nothing to install. the first time you
  pick a model the browser downloads it once (a few gb, from hugging face) and keeps it, so after that it works
  offline. needs an up-to-date chrome or edge with webgpu. ollama, lm studio or any openai-style local server still
  work too, under "other ways" in the new-game dialog.
- **two rule sets, for every game type:**
  - **legal only**: normal chess. an ai answer that isn't a legal move is asked again (3 tries), then a random legal
    move is played for it and counted.
  - **anything goes**: illegal moves count, yours included: drag a piece to any square. illegal moves are played on
    the board and graded on their own scale, with diamond badges:
    **rilliant** (illegal and 10%+ better than the best legal move), **i-tricky** (2 to 10% better), **i-good**
    (about the same), **i-mistake** (5 to 20% worse), **i-blunder** (20%+ worse), **friendly fire** (takes its own
    piece) and **regicide** (takes the king, which ends the game).
- **full anarchy.** a third rule set: everything in anything goes, plus summons and random events. on your turn you
  can summon a piece onto an empty square instead of moving (pawn 2, knight 4, bishop 4, rook 6, queen 10 points;
  pawns only on your own half). everyone starts with 2 points and earns 1 per move made. gk engine and the ais summon
  too. between turns, events can hit the board (rare, normal or wild): reinforcements, teleport storm, defection,
  promotion party, demotion, mirror world, earthquake, summon rain, identity crisis, pawn charge. nothing ever removes
  a piece directly: summons only land on empty squares and events only move, change or add pieces. pieces still get
  captured the normal way. summons show in pgn as drops (N@f5), events as comments.
- **show every move.** a switch that grades every legal move in the position, lists them under all 12 grades with
  the definition of each, puts grade badges on the target squares of whatever piece you pick, and draws arrows for a
  whole grade when you click it. works on any position in the game, not just the current one.
- **review.** accuracy for both sides, grade counts, a win-chance graph, and a best-move arrow on any move you step back to.
- **export.** pgn with grades and evals as comments (standard `$` nags and `[%eval]`), the full review as json, a
  markdown report, or copy the pgn. finished games are kept in **past games**, exportable as csv or json.

the exact grading rules are in [DESIGN.md](DESIGN.md#5-grading-rules-the-data-behind-every-badge).

pgn exports of "anything goes" games contain moves that aren't legal chess, so other chess programs may refuse to
load them; the json export keeps everything.

## credits

- pieces: "cburnett" set by Colin M.L. Burnett, GPLv2+ (via lichess). see `pieces/LICENSE.md`.
- built-in ai: WebLLM by the MLC team, Apache 2.0. see `vendor/web-llm/NOTICE.md`. model weights are downloaded
  from hugging face on first use and each model has its own license.
- fonts: instrument serif and recursive, SIL open font license (`fonts/`).
- evaluation tables: PeSTO by Ronald Friederich.
