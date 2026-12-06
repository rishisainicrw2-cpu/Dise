// GitHub access (server side only). Writes use the Git Data API so a publish is ONE atomic commit.
import { cfg, env } from "./env.js";
import { HttpError } from "./http.js";

async function gh(pathname, { method = "GET", body } = {}) {
  const token = env("GITHUB_TOKEN");
  if (!token) throw new HttpError(503, "GITHUB_TOKEN is not configured.");
  const { githubApi } = cfg();
  const res = await fetch(`${githubApi}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "dise-ai-manager", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null; try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const { repo } = cfg();
    const hint = res.status === 401 ? "GITHUB_TOKEN is invalid or expired."
      : res.status === 403 || res.status === 404 ? `GITHUB_TOKEN cannot access ${repo}. Create a fine-grained token for that repository with Contents: Read and write (and Commit statuses: Read).`
      : (data && data.message) || res.statusText;
    throw new HttpError(502, `GitHub: ${hint}`, { githubStatus: res.status });
  }
  return data;
}

const enc = p => p.split("/").map(encodeURIComponent).join("/");

export async function getFile(filePath) {
  const { repo, branch } = cfg();
  const f = await gh(`/repos/${repo}/contents/${enc(filePath)}?ref=${encodeURIComponent(branch)}`);
  return { sha: f.sha, text: Buffer.from(f.content, "base64").toString("utf8") };
}

export async function commitFiles(files, message) {
  const { repo, branch } = cfg();
  const ref = await gh(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
  const parent = ref.object.sha;
  const parentCommit = await gh(`/repos/${repo}/git/commits/${parent}`);
  const tree = await gh(`/repos/${repo}/git/trees`, { method: "POST", body: { base_tree: parentCommit.tree.sha, tree: files.map(f => ({ path: f.path, mode: "100644", type: "blob", content: f.content })) } });
  const commit = await gh(`/repos/${repo}/git/commits`, { method: "POST", body: { message, tree: tree.sha, parents: [parent] } });
  await gh(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { method: "PATCH", body: { sha: commit.sha } });
  return { sha: commit.sha, url: `https://github.com/${repo}/commit/${commit.sha}` };
}

export async function lastCommit() {
  const { repo, branch } = cfg();
  const c = await gh(`/repos/${repo}/commits/${encodeURIComponent(branch)}`);
  return { sha: c.sha, message: String(c.commit.message).split("\n")[0], date: c.commit.committer?.date, url: c.html_url };
}

// Vercel's GitHub integration reports deployments as commit statuses.
export async function deployState(sha) {
  try {
    const { repo } = cfg();
    const s = await gh(`/repos/${repo}/commits/${sha}/status`);
    const v = (s.statuses || []).filter(x => /vercel/i.test(x.context));
    if (!v.length) return "unknown";
    if (v.some(x => x.state === "failure" || x.state === "error")) return "failed";
    if (v.every(x => x.state === "success")) return "ready";
    return "building";
  } catch { return "unknown"; }
}
