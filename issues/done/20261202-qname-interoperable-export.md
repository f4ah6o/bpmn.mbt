# bpmn-moddle で解決できるローカル参照のエクスポートを追加する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-qname-interoperable-export

## 概要

既定の XML 保全を維持しつつ、bpmn-moddle と交換する場合に解決済みローカル参照を ID 形式にできるようにする。

## 背景

moddle-xml は参照文字列を要素 ID の辞書で照合する。 [固定版の検証元](https://github.com/bpmn-io/moddle-xml/blob/80de2ff167c120dc80327addb82e366a6511ef95/lib/read.js)

## 問題

tns:A を sourceRef に持つフローはローカルでは A に解決される。bpmn-moddle 10.3.1 に出力を読み込ませると未解決になり、同ライブラリが再出力すると sourceRef が欠落する。

## 目標

固定版の bpmn-moddle 上で既知のフローと子参照が解決される。

## 対象外

外部名前空間の参照や、型名など参照以外の QName の変換。

## 提案する方針

互換出力を選択式にし、各参照のスコープで解決済みの既知ローカル参照だけを対象にする。

## 受け入れ条件

- [x] 属性と参照子の双方で、bpmn-moddle による往復後も参照先が一致する。
- [x] 異なる名前空間、未解決参照、未知の拡張と既定の出力を維持する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs qnames` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

同じ接頭辞が子要素で再定義される場合に、参照を別の ID に変えないこと。

## 変更履歴

CHANGES.md impact: yes

- bpmn-moddle で解決できるローカル参照のエクスポートを追加する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: MoonBit 、JS 、Wasm GC 、CLI 、ワークベンチに選択式の互換エクスポートを追加。固定版 bpmn-moddle の参照先と、名前空間・曖昧な参照・拡張要素の保全を自動テストで検証。 [バインディングと CLI](../../compat/differential.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ブラウザー](../../compat/browser.spec.mjs)
