"""Extract one inert, closed Watch Later menu from a saved YouTube page."""

import re
import sys
from html.parser import HTMLParser
from xml.etree import ElementTree as ET

DROPDOWN = "tp-yt-iron-dropdown"
POPUP = "ytd-menu-popup-renderer"
LIST = "tp-yt-paper-listbox"
SERVICE = "ytd-menu-service-item-renderer"
NAV = "ytd-menu-navigation-item-renderer"
DOWNLOAD = "ytd-menu-service-item-download-renderer"
ITEM = "tp-yt-paper-item"
TEXT = "yt-formatted-string"
REMOVE = "Remove from Watch later"
LABELS = {
    "Add to queue": SERVICE, "Save to playlist": NAV, REMOVE: SERVICE,
    "Download": DOWNLOAD, "Share": SERVICE, "Move to top": SERVICE, "Move to bottom": SERVICE,
}


def require(ok):
    if not ok:
        raise ValueError("Unexpected menu structure")


class Dropdowns(HTMLParser):
    """Read text only. Never load linked resources or interpret scripts."""

    def __init__(self):
        super().__init__()
        self.stack = []
        self.roots = []
        self.popups = 0

    def handle_starttag(self, tag, attrs):
        if tag == POPUP:
            self.popups += 1
        if not self.stack and tag != DROPDOWN:
            return
        require(len(self.stack) < 48 and len(attrs) == len(dict(attrs)))
        node = ET.Element(tag, dict(attrs))
        if self.stack:
            self.stack[-1].append(node)
        else:
            self.roots.append(node)
        if tag not in {"br", "hr", "img", "input", "source", "wbr"}:
            self.stack.append(node)

    def handle_endtag(self, tag):
        if self.stack:
            require(self.stack.pop().tag == tag)

    def handle_data(self, text):
        if self.stack and text.strip():
            node = self.stack[-1]
            node.text = (node.text or "") + text


def clean(node):
    # Discard all source attributes by default, including URLs and handlers.
    require(node.tag in {DROPDOWN, "div", POPUP, LIST, SERVICE, NAV, DOWNLOAD, "a", ITEM, TEXT, "span"})
    out = ET.Element(node.tag)
    if node.tag == DROPDOWN:
        require(node.get("aria-hidden") == "true")
        displays = re.findall(r"(?:^|;)\s*display\s*:\s*([^;]+)", node.get("style", ""))
        require([s.strip() for s in displays] == ["none"])
        out.set("aria-hidden", "true")
        out.set("style", "display:none")
    else:
        require(node.get("aria-hidden", "false") == "false")
    if "role" in node.attrib:
        require(node.get("role") in {"menu", "menuitem", "none", "option"})
        out.set("role", node.get("role"))
    if "aria-disabled" in node.attrib:
        require(node.get("aria-disabled") == "false")
        out.set("aria-disabled", "false")
    require(not {"inert", "disabled", "aria-label"}.intersection(node.attrib))
    if "hidden" in node.attrib:
        require(node.tag == ITEM and node.get("role") == "option")
        out.set("hidden", "")
    if node.text:
        require(node.tag in {TEXT, "span"} and node.text in {*LABELS, "Remove from ", "Watch later"})
        out.text = node.text
    for child in node:
        if child.tag not in {"yt-icon", "dom-if", "ps-dom-if", "ytd-badge-supported-renderer", "yt-attributed-string"}:
            out.append(clean(child))
    return out


def extract(source):
    parser = Dropdowns()
    parser.feed(source)
    parser.close()
    require(not parser.stack and parser.popups == 1)
    roots = [d for d in parser.roots if d.find(".//" + POPUP) is not None]
    require(len(roots) == 1)
    dropdown = clean(roots[0])
    menu = dropdown.find(f"./div/{POPUP}[@role='menu']/{LIST}[@role='none']")
    require(menu is not None and len(menu) == len(LABELS))
    seen = []
    for renderer in menu:
        require(renderer.get("role") == "menuitem")
        items = renderer.findall(".//" + ITEM)
        require(len(items) == (2 if renderer.tag == DOWNLOAD else 1))
        item = items[0]
        require("hidden" not in item.attrib)
        label = "".join(item.itertext())
        require(label not in seen and LABELS.get(label) == renderer.tag)
        seen.append(label)
        if label == REMOVE:
            require(renderer.find(f"./{ITEM}[@role='menuitem']") is item)
            parts = item.findall(f"./div/{TEXT}/span")
            require([p.text for p in parts] == ["Remove from ", "Watch later"])
        if renderer.tag == DOWNLOAD:
            require("hidden" in items[1].attrib and not "".join(items[1].itertext()))
    require(len(list(dropdown.iter(ITEM))) == len(LABELS) + 1)
    require("".join(dropdown.itertext()) == "".join(seen))
    return ET.tostring(dropdown, encoding="unicode", method="html")


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2)
        with open(sys.argv[1], encoding="utf-8-sig") as page:
            print(extract(page.read()))
    except (ValueError, OSError, AssertionError):
        sys.exit("Expected one closed English Watch Later action menu in a saved YouTube HTML file.")
