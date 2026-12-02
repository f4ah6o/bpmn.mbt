# R3-P2-01 — 複数行ラベルの描画範囲を SVG ビューポートに含める

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: fix/20261202-label-extents-viewport

## 概要

ラベルが図形や BPMNLabel の境界を越えても、SVG の表示範囲に全行を収める。

## 背景

互換性改善の実装レビューで記録したフォローアップ。 [PR #3](https://github.com/f4ah6o/bpmn.mbt/pull/3)

## 問題

drawing_viewport は図形、経由点、明示された DI ラベル境界を対象にする。注記を「行」18 行にすると最後の基線が表示範囲より下に出る。

## 目標

次の受け入れ条件で、既存の BPMN ファイルと編集操作の互換性を確認できる。

## 対象外

エディターとレンダラーのアーキテクチャ全体の刷新。

## 提案する方針

SVG の出力と描画範囲計算で同じ行配置を使い、字送り、行高、アンカー、回転を反映する。

## 受け入れ条件

- [x] 長い図形・注記・接続ラベルが viewBox の内側に収まる。回転するラベルも対象にする。
- [x] 入力の BPMN DI はバイト単位で維持し、Native・JS・Wasm GC で同じ描画範囲を得る。

## テスト計画

`npm test` でビルドした後に `node compat/functional-probes.mjs reviewLabels` で現在の動作を再現する。実装後は受け入れ条件を回帰テストに追加する。

## リスク

表示やルーティングの変更と既存ファイルの保存を別々に検証する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[描画範囲の実装](../../internal/render/render.mbt#L173) · [機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 行配置と範囲を共有し、Unicode 17.0 の幅と書記素境界を固定。Native・JS・Wasm GC、Ubuntu の実測、macOS の比較ワークフローを追加。 [回帰テスト](../../compat/label-layout.test.mjs) · [フォント実測](../../compat/label-extents.spec.mjs) · [Viewer ベースライン候補](https://github.com/f4ah6o/bpmn.mbt/actions/runs/46828934366)
