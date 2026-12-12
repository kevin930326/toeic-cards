# 中文字典資料

來源：[ECDICT](https://github.com/skywind3000/ECDICT)，[MIT 授權](https://github.com/skywind3000/ECDICT/blob/master/LICENSE)。授權文字見 [LICENSE-ECDICT.txt](LICENSE-ECDICT.txt)。中文用 OpenCC `s2twp` 轉成台灣繁體，保留至多四行釋義、每行五個意思，不收錄原始例句。

- `a.json`～`z.json`：原有 32,812 個常用字，合計約 2.75 MiB；常用／考試篩選規則見 `tools/build_dict.py`。
- `extended-v1/000.json`～`3ff.json`：672,241 筆字條，包含前述常用範圍、片語、專業詞及明確記錄的詞形；不是全部 CSV 列數。僅保留符合英文小寫、空格、撇號及連字號格式且有非空字義的字條，再補來源明確記錄的 541 個詞形。
- `extended-v1/meta.json`：來源 SHA-256、筆數、檔案大小、分片演算法。完整擴充資料約 40.1 MiB，最大分片約 46.6 KiB。

不需在使用者開網站時載入整本資料。先查專案勘誤與常用分檔，缺字才用 FNV-1a 32-bit 計算 `hash % 1024`，轉成三位十六進位檔名。對照規格見 `js/dictionary-data.js` 與單元測試。

## 重建

原始 CSV 不進版本控制。以下指令需既有 Python 與 OpenCC；不會自動下載資料或安裝套件：

```bash
python tools/build_dict.py data/raw/ecdict.csv data/dict
python tools/build_extended_dict.py data/raw/ecdict.csv data/dict/extended-v1
node --test tests/unit/dictionary-data.test.mjs
```

更新常用檔須同步調整 `js/pwa.js`／`sw.js` 的常用快取版本。擴充檔重產發布時應改用新的資料目錄版本，並更新查詢路徑及 Service Worker 的擴充快取名稱與保留清單。使用相同 CSV 和 OpenCC 設定可重建；產生器不含時間戳。

詞形只使用 ECDICT `exchange` 中的原形與型別，不以規則猜測去尾碼，也不做自動拼字修正。精確字條優先；收藏的單字不會被原形取代。

## 輸入候選索引

`suggestions-v1/index.json` 是約 99.4 KiB 的前綴路由，短開頭直接保存前八個候選；較大的開頭分割成 4,193 份葉片，每份最多 32 KiB。葉片只存預先排序的拼字，不複製中文釋義。字表合計約 10.3 MiB，瀏覽器按需取得，並非開站就下載。

```bash
python tools/build_suggestions.py data/raw/ecdict.csv data/dict
node --test tests/unit/dictionary-suggestions.test.mjs
```

來源仍是上方 ECDICT。排序先常用字、再取 frq／bnc 的較小有效排名，再按長度及拼字；無詞頻者排後。單字母另選常見入門候選，方便初學者辨認（a → apple 等），不是 AI 生成或拼字修正。精確拼字及最多三個收藏字由前端合併。

索引重產發布時應更換 `suggestions-v1` 目錄、前端路徑及 Service Worker 快取版本。候選葉片的離線快取最多 32 片；路由索引放在常用字典快取中，避免葉片淘汰後無法再定位已快取的其他開頭。

## 中文反查索引

`reverse-v1/000.json`～`1ff.json` 讓查單字可以輸入中文找英文。來源是 ECDICT 原始 CSV 的完整釋義（含 [網路] 釋義，排序較後），收錄常用字典的字、`data/packs/toeic-1000/` 的字，以及每個字都是核心字（牛津核心或柯林斯有星）的三字以內片語；中文同時用 OpenCC `s2twp` 與 `s2tw` 轉換，台灣用詞與一般繁體都查得到。另併入 `tools/reverse-extra.tsv` 的台灣常用說法（字典沒收的退房、外帶等）。

釋義拆成短中文詞（去詞性、括號、縮寫行與人名地名），中文詞裡每個字都登記一次，依碼位 % 512 分檔；每字保留排名前 400 個，冷僻字與片語每字最多 60 個（優先留中文詞短的）。合計約 14.5 MiB，最大分片約 92 KiB。`s2t.json` 是 2,635 個簡→繁字對照（約 16 KiB），讓簡體輸入也能查。前端查詢時只讀對照表與查詢中每個字的分片。

```bash
python tools/build_reverse_index.py data/raw/ecdict.csv data/dict
node --test tests/unit/dictionary-reverse.test.mjs
```

索引重產發布時應更換 `reverse-v1` 目錄、`js/dictionary-reverse.js` 路徑與 Service Worker 的 `toeic-reverse-v1` 快取名稱。

## 句中片語清單

`phrases-v1.json`（約 352 KiB）讓點字查詢認得句子裡的片語：`phrases` 是換行分隔的片語，`forms` 是變化形→原形。只存拼字，中文仍查 `extended-v1`。篩選規則見 `tools/build_phrases.py`，人工排除的項目在 `tools/phrase-exclude.txt`；另有自行撰寫的 `js/phrase-extra.js` 補充多益常用片語。

```bash
python tools/build_phrases.py data/raw/ecdict.csv data/dict
node --test tests/unit/phrases.test.mjs
```

清單重產發布時應更換檔名版本與 `js/phrases.js` 的路徑，否則已快取的裝置仍會用舊檔。
