# R2-P2-01 描画差分から DI 要素を特定できるようにする

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-geometry-diff-di-identity

## 概要

同じ BPMN 要素を表す複数の図形を、差分の利用側で区別する。

## 背景

PR #2 のレビュー指摘 R2-P2-01。

## 問題

照合時に利用した DI の識別情報が返却値に含まれず、同じ図面のどの図形を変更したかを特定できない。

## 目標

描画差分から DI 要素を特定できるようにする。

## 対象外

意味差分の形式変更。

## 提案する方針

既存の意味要素 ID を維持し、DI ID と ID 省略時の識別方法を公開する。

## 受け入れ条件

- [x] 既存の意味要素 ID を維持し、DI ID と ID 省略時の識別方法を公開する。
- [x] 同じ要素を参照する図形を二つ作り、一方だけの色を変更して、ID の有無の両方で対象を特定する。

## テスト計画

同じ要素を参照する図形を二つ作り、一方だけの色を変更して、ID の有無の両方で対象を特定する。

## リスク

既存の差分を読み込むクライアントとの互換性。

## 変更履歴

CHANGES.md impact: yes

## 注記

[PR #2](https://github.com/f4ah6o/bpmn.mbt/pull/2)
- 2026-12-02: PR #4 をマージし、受け入れ条件と Verify の成功を確認した。

## 受け入れ記録

詳細差分の受け口を MoonBit、JS、Wasm GC、CLI に追加し、Geometry ビューに DI のキーと種別を表示した。
同じ意味要素のうち一つの図形を着色し、ID あり・混在・なしの組で対象を特定した。繰り返しエッジ、匿名図面、ラベルスタイル、追加と削除を確認し、従来の JSON と各バックエンドの出力一致を検証した。

- ローカルの `npm test` で Native・JS・Wasm GC 各 18 件、Node 43 件、Playwright 18 件が成功した。Viewer の改行差分検証は CI の再実行で成功した。
- ローカルと CI の `npm run test:inventory` が通過した。
- PR の最終コミット `fc52142` で Verify が成功した。 [実装 PR #4](https://github.com/f4ah6o/bpmn.mbt/pull/4) · [Verify](https://github.com/f4ah6o/bpmn.mbt/actions/runs/46818097975)
- 公開動作の変更を [変更履歴](../../CHANGES.md) の Unreleased に記載した。
