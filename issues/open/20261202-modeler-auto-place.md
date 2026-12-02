# Auto-placement の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-auto-place

## 概要

Auto-placement の操作を BPMN の編集ルールに沿って提供する。

## 背景

AutoPlace chooses a candidate position and appends the new element through modeling. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/auto-place/AutoPlace.js).

## 問題

Append accepts explicit coordinates. Layout generates DI for a diagram, but the append operation does not search for nearby free space.

## 目標

既存図形と所属レーンを考慮する候補選択を MoonBit で検証する。配置できない場合の診断と決定性を確認する。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] 既存図形と所属レーンを考慮する候補選択を MoonBit で検証する。配置できない場合の診断と決定性を確認する。

## テスト計画

Append two successors to a task without supplying positions and check collision avoidance and lane bounds. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
