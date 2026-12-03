///|
test "Unicode 17.0 extended grapheme boundaries" {
  assert_eq(grapheme_conformance.length(), 766)
  for (line, code_points, expected) in grapheme_conformance {
    let chars = code_points.map(i => i.unsafe_to_char())
    let actual = [0]
    for (_, end) in grapheme_ranges(chars) {
      actual.push(end)
    }
    assert_eq((line, actual), (line, expected))
  }
}
