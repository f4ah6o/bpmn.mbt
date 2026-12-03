# Context Pad and Replace Menu の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-context-replace

## 概要

Context Pad and Replace Menu の操作を BPMN の編集ルールに沿って提供する。

## 背景

Context Pad offers contextual actions. Replace Menu provides BPMN-specific groups and checks rules before replacement. [固定版の実装](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/features/context-pad/ContextPadProvider.js).

## 問題

The inspector offers append, delete and supported concrete task replacements. There is no canvas Context Pad or general event and gateway replacement menu.

## 目標

選択中の要素に適用可能な操作を表示し、キーボードから利用できる。イベント・ゲートウェイの置換互換性と診断を MoonBit で検証する。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] 選択中の要素に適用可能な操作を表示し、キーボードから利用できる。イベント・ゲートウェイの置換互換性と診断を MoonBit で検証する。

## テスト計画

Inspect task, gateway and event actions with mouse and keyboard, then replace a supported kind and undo. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
