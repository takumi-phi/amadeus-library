# Amadeus Library

蔵書の管理と関連付け。論文執筆支援アプリ Amadeus の姉妹版。ビルドなし・外部ライブラリなしで動く。

| 画面 | 内容 |
|---|---|
| SHELF（起動時） | 蔵書の一覧。書名・著者・ISBN・備考で探し、所蔵状況・分野・読書状況で絞る |
| 本 | 書誌、読書状況、関連する本、関連の候補 |
| SCAN | カメラ・写真・番号の入力で登録。続けて何冊でも読める |
| ADD | 手で登録 |
| NETWORK | 関連の図と一覧 |
| EXPORT | JSONバックアップと復元、CSV の書き出しと取り込み |
| SETTINGS | 書誌の自動検索、音、Google Books の APIキー（任意） |

## バーコード
- 1段目（978・979）が ISBN。2段目（192）から本体価格と Cコードを読み、税込10%の定価と分野を入れる。2段目は、同じ画面に写っている本が1冊のときだけ使う。
- 解読は `js/barcode.js`（自前）。iPhone の Safari に BarcodeDetector がないため。映像と写真は端末の外へ出ない。
- 線の幅の半分を超えるぼけは読めないことがある。近づけすぎてぼけるときは少し離す。
- 読んだ本は書誌を待たずに保存する。電波がなくても登録でき、書誌はあとから本の画面で埋められる。

## 書誌
ISBN だけを openBD に送る。見つからず、APIキーがあるときは Google Books でも探す（キーなしの Google Books は上限で使えない）。空いている項目だけを埋め、手で直した内容は変えない。

## 関連
引用／批判・応答／解説／続き（向きあり）、別の版・翻訳／併せて読む／同じ主題（向きなし）。1本の関連を両方の本から見られる。候補（同じ書名の別の巻・同じ著者）は出すだけで、つなぐのは人。

## 蔵書台帳（Notion）との関係
項目と選択肢は蔵書台帳と同じ。台帳を CSV で書き出せば EXPORT から取り込め、ここから出した CSV も同じ列になる。自動の同期はしない。取り込みは新しい本を足すだけで、手元にある本（ISBN が同じ、なければ書名と著者が同じ）は変えない。関連は CSV に入らない。

## JSON バックアップ（schema 1）
`{app: "amadeus-library", schema: 1, exported, data: {books, links}, deleted: {ストア名: [{id, deleted}]}}`
- books `{id, created, updated, title, author, publisher, year, edition, isbn, fields[], format, own, read, price, paid, bought, note}`
- links `{id, created, updated, type, a, b, note}`

復元は統合（新しい更新が勝つ・削除したものは復活させない）。端末どうしの同期はしない。設定と APIキーはバックアップに入らない。

```
npm install
npm test
```
Artifact に載せるときは `index.html` の CSP の行を外す。Artifact では外部通信が止められ、書誌の検索は動かない。
