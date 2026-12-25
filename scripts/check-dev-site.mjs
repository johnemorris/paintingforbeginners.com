import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const origin = (process.env.PFB_DEV_ORIGIN ?? "http://localhost:4335").replace(/\/$/, "");
const guidesRoot = new URL("../src/content/guides/", import.meta.url);
const categoryRoutes = {
  basics: "/painting-basics/",
  home: "/home-painting/",
  furniture: "/furniture-projects/",
  canvas: "/canvas-painting/",
  fun: "/fun-projects/",
  supplies: "/supplies-tools/",
  apply: "/apply-paint/",
};
const failures = [];

function frontmatterField(frontmatter, name) {
  return frontmatter.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1].trim().replace(/^['"]|['"]$/g, "");
}

function frontmatterList(frontmatter, name) {
  const value = frontmatterField(frontmatter, name);
  if (!value?.startsWith("[") || !value.endsWith("]")) return [];
  return value.slice(1, -1).split(",").map((item) => item.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
}

const guideFiles = (await readdir(guidesRoot)).filter((name) => name.endsWith(".md"));
const records = await Promise.all(guideFiles.map(async (filename) => {
  const source = await readFile(new URL(filename, guidesRoot), "utf8");
  const frontmatter = source.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  return {
    id: path.basename(filename, ".md"),
    category: frontmatterField(frontmatter, "category"),
    status: frontmatterField(frontmatter, "status") ?? "published",
    isArchived: frontmatterField(frontmatter, "isArchived") === "true",
    noindex: frontmatterField(frontmatter, "noindex") === "true",
    related: frontmatterList(frontmatter, "related"),
  };
}));
const discoverable = records.filter((guide) => guide.status === "published" && !guide.isArchived);
const discoverableIds = new Set(discoverable.map((guide) => guide.id));

for (const guide of discoverable) {
  if (!categoryRoutes[guide.category]) failures.push(`${guide.id}: unknown category "${guide.category ?? ""}"`);
  for (const relatedId of guide.related) {
    if (!discoverableIds.has(relatedId)) failures.push(`${guide.id}: related guide "${relatedId}" is missing, draft, or archived`);
  }
}

async function request(route) {
  try {
    const response = await fetch(`${origin}${route}`, { headers: { accept: "text/html" } });
    const html = await response.text();
    if (!response.ok) failures.push(`${route}: development server returned ${response.status}`);
    if (html.includes("Missing discoverable related guide") || html.includes("astro-error-overlay")) {
      failures.push(`${route}: development error overlay rendered`);
    }
    return html;
  } catch (error) {
    failures.push(`${route}: ${error instanceof Error ? error.message : String(error)}`);
    return "";
  }
}

const libraryHtml = await request("/articles/");
for (const route of Object.values(categoryRoutes)) await request(route);

for (const guide of discoverable) {
  const route = `/${guide.id}/`;
  const html = await request(route);
  const canonical = `https://paintingforbeginners.com${route}`;
  const parentRoute = categoryRoutes[guide.category];
  if (!guide.noindex && !html.includes(`rel="canonical" href="${canonical}"`)) failures.push(`${route}: canonical URL is missing or incorrect`);
  const breadcrumbs = html.match(/<nav class="breadcrumbs"[\s\S]*?<\/nav>/)?.[0] ?? "";
  if (parentRoute && !breadcrumbs.includes(`href="${parentRoute}"`)) failures.push(`${route}: category breadcrumb is missing or incorrect`);
  for (const relatedId of guide.related) {
    if (!html.includes(`href="/${relatedId}/"`)) failures.push(`${route}: related guide link /${relatedId}/ is not rendered`);
  }
  if (!libraryHtml.includes(`href="${route}"`)) failures.push(`${route}: guide is missing from the development Article Library`);
}

const funHtml = await request("/fun-projects/");
for (const route of ["/fall-painting-ideas-for-beginners/", "/pumpkin-painting-for-beginners/", "/leaf-and-botanical-silhouette-painting/", "/limited-palette-still-life/", "/reusable-seasonal-sign/", "/how-to-paint-a-simple-landscape/"]) {
  if (!funHtml.includes(`href="${route}"`)) failures.push(`/fun-projects/: expected link ${route} is missing`);
}

if (failures.length) throw new Error(`Development-route validation failed:\n${failures.join("\n")}`);
console.log(`Validated ${discoverable.length} development article routes, ${Object.keys(categoryRoutes).length} category routes, related-guide destinations, breadcrumbs, Fun Projects, and the Article Library.`);
