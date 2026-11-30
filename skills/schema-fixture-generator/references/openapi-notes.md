# OpenAPI の補足

## 生成対象の選び方

`--list` は、components のスキーマ名と operation を表示する。

```
Schemas (--schema):
  Pet
Operations (--operation):
  POST /pets [request] [responses: 201]
  GET /pets/{id} [responses: 200, 404]
```

- `--schema Pet` は `components.schemas.Pet` を書かれたとおりに使う（readOnly と writeOnly のプロパティはどちらも残す）。
- `--operation "GET /pets/{id}"` はレスポンスボディを生成する。ステータスの既定は最初の 2xx。`--response 404` で変えられる。writeOnly のプロパティは除く。
- `--operation "POST /pets" --request` はリクエストボディを生成する。readOnly のプロパティは除く。
- ボディが `application/json` でないときは `--content-type` でメディアタイプを選ぶ。

operation は引用符で囲む。パスは `{param}` のプレースホルダも含めて文字どおりに照合する。

## OpenAPI 3.0 と 3.1

OpenAPI 3.1 のスキーマは JSON Schema 2020-12 なので、そのまま使う。OpenAPI 3.0 は古い方言なので、生成と検証の前に次のように書き換える。

| 3.0 | 書き換え後 |
|---|---|
| `nullable: true` | `type: [T, "null"]`（自身に `type` がない場合は `null` を含む `anyOf`） |
| `minimum: 5, exclusiveMinimum: true` | `exclusiveMinimum: 5`（maximum も同様） |
| `example: x` | `examples: [x]` |

`discriminator` は解釈しない。妥当性は `oneOf` / `anyOf` の各分岐で決まる。これは一般的なバリデータの扱いと同じである。

## ドキュメントの example を使う

`--use-examples` を付けると、スキーマに `example` / `examples` がある箇所でその値を優先する。デモ用のデータに向く。結果は通常どおり検証される。

## 再帰スキーマ

`Pet -> Owner -> Pet[]` のような循環では、生成は深さ制限で止まり、打ち切られた枝は取り除かれる。再帰する型の入れ子配列は、深い階層でたいてい空になる。

## 非対応

- **Swagger 2.0**: 先に変換する。例: `npx swagger2openapi@7.0.8 old.yaml -o openapi.yaml`
- **外部への `$ref`**（別ファイルや URL）: 先に 1 ファイルにまとめる。例: `npx @redocly/cli@2.85.0 bundle openapi.yaml -o bundled.yaml`
- **パラメータ**（query / path / header）: 選べるのはリクエストとレスポンスのボディだけ。パラメータの値が必要なら、そのスキーマを JSON ファイルに写して `json-schema` サブコマンドを使う。
