import assert from "node:assert/strict";
import { test } from "node:test";
import { checklistIssues, dateIssues, keyOf, mergeTasks } from "../src/issues.mjs";

/** @param {string} id @param {Partial<import("../src/issues.mjs").Item>} [more] */
const item = (id, more = {}) => ({ id, item: `Item ${id}`, response: "Done", url: `https://comply.wiki/x#x--${id}`, ...more });
/** @param {import("../src/issues.mjs").Item[]} items @returns {import("../src/issues.mjs").Framework} */
const framework = (items) => ({
  slug: "x",
  designation: "X",
  fullName: "The X standard",
  condition: "You sell X.",
  itemCount: items.length,
  url: "https://comply.wiki/x",
  facts: [{ key: "externalCost", label: "External cost, year one", value: "$1k" }],
  dates: [
    { date: "2027-01-31", label: "First report due", tentative: false },
    { date: "2027-06-01", label: "Second report due", tentative: true },
    { date: "2020-01-01", label: "In force", tentative: false },
  ],
  procedures: [
    { id: "a", title: "Access", kind: "checklist", intro: "Start here.", items },
    { id: "b", title: "A breach", kind: "incident", items: [item("report")] },
  ],
});
const options = { per: /** @type {const} */ ("section"), incidents: false };
/** @param {import("../src/issues.mjs").Item[]} items */
const section = (items) => {
  const issue = checklistIssues(framework(items), options)[1];
  assert.ok(issue);
  return issue;
};

test("a framework gives one issue and one more for each section", () => {
  const issues = checklistIssues(framework([item("mfa", { cite: "CC6.1", severity: "warning", detail: "Turn it on." })]), options);
  assert.deepEqual(issues.map((i) => [i.key, i.title, i.parent]), [
    ["x", "X checklist", undefined],
    ["x/a", "X: Access", "x"],
  ]);
  const body = issues[1]?.body ?? "";
  assert.match(body, /^Start here\.\n\n- \[ \] \[Item mfa\]\(https:\/\/comply\.wiki\/x#x--mfa\): Done \(CC6\.1, warning\) <!-- mfa [0-9a-f]{8} -->\n {2}Turn it on\./);
  assert.equal(keyOf(body), "x/a");
  assert.match(issues[0]?.body ?? "", /\| External cost, year one \| \$1k \|/);
});

test("incident steps come on request", () => {
  assert.equal(checklistIssues(framework([item("a")]), { ...options, incidents: true }).at(-1)?.title, "X: A breach");
});

test("each item can have its own issue", () => {
  const issues = checklistIssues(framework([item("a"), item("b")]), { per: "item", incidents: false });
  assert.deepEqual(issues.map((i) => i.key), ["x", "x/a/a", "x/a/b"]);
});

test("an issue that is current does not change", () => {
  const want = section([item("a"), item("b")]);
  assert.deepEqual(mergeTasks(want.body, want), { body: want.body, added: [], changed: [] });
});

test("an update keeps ticks, edited lines and notes, and adds new items after the last one", () => {
  const before = section([item("a", { detail: "Old detail." }), item("b"), item("c")]);
  const edited = before.body
    .replace("- [ ] [Item a]", "- [x] [Item a]")
    .replace("[Item b](https://comply.wiki/x#x--b): Done", "[Item b](https://comply.wiki/x#x--b): Kim does this by May")
    .replaceAll("\n", "\r\n")
    .concat("\r\n\r\nOur own note.");
  const after = section([item("a", { response: "Enforced" }), item("b", { response: "Enforced" }), item("c"), item("d", { detail: "New." })]);
  const merged = mergeTasks(edited, after);
  assert.deepEqual(merged.changed, ["a"]);
  assert.deepEqual(merged.added, ["d"]);
  const lines = merged.body.split("\n");
  assert.match(lines.find((l) => l.includes("Item a")) ?? "", /^- \[x\] .*: Enforced <!-- a /);
  assert.match(lines.find((l) => l.includes("Item b")) ?? "", /Kim does this by May/);
  assert.ok(merged.body.includes("  Old detail."));
  assert.ok(merged.body.endsWith("Our own note."));
  assert.equal(lines.findIndex((l) => l.includes("Item d")), lines.findIndex((l) => l.includes("Item c")) + 1);
  assert.equal(keyOf(merged.body), "x/a");
  assert.deepEqual(mergeTasks(merged.body, after), { body: merged.body, added: [], changed: [] });
});

test("an item that the site dropped stays in the issue", () => {
  const before = section([item("a"), item("b")]);
  const merged = mergeTasks(before.body, section([item("a")]));
  assert.equal(merged.body, before.body);
});

test("reminders cover the dates in the window, today included", () => {
  const f = framework([item("a")]);
  assert.deepEqual(dateIssues(f, 60, new Date("2027-01-01T23:00:00Z")).map((i) => i.title), ["X: First report due (31 January 2027)"]);
  assert.equal(dateIssues(f, 0, new Date("2027-01-31T12:00:00Z")).length, 1);
  assert.equal(dateIssues(f, 60, new Date("2027-02-01T00:00:00Z")).length, 0);
  assert.match(dateIssues(f, 200, new Date("2027-05-01T00:00:00Z"))[0]?.body ?? "", /proposed and not yet fixed/);
});

test("the notes of a section are alerts after its tasks", () => {
  const f = framework([item("a")]);
  Object.assign(f.procedures[0] ?? {}, { notes: [{ kind: "note", title: "No test is required", body: "One line.\n\nAnother." }] });
  const body = checklistIssues(f, options)[1]?.body ?? "";
  assert.match(body, /<!-- a [0-9a-f]{8} -->\n\n> \[!NOTE\]\n> No test is required\.\n>\n> One line\.\n>\n> Another\.\n\nFrom \[comply\.wiki\]/);
  assert.equal(keyOf(body), "x/a");
});
