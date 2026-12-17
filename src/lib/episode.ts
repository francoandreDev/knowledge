import type { Mood, Who } from "../components/Character.astro";

type Actor = { who: Who; mood?: Mood };
type Thing = { icon: string; label: string };

export type Board =
  | {
      type: "flow";
      from: Thing;
      to: Thing;
      packet: string;
      label: string;
      reverse?: boolean;
      lost?: boolean;
    }
  | { type: "items"; items: Thing[] }
  | { type: "code"; lines: string[] }
  /** What someone sees on their phone. First line is the headline. */
  | {
      type: "screen";
      url: string;
      lines: string[];
      tone?: "plain" | "wait" | "ok" | "error";
    }
  /** One line of text cut into pieces; `active` is the piece being named. */
  | {
      type: "parts";
      parts: { text: string; label?: string }[];
      active?: number;
      note?: string;
    }
  /** A message or code that grows line by line, with margin notes. */
  | {
      type: "message";
      title?: string;
      lines: { t: string; note?: string; hl?: boolean }[];
    }
  /** Arrows between actors, accumulating; the last five are shown. */
  | {
      type: "sequence";
      actors: Thing[];
      steps: { from: number; to: number; text: string; lost?: boolean }[];
    }
  /** One cell per character, with its size in bytes. */
  | {
      type: "bytes";
      cells: { c: string; n?: number; cut?: boolean }[];
      caption?: string;
    }
  | {
      type: "bars";
      bars: {
        label: string;
        value: number;
        max: number;
        text: string;
        tone?: "bad";
      }[];
    };

export type SetName =
  "shop" | "office" | "home" | "night" | "street" | "servers" | "cafe";

export interface Episode {
  id: string;
  set: SetName;
  /** Overrides the default place names, e.g. a shop that is a bakery. */
  places?: Partial<Record<SetName, string>>;
  cast: Actor[];
  names?: Partial<Record<Who | "narrator", string>>;
  start: string;
  nodes: Record<
    string,
    {
      set?: SetName;
      cast?: Actor[];
      beats: {
        who: Who | "narrator";
        mood?: Mood;
        text: string;
        board?: Board | null;
        cast?: Actor[];
      }[];
      choices?: { label: string; to: string; right?: boolean; why?: string }[];
      /** Wrong road: return to this decision. */
      back?: string;
      /** Continue straight into another scene. */
      next?: string;
    }
  >;
}

type Graph = Record<string, { beats: number; back?: string; next?: string }>;

