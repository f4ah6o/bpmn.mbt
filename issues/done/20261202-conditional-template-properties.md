# 条件付きテンプレートプロパティを扱う

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-conditional-template-properties

## 概要

条件付きのプロパティとその値を適用・表示できるようにする。

## 背景

固定版 element templates は同じテンプレート内の別プロパティを参照して条件成立を判定する。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-element-templates/blob/03a26c16112a47bf6e912cf52276cb368a7417a6/test/spec/cloud-element-templates/ElementTemplatesAPI.spec.js)

## 問題

テンプレートのプロパティに別項目が有効な場合だけ適用する condition を加えると、validateTemplate が拒否する。

## 目標

テンプレートの入力値に応じて有効になる項目を表現できる。

## 対象外

UUID など生成値の取り扱い。

## 提案する方針

まず固定版の equals 条件を取り上げ、依存するプロパティの参照と編集後の再評価を実装する。

## 受け入れ条件

- [x] 条件が真と偽の場合で適用と表示が期待どおりになり、無関係なプロパティは維持される。
- [x] 未定義の依存先と循環を検証し、条件変更を Undo/Redo できる。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs templates` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

依存項目の変更によって入力済みの値をいつ更新・削除するか。

## 変更履歴

CHANGES.md impact: yes

- 条件付きテンプレートプロパティを扱う。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 正確な版のカタログ、所有フィールド、型付き条件、UUID の編集と再読込を検証。 [両バインディング](../../compat/template-lifecycle.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ワークベンチ](../../compat/browser.spec.mjs)
