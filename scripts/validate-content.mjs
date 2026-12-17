#!/usr/bin/env bun
// Guards against ROADMAP.md, src/data/roadmap.json, and the actual files under
// src/content/ silently drifting apart. Run via `bun run validate:content`
// (also part of `bun run check`). Exits non-zero on any problem.

import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { compile } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import emoji from "@iconify-json/fluent-emoji-flat/icons.json";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONTENT_DIR = path.join(ROOT, "src/content");

/** @type {string[]} */
const problems = [];
/** @type {string[]} */
const warnings = [];

async function loadRoadmap() {
  const raw = await readFile(path.join(ROOT, "src/data/roadmap.json"), "utf8");
  return JSON.parse(raw);
}

async function checkGeneratedDataIsFresh() {
  const generatorPath = path.join(ROOT, "scripts/generate-roadmap-data.mjs");
  const roadmapMdPath = path.join(ROOT, "ROADMAP.md");
  const roadmapJsonPath = path.join(ROOT, "src/data/roadmap.json");

  const [mdStat, jsonStat] = await Promise.all([
    stat(roadmapMdPath),
    stat(roadmapJsonPath).catch(() => null),
  ]);

  if (!jsonStat) {
    problems.push(
      "src/data/roadmap.json is missing. Run `bun run generate:roadmap`.",
    );
    return;
  }

  if (mdStat.mtimeMs > jsonStat.mtimeMs) {
    warnings.push(
      "ROADMAP.md was modified more recently than src/data/roadmap.json — " +
        "run `bun run generate:roadmap` and commit the result before finishing this session.",
    );
  }

  void generatorPath;
}

async function listContentUnits() {
  /** @type {{ track: string, unitSlug: string, files: string[] }[]} */
  const units = [];
  let tracks;
  try {
    tracks = await readdir(CONTENT_DIR, { withFileTypes: true });
  } catch {
    return units;
  }

  for (const trackEntry of tracks) {
    if (!trackEntry.isDirectory()) continue;
    if (trackEntry.name.startsWith("_") || trackEntry.name.startsWith(".")) {
      warnings.push(
        `src/content/${trackEntry.name}/ looks like a throwaway/test folder — ` +
          "remove it before committing if it's not a real track.",
      );
      continue;
    }
    const trackPath = path.join(CONTENT_DIR, trackEntry.name);
    const unitEntries = await readdir(trackPath, { withFileTypes: true });
    for (const unitEntry of unitEntries) {
      if (!unitEntry.isDirectory()) continue;
      const unitPath = path.join(trackPath, unitEntry.name);
      const files = await readdir(unitPath, { recursive: true });
      units.push({
        track: trackEntry.name,
        unitSlug: unitEntry.name,
        files: files.filter((f) => f.endsWith(".md") || f.endsWith(".mdx")),
      });
    }
  }
  return units;
}

function levelsPresent(files) {
  const lower = files.map((f) => f.toLowerCase());
  return {
    l1: lower.some((f) => f.startsWith("l1")),
    l2: lower.some((f) => f.startsWith("l2")),
    l3: lower.some((f) => f.startsWith("l3")),
  };
}

