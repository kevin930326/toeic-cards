"""從 ECDICT 原始 CSV 整理「點字時順便顯示句中片語」用的清單；不下載資料、不呼叫 AI。

python tools/build_phrases.py data/raw/ecdict.csv data/dict

ECDICT 把 to do、a good、the same 這類組合也收成片語，全部顯示會一直打擾閱讀，所以只留：
  - 2～5 個常用字組成，而且有中文
  - 動詞片語（carry out、take place）、介系詞片語（in advance）、
    「名詞／形容詞＋介系詞」（responsible for、demand for）
並排除 STOP 開頭／結尾的組合，以及 tools/phrase-exclude.txt 人工挑掉的項目。

輸出 phrases-v1.json：
  phrases：片語（換行分隔，前端建成 Set；中文仍用既有字典查，不重複存）
  forms：變化形 → 原形（carried → carry），只收片語裡出現的字，讓 carried out 也認得
"""
import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
csv.field_size_limit(10_000_000)
TOP = 5000               # 內容字的詞頻上限
PREP = set('in on at by for with to of from into out up down off over under about after before against through along across around away back behind beyond without within upon as ahead forward together apart aside between among towards toward onto'.split())
# 片語開頭：介系詞片語只收這些字開頭
PREP_START = set('in on at by for with to of from out up over under off as beyond within without behind ahead'.split())
# 後面不必有介系詞也算片語的常見動詞（take place、make sure）
LIGHT = set('take make get give have keep pay go come put set run do hold catch meet break lose save fall bring call draw play reach raise lead leave let place turn stand stay'.split())
START = set('a an the this that these those and or but if how what when where who why which there it he she they we you i my your his her our their its some any no not all both more most very too so be is am are was were been being can could will would shall should may might must do does did'.split())
END = set('a an the and or but that this these those it he she they we you i my your his her our their its is are was were be do if'.split())
WORD = re.compile(r"[a-z][a-z'-]*(?: [a-z][a-z'-]*){1,4}")


def rank(row):
    values = [int(row[k]) for k in ('frq', 'bnc') if row[k] and row[k] != '0']
    return min(values) if values else 10 ** 9


def main(source, destination):
    words, phrases = {}, {}
    with open(source, encoding='utf-8', newline='') as handle:
        for row in csv.DictReader(handle):
            w = row['word']
            if ' ' in w:
                if WORD.fullmatch(w) and re.search(r'[㐀-鿿]', re.sub(r'\[[^\]]*\]', '', row['translation'].split('[网络]')[0])):
                    phrases[w] = True
            elif w.isascii() and w == w.lower():
                exchange = dict(p.split(':', 1) for p in row['exchange'].split('/') if ':' in p)
                words[w] = (rank(row), row['pos'], row['translation'], exchange)

    def is_form(w):
        return words[w][3].get('0', w) != w if w in words else False

    def verb(w):
        return w in words and re.search(r'(^|\\n|\n)v[ti]?\.', words[w][2]) is not None

    excluded = {line.strip() for line in (ROOT / 'tools/phrase-exclude.txt').read_text(encoding='utf-8').splitlines()
                if line.strip() and not line.startswith('#')}
    kept = set()
    for p in phrases:
        t = p.split()
        if p in excluded or t[0] in START - {'do', 'be'} or t[-1] in END:
            continue
        if any(w != "one's" and words.get(w, (10 ** 9,))[0] > TOP for w in t):
            continue
        if t[0] == 'be':
            continue   # be responsible for → 句子裡的 responsible for 就認得
        if t[0] == 'to' or ' to be' in p:
            continue
        # 變化形開頭的重複項（used by、carried out）：原形有收就不留
        base = words[t[0]][3].get('0')
        if base and base != t[0] and ' '.join([base, *t[1:]]) in phrases:
            continue
        has_prep = any(w in PREP for w in t[1:])
        if t[0] in PREP_START:
            ok = len(t) >= 2 and not all(w in PREP for w in t)
        elif has_prep:
            ok = t[-1] in PREP or verb(t[0])
        else:
            ok = t[0] in LIGHT and len(t) <= 3
        if ok:
            kept.add(p)

    vocabulary = {w for p in kept for w in p.split()}
    forms = {}
    for base in sorted(vocabulary):
        if base not in words or base in PREP:
            continue
        for kind, form in words[base][3].items():
            if kind in 'pdi3' and form != base and form.isascii() and ' ' not in form:
                forms.setdefault(form, base)
    data = {'phrases': '\n'.join(sorted(kept)), 'forms': forms}
    body = json.dumps(data, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode('utf-8')
    (Path(destination) / 'phrases-v1.json').write_bytes(body)
    print(f'{len(kept)} 片語、{len(forms)} 變化形、{len(body) / 1024:.0f} KiB')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
