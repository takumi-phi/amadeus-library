# Amadeus Library 開発メモ（エージェント向け）

- Amadeus の姉妹版。ビルドなし・外部ライブラリなし。通信先は openBD と Google Books だけで、送るのは ISBN（と利用者の APIキー）だけ。CSP をこれ以上緩めない。
- 項目と選択肢は Notion の「蔵書台帳」と同じ。`js/config.js`・`js/csv.js` を変えるときは台帳とそろえる。
- 書誌の自動入力は空欄だけを埋める（`fill()`）。手で直した内容を上書きしない。
- ISBN で登録した本のIDは `isbn-<ISBN>`、関連のIDは `種類|a|b`。2台で同じものを作っても統合で1件になるため、uuid に変えない。
- 本を書き換えるときは `app.js` の `inOrder()` を通す（連続で読んだときの二重登録と、書誌による巻き戻しを防ぐ）。
- `js/barcode.js` を変えたら `tests/barcode.js` の「読み違えない」が 0 のままか確かめる。読めないより読み違える方が悪い。
- `css/style.css` は Amadeus の複製。固有の分は `css/library.css` に書く。
- `confirm()` を使わず `ask()` を使う（Artifact で動かないため）。設定の画面名は `#config`（`#settings` は Artifact で予約済み）。
- データの形を変えたら `js/schema.js` の `SCHEMA` と `migrate()`、README を更新する。
- JSファイルを足したら `sw.js` の `FILES` に足し、`CACHE` の番号を上げる。ほかのアプリの写しを消さない。
- 蔵書の記録・バックアップ・CSV、個人の情報をコミットしない。
- 変更したら `npm test` を通す。入力欄16px以上・ボタン44px以上・横はみ出しなしを保つ。
