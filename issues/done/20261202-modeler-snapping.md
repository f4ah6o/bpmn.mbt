# Snapping and grid の Modeler 対応

Status: done
Model: gpt-6.2-sol
Created: 2026-12-02
Updated: 2026-12-03
Branch: feat/20261202-modeler-snapping

## 概要

Snapping and grid の操作を BPMN の編集ルールに沿って提供する。

## 背景

Diagram-js snaps drag coordinates to guides and grid spacing. BPMN behavior adjusts grid snapping for modeling actions. [固定版の実装](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/snapping/Snapping.js).

## 問題

Keyboard nudging uses explicit steps. Dragging has no grid toggle or geometry guides.

## 目標

グリッドの有効化と端点・中心線へのガイドを扱う。選択中の複数対象を同じ差分で移動でき、数値入力の精度を保つ。

## 対象外

外部 JavaScript API との互換性。境界イベントのドッキングやコンテナ移動、リサイズ、配置時のスナップ。

## 提案する方針

編集上の制約と履歴は既存の MoonBit コマンドに任せる。Workbench はドラッグ時だけ現在の図面の DI を参照し、20 図面単位のグリッドか、近傍の端・中心線に入力を補正する。ガイドの距離は表示上のピクセルで判定し、選択中の図形はガイド候補から外す。

## 受け入れ条件

- [x] グリッドの有効化と端点・中心線へのガイドを扱う。選択中の複数対象を同じ差分で移動でき、数値入力の精度を保つ。

## テスト計画

Drag a task near another task edge and near a grid point with snapping enabled and disabled. Native、JS、Wasm GC の編集結果と、必要なブラウザー操作を検証する。

## リスク

同一 BPMN 要素の複数 DI 表現がある場合は、操作対象と履歴を確認する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[機能カバレッジ](../../compat/functional-coverage.md)

- 2026-12-03: [座標計算](../../compat/drag-snapping.test.mjs)と[ブラウザー操作](../../compat/drag-snapping.spec.mjs)。拡大時のグリッド、端と中心、かすかな移動を伴わないクリック、数値入力、グループの一括取り消し、レーンの制約を検証する。
