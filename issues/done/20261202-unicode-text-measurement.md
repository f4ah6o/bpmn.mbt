# R3-P2-02 — ラベルの文字幅推定と Unicode の改行範囲を広げる

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: fix/20261202-unicode-text-measurement

## 概要

複数のプラットフォームのフォント環境で、長い文字列や日本語のラベルを読みやすく表示する。

## 背景

互換性改善の実装レビューで記録したフォローアップ。 [PR #3](https://github.com/f4ah6o/bpmn.mbt/pull/3)

## 問題

幅が狭い注記で 80 文字の W が一行に残り、半角カナと全角カナは一行あたり同じ文字数で折り返される。異体字セレクタや ZWJ を含む文字列の描画は追加確認が必要。

## 目標

次の受け入れ条件で、既存の BPMN ファイルと編集操作の互換性を確認できる。

## 対象外

エディターとレンダラーのアーキテクチャ全体の刷新。

## 提案する方針

Unicode の幅・改行・書記素境界を基準に推定を改善する。MoonBit コアの実行環境非依存性を維持し、本番フォントの同梱を必須にしない。

## 受け入れ条件

- [x] 長い分割不能文字列に対する折り返し規則を定義し、半角カナ、合成文字、異体字セレクタ、ZWJ を含む回帰を追加する。
- [x] 複数のプラットフォームのフォントで描画を比較し、同じ入力の行分割は Native・JS・Wasm GC で一致する。

## テスト計画

`npm test` でビルドした後に `node compat/functional-probes.mjs reviewLabels` で現在の動作を再現する。実装後は受け入れ条件を回帰テストに追加する。

## リスク

表示やルーティングの変更と既存ファイルの保存を別々に検証する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[UAX #11](https://www.unicode.org/reports/tr11/) · [UAX #14](https://www.unicode.org/reports/tr14/) · [UAX #29](https://www.unicode.org/reports/tr29/) · [機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 行配置と範囲を共有し、Unicode 17.0 の幅と書記素境界を固定。Native・JS・Wasm GC、Ubuntu の実測、macOS の比較ワークフローを追加。 [回帰テスト](../../compat/label-layout.test.mjs) · [フォント実測](../../compat/label-extents.spec.mjs) · [Viewer ベースライン候補](https://github.com/f4ah6o/bpmn.mbt/actions/runs/46828934366)