async function checkExercisesFile(track, unitSlug) {
  const exercisesPath = path.join(
    CONTENT_DIR,
    track,
    unitSlug,
    "exercises.json",
  );
  const raw = await readFile(exercisesPath, "utf8").catch(() => null);
  if (raw === null) return; // no exercises for this unit — allowed

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    problems.push(
      `src/content/${track}/${unitSlug}/exercises.json is not valid JSON: ${err.message}`,
    );
    return;
  }

  if (!Array.isArray(parsed.items)) {
    problems.push(
      `src/content/${track}/${unitSlug}/exercises.json must have an "items" array.`,
    );
    return;
  }

  const seenIds = new Set();
  const poolLevelAndType = new Map();
  const poolFields = new Map();
  const topicFields = new Map();
  const practiceTopics = new Set();
  const examTopics = new Set();
  for (const [i, item] of parsed.items.entries()) {
    const where = `${track}/${unitSlug}/exercises.json items[${i}]`;
    if (![1, 2, 3].includes(item.level)) {
      problems.push(`${where}: "level" must be 1, 2, or 3.`);
    }
    if (!item.id || typeof item.id !== "string") {
      problems.push(`${where}: missing "id".`);
    } else if (seenIds.has(item.id)) {
      problems.push(
        `${where}: duplicate exercise id "${item.id}" within this unit.`,
      );
    } else {
      seenIds.add(item.id);
    }
    if (!item.prompt) problems.push(`${where}: missing "prompt".`);
    if (!item.explanation) {
      problems.push(
        `${where}: missing "explanation" — every exercise must say why the answer is what it is, not just pass/fail.`,
      );
    }

    const board = item.scene?.board;
    if (board && !board[BOARD_FIELDS[board.type]])
      problems.push(`${where}: bad "${board.type}" board in its scene.`);
    for (const name of unknownIcons(board))
      problems.push(`${where}: unknown icon "${name}" in its scene.`);

    const poolId = item.poolId ?? item.id;
    const prior = poolLevelAndType.get(poolId);
    if (prior && (prior.level !== item.level || prior.type !== item.type)) {
      problems.push(
        `${where}: poolId "${poolId}" mixes variants of different level/type — all variants in a pool must match.`,
      );
    } else {
      poolLevelAndType.set(poolId, { level: item.level, type: item.type });
    }

    // `reference` (whiteboard "Why:" line) and `learnMore` (deep-dive
    // modal) both render only once per pool view (a random variant is
    // shown), so every variant sharing a poolId must carry the identical
    // string where either is set.
    for (const field of ["reference", "learnMore"]) {
      if (!item[field]) continue;
      const key = `${poolId}:${field}`;
      const prior = poolFields.get(key);
      if (prior === undefined) {
        poolFields.set(key, item[field]);
      } else if (prior !== item[field]) {
        problems.push(
          `${where}: poolId "${poolId}" has a "${field}" that differs from another variant in the same pool — only one variant renders per view, so all variants must carry the identical ${field}.`,
        );
      }
    }

    // Three-tier model fields (see CLAUDE.md "Exercises") — all optional
    // for backward compatibility with not-yet-migrated units.
    if (item.tier !== undefined && !["practice", "exam"].includes(item.tier)) {
      problems.push(`${where}: "tier" must be "practice" or "exam".`);
    }
    if (item.tier && !item.topicId) {
      problems.push(`${where}: has a "tier" but no "topicId".`);
    }
    if (item.topicId) {
      if (item.tier === "practice") practiceTopics.add(item.topicId);
      if (item.tier === "exam") examTopics.add(item.topicId);
      // `reflection` renders once per topicId view (like reference/learnMore
      // per poolId above) — every variant sharing a topicId must agree.
      if (item.reflection) {
        const key = `${item.topicId}:reflection`;
        const prior = topicFields.get(key);
        if (prior === undefined) {
          topicFields.set(key, item.reflection);
        } else if (prior !== item.reflection) {
          problems.push(
            `${where}: topicId "${item.topicId}" has a "reflection" that differs from another variant of the same topic.`,
          );
        }
      }
    }

    if (item.type === "quiz") {
      if (!Array.isArray(item.choices) || item.choices.length < 2) {
        problems.push(`${where}: quiz needs at least 2 "choices".`);
      } else if (
        typeof item.correctIndex !== "number" ||
        item.correctIndex < 0 ||
        item.correctIndex >= item.choices.length
      ) {
        problems.push(
          `${where}: "correctIndex" must be a valid index into "choices".`,
        );
      }
    } else if (item.type === "code") {
      if (typeof item.starterCode !== "string") {
        problems.push(`${where}: code exercise needs "starterCode".`);
      }
      if (!Array.isArray(item.tests) || item.tests.length === 0) {
        problems.push(
          `${where}: code exercise needs at least one entry in "tests".`,
        );
      }
      if (!item.solution) {
        problems.push(
          `${where}: code exercise needs "solution" — revealed after any attempt so there's real learning behind the pass/fail.`,
        );
      }
    } else {
      problems.push(
        `${where}: "type" must be "quiz" or "code", got ${JSON.stringify(item.type)}.`,
      );
    }
  }

  // An exam-tier topic with no practice-tier counterpart has nothing easy
  // feeding it — the reverse isn't required (some topics are too simple to
  // examine at all).
  for (const topicId of examTopics) {
    if (!practiceTopics.has(topicId)) {
      problems.push(
        `${track}/${unitSlug}/exercises.json: exam-tier topicId "${topicId}" has no matching practice-tier topicId.`,
      );
    }
  }
}

