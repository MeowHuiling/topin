const fs = require("node:fs");
const path = require("node:path");

const PUBLIC_ASSETS = ["index.html", "styles.css", "app.js", "qr.js", "language.js"];

async function fetchRemote(fetchImpl, url) {
  const response = await fetchImpl(url, {
    headers: { "User-Agent": "Topin-Desktop" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  return response;
}

async function syncPublicAssets({ publicDirectory, currentCommit = "", fetchImpl = fetch, onProgress = () => {} }) {
  const commitResponse = await fetchRemote(
    fetchImpl,
    "https://api.github.com/repos/MeowHuiling/topin/commits/main",
  );
  const { sha } = await commitResponse.json();
  if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error("GitHub returned an invalid commit ID");
  }

  if (sha === currentCommit && PUBLIC_ASSETS.every((filename) => fs.existsSync(path.join(publicDirectory, filename)))) {
    return { changed: false, commit: sha };
  }

  let completed = 0;
  const updates = await Promise.all(PUBLIC_ASSETS.map(async (filename) => {
    const url = `https://raw.githubusercontent.com/MeowHuiling/topin/${sha}/public/${filename}`;
    const response = await fetchRemote(fetchImpl, url);
    const contents = Buffer.from(await response.arrayBuffer());
    completed += 1;
    onProgress({ completed, total: PUBLIC_ASSETS.length, percent: Math.round(completed / PUBLIC_ASSETS.length * 100) });
    return [filename, contents];
  }));

  let changed = false;
  for (const [filename, contents] of updates) {
    const target = path.join(publicDirectory, filename);
    const current = fs.existsSync(target) ? fs.readFileSync(target) : null;
    if (current && current.equals(contents)) continue;
    const temporary = `${target}.new`;
    fs.writeFileSync(temporary, contents);
    fs.renameSync(temporary, target);
    changed = true;
  }

  return { changed, commit: sha };
}

module.exports = { PUBLIC_ASSETS, syncPublicAssets };
