# Myカレンダー（自分専用カレンダー + TODO + 時間割 + TACT連携）

スマホ・iPad・PCのブラウザで動くアプリ（PWA）です。データは GitHub の **非公開リポジトリ** に保存し、全端末で共有します。

```
my-calendar/
├── app/        … アプリ本体 → 公開リポジトリ（例: my-calendar-app）に置き、GitHub Pages で公開
└── data-repo/  … データと自動処理 → 非公開リポジトリ（例: my-calendar-data）に置く
```

> アプリのコードは公開されますが、予定・課題などのデータは非公開リポジトリにだけ保存されます。

## 機能

| 画面 | できること |
|---|---|
| 今日 | その日の予定（時間つきタイムライン）・授業・締切／3日以内の締切の一覧 |
| 月 | 1か月のカレンダー。日付をタップするとその日の画面へ |
| TODO | TODO と TACT の課題。「完了」ボタン、TACT の授業ページへのリンク、📅＋でカレンダーに予定として追加 |
| 時間割 | 曜日×時限の表。コマごとに授業名・教室・色・TACTの授業ページURL |

- 繰り返し予定：毎日／毎週（曜日は複数選択できます）／毎月／「日付を選ぶ」（カレンダーで日付をタップしてまとめて追加）。終わりは日付・回数・ずっと、から選べます。繰り返しのうち1日だけ消すこともできます
- 色分け：12色＋好きな色。設定で色に名前（例：バイト）を付けられます
- 締切の通知：1週間前／3日前／1日前／12時間前／3時間前／1時間前から選べます（GitHub Actions が1時間ごとに確認して送ります）

---

## セットアップ（最初の1回だけ）

### 1. アプリ用リポジトリ（公開）
1. GitHub で **Public** のリポジトリ（例: `my-calendar-app`）を作り、`app/` の中身をリポジトリのいちばん上に置く
2. Settings → Pages → Source:「Deploy from a branch」、Branch:`main` / `(root)` → Save
3. 数分で `https://<ユーザー名>.github.io/my-calendar-app/` が使えるようになります

### 2. データ用リポジトリ（非公開）
1. **Private** のリポジトリ（例: `my-calendar-data`）を作り、`data-repo/` の中身（`.github` フォルダも含む）を置く
2. Settings → Actions → General → Workflow permissions を **Read and write permissions** にする

### 3. アクセストークン（各端末で入力）
1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
2. Repository access: **Only select repositories** → `my-calendar-data` だけ
3. Permissions → Repository permissions → **Contents: Read and write**
4. 期限は長め（例: 1年）にする。期限が切れたら作り直して各端末で入れ直します
5. アプリの ⚙️設定 → 「GitHub同期」にユーザー名・`my-calendar-data`・トークンを入れて「保存して同期」

### 4. ホーム画面に追加
- iPhone / iPad：Safari で開く →「共有」→「ホーム画面に追加」（**通知はこの方法で開いたときだけ届きます**。iOS 16.4 以降が必要）
- PC（Chrome / Edge）：アドレスバーのインストールボタン

### 5. 通知
1. アプリの設定 →「通知用の鍵」→「鍵を作成」
2. 表示された秘密鍵を `my-calendar-data` の Settings → Secrets and variables → Actions → **New repository secret** に、名前 `VAPID_PRIVATE_KEY` で登録
3. 通知を受け取りたい端末で、それぞれ「この端末で通知を受け取る」を押す
4. 確認：`my-calendar-data` の Actions →「TACT取込と締切通知」→ Run workflow →「テスト通知を送る」にチェックして実行

### 6. TACT連携
**A. 自動（1時間ごと）**：TACT の「スケジュール」ツールの「購読」で iCal（.ics）のURLを出し、`my-calendar-data` の Secret に `TACT_ICS_URL` という名前で登録します。
**B. 手動（確実）**：TODO画面の「TACT取込」→ 案内どおりに TACT の課題一覧（JSON）をコピーして貼り付けます。

- 時間割のコマに TACT の授業ページURL（`https://tact.ac.thers.ac.jp/portal/site/...`）を入れておくと、課題に授業名が付き、「TACT↗」でその授業のページにとべます
- 注意：ics に課題が入るのは、先生が「締切をスケジュールに追加する」設定にしている場合だけです。漏れがあるときは B の手動取込を使ってください
- 注意：ics と JSON の中身は公開資料をもとに作っており、実際の TACT のデータではまだ試していません。うまく取り込めないときは、取り込めなかった画面やエラーを教えてください

## 補足
- GitHub Actions の定期実行は混雑すると遅れることがあります（通知が数分〜数十分遅れることがあります）
- 非公開リポジトリの Actions は無料枠（月2000分）の範囲で動きます（1時間ごとに実行して月750分ほど）
- 祝日は表示しません
