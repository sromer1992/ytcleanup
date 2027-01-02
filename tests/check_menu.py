"""Exercise the optional saved menu sanitizer using only generated HTML."""
import unittest
from menu_fixture import DROPDOWN, POPUP, LIST, SERVICE, REMOVE, LABELS, DOWNLOAD, extract


def menu():
    out = f'<{DROPDOWN} aria-hidden="true" style="display:none"><div><{POPUP} role="menu"><{LIST} role="none">'
    for title, tag in LABELS.items():
        text = '<span>Remove from </span><span>Watch later</span>' if title == REMOVE else title
        out += (f'<{tag} role="menuitem"><tp-yt-paper-item role="menuitem" onclick="unsafe()">'
                f'<div><yt-formatted-string>{text}</yt-formatted-string></div></tp-yt-paper-item>')
        if tag == DOWNLOAD:
            out += '<tp-yt-paper-item role="option" hidden></tp-yt-paper-item>'
        out += f'</{tag}>'
    return out + f'</{LIST}></{POPUP}></div></{DROPDOWN}>'


class Fixture(unittest.TestCase):
    def test_strips_attributes(self):
        clean = extract(menu())
        self.assertNotIn("unsafe", clean)
        self.assertIn("Watch later", clean)

    def test_rejects_ambiguous_or_unsafe_menus(self):
        for candidate in (menu()*2, menu().replace("Watch later", "other playlist"),
                          menu().replace("display:none", "display:block"),
                          menu().replace('onclick=', 'aria-label=')):
            with self.assertRaises(ValueError):
                extract(candidate)


if __name__ == "__main__":
    unittest.main()
