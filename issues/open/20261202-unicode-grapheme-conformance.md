# R12-P2-01 Unicode 書記素分割の全適合テストを再現可能にする

Status: open
Model: unknown
Created: 2026-12-02
Updated: 2026-12-02
Branch: test/20261202-unicode-grapheme-conformance

## 概要

Unicode 書記素分割の全適合テストを再現可能にする。

## 背景

PR #12 のレビュー指摘 R12-P2-01。

## 問題

Unicode 17.0.0 の GraphemeBreakTest 全件を通常のリポジトリ検証から再現する手順と固定入力がない。

## 目標

公式 GraphemeBreakTest の全ケースを固定した入力で反復実行でき、境界の差分を再現できる。

## 対象外

PR #8–#16 のブロッカー対応。

## 提案する方針

公式データの取得元、版、利用条件を記録し、全テストケースで期待境界と MoonBit 実装の結果を比較する。

## 受け入れ条件

- [ ] 公式 GraphemeBreakTest の全ケースを固定した入力で反復実行でき、境界の差分を再現できる。

## テスト計画

全適合テストとラベルの代表的な書記素クラスタの回帰テストを実行する。

## リスク

Unicode データの更新時は実装の版とテストデータの版を揃える。

## 変更履歴

CHANGES.md impact: no

## 注記

[PR #12](https://github.com/f4ah6o/bpmn.mbt/pull/12)
