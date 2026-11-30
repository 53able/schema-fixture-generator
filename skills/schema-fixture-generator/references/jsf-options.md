# json-schema-faker 0.6 のオプション

CLI は `json-schema-faker@0.6.4` に固定している。オプションの意味を説明するときや、`scripts/generate.mts` を拡張するときに読む。

## CLI のオプションと jsf のオプションの対応

| CLI のオプション | jsf のオプション | 既定 |
|---|---|---|
| `--seed <n>` | `seed`（試行ごとに、この値から別々の seed を導出する） | 1 |
| `--all-optionals` | `alwaysFakeOptionals: true` | 無効 |
| `--optionals <p>` | `optionalsProbability` | 0.5 |
| `--min-items <n>` / `--max-items <n>` | `minItems` / `maxItems`（スキーマの値を上書きする） | スキーマの値。配列は既定で最大 3 件 |
| `--use-examples` | `useExamplesValue: true` | 無効 |
| `--use-defaults` | `useDefaultValue: true` | 無効 |
| （常に指定） | `propAliases: { "x-faker": "faker" }` | |
| （スキーマが `faker` を使うとき） | `extensions: { faker }` | |

`--max-retries` と `--overlay` は CLI 側の機能で、jsf のオプションではない。

## 0.6 は 0.5 と互換性がない

ネット上の用例の多くは 0.5 向けで、0.6 では動かない。

| 0.5 | 0.6 |
|---|---|
| `const jsf = require("json-schema-faker")` | ESM のみ: `import { generate } from "json-schema-faker"` |
| `jsf.generate(schema)`（同期）、`jsf.resolve(schema)`（非同期） | `await generate(schema, options)`、`generateSync(schema, options)` |
| `jsf.option({ ... })` でグローバルに設定 | 呼び出しごとにオプションを渡す |
| `jsf.extend("faker", () => faker)` | `generate(schema, { extensions: { faker } })` |
| `jsf.format(name, fn)` | `registerFormat(name, (random) => string)` |
| 既定でランダム | 既定で決定的（`seed: 1`） |

## CLI が jsf の出力を検証する理由

jsf 0.6 は、出力がスキーマを満たすことを保証しない。0.6.4 で確認した挙動は次のとおり。

- 再帰する `$ref` は、深さ制限に達すると `null` を返す。`null` が許されない箇所でも同じ。
- draft-04 形式の `exclusiveMinimum: true` を無視するため、境界値そのものを生成しうる。
- 連続する seed では、最初の乱数に相関がある（`oneOf` の同じ分岐が続く）。そのため CLI は seed をハッシュして使う。
- JSON Schema の外にある制約（Zod の refine）は、当然 jsf には見えない。

このため、`scripts/lib/generate-core.mts` で検証・刈り込み・再試行を行っている。
