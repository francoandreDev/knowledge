#!/usr/bin/env bun
// Which units are already in the episode format? `bun scripts/migration-status.mjs
// [--list]` — the list is what a batch of work still has to do, so it is safe
// to resume after any interruption.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const CONTENT = path.resolve(import.meta.dirname, "../src/content");

async function stateOf(dir) {
  const files = await readdir(dir);
  const chapters = files.filter((f) => /^c\d{2}-.*\.mdx$/i.test(f));
  if (chapters.length === 0) return "legacy";
  for (const file of chapters) {
    const source = await readFile(path.join(dir, file), "utf8");
    if (!source.includes("<Episode")) return "chapters";
  }
  const exam = await readFile(path.join(dir, "exercises.json"), "utf8")
    .then((raw) => JSON.parse(raw).items.filter((i) => i.tier === "exam"))
    .catch(() => []);
  return exam.length && exam.every((i) => i.scene) ? "done" : "chapters";
}

const totals = {};
const pending = {};
for (const track of (await readdir(CONTENT)).sort()) {
  for (const unit of (await readdir(path.join(CONTENT, track))).sort()) {
    const state = await stateOf(path.join(CONTENT, track, unit));
    totals[state] = (totals[state] ?? 0) + 1;
    if (state !== "done") (pending[track] ??= []).push(unit);
  }
}
console.log(JSON.stringify(totals));
if (process.argv.includes("--list"))
  for (const [track, units] of Object.entries(pending))
    console.log(`${track}: ${units.join(" ")}`);
