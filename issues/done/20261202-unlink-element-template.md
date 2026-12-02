# 値を維持したまま要素テンプレートのリンクを解除する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-unlink-element-template

## 概要

テンプレートのリンクだけを解除し、適用済みの設定を手編集できる状態にする。

## 背景

固定版 element templates は unlinkTemplate により、テンプレート識別情報を外して束縛された値を残す。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-element-templates/blob/03a26c16112a47bf6e912cf52276cb368a7417a6/test/spec/cloud-element-templates/ElementTemplates.spec.js)

## 問題

vendor-template.json を Work に適用した後、リンク解除を行うコマンドは invalid-command を返す。

## 目標

リンク解除後に、適用済みのジョブ設定を引き続き使える。

## 対象外

テンプレートの所有値ごと削除する操作。

## 提案する方針

テンプレートのメタデータと実行設定を区別して処理する。

## 受け入れ条件

- [x] 解除後に識別情報が消え、job type・queue ヘッダー・無関係な拡張が残る。
- [x] 一度の Undo でリンクと XML を復元し、Redo で再度リンクを解除できる。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs templates` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

実行時に使われる値をテンプレートのメタデータと一緒に消さないこと。

## 変更履歴

CHANGES.md impact: yes

- 値を維持したまま要素テンプレートのリンクを解除する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 正確な版のカタログ、所有フィールド、型付き条件、UUID の編集と再読込を検証。 [両バインディング](../../compat/template-lifecycle.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ワークベンチ](../../compat/browser.spec.mjs)
