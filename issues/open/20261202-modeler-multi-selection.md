# Multi-selection and lasso の Modeler 対応

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-modeler-multi-selection

## 概要

Multi-selection and lasso の操作を BPMN の編集ルールに沿って提供する。

## 背景

Selection accepts multiple elements and additive selection. Lasso includes shapes and connections enclosed by the box. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/selection/Selection.js).

## 問題

The workbench maintains one semantic ID and one optional DI key. Selecting another shape replaces the selection.

## 目標

同じ図面で加算選択と矩形選択を使い、DI キーの集合を操作できる。選択解除と別図面への切り替えを検証する。

## 対象外

外部 JavaScript API との互換性。

## 提案する方針

編集上の制約と履歴は MoonBit に置く。WorkBench は選択と入力を扱う。

## 受け入れ条件

- [ ] 同じ図面で加算選択と矩形選択を使い、DI キーの集合を操作できる。選択解除と別図面への切り替えを検証する。

## テスト計画

Select two task shapes with a modifier and draw a rectangle over both in the intake diagram. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)