async function checkInteractivesFile(track, unitSlug) {
  const interactivesPath = path.join(
    CONTENT_DIR,
    track,
    unitSlug,
    "interactives.json",
  );
  const raw = await readFile(interactivesPath, "utf8").catch(() => null);
  if (raw === null) return; // no interactive demos for this unit — allowed

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    problems.push(
      `src/content/${track}/${unitSlug}/interactives.json is not valid JSON: ${err.message}`,
    );
    return;
  }

  if (!Array.isArray(parsed.items)) {
    problems.push(
      `src/content/${track}/${unitSlug}/interactives.json must have an "items" array.`,
    );
    return;
  }

  for (const [i, demo] of parsed.items.entries()) {
    const where = `${track}/${unitSlug}/interactives.json items[${i}]`;
    if (![1, 2, 3].includes(demo.level)) {
      problems.push(`${where}: "level" must be 1, 2, or 3.`);
    }
    if (!demo.id) problems.push(`${where}: missing "id".`);
    if (!demo.title) problems.push(`${where}: missing "title".`);
    if (!demo.description) problems.push(`${where}: missing "description".`);
    if (!Array.isArray(demo.params) || demo.params.length === 0) {
      problems.push(`${where}: needs at least one entry in "params".`);
    }
    if (!Array.isArray(demo.outputs) || demo.outputs.length === 0) {
      problems.push(`${where}: needs at least one entry in "outputs".`);
    }
    if (typeof demo.compute !== "string" || !demo.compute.includes("return")) {
      problems.push(
        `${where}: "compute" must be a JS function body string that returns an object keyed by each output's "key".`,
      );
    }
    const paramNames = new Set((demo.params ?? []).map((p) => p.name));
    if (!paramNames.has(demo.chartParam)) {
      problems.push(
        `${where}: "chartParam" (${JSON.stringify(demo.chartParam)}) must name one of "params".`,
      );
    }
    for (const p of demo.params ?? []) {
      if (
        typeof p.min !== "number" ||
        typeof p.max !== "number" ||
        p.min >= p.max
      ) {
        problems.push(`${where}: param "${p.name}" needs min < max.`);
      }
      if (
        typeof p.default !== "number" ||
        p.default < p.min ||
        p.default > p.max
      ) {
        problems.push(
          `${where}: param "${p.name}"'s "default" must be within [min, max].`,
        );
      }
    }
  }
}

