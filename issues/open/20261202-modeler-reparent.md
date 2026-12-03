# Reparenting across lanes and containers の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-03
Branch: feat/20261202-modeler-reparent

## 概要

Reparenting across lanes and containers の操作を BPMN の編集ルールに沿って提供する。

## 背景

A move can supply a new target. BPMN rules validate the target and modeling behaviors update child ownership and connections. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/modeling/Modeling.js).

## 問題

Move validates containment against the current container. Append can inherit the source lane, but existing shapes cannot change containment.

## 目標

レーンの flowNodeRef とコンテナ所有権を原子的に更新する。境界をまたぐ不正な接続を拒否し、移動前後の XML と DI を検証する。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 実装済みの範囲

同一プロセスの同じレーンセット直下の末端レーン間で、既存タスク1件の移動に対応。タスクのプロセス所属とシーケンスフローを維持し、レーン参照と図形位置を Undo 1回の単位で更新する。入れ子のレーン、サブプロセスや別プールへの移動、境界イベント付きタスク、曖昧な DI は対象外。

## 受け入れ条件

- [x] 対応範囲のレーン間移動で flowNodeRef と DI を原子的に更新し、Undo、Redo、XMLの再読込を検証する。
- [ ] コンテナ所有権の変更と、境界をまたぐ場合の接続制約を追加する。

## テスト計画

レーン間移動は Native、JS、Wasm GC と Workbench の Chromium テストで検証する。展開済みサブプロセスへの移動では、別途 XML の所有権・接続と再読込後の DI を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
