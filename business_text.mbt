///|
fn bf_size(options : Json) -> Int32 {
  match @schema.get(options, "fontSize") {
    Number(n, ..) if n >= 10 && n <= 24 => n.to_int()
    _ => 14
  }
}

///|
fn bf_japanese(options : Json) -> Bool {
  @schema.string(@schema.get(options, "locale")) == "ja"
}

///|
fn bf_title_lines(names : Array[String], size : Int32) -> Array[String] {
  let lines = []
  let limit = 184 / size
  for name in names {
    let mut line = ""
    let mut count = 0
    for c in name {
      if c == '\n' || count >= limit {
        lines.push(line)
        line = ""
        count = 0
      }
      if c != '\n' {
        line += c.to_string()
        count += 1
      }
    }
    lines.push(line)
  }
  lines
}

///|
fn bf_text_layout(
  doc : Document,
  nodes : Array[ViewNode],
  edges : Array[ViewEdge],
  options : Json,
  height : Int32,
) -> Int32 {
  let size = bf_size(options)
  let rows : Map[Int32, Int32] = {}
  for n in nodes {
    let group = n.members.length() > 1
    let names = if group {
      n.members.map(fn(id) {
        doc
        .lookup(id)
        .map(fn(e) { e.node.get("name").unwrap_or(id) })
        .unwrap_or(id)
      })
    } else {
      [n.name]
    }
    if group {
      for name in names {
        n.steps.push(name)
      }
    }
    let count = n.steps.length()
    n.label = if !bf_japanese(options) {
      ""
    } else if group || n.kind == "subProcess" {
      "サブプロセス · \{count}手順"
    } else {
      match n.kind {
        "startEvent" => "開始"
        "endEvent" => "終了"
        "serviceTask" => "サービスタスク"
        "sendTask" => "送信"
        "receiveTask" => "受信"
        "manualTask" => "手作業"
        "userTask" => "ユーザータスク"
        "scriptTask" => "スクリプト"
        "businessRuleTask" => "業務ルール"
        "dataStoreReference" => "データストア"
        "dataObjectReference" | "dataObject" =>
          match n.medium {
            "paper" => "紙書類"
            "electronic" => "電子ファイル"
            _ => "資料"
          }
        "parallelGateway" => "並列"
        "exclusiveGateway" => "分岐"
        "inclusiveGateway" => "包含分岐"
        "intermediateCatchEvent" => "中間受信"
        "intermediateThrowEvent" => "中間送信"
        "boundaryEvent" => "境界イベント"
        _ => "作業"
      }
    }
    if bf_japanese(options) ||
      @schema.get(options, "fontSize") is Number(_) ||
      @schema.get(options, "wrapTitles") is True {
      n.lines = bf_title_lines(names, size)
      let needed = 38 +
        n.lines.length() * (size + 5) +
        (if group || n.kind == "subProcess" { 30 } else { 0 })
      if needed > 100 && needed - 100 > rows.get(n.y).unwrap_or(0) {
        rows[n.y] = needed - 100
      }
    }
  }
  fn shift(y : Int32) -> Int32 {
    let mut result = y
    for top, extra in rows {
      if y >= top + 100 {
        result += extra
      } else if y > top {
        result += ((y - top) * extra + 50) / 100
      }
    }
    result
  }
  for n in nodes {
    n.height = 100 + rows.get(n.y).unwrap_or(0)
    n.y = shift(n.y)
  }
  for e in edges {
    if bf_japanese(options) && e.name == "" {
      e.caption = match e.kind {
        "dataInputAssociation" => "読込"
        "dataOutputAssociation" => "保存"
        _ => ""
      }
    }
    for p in e.points {
      p[1] = shift(p[1])
    }
    if e.anchor.length() >= 2 {
      e.anchor[1] = shift(e.anchor[1])
    }
  }
  shift(height)
}
