# Zod の補足

## Zod スキーマからデータができるまで

1. ファイルを import し（TypeScript は `tsx`、JavaScript は Node がそのまま読む）、export の中から Zod 4 のスキーマを探す。
2. スキーマファイルの隣にインストールされた `zod` の `toJSONSchema(schema, { io: "input", unrepresentable: "any" })` を呼ぶ。
3. その JSON Schema から json-schema-faker が値を生成する。
4. 値を `schema.safeParseAsync()` で検証する。落ちた箇所が任意項目なら取り除き、そうでなければ次の seed で作り直す。

refine が効くのは手順 4 による。`.refine()`、`.superRefine()`、`.check()` は JSON Schema に現れないので、作って捨てる方式で満たしている。ランダムな値のほとんどが違反するルール（「正しい IBAN であること」など）は、再試行の上限に達する。その場合は overlay で生成範囲を絞る（`references/overlay.md`）。

## JSON で表現できない型

| Zod の型 | 出力 | 補足 |
|---|---|---|
| `z.date()` | ISO 8601 文字列 | 検証時は実際の `Date` に戻す。日付の `.min()` / `.max()` は再試行でのみ満たす。 |
| `z.bigint()` | 数値 | 検証時は実際の `BigInt` に戻す。 |
| `z.map()`、`z.set()`、`z.symbol()`、`z.undefined()`、`z.void()`、`z.nan()`、`z.custom()`、`z.function()`、`z.promise()` | 任意の値 | 警告を出す。通常は検証に落ちる。そのフィールドを除いたスキーマから生成するか、任意項目なら `--optionals 0` で省く。 |

## record

`z.record()`（および `additionalProperties` だけを宣言したオブジェクト）は、最小件数の指定がない限り `{}` になる。中身が必要なら、overlay でその Pointer に `{ "minProperties": 2 }` を足す。

## transform、coerce、default

生成されるデータはスキーマの**入力側**の型に合う。`z.string().transform(Number)` なら文字列が出る。parse 後の形が必要なら、ユーザーのコード側で出力を `Schema.parse()` に通す。

## import の失敗

CLI はスキーマファイルを実行する。よくある失敗の原因と対処は次のとおり。

- **トップレベルの副作用**（例外を投げる環境変数の検証、DB 接続）: スキーマ定義を、プロジェクト内の一時的な独立 `.ts` ファイルに写し、そこから生成する。プロジェクト内に置くのは `zod` を解決できるようにするため。
- **パスエイリアス**（`@/lib/...`）: `tsx` は最も近い `tsconfig.json` を読む。エイリアスが別の場所（バンドラの設定）で定義されている場合は、上と同じく独立ファイルに写す。
- **Zod 3 のスキーマ**（zod 3.x で `import { z } from "zod"`）: 変換できない。zod 3.25 以降なら、独立ファイルに写して import を `"zod/v4"` に変えれば動く。それ以外は JSON Schema を手で書き、`json-schema` サブコマンドを使う。
- **default export のスキーマ**: `default` という名前で選べる（`<file>#default`）。

## 再帰スキーマ

`z.lazy()` や getter による再帰は `$ref` の循環になる。生成は深さ制限で止まり、打ち切られた枝は取り除かれる。そのため、再帰する配列は深い階層で短くなるか空になる。これは想定どおりの挙動である。
