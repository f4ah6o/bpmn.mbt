# Alignment and distribution の Modeler 対応

Status: done
Model: gpt-6.2-sol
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

外部 JavaScript API との互換性。中央・右・下揃え、コンテナ自体と境界イベントの整列、異なるレーンやフローコンテナ間の移動。

## 提案する方針

対象 DI をキーで選び、MoonBit が左・上揃えまたは水平・垂直の等間隔位置を算出する。既存の DI 移動を一つの履歴で適用する。等間隔配置は両端を固定する。

## 受け入れ条件

- [x] 同じフローコンテナ・レーンの複数図形を左・上に揃え、または水平・垂直に等間隔で配置できる。
- [x] 選択順序に依存せず、接続と履歴が一回の操作で更新される。別のレーン・誤った DI を選んだ場合は編集を拒否する。

## テスト計画

Align three tasks by their left edges and distribute them with equal gaps. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)

- 2026-12-02: [公開 MoonBit API](../../compat/public_api/consumer_test.mbt)、[JS/Wasm GC の回帰テスト](../../compat/arrangement.test.mjs)、[ブラウザーの操作](../../compat/browser.spec.mjs)を追加。別図面の DI、余白不足、取り消し、未変更時の履歴を検証する。
