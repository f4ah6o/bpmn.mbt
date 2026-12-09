# 選択した DI エッジの折れ点を編集する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-edit-edge-waypoints

## 概要

選択した図面で既存エッジの折れ点を追加・移動・削除できるようにする。

## 背景

diagram-js の BendpointMove は connection.updateWaypoints を使って経由点を変更する。 [固定版の検証元](https://github.com/bpmn-io/diagram-js/blob/a6c16f8629f1c21a6d4e446fd52251ee080b2848/lib/features/bendpoints/BendpointMove.js)

## 問題

intake.bpmn の ToReview はルーティングの再計算以外に経由点を編集するコマンドがなく、updateWaypoints は invalid-command を返す。

## 目標

生成済みの経路を、見やすさに合わせて図面ごとに調整できる。

## 対象外

自動レイアウトの交差削減。

## 受け入れ条件

- [x] 経由点編集後に意味参照、他図面、同じ意味要素を持つ他の DI 表現、ラベルが一致する。
- [x] 不正な点列を拒否し、Undo/Redo が変更前後の XML を復元する。

## リスク

複数表現を持つエッジの選択と、端点のドッキング。

## 変更履歴

CHANGES.md impact: yes

- 選択した DI エッジの折れ点を編集する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 編集コマンドとワークベンチの操作を追加。XML と DI の保全、Undo/Redo、不正な入力の拒否を回帰テストで検証。 [両バインディング](../../compat/modeling-commands.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ブラウザー](../../compat/browser.spec.mjs)
