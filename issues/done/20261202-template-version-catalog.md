# 再読込した図面でもテンプレートの版を判別して更新する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-template-version-catalog

## 概要

ワークベンチで版を読み込めるカタログを指定し、インポート済み図面の現在の版と更新先を選べるようにする。

## 背景

固定版 element templates は登録済みの適用可能なテンプレートを列挙し、ID とバージョンで版を解決する。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-element-templates/blob/03a26c16112a47bf6e912cf52276cb368a7417a6/test/spec/cloud-element-templates/ElementTemplates.spec.js)

## 問題

vendor-template.json の版 1 を適用して新しい Editor で再読込する。版 2 を previous なしで渡すと previous-template-required が返る。プロパティ欄の版管理は開いた画面で使用した定義に限られる。

## 目標

利用者は現在版と適用可能な新版を確認してから更新できる。

## 対象外

テンプレートの解除、削除、外部サービスからの配信。

## 提案する方針

現行 API の previous 検証を使い、明示された定義だけから現在の版を照合する。

## 受け入れ条件

- [x] 適用済みの図面を再読込し、カタログから正しい既存版を解決して更新できる。
- [x] 旧版が見つからないときは変更を止め、更新時は所有フィールドだけを整理する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs templates` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

ID が一致しても版や定義が異なる場合に、別の所有フィールドを削除しないこと。

## 変更履歴

CHANGES.md impact: yes

- 再読込した図面でもテンプレートの版を判別して更新する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 正確な版のカタログ、所有フィールド、型付き条件、UUID の編集と再読込を検証。 [両バインディング](../../compat/template-lifecycle.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ワークベンチ](../../compat/browser.spec.mjs)