// The branching stories in a chapter must be playable: every choice leads to
// a real scene, every scene is reachable from the first one, and from every
// scene the reader can still get to an ending (a scene with no choices).
export function storyProblems(source) {
  const problems = [];
  for (const [, body] of source.matchAll(
    /<Story\b[^>]*>([\s\S]*?)<\/Story>/g,
  )) {
    const scenes = new Map();
    for (const [, id, inner] of body.matchAll(
      /<Scene\b[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/Scene>/g,
    )) {
      if (scenes.has(id)) problems.push(`duplicate scene "${id}"`);
      scenes.set(
        id,
        [...inner.matchAll(/<Choice\b[^>]*?\bto="([^"]+)"/g)].map((m) => m[1]),
      );
    }
    if (scenes.size === 0) {
      problems.push("a <Story> has no <Scene>");
      continue;
    }
    for (const [id, next] of scenes)
      for (const to of next)
        if (!scenes.has(to))
          problems.push(`scene "${id}" points to missing scene "${to}"`);
    const [start] = scenes.keys();
    const reached = new Set([start]);
    for (const id of reached)
      for (const to of scenes.get(id) ?? []) reached.add(to);
    const ends = new Set(
      [...scenes].filter(([, n]) => n.length === 0).map(([id]) => id),
    );
    for (let grew = true; grew;) {
      grew = false;
      for (const [id, next] of scenes)
        if (!ends.has(id) && next.some((to) => ends.has(to))) {
          ends.add(id);
          grew = true;
        }
    }
    for (const id of scenes.keys()) {
      if (!reached.has(id)) problems.push(`scene "${id}" is unreachable`);
      if (!ends.has(id)) problems.push(`scene "${id}" never reaches an ending`);
    }
  }
  return problems;
}

const BOARD_FIELDS = {
  flow: "from",
  items: "items",
  code: "lines",
  screen: "lines",
  parts: "parts",
  message: "lines",
  sequence: "steps",
  bytes: "cells",
  bars: "bars",
};

// Every drawing a board asks for must exist, or the build fails on it.
export function unknownIcons(board) {
  if (!board) return [];
  // Every drawn thing needs an icon; only a flow packet is optional.
  const drawn = [
    board.from,
    board.to,
    ...(board.items ?? []),
    ...(board.actors ?? []),
  ].filter((x) => x && typeof x === "object");
  const names = drawn.map((x) => x.icon);
  if (board.packet !== undefined) names.push(board.packet);
  return names
    .filter((n) => !(emoji.icons[n] || emoji.aliases?.[n]))
    .map(String);
}

const MOODS = new Set(["calm", "happy", "worried", "surprised", "thinking"]);

// A scripted scene: every road leads somewhere, every wrong choice explains
// itself, and the ending can be reached from everywhere.
export function episodeProblems({ start, nodes = {} }) {
  const problems = [];
  const next = (n) =>
    [...(n.choices ?? []).map((c) => c.to), n.back, n.next].filter(Boolean);
  if (!nodes[start]) return [`start scene "${start}" does not exist`];
  for (const [id, n] of Object.entries(nodes)) {
    if (!n.beats?.length) problems.push(`scene "${id}" has no beats`);
    for (const { board: b, mood } of n.beats ?? []) {
      if (mood && !MOODS.has(mood))
        problems.push(`scene "${id}": unknown mood "${mood}"`);
      if (!b) continue;
      const field = BOARD_FIELDS[b.type];
      if (!field || !b[field])
        problems.push(`scene "${id}" has a bad "${b.type}" board`);
      for (const name of unknownIcons(b))
        problems.push(`scene "${id}": unknown icon "${name}"`);
      if (b.type === "sequence")
        for (const step of b.steps ?? [])
          if (!b.actors?.[step.from] || !b.actors?.[step.to])
            problems.push(`scene "${id}": sequence step names no actor`);
    }
    for (const to of next(n))
      if (!nodes[to])
        problems.push(`scene "${id}" points to missing scene "${to}"`);
    for (const c of n.choices ?? [])
      if (!c.right && !c.why)
        problems.push(`scene "${id}": wrong choice needs "why"`);
  }
  if (problems.length) return problems;
  const reached = new Set([start]);
  for (const id of reached) for (const to of next(nodes[id])) reached.add(to);
  const ends = new Set(
    Object.keys(nodes).filter((id) => next(nodes[id]).length === 0),
  );
  for (let grew = true; grew;) {
    grew = false;
    for (const id of Object.keys(nodes))
      if (!ends.has(id) && next(nodes[id]).some((to) => ends.has(to))) {
        ends.add(id);
        grew = true;
      }
  }
  for (const id of Object.keys(nodes)) {
    if (!reached.has(id)) problems.push(`scene "${id}" is unreachable`);
    if (!ends.has(id)) problems.push(`scene "${id}" never reaches an ending`);
  }
  return problems;
}

async function checkChapters(track, unitSlug, files) {
  const chapters = files.filter((f) => /^c\d{2}-/i.test(f)).sort();
  if (chapters.length === 0) return;
  const key = `${track}/${unitSlug}`;
  if (files.some((f) => /^l[123]/i.test(f)))
    problems.push(`${key}: mixes chapter files with L1/L2/L3 files.`);

  const dir = path.join(CONTENT_DIR, track, unitSlug);
  const exercises = await readFile(path.join(dir, "exercises.json"), "utf8")
    .then((raw) => JSON.parse(raw).items ?? [])
    .catch(() => []);
  const practice = new Set(
    exercises.filter((e) => e.tier === "practice").map((e) => e.topicId),
  );
  const exam = exercises.filter((e) => e.tier === "exam");
  for (const level of [1, 2, 3])
    if (!exam.some((e) => e.level === level))
      problems.push(`${key}: no exam question of difficulty ${level}.`);

  let previous = 1;
  let stories = 0;
  const used = new Set();
  for (const [i, file] of chapters.entries()) {
    const source = await readFile(path.join(dir, file), "utf8");
    const where = `${key}/${file}`;
    if (Number(file.slice(1, 3)) !== i + 1)
      problems.push(`${where}: chapter numbers must run 01, 02, 03...`);
    const level = Number(/^level:\s*([123])\s*$/m.exec(source)?.[1]);
    if (!level) problems.push(`${where}: frontmatter needs "level: 1|2|3".`);
    else if (level < previous || level > previous + 1)
      problems.push(`${where}: difficulty must rise one step at a time.`);
    previous = level || previous;
    try {
      Bun.YAML.parse(/^---\n([\s\S]*?)\n---\n/.exec(source)?.[1] ?? "");
    } catch (err) {
      problems.push(`${where}: invalid frontmatter: ${err.message}`);
    }
    try {
      await compile(source.replace(/^---\n[\s\S]*?\n---\n/, ""), {
        remarkPlugins: [remarkGfm],
      });
    } catch (err) {
      problems.push(`${where}: does not compile: ${err.message}`);
    }
    for (const [, name] of source.matchAll(
      /from "\.\/([\w-]+\.episode\.json)"/g,
    )) {
      stories += 1;
      try {
        const script = JSON.parse(await readFile(path.join(dir, name), "utf8"));
        for (const problem of episodeProblems(script))
          problems.push(`${key}/${name}: ${problem}.`);
      } catch (err) {
        problems.push(`${key}/${name}: ${err.message}`);
      }
    }
    stories += (source.match(/<Story\b/g) ?? []).length;
    for (const problem of storyProblems(source))
      problems.push(`${where}: ${problem}.`);
    for (const [, topicId] of source.matchAll(/topicId="([^"]+)"/g)) {
      used.add(topicId);
      if (!practice.has(topicId))
        problems.push(`${where}: no practice questions for "${topicId}".`);
    }
  }
  for (const topicId of used) {
    const of = (tier) =>
      exercises.filter((e) => e.topicId === topicId && e.tier === tier);
    // Code topics need fewer items: one exercise is a lot of work.
    if (of("exam").some((e) => e.type === "code")) continue;
    if (of("practice").length < 4 || of("exam").length < 3)
      problems.push(
        `${key}: topic "${topicId}" needs 4 practice and 3 exam questions.`,
      );
  }
  // Once a unit plays as episodes, all of it does.
  const sources = await Promise.all(
    chapters.map((f) => readFile(path.join(dir, f), "utf8")),
  );
  if (sources.some((s) => s.includes("<Episode"))) {
    chapters.forEach((file, i) => {
      if (!sources[i].includes("<Episode"))
        problems.push(`${key}/${file}: has no <Episode>.`);
      if (/<(Story|Shot|Say|Picture)\b/.test(sources[i]))
        problems.push(`${key}/${file}: still uses the old story components.`);
    });
    for (const e of exam) {
      if (!e.scene) problems.push(`${key}: exam item "${e.id}" has no scene.`);
      else if (e.scene.mood && !MOODS.has(e.scene.mood))
        problems.push(
          `${key}: exam item "${e.id}" has unknown mood "${e.scene.mood}".`,
        );
    }
  }
  if (stories === 0) problems.push(`${key}: no <Story> in any chapter.`);
  for (const topicId of new Set(exam.map((e) => e.topicId)))
    if (!used.has(topicId))
      problems.push(`${key}: exam topic "${topicId}" is never taught.`);
}

