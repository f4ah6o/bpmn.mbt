# 包含ゲートウェイの分岐と合流をシミュレートする

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-simulate-inclusive-gateway

## 概要

選択した出力経路の任意の非空部分集合を実行し、開始した経路が到着すると合流する。

## 背景

固定版 token simulation は包含ゲートウェイで複数の出力経路を選択し、到達可能な経路を考慮して合流する。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js-token-simulation/blob/b1ce5a9bc7836c2a57bd0900cedd297299324643/lib/simulator/behaviors/InclusiveGatewayBehavior.js)

## 問題

intake.bpmn の Decision を inclusiveGateway に置き換えると、開始前に simulation-unsupported が返る。

## 目標

複数の選択肢を同時に進め、どの時点で合流するかを確認できる。

## 対象外

条件式の自動評価と業務データの実行。

## 提案する方針

明示分岐選択で開始した経路と、合流点に到達し得るアクティブなトークンを追跡する。

## 受け入れ条件

- [x] 一つだけ選択した場合と複数選択した場合について、固定版と通過経路が一致する。
- [x] 未選択の分岐のために合流が停止せず、Reset で開始前と同じ状態に戻る。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs simulation` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

決定点から異なる合流点やループへ抜けるフロー。

## 変更履歴

CHANGES.md impact: yes

- 包含ゲートウェイの分岐と合流をシミュレートする。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: トークン・フレームの選択、経路、並行実行、リセットを確認。固定版の token simulation と経路および残存ホストを比較。 [両バインディング](../../compat/advanced-simulation.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [上流比較](../../compat/upstream-browser.spec.mjs)
