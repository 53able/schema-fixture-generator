# overlay

overlay は JSON オブジェクトである。キーは生成に使うスキーマ内の JSON Pointer、値はその位置のノードに浅くマージするスキーマ断片。

```json
{
  "/properties/name": { "faker": "person.fullName" },
  "/properties/age": { "minimum": 20, "maximum": 60 },
  "/properties/tags/items": { "enum": ["sale", "new", "limited"] }
}
```

必ず先に `--print-schema` を実行し、その出力から Pointer を写す。Pointer がスキーマのオブジェクトを指していない場合と、存在しない `faker` メソッドを指定した場合はエラー（終了コード 2）になる。打ち間違いが黙って通ることはない。

## 入力ごとの Pointer の書き方

- **Zod / JSON Schema**: スキーマのルートから始める。例: `/properties/address/properties/city`。再利用されるスキーマや再帰する Zod スキーマは `/$defs/...` の下に移ることがある。
- **OpenAPI の `--schema` / `--operation`**: ルートはドキュメントの components を参照する小さなラッパーなので、フィールドはドキュメント上のパスにある。例: `/components/schemas/Pet/properties/name`。operation のボディが `$ref` でなくインラインのスキーマなら、フィールドは `/properties/...` にある。

## `faker` キーワード

`"faker": "<module>.<method>"` は [@faker-js/faker](https://fakerjs.dev/api/)（v10）を呼ぶ。引数はオブジェクト形式で渡す。

```json
{ "faker": { "number.int": [{ "min": 100, "max": 999 }] } }
```

元のスキーマに書かれた `x-faker` も同じように扱う。OpenAPI ドキュメント側にヒントを持たせることもできる。

よく使うメソッド:

| フィールド | メソッド |
|---|---|
| 氏名 / 名 / 姓 | `person.fullName`、`person.firstName`、`person.lastName` |
| メール / ユーザー名 / URL | `internet.email`、`internet.username`、`internet.url` |
| 電話番号 | `phone.number` |
| 住所 | `location.streetAddress`、`location.city`、`location.state`、`location.zipCode`、`location.country` |
| 会社 / 職種 | `company.name`、`person.jobTitle` |
| 商品 | `commerce.productName`、`commerce.department`、`commerce.price` |
| 文章 | `lorem.sentence`、`lorem.paragraph`、`lorem.words` |
| 画像 / アバター | `image.url`、`image.avatar` |
| 過去 / 未来の日時 | `date.past`、`date.future`（`date-time` の文字列に使う） |

`--locale ja`（`de`、`fr`、`zh_CN` なども可）で faker のロケールを変える。同じ `--seed` なら出力は変わらない。

`ja` ロケールの `location.city` は、実在しない市区町村名を合成することがある。実在の地名が必要な場合は、`enum` で候補を列挙する。

## 検証は変わらず行われる

overlay を当てた値も元のスキーマで検証される。faker の値が制約に反する場合（`pattern: ^[A-Za-z ]+$` に日本語の氏名、`maxLength: 20` に長い文章など）、その項目は作り直され、最終的にパスを示して失敗する。制約を外すのではなく、制約に合うメソッドを選ぶ。

## refine を満たすために範囲を絞る

Zod の refine がランダムな値のほとんどを拒否する場合は、通る値が出やすいように入力を絞る。

```json
{
  "/properties/startAge": { "maximum": 30 },
  "/properties/endAge": { "minimum": 31 }
}
```
