# R2-P2-02 データ関連を含むエッジの端点解決と再配置を拡張する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-data-association-routing

## 概要

対応するエッジ種別ごとにモデル上の端点と DI の接続位置を一致させる。

## 背景

PR #2 のレビュー指摘 R2-P2-02。

## 問題

データ関連の端点は子要素や包含関係にも依存し、通常のフロー向けの属性参照だけでは決められない。

## 目標

データ関連を含むエッジの端点解決と再配置を拡張する。

## 対象外

シミュレーターでのデータ実行。

## 提案する方針

データ入出力関連と既存対応種別の端点表現を一覧化し、移動・再接続の経路計算に反映する。

## 受け入れ条件

- [x] データ入出力関連と既存対応種別の端点表現を一覧化し、移動・再接続の経路計算に反映する。
- [x] 入出力の両方向を含む fixture で移動・再接続後の参照と waypoint、Undo/Redo を確認する。

## テスト計画

入出力の両方向を含む fixture で移動・再接続後の参照と waypoint、Undo/Redo を確認する。

## リスク

同じ意味要素に複数の図形がある場合の選択。

## 変更履歴

CHANGES.md impact: yes

## 注記

[PR #2](https://github.com/f4ah6o/bpmn.mbt/pull/2)
- 2026-12-02: PR #5 をマージし、受け入れ条件と Verify の成功を確認した。

## 受け入れ記録

データ入出力関連の視覚端点を、参照子の QName スコープと所有者から解決する。移動・リサイズは編集中の図面を、再接続は対象エッジの全図面を更新する。
両方向のポート、複数図面、DI 参照、保存された XML、Undo/Redo と後続図面で失敗した場合の XML・履歴の保全を検証した。編集前後の視覚端点は固定版 bpmn-js と一致し、編集後の XML を bpmn-moddle で再読込した。

- ローカルの `npm test` で Native・JS・Wasm GC 各 19 件、Node 53 件、Playwright 20 件が成功した。Viewer の改行差分検証は CI の再実行で成功した。
- ローカルと CI の `npm run test:inventory` が通過した。
- PR の最終コミット `6bde0ee` で Verify が成功した。 [実装 PR #5](https://github.com/f4ah6o/bpmn.mbt/pull/5) · [Verify](https://github.com/f4ah6o/bpmn.mbt/actions/runs/46818862046)
- 公開動作の変更を [変更履歴](../../CHANGES.md) の Unreleased に記載した。
