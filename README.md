<img src="assets/icon.svg" width="64" height="64" alt="">

# フェイクデータを生成するエージェントスキル

Zod スキーマや OpenAPI ドキュメントから架空のテストデータ（JSON）を生成するエージェントスキル `schema-fixture-generator`。

[json-schema-faker](https://www.npmjs.com/package/json-schema-faker) がスキーマに沿って JSON 全体を組み立て、[Faker（`@faker-js/faker`）](https://github.com/faker-js/faker) が指定したフィールドに氏名や住所などの自然な値を生成する。

生成した値はすべて元のスキーマで検証する。検証に通らない値は出力しない。

## インストール

[skills](https://github.com/vercel-labs/skills) CLI でインストールする。Node.js 22.20 以上が必要。skills CLI の要件が 22.20 以上、このスキルの CLI の要件が 22.18 以上のため、高いほうに合わせる。

```bash
npx skills add 53able/schema-fixture-generator -g
```

インストール先のエージェントは対話形式で選ぶ。

スキルの CLI が使う依存（json-schema-faker など）は、初回利用時にエージェントが `npm ci` でインストールする。`npx skills add` はファイルを配置するだけで依存をインストールしないため、依存がない状態で CLI を実行すると、CLI がインストール用のコマンドを表示し、エージェントがそれを実行する。初回だけネットワーク接続が必要で、エージェントからコマンドの実行許可を求められる。`npx skills update` で更新したあとも同じ流れで入れ直す。

事前に手動でインストールしておく場合は、次を実行する（Claude Code の場合）。

```bash
npm ci --prefix "$(realpath ~/.claude/skills/schema-fixture-generator)/scripts"
```

- 複数のエージェントを選ぶと、実体は `~/.agents/skills/schema-fixture-generator` に置かれ、各エージェントのディレクトリにはそこへのシンボリックリンクが作られる。npm はシンボリックリンクのパスでは `npm ci` に失敗するので、`realpath` で実体のパスにしてから渡す。Claude Code 以外のエージェントだけを選んだ場合は、`~/.claude/skills` をそのエージェントのスキルのディレクトリに読み替える。
- 依存はスキルのディレクトリ内の `scripts/node_modules` に入る。そのため `npx skills list` と `npx skills check` は、このスキルを「ロックファイルと差分あり（modified / local changes）」と表示する。動作には影響しない。

## 使い方

エージェントに「`src/schemas/user.ts` の User からテストデータを 10 件作って」「`GET /pets/{id}` のモックレスポンスが欲しい」のように依頼する。

スキルが使う CLI は単体でも実行できる。以下は、このリポジトリを clone して「開発」の手順で依存を入れたあと、テスト用のフィクスチャで動かす例。インストール済みのスキルで動かす場合は、`G` をインストール先のパス（例: `.claude/skills/schema-fixture-generator/scripts/generate.mts`）にする。

```bash
G=skills/schema-fixture-generator/scripts/generate.mts

# Zod スキーマ（<ファイル>#<export 名>）
node $G zod tests/fixtures/user.ts#User --count 10 --seed 42 -o users.json

# OpenAPI の components.schemas
node $G openapi tests/fixtures/petstore-3.0.yaml --schema Pet --count 5

# OpenAPI の operation（レスポンス／リクエストボディ）
node $G openapi tests/fixtures/petstore-3.0.yaml --operation "GET /pets/{id}" --response 200
node $G openapi tests/fixtures/petstore-3.0.yaml --operation "POST /pets" --request

# JSON Schema
node $G json-schema tests/fixtures/product.schema.json --count 3

# 選択可能な対象の一覧
node $G zod tests/fixtures/user.ts --list
node $G openapi tests/fixtures/petstore-3.0.yaml --list

# それらしい値にする（overlay で faker を指定）
node $G zod tests/fixtures/user.ts#User --overlay tests/fixtures/name-overlay.json --locale ja
```

全オプションは `node $G --help`。終了コードは 0（成功）、1（検証に通る値を生成できなかった）、2（使い方・入力の誤り）。

## 対応範囲

| 入力 | 対応 | 非対応 |
|---|---|---|
| Zod | Zod 4、Zod 3.25 以降の `zod/v4`。`.refine()`、`z.date()`、`z.bigint()`、再帰スキーマ | Zod 3 のクラシック API。`z.map()` / `z.set()` / `z.custom()` など JSON で表現できない型 |
| OpenAPI | 3.0.x / 3.1.x の単一ファイル。`components.schemas`、operation のリクエスト／レスポンスボディ、`readOnly` / `writeOnly` | Swagger 2.0、外部ファイルへの `$ref`、パラメータ（query / path / header） |
| JSON Schema | draft-06 / draft-07、2019-09、2020-12（`$schema` 省略時は 2020-12 として扱う） | draft-04 |

注意点:

- Zod スキーマのファイルは import して実行する。トップレベルに副作用（環境変数の検証、DB 接続など）があるファイルは、スキーマ定義だけを別ファイルに切り出して指定する。
- 出力は `.parse()` に渡す入力側の値。`.transform()` 後の値ではない。
- 再帰スキーマは深さ制限で打ち切るため、深い階層の配列は空になりやすい。
- json-schema-faker は `0.6.4` に固定している。0.x 系のため、更新時は `npm test` で挙動を確認する。

## 構成

```
skills/schema-fixture-generator/
├── SKILL.md              エージェント向けの手順
├── scripts/generate.mts  CLI 本体（TypeScript。Node が直接実行）
├── scripts/lib/          変換・生成・検証
├── references/           Zod / OpenAPI / overlay / jsf オプションの補足
└── evals/                スキル評価用のテストケース
tests/                    CLI の受け入れテスト（node:test）
```

## 開発

```bash
npm ci
npm ci --prefix skills/schema-fixture-generator/scripts
npm test           # node:test による受け入れテスト
npm run typecheck  # tsc --noEmit
```

## ライセンス

[MIT](LICENSE)

Created in [T3 Code](https://t3.codes).
