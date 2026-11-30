---
name: schema-fixture-generator
description: Zod スキーマ、OpenAPI 3.0/3.1 ドキュメント、JSON Schema から、元のスキーマの検証に必ず通る架空のテストデータ（JSON フィクスチャ、API のモックレスポンス、シードデータ）を json-schema-faker で生成する。Use when 既に Zod スキーマや OpenAPI 仕様がある型について、ダミーデータ・モックデータ・サンプルデータ・フィクスチャ・シードデータが欲しいとき。「テストデータを作って」「モックレスポンスが欲しい」「フィクスチャを生成して」「generate fixtures for UserSchema」「mock the /pets API response」のような依頼では、json-schema-faker に言及がなくても使う。Don't use for スキーマ自体の作成、元になるスキーマがないデータの作成、モックサーバーの起動、負荷試験用の大量データ生成。
version: "1.0.0"
metadata:
  author: Go Tadano <1005683+53able@users.noreply.github.com>
  tags:
    - test-data
    - zod
    - openapi
    - json-schema
---

# schema-fixture-generator

## Purpose

プロジェクトに既にあるスキーマから、同梱の CLI `scripts/generate.mts` で架空のデータを作る。

フィクスチャを手で書いたり json-schema-faker を直接呼んだりすると、見た目は正しいのに検証に落ちるデータができやすい。Zod の refine は JSON Schema に現れず、OpenAPI 3.0 はスキーマの方言が違い、再帰スキーマは深さ制限に当たって `null` を返すためである。この CLI はスキーマを変換して生成し、**全件を元のスキーマで検証し**、落ちたものは seed を変えて作り直す。その場限りのスクリプトを書かずに、この CLI を使う。

## Prerequisites

- Node.js 22.18 以上。CLI は TypeScript（`.mts`）で、Node がビルドなしで直接実行する。古い Node では `ERR_UNKNOWN_FILE_EXTENSION` で失敗する。その場合は回避策を探さず、ユーザーに Node の更新を依頼する。
- CLI の依存（json-schema-faker など）。初回利用時にエージェントがインストールする（手順 1）。
- Zod 入力の場合は、スキーマファイルがあるプロジェクトの依存（zod）がインストール済みであること。

以下の `<skill-dir>` は、この SKILL.md があるディレクトリを指す。

## Instructions

### 1. 依存をインストールする（初回と更新後）

依存のインストールはエージェントの役目で、ユーザーには求めない。skills CLI の `add` はスキルのファイルを配置するだけで依存をインストールしないので、初回は依存がない。`update` や `install --force` の後も依存が消えていることがある。

依存がない状態で CLI を実行すると、CLI はインストール用のコマンドを表示して終了コード 2 で終わる。

```
error: Dependencies are not installed. Run:
  npm ci --prefix "<スキルの実体のパス>/scripts"
```

表示されたコマンドをそのまま実行し、元のコマンドを再実行する。`<skill-dir>` から自分でパスを組み立てない。スキルが `~/.agents/skills` へのシンボリックリンクとしてインストールされている場合、リンクのパスでは `npm ci` が失敗する。表示されるコマンドには実体のパスが入っている。

`npm ci` はネットワークに接続し、スキルのディレクトリに `node_modules` を作る。実行許可を求められたら、その旨をユーザーに一言伝える。

### 2. 対象を特定する

名前を推測する前に、入力から選べるものを一覧する。

```bash
node <skill-dir>/scripts/generate.mts zod src/schemas/user.ts --list
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --list
```

### 3. 生成する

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

### 4. 必要なら、それらしい値にする

json-schema-faker がスキーマに沿って JSON 全体を組み立てる。画面のデモなどで氏名や住所を自然な値にしたい場合は、対象フィールドに `faker` または `x-faker` で `@faker-js/faker` のメソッドを指定する。`--locale ja` などで、そのメソッドが使うロケールを選ぶ。

メソッドは生成に使うスキーマに直接書ける。入力ファイルをそのまま使う場合は overlay で指定する。overlay は、スキーマ内の JSON Pointer と、そこにマージするスキーマ断片を対応させた JSON ファイルである。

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

