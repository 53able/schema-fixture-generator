<img src="assets/icon.svg" width="64" height="64" alt="">

# フェイクデータを生成するエージェントスキル

Zod スキーマや OpenAPI ドキュメントから、[json-schema-faker](https://www.npmjs.com/package/json-schema-faker) で架空のテストデータ（JSON）を生成するエージェントスキル `schema-fixture-generator`。

生成した値はすべて元のスキーマで検証する。検証に通らない値は出力しない。

## インストール

Node.js 22.18 以上が必要（CLI は TypeScript の `.mts` で、Node がビルドなしで直接実行する）。

```bash
# スキルを配置（ユーザー全体で使う場合。プロジェクト単位なら .claude/skills/ へ）
cp -R skills/schema-fixture-generator ~/.claude/skills/schema-fixture-generator

# 依存をインストール
npm ci --prefix ~/.claude/skills/schema-fixture-generator/scripts
```

## 使い方

エージェントに「`src/schemas/user.ts` の User からテストデータを 10 件作って」「`GET /pets/{id}` のモックレスポンスが欲しい」のように依頼する。

スキルが使う CLI は単体でも実行できる。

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
