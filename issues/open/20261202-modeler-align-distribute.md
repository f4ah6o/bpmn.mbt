# Alignment and distribution の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-align-distribute

## 概要

Alignment and distribution の操作を BPMN の編集ルールに沿って提供する。

## 背景

Alignment and distribution position selected shapes using layout coordinates and model commands. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/align-elements/AlignElements.js).

## 問題

Absolute move exists for a single target. There is no selection-wide alignment or gap distribution.

## 目標

複数図形の整列と等間隔配置を一履歴で確定する。順序、接続の更新、異なるコンテナを選んだ場合の扱いを検証する。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] 複数図形の整列と等間隔配置を一履歴で確定する。順序、接続の更新、異なるコンテナを選んだ場合の扱いを検証する。

## テスト計画

Align three tasks by their left edges and distribute them with equal gaps. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
