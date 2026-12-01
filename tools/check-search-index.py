#!/usr/bin/env python3
"""Check the published HTML, sitemap, and internal links without running JavaScript."""

from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser
from xml.etree import ElementTree


SITE = Path(__file__).resolve().parents[1] / "docs"
HOME = "https://susi.ai/"


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.metadata = {}
        self.canonicals = []
        self.links = []
        self.title = ""
        self.heading = ""
        self.capture = None
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ("title", "h1"):
            self.capture = tag
        elif tag == "meta":
            name = attrs.get("name") or attrs.get("property")
            self.metadata[name] = attrs.get("content", "").strip()
        elif tag == "link" and "canonical" in attrs.get("rel", "").split():
            self.canonicals.append(attrs.get("href"))
        elif tag == "a" and attrs.get("href"):
            self.links.append(attrs["href"])

    def handle_endtag(self, tag):
        if tag == self.capture:
            self.capture = None

    def handle_data(self, data):
        if self.capture == "title":
            self.title += data
        elif self.capture == "h1":
            self.heading += data


def main():
    pages = {}
    for path in SITE.rglob("*.html"):
        relative = path.relative_to(SITE).as_posix()
        url = urljoin(HOME, relative.removesuffix("index.html") if path.name == "index.html" else relative)
        pages[url] = Page(path.read_text(encoding="utf-8"))

    errors = []
    robots = RobotFileParser()
    robots.parse((SITE / "robots.txt").read_text().splitlines())
    if HOME + "sitemap.xml" not in (robots.site_maps() or []):
        errors.append("robots.txt must link to the canonical sitemap")
    entries = [loc.text for loc in ElementTree.parse(SITE / "sitemap.xml").findall(".//{*}loc")]
    if HOME not in pages or Counter(entries) != Counter(pages.keys()):
        errors.append("Sitemap URLs must match the published HTML pages exactly once")

    links = {}
    for url, page in pages.items():
        meta = page.metadata
        if page.canonicals != [url] or meta.get("og:url") != url:
            errors.append(f"{url} needs matching canonical and Open Graph URLs")
        if not page.title.strip() or page.title != meta.get("og:title"):
            errors.append(f"{url} needs matching page and Open Graph titles")
        if not meta.get("description") or meta["description"] != meta.get("og:description"):
            errors.append(f"{url} needs matching search and Open Graph descriptions")
        if not page.heading.strip() or not meta.get("keywords"):
            errors.append(f"{url} needs a heading in the initial HTML and page-specific keywords")
        for bot in ("*", "Googlebot", "Bingbot"):
            if not robots.can_fetch(bot, url):
                errors.append(f"robots.txt blocks {bot} on {url}")
        for name in ("robots", "googlebot", "bingbot"):
            rules = meta.get(name, "").lower().replace(",", " ").split()
            if {"noindex", "none", "nofollow"}.intersection(rules):
                errors.append(f"{url} has a restrictive {name} directive")
        destinations = (urlsplit(urljoin(url, href)) for href in page.links)
        links[url] = {dest._replace(query="", fragment="").geturl() for dest in destinations}
        for target in links[url]:
            if target.startswith(HOME) and target.endswith(".html") and target not in pages:
                errors.append(f"{url} links to a missing or noncanonical page: {target}")

    for label, values in (
        ("title", [page.title for page in pages.values()]),
        ("description", [page.metadata.get("description") for page in pages.values()]),
    ):
        for value, count in Counter(values).items():
            if count > 1:
                errors.append(f"{count} pages share the same {label}: {value}")

    visited = set()
    pending = [HOME]
    while pending:
        url = pending.pop()
        if url not in visited and url in pages:
            visited.add(url)
            pending.extend(links[url])
    for url in sorted(pages.keys() - visited):
        errors.append(f"{url} needs a path from Home through ordinary HTML links")

    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Verified search metadata, static headings, sitemap, and link paths for {len(pages)} pages.")


if __name__ == "__main__":
    main()
