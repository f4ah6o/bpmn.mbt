///|
#derive(Eq)
priv enum GraphemeClass {
  Other
  CR
  LF
  Control
  Extend
  ZWJ
  RegionalIndicator
  Prepend
  SpacingMark
  L
  V
  T
  LV
  LVT
}

///|
#derive(Eq)
priv enum ConjunctClass {
  InNone
  InConsonant
  InExtend
  InLinker
}

///|
fn[T] range_value(
  table : Array[(Int32, Int32, T)],
  code : Int32,
  default : T,
) -> T {
  let mut low = 0
  let mut high = table.length()
  while low < high {
    let middle = (low + high) / 2
    let (first, last, value) = table[middle]
    if code < first {
      high = middle
    } else if code > last {
      low = middle + 1
    } else {
      return value
    }
  }
  default
}

///|
fn grapheme_class(ch : Char) -> GraphemeClass {
  let code = ch.to_int()
  if 0xac00 <= code && code <= 0xd7a3 {
    if (code - 0xac00) % 28 == 0 {
      LV
    } else {
      LVT
    }
  } else {
    range_value(grapheme_break, code, Other)
  }
}

///|
fn grapheme_control(kind : GraphemeClass) -> Bool {
  kind is (CR | LF | Control)
}

///|
fn pictographic(ch : Char) -> Bool {
  range_value(extended_pictographic, ch.to_int(), false)
}

///|
fn conjunct_class(ch : Char) -> ConjunctClass {
  range_value(indic_conjunct, ch.to_int(), InNone)
}

///|
fn conjunct_continues(chars : Array[Char], index : Int32) -> Bool {
  let mut linker = false
  for i = index - 1; i >= 0; i = i - 1 {
    match conjunct_class(chars[i]) {
      InLinker => linker = true
      InExtend => ()
      InConsonant => return linker
      InNone => return false
    }
  }
  false
}

///|
fn pictograph_continues(chars : Array[Char], index : Int32) -> Bool {
  for i = index - 2; i >= 0; i = i - 1 {
    if grapheme_class(chars[i]) != Extend {
      return pictographic(chars[i])
    }
  }
  false
}

///|
fn grapheme_boundary(
  chars : Array[Char],
  index : Int32,
  left : GraphemeClass,
  right : GraphemeClass,
  regional_count : Int32,
) -> Bool {
  // Ordered extended grapheme boundary rules from Unicode 17.0 UAX #29.
  if left == CR && right == LF {
    false
  } else if grapheme_control(left) || grapheme_control(right) {
    true
  } else if (left == L && right is (L | V | LV | LVT)) ||
    (left is (LV | V) && right is (V | T)) ||
    (left is (LVT | T) && right == T) {
    false
  } else if right is (Extend | ZWJ | SpacingMark) || left == Prepend {
    false
  } else if conjunct_class(chars[index]) == InConsonant &&
    conjunct_continues(chars, index) {
    false
  } else if left == ZWJ &&
    pictographic(chars[index]) &&
    pictograph_continues(chars, index) {
    false
  } else {
    !(right == RegionalIndicator && regional_count % 2 == 1)
  }
}

///|
fn grapheme_ranges(chars : Array[Char]) -> Array[(Int32, Int32)] {
  if chars.is_empty() {
    return []
  }
  let ranges = []
  let mut start = 0
  let mut left = grapheme_class(chars[0])
  let mut regional_count = if left == RegionalIndicator { 1 } else { 0 }
  for index = 1; index < chars.length(); index = index + 1 {
    let right = grapheme_class(chars[index])
    if grapheme_boundary(chars, index, left, right, regional_count) {
      ranges.push((start, index))
      start = index
    }
    regional_count = if right == RegionalIndicator {
      regional_count + 1
    } else {
      0
    }
    left = right
  }
  ranges.push((start, chars.length()))
  ranges
}