### 5. 報告する

データの出力先、件数、seed、CLI が標準エラーに出した内容（表現できない型の警告など）をユーザーに伝える。

## Examples

依頼「`src/schemas/order.ts` の OrderSchema に通るフィクスチャを 30 件、`fixtures/orders.json` に」:

```bash
node <skill-dir>/scripts/generate.mts zod src/schemas/order.ts --list
node <skill-dir>/scripts/generate.mts zod src/schemas/order.ts#OrderSchema --count 30 -o fixtures/orders.json
```

依頼「`openapi.yaml` の `GET /orders/{orderId}` の 200 レスポンスのモックを 5 件」:

```bash
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --list
node <skill-dir>/scripts/generate.mts openapi openapi.yaml --operation "GET /orders/{orderId}" --response 200 --count 5 -o mocks/get-order.json
```

依頼「デモ用に日本語の顧客データを 8 件」: `--print-schema` で Pointer を確認し、氏名や住所に `faker` を指定した overlay を書いてから、`--overlay overlay.json --locale ja --all-optionals --count 8` で生成する。

## Troubleshooting

| 症状 | 原因 | 対処 |
|---|---|---|
| `Dependencies are not installed` で終了コード 2 | CLI の依存が未インストール | 表示された `npm ci` コマンドをそのまま実行し、元のコマンドを再実行する（手順 1） |
| `ERR_UNKNOWN_FILE_EXTENSION` | Node が 22.18 より古い | ユーザーに Node の更新を依頼する |
| その他の終了コード 2 | 呼び出し方か入力の誤り | メッセージに対処が書いてある（選べる export 名やスキーマ名の一覧、非対応のバージョンなど）。それに従う |
| `Failed to import` で終了コード 2 | Zod のファイルの import に失敗（副作用、パスエイリアス） | スキーマ定義だけを独立したファイルに写して指定する（`references/zod-notes.md`） |
| `No valid value ... after N attempts` で終了コード 1 | 検証に通る値を `--max-retries` 回以内に作れない | 下記 |

終了コード 1 のとき、スキーマを緩めたり出力を手で直したりして回避しない。このスキルの価値は、データが検証に通ることにある。満たせないスキーマがあるなら、それはユーザーに伝えるべき事実である。次の順に対処する。

1. 報告されたパスから、元のスキーマの制約を特定する。多くは `.refine()` / `.superRefine()`、狭い `pattern`、フィールド間の制約である。
2. overlay で、通る値が出やすいように生成範囲を絞る。`minimum` / `maximum`、`enum`、期待する形式に合う `faker` メソッドを指定する。
3. それでも表現できない制約なら、その旨と該当するルールをユーザーに示す。

## Limitations

- **Zod のファイルは実行される。** export は import して読むので、トップレベルの副作用（環境変数の検証、DB クライアントの生成など）が走る。先にファイルを読む。import が安全でない、または失敗する場合は、スキーマ定義だけを独立したファイルに写して、そちらを指定する。
- **Zod 4 のみ対応**（`zod` 4.x、または 3.25 以降の `zod/v4`）。変換にはスキーマファイル側の `node_modules` にある zod を使う。プロジェクトの依存がインストールされた状態で実行する。
- **生成されるのは parse の入力値。** `.transform()` や `z.coerce` を含むスキーマでは、`.parse()` に渡す側の値が出る。戻り値の形ではない。JSON には日付型も bigint もないので、`z.date()` は ISO 8601 文字列、`z.bigint()` は数値で出力する。
- **OpenAPI は 3.0 と 3.1 の単一ファイルに対応。** Swagger 2.0 と外部ファイルへの `$ref` は、変換ツール・バンドルツールの案内を出して拒否する。

詳細が必要なときに読む資料:

- `references/zod-notes.md` — 対応しない Zod の型、refine、transform、import の失敗
- `references/openapi-notes.md` — 3.0 と 3.1 の扱い、operation の選び方、再帰スキーマ
- `references/overlay.md` — overlay の形式、faker メソッド、ロケール
- `references/jsf-options.md` — CLI のオプションと json-schema-faker 0.6 のオプションの対応、0.5 からの変更点
