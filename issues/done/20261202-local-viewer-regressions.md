# R2-P2-03 日本語ラベルを含む Viewer の画像回帰テストを追加する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: fix/20261202-viewer-wrapping

## 概要

独自 Viewer の描画結果を承認済みのローカル基準画像と比較する。

## 背景

PR #2 のレビュー指摘 R2-P2-03。

## 問題

既存の pixel 差分は upstream との比較を記録するため、独自描画の意図しない変更を CI で判定できない。

## 目標

日本語ラベルを含む Viewer の画像回帰テストを追加する。

## 対象外

upstream 比較画像の基準画像への転用。

## 提案する方針

フォントとビューポートを固定し、日本語の長いラベル、改行、狭い領域を fixture に含める。

## 受け入れ条件

- [x] フォントとビューポートを固定し、日本語の長いラベル、改行、狭い領域を fixture に含める。
- [x] 同じ環境で再実行して安定して通ることと、改行位置を変えた場合に CI で差分画像を取得できることを確認する。

## テスト計画

同じ環境で再実行して安定して通ることと、改行位置を変えた場合に CI で差分画像を取得できることを確認する。

## リスク

フォントの代替や環境差による誤検出。

## 変更履歴

CHANGES.md impact: yes

## 注記

[PR #2](https://github.com/f4ah6o/bpmn.mbt/pull/2)
- 2026-12-02: PR #3 をマージし、受け入れ条件と Verify の成功を確認した。

## 受け入れ記録

SVG は図形、注記、エッジの幅とフォントサイズを基準に折り返す。Noto Sans JP 5.3.1 を使い、Ubuntu 24.04 x64 の CI で生成した Viewer の基準画像 5 枚をレビューして採用した。
Viewer 比較を Verify で二度実行した。改行を一箇所だけ変えた比較の expected・actual・diff の PNG と、独立した upstream 比較画像を verification-results から取得して確認した。

- ローカルの `npm test` で Native・JS・Wasm GC 各 18 件、Node 38 件、Playwright 17 件が成功した。Viewer の改行差分検証は CI の再実行で成功した。
- ローカルと CI の `npm run test:inventory` が通過した。
- PR の最終コミット `6c6d43d` で Verify が成功した。 [実装 PR #3](https://github.com/f4ah6o/bpmn.mbt/pull/3) · [Verify](https://github.com/f4ah6o/bpmn.mbt/actions/runs/46817522309)
- 公開動作の変更を [変更履歴](../../CHANGES.md) の Unreleased に記載した。
