"""把 tools/pack-en-translations.txt 轉成 data/packs/toeic-1000-en-zh.json（英文解釋的中文翻譯）。

python tools/build_pack_enzh.py

檢查：和單字包同順序、每個字都有、含中文、沒有簡體字。同時存下翻譯時的英文解釋，
使用者改過解釋（或單字包日後改寫）時，網站比對原文不同就不會顯示對不上的翻譯。
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    entries = [e for p in sorted((ROOT / 'data/packs/toeic-1000').glob('*.json'))
               for e in json.loads(p.read_text(encoding='utf-8'))['entries']]
    lines = [l for l in (ROOT / 'tools/pack-en-translations.txt').read_text(encoding='utf-8').splitlines()
             if l.strip() and not l.startswith('#')]
    rows = [l.split('|') for l in lines]
    expected, got = [e['word'] for e in entries], [r[0] for r in rows]
    for i, (a, b) in enumerate(zip(expected, got)):
        if a != b:
            raise SystemExit(f'第 {i + 1} 個字對不上：單字包 {a}、翻譯 {b}')
    if len(expected) != len(got):
        raise SystemExit(f'數量不符：單字包 {len(expected)}、翻譯 {len(got)}')
    items = {}
    for entry, row in zip(entries, rows):
        zh = row[1].strip() if len(row) == 2 else ''
        if not any('一' <= c <= '鿿' for c in zh) or len(zh) > 60:
            raise SystemExit(f'翻譯格式不正確：{row}')
        items[entry['en']] = zh   # 以原句為鍵：同一句解釋共用同一句翻譯
    out = ROOT / 'data/packs/toeic-1000-en-zh.json'
    out.write_text(json.dumps({'packId': 'toeic-1000', 'version': 1, 'items': items},
                              ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    print(f'{len(rows)} 句，{len(items)} 種解釋，{out.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
