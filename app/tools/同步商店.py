#!/usr/bin/env python3
"""从商店仓库生成初次离线浏览快照。牌组包与原始图片不随应用分发。"""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile


def same_faces(original, updated):
    """v1 按原始 WebP 查找缓存，只为牌面逐张相同的新版附加整包校验值。"""
    with zipfile.ZipFile(original) as before, zipfile.ZipFile(updated) as after:
        old = json.loads(before.read('manifest.json'))['deck']['cards']
        new = json.loads(after.read('manifest.json'))['deck']['cards']
        return len(old) == len(new) and all(
            b.get('imagePath', '').endswith('.webp') and
            before.read(a['imagePath']) == after.read(b['imagePath'])
            for a, b in zip(old, new)
        )


app = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('store', type=Path, nargs='?', default=app.parents[1] / 'CatCard-Store')
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
source = args.store / 'catalog.json'
catalog = json.loads(source.read_text(encoding='utf8'))
if source.stat().st_size > 512 * 1024 or catalog.get('format') != 1:
    raise SystemExit('商店清单格式或大小异常')
index_js = (app / 'www/js/originals-v1.js').read_text(encoding='utf8')
originals = json.loads(index_js.split('window.MoKa.originalsV1 = ', 1)[1].strip().rstrip(';'))
compatible = {}
for deck in catalog['decks']:
    pack = args.store / deck['pack']
    if (pack.stat().st_size != deck['size'] or hashlib.sha256(pack.read_bytes()).hexdigest() != deck['sha256']
            or not deck.get('thumbWebp')):
        raise SystemExit('检查商店清单或安装包 ' + deck['id'])
    base = originals['decks'].get(deck['id'])
    if base and deck['sha256'] != base['sha256']:
        original = args.store / 'packs' / deck['id'] / '1.2.0.zip'
        if hashlib.sha256(original.read_bytes()).hexdigest() != base['sha256']:
            raise SystemExit('光锥原图基准包与应用索引不一致 ' + deck['id'])
        if same_faces(original, pack):
            compatible[deck['id']] = deck['sha256']
text = '// 由 tools/同步商店.py 从 CatCard-Store/catalog.json 生成。\nwindow.MoKa.shopSnapshot = '
text += json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + ';\n'
text += 'window.MoKa.originalsV1Compatible = ' + json.dumps(compatible, separators=(',', ':')) + ';\n'
out = app / 'www/js/shop-snapshot.js'
if args.check:
    if out.read_text(encoding='utf8') != text:
        raise SystemExit('商店快照与仓库清单不一致')
else:
    out.write_text(text, encoding='utf8')
print('离线清单与安装包一致，共', len(catalog['decks']), '副牌组')
