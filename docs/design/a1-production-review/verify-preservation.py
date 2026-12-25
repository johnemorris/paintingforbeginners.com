"""Compare production content/SEO against a retained, content-correct pre-design baseline."""
from pathlib import Path
from html.parser import HTMLParser
import hashlib
import json
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
EVIDENCE = HERE / "evidence"

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_head = self.in_main = self.in_title = self.in_schema = False
        self.schema_text = ""
        self.seo, self.schemas, self.text, self.images = [], [], [], []

    def handle_starttag(self, tag, attrs):
        data = dict(attrs)
        if tag == "head": self.in_head = True
        if tag == "main": self.in_main = True
        if tag == "title": self.in_title = True
        if self.in_head and (tag in ("meta", "title") or (tag == "link" and data.get("rel") in ("canonical", "icon"))):
            self.seo.append([tag, [list(pair) for pair in attrs]])
        if tag == "script" and data.get("type") == "application/ld+json":
            self.in_schema = True
            self.schema_text = ""
        if self.in_main and tag == "img":
            self.images.append([data.get(key) for key in ("src", "alt", "width", "height")])

    def handle_endtag(self, tag):
        if tag == "head": self.in_head = False
        if tag == "main": self.in_main = False
        if tag == "title": self.in_title = False
        if tag == "script" and self.in_schema:
            self.schemas.append(json.loads(self.schema_text))
            self.in_schema = False

    def handle_data(self, data):
        if self.in_schema: self.schema_text += data
        if self.in_title and data.strip(): self.seo.append(["title-text", data.strip()])
        if self.in_main and not self.in_schema and data.strip(): self.text.append(data.strip())

def snapshot(directory):
    pages = {}
    for file in directory.rglob("*.html"):
        page = Page()
        page.feed(file.read_text())
        pages[str(file.relative_to(directory))] = {
            "seo": page.seo, "schemas": page.schemas, "text": page.text, "images": page.images,
        }
    controls = {name: (directory / name).read_text() for name in ("sitemap.xml", "robots.txt")}
    return {"pages": pages, "controls": controls}

if len(sys.argv) == 3 and sys.argv[1] == "--record-baseline":
    baseline = snapshot(Path(sys.argv[2]))
    (EVIDENCE / "page-baseline.json").write_text(json.dumps(baseline, indent=2))
    print("Recorded baseline for", len(baseline["pages"]), "pages")
    sys.exit(0)

baseline = json.loads((EVIDENCE / "page-baseline.json").read_text())
current = snapshot(ROOT / "dist")
errors = []
if set(baseline["pages"]) != set(current["pages"]): errors.append("Production route set changed")
for route, before in baseline["pages"].items():
    after = current["pages"].get(route, {})
    for field in ("seo", "schemas"):
        if before[field] != after.get(field): errors.append(route + ": " + field + " changed")
    if route != "index.html":
        for field in ("text", "images"):
            if before[field] != after.get(field): errors.append(route + ": " + field + " changed")
if baseline["controls"] != current["controls"]: errors.append("Sitemap or robots changed")

manifest = json.loads((ROOT / "prototypes/creative-exploration/evidence/a1/starting-manifest.json").read_text())
protected = {
    name: digest for name, digest in manifest.items()
    if name.startswith(("src/content/", "public/images/", "sources/")) or name in (
        "src/components/VisualTutorial.astro", "src/content.config.ts", "src/layouts/BaseLayout.astro",
        "src/data/site.ts", "package.json", "package-lock.json",
    )
}
for name, digest in protected.items():
    if hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != digest:
        errors.append("Protected file changed: " + name)

prototype_files = []
prototype_markup = []
for file in (ROOT / "dist").rglob("*"):
    if not file.is_file(): continue
    if "prototypes" in file.parts or "creative-exploration" in file.parts: prototype_files.append(str(file))
    if file.suffix in (".html", ".css", ".js"):
        body = file.read_text()
        if any(marker in body for marker in ('class="preview-bar"', 'Switch design concept', 'DESIGN STUDY', 'creative-exploration', 'href="/a1/')):
            prototype_markup.append(str(file.relative_to(ROOT / "dist")))
if prototype_files or prototype_markup: errors.append("Prototype code found in production output")
report = {
    "productionPageCount": len(current["pages"]),
    "guideCount": len(list((ROOT / "src/content/guides").glob("*.md"))),
    "protectedFilesChecked": len(protected),
    "seoAndStructuredDataIdentical": not any(": seo changed" in e or ": schemas changed" in e for e in errors),
    "nonHomepageTextAndImageMetadataIdentical": not any(": text changed" in e or ": images changed" in e for e in errors),
    "sitemapAndRobotsIdentical": baseline["controls"] == current["controls"],
    "referenceScreenshotCount": len(list((ROOT / "prototypes/creative-exploration/screenshots").rglob("*.jpg"))),
    "prototypeFilesInProduction": prototype_files,
    "prototypeMarkupInProduction": prototype_markup,
    "errors": errors,
}
(EVIDENCE / "preservation.json").write_text(json.dumps(report, indent=2))
print(json.dumps(report, indent=2))
sys.exit(bool(errors))
