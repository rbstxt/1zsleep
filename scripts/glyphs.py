"""画像に使う文字の輪郭を src/glyphs.json に書き出す。

python3 scripts/glyphs.py <Geist[wght].ttf> <GeistMono[wght].ttf> <NotoSansJP[wght].ttf>

src/copy.json の手法名やページ名か、下の JA に文字を足したら実行し直す。要 fonttools。
フォントはどれも SIL Open Font License 1.1。
"""

import json
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).parent.parent
copy = json.loads((ROOT / "src/copy.json").read_text())
JA = "日月火水木金土睡眠の長さ時間帯別曜記録一覧アクトグラム周期各手法予想ずれ推定平均毎遅く早なるまで次カレンダーデタこサイについて消灯点分ドキュメント" + "".join(
    [m[0] for m in copy["methods"].values()] + [p.get("title", "") for p in copy["pages"].values()]
)
ASCII = "".join(map(chr, range(0x21, 0x7F))) + "–−"


def outlines(path, weight, chars):
    font = instantiateVariableFont(TTFont(path), {"wght": weight})
    scale = 1000 / font["head"].unitsPerEm
    cmap, glyphs = font.getBestCmap(), font.getGlyphSet()
    out = {}
    for c in sorted(set(chars)):
        if ord(c) not in cmap:
            continue
        glyph = glyphs[cmap[ord(c)]]
        pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 0)))
        out[c] = [round(glyph.width * scale), pen.getCommands()]
    return out


geist, mono, noto = sys.argv[1:]
ja = {c for c in JA if ord(c) > 0x2FFF}
data = {
    "text": outlines(geist, 450, ASCII) | outlines(noto, 450, ja),
    "bold": outlines(geist, 500, ASCII) | outlines(noto, 500, ja),
    "mono": outlines(mono, 400, ASCII),
}
(ROOT / "src/glyphs.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
