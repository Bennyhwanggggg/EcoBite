#!/usr/bin/env python3
"""Subset the app fonts for the WebView world bundle.

The world bundle is one inlined HTML string, so every byte of a font it carries
is paid on each cold start. This keeps the faces the world draws text with down
to the characters it uses, as WOFF2, with the copyright and licence name
records left in the file.

Run after changing a font file or WORLD_FACES, then rebuild the bundle:

    pip install fonttools brotli
    python3 scripts/subset-world-fonts.py
    npm run world:build

The outputs in world/fonts/ are committed; CI does not run this script.
"""

from pathlib import Path

from fontTools import subset

MOBILE = Path(__file__).resolve().parent.parent
SOURCE = MOBILE / "assets" / "fonts"
OUT = MOBILE / "world" / "fonts"

# Faces the world draws text with. Keep in step with world/src/ui/fontFaces.ts.
WORLD_FACES = ["Fredoka-SemiBold", "Nunito-Bold"]

# Printable ASCII plus the punctuation the world's labels use:
# nbsp, degree, middle dot, multiply, en and em dash, curly quotes, ellipsis, minus.
UNICODES = (
    "U+0020-007E,U+00A0,U+00B0,U+00B7,U+00D7,"
    "U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+2212"
)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for face in WORLD_FACES:
        source = SOURCE / f"{face}.ttf"
        target = OUT / f"{face}.subset.woff2"
        subset.main(
            [
                str(source),
                f"--output-file={target}",
                f"--unicodes={UNICODES}",
                "--flavor=woff2",
                "--layout-features=kern",
                # Family, style and PostScript names, plus copyright (0) and licence (13, 14).
                "--name-IDs=0,1,2,3,4,6,13,14",
                "--no-hinting",
                "--desubroutinize",
            ]
        )
        print(f"{target.relative_to(MOBILE)}  {target.stat().st_size} bytes")


if __name__ == "__main__":
    main()
