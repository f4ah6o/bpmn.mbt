# R5-P2-03 — DI 表現を指定して要素を選択・移動・リサイズする

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-di-specific-modeling-operations

## 概要

一つの意味要素が同じ図面に複数ある場合に、個々の DI 表現を操作できるようにする。

## 背景

互換性改善の実装レビューで記録したフォローアップ。 [PR #5](https://github.com/f4ah6o/bpmn.mbt/pull/5)

## 問題

同一平面に First の図形を二つ置くと、意味 ID で Move を指定したとき文書順で先の図形が選ばれる。既存の詳細差分には表現ごとの DI キーがある。

## 目標

次の受け入れ条件で、既存の BPMN ファイルと編集操作の互換性を確認できる。

## 対象外

エディターとレンダラーのアーキテクチャ全体の刷新。

## 提案する方針

図面と DI 表現を識別する選択方法を追加し、Move・Resize・関連する操作に渡す。既存の意味 ID API を維持し、ID がない場合の指定と曖昧性も定義する。

## 受け入れ条件

- [x] 同じ意味要素の二つ目を指定して移動またはリサイズすると、その図形と該当経路だけが変わる。
- [x] 意味 ID の既存呼び出し、複数平面、匿名 DI、Undo/Redo、Native・JS・Wasm GC の出力を検証する。

## テスト計画

`npm test` でビルドした後に `node compat/functional-probes.mjs reviewRouting` で現在の動作を再現する。実装後は受け入れ条件を回帰テストに追加する。

## リスク

表示やルーティングの変更と既存ファイルの保存を別々に検証する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[bpmn-js DI registration](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnTreeWalker.js#L103) · [編集コマンド](../../editor.mbt#L14) · [機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 図面キーと DI キーで描画・移動・リサイズを指定し、選択した図形の経路だけを更新。匿名キー、無効なキー、既存の意味 ID、Undo/Redo を確認。 [両バインディング](../../compat/di-identity.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ブラウザー](../../compat/browser.spec.mjs)
