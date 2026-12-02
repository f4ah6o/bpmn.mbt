# テンプレートの生成値を適用する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-generated-template-values

## 概要

固定版と同じ対応範囲で、テンプレートプロパティに生成値を設定できるようにする。

## 背景

固定版 element templates は生成値を含むテンプレートを適用する。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-element-templates/blob/03a26c16112a47bf6e912cf52276cb368a7417a6/test/spec/cloud-element-templates/behavior/GeneratedValueBehavior.spec.js)

## 問題

テンプレートのヘッダーに generatedValue を指定すると validateTemplate が拒否する。

## 目標

初回適用で必要な識別値が埋まり、操作履歴の再生でも同じ値を取得できる。

## 対象外

条件付きプロパティの依存評価。

## 提案する方針

まず UUID 型を対象に生成のタイミングを明示し、記録済みの値を履歴で再利用する。

## 受け入れ条件

- [x] 新規適用で指定形式の値を保存し、再読込で同じ値を解決する。
- [x] Undo/Redo が同じ値を復元し、再適用と版更新時の生成条件を固定版で検証する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs templates` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

履歴の再生や途中失敗による値の再生成。

## 変更履歴

CHANGES.md impact: yes

- テンプレートの生成値を適用する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 正確な版のカタログ、所有フィールド、型付き条件、UUID の編集と再読込を検証。 [両バインディング](../../compat/template-lifecycle.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ワークベンチ](../../compat/browser.spec.mjs)