export function initEpisodes() {
  document.querySelectorAll<HTMLElement>("[data-episode]").forEach((root) => {
    if (root.dataset.wired === "true") return;
    root.dataset.wired = "true";
    const graph = JSON.parse(
      root.querySelector("[data-ep-graph]")!.textContent!,
    ) as Graph;
    const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    const beats = [...root.querySelectorAll<HTMLElement>("[data-beat]")];
    const next = $<HTMLButtonElement>("[data-ep-next]");
    const prev = $<HTMLButtonElement>("[data-ep-back]");
    const review = $("[data-ep-review]");
    // Wrong choices taken so far: label -> why it was not the answer.
    const tried = new Map<string, string>();
    let history: [string, number][] = [];
    let node = root.dataset.start!;
    let beat = 0;
    // Turn state at a decision: how many reviewed roads are on screen, and
    // whether the options have been asked for.
    let reviewed = 0;
    let asked = false;
    let finishTyping: (() => void) | null = null;

    // Reveals the line a few letters at a time; bold and code stay intact.
    function type(line: HTMLElement) {
      finishTyping?.();
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      const parts: [Node, string][] = [];
      while (walker.nextNode())
        parts.push([walker.currentNode, walker.currentNode.textContent!]);
      line.setAttribute("aria-label", line.textContent!);
      line.style.minHeight = `${line.offsetHeight}px`;
      for (const [n] of parts) n.textContent = "";
      const total = parts.reduce((sum, [, t]) => sum + t.length, 0);
      const startedAt = performance.now();
      const paint = (count: number) => {
        for (const [n, text] of parts) {
          n.textContent = text.slice(0, Math.max(0, count));
          count -= text.length;
        }
      };
      const done = () => {
        clearInterval(timer);
        paint(total);
        finishTyping = null;
        update();
      };
      // Time based, so a throttled background tab still finishes on time.
      const timer = setInterval(() => {
        const count = Math.floor((performance.now() - startedAt) / 22);
        if (count >= total) done();
        else paint(count);
      }, 22);
      finishTyping = done;
    }

    const roads = () => [...tried];

    // What the controls offer right now, given the beat and the turn state.
    function update() {
      const info = graph[node]!;
      const last = beat === info.beats - 1;
      const choices = root.querySelector<HTMLElement>(
        `[data-ep-choices="${node}"]`,
      );
      const typing = finishTyping !== null;
      const deciding = last && choices !== null;
      const ended = last && !choices && !info.next && !info.back;
      const reviewing = (deciding || ended) && !typing && reviewed > 0;
      root
        .querySelectorAll<HTMLElement>("[data-ep-choices]")
        .forEach((c) => c.classList.add("hidden"));
      const showChoices = deciding && !typing && asked;
      if (showChoices) {
        choices.classList.remove("hidden");
        choices.querySelectorAll<HTMLElement>("[data-to]").forEach((b) => {
          b.querySelector("[data-tried]")!.classList.toggle(
            "hidden",
            !tried.has(b.dataset.label!),
          );
        });
      }
      review.classList.toggle("hidden", !reviewing);
      review.querySelector("ul")!.innerHTML = roads()
        .slice(0, reviewed)
        .map(([label, why]) => `<li><strong>${label}</strong> ${why}</li>`)
        .join("");
      const moreRoads = (deciding || ended) && reviewed < tried.size;
      next.classList.toggle(
        "invisible",
        !typing && (showChoices || (ended && !moreRoads)),
      );
      next.textContent = typing
        ? "Show all"
        : deciding && !moreRoads
          ? "What do I do?"
          : last && info.back
            ? "Go back and try again"
            : "Continue";
      prev.disabled = history.length === 0;
      root.dataset.complete = String(ended && !typing && !moreRoads);
      if (root.dataset.complete === "true")
        root.parentElement
          ?.querySelectorAll("[data-after-episode]")
          .forEach((el) => el.removeAttribute("hidden"));
    }

    function render(move: boolean) {
      finishTyping?.();
      let line: HTMLElement | null = null;
      const fromSet = beats.find((b) => !b.classList.contains("hidden"))
        ?.dataset.set;
      for (const b of beats) {
        const on = b.dataset.node === node && Number(b.dataset.beat) === beat;
        b.classList.toggle("hidden", !on);
        b.classList.remove("ep-newplace");
        if (on) line = b.querySelector<HTMLElement>(".ep-line");
        // A change of place opens like a film cut, with the place named.
        if (on && move && b.dataset.set !== fromSet) {
          void b.offsetWidth;
          b.classList.add("ep-newplace");
        }
      }
      asked = false;
      reviewed = 0;
      if (move) {
        type(line!);
        root.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      update();
    }

    function go(to: string, at: number) {
      history.push([node, beat]);
      node = to;
      beat = at;
      render(true);
    }

    const full = $<HTMLButtonElement>("[data-ep-full]");
    full.classList.toggle("hidden", !document.fullscreenEnabled);
    full.addEventListener("click", () => {
      if (document.fullscreenElement === root) void document.exitFullscreen();
      else void root.requestFullscreen();
    });
    root.addEventListener("fullscreenchange", () => {
      const on = document.fullscreenElement === root;
      const label = on ? "Exit full screen" : "Full screen";
      full.setAttribute("aria-pressed", String(on));
      full.setAttribute("aria-label", label);
      full.title = label;
    });

    root.addEventListener("click", (e) => {
      const t = e.target as Element;
      const choice = t.closest<HTMLElement>("[data-to]");
      if (choice) {
        if (!choice.dataset.right)
          tried.set(choice.dataset.label!, choice.dataset.why ?? "");
        return go(choice.dataset.to!, 0);
      }
      if (t.closest("[data-ep-next]")) {
        if (finishTyping) return finishTyping();
        const info = graph[node]!;
        if (beat < info.beats - 1) return go(node, beat + 1);
        if (info.next) return go(info.next, 0);
        // Returning lands on the decision itself, not on its whole intro.
        if (info.back) return go(info.back, graph[info.back]!.beats - 1);
        // One reviewed road per turn, then the options.
        if (reviewed < tried.size) reviewed += 1;
        else asked = true;
        update();
        next.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      if (t.closest("[data-ep-back]")) {
        const last = history.pop();
        if (last) [node, beat] = last;
        return render(false);
      }
      if (t.closest("[data-ep-restart]")) {
        history = [];
        tried.clear();
        node = root.dataset.start!;
        beat = 0;
        return render(true);
      }
      // Tapping the stage also finishes the line being written.
      if (finishTyping && t.closest("[data-beat]")) finishTyping();
    });

    $("[data-ep-controls]").classList.remove("hidden");
    render(false);
  });
}

/** The only markup scene text may use: backticks and **bold**. */
export const sceneMarkup = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

export const setNames: Record<SetName, string> = {
  shop: "The shop",
  office: "The office",
  home: "At home",
  night: "Night time",
  street: "In the street",
  servers: "The server room",
  cafe: "The café",
};
