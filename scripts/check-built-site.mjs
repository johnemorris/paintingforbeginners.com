import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = new URL("../dist/", import.meta.url);
const files = [];
async function walk(directory) {
  for (const name of await readdir(directory)) {
    const item = new URL(name, directory.href.endsWith("/") ? directory : new URL(`${directory.href}/`));
    const details = await stat(item);
    if (details.isDirectory()) await walk(new URL(`${item.href}/`));
    else files.push(item);
  }
}
await walk(root);

const htmlFiles = files.filter((file) => file.pathname.endsWith(".html"));
const failures = [];
for (const file of files) {
  if (/\/(?:prototypes|creative-exploration)\//.test(file.pathname.replace(root.pathname, "/"))) {
    failures.push(`prototype artifact in production output: ${file.pathname.replace(root.pathname, "")}`);
  }
}
const canonicalOwners = new Map();
const sitemap = await readFile(new URL("sitemap.xml", root), "utf8");
const homepage = await readFile(new URL("index.html", root), "utf8");
const articleLibrary = await readFile(new URL("articles/index.html", root), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const statusBody = await readFile(new URL("status", root), "utf8");
const statusHeaders = await readFile(new URL("_headers", root), "utf8");
let status;
try { status = JSON.parse(statusBody); }
catch { failures.push("status: response is not valid JSON"); }

if (status) {
  if (status.service !== "paintingforbeginners" || status.status !== "ok" || status.statusCode !== 200 || status.environment !== "production" || status.location !== "cloudflare-pages") {
    failures.push("status: response fields do not match the deployment-status contract");
  }
  if (!/^[0-9a-f]{8}$/.test(status.version)) failures.push("status: version must be an eight-character short Git SHA");
}
if (!statusHeaders.includes("/status") || !statusHeaders.includes("Content-Type: application/json; charset=utf-8")) {
  failures.push("status: Cloudflare static headers do not declare the JSON content type");
}
if (sitemap.includes("/status")) failures.push("status: endpoint must not appear in the sitemap");
for (const file of htmlFiles) {
  const html = await readFile(file, "utf8");
  if (/class="preview-bar"|Switch design concept|DESIGN STUDY|creative-exploration|(?:href|src)="\/(?:a1|live)\//.test(html)) {
    failures.push(`${file.pathname.replace(root.pathname, "")}: development prototype code leaked into production`);
  }
  const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1];
  if (canonical) {
    const existingOwner = canonicalOwners.get(canonical);
    if (existingOwner) failures.push(`${file.pathname.replace(root.pathname, "")}: duplicate canonical also used by ${existingOwner}`);
    else canonicalOwners.set(canonical, file.pathname.replace(root.pathname, ""));
  }
  if (html.includes('name="robots" content="noindex')) {
    if (canonical && sitemap.includes(`<loc>${canonical}</loc>`)) failures.push(`${file.pathname.replace(root.pathname, "")}: noindex URL appears in sitemap`);
  }
  if (html.includes('href="/status') || html.includes("href='/status")) failures.push(`${file.pathname.replace(root.pathname, "")}: status endpoint must not be linked`);
  if (status && !html.includes(`data-build-version="${packageJson.version}.${status.version}"`)) {
    failures.push(`${file.pathname.replace(root.pathname, "")}: footer build version does not match status metadata`);
  }
  for (const projectCard of html.matchAll(/<article[^>]*data-project-card[^>]*>([\s\S]*?)<\/article>/g)) {
    if (!/<a[^>]+href="\/[^"]+"/.test(projectCard[1])) {
      failures.push(`${file.pathname.replace(root.pathname, "")}: project card has no instructional destination`);
    }
  }
  for (const match of html.matchAll(/href="(\/[^"]*)"/g)) {
    const href = match[1].split(/[?#]/)[0];
    if (!href || href.startsWith("//") || href.startsWith("/_astro/")) continue;
    const relative = href.replace(/^\//, "");
    const candidates = href.endsWith("/") ? [new URL(`${relative}index.html`, root)] : [new URL(relative, root), new URL(`${relative}/index.html`, root)];
    let exists = false;
    for (const candidate of candidates) { try { if ((await stat(candidate)).isFile()) exists = true; } catch {} }
    if (!exists) failures.push(`${file.pathname.replace(root.pathname, "")}: broken internal link ${href}`);
  }
  for (const match of html.matchAll(/(?:src|poster)="(\/[^"?#]+)[^\"]*"/g)) {
    const asset = match[1];
    const relative = asset.replace(/^\//, "");
    try { await stat(new URL(relative, root)); }
    catch { failures.push(`${file.pathname.replace(root.pathname, "")}: missing local asset ${asset}`); }
  }
}

const categoryRoutes = {
  basics: "/painting-basics/",
  home: "/home-painting/",
  furniture: "/furniture-projects/",
  canvas: "/canvas-painting/",
  fun: "/fun-projects/",
  supplies: "/supplies-tools/",
  apply: "/apply-paint/",
};
const categoryTitles = {
  basics: "Painting Basics",
  home: "Home Painting",
  furniture: "Furniture & DIY",
  canvas: "Canvas Painting",
  fun: "Fun Projects",
  supplies: "Supplies & Tools",
  apply: "Apply Paint",
};
const primaryNavigation = homepage.match(/<nav[^>]*data-primary-navigation[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
const mobileNavigation = homepage.match(/<nav[^>]*data-mobile-navigation[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
const categoryChooser = homepage.match(/<section[^>]*data-category-chooser[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
const footerNavigation = homepage.match(/<nav[^>]*aria-label="Project guides"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";

for (const route of Object.values(categoryRoutes)) {
  if (!primaryNavigation.includes(`href="${route}"`)) failures.push(`navigation: ${route} is missing from desktop primary navigation`);
  if (!mobileNavigation.includes(`href="${route}"`)) failures.push(`navigation: ${route} is missing from mobile primary navigation`);
  if (!categoryChooser.includes(`href="${route}"`)) failures.push(`homepage: ${route} is missing from the category chooser`);
  if (!footerNavigation.includes(`href="${route}"`)) failures.push(`footer: ${route} is missing from project guides`);
  if (!sitemap.includes(`<loc>https://paintingforbeginners.com${route}</loc>`)) failures.push(`sitemap: ${route} category landing is missing`);
}
if (primaryNavigation.includes('href="/articles/"')) failures.push("navigation: Article Library must remain secondary on desktop");
if (!mobileNavigation.includes('href="/articles/"')) failures.push("navigation: Article Library is missing from mobile secondary navigation");
if (!footerNavigation.includes('href="/articles/"')) failures.push("footer: Article Library link is missing");
if (!/<a[^>]*class="[^"]*library-shortcut[^"]*"[^>]*href="\/articles\/"/.test(homepage)) failures.push("navigation: desktop Article Library shortcut is missing");

const guidesRoot = new URL("../src/content/guides/", import.meta.url);
const guideFiles = (await readdir(guidesRoot)).filter((name) => name.endsWith(".md"));
let discoverableGuideCount = 0;

for (const filename of guideFiles) {
  const id = path.basename(filename, ".md");
  const source = await readFile(new URL(filename, guidesRoot), "utf8");
  const frontmatter = source.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const field = (name) => frontmatter.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1].trim().replace(/^['"]|['"]$/g, "");
  const isPublished = (field("status") ?? "published") === "published";
  const isArchived = (field("isArchived") ?? "false") === "true";
  if (!isPublished || isArchived) continue;

  discoverableGuideCount += 1;
  const category = field("category");
  const parentRoute = categoryRoutes[category];
  if (!parentRoute) {
    failures.push(`${id}: unknown or missing category "${category ?? ""}"`);
    continue;
  }

  const guideHref = `/${id}/`;
  const parentHtml = await readFile(new URL(`${parentRoute.slice(1)}index.html`, root), "utf8");
  const categoryIndex = parentHtml.match(new RegExp(`<div[^>]*data-category-guide-index="${category}"[^>]*>([\\s\\S]*?)<\\/div>`))?.[1] ?? "";
  if (!categoryIndex.includes(`href="${guideHref}"`)) failures.push(`${id}: missing from ${parentRoute} complete category index`);
  if (!articleLibrary.includes(`href="${guideHref}"`)) failures.push(`${id}: missing from the Article Library`);
  if (!categoryChooser.includes(`href="${parentRoute}"`)) failures.push(`${id}: homepage category chooser does not link to parent category ${parentRoute}`);

  const articleHtml = await readFile(new URL(`${id}/index.html`, root), "utf8");
  const breadcrumbs = articleHtml.match(/<nav class="breadcrumbs"[\s\S]*?<\/nav>/)?.[0] ?? "";
  if (!breadcrumbs.includes(`href="${parentRoute}"`)) failures.push(`${id}: breadcrumb does not link to parent category ${parentRoute}`);
  const structuredDataSource = articleHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  try {
    const structuredData = JSON.parse(structuredDataSource ?? "[]");
    const breadcrumbSchema = structuredData.find((item) => item["@type"] === "BreadcrumbList");
    const categoryCrumb = breadcrumbSchema?.itemListElement?.find((item) => item.position === 2);
    const expectedCategoryItem = `https://paintingforbeginners.com${parentRoute}`;
    if (categoryCrumb?.name !== categoryTitles[category] || categoryCrumb?.item !== expectedCategoryItem) {
      failures.push(`${id}: breadcrumb structured data does not identify ${categoryTitles[category]} at ${expectedCategoryItem}`);
    }
  } catch {
    failures.push(`${id}: structured data is not valid JSON`);
  }
  const canonical = `https://paintingforbeginners.com${guideHref}`;
  if (!articleHtml.includes(`rel="canonical" href="${canonical}"`)) failures.push(`${id}: canonical URL does not match ${canonical}`);
  if (field("noindex") !== "true" && !sitemap.includes(`<loc>${canonical}</loc>`)) failures.push(`${id}: missing from sitemap`);
}

const redirects = (await readFile(new URL("_redirects", root), "utf8")).split("\n").filter((line) => line && !line.startsWith("#"));
for (const line of redirects) {
  const [, target] = line.split(/\s+/);
  const relative = target.replace(/^\//, "");
  try { await stat(new URL(target.endsWith("/") ? `${relative}index.html` : relative, root)); }
  catch { failures.push(`redirect target does not exist: ${line}`); }
}

if (failures.length) throw new Error(`Built-site validation failed:\n${failures.join("\n")}`);
console.log(`Validated ${htmlFiles.length} HTML pages, ${discoverableGuideCount} discoverable guide paths, internal links, and ${redirects.length} redirect targets.`);
