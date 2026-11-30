#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""猫卡 · 归档体检 / 清理（记录管线的「收尾」那一步）

为什么要有它
------------
`存档/`、`文档/`、`临时/` 三处的索引是手写的表格。只要有人手动删/加目录而忘了改 README，
索引就开始指向不存在的条目、或者漏掉新条目 —— 下一个接手的人得逐个 `ls` 才知道真相。
2026-11-24 体检时：存档索引指向 5 个已删目录、漏了 6 个实际目录；`app/out/` 又长出 8 个 .idsig。

它只做三件**机械判得了**的事：

  ① 索引一致性 —— `存档/README.md`、`文档/README.md`、`临时/README.md` 表格第一列
     指向的条目是否存在（断链）／目录里有没有它没写的条目（漏项）；
  ② 陈旧归档 —— 按**名字里的日期**（没有就看 mtime）算年龄，超过窗口的列成候选；
     删除**默认不执行**，`--确认` 才真删，删之前把清单写进 `存档/清理记录-YYYYMMDD.md`；
  ③ 垃圾 —— `app/out/*.idsig`、`__pycache__`。

窗口（本机当前口径，2026-11-24 定）：存档 30 天 / 文档 30 天 / 临时 14 天。
「需人工确认」那一组（素材、方案、交付 zip、历史变更日志）不会被 `--确认` 直接删，
要 `--确认 --全部` —— 这些是回退基准或用户交付物，删了没有第二份。

用法
----
    python3 app/tools/查归档.py                 # 只看，不动手（退出码：有断链/漏项 → 1）
    python3 app/tools/查归档.py --确认           # 删「可清」+ 垃圾，写清理记录
    python3 app/tools/查归档.py --确认 --全部    # 连「需人工确认」一起删（慎用）
    python3 app/tools/查归档.py --天数 45        # 临时改窗口（三个目录统一）

