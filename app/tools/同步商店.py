#!/usr/bin/env python3
"""从商店仓库生成初次离线浏览快照。牌组包与原始图片不随应用分发。"""
import argparse
import hashlib
import json
from pathlib import Path

app = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('store', type=Path, nargs='?', default=app.parents[1] / 'CatCard-Store')
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
source = args.store / 'catalog.json'
catalog = json.loads(source.read_text(encoding='utf8'))
if source.stat().st_size > 512 * 1024 or catalog.get('format') != 1:
    raise SystemExit('商店清单格式或大小异常')
for deck in catalog['decks']:
    pack = args.store / deck['pack']
    if (pack.stat().st_size != deck['size'] or hashlib.sha256(pack.read_bytes()).hexdigest() != deck['sha256']
            or not deck.get('thumbWebp')):
        raise SystemExit('检查商店清单或安装包 ' + deck['id'])
text = '// 由 tools/同步商店.py 从 CatCard-Store/catalog.json 生成。\nwindow.MoKa.shopSnapshot = '
text += json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + ';\n'
out = app / 'www/js/shop-snapshot.js'
if args.check:
    if out.read_text(encoding='utf8') != text:
        raise SystemExit('商店快照与仓库清单不一致')
else:
    out.write_text(text, encoding='utf8')
print('离线清单与安装包一致，共', len(catalog['decks']), '副牌组')
