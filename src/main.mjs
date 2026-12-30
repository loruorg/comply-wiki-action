import { appendFileSync } from "node:fs";
import { Issues } from "./github.mjs";
import { SITE, checklistIssues, dateIssues, keyOf, mergeTasks } from "./issues.mjs";

/** @param {string} name */
const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
/** @param {string} value */
const list = (value) => value.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
/** @param {string} name */
function flag(name) {
  const value = input(name).toLowerCase();
  if (value !== "true" && value !== "false") throw new Error(`The input ${name} is "${input(name)}". Use true or false.`);
  return value === "true";
}

/** @param {string} path @returns {Promise<any>} */
async function read(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${SITE}${path}`, { headers: { "user-agent": "comply-wiki-action" }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return await res.json();
    } catch (error) {
      if (attempt === 3) throw new Error(`Cannot read ${SITE}${path}: ${error instanceof Error ? error.message : error}. Run the job again later.`);
      await new Promise((done) => setTimeout(done, attempt * 3000));
    }
  }
}

/** @returns {Promise<import("./issues.mjs").Framework[]>} */
async function readFrameworks() {
  const asked = [...new Set(list(input("frameworks").toLowerCase()))];
  /** @type {{ frameworks: { slug: string }[] }} */
  const index = await read("/api/frameworks.json");
  const known = index.frameworks.map((f) => f.slug);
  const unknown = asked.filter((slug) => !known.includes(slug));
  if (asked.length === 0 || unknown.length > 0) {
    throw new Error(`${unknown.length > 0 ? `comply.wiki has no checklist "${unknown.join('", "')}".` : "The input frameworks is empty."} Use one or more of: ${known.join(", ")}.`);
  }
  return Promise.all(asked.map((slug) => read(`/api/${slug}.json`)));
}

/** @param {string} name @param {string | number} value */
function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function run() {
  const per = input("issue-per");
  if (per !== "section" && per !== "item") throw new Error(`The input issue-per is "${per}". Use section or item.`);
  const days = Number(input("remind-days"));
  if (!Number.isInteger(days) || days < 0) throw new Error(`The input remind-days is "${input("remind-days")}". Use a whole number, or 0 for no reminders.`);
  const labels = list(input("labels"));
  const [mark] = labels;
  if (!mark) throw new Error("The input labels is empty. The action needs one label to find its issues again.");
  const incidents = flag("incidents");
  const dry = flag("dry-run");

  const frameworks = await readFrameworks();
  const wanted = frameworks.flatMap((f) => [...checklistIssues(f, { per, incidents }), ...dateIssues(f, days, new Date())]);

  const github = new Issues({ api: process.env.GITHUB_API_URL ?? "https://api.github.com", repository: process.env.GITHUB_REPOSITORY ?? "", token: input("token") });
  const existing = new Map((await github.list(mark)).flatMap((i) => (keyOf(i.body ?? "") ? [[keyOf(i.body ?? "") ?? "", i]] : [])));

  /** @type {{ what: string, title: string, url?: string }[]} */
  const report = [];
  let created = 0;
  let updated = 0;
  for (const want of wanted) {
    const issue = existing.get(want.key);
    if (!issue) {
      created++;
      if (dry) {
        report.push({ what: "Would open", title: want.title });
        continue;
      }
      const made = await github.create({ title: want.title, body: want.body, labels });
      existing.set(want.key, made);
      report.push({ what: "Opened", title: want.title, url: made.html_url });
      const parent = want.parent && existing.get(want.parent);
      if (parent) await github.attach(parent.number, made.id).catch((error) => console.log(`::warning::${want.title} is not a sub-issue of #${parent.number}: ${error.message}`));
      continue;
    }
    // Closed as "not planned" is a decision. The action leaves it alone.
    if (issue.state === "closed" && issue.state_reason === "not_planned") continue;
    const merged = mergeTasks(issue.body ?? "", want);
    if (merged.added.length + merged.changed.length === 0) continue;
    updated++;
    const reopen = issue.state === "closed" && merged.added.length > 0;
    report.push({ what: `${dry ? "Would update" : "Updated"} (${merged.added.length} new, ${merged.changed.length} changed)`, title: want.title, url: issue.html_url });
    if (dry) continue;
    await github.update(issue.number, { body: merged.body, ...(reopen ? { state: "open" } : {}) });
    if (merged.added.length > 0) {
      const names = want.items.filter((i) => merged.added.includes(i.id)).map((i) => (i.line.split("\n")[0] ?? "").replace(/^- \[ \] /, "- ").replace(/ <!--.*$/, ""));
      await github.comment(issue.number, `The [comply.wiki](${SITE}) checklist has ${names.length === 1 ? "a new item" : `${names.length} new items`}:\n\n${names.join("\n")}`);
    }
  }

  output("created", dry ? 0 : created);
  output("updated", dry ? 0 : updated);
  const names = frameworks.map((f) => f.designation).join(", ");
  const summary = [
    `### ${names}`,
    "",
    report.length === 0 ? "Every issue is current." : ["| | Issue |", "| --- | --- |", ...report.map((r) => `| ${r.what} | ${r.url ? `[${r.title}](${r.url})` : r.title} |`)].join("\n"),
    "",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
}

run().catch((error) => {
  console.log(`::error::${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
