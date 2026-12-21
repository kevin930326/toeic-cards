# 測試

用 [Playwright](https://playwright.dev/python/) 開瀏覽器，實際操作網站來測試（端對端測試）。

外部服務都換成**假的回應**，所以測試不需要網路，也不需要 API 金鑰：

- Gemini API：模擬正常回應、429 速率限制、錯誤金鑰、回應被截斷、漏掉單字
- Free Dictionary API：模擬正常回應、查無此字、伺服器掛掉（522）
- 語音播放：攔截 `speechSynthesis.speak`，記錄唸了什麼字、用什麼口音

既有功能測試透過 `onboarding_helpers.existing_user()` 在測試瀏覽器建立「已略過教學」狀態，避免首次歡迎視窗攔住原測試；這是測試初始資料，不是產品開關。真正空白／舊資料的新手體驗由 `test_onboarding.py` 獨立驗證。`test_word_packs.py` 另檢查教學在真正離線重新整理後仍能操作。

## 執行

```bash
pip install playwright
playwright install chromium

# 在專案根目錄開一個本機伺服器（另一個終端機）
# 一定要加 --protocol HTTP/1.1：預設的 HTTP/1.0 每個檔案開一條新連線，連跑多組測試會用完
# Windows 的暫時連接埠，隨機出現空白頁（ERR_ADDRESS_IN_USE）。
python -m http.server 8123 --bind 127.0.0.1 --protocol HTTP/1.1

# 執行測試
node --test "tests/unit/*.test.mjs"   # 單元測試（純函式，不需要瀏覽器和伺服器）
python tests/test_step1.py
python tests/test_step2.py
python tests/test_step3.py
python tests/test_step4.py
python tests/test_step5.py
python tests/test_step6.py
python tests/test_step7.py
python tests/test_step8.py
python tests/test_pronunciation.py
python tests/test_daily_goal.py
python tests/test_step9.py   # 可加 LAN_URL=http://你的區網IP:8000/ 測試非 HTTPS 的情況
python tests/test_ai_speed.py
python tests/test_step11.py   # 需要先啟動 Firebase 模擬器（見檔案開頭說明，需要 Java）
python tests/test_word_sets.py # 自訂單字集（不需要 Firebase）
python tests/test_word_packs.py # 內建多益單字包（不需要 Firebase）
python tests/test_library_ui.py # 全站查字與單字庫 B 方案介面（不需要 Firebase）
python tests/test_explore.py    # 單字探索、直接閱讀與複習分工（不需要 Firebase）
python tests/test_inline_lookup.py # 解釋與例句點字查詢、收藏及複習狀態保護
python tests/test_phrase_lookup.py # 點字時列出句中片語、變化形、收藏與離線
python tests/test_library_interactions.py # 1000字互動、星星局部更新與編輯模式
python tests/test_free_cards.py # 複習選單、自由翻卡與排程／紀錄隔離
python tests/test_answer_help.py # 答案說明：選項中文、翻譯、點字，作答前不開放
python tests/test_hard_words.py # 常忘的字：挑字、閱讀、針對測驗、離開條件
python tests/test_review_order.py # 今日複習順序隨機、不熟的卡不會照固定順序循環
python tests/test_tour_overlap.py # 額外視窗暫停／恢復，手機空白複習不重疊
python tests/test_tour_keyboard.py # 手機導覽焦點、鍵盤可見區域模擬、捲動定位與按鈕可見性
python tests/test_bulk_delete.py # 單筆／批次刪除視窗、跨頁全選、同步刪除紀錄與取消
python tests/test_onboarding.py # 真正首次體驗、舊資料提示、跨頁導覽、原生視窗、重看及資料保護
python tests/test_swipe_isolation.py # 滑卡邊緣保留、觸控中斷、捲動與評分隔離
python tests/test_card_lookup_mode.py # 手機翻面／點字模式、換卡重設、資料保護與離線
python tests/test_batch_add_responsiveness.py # 1000張既有卡下建立新集再批次新增100字
python tests/test_unknown_words.py # 未收錄字原樣收藏、手動字義與查詢草稿保留
python tests/test_nav_alignment.py # 複習文字與其他導覽在各寬度及徽章位數下對齊
python tests/test_security.py   # 資安：CSP 沒有誤擋、注入的程式不會執行（不需要 Firebase）
python tests/test_forms_quiz.py # 詞性變化題：內建題庫、Gemini 補充、錯題本（不需要 Firebase）
python tests/test_reading.py    # 多益短文閱讀：AI 產生短文、點字查詢、作答與翻譯（不需要 Firebase）
python tests/test_exam_plan.py  # 考試倒數＋讀書計畫（不需要 Firebase）
python tests/test_multi_tab.py # 兩個分頁同時使用，新增／修改／刪除都不互蓋
python tests/test_sync_same_word.py # 兩台各自加入同一個字、改拼字（需要 Firebase 模擬器）
python tests/test_review_followups.py # AI 逐字成敗、停用題、滑卡途中更新、損壞字卡、離線後重連
python tests/test_storage_capacity.py # 大量字卡自動壓縮、重新整理／多分頁／訪客資料、半份資料救回
python tests/test_review_regressions.py
python tests/test_performance.py # 效能：單字探索分批畫、id 對照表、延後存檔、3,000 張字卡的速度上限
```

改完 JS 之後，可以先用 Node 檢查所有檔案的語法（很快，能抓到打錯字造成整個網站打不開的問題）：

```bash
for f in js/*.js js/views/*.js sw.js; do node --check "$f" || echo "語法錯誤：$f"; done
```

可以用環境變數 `BASE_URL` 指定網址。測試截圖會存在 `tests/screenshots/`，這個資料夾不會上傳到 git。

要放進開發紀錄的截圖用 `shots.doc_shot('檔名.png')` 取得路徑：平常跑測試存在 `tests/screenshots/`，**不會蓋掉 `docs/images/` 裡的圖**；真的要更新開發紀錄的截圖時，加上 `UPDATE_DOC_IMAGES=1` 再跑那個測試（例如 `UPDATE_DOC_IMAGES=1 python tests/test_nav_alignment.py`），檢查畫面後再 commit。

`test_word_packs.py` 的離線檢查會等待包含版本參數的 JS 檔完成快取，並在真正離線重新整理後驗證逐字查詢視窗仍可開啟。

`test_step7.py` 另外驗證「學習中」排除新字與熟悉中字、「長期熟記」的 21 天說明、期間切換不影響目前熟練度，以及 320／375px 版面。

`test_free_cards.py` 另量測 1280／768／375／320px 的中英切換高度及張數垂直對齊，避免段落 margin 再次撐高按鈕。

`test_library_interactions.py` 也涵蓋批次勾選框預設隱藏、三步驟工具、全選目前搜尋結果、取消選取、結束模式後清空選取、整理與編輯模式互斥，以及 320／375px 批次工具排版；分類實際加入／移出由 `test_word_sets.py` 與 `test_library_ui.py` 回歸。

| 檔案 | 測試內容 |
|---|---|
| `test_unknown_words.py` | discussed 保留變化形建卡、手動字義標示user來源、英文查詢成功／失敗後草稿保留、HTML安全顯示、原拼字空白建卡提醒、重整後內容保留且不覆寫舊卡 |
| `test_batch_add_responsiveness.py` | 1000 張既有卡＋建立新單字集＋真實貼上100字；記錄畫面間隔、限制全量存檔／清單重建次數，確認可關閉視窗、分類與原有SRS保留；不用固定毫秒門檻 |
| `test_card_lookup_mode.py` | 手機今日複習與自由翻卡預設點英文翻面、開啟後顯示背面且空白不翻面、例句發音、點字收藏保留模式／原卡／SRS／紀錄、換卡／切語言／重整重設、320／375px及深色、桌機與探索仍直接點字、真正離線重整後切換與查已快取中文 |
| `test_swipe_isolation.py` | 左右邊緣起點不拖卡、卡片內水平觸控取消預設動作、真正垂直捲動、第二指／touchCancel／視窗失焦歸位、飛出途中切頁不評分、點字與發音及320／375／390px；不模擬 iPhone 系統導覽動畫，Safari／主畫面 App 仍需真機驗證 |
| `test_tour_overlap.py` | 桌機／393／320px 管理視窗正常建立分類、暫停時不能跳步、關閉後同一步恢復、額外點字查詢視窗、空白複習翻面／評分說明及上下排列、實際模式切換 |
| `test_tour_keyboard.py` | 393／320px 開新增與查字不聚焦、批次 toggle 不叫鍵盤、手動輸入候選與文字保留、VisualViewport resize／scroll／scrollend 模擬、固定層原點校正、範圍裁切、狹小畫面操作按鈕固定、結束解除監聽、一般新增仍聚焦；不代表 iPhone 真機測試 |
| `test_bulk_delete.py` | 取消／Escape／預設焦點、跨頁刪除、搜尋全選、數量與八字預覽、一次通知與同步刪除紀錄、其他字卡與分類保留、重整持久化、新增期間選取快照、切頁取消、儲存失敗、320／375px與深色 |
| `test_onboarding.py` | 歡迎視窗、略過／Escape／完成後不再提示、舊字卡或僅紀錄的提示列、真實跨頁與新增／批次／單字包分頁、七個獨立主題、正式新增保存與評分、單純看導覽不改資料或呼叫API、查字候選焦點、設定重看、直接連結與不疊窗、儲存被封鎖、320／375px／深色畫面及減少動態效果 |
| `unit/onboarding-state.test.mjs` | 空白／舊資料分流、三種教學狀態、清空學習資料後仍不重複提示、錯誤格式紀錄 |
| `test_free_cards.py` | 複習選單開關／Escape／外側關閉／焦點與按鍵隔離、完成畫面入口、未到期字卡全覽、翻面、換字、隨機、中英切換、單字集與空範圍、不熟篩選、點字與發音、真實觸控滑動、SRS／紀錄不變及320／375px；離線1000字由 `test_word_packs.py` 覆蓋 |
| `test_lookup_suggestions.py` | a／ac 候選、觸控與滑鼠、鍵盤與 Escape、輸入法組字、回應競態、收藏標記、直接查原拼字、離線重整／重試、候選快取32片上限與窄螢幕；不呼叫外部 API |
| `test_reverse_lookup.py` | 手機／桌機：中文輸入出現英文候選、按查詢列出清單、鍵盤選字、自己字卡優先、簡體與口語說法、部分符合、沒金鑰只提示、有金鑰按鈕才呼叫 AI（假回應）、開站不下載索引 |
| `unit/dictionary-reverse.test.mjs` | 比對等級、去重、收藏優先、分片合併與失敗；實際索引的常見多益中文反查 |
| `test_alt_meanings.py` | 手機／桌機：單字包字卡背面「也譯作」、一鍵加上我背的譯法（不翻面、存成使用者修改）、單字探索顯示、AI 生成附其他譯法（假回應） |
| `unit/meaning-compare.test.mjs` | 拆詞與相似規則、也譯作合併與寫回；整理表的字都在單字包裡且不和主要意思重複 |
| `unit/dictionary-suggestions.test.mjs` | 完整字表與前綴路由、葉片32KiB上限、候選排序／去重／收藏合併、同片請求合併、失敗重試、無效輸入、物件原型與重音字 |
| `test_dictionary_scale.py` | 擴充字與明確詞形、原拼字收藏、同片請求合併、真正離線重整、連線恢復重試、載入 130 片後只保留 128 片且保留常用字典 |
| `unit/dictionary-data.test.mjs` | 全部 672,241 筆分片雜湊與字義核對、詞形優先及錯字不更正、LRU 淘汰／合併請求／失敗重試 |
| `test_library_paging.py` | 3,000 字與 CPU 4 倍慢速模擬、DOM 上限、跨頁勾選、完整結果全選分類、頁外搜尋、局部更新焦點、最後頁刪除及窄螢幕；時間只記錄 |
| `test_library_interactions.py` | 1000 字分頁進頁／星星處理時間、保留原列節點與焦點、本機儲存及 SRS、編輯／刪除預設隱藏、開啟及完成編輯、切頁恢復關閉、搜尋完整範圍與手機排版；時間只記錄，不用固定門檻判定 |
| `test_inline_lookup.py` | 解釋／例句點字查中文、桌面／手機／鍵盤、收藏到指定集、去重、關閉後焦點與原卡翻面／剩餘張數／SRS／每日紀錄保留、探索選字保留、HTML 安全顯示、不呼叫外部 API |
| `unit/word-tokens.test.mjs` | 保留原句標點與空白、重音拼字、大小寫、連字號與撇號、非英文文字及不猜測變化形 |
| `test_library_ui.py` | 六個頁面的全站查字、Ctrl／⌘ K 入口、Escape 關閉、免費英文與失敗重試、收藏／去重、獨立新增／批次／單字包／分類視窗、清單篩選、批次整理、複習／測驗不誤觸、320／375／768px 與深色畫面、不呼叫 Gemini |
| `test_explore.py` | 探索清單與直接雙語閱讀、搜尋／分類／不熟篩選、選字保留、發音／編輯、空結果、背景刪除、鍵盤與查字視窗、SRS／每日紀錄不變、今日複習翻面與評分、320／375／768px；另量測詞性與解釋在桌面及手機的相對位置 |
| `unit/explore.test.mjs` | 搜尋正規化與 Unicode、組合篩選、順序與進度不變、選字失效與空範圍、前後循環 |
| `test_step1.py` | 新增、刪除、編輯、搜尋、探索直接雙語閱讀、標記不熟、重新整理後資料保留、深色模式、手機複習翻面 |
| `test_step2.py` | 本機字典查詢（繁體）、Free Dictionary 依詞性挑解釋、發音與口音設定、手動修改不被覆蓋、API 掛掉後自動重試 |
| `test_step3.py` | 拆字規則（逗號、換行、空白、中文、編號、片語）、預覽、去重、100 個字的效能、進度條 |
| `test_step4.py` | 金鑰檢查、模型清單、每批 20 個字、429 重試、截斷時拆半重送、額度用完、停止、失敗重試、手動修改不被覆蓋、金鑰不放在網址裡、字典與 AI 寫入的競態 |
| `test_step5.py` | 複習排序、按鈕／鍵盤／滑鼠／觸控評分、拖不夠會彈回、上下滑不評分、復原、自動取消不熟、每日新字上限、滑完立刻點擊 |
| `test_step6.py` | 四種測驗模式、答錯標記不熟並加入錯題本、Part 5 出題（錯誤選項來自字卡、壞題目被丟掉、題目快取、出新題目、金鑰錯誤）、錯題本重做與清除、手機版面 |
| `test_step7.py` | 統計數字（連續天數、期間加總、正確率、熟練度）、圖表規格（柱寬、空隙、標示、圖例）、提示框（滑鼠與鍵盤）、表格、期間切換、即時更新、深色配色、手機版面 |
| `test_step8.py` | 匯出（檔案格式、不含金鑰）、在全新瀏覽器還原、合併（保留較新的修改、重複合併結果不變）、取消、壞檔案、HTML 注入 |
| `test_pronunciation.py` | 四種口音與多益混合（假語音清單，模擬沒有加拿大口音）、例句與搭配詞發音、聽力題口音、Part 5 朗讀整句 |
| `test_daily_goal.py` | 每日目標設定、進度徽章、達標慶祝（只一次）、測驗也算進度、改目標不影響過去、完成畫面提示 |
| `test_step9.py` | manifest 與圖示、Service Worker 快取、離線字典、真正離線時重新整理／複習／測驗／查字典、AI 生成暫停與恢復、安裝按鈕、App 模式、iPhone 教學、非 HTTPS 提示 |
| `test_ai_speed.py` | 思考設定（2.5 用 budget 0、3 以後 minimal → low → 不帶）、不支援時自動換並記住、第一批 5 個字、失敗時用字典補、測試 AI 按鈕、請求耗時顯示 |
| `test_step11.py` | 跨裝置同步（Firebase 模擬器）：Google 與 Email 連結登入、多台裝置雙向同步、每日紀錄加總、刪除、設定、錯題本、自動同步、離線補傳、安全規則、iPhone 貼上連結、登出 |
| `test_security.py` | 資安：CSP 存在且不允許內嵌程式、正常使用（各頁、Gemini、Firebase SDK、Google 登入腳本與 iframe、Service Worker）沒有違規、注入的 onerror／外部腳本不會執行且資料送不出去 |
| `test_forms_quiz.py` | 詞性變化題：單字包的字不用金鑰就能考（題目來自內建題庫）、A–D 作答與翻譯解析、錯題本與不熟標記、自己的字沒有金鑰時停用、有金鑰時 Gemini 出題並存起來重用、混進別的字的 AI 題目被丟掉、手機版面 |
| `test_reading.py` | 多益短文閱讀：沒有金鑰時說明、一次請求產生短文且不熟的字優先、自己的字標記、點字查詢、作答解析與每日紀錄、答完才顯示翻譯、重新整理保留、不完整的回應不存、HTML 只當文字、刪除、手機版面 |
| `test_exam_plan.py` | 考試倒數：沒設定時的入口、設定日期、建議每天新字數（保留複習週／14 天以內）、跟不上時提醒與一鍵套用、設定頁顯示自訂數字、今日複習倒數、日期已過、清除、手機版面 |
| `test_review_regressions.py` | 題庫慢速回應不覆蓋已離開的頁面、503時重用已存題、有金鑰／出新題也不額外呼叫AI、真正離線重整、題庫恢復重試、取消與無已存題提示 |
| `test_performance.py` | 效能：單字探索一次畫 100 個、捲到底或 Tab 到「顯示更多」再畫並保留焦點、改搜尋回到前 100 個；id 對照表在刪除／新增／整批取代後正確；存檔延後合併、關閉頁面前存完、失敗會提示；3,000 張字卡的速度上限 |
| `test_word_sets.py` | 自訂單字集：建立／改名／刪除、同字多集、批次加入／移出、既有單字歸類、限定複習／測驗／自由瀏覽、共用進度、備份版本相容、改拼字、HTML 注入、手機深色與離線操作 |
| `test_word_packs.py` | 單字包：按需載入、主檔及內容檔失敗重試、十組與全部加入、預覽與去重、同名／現有集、舊卡補空白且保留自訂內容與進度、特殊拼字、完整內容不呼叫 Gemini（含重連、生成缺項及批次重試）、備份、直接展開連結、手機深色與真正離線重新整理後加入全部 1,000 張完整字卡 |
| `unit/word-packs.test.mjs` | 單字包資料：1,000 字唯一性與來源修正、十組順序、預製內容完整性與錯誤格式拒絕、預覽計數、本機中文覆蓋、重音正規化、來源／內容版本／不自動生成標記的備份與同步、補空白保護手動欄位 |
| `unit/word-sets.test.mjs` | 單字集純邏輯：範圍篩選、個別成員的時間合併、移出與刪除紀錄、同時修改的結果一致、格式清理、備份往返與合併 |
| `unit/srs.test.mjs` | 間隔重複演算法：間隔計算、答錯重設、ease 下限、早上 4 點換日、複習清單排序 |
| `unit/parse.test.mjs` | 批次輸入解析：分隔符號、中文與編號、片語、去重 |
| `unit/stats.test.mjs` | 統計計算：連續天數（跨日、跨月、早上 4 點換日）、加總與正確率、熟練度邊界、未來到期、座標刻度 |
| `unit/backup.test.mjs` | 備份：匯出再匯入、不含金鑰、拒絕錯誤檔案、欄位清理、合併規則、重複合併不變、錯題 id 對應 |
| `unit/sync.test.mjs` | 同步合併規則：新增／更新／刪除與刪除後修改、重複套用不變、只傳變更、每日紀錄加總、同步設定的範圍、錯題 id 對應 |
| `unit/quiz.test.mjs` | 出題邏輯：錯誤選項（不含答案、不重複、同詞性優先）、遮住答案字、不熟優先、Part 5 題目驗證 |

`capture_screenshots.py` 用來產生 `docs/images/` 裡早期開發紀錄用的截圖；README 的展示圖改用 `capture_readme.py`（內建單字包的真實內容、統一尺寸），截完再執行 `python tools/make_readme_images.py` 合成手機圖。

只要更新實際導覽、批次整理／刪除與手機輸入的展示圖，可執行 `python tests/capture_readme.py --updates-only`，再執行合成腳本；會保留其他展示圖。手機圖使用觸控模式，輸入狀態圖不包含 iOS 系統鍵盤。

`test_step11.py` 也會驗證單字集的 Firestore 交易合併：兩台裝置同時建立、改名與成員修改互不覆蓋、離線裝置不復活已刪分類，以及其他帳號無法讀取分類。Firebase SDK 和字型快取測試需要連線取得公開檔案；帳號與資料僅寫入 `demo-toeic` 本機模擬器。

`test_deployed.py` 是部署後的冒煙測試，直接測真正的 GitHub Pages 網址（子路徑、HTTPS、Service Worker、離線）：

```bash
python tests/test_deployed.py
```

## 資料可靠性與持續整合

`python tools/run_checks.py` 執行全部 JS 語法、全部單元測試及完整發布清單檢查。修改網站資源後先執行 `python tools/release_manifest.py`；純靜態網站無執行時建置。

官方模擬器已啟動且 8123 未被占用時，`python tools/run_browser_checks.py` 自行管理 HTTP 伺服器並依序執行回歸；可加測試短名稱選跑，例如 `python tools/run_browser_checks.py account_isolation backup_sync`。GitHub Actions 用固定工具版本與 demo-toeic emulators:exec，禁止正式資料。

新增涵蓋帳號／訪客／晚回應與跨分頁、v3 備份＋同步去重及取代、欄位與快照衝突、配額恢復、題目審核與封存、設定與焦點、完整發布更新及產品說明。逐項結果及限制見 [改善報告](../docs/improvement-review.md)。

`python tests/capture_readme.py --reliability-only` 拍攝設定與題庫狀態新展示圖，再執行合成腳本；其餘展示圖保留。
