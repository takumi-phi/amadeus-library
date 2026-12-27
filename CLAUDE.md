# Amadeus Library 開発メモ（エージェント向け）

- Amadeus の姉妹版。ビルドなし・外部ライブラリなし。通信先は openBD・Open Library・Google Books と書影の配信元だけ。検索先へ送るのは ISBN・著者名・書名（と利用者の APIキー）だけで、メモ・関連・読書状況は送らない（自動で集めることは拓未が了承、2026-12-26）。例外は同期で、利用者がつないだ GitHub の非公開リポジトリ（api.github.com）にだけ全記録を置く（拓未が了承、2026-12-26）。通信先を足すときは、実際の応答と CORS を確かめてから CSP・`coverURL()`・README をそろえ、Amadeus System の `allow` も見直す。
- 項目と選択肢は Notion の「蔵書台帳」と同じ。`js/config.js`・`js/csv.js` を変えるときは台帳とそろえる。
- 同期（`js/sync.js`）は、書く前に毎回 private を確かめる。読めないファイル・知らない schema を上書きしない。`sha` なしで既存のファイルに書かない。トークンを送信先・記録・画面・エラー文に出さない（authorization ヘッダだけ）。`SCHEMA` を上げると古い版の端末は同期を止める。
- AWS（Amadeus Writing System）の `amadeus-writing.json` は読むだけ（`js/writing.js`）。書き込まない。カードの文章は端末の cache にだけ置き、同期・バックアップ・CSV に入れない。
- `updated` と墓標の日時は `after()` で付ける（時計の遅れた端末で直した内容が負けないように）。
- つながらなかったことを「見つからなかった」と覚えない（`collect()` の error）。
- 所蔵状況の「未所持」は台帳にない独自の値。CSV と手元の冊数に入れない。
- 画面の明るさは `js/theme.js`（全アプリで同じファイル）。明るい表示の色は `css/style.css` の末尾に集める。直すときは全アプリをそろえる。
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
