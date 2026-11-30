---
tags: [skill-creator]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

src/schemas/order.ts の OrderSchema に通るテスト用フィクスチャを 30 件、fixtures/orders.json に作ってほしい。バリデーションのテストで使うので、必ずスキーマに通るものにして。

Input files: package.json, src/schemas/order.ts
