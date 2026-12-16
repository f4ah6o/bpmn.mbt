///|
fn japanese_label_char(ch : Char) -> Bool {
  let code = ch.to_int()
  (0x2e80 <= code && code <= 0x9fff) ||
  (0xf900 <= code && code <= 0xfaff) ||
  (0xff01 <= code && code <= 0xffef) ||
  (0x20000 <= code && code <= 0x323af)
}

///|
fn punctuation_break(left : Char, right : Char) -> Bool {
  !"([{（［｛「『【〈《〔〖〘〚“‘".contains(left.to_string()) &&
  !")]}）］｝」』】〉》〕〗〙〛”’、。，．！？：；・…‥ー〜～々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ,.!?:;".contains(
    right.to_string(),
  )
}

///|
fn character_advance(ch : Char) -> Double {
  if ch.is_whitespace() && ch != '　' {
    return 0.33
  }
  match grapheme_class(ch) {
    Extend | ZWJ | SpacingMark | Control | Prepend => return 0.0
    _ => ()
  }
  match range_value(east_asian_width, ch.to_int(), 0) {
    1 => 0.5
    2 => 1.0
    _ =>
      if "ilI.,:;!|'".contains(ch.to_string()) {
        0.3
      } else if "MW@%".contains(ch.to_string()) {
        0.9
      } else {
        0.6
      }
  }
}

///|
fn cluster_advance(chars : ArrayView[Char]) -> Double {
  let mut total = 0.0
  let mut emoji = false
  let mut presentation = false
  let mut max_width = 0.0
  for ch in chars {
    let advance = character_advance(ch)
    total += advance
    max_width = max_width.max(advance)
    emoji = emoji || pictographic(ch)
    presentation = presentation ||
      ch.to_int() == 0xfe0f ||
      grapheme_class(ch) == ZWJ
  }
  if emoji && presentation {
    1.0
  } else if grapheme_class(chars[0]) == RegionalIndicator {
    1.0
  } else if grapheme_class(chars[0]) == L {
    max_width
  } else {
    total
  }
}

///|
priv struct LabelCluster {
  start : Int32
  end : Int32
  char : Char
  advance : Double
}

///|
fn paragraph_lines(
  paragraph : String,
  width : Double,
) -> Array[(String, Double)] {
  let chars = paragraph.trim().to_owned().to_array()
  if chars.is_empty() {
    return [("", 0.0)]
  }
  let clusters = grapheme_ranges(chars).map(fn(pair) {
    let (start, end) = pair
    {
      start,
      end,
      char: chars[start],
      advance: cluster_advance(chars[start:end]),
    }
  })
  let result = []
  let mut start = 0
  while start < clusters.length() {
    let mut stop = start
    let mut permitted = start
    let mut advance = 0.0
    while stop < clusters.length() {
      let next = clusters[stop]
      if stop > start && !next.char.is_whitespace() {
        let left = clusters[stop - 1].char
        let can_break = punctuation_break(left, next.char)
        if can_break &&
          (
            left.is_whitespace() ||
            japanese_label_char(left) ||
            japanese_label_char(next.char)
          ) {
          permitted = stop
        }
        if advance + next.advance > width + 1.0e-10 {
          if permitted > start {
            stop = permitted
            break
          }
          if can_break {
            break
          }
        }
      }
      advance += next.advance
      stop += 1
    }
    let mut end = stop
    while end > start && clusters[end - 1].char.is_whitespace() {
      end -= 1
    }
    let mut measured = 0.0
    for i = start; i < end; i = i + 1 {
      measured += clusters[i].advance
    }
    if end > start {
      result.push(
        (
          String::from_array(chars[clusters[start].start:clusters[end - 1].end]),
          measured,
        ),
      )
    }
    start = stop
    while start < clusters.length() && clusters[start].char.is_whitespace() {
      start += 1
    }
  }
  result
}

///|
priv struct LabelLine {
  text : String
  baseline : Double
  advance : Double
}

///|
priv struct LabelLayout {
  x : Double
  size : Double
  anchor : String
  style : LabelStyle
  rotation : Point?
  lines : Array[LabelLine]
}

///|
fn place_label(
  text : String,
  x : Double,
  y : Double,
  width : Double,
  style : LabelStyle,
  anchor~ : String = "middle",
  center_lines~ : Bool = false,
  rotation? : Point,
) -> LabelLayout {
  let size = label_font_size(style)
  let lines = []
  if text != "" {
    for
      paragraph in text
      .replace_all(old="\r\n", new="\n")
      .replace_all(old="\r", new="\n")
      .split("\n") {
      lines.append(
        paragraph_lines(paragraph.to_owned(), (width / size).max(0.0)),
      )
    }
  }
  let line_height = size * 1.25
  let baseline = if center_lines {
    y - (lines.length() - 1).to_double() * line_height / 2.0
  } else {
    y
  }
  let positioned = []
  for i, line in lines {
    let (text, advance) = line
    positioned.push({
      text,
      baseline: baseline + i.to_double() * line_height,
      advance: advance * size,
    })
  }
  { x, size, anchor, style, rotation, lines: positioned, }
}

