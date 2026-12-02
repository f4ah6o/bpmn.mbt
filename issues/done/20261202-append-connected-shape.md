# 接続付きの要素追加を一つの操作にする

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: feat/20261202-append-connected-shape

## 概要

選択済みのフローノードから次の Task を追加し、接続と DI を一つの履歴項目で作成する。

## 背景

bpmn-js の context pad は選択要素の後ろに要素を配置して接続する。 [固定版の検証元](https://github.com/bpmn-io/bpmn-js/blob/b91243115488a9bf015e18d52661fff9605b09c2/lib/features/context-pad/ContextPadProvider.js)

## 問題

intake.bpmn の Review に Task を追加する場合、現在の API は Create と Connect の二回の操作を要する。追加と接続を一括で実行するコマンドは invalid-command を返す。

## 目標

追加直後のフローノードから、接続済みの次の手順を編集できる。

## 対象外

既存要素の型変更。

## 提案する方針

既存の要素作成・接続検証を候補文書の同一トランザクションで再利用する。

## 受け入れ条件

- [x] Review の後ろに Task と SequenceFlow が生成され、同一スコープ内に配置される。
- [x] 一度の Undo/Redo で両方が戻る。接続が拒否される場合は XML と履歴が一致する。

## テスト計画

`npm run build` の後に `node compat/functional-probes.mjs commands` を実行する。
実装後は上記の受け入れ条件を回帰テストに追加し、固定版の検証元と比較する。

## リスク

配置先にレーンや展開済みサブプロセスがある場合の包含と衝突。

## 変更履歴

CHANGES.md impact: yes

- 接続付きの要素追加を一つの操作にする。

## 注記

[機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: 編集コマンドとワークベンチの操作を追加。XML と DI の保全、Undo/Redo、不正な入力の拒否を回帰テストで検証。 [両バインディング](../../compat/modeling-commands.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt) · [ブラウザー](../../compat/browser.spec.mjs)
