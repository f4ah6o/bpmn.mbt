# 接続を保ったまま BPMN 要素の型を変更する

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-replace-bpmn-element-type

## 概要

Task 系の互換型を、接続の再作成なしで置換できるようにする。

## 背景

bpmn-js の BpmnReplace は選択した要素に適合する型を適用し、関連するモデル情報を引き継ぐ。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/features/replace/BpmnReplace.js)

## 問題

intake.bpmn の Review をテンプレートなしで ServiceTask に置換するコマンドは invalid-command を返す。

## 目標

ユーザーは既存の手順を残したまま実装担当や実行形態を変えられる。

## 対象外

テンプレート適用による型変更と、すべてのイベント定義間の変換。

## 提案する方針

置換できる型の組を明示し、既存の意味参照と DI を保持する。型固有の属性は互換性を検証する。

## 受け入れ条件

- [x] Review の置換後に意味型が変わり、入出力フロー、収容先、図形と無関係な拡張が残る。
- [x] サポート外の置換を原子的に拒否し、成功時は Undo/Redo で XML が完全一致する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs commands` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

型固有プロパティを無条件で引き継ぐと、置換後の型に適合しない XML が生じる。

## 変更履歴

CHANGES.md impact: yes

- 接続を保ったまま BPMN 要素の型を変更する。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 編集コマンドとワークベンチの操作を追加。XML と DI の保全、Undo/Redo、不正な入力の拒否を回帰テストで検証。 [両バインディング](../../compat/modeling-commands.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ブラウザー](../../compat/browser.spec.mjs)