///|
fn label_extent(label : LabelLayout, include_bounds : (Bounds) -> Unit) -> Unit {
  let size = label.size
  for line in label.lines {
    if line.text == "" {
      continue
    }
    // Allow for overhang and differences between fallback platform fonts.
    let advance = line.advance * 1.12
    let x = if label.anchor == "start" {
      label.x
    } else {
      label.x - advance / 2.0
    }
    let left = x - size * 0.2
    let top = line.baseline - size * 1.1
    let width = advance + size * 0.4
    let height = size * 1.5
    include_bounds(
      match label.rotation {
        Some(p) =>
          { x: p.x + top, y: p.y - left - width, width: height, height: width, }
        None => { x: left, y: top, width, height, }
      },
    )
  }
}

///|
fn shape_label(shape : Shape) -> LabelLayout {
  let b = shape.bounds
  let cx = b.x + b.width / 2.0
  let cy = b.y + b.height / 2.0
  let style = shape.label_style
  let size = label_font_size(style)
  if shape.label_bounds is Some(label) {
    place_label(
      shape.label,
      label.x + label.width / 2.0,
      label.y + size + 1.0,
      label.width,
      style,
    )
  } else if [
      "start", "end", "intermediate", "gateway", "boundary", "data", "store",
    ].contains(shape.kind) {
    place_label(
      shape.label,
      cx,
      b.y + b.height + 17.0,
      b.width.max(120.0),
      style,
    )
  } else if (
      (shape.pool_with_process || shape.kind == "lane") && shape.horizontal
    ) ||
    (shape.kind == "pool" && !shape.pool_with_process && !shape.horizontal) {
    let x = if shape.kind == "pool" && !shape.pool_with_process {
      cx
    } else {
      b.x + pool_header(shape) / 2.0 + 3.0
    }
    place_label(shape.label, 0.0, 0.0, b.height - 16.0, style, rotation={
      x,
      y: cy,
    })
  } else if (shape.kind == "pool" && shape.pool_with_process) ||
    shape.kind == "lane" {
    place_label(
      shape.label,
      cx,
      b.y + pool_header(shape) / 2.0 + size / 3.0,
      b.width - 16.0,
      style,
      center_lines=true,
    )
  } else if shape.kind == "participant-band" &&
    shape.markers.contains("parallel") {
    place_label(
      shape.label,
      cx,
      b.y + (b.height - 16.0).max(size) / 2.0 + size / 3.0,
      b.width - 16.0,
      style,
      center_lines=true,
    )
  } else if shape.kind == "annotation" {
    place_label(
      shape.label,
      b.x + 8.0,
      b.y + size + 3.0,
      b.width - 16.0,
      style,
      anchor="start",
    )
  } else {
    let center_lines = !shape.expanded
    let baseline = if center_lines { cy + size / 3.0 } else { b.y + 21.0 }
    place_label(shape.label, cx, baseline, b.width - 16.0, style, center_lines~)
  }
}

///|
fn edge_label(edge : Edge) -> LabelLayout {
  let style = edge.label_style
  if edge.label_bounds is Some(label) {
    place_label(
      edge.label,
      label.x + label.width / 2.0,
      label.y + label_font_size(style) + 1.0,
      label.width,
      style,
    )
  } else {
    if edge.label == "" {
      return place_label("", 0.0, 0.0, 144.0, style)
    }
    // Anchor by distance along the polyline, independently of how many
    // waypoints an editor inserted. Reserve room for message envelopes.
    let (center, vertical) = polyline_midpoint(edge.points).unwrap_or(
      ({ x: 0.0, y: 0.0, }, false),
    )
    let envelope = edge.kind == "message" && edge.marker != ""
    if vertical {
      place_label(
        edge.label,
        center.x + (if envelope { 16.0 } else { 8.0 }),
        center.y + label_font_size(style) / 3.0,
        144.0,
        style,
        anchor="start",
        center_lines=true,
      )
    } else {
      let layout = place_label(
        edge.label,
        center.x,
        center.y - (if envelope { 14.0 } else { 8.0 }),
        144.0,
        style,
      )
      let shift = (layout.lines.length() - 1).to_double() * layout.size * 1.25
      {
        ..layout,
        lines: layout.lines.map(line => {
          ..line,
          baseline: line.baseline - shift,
        }),
      }
    }
  }
}
