# Copy, cut and paste の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-clipboard

## 概要

Copy, cut and paste の操作を BPMN の編集ルールに沿って提供する。

## 背景

Copy serializes a selection tree, and paste reconstructs it in the destination. BPMN behaviors copy semantic properties and apply BPMN placement rules. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/copy-paste/CopyPaste.js).

## 問題

The command API and workbench have no BPMN clipboard operation.

## 目標

MoonBit でクリップボード用の断片を扱い、ID と内部参照を置換する。未知 XML と DI を保存し、外部参照の扱いを明示する。カットと貼り付けをそれぞれ一履歴で確定する。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] MoonBit でクリップボード用の断片を扱い、ID と内部参照を置換する。未知 XML と DI を保存し、外部参照の扱いを明示する。カットと貼り付けをそれぞれ一履歴で確定する。

## テスト計画

Select a task pair and their sequence flow. Copy and paste into a process, then cut them and check undo. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
