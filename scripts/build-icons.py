#!/usr/bin/env python3
"""Rebuild the local icon font (assets/icons/) with only the icons the app uses.

The app used to load the whole Tabler icon font from a CDN, which the offline
cache can't keep, so icons vanished with weak signal at the gym. This makes a
small subset that ships with the app instead.

Usage (needs fonttools: pip install fonttools brotli):
  npm pack @tabler/icons-webfont@3.19.0 && tar xzf tabler-icons-webfont-3.19.0.tgz
  python3 scripts/build-icons.py package/dist
Add an icon: use it in the code (ti ti-name), or list it in EXTRA, then rerun.
"""
import os, re, sys, glob
from fontTools import subset

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTRA = {"ti-star", "ti-star-off", "ti-chevron-up", "ti-info-circle", "ti-alert-triangle"}

def used_icons():
    names = set(EXTRA)
    for path in glob.glob(os.path.join(ROOT, "ui", "*.js")) + [os.path.join(ROOT, "index.html")]:
        names |= set(re.findall(r"\bti-[a-z0-9-]+", open(path, encoding="utf-8").read()))
    return names

def main(dist):
    css = open(os.path.join(dist, "tabler-icons.css"), encoding="utf-8").read()
    rules = dict(re.findall(r"\.(ti-[a-z0-9-]+):before\s*\{\s*content:\s*\"\\([0-9a-f]+)\";", css))
    names = sorted(n for n in used_icons() if n in rules)
    out = os.path.join(ROOT, "assets", "icons")
    os.makedirs(out, exist_ok=True)
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = []
    font = subset.load_font(os.path.join(dist, "fonts", "tabler-icons.ttf"), opts)
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=[int(rules[n], 16) for n in names])
    sub.subset(font)
    subset.save_font(font, os.path.join(out, "tabler-icons-subset.woff2"), opts)
    lines = [
        "/* Tabler Icons 3.19.0 (MIT, https://tabler.io), subset by scripts/build-icons.py */",
        '@font-face { font-family: "tabler-icons"; font-style: normal; font-weight: 400; font-display: block; src: url("./tabler-icons-subset.woff2") format("woff2"); }',
        '.ti { font-family: "tabler-icons" !important; speak: none; font-style: normal; font-weight: normal; font-variant: normal; text-transform: none; line-height: 1; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }',
    ]
    lines += [f'.{n}:before {{ content: "\\{rules[n]}"; }}' for n in names]
    open(os.path.join(out, "icons.css"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print(f"{len(names)} icons → assets/icons/")

if __name__ == "__main__":
    main(sys.argv[1])
