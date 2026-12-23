# gk chess design contract

local design contract for `chess/`. it follows the antislop template the main site's `DESIGN.md` uses and
borrows its prism palette and type, so the two read as one family.

Mode: GAME & INTERACTIVE
Dial: ENERGY 3 / RHYTHM 4 / MOTION 2
(`prefers-reduced-motion: reduce` turns off piece slides, badge pops, the thinking dots and every transition.)

## 1. context

- **who it's for:** someone who wants a game against an engine and wants to know, move by move, how they played.
- **where it lives:** a folder of static files. open `chess/index.html` from disk or serve it. no network, no build,
  no accounts. the engine and the grader run in two web workers made from a blob of `core.js`, so it works
  from `file://` too. if a browser refuses the workers, the same code runs on the page thread.
- **what it has to do:** play from 0 to 10000 on the dial, grade every move as it's played (badge on the square it
  landed on), grade every legal move on demand (the switch), and export the result, the move list and the review.

## 2. personality & what we are not

- **idea:** a quiet board and a loud grader. the board stays neutral slate and paper; colour is spent only on grades.
- **voice:** lowercase, plain, short. "your move." "gk engine is thinking." no hype, no em dashes.
- **not:** a dashboard, a card wall, a gamified points screen, a fake rating estimate. accuracy is shown because it's
  computed from the same win-chance numbers as the grades; nothing on screen is invented.

### purpose of every technique (antislop r-31)

| technique | why it's here |
|---|---|
| grade badge on the top-right of the landing square | the core ask. you see the verdict where the move happened, for both sides. |
| "show every move" switch | the gimmick: every legal move in the position, sorted into all 12 grades, each with its definition. |
| target badges when a piece is picked (switch on) | answers "what happens if i move this piece there" before you commit. |
| category rows as filters (arrows on the board) | shows where a grade's moves are without reading notation. |
| eval bar | the same number the grades come from, so a grade never looks arbitrary. |
| best-move arrow when looking back | a non-best move is only useful if you can see what was better. |
| win-chance graph in review | shows where the game turned; the coloured dots are the moves that turned it. |
| one-grade engine mode | makes the grades something you play against, not just read: a blunders-only engine to practise punishing, a tricky-only one to practise spotting traps. |
| built-in ai (webllm) | the models run in the page itself, so playing against an ai needs no other app. loaded only when an ai option is opened. |
| anything goes for every game type | illegal play is the point of the mode, so you get to do it too, not only the ais. |
| dashed outline on hover (anything goes) | shows where a picked piece can land illegally without covering the board in 60 markers. |
| full anarchy: summons + events | the chaos mode asked for: both sides can add pieces and the board itself misbehaves, but no rule ever deletes a piece, so captures stay the only way to lose material. |
| gold dashed squares + bolt marks | an event changes squares nobody moved; outlining them (and marking the move it followed) shows exactly what happened. |
| local ai vs local ai | lets two small local models play while the grader keeps score: a way to watch how they actually play chess. |
| diamond badges for illegal grades | illegal moves need their own grades, and a different silhouette (diamond, not circle) means they can't be mistaken for legal ones even without colour. |
| "what the ais said" log | shows each model's raw answer, retries and illegal moves, so a grade is never a mystery. |
| piece slide (160ms) | tells you which piece the engine just moved. skipped for drag drops and reduced motion. |

## 3. palette & measured contrast

canvas, text and accent are the main site's prism theme. board and grade colours are new.

| role | token | value |
|---|---|---|
| canvas / panel / raised | `--bg` / `--panel` / `--raise` | `#0b0b0d` / `#121215` / `#1a1a1f` |
| text / muted | `--fg` / `--muted` | `#f3f1ec` / `#a6a3ab` |
| divider / control edge | `--line` / `--edge` | `#2a2a31` / `#7a7782` |
| accent / error | `--accent` / `--err` | `#8fd3ff` / `#ff8fa3` |
| light / dark square | `--sq-light` / `--sq-dark` | `#dcd8cf` / `#65707f` |

grade colours. every badge also carries its own glyph (`!!`, `!`, `!?`, star, thumb, check, book, arrow, `?!`, `?`,
x, `??`) in `#0b0b0d`, so colour is never the only signal, and a 2px `#0b0b0d` ring separates it from either square.

| grade | colour | glyph on fill |
|---|---|---|
| brilliant | `#2ad1c9` | 10.36:1 |
| great | `#6ea8ff` | 8.15:1 |
| tricky | `#c79bff` | 8.95:1 |
| best | `#8bd35b` | 10.83:1 |
| excellent | `#5fc98c` | 9.57:1 |
| good | `#a8c48e` | 10.26:1 |
| book | `#c9a37a` | 8.43:1 |
| forced | `#a6a3ab` | 7.91:1 |
| inaccuracy | `#f2c94c` | 12.39:1 |
| mistake | `#f59e4c` | 9.25:1 |
| miss | `#ff7aa2` | 8.01:1 |
| blunder | `#ff5c5c` | 6.50:1 |

| pair | fg | bg | ratio | min |
|---|---|---|---|---|
| text on canvas | `#f3f1ec` | `#0b0b0d` | 17.42:1 | 4.5:1 |
| muted on canvas | `#a6a3ab` | `#0b0b0d` | 7.91:1 | 4.5:1 |
| accent on canvas | `#8fd3ff` | `#0b0b0d` | 12.11:1 | 4.5:1 |
| muted on panel | `#a6a3ab` | `#121215` | 7.52:1 | 4.5:1 |
| error on panel | `#ff8fa3` | `#121215` | 8.65:1 | 4.5:1 |
| control edge on panel | `#7a7782` | `#121215` | 4.26:1 | 3:1 |
| coordinate on light square | `#47505d` | `#dcd8cf` | 5.74:1 | 4.5:1 |
| coordinate on dark square | `#f6f3ec` | `#65707f` | 4.54:1 | 4.5:1 |
| badge ring on dark square | `#0b0b0d` | `#65707f` | 3.91:1 | 3:1 |
| solid button text | `#0b0b0d` | `#8fd3ff` | 12.11:1 | 4.5:1 |

