///|
fn pool_header(shape : Shape) -> Double {
  let span = if shape.horizontal {
    shape.bounds.width
  } else {
    shape.bounds.height
  }
  28.0.min(span / 2.0)
}

///|
// A choreography participant shares the two outside rounded corners
// with its activity. Keep the inner band seam straight. Use the authored
// rectangle for the fill, then square off its inner half before stroking.
fn svg_participant_band(out : StringBuilder, shape : Shape) -> Unit {
  let box = shape.bounds
  let top = shape.band_kind.has_prefix("top")
  let bottom = shape.band_kind.has_prefix("bottom")
  let cx = box.x + box.width / 2.0
  let cy = box.y + box.height / 2.0
  if top || bottom {
    let r = 8.0.min(box.width / 2.0).min(box.height / 2.0)
    svg_rect(out, box, " rx=\"" + r.to_string() + "\" stroke=\"none\"")
    let w = box.width.to_string()
    let h = box.height.to_string()
    let x = box.x.to_string()
    let y = if top { box.y } else { box.y + box.height }
    out.write_string(
      "<g transform=\"translate(" +
      x +
      " " +
      y.to_string() +
      ")" +
      (if top { "" } else { " scale(1 -1)" }) +
      "\">" +
      "<path d=\"M0 " +
      (box.height / 2.0).to_string() +
      "H" +
      w +
      "V" +
      h +
      "H0Z\" stroke=\"none\"/>" +
      "<path d=\"M0 " +
      h +
      "V" +
      r.to_string() +
      "Q0 0 " +
      r.to_string() +
      " 0H" +
      (box.width - r).to_string() +
      "Q" +
      w +
      " 0 " +
      w +
      " " +
      r.to_string() +
      "V" +
      h +
      "Z\" fill=\"none\"/></g>",
    )
  } else {
    svg_rect(out, box, "")
  }
  if shape.band_message == "" {
    return
  }
  // A middle band has adjacent bands above and below it. Link its
  // envelope at the side so the leader does not cross other labels.
  let (anchor_x, anchor_y, dx, dy) = if top {
    (cx, box.y, 0.0, -20.0)
  } else if bottom {
    (cx, box.y + box.height, 0.0, 20.0)
  } else {
    (box.x + box.width, cy, 24.0, 0.0)
  }
  let filled = shape.band_kind.has_suffix("non_initiating")
  let delta = dx.to_string() + " " + dy.to_string()
  out.write_string(
    "<g transform=\"translate(" +
    anchor_x.to_string() +
    " " +
    anchor_y.to_string() +
    ")\"><path d=\"M0 0L" +
    delta +
    "\" stroke-dasharray=\"3 3\"/><g transform=\"translate(" +
    delta +
    ")\"><path d=\"M-9-6H9V6H-9Z\" fill=\"" +
    (if filled { "currentColor" } else { "white" }) +
    "\"/><path d=\"M-9-6L0 1 9-6\" fill=\"none\" stroke=\"" +
    (if filled { "white" } else { "currentColor" }) +
    "\"/></g></g>",
  )
}

///|
// Only the middle of a choreography body is available to its label.
// Index by DI identity, as the same participant may occur many times.
fn shape_labels(shapes : Array[Shape]) -> Array[LabelLayout] {
  let bands : Map[String, Array[Shape]] = Map([])
  for shape in shapes {
    if shape.kind == "participant-band" && shape.band_owner != "" {
      let group = bands.get(shape.band_owner).unwrap_or([])
      group.push(shape)
      bands[shape.band_owner] = group
    }
  }
  shapes.map(shape => {
    if shape.kind == "choreography" &&
      shape.label_bounds is None &&
      bands.get(shape.di_id) is Some(group) {
      let box = shape.bounds
      let mut top = box.y
      let mut bottom = box.y + box.height
      for band in group {
        let b = band.bounds
        if band.band_kind.has_prefix("top") ||
          (
            band.band_kind.has_prefix("middle") &&
            b.y + b.height / 2.0 < box.y + box.height / 2.0
          ) {
          top = top.max(b.y + b.height)
        } else {
          bottom = bottom.min(b.y)
        }
      }
      if !shape.markers.is_empty() ||
        (shape.symbol == "SubChoreography" && !shape.expanded) {
        bottom -= 16.0
      }
      if bottom > top {
        return shape_label({
          ..shape,
          bounds: { ..box, y: top, height: bottom - top, },
        })
      }
    }
    shape_label(shape)
  })
}
