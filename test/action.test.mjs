import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";

/**
 * The whole action against the live comply.wiki and a small stand-in for the
 * issues of one GitHub repository.
 */
/** @type {any[]} */
const issues = [];
/** @type {string[]} */
const calls = [];
const server = createServer(async (req, res) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  const body = text ? JSON.parse(text) : undefined;
  const url = new URL(req.url ?? "", "http://x");
  calls.push(`${req.method} ${url.pathname}`);
  /** @param {unknown} data @param {number} [status] */
  const send = (data, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
  const number = Number(/\/issues\/(\d+)/.exec(url.pathname)?.[1]);
  if (req.method === "GET") {
    const page = Number(url.searchParams.get("page"));
    return send(issues.filter((i) => i.labels.includes(url.searchParams.get("labels"))).slice((page - 1) * 100, page * 100));
  }
  if (req.method === "PATCH") return send(Object.assign(issues[number - 1], body));
  if (url.pathname.endsWith("/issues")) {
    const issue = { id: 1000 + issues.length, number: issues.length + 1, state: "open", html_url: `https://github.com/o/r/issues/${issues.length + 1}`, ...body };
    issues.push(issue);
    return send(issue, 201);
  }
  return send({}, 201);
});
const dir = mkdtempSync(join(tmpdir(), "comply-wiki-action-"));
before(() => new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined))));
after(() => {
  server.close();
  rmSync(dir, { recursive: true });
});

let runs = 0;
/** @param {Record<string, string>} [inputs] */
async function action(inputs = {}) {
  const address = server.address();
  const out = join(dir, `out-${runs++}`);
  const all = { frameworks: "soc-2", "issue-per": "section", incidents: "false", "remind-days": "0", labels: "compliance", "dry-run": "false", token: "t", ...inputs };
  const env = { ...process.env, GITHUB_API_URL: `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`, GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: join(dir, "summary"), ...Object.fromEntries(Object.entries(all).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])) };
  const { stdout } = await promisify(execFile)(process.execPath, [new URL("../src/main.mjs", import.meta.url).pathname], { env });
  return { stdout, out: readFileSync(out, "utf8") };
}

test("a bad input says what to write", async () => {
  await assert.rejects(action({ frameworks: "soc2" }), (/** @type {any} */ e) => /no checklist "soc2"\. Use one or more of: soc-2, iso-27001/.test(e.stdout));
  await assert.rejects(action({ "dry-run": "yes" }), (/** @type {any} */ e) => /Use true or false/.test(e.stdout));
});

test("a dry run changes nothing", async () => {
  const { stdout, out } = await action({ "dry-run": "true" });
  assert.match(stdout, /Would open/);
  assert.match(out, /created=0/);
  assert.equal(issues.length, 0);
});

test("the first run opens the issues, the second changes nothing, and a lost item comes back", { timeout: 60_000 }, async () => {
  const { out } = await action();
  assert.match(out, new RegExp(`created=${issues.length}\n`));
  assert.ok(issues.length > 4);
  assert.equal(issues[0].title, "SOC 2 checklist");
  assert.equal(calls.filter((c) => c.endsWith("/sub_issues")).length, issues.length - 1);

  const count = calls.length;
  assert.match((await action()).out, /created=0\nupdated=0/);
  assert.deepEqual(calls.slice(count), ["GET /repos/o/r/issues"]);

  const issue = issues[1];
  issue.body = issue.body.split("\n").filter((/** @type {string} */ l) => !l.includes("<!-- scope ")).join("\n").replace("- [ ]", "- [x]");
  Object.assign(issue, { state: "closed", state_reason: "completed" });
  assert.match((await action()).out, /created=0\nupdated=1/);
  assert.equal(issue.state, "open");
  assert.match(issue.body, /<!-- scope /);
  assert.match(issue.body, /- \[x\]/);

  issue.body = "";
  Object.assign(issue, { body: "<!-- comply.wiki:soc-2/before-the-window -->", state: "closed", state_reason: "not_planned" });
  assert.match((await action()).out, /created=0\nupdated=0/);
});