async function checkFrontmatter(track, unitSlug, files) {
  for (const file of files) {
    const full = path.join(CONTENT_DIR, track, unitSlug, file);
    const raw = await readFile(full, "utf8");
    if (!/^---\n[\s\S]*?title:\s*.+\n[\s\S]*?---/.test(raw)) {
      problems.push(
        `src/content/${track}/${unitSlug}/${file} is missing a "title" in its frontmatter.`,
      );
    }
  }
}

async function main() {
  await checkGeneratedDataIsFresh();
  const { tracks } = await loadRoadmap();
  const roadmapKeys = new Set(
    tracks.flatMap((t) => t.units.map((u) => `${t.name}/${u.slug}`)),
  );
  const statusByKey = new Map(
    tracks.flatMap((t) =>
      t.units.map((u) => [`${t.name}/${u.slug}`, u.status]),
    ),
  );

  const units = await listContentUnits();

  for (const unit of units) {
    const key = `${unit.track}/${unit.unitSlug}`;

    if (!roadmapKeys.has(key)) {
      problems.push(
        `src/content/${key}/ has no matching row in ROADMAP.md. Either the ` +
          "slug drifted from what `generate:roadmap` assigned, or this unit " +
          "was never added to the roadmap. Fix the folder name or add the row.",
      );
      continue;
    }

    const { l1, l2, l3 } = levelsPresent(unit.files);
    const status = statusByKey.get(key);
    const chaptered = unit.files.some((f) => /^c\d{2}-/i.test(f));

    if (!chaptered && !l1 && !l2 && !l3) {
      problems.push(
        `src/content/${key}/ has files but none look like L1/L2/L3.`,
      );
    }

    if (!chaptered && status === "done" && !(l1 && l2 && l3)) {
      problems.push(
        `${key} is marked "done" in ROADMAP.md but is missing ${[
          !l1 && "L1",
          !l2 && "L2",
          !l3 && "L3",
        ]
          .filter(Boolean)
          .join("/")}.`,
      );
    }

    if (status === "planned" && (l1 || l2 || l3)) {
      warnings.push(
        `${key} has written content but is still marked "planned" in ` +
          "ROADMAP.md — update its status (in-progress/done) and re-run generate:roadmap.",
      );
    }

    await checkFrontmatter(unit.track, unit.unitSlug, unit.files);
    await checkExercisesFile(unit.track, unit.unitSlug);
    await checkChapters(unit.track, unit.unitSlug, unit.files);
    await checkInteractivesFile(unit.track, unit.unitSlug);
  }

  if (warnings.length > 0) {
    console.warn("Warnings:");
    for (const w of warnings) console.warn(`  - ${w}`);
  }

  if (problems.length > 0) {
    console.error("\nContent validation failed:");
    for (const p of problems) console.error(`  ✘ ${p}`);
    process.exit(1);
  }

  console.log(
    `Content validation passed (${units.length} written unit(s) checked).`,
  );
}

main();
