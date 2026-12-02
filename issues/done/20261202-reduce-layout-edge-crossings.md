# 複数ゲートウェイを含むレイアウトの交差を減らす

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-reduce-layout-edge-crossings

## 概要

複数ゲートウェイを通る接続の交差を削減する。

## 背景

固定版 bpmn-auto-layout の gateway.multiple.bpmn は、指定の計測で 9 図形・9 エッジに交差 0 を返す。 [固定版の検証元](https://github.com/bpmn-io/bpmn-auto-layout/blob/50b69fe91732a64916fd09a90d24f749430d5858/test/fixtures/gateway.multiple.bpmn)

## 問題

同じ fixture のローカル自動レイアウトは図形・エッジ数が一致する一方、proper segment crossing が 2 件ある。

## 目標

同じ要素と接続数の図面で、ゲートウェイ間の経路を追いやすくする。

## 対象外

手動での経由点編集と、全 BPMN 図面に対する交差数の最適化。

## 提案する方針

既存の layoutMetrics で配置とルーティングの候補を比較する。

## 受け入れ条件

- [x] gateway.multiple.bpmn の交差が 0 になり、図形とエッジの網羅、接続点と包含が維持される。
- [x] Native・JS・Wasm GC の決定性と既存のレイアウト品質を検証する。

## テスト計画

`npm run test:inventory` を実行し、記録済みの gateway.multiple.bpmn の local/upstream 指標を比較する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

交差削減で直交性、図形の重なり、コンテナ内の配置を崩さないこと。

## 変更履歴

CHANGES.md impact: yes

- 複数ゲートウェイを含むレイアウトの交差を減らす。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 固定 fixture は図形 9 件、エッジ 9 件、交差 0 件。インベントリの 21 行で交差が合計 59 件減り、図形・エッジ・包含・ドッキングの指標は一致。100・1,000・10,000 ノードの既存スケール測定を実行。 [回帰テスト](../../compat/layout-quality.test.mjs) · [インベントリ](../../compat/results/upstream-inventory.jsonl)
