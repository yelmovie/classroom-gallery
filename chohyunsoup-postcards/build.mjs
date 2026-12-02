import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2"
};

const files = {};
async function addDirectory(relative) {
  const directory = path.join(root, "public", relative);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const name = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) {
      await addDirectory(name);
      continue;
    }
    if (/^music\/christmas-0[1-4]\.mp3$/.test(name)) {
      const target = path.join(root, "dist", "client", name);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(directory, entry.name), target);
      continue;
    }
    const type = types[path.extname(name)];
    if (!type || !entry.isFile()) throw Error("Unsupported public file: " + name);
    const binary = type.startsWith("image/") || type.startsWith("font/");
    const content = await readFile(path.join(directory, entry.name), binary ? "base64" : "utf8");
    files["/" + name] = { type, binary, content };
  }
}

await addDirectory("");
for (const name of ["/index.html", "/styles.css", "/app.js", "/catalog.json", "/winter.jpg"]) {
  if (!(name in files)) throw Error("Missing " + name);
}
const api = await readFile(path.join(root, "server.mjs"), "utf8");
const site = await readFile(path.join(root, "worker.mjs"), "utf8");
const output = [
  api, site,
  "const files = " + JSON.stringify(files) + ";",
  'const handleApi = createApi(JSON.parse(files["/catalog.json"].content));',
  "export default createSite(handleApi, files);"
].join("\n");
await mkdir(path.join(root, "dist", "server"), { recursive: true });
await mkdir(path.join(root, "dist", ".openai"), { recursive: true });
await writeFile(path.join(root, "dist", "server", "index.js"), output);
await copyFile(path.join(root, ".openai", "hosting.json"), path.join(root, "dist", ".openai", "hosting.json"));
console.log("Built guestbook with " + Object.keys(files).length + " public assets");
