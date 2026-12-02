# R5-P2-02 — ConversationLink など描画済みエッジのルーティングを補う

Status: done
Model: GPT-6
Created: 2026-12-02
Updated: 2026-12-02
Branch: fix/20261202-remaining-edge-family-routing

## 概要

レンダラーが扱うエッジのうち、対応可能な種類で端点編集に DI の経路を追従させる。

## 背景

互換性改善の実装レビューで記録したフォローアップ。 [PR #5](https://github.com/f4ah6o/bpmn.mbt/pull/5)

## 問題

notation.bpmn の Diagram_C で participant を移動しても Discussion の端点座標が移動前のまま残る。ConversationLink は SVG で描画されるがルーティング対象に入っていない。

## 目標

次の受け入れ条件で、既存の BPMN ファイルと編集操作の互換性を確認できる。

## 対象外

エディターとレンダラーのアーキテクチャ全体の刷新。

## 提案する方針

BPMN 2.0.2 と記述子に沿って ConversationLink の有効な端点を定義する。レンダラーが扱う他のエッジも調べ、編集対象と診断するケースを記録する。

## 受け入れ条件

- [x] ConversationLink の対象図形に対する Move・Resize・Reconnect を検証し、対応する経路が正しい端点につながる。
- [x] 無関係な図面や DI ラベルを維持し、対象外の端点変更は原子的に拒否する。Native・JS・Wasm GC と BPMN の再読込で検証する。

## テスト計画

`npm test` でビルドした後に `node compat/functional-probes.mjs reviewRouting` で現在の動作を再現する。実装後は受け入れ条件を回帰テストに追加する。

## リスク

表示やルーティングの変更と既存ファイルの保存を別々に検証する。

## 変更履歴

CHANGES.md impact: yes

## 注記

[BPMN 2.0.2](https://www.omg.org/spec/BPMN/2.0.2/) · [端点解決の実装](../../internal/graph/graph.mbt#L34) · [機能カバレッジ監査](../../compat/functional-coverage.md)

- 2026-12-02: BPMN 2.0.2 §9.5.6 に沿って端点を検証。経路、ウェイポイント拡張、DI ラベル、別図面の保持と失敗時の原子性を確認。 [両バインディング・上流再読込](../../compat/conversation-routing.test.mjs) · [公開 MoonBit API](../../compat/public_api/consumer_test.mbt)
