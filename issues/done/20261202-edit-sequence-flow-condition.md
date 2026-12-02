# 条件付き SequenceFlow の式を編集する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-edit-sequence-flow-condition

## 概要

プロパティ欄または公開編集コマンドから ToApprove の条件式を変更できるようにする。

## 背景

固定版 properties panel の ConditionProps は条件付きフローの式を表示して編集できる。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-properties-panel/blob/01026a41fc86750bc0d25e9ec279684f50d26aa2/test/spec/provider/camunda-platform/ConditionProps.spec.js)

## 問題

intake.bpmn の ToApprove は conditionExpression を読み書きで保持するが、properties には name だけがあり、式に対する SetProperty は unsupported-property を返す。

## 目標

条件式を持つ分岐ルールを workbench 内で更新できる。

## 対象外

式の実行とシミュレータの条件評価。

## 提案する方針

条件式の子要素を扱い、型と式言語の既存指定を保持する。

## 受け入れ条件

- [x] 明示式の取得、編集、保存と再読込で式本文が一致する。
- [x] 式の編集後に無関係の XML が残り、Undo/Redo が XML を復元する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs properties` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

式言語と既存 xsi:type の保存。空の式をどう扱うか。

## 変更履歴

CHANGES.md impact: yes

- 条件付き SequenceFlow の式を編集する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 編集コマンドとワークベンチの操作を追加。XML と DI の保全、Undo/Redo、不正な入力の拒否を回帰テストで検証。 [両バインディング](../../compat/modeling-commands.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ブラウザー](../../compat/browser.spec.mjs)