## 4. type, targets, shape

- **display:** instrument serif (wordmark, dialog titles, result, accuracy numbers). **body:** recursive, `CASL 1`;
  notation and numbers use `MONO 1` so move columns line up. both self-hosted in `fonts/`.
- **touch:** every control is at least 44px tall; move chips in the every-move list are 32px tall but 44px wide
  and sit in a scrolling list, the one declared exception.
- **radius:** `999px` for controls, `0` for content (board, dialogs, panels). badges are circles because they're glyphs.
- **spacing:** 4px base: 4, 8, 12, 16, 24, 32, 40, 48.

## 5. grading rules (the data behind every badge)

win chance = `1 / (1 + e^(-0.00368 * centipawns))`, from the mover's side. loss = best move's win chance minus this
move's. first match wins:

1. **forced**: only legal move. 2. **book**: in the built-in opening book.
3. **brilliant**: a real sacrifice (the opponent can now win at least 2 pawns more material than before, net of
   anything captured) that loses 2% or less, leaves you at 50%+, in a position that wasn't already 97%+ won.
4. **great**: the top move, every alternative at least 12% worse, not a recapture, not grabbing loose material.
5. **tricky**: loses 5% or less, and the opponent's most tempting reply (best at a 1-ply glance, looks at least
   0.8 pawns better than their real best) actually costs them 18%+ win chance and 1.5+ pawns.
6. **best**: the top move (or within 0.25% and 0.2 pawns). 7. **excellent**: 2% or less (and under 2.5 pawns).
8. **good**: 5% or less. 9. **miss**: 10%+ lost from a 75%+ position while staying at 40%+.
10. **inaccuracy**: 10% or less. 11. **mistake**: 20% or less. 12. **blunder**: more than 20%.

**speed.** each position is graded while it's being thought about (two grader workers when the machine has 4+
cores), so a move's grade is usually ready the moment it's played. each grading posts a quick first pass
(about 0.1s) and then a deeper one; a grade can move one step when the deeper pass lands. moves already 3.5+
pawns behind get a shallower search, since their grade won't change.

**one-grade mode.** the engine grades all its moves (book ignored) and plays the requested grade, strongest first
for brilliant/great/tricky/best and at random among them for the rest. with none available it walks a fixed list of
neighbouring grades and takes the move closest to the asked-for win-chance loss (blunders only: the biggest loss).

**illegal grades ("anything goes" ai games).** an illegal move is compared with the best legal move in the same
position: d = win chance after it (from the grading of the next position) minus win chance after the best legal move.
regicide if it takes a king, friendly fire if it takes its own piece, else rilliant d >= 10%, i-tricky 2% to 10%
(or 2.5+ pawns gained), i-blunder below -20% (or 8+ pawns lost), i-mistake -20% to -5% (or 2.5+ pawns lost),
otherwise i-good. the pawn counts matter in positions that are already won or lost, where win chance can't move. a legal move that takes a king left hanging by an
illegal one is also regicide.

**local ai turns.** each model gets the game so far, the fen, and (optionally) its legal moves, and must answer in
san. replies are read after stripping `<think>` blocks; markdown, castling with zeros and uci are accepted.

**full anarchy.** summons cost pawn 2, knight 4, bishop 4, rook 6, queen 10; start 2, +1 per move made, +3 on summon
rain. a summon only lands on an empty square (pawns: your own half only, so no summoning next to promotion) and uses
the turn. after each move, 10/20/35% (rare/normal/wild) chance of an event, never on two plies in a row, not in the
first 4. events are stored with the move they followed ("e2e4|~storm:b1.,e5N") so a game replays exactly. gk engine
summons when a 2-ply search after its best summon (minus 12cp per point spent) beats its chosen move by 60cp.

accuracy per move = `103.1668 * e^(-0.04354 * loss%) - 3.1669`, averaged per side.

## 6. states

- **grading:** a move without a grade yet shows a ringed `...` badge (board, move list, explanation).
- **every move:** loading = skeleton rows + `aria-busy`; terminal position = "no moves left to grade"; error = what
  failed + "try again" (restarts the grader); success = all 12 grades, empty ones say "none".
- **engine:** thinking = "thinking" next to its name and in the status line; error = message + "try again".
  in one-grade mode its name shows the mode ("blunders only") instead of a number.
- **every move:** while only the quick pass is in, the header says "quick look, refining".
- **built-in ai:** "looking...", then how many models fit and how many are already downloaded, or why it can't run
  (no webgpu, no usable graphics card). while a model loads the status shows a percentage and says the first load
  downloads it. running out of graphics memory says so and suggests a smaller model.
- **local ai:** server rows say how many models each server has and how many are in the 4b to 16b range, or why it
  couldn't be reached; models outside the range are listed but disabled. while a model thinks, the status counts
  seconds. if a server stops answering, the game pauses with the reason and "try again" / "check the setup". a saved
  ai game always comes back paused, so nothing starts asking servers on page load.
- **past games:** empty = "no finished games yet"; exports disabled until there is one.
- **export:** says how many moves are still being graded; copy failure selects the pgn for you.
- **destructive actions** (resign, clear all) take two presses within 3 seconds.
