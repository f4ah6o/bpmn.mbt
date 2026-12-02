# Container auto-resize の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-container-resize

## 概要

Container auto-resize の操作を BPMN の編集ルールに沿って提供する。

## 背景

BPMN auto-resize expands a parent to fit added or moved child shapes. [固定版の実装](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/features/auto-resize/BpmnAutoResize.js).

## 問題

Explicit resize checks current children. Edits outside the existing container are rejected.

## 目標

利用者が指定した編集で親の必要領域を計算する。レーンの連鎖と既存の配置を確認し、拡張と子編集を一履歴にする。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] 利用者が指定した編集で親の必要領域を計算する。レーンの連鎖と既存の配置を確認し、拡張と子編集を一履歴にする。

## テスト計画

Move a task near the right boundary of an expanded container and keep its minimum margins. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
