# Fretwave · 吉他抓譜工作室

以瀏覽器分析吉他演奏，估計調性、和弦、調弦與移調夾位置，產生可自行校對的 TAB。雲端試用版另提供單支 YouTube 影片轉 MP4，可下載或直接交給抓譜工作室。

## 先試用

開啟服務首頁後，按「試轉範例影片」。伺服器會把內建的 9 秒練習片段轉為 H.264 與 AAC 的 MP4。按「直接抓譜」即可在同一個瀏覽器中進行分析，也可從右上角進入工作室匯入自己的檔案。分析結果為初稿，請核對音高、同音異弦、滑音與節奏。操作與模型細節見 [工作室使用說明](STUDIO.md)。

## 部署雲端版

使用支援 Linux 容器的主機，從倉庫根目錄的 Dockerfile 建置，部署一個執行個體。GitHub Pages 只能提供靜態檔，無法執行 Python 或 FFmpeg。請在主機的秘密變數設定長隨機密碼 FRETWAVE_PASSWORD，帳號為 fretwave。服務接受平台的 PORT，預設 3000，健康檢查路徑為 /health。請啟用 HTTPS。

在本機 Docker 測試時，可在 Bash 執行以下指令。輸入密碼時不會回顯，僅將服務綁定至本機。

```bash
docker build -t fretwave .
read -rsp 'Fretwave password ' FRETWAVE_PASSWORD
export FRETWAVE_PASSWORD
docker run --rm -p 127.0.0.1:3000:3000 -e FRETWAVE_PASSWORD fretwave
```

開啟 http://127.0.0.1:3000/ 。亦可在 Linux 使用 Python 3.12 虛擬環境，安裝套件後，以同一個環境變數啟動。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r cloud-requirements.txt
python cloud.py
```

## 使用範圍與資料處理

- 只處理自己的影片或已取得下載與轉檔許可的公開內容，並遵守來源平台條款。公開可見不代表允許下載。服務不要求 YouTube 密碼或 Cookie。
- 來源限單一公開影片，最長 6 分鐘，輸出最多 250 MB。網路限制、平台驗證、地區或格式差異都可能使實際連結失敗。範例模式不會連線到 YouTube。
- 伺服器使用本機暫存目錄與記憶體工作佇列，同時最多處理兩支影片，逾時 10 分鐘。每份結果需由同一個瀏覽器工作階段取用，完成後約 15 分鐘清除，也可手動刪除。服務重啟時會清除暫存工作。
- 這是私人試用版。若要開放給多人使用，應先配置個別帳號、流量控制與儲存配額。請勿提交任何密碼、工作目錄或個人影片。
- 影片轉檔由伺服器執行。音高、和弦、指法與調弦分析在瀏覽器內執行。分析後請自行匯出 TAB。

## 測試

Python 測試使用本地合成的測試訊號與模擬來源。JavaScript 測試使用 Node.js 22 以上版本。

```bash
python -m pip install httpx
python -m unittest -v test_cloud test_converter
node test.mjs
node board-test.mjs
```

程式與模型的第三方授權資訊位於 [studio/licenses.txt](studio/licenses.txt) 與 [studio/mediabunny-LICENSE.txt](studio/mediabunny-LICENSE.txt)。執行環境依 requirements.txt 及 cloud-requirements.txt 安裝 yt-dlp、FFmpeg、Node、Starlette 和 Uvicorn。
