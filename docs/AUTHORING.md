# Authoring a unit (chapter ladder)

Reference unit: `src/content/web/http-request-response-basics/`. Read it first and match its voice and markup.

## Reader

Someone who starts at zero in this topic (and has not necessarily programmed). Plain, short English sentences. Define every term the first time it appears, before relying on it. Content language is English.

## Files

- `C01-<slug>.mdx` + `c01.episode.json`, `C02-...`, ... (6 to 9 chapters) replace `L1/L2/L3`. Delete the old files.
- Frontmatter: `title` and `level` (1 from zero, 2 building the model, 3 advanced). Levels only go up, one step at a time, and all three are used.
- The `.mdx` is exactly the shape of the reference's `C01`: imports, `export const unit`, `<Episode script={script} />`, then the hidden notes and `<PracticeCheck>` block.
- Keep a valid `interactives.json` demo (set its `level` to the step where its idea is taught; delete one that no longer fits). Its description must not mention removed content.
- Places default to neutral names; set `places` (episodes) or `scene.place` (exam) when the setting needs its own, e.g. "The clinic".
- Setting: one believable setting and cast per unit, different from other units (not the bakery). Rename the cast with `names` (episodes) and `scene.name` (exam); roles stay: `you` is the reader. Use `they` for unstated gender; never label levels "junior", "senior", "staff".
- Size: per chapter one main decision with its wrong branches and at least one later decision, 25-45 beats in total. Depth follows the topic; do not pad.

## No jumps

- Each chapter uses only ideas taught in earlier chapters (or in this one, above the point of use). If a unit depends on another unit, recap the needed idea in two or three sentences.
- Cover the whole topic of the unit: keep every concept the old version taught, and add the missing foundations and the important missing subtopics.
- Code only where code is the clearest vehicle. Before the first code, teach how to read it (what a program, value, function, etc. is, only as much as needed), as C07 of the reference does. Non-technical units use no code at all.

## Story: every chapter is one playable scene

Reference: `web/http-request-response-basics/` `c01.episode.json` + `C01-*.mdx` (approved by the user). Each chapter is `<Episode script={script} />` from `cNN.episode.json`, followed by a short notes block and `<PracticeCheck>` inside `<div data-after-episode hidden>`, headed with `###` (never `##`). Do not use `<Story>`, `<Shot>`, `<Say>` or long prose outside the scene: the lesson is taught inside it.

- Types: `src/lib/episode.ts`. Cast, sets and moods are the ones in that file and in `Character.astro`; icons are `fluent-emoji-flat` names (check they exist).
- Turn by turn: one short sentence or two per beat, and at most one new thing on the board per beat. A list grows by repeating its earlier items plus one. A character appears when they first speak.
- Decisions: a wrong choice does NOT return at once. It leads into a scene where the reader keeps deciding inside the mistake and it gets worse (2 or 3 levels deep), until a narrator beat starting "**Where it broke:**" shows the failure, and then `back` to the decision where the road began. Every wrong choice has `why`, saying why that road was not the answer. Options must be tempting; no silly ones.
- The right road explains as it goes, and has at least one later decision with its own wrong branch.
- Text is plain English; only backticks and `**bold**` markup. Code goes on a `code` board, a few lines, after the words needed to read it were taught.
- The stage builds with the words: nearly every explanatory beat changes the board (types in `src/lib/episode.ts`). `parts` highlights the piece being named; `message` grows a request or code with margin notes; `sequence` shows who sends what to whom (2-4 actors, short labels); `screen` is what the user sees; `bytes` counts characters; `bars` compares sizes or times; `flow` and `items` for the rest. Wrong roads show their consequence too. Never put an answer on the board before the reader chooses. At most 7 message lines of 45 characters and 14 byte cells.

## Questions (`exercises.json`)

- Each chapter has a `<PracticeCheck topicId="...">` for each topic it teaches.
- Per topic: at least 4 `practice` quiz items (easy recall) and 3 `exam` items (apply to a new case, discriminate, edge case). Exam `level` equals the chapter's level, so the exam climbs from basic to advanced.
- Wrong choices are real, tempting mistakes; the `explanation` says why the right one is right and why the tempting one is wrong. Never refer to choices by position.
- Vary `correctIndex` (choices are shown in file order). The correct choice must not be recognisable by being longest.
- Every exam item of a topic carries the same `reflection` string.
- Every exam item has a `scene` (`set`, `who`, `mood`, `line`, `board`): a character puts the case to the reader and the board shows it, without revealing the answer. See the reference unit.
- Code exercises only where writing code is the understanding; `solution`, `explanation` and `tests` required.

## Facts

State only what you are confident is correct. Do not invent statistics, studies, quotes or standards. Invented story numbers must be obviously part of the story.

## Verify

`bun run validate:content` (compiles every chapter, checks episode graphs, boards, topics, question counts, scenes) must report no problem for your unit, then `bunx prettier --write src/content/<track>/<unit>`. Do not run a build, do not touch git, do not edit files outside your unit folder.

## Lessons from earlier batches

- Explain every keyword and operator (`const`, `if`, `===`, `[a, b]`) before the first code that uses it; also terms like "server".
- Balance choice lengths: before finishing, count how often the correct choice is strictly the longest; keep it near one in three.
- Code exercise: the untouched `starterCode` must fail at least one test.
- Quote a `title` that contains `"`, `:` or `#`.
- The scratch directory is shared between parallel agents: put helper scripts in a subfolder named after your unit.
- Every exam `scene` sets `name` for its speaker (the same as in the episodes), or it shows the pilot's default name.
- Keep the stage short: a board no taller than about 6 rows (a sequence with a few steps, a message of at most 6 lines when its speaker also has a long line), and spoken lines under about 120 characters.
