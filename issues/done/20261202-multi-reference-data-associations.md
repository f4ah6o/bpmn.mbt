# R5-P2-01 — 複数の参照を含むデータ関連の編集対象を明示する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: fix/20261202-multi-reference-data-associations

## 概要

複数の sourceRef や DI 表現がある場合に、利用者が意図した参照だけを編集できるようにする。

## 背景

互換性改善の実装レビューで記録したフォローアップ。 [PR #5](https://github.com/f4ah6o/bpmn.mbt/pull/5)

## 問題

入力データ関連の再接続は先頭の sourceRef を編集して残りを保持する。固定版 bpmn-js は入力関連を描画する際に先頭の参照を使う。この描画規則だけでは、複数参照を持つモデルの編集対象は定まらない。

## 目標

次の受け入れ条件で、既存の BPMN ファイルと編集操作の互換性を確認できる。

## 対象外

エディターとレンダラーのアーキテクチャ全体の刷新。

## 提案する方針

複数参照と複数 DI 表現について上流の読み書き・描画・編集を調査し、明示的に指定できる参照と拒否するケースを決める。

## 受け入れ条件

- [x] 複数参照と複数 DI 表現を含む入力・出力の組み合わせで、更新対象を一意に特定できる場合だけ編集する。
- [x] 曖昧な編集要求は診断付きで拒否し、XML・DI・Undo/Redo 履歴を維持する。残りの参照と QName スコープは bpmn-moddle との再読込で確認する。

## テスト計画

`npm test` でビルドした後に `node compat/functional-probes.mjs reviewRouting` で現在の動作を再現する。実装後は受け入れ条件を回帰テストに追加する。

## リスク

表示やルーティングの変更と既存ファイルの保存を別々に検証する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[bpmn-js importer](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnImporter.js#L311) · [bpmn-js DI registration](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/import/BpmnTreeWalker.js#L103) · [機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: sourceRef の出現順を指定する編集を追加し、明示 DI 端点と先頭参照の規則を検証。異なる名前空間、出力ポート、曖昧な参照の拒否と Undo/Redo を確認。 [両バインディング・上流再読込](../../compat/data-associations.test.mjs) · [ブラウザー](../../compat/data-associations.spec.mjs)
