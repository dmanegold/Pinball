import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "dist");
const mediaDir = path.join(outDir, "media");
const sourceNote = "Gottlieb Haunted House Project.md";
const siteTitle = "Gottlieb Haunted House (1982) Restoration";
const siteDescription =
  "A top-down refurbish of a 1982 Gottlieb Haunted House pinball machine: eight rebuilt flippers, LEDs, glow rubbers, UV lighting and powder-coated armor.";

const ignoredDirs = new Set([".git", ".obsidian", "node_modules", "dist", "scripts", ".vercel"]);
const videoExtensions = new Set([".mp4", ".mov", ".webm", ".m4v"]);
const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".svg"]);

function indexVaultFiles(dir, index = new Map()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoredDirs.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) indexVaultFiles(fullPath, index);
    else if (!index.has(entry.name)) index.set(entry.name, fullPath);
  }
  return index;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const tocEntries = [];
const usedSlugs = new Map();

function slugify(text) {
  const base =
    text
      .toLowerCase()
      .replace(/<[^>]*>/g, "")
      .replace(/&[a-z]+;/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section";
  const count = usedSlugs.get(base) ?? 0;
  usedSlugs.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

function renderToc(entries) {
  if (entries.length === 0) return "";
  const items = entries
    .map(({ id, text }) => `<li><a href="#${id}">${text}</a></li>`)
    .join("");
  return `<nav class="toc" aria-labelledby="toc-title"><h2 id="toc-title" class="toc-title">Contents</h2><ol>${items}</ol></nav>`;
}

const vaultFiles = indexVaultFiles(root);
const copiedMedia = new Set();
const missingMedia = new Set();

function renderEmbed(target) {
  const fileName = target.split("|")[0].trim();
  const sourcePath = vaultFiles.get(fileName);
  if (!sourcePath) {
    missingMedia.add(fileName);
    return "";
  }
  if (!copiedMedia.has(fileName)) {
    fs.copyFileSync(sourcePath, path.join(mediaDir, fileName));
    copiedMedia.add(fileName);
  }
  const src = `media/${encodeURIComponent(fileName)}`;
  const ext = path.extname(fileName).toLowerCase();
  if (videoExtensions.has(ext)) {
    return `<figure class="media"><video controls playsinline preload="metadata" src="${src}#t=0.1"><a href="${src}">Download video</a></video></figure>`;
  }
  if (imageExtensions.has(ext)) {
    return `<figure class="media"><a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="Restoration photo ${escapeHtml(fileName)}" loading="lazy" decoding="async"></a></figure>`;
  }
  return `<a href="${src}">${escapeHtml(fileName)}</a>`;
}

const marked = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    {
      name: "obsidianEmbed",
      level: "inline",
      start: (src) => src.indexOf("![["),
      tokenizer(src) {
        const match = /^!\[\[([^\]]+)\]\]/.exec(src);
        if (match) return { type: "obsidianEmbed", raw: match[0], target: match[1] };
      },
      renderer: (token) => renderEmbed(token.target),
    },
    {
      name: "wikiLink",
      level: "inline",
      start: (src) => src.indexOf("[["),
      tokenizer(src) {
        const match = /^\[\[([^\]]+)\]\]/.exec(src);
        if (match) return { type: "wikiLink", raw: match[0], target: match[1] };
      },
      renderer: (token) => {
        const [, alias] = token.target.split("|");
        return escapeHtml((alias ?? token.target).trim());
      },
    },
    {
      name: "highlight",
      level: "inline",
      start: (src) => src.indexOf("=="),
      tokenizer(src) {
        const match = /^==(?!=)([\s\S]+?)==/.exec(src);
        if (match) {
          return {
            type: "highlight",
            raw: match[0],
            tokens: this.lexer.inlineTokens(match[1]),
          };
        }
      },
      renderer(token) {
        return `<mark>${this.parser.parseInline(token.tokens)}</mark>`;
      },
    },
  ],
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const id = slugify(text);
      if (depth === 2) tocEntries.push({ id, text });
      return `<h${depth} id="${id}">${text}</h${depth}>\n`;
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const external = /^https?:\/\//.test(href);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
      const rel = external ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${escapeHtml(href)}"${titleAttr}${rel}>${text}</a>`;
    },
  },
});

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(mediaDir, { recursive: true });

const markdown = fs
  .readFileSync(path.join(root, sourceNote), "utf8")
  .replace(/🟢/gu, "");
const articleHtml = marked.parse(markdown);
const template = fs.readFileSync(path.join(root, "scripts", "template.html"), "utf8");

const html = template
  .replaceAll("{{title}}", escapeHtml(siteTitle))
  .replaceAll("{{description}}", escapeHtml(siteDescription))
  .replace("{{toc}}", renderToc(tocEntries))
  .replace("{{content}}", articleHtml);

fs.writeFileSync(path.join(outDir, "index.html"), html);
fs.writeFileSync(
  path.join(outDir, "404.html"),
  template
    .replaceAll("{{title}}", "Page not found")
    .replaceAll("{{description}}", escapeHtml(siteDescription))
    .replace("{{toc}}", "")
    .replace("{{content}}", '<p>This page does not exist. <a href="/">Back to the restoration log</a>.</p>'),
);

console.log(`Built dist/index.html with ${copiedMedia.size} media files.`);
if (missingMedia.size > 0) {
  console.warn(`Missing embedded files: ${[...missingMedia].join(", ")}`);
}
