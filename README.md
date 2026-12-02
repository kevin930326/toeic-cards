# 多益字卡 TOEIC Cards

只要輸入英文單字，中文、英文解釋、例句和搭配詞都會自動準備好，再用間隔重複和多益題型把它記住。

**線上使用：<https://kevin930326.github.io/toeic-cards/>**　（手機可加入主畫面當 App 用，離線也能複習）

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme/review.png" alt="今日複習：字卡背面有中文、例句與搭配詞"></td>
    <td width="50%"><img src="docs/images/readme/explore.png" alt="單字探索：左側清單，右側直接閱讀完整內容"></td>
  </tr>
  <tr>
    <td align="center"><sub>今日複習</sub></td>
    <td align="center"><sub>單字探索</sub></td>
  </tr>
</table>

## 為什麼做這個

準備多益時，最花時間的其實是整理單字：查中文、找例句、確認多益考的是哪個意思。這個網站把整理交給字典和 AI，我只要貼上不會的字，剩下的時間拿來背和練題。

## 主要功能

- **自動產生字卡**：內建繁體中文字典直接給中文與音標；填入自己的 Gemini 金鑰後，AI 會補上多益情境的英文解釋、例句、搭配詞與詞性變化。內容都能手動修改。
- **內建多益 1000 單字包**：每個字都已附中文、英文解釋與雙語例句，不需要金鑰就能開始。
- **三種學習方式**：今日複習（間隔重複，手機可左右滑卡）、自由翻卡、單字探索。
- **全站查單字**：任何頁面按 Ctrl／⌘ K 就能查，也能輸入中文找英文；解釋和例句裡的字點一下就查。
- **多益題型測驗**：看中文選英文、聽力、Part 5 句子填空、詞性變化、Part 6／7 短文閱讀；答錯的字自動進錯題本。
- **學習追蹤**：每日目標與連續打卡、學習統計、考試倒數與每日新字建議。
- **自訂單字集**：自己分類（例如「財務」「第 3 回模考」），可單獨或多集一起練習。
- **跨裝置同步與離線**：用 Google 或 Email 登入就會同步；可安裝成 PWA 離線使用，也能匯出 JSON 備份。

<p align="center">
  <img src="docs/images/readme/phones.png" alt="手機畫面：滑卡複習、單字探索、深色模式的學習統計" width="100%">
</p>
<p align="center"><sub>手機：滑卡複習／單字探索／學習統計（深色模式）</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/readme/lookup.png" alt="點英文解釋裡的字直接查詢並收藏"></td>
    <td width="50%"><img src="docs/images/readme/forms.png" alt="詞性變化題"></td>
  </tr>
  <tr>
    <td align="center"><sub>點字查詢，不離開目前頁面</sub></td>
    <td align="center"><sub>詞性變化題（Part 5）</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/readme/reading.png" alt="AI 用自己的單字寫的多益短文"></td>
    <td width="50%"><img src="docs/images/readme/stats.png" alt="學習統計與考試倒數"></td>
  </tr>
  <tr>
    <td align="center"><sub>用自己的單字生成短文閱讀</sub></td>
    <td align="center"><sub>考試倒數與學習統計</sub></td>
  </tr>
</table>

## 開始使用

1. 打開網站，到「單字庫」加入單字：一個一個輸入、整段貼上，或直接加入內建單字包。
2. 到「複習」開始翻卡，點一下翻面，依記得的程度按「會」或「不熟」。
3. 想要 AI 例句和出題，到「設定 › Gemini AI」填入金鑰（見下方）。
4. 第一次使用會有實際頁面的操作教學，之後也能在「設定 › 使用教學」重看。

### 取得 Gemini API 金鑰（免費）

1. 到 [Google AI Studio](https://aistudio.google.com/apikey) 用 Google 帳號登入，按「Create API key」。
2. 回到網站「設定 › Gemini AI」貼上並儲存。

金鑰只存在你的瀏覽器，不會上傳到同步或備份。沒有金鑰也能使用字典、複習與一般測驗。使用 AI 時，所選單字與出題需要的文字會送到 Google，依 Google 的條款處理。

### 資料存在哪裡

- 沒登入：只存在這台裝置的瀏覽器裡，清除瀏覽器資料就會消失。
- 登入後：自動同步到 Firebase，每個帳號只能讀寫自己的資料（[firestore.rules](firestore.rules)）。
- 隨時可以在設定匯出 JSON 備份。

## 技術與架構

純 HTML／CSS／JavaScript（ES modules），沒有框架、沒有建置步驟，直接部署在 GitHub Pages。

```mermaid
flowchart LR
  subgraph browser[瀏覽器]
    ui[畫面與純邏輯模組]
    store[(localStorage)]
    sw[Service Worker 離線快取]
  end
  dict[(本機字典<br/>ECDICT 繁體・分片載入)]
  gemini[Gemini API<br/>使用者自己的金鑰]
  firebase[Firebase<br/>登入與同步]

  ui <--> store
  sw -.- ui
  ui --> dict
  ui -- 解釋・例句・出題 --> gemini
  ui -- 登入後同步 --> firebase
```

| 部分 | 做法 |
|---|---|
| 字典 | [ECDICT](https://github.com/skywind3000/ECDICT) 用 OpenCC 轉成台灣繁體，常用字一次載入，其他字分片按需下載 |
| AI | Gemini 免費方案；多個單字放在同一個請求、用 JSON Schema 規定格式，並排隊限速、遇到 429 自動重試 |
| 複習排程 | 簡化版 SM-2 演算法 |
| 同步 | Firebase Authentication＋Firestore |
| 發音 | 瀏覽器內建 Web Speech API，可選美、英、加、澳口音 |
| 測試 | Node 單元測試、Playwright 端對端測試，GitHub Actions 自動執行 |

## 在自己的電腦上執行

```bash
git clone https://github.com/kevin930326/toeic-cards.git
cd toeic-cards
python -m http.server 8000
```

然後打開 <http://localhost:8000>。需要透過伺服器開啟，不能直接雙擊 `index.html`。

測試方式見 [tests/README.md](tests/README.md)。

## 開發過程

這個專案也是我的作品集，開發過程都有留下紀錄：

- [docs/dev-log/](docs/dev-log/)：每個功能的目標、做法、遇到的問題和測試結果
- [docs/decisions.md](docs/decisions.md)：重要技術選擇的理由與取捨
- [docs/question-quality.md](docs/question-quality.md)：內建題目的來源與審核狀態

## 資料來源與授權

- 英漢字典：[ECDICT](https://github.com/skywind3000/ECDICT)（MIT License），以 [OpenCC](https://github.com/BYVoid/OpenCC) 轉為繁體
- 內建單字包：英文選字取自《【刷刷鍋】多益一千單字表》，中文、解釋與例句另行撰寫（[說明](data/packs/README.md)）
- 英文解釋備援：[Free Dictionary API](https://dictionaryapi.dev/)
- AI：[Google Gemini API](https://ai.google.dev/)
- 字型：[Fraunces](https://fonts.google.com/specimen/Fraunces)、[Noto Sans TC](https://fonts.google.com/noto/specimen/Noto+Sans+TC)（SIL Open Font License）
