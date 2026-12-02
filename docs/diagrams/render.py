#!/usr/bin/env python3
"""Render the mermaid diagrams in docs/diagrams/*.md into index.html.

Put `<!-- diagram: dgmN -->` on the line before a mermaid block. The script
renders a light and a dark SVG for the block and replaces the elements
<svg id="dgmNl"> and <svg id="dgmNd"> in index.html. The heading above the
block becomes the aria-label and the <summary> of the figure. The text
between the heading and the block becomes the caption.

Blocks can use these classes: start, step, decide, ok, deny, note, mount,
api, name. The script adds the colours for each theme.

Needs Node.js (npx) and Chrome. If puppeteer cannot find Chrome, set
CHROME_PATH:

    CHROME_PATH=/path/to/chrome python3 docs/diagrams/render.py
"""
import html
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INDEX = ROOT / "index.html"
MMDC = "@mermaid-js/mermaid-cli@11"
FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

THEMES = {
    "l": {
        "vars": {
            "fontFamily": FONT, "fontSize": "15px", "background": "transparent",
            "primaryColor": "#ffffff", "primaryBorderColor": "#94a3b8", "primaryTextColor": "#1d2433",
            "lineColor": "#64748b", "textColor": "#1d2433",
            "clusterBkg": "#ffffff", "clusterBorder": "#d8dde8", "titleColor": "#5b6475",
            "edgeLabelBackground": "#f5f7fb",
        },
        "classes": {
            "start": "fill:#1d4ed8,stroke:#1d4ed8,color:#ffffff",
            "step": "fill:#eef3ff,stroke:#1d4ed8,color:#1d2433",
            "decide": "fill:#fff7ea,stroke:#b45309,color:#1d2433",
            "ok": "fill:#eaf7ef,stroke:#15803d,color:#14532d",
            "deny": "fill:#fdeeee,stroke:#b91c1c,color:#7f1d1d",
            "note": "fill:#ffffff,stroke:#94a3b8,stroke-dasharray:4 3,color:#5b6475",
            "mount": "fill:#eef3ff,stroke:#1d4ed8,color:#1d4ed8",
            "api": "fill:#fff7ea,stroke:#b45309,color:#92400e",
            "name": "fill:#eaf7ef,stroke:#15803d,color:#166534",
        },
    },
    "d": {
        "vars": {
            "fontFamily": FONT, "fontSize": "15px", "background": "transparent",
            "primaryColor": "#14171f", "primaryBorderColor": "#5b6475", "primaryTextColor": "#e6e9f0",
            "lineColor": "#9aa3b5", "textColor": "#e6e9f0",
            "clusterBkg": "#14171f", "clusterBorder": "#2e3446", "titleColor": "#9aa3b5",
            "edgeLabelBackground": "#1d2230",
        },
        "classes": {
            "start": "fill:#7aa7ff,stroke:#7aa7ff,color:#0e1118",
            "step": "fill:#1c2742,stroke:#7aa7ff,color:#e6e9f0",
            "decide": "fill:#33270f,stroke:#f0b35c,color:#e6e9f0",
            "ok": "fill:#123022,stroke:#6ee7a0,color:#e6e9f0",
            "deny": "fill:#3a1719,stroke:#f87171,color:#e6e9f0",
            "note": "fill:#14171f,stroke:#5b6475,stroke-dasharray:4 3,color:#9aa3b5",
            "mount": "fill:#1c2742,stroke:#7aa7ff,color:#7aa7ff",
            "api": "fill:#33270f,stroke:#f0b35c,color:#f0b35c",
            "name": "fill:#123022,stroke:#6ee7a0,color:#6ee7a0",
        },
    },
}

BLOCK = re.compile(r"^## (?:\d+\. )?(?P<title>.+?)\n(?P<text>.*?)<!-- diagram: (?P<id>dgm\d+) -->\n```mermaid\n(?P<src>.*?)```", re.S | re.M)


def to_html(text):
    text = html.escape(" ".join(text.split()), quote=False)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", text)


def blocks():
    for md in sorted(Path(__file__).parent.glob("*.md")):
        for m in BLOCK.finditer(md.read_text()):
            yield m["id"], m["title"].strip(), to_html(m["text"]), m["src"]


def set_figure_text(page, dgm, title, caption):
    pattern = re.compile(
        rf'(<summary>Diagram: )[^<]*(</summary>\s*<p class="muted">)(?:(?!</p>).)*(</p>\s*<div class="diagram"><div class="dg-light"><svg\b[^>]*\bid="{dgm}l")',
        re.S,
    )
    if not pattern.search(page):
        sys.exit(f"index.html has no figure for {dgm}")
    return pattern.sub(lambda m: m[1] + html.escape(title, quote=False) + m[2] + caption + m[3], page, count=1)


def render(src, theme, svg_id, tmp):
    config = {
        "theme": "base",
        "themeVariables": THEMES[theme]["vars"],
        "flowchart": {"curve": "basis", "padding": 14, "nodeSpacing": 36, "rankSpacing": 48, "htmlLabels": True, "wrappingWidth": 260},
    }
    classes = "".join(f"  classDef {k} {v},stroke-width:1.5px\n" for k, v in THEMES[theme]["classes"].items())
    (tmp / "in.mmd").write_text(src + classes)
    (tmp / "config.json").write_text(json.dumps(config))
    pptr = {"args": ["--no-sandbox"]}
    if os.environ.get("CHROME_PATH"):
        pptr["executablePath"] = os.environ["CHROME_PATH"]
    (tmp / "pptr.json").write_text(json.dumps(pptr))
    subprocess.run(
        ["npx", "-y", MMDC, "-q", "-i", "in.mmd", "-o", "out.svg", "-c", "config.json",
         "-p", "pptr.json", "-b", "transparent", "--svgId", svg_id],
        cwd=tmp, check=True,
    )
    return (tmp / "out.svg").read_text().strip()


def main():
    page = INDEX.read_text()
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        for dgm, title, caption, src in blocks():
            page = set_figure_text(page, dgm, title, caption)
            for theme in THEMES:
                svg_id = dgm + theme
                svg = render(src, theme, svg_id, tmp)
                svg = re.sub(r' role="[^"]*"', "", svg, count=1)
                svg = svg.replace("<svg ", f'<svg role="img" aria-label="{html.escape(title)}" ', 1)
                pattern = re.compile(rf'<svg\b[^>]*\bid="{svg_id}"[^>]*>.*?</svg>', re.S)
                if not pattern.search(page):
                    sys.exit(f"index.html has no <svg id=\"{svg_id}\">")
                page = pattern.sub(lambda _: svg, page, count=1)
                print("rendered", svg_id)
    INDEX.write_text(page)


if __name__ == "__main__":
    main()