它不替代 `存档/README.md` 里「删任何一项前先问用户」这条规矩 —— 跑 `--确认` 之前先把
清单贴给对方看一眼。
"""
import os
import re
import shutil
import sys
import time

BASE = os.path.dirname(os.path.abspath(__file__))      # app/tools
APP = os.path.dirname(BASE)                            # app
ROOT = os.path.dirname(APP)                            # 猫卡

DIRS = [
    ('存档', os.path.join(ROOT, '存档'), 'README.md', 30),
    ('文档', os.path.join(ROOT, '文档'), 'README.md', 30),
    ('临时', os.path.join(ROOT, '临时'), 'README.md', 14),
]

# 永不进候选（路径相对 ROOT）
KEEP = {
    '临时/deck-src',                          # 牌组原图素材库，29MB，删了没有第二份
    '文档/渲染首帧-排查思路与修法.md',           # 同类问题的长期参考
    '文档/文档-夹具用法.md',
    '文档/审计-UI一致性.md', '文档/审计-UI一致性-第二版.md',
    '文档/审计-牌堆栏.md', '文档/审计-编辑器.md',
    '文档/复检-改后.md', '文档/验收-改后数据.md',
    '文档/Codex-编辑器优化报告-20261119.md',
}
KEEP_PREFIX = ('存档/清理记录-',)       # 清理记录本身不能被下一次清理吃掉

# 命中这些特征 → 会删但只删「可清」中的安全项，素材/方案/交付包必须 --全部
MANUAL_HINT = re.compile(r'牌组|方案|素材|设计|源|备份|交付|\.zip$|变更日志')

GARBAGE = [
    (os.path.join(ROOT, 'app', 'out'), r'\.idsig$', '验签残留（APK 不在就没用）'),
]
CACHE_DIR = '__pycache__'


def ref_keep(rel):
    return any(rel.startswith(k) for k in KEEP_PREFIX)


def size_of(p):
    if os.path.isfile(p):
        try:
            return os.path.getsize(p)
        except OSError:
            return 0
    total = 0
    for dp, dns, fns in os.walk(p):
        for f in fns:
            try:
                total += os.path.getsize(os.path.join(dp, f))
            except OSError:
                pass
    return total


def fmt(n):
    for unit in ('B', 'K', 'M', 'G'):
        if n < 1024 or unit == 'G':
            return ('%.1f %s' % (n, unit)).replace('.0 ', ' ')
        n /= 1024.0


def date_of(p):
    """名字里的 YYYYMMDD 优先；没有就退回 mtime。"""
    m = re.search(r'(20\d{2})(\d{2})(\d{2})', os.path.basename(p))
    if m:
        try:
            return time.mktime((int(m.group(1)), int(m.group(2)), int(m.group(3)), 0, 0, 0, 0, 0, -1))
        except (ValueError, OverflowError):
            pass
    return os.path.getmtime(p)


def age_days(p):
    return max(0, int((time.time() - date_of(p)) / 86400))


def refs_of(readme):
    """README 表格第一列里 `xxx` 形式的条目名（支持 `a` + `b` 一格两项）。"""
    out = []
    try:
        text = open(readme, encoding='utf-8').read()
    except OSError:
        return out
    for line in text.split('\n'):
        if not line.startswith('|'):
            continue
        first = line.strip().strip('|').split('|')[0]
        for m in re.findall(r'`([^`]+)`', first):
            out.append(m.strip().rstrip('/'))
    return out


def scan_dir(label, path, readme, days, out):
    if not os.path.isdir(path):
        return
    entries = [n for n in sorted(os.listdir(path)) if n != readme]
    refs = refs_of(os.path.join(path, readme))

    # ① 断链 / 漏项
    for r in refs:
        if not r or '*' in r or 'YYYY' in r or r.startswith('../'):
            continue
        if not os.path.exists(os.path.join(path, r)):
            out['broken'].append((label, r))
    ref_text = '\n'.join(refs)
    for n in entries:
        if n == 'README.md' or n.startswith('清理记录-'):
            continue
        key = n[:-3] if n.endswith('.md') else n
        if key not in ref_text:
            out['missing'].append((label, n))

    # ② 陈旧候选
    for n in entries:
        p = os.path.join(path, n)
        rel = os.path.relpath(p, ROOT).replace(os.sep, '/')
        if rel in KEEP or ref_keep(rel) or n in ('README.md', '.nomedia'):
            continue
        a = age_days(p)
        if a < days:          # 满窗口就算（10-25 在 11-24 正好 30 天）
            continue
        item = (rel, n, a, size_of(p))
        out['manual' if MANUAL_HINT.search(n) else 'stale'].append(item)


def find_garbage(out):
    for d, pat, why in GARBAGE:
        if not os.path.isdir(d):
            continue
        for n in sorted(os.listdir(d)):
            if re.search(pat, n):
                p = os.path.join(d, n)
                out['trash'].append((os.path.relpath(p, ROOT).replace(os.sep, '/'), n, 0, size_of(p), why))
    for dp, dns, fns in os.walk(ROOT):
        if CACHE_DIR in dns:
            p = os.path.join(dp, CACHE_DIR)
            dns.remove(CACHE_DIR)
            if p.startswith(os.path.join(ROOT, 'app') + os.sep):
                out['trash'].append((os.path.relpath(p, ROOT).replace(os.sep, '/'), CACHE_DIR, 0,
                                     size_of(p), 'Python 缓存'))


def show(items, title, cap=None):
    if not items:
        return
    total = sum(i[3] for i in items)
    print('\n%s（%d 项，%s）' % (title, len(items), fmt(total)))
    for it in items[:cap or len(items)]:
        rel, name, a, sz = it[0], it[1], it[2], it[3]
        tail = it[4] if len(it) > 4 else ('%d 天' % a if a else '')
        print('  · %-58s %8s  %s' % (rel[:58], fmt(sz), tail))
    if cap and len(items) > cap:
        print('  …还有 %d 项' % (len(items) - cap))


def main(argv):
    days = None
    confirm = '--确认' in argv
    everything = '--全部' in argv
    if '--天数' in argv:
        try:
            days = int(argv[argv.index('--天数') + 1])
        except (IndexError, ValueError):
            print('✗ --天数 后面要跟一个整数')
            return 2

    out = {'broken': [], 'missing': [], 'stale': [], 'manual': [], 'trash': []}
    for label, path, readme, d in DIRS:
        scan_dir(label, path, readme, days or d, out)
    find_garbage(out)

    print('猫卡 · 归档体检（%s）' % time.strftime('%Y-%m-%d'))
    print('  窗口：存档/文档 30 天，临时 14 天%s' % ('（本次统一 %d 天）' % days if days else ''))

    # 索引
    if out['broken']:
        print('\n✘ 索引断链（README 指向已不存在的条目，%d 条）' % len(out['broken']))
        for label, r in out['broken'][:40]:
            print('  · %s/README.md → %s' % (label, r))
    if out['missing']:
        print('\n⚠ 索引漏项（目录里有、README 没写，%d 条）' % len(out['missing']))
        for label, n in out['missing'][:40]:
            print('  · %s/%s' % (label, n))

    show(out['stale'], '🗑 可清（超窗口，--确认 直接删）')
    show(out['manual'], '🧹 需人工确认（素材/方案/交付包/历史日志，--确认 --全部 才删）')
    show(out['trash'], '♻ 垃圾（--确认 直接删）')

    recover = sum(i[3] for i in out['stale'] + out['trash'])
    hard = sum(i[3] for i in out['manual'])
    print('\n可回收：%s（可清）＋ %s（需确认）＝ %s' % (fmt(recover), fmt(hard), fmt(recover + hard)))

    bad = len(out['broken']) + len(out['missing'])
    if not bad:
        print('✔ 索引一致（断链 0 / 漏项 0）')
    if not confirm:
        print('\n只看不动。加 --确认 删「可清」+「垃圾」；加 --全部 连「需确认」一起删。')
        return 1 if bad else 0

    victims = out['stale'] + out['trash'] + (out['manual'] if everything else [])
    if not victims:
        print('\n没有要删的。')
        return 1 if bad else 0

    log = []
    for it in victims:
        p = os.path.join(ROOT, it[0])
        real = os.path.realpath(p)
        if not real.startswith(os.path.realpath(ROOT) + os.sep):
            print('✗ 跳过（不在工作区内）：%s' % it[0])
            continue
        sz = size_of(p)
        try:
            if os.path.isdir(p):
                shutil.rmtree(p)
            else:
                os.remove(p)
            log.append('%-60s %8s' % (it[0], fmt(sz)))
            print('  已删 %-58s %8s' % (it[0][:58], fmt(sz)))
        except OSError as e:
            print('  ✗ 删不掉 %s：%s' % (it[0], e))

    if log:
        rec = os.path.join(ROOT, '存档', '清理记录-%s.md' % time.strftime('%Y%m%d'))
        fresh = (not os.path.exists(rec)) or os.path.getsize(rec) == 0
        with open(rec, 'a', encoding='utf-8') as f:
            if fresh:
                f.write('# 归档清理记录 · %s\n\n> 由 `app/tools/查归档.py --确认` 生成；'
                        '要回退只能靠这里列的名字（内容已删）。\n\n' % time.strftime('%Y-%m-%d %H:%M'))
            f.write('\n## %s\n\n```\n%s\n```\n' % (time.strftime('%H:%M'), '\n'.join(log)))
        print('\n清理记录：存档/清理记录-%s.md' % time.strftime('%Y%m%d'))
        print('⚠ 删掉的条目还留在 存档/ 文档/ 临时/ 三份 README 的表格里，记得同步删行，再跑一次本件。')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
