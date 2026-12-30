/**
 * @typedef {{ id: number, number: number, title: string, body: string | null, state: "open" | "closed", state_reason?: string | null, html_url: string, pull_request?: unknown }} Issue
 */

/** GitHub asks for a second between requests that create content. */
const PAUSE_MS = 1000;
/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The issues of one repository. */
export class Issues {
  /** @param {{ api: string, repository: string, token: string, pause?: number }} options */
  constructor({ api, repository, token, pause = PAUSE_MS }) {
    this.base = `${api}/repos/${repository}`;
    this.repository = repository;
    this.token = token;
    this.pause = pause;
  }

  /** @param {string} method @param {string} path @param {unknown} [body] @returns {Promise<any>} */
  async request(method, path, body) {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${this.base}${path}`, {
        method,
        headers: { accept: "application/vnd.github+json", authorization: `Bearer ${this.token}`, "user-agent": "comply-wiki-action", "x-github-api-version": "2022-11-28" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        if (method !== "GET") await sleep(this.pause);
        return res.status === 204 ? null : res.json();
      }
      const text = await res.text();
      const wait = Number(res.headers.get("retry-after")) || (res.headers.get("x-ratelimit-remaining") === "0" ? 60 : 0);
      if (attempt < 4 && (res.status >= 500 || ((res.status === 403 || res.status === 429) && (wait > 0 || /secondary rate/i.test(text))))) {
        await sleep(Math.min(wait || attempt * 5, 120) * 1000);
        continue;
      }
      if (res.status === 410) throw new Error(`Issues are off in ${this.repository}. Turn them on under Settings > General > Features.`);
      if (res.status === 403) throw new Error(`The token may not write issues in ${this.repository}. Give the job \`permissions: issues: write\`.`);
      throw new Error(`GitHub answered ${res.status} to ${method} ${path}: ${text.slice(0, 300)}`);
    }
  }

  /** Every issue with the label, open and closed. @param {string} label @returns {Promise<Issue[]>} */
  async list(label) {
    /** @type {Issue[]} */
    const all = [];
    for (let page = 1; ; page++) {
      /** @type {Issue[]} */
      const some = await this.request("GET", `/issues?state=all&per_page=100&page=${page}&labels=${encodeURIComponent(label)}`);
      all.push(...some.filter((i) => !i.pull_request));
      if (some.length < 100) return all;
    }
  }

  /** @param {{ title: string, body: string, labels: string[] }} issue @returns {Promise<Issue>} */
  create(issue) {
    return this.request("POST", "/issues", issue);
  }

  /** @param {number} number @param {{ body?: string, state?: "open" }} change @returns {Promise<Issue>} */
  update(number, change) {
    return this.request("PATCH", `/issues/${number}`, change);
  }

  /** @param {number} number @param {string} body */
  comment(number, body) {
    return this.request("POST", `/issues/${number}/comments`, { body });
  }

  /** @param {number} parent @param {number} childId */
  attach(parent, childId) {
    return this.request("POST", `/issues/${parent}/sub_issues`, { sub_issue_id: childId });
  }
}
