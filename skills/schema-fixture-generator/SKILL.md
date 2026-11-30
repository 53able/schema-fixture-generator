---
name: schema-fixture-generator
description: Zod スキーマ、OpenAPI 3.0/3.1 ドキュメント、JSON Schema から、元のスキーマの検証に必ず通る架空のテストデータ（JSON フィクスチャ、API のモックレスポンス、シードデータ）を json-schema-faker で生成する。Use when 既に Zod スキーマや OpenAPI 仕様がある型について、ダミーデータ・モックデータ・サンプルデータ・フィクスチャ・シードデータが欲しいとき。「テストデータを作って」「モックレスポンスが欲しい」「フィクスチャを生成して」「generate fixtures for UserSchema」「mock the GET /pets response」のような依頼では、json-schema-faker に言及がなくても使う。Don't use for スキーマ自体の作成、元になるスキーマがないデータの作成、モックサーバーの起動、負荷試験用の大量データ生成。
---

# schema-fixture-generator

プロジェクトに既にあるスキーマから、同梱の CLI `scripts/generate.mts` で架空のデータを作る。

フィクスチャを手で書いたり json-schema-faker を直接呼んだりすると、見た目は正しいのに検証に落ちるデータができやすい。Zod の refine は JSON Schema に現れず、OpenAPI 3.0 はスキーマの方言が違い、再帰スキーマは深さ制限に当たって `null` を返すためである。この CLI はスキーマを変換して生成し、**全件を元のスキーマで検証し**、落ちたものは seed を変えて作り直す。その場限りのスクリプトを書かずに、この CLI を使う。

以下のパスはこのスキルのディレクトリからの相対パス。Node.js 22.18 以上が必要。CLI は TypeScript（`.mts`）で、Node がビルドなしで直接実行する。古い Node では `ERR_UNKNOWN_FILE_EXTENSION` で失敗する。その場合は回避策を探さず、ユーザーに Node の更新を依頼する。

## 1. 依存をインストールする（初回のみ）

```bash
npm ci --prefix <skill-dir>/scripts
```

`node_modules` がないと、CLI はこのコマンドを表示して終了コード 2 で終わる。先に実行してみて、表示されたら従えばよい。

## 2. 対象を特定する

名前を推測する前に、入力から選べるものを一覧する。

```bash
node <skill-dir>/scripts/generate.mts zod src/schemas/user.ts --list
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --list
```

## 3. 生成する

```bash
# Zod: <ファイル>#<export 名>。export されたスキーマが 1 つだけなら "#<export 名>" は省略できる
node <skill-dir>/scripts/generate.mts zod src/schemas/user.ts#User --count 10 -o fixtures/users.json

# OpenAPI: components.schemas のスキーマ
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --schema Pet --count 5

# OpenAPI: operation のボディ。レスポンスでは writeOnly、リクエストでは readOnly のプロパティを除く
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --operation "GET /pets/{id}" --response 200
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --operation "POST /pets" --request

# JSON Schema ファイル
node <skill-dir>/scripts/generate.mts json-schema schema.json --count 3
```

- `--count` を付けないと値を 1 つ、付けると JSON 配列を出力する。
- 出力先は標準出力。`-o <file>` でファイルに書く（親ディレクトリは自動で作る）。件数が多いときは会話にデータを流さないよう `-o` を使う。
- `--seed <n>`（既定 1）で出力を再現できる。同じ入力と seed なら同じバイト列になる。コミットするフィクスチャに使ったときは seed をユーザーに伝える。別のサンプルが欲しいときは seed を変える。
- 任意プロパティは約半分の確率で現れる。全項目を埋めたいときは `--all-optionals` を付ける。
- その他のオプション（`--max-items`、`--use-examples`、`--optionals` など）は `--help` で確認する。

## 4. 必要なら、それらしい値にする

既定では文字列はランダムな英数字（`"BcdIKpOmsT1Fm"`）になる。バリデーションのテストには十分だが、画面のスクリーンショット、デモ、シードデータには向かない。その場合は overlay を書く。overlay は、生成に使うスキーマ内の JSON Pointer と、そこにマージするスキーマ断片を対応させた JSON ファイルである。

```bash
# まずスキーマと Pointer を確認する
node <skill-dir>/scripts/generate.mts zod src/schemas/user.ts#User --print-schema
```

```json
{
  "/properties/name": { "faker": "person.fullName" },
  "/properties/address/properties/city": { "faker": "location.city" },
  "/properties/price": { "minimum": 100, "maximum": 5000 }
}
```

```bash
node <skill-dir>/scripts/generate.mts zod src/schemas/user.ts#User --overlay overlay.json --locale ja --count 10
```

スキーマを読み、フィールドごとの faker メソッドは自分で選ぶ。CLI はプロパティ名から推測しない。推測が外れると、検証に通らないデータを黙って作ることになるためである。overlay を当てた値も元のスキーマで検証される。よく使う faker メソッドと OpenAPI での Pointer の書き方は `references/overlay.md` を参照する。

## 5. 報告する

データの出力先、件数、seed、CLI が標準エラーに出した内容（表現できない型の警告など）をユーザーに伝える。

## 生成に失敗したとき

終了コード 2 は、呼び出し方か入力の誤りを示す。メッセージに対処が書いてある（選べる export 名の一覧、非対応のバージョンなど）。

終了コード 1 は、`--max-retries` 回試しても検証に通る値が作れなかったことを示す。メッセージに、検証に落ちたパスが出る。このとき、スキーマを緩めたり出力を手で直したりして回避しない。このスキルの価値は、データが検証に通ることにある。満たせないスキーマがあるなら、それはユーザーに伝えるべき事実である。次の順に対処する。

1. 報告されたパスから、元のスキーマの制約を特定する。多くは `.refine()` / `.superRefine()`、狭い `pattern`、フィールド間の制約である。
2. overlay で、通る値が出やすいように生成範囲を絞る。`minimum` / `maximum`、`enum`、期待する形式に合う `faker` メソッドを指定する。
3. それでも表現できない制約なら、その旨と該当するルールをユーザーに示す。

## 実行前に知っておくこと

- **Zod のファイルは実行される。** export は import して読むので、トップレベルの副作用（環境変数の検証、DB クライアントの生成など）が走る。先にファイルを読む。import が安全でない、または失敗する場合は、スキーマ定義だけを独立したファイルに写して、そちらを指定する。
- **Zod 4 のみ対応**（`zod` 4.x、または 3.25 以降の `zod/v4`）。変換にはスキーマファイル側の `node_modules` にある zod を使う。プロジェクトの依存がインストールされた状態で実行する。
- **生成されるのは parse の入力値。** `.transform()` や `z.coerce` を含むスキーマでは、`.parse()` に渡す側の値が出る。戻り値の形ではない。JSON には日付型も bigint もないので、`z.date()` は ISO 8601 文字列、`z.bigint()` は数値で出力する。
- **OpenAPI は 3.0 と 3.1 の単一ファイルに対応。** Swagger 2.0 と外部ファイルへの `$ref` は、変換ツール・バンドルツールの案内を出して拒否する。

詳細が必要なときに読む資料:

- `references/zod-notes.md` — 対応しない Zod の型、refine、transform、import の失敗
- `references/openapi-notes.md` — 3.0 と 3.1 の扱い、operation の選び方、再帰スキーマ
- `references/overlay.md` — overlay の形式、faker メソッド、ロケール
- `references/jsf-options.md` — CLI のオプションと json-schema-faker 0.6 のオプションの対応、0.5 からの変更点
