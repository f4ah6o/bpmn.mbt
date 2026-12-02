# 境界イベント付きアクティビティをシミュレートする

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-simulate-boundary-events

## 概要

サブプロセスに付いた境界タイマーを手動で発火し、割込みと非割込みの経路を検証できるようにする。

## 背景

固定版 token simulation は境界イベントを待ち受け、割込みの有無に応じて活動とイベント側のトークンを扱う。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-token-simulation/blob/b1ce5a9bc7836c2a57bd0900cedd297299324643/lib/simulator/behaviors/BoundaryEventBehavior.js)

## 問題

collaboration.bpmn の Boundary は simulate 開始前に simulation-unsupported を返し、境界イベント経路を試せない。

## 目標

境界タイマーが起きた場合の処理と、通常経路への影響を確認できる。

## 対象外

実時間でのタイマー駆動と、全イベント定義の実行。

## 提案する方針

既存のトークンのフレームを利用し、発火前後のスコープと経路を記録する。

## 受け入れ条件

- [x] 割込み時はホストの実行を終了し、非割込み時はホストと境界経路が進行する。
- [x] 固定版シミュレータと経路およびトークンの存続を比較し、Reset を検証する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs simulation` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

並行分岐や展開済みサブプロセスをまたぐフレームの寿命。

## 変更履歴

CHANGES.md impact: yes

- 境界イベント付きアクティビティをシミュレートする。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: トークン・フレームの選択、経路、並行実行、リセットを確認。固定版の token simulation と経路および残存ホストを比較。 [両バインディング](../../compat/advanced-simulation.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [上流比較](../../compat/upstream-browser.spec.mjs)
