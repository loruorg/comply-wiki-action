import { createHash } from "node:crypto";

/**
 * What comply.wiki answers, as far as the action reads it.
 * @typedef {{ id: string, item: string, response: string, cite?: string, severity?: "warning" | "caution" | "note", detail?: string, url: string }} Item
 * @typedef {{ kind: "warning" | "caution" | "note", title?: string, body: string }} Note
 * @typedef {{ id: string, title: string, kind: "checklist" | "incident", intro?: string, items: Item[], notes?: Note[] }} Procedure
 * @typedef {{ date: string, label: string, tentative: boolean }} Milestone
 * @typedef {{ slug: string, designation: string, fullName: string, condition: string, itemCount: number, url: string, facts: { key: string, label: string, value: string, note?: string }[], dates: Milestone[], procedures: Procedure[] }} Framework
 *
 * An issue that should exist. `key` finds it again, whatever its title.
 * @typedef {{ key: string, title: string, body: string, items: { id: string, line: string }[], parent?: string }} Wanted
 */

export const SITE = "https://comply.wiki";
const FOOT = `From [comply.wiki](${SITE}). A reference, not legal advice.`;

/** @param {string} key */
const marker = (key) => `<!-- comply.wiki:${key} -->`;
/** @param {string} text */
const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 8);

/** @param {string} body @returns {string | undefined} */
export const keyOf = (body) => /<!-- comply\.wiki:([^\s>]+) -->/.exec(body)?.[1];

/** @param {Item} item */
function itemText(item) {
  const notes = [item.cite, item.severity === "warning" || item.severity === "caution" ? item.severity : undefined].filter(Boolean).join(", ");
  return `[${item.item}](${item.url}): ${item.response}${notes ? ` (${notes})` : ""}`;
}

/**
 * One line of a task list. Its comment holds the ID of the item and a hash of
 * the text, which shows later if a person changed the line.
 * @param {string} id @param {string} text @param {boolean} done
 */
const taskLine = (id, text, done) => `- [${done ? "x" : " "}] ${text} <!-- ${id} ${hash(text)} -->`;

const TASK = /^(\s*[-*] \[)([ xX])(\] )(.*?)\s*<!-- (\S+) ([0-9a-f]{8}) -->\s*$/;

/** A note of a section as a GitHub alert. @param {Note} note */
const alert = (note) => [`[!${note.kind.toUpperCase()}]`, ...(note.title ? [`${note.title}.`, ""] : []), ...note.body.split("\n")].map((line) => `> ${line}`.trimEnd()).join("\n");

/** @param {Item} item */
const task = (item) => ({ id: item.id, line: taskLine(item.id, itemText(item), false) + (item.detail ? `\n  ${item.detail}` : "") });

/**
 * The issues of one checklist: one for the framework, and under it one for
 * each section or for each item.
 * @param {Framework} f @param {{ per: "section" | "item", incidents: boolean }} options
 * @returns {Wanted[]}
 */
export function checklistIssues(f, { per, incidents }) {
  const root = `${f.slug}`;
  const procedures = f.procedures.filter((p) => incidents || p.kind === "checklist");
  const facts = ["timeToFirst", "externalCost", "internalEffort", "renewal"]
    .map((key) => f.facts.find((x) => x.key === key))
    .filter((x) => x !== undefined)
    .map((x) => `| ${x.label} | ${x.value} |`);
  /** @type {Wanted[]} */
  const issues = [
    {
      key: root,
      title: `${f.designation} checklist`,
      body: [`${f.fullName}. ${f.condition}`, ["| | |", "| --- | --- |", ...facts].join("\n"), `Costs and times are for a company of about twenty people. [The full page](${f.url})`, FOOT, marker(root)].join("\n\n"),
      items: [],
    },
  ];
  for (const p of procedures) {
    if (per === "section") {
      const items = p.items.map(task);
      const key = `${root}/${p.id}`;
      issues.push({
        key,
        parent: root,
        title: `${f.designation}: ${p.title}`,
        body: [...(p.intro ? [p.intro] : []), items.map((i) => i.line).join("\n"), ...(p.notes ?? []).map(alert), FOOT, marker(key)].join("\n\n"),
        items,
      });
      continue;
    }
    for (const item of p.items) {
      const key = `${root}/${p.id}/${item.id}`;
      issues.push({
        key,
        parent: root,
        title: `${f.designation}: ${item.item}`,
        body: [`Required state: ${item.response}`, ...(item.detail ? [item.detail] : []), `Section: ${p.title}${item.cite ? `. Clause: ${item.cite}` : ""}. [Read it on the page](${item.url})`, ...(p.notes ?? []).map(alert), FOOT, marker(key)].join("\n\n"),
        items: [],
      });
    }
  }
  return issues;
}

/**
 * One issue for each date of the framework in the next `days` days.
 * @param {Framework} f @param {number} days @param {Date} now
 * @returns {Wanted[]}
 */
export function dateIssues(f, days, now) {
  const today = Date.parse(now.toISOString().slice(0, 10));
  return f.dates
    .filter((d) => {
      const left = (Date.parse(d.date) - today) / 86_400_000;
      return left >= 0 && left <= days;
    })
    .map((d) => {
      const key = `${f.slug}/date/${d.date}/${hash(d.label)}`;
      const day = new Date(d.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
      return {
        key,
        title: `${f.designation}: ${d.label} (${day})`,
        body: [`${day}${d.tentative ? ", proposed and not yet fixed" : ""}: ${d.label}. [What ${f.designation} asks for](${f.url})`, FOOT, marker(key)].join("\n\n"),
        items: [],
      };
    });
}

/**
 * Brings the task list of an issue up to date. It adds new items and changes
 * the text of an item that nobody edited. Ticks, edited lines and every other
 * line stay as they are.
 * @param {string} body @param {Wanted} wanted
 * @returns {{ body: string, added: string[], changed: string[] }}
 */
export function mergeTasks(body, wanted) {
  const lines = body.replaceAll("\r\n", "\n").split("\n");
  const seen = new Set();
  /** @type {string[]} */
  const added = [];
  /** @type {string[]} */
  const changed = [];
  let last = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = TASK.exec(lines[i] ?? "");
    if (!m) continue;
    const [, , tick = " ", , text = "", id = "", was] = m;
    seen.add(id);
    last = i;
    const want = wanted.items.find((x) => x.id === id);
    const line = want?.line.split("\n")[0];
    const now = line && TASK.exec(line);
    if (!now || now[6] === was || hash(text) !== was) continue;
    lines[i] = taskLine(id, now[4] ?? "", tick !== " ");
    changed.push(id);
  }
  const fresh = wanted.items.filter((x) => !seen.has(x.id));
  if (fresh.length > 0) {
    // After the last item of ours, and after the detail that is indented under it.
    let at = last + 1;
    while (last >= 0 && at < lines.length && /^\s+\S/.test(lines[at] ?? "")) at++;
    if (last < 0) at = lines.length;
    lines.splice(at, 0, ...fresh.map((x) => x.line));
    added.push(...fresh.map((x) => x.id));
  }
  return { body: lines.join("\n"), added, changed };
}
