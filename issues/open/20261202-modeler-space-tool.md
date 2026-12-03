# Space Tool の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-space-tool

## 概要

Space Tool の操作を BPMN の編集ルールに沿って提供する。

## 背景

Space Tool determines moving and resizing shapes from a cut line, and adjusts them in one action. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/space-tool/SpaceTool.js).

## 問題

There is no cut-line action for moving and resizing a region as a unit.

## 目標

切断線をまたぐレーンと接続を含めて、余白の追加と削減を検証する。操作全体を一履歴で戻せる。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] 切断線をまたぐレーンと接続を含めて、余白の追加と削減を検証する。操作全体を一履歴で戻せる。

## テスト計画

Create horizontal space across an expanded lane with a task on each side and a spanning connection. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
