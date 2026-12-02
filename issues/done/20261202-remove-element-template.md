# 要素テンプレートとその所有値を削除する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-remove-element-template

## 概要

拡張全体を失わず、テンプレートとその所有値を削除できるようにする。

## 背景

固定版 element templates は removeTemplate を用意し、テンプレート由来の設定を削除する。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-element-templates/blob/03a26c16112a47bf6e912cf52276cb368a7417a6/test/spec/cloud-element-templates/ElementTemplates.spec.js)

## 問題

vendor-template.json を Work に適用した後、removeTemplate は invalid-command を返す。

## 目標

どのテンプレート設定を削除するかを、現在の ID と版から判断できる。

## 対象外

値を維持したままリンクのみを解除する操作。

## 提案する方針

現在のテンプレート ID と版を照合し、既存の所有フィールド判定を再利用する。

## 受け入れ条件

- [x] queue ヘッダーなど所有値とテンプレートの識別情報が削除され、無関係な拡張は残る。
- [x] 定義を照合できない場合は変更を止め、成功時は Undo/Redo を検証する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs templates` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

所有定義の取り違えによる運用設定の削除。

## 変更履歴

CHANGES.md impact: yes

- 要素テンプレートとその所有値を削除する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 正確な版のカタログ、所有フィールド、型付き条件、UUID の編集と再読込を検証。 [両バインディング](../../compat/template-lifecycle.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ワークベンチ](../../compat/browser.spec.mjs)
