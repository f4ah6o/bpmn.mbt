///|
/// Transition track kinds (M02)
#derive(Eq, ToJson)
pub(all) enum TrackKind {
  Enter
  Exit
  Move
  Resize
  FadeIn
  FadeOut
  EdgeReroute
  LabelMove
  Highlight
  ViewBox
  GroupExpand
  GroupCollapse
}

///|
/// Individual element transition track between Scene A and Scene B (M02)
#derive(ToJson)
pub(all) struct TransitionTrack {
  element_id : String
  di_key : String
  kind : TrackKind
  from_bounds : Bounds?
  to_bounds : Bounds?
  from_points : Array[Point]
  to_points : Array[Point]
  from_opacity : Double
  to_opacity : Double
  delay_ms : Int
  duration_ms : Int
  easing : String
}

///|
/// Planned transition between two SceneGraphs (M02)
#derive(ToJson)
pub(all) struct TransitionPlan {
  from_viewport : Bounds
  to_viewport : Bounds
  tracks : Array[TransitionTrack]
  total_duration_ms : Int
}

///|
/// Resample a polyline to `target_count` evenly spaced points along arc length (M02 Edge Animation).
/// Prevents morphing mismatched polyline point counts directly.
pub fn normalize_polyline(
  points : Array[Point],
  target_count : Int,
) -> Array[Point] {
  if target_count <= 0 || points.length() == 0 {
    return []
  }
  if points.length() == 1 || target_count == 1 {
    let out : Array[Point] = []
    for _ in 0..<target_count {
      out.push(points[0])
    }
    return out
  }
  if points.length() == target_count {
    return points.copy()
  }
  let cum : Array[Double] = [0.0]
  let mut total = 0.0
  for i in 1..<points.length() {
    let dx = points[i].x - points[i - 1].x
    let dy = points[i].y - points[i - 1].y
    total += @math.hypot(dx, dy)
    cum.push(total)
  }
  let out : Array[Point] = []
  if total <= 0.0001 {
    for _ in 0..<target_count {
      out.push(points[0])
    }
    return out
  }
  for k in 0..<target_count {
    let dist = total * k.to_double() / (target_count - 1).to_double()
    let mut seg = 0
    while seg + 1 < cum.length() - 1 && cum[seg + 1] < dist {
      seg += 1
    }
    let seg_len = cum[seg + 1] - cum[seg]
    let t = if seg_len > 0.0001 { (dist - cum[seg]) / seg_len } else { 0.0 }
    let p0 = points[seg]
    let p1 = points[seg + 1]
    out.push({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t })
  }
  out
}

///|
fn bounds_moved(a : Bounds, b : Bounds) -> Bool {
  (a.x - b.x).abs() > 0.5 || (a.y - b.y).abs() > 0.5
}

///|
fn bounds_resized(a : Bounds, b : Bounds) -> Bool {
  (a.width - b.width).abs() > 0.5 || (a.height - b.height).abs() > 0.5
}

///|
fn points_differ(a : Array[Point], b : Array[Point]) -> Bool {
  if a.length() != b.length() {
    return true
  }
  for i in 0..<a.length() {
    if (a[i].x - b[i].x).abs() > 0.5 || (a[i].y - b[i].y).abs() > 0.5 {
      return true
    }
  }
  false
}

///|
fn scene_key(id : String, di_key : String) -> String {
  if di_key != "" { id + "::" + di_key } else { id }
}

///|
/// Plan transitions between Scene A and Scene B using Semantic ID + DI Key matching (M02)
pub fn plan_transition(
  scene_a : SceneGraph,
  scene_b : SceneGraph,
  options~ : AnimationOptions = AnimationOptions::default(),
) -> TransitionPlan {
  let tracks : Array[TransitionTrack] = []
  let dur = if options.reduced_motion {
    1
  } else {
    @cmp.maximum(1, (options.duration_ms.to_double() / options.speed).to_int())
  }
  let fade_dur = @cmp.maximum(1, dur * 3 / 5)
  let delay = options.delay_ms
  let easing = options.easing

  let a_nodes : Map[String, SceneNode] = Map([])
  for n in scene_a.nodes {
    a_nodes[scene_key(n.id, n.di_key)] = n
  }
  let b_nodes : Map[String, SceneNode] = Map([])
  for n in scene_b.nodes {
    b_nodes[scene_key(n.id, n.di_key)] = n
  }

  let mut max_end = delay + dur

  // Viewport transition
  if bounds_moved(scene_a.viewport, scene_b.viewport) ||
    bounds_resized(scene_a.viewport, scene_b.viewport) {
    tracks.push({
      element_id: "__viewport__",
      di_key: "",
      kind: ViewBox,
      from_bounds: Some(scene_a.viewport),
      to_bounds: Some(scene_b.viewport),
      from_points: [],
      to_points: [],
      from_opacity: 1.0,
      to_opacity: 1.0,
      delay_ms: delay,
      duration_ms: dur,
      easing,
    })
  }

  // Node transitions
  let mut idx = 0
  for key, bn in b_nodes {
    let stagger = if options.reduced_motion { 0 } else { (idx % 6) * options.stagger_ms / 4 }
    idx += 1
    match a_nodes.get(key) {
      None => {
        if bn.visible {
          tracks.push({
            element_id: bn.id,
            di_key: bn.di_key,
            kind: Enter,
            from_bounds: Some(bn.bounds),
            to_bounds: Some(bn.bounds),
            from_points: [],
            to_points: [],
            from_opacity: 0.0,
            to_opacity: bn.opacity,
            delay_ms: delay + stagger,
            duration_ms: fade_dur,
            easing,
          })
          max_end = @cmp.maximum(max_end, delay + stagger + fade_dur)
        }
      }
      Some(an) => {
        if !an.visible && bn.visible {
          tracks.push({
            element_id: bn.id,
            di_key: bn.di_key,
            kind: FadeIn,
            from_bounds: Some(an.bounds),
            to_bounds: Some(bn.bounds),
            from_points: [],
            to_points: [],
            from_opacity: 0.0,
            to_opacity: bn.opacity,
            delay_ms: delay + stagger,
            duration_ms: fade_dur,
            easing,
          })
        } else if an.visible && !bn.visible {
          tracks.push({
            element_id: bn.id,
            di_key: bn.di_key,
            kind: FadeOut,
            from_bounds: Some(an.bounds),
            to_bounds: Some(bn.bounds),
            from_points: [],
            to_points: [],
            from_opacity: an.opacity,
            to_opacity: 0.0,
            delay_ms: delay,
            duration_ms: fade_dur,
            easing,
          })
        } else if an.visible && bn.visible {
          if !an.expanded && bn.expanded && bn.collapsible {
            tracks.push({
              element_id: bn.id,
              di_key: bn.di_key,
              kind: GroupExpand,
              from_bounds: Some(an.bounds),
              to_bounds: Some(bn.bounds),
              from_points: [],
              to_points: [],
              from_opacity: an.opacity,
              to_opacity: bn.opacity,
              delay_ms: delay,
              duration_ms: dur,
              easing,
            })
          } else if an.expanded && !bn.expanded && bn.collapsible {
            tracks.push({
              element_id: bn.id,
              di_key: bn.di_key,
              kind: GroupCollapse,
              from_bounds: Some(an.bounds),
              to_bounds: Some(bn.bounds),
              from_points: [],
              to_points: [],
              from_opacity: an.opacity,
              to_opacity: bn.opacity,
              delay_ms: delay,
              duration_ms: dur,
              easing,
            })
          } else {
            if bounds_moved(an.bounds, bn.bounds) {
              tracks.push({
                element_id: bn.id,
                di_key: bn.di_key,
                kind: Move,
                from_bounds: Some(an.bounds),
                to_bounds: Some(bn.bounds),
                from_points: [],
                to_points: [],
                from_opacity: an.opacity,
                to_opacity: bn.opacity,
                delay_ms: delay,
                duration_ms: dur,
                easing,
              })
            }
            if bounds_resized(an.bounds, bn.bounds) {
              tracks.push({
                element_id: bn.id,
                di_key: bn.di_key,
                kind: Resize,
                from_bounds: Some(an.bounds),
                to_bounds: Some(bn.bounds),
                from_points: [],
                to_points: [],
                from_opacity: an.opacity,
                to_opacity: bn.opacity,
                delay_ms: delay,
                duration_ms: dur,
                easing,
              })
            }
          }
          if (an.opacity - bn.opacity).abs() > 0.05 || an.focused != bn.focused {
            tracks.push({
              element_id: bn.id,
              di_key: bn.di_key,
              kind: Highlight,
              from_bounds: Some(an.bounds),
              to_bounds: Some(bn.bounds),
              from_points: [],
              to_points: [],
              from_opacity: an.opacity,
              to_opacity: bn.opacity,
              delay_ms: delay,
              duration_ms: fade_dur,
              easing,
            })
          }
          match (an.label_bounds, bn.label_bounds) {
            (Some(al), Some(bl)) if bounds_moved(al, bl) =>
              tracks.push({
                element_id: bn.id,
                di_key: bn.di_key,
                kind: LabelMove,
                from_bounds: Some(al),
                to_bounds: Some(bl),
                from_points: [],
                to_points: [],
                from_opacity: 1.0,
                to_opacity: 1.0,
                delay_ms: delay,
                duration_ms: dur,
                easing,
              })
            _ => ()
          }
        }
      }
    }
  }

  for key, an in a_nodes {
    if !b_nodes.contains(key) && an.visible {
      tracks.push({
        element_id: an.id,
        di_key: an.di_key,
        kind: Exit,
        from_bounds: Some(an.bounds),
        to_bounds: Some(an.bounds),
        from_points: [],
        to_points: [],
        from_opacity: an.opacity,
        to_opacity: 0.0,
        delay_ms: delay,
        duration_ms: fade_dur,
        easing,
      })
    }
  }

  // Edge transitions with polyline normalization
  let a_edges : Map[String, SceneEdge] = Map([])
  for e in scene_a.edges {
    a_edges[scene_key(e.id, e.di_key)] = e
  }
  let b_edges : Map[String, SceneEdge] = Map([])
  for e in scene_b.edges {
    b_edges[scene_key(e.id, e.di_key)] = e
  }

  for key, be in b_edges {
    match a_edges.get(key) {
      None =>
        if be.visible {
          tracks.push({
            element_id: be.id,
            di_key: be.di_key,
            kind: Enter,
            from_bounds: None,
            to_bounds: None,
            from_points: be.points,
            to_points: be.points,
            from_opacity: 0.0,
            to_opacity: be.opacity,
            delay_ms: delay,
            duration_ms: fade_dur,
            easing,
          })
        }
      Some(ae) =>
        if !ae.visible && be.visible {
          tracks.push({
            element_id: be.id,
            di_key: be.di_key,
            kind: FadeIn,
            from_bounds: None,
            to_bounds: None,
            from_points: be.points,
            to_points: be.points,
            from_opacity: 0.0,
            to_opacity: be.opacity,
            delay_ms: delay,
            duration_ms: fade_dur,
            easing,
          })
        } else if ae.visible && !be.visible {
          tracks.push({
            element_id: be.id,
            di_key: be.di_key,
            kind: FadeOut,
            from_bounds: None,
            to_bounds: None,
            from_points: ae.points,
            to_points: ae.points,
            from_opacity: ae.opacity,
            to_opacity: 0.0,
            delay_ms: delay,
            duration_ms: fade_dur,
            easing,
          })
        } else if ae.visible && be.visible && points_differ(ae.points, be.points) {
          let count = @cmp.maximum(ae.points.length(), be.points.length())
          tracks.push({
            element_id: be.id,
            di_key: be.di_key,
            kind: EdgeReroute,
            from_bounds: None,
            to_bounds: None,
            from_points: normalize_polyline(ae.points, count),
            to_points: normalize_polyline(be.points, count),
            from_opacity: ae.opacity,
            to_opacity: be.opacity,
            delay_ms: delay,
            duration_ms: dur,
            easing,
          })
        }
    }
  }
  for key, ae in a_edges {
    if !b_edges.contains(key) && ae.visible {
      tracks.push({
        element_id: ae.id,
        di_key: ae.di_key,
        kind: Exit,
        from_bounds: None,
        to_bounds: None,
        from_points: ae.points,
        to_points: ae.points,
        from_opacity: ae.opacity,
        to_opacity: 0.0,
        delay_ms: delay,
        duration_ms: fade_dur,
        easing,
      })
    }
  }

  {
    from_viewport: scene_a.viewport,
    to_viewport: scene_b.viewport,
    tracks,
    total_duration_ms: max_end,
  }
}

///|
/// M05 — Playback step produced by executing the existing Simulator
#derive(ToJson)
pub(all) struct PlaybackStep {
  step_index : Int
  token : Int32
  from_id : String?
  to_id : String?
  via_flow : String?
  action : String
  active_nodes : Array[String]
  completed_nodes : Array[String]
  waiting_nodes : Array[String]
  start_ms : Int
  duration_ms : Int
}

///|
/// M05 — Full simulation playback trace derived from existing Simulator
#derive(ToJson)
pub(all) struct PlaybackTrace {
  process_id : String
  steps : Array[PlaybackStep]
  total_duration_ms : Int
  truncated : Bool
  diagnostics : Array[Diagnostic]
}

///|
fn find_first_simulatable_process(doc : Document) -> (String, String?)? {
  for entry in doc.entries {
    if entry.kind == "bpmn:Process" {
      if entry.id() is Some(pid) {
        let starts = @model_ops.children_of(doc, entry, "StartEvent")
        if starts.length() > 0 {
          return Some((pid, starts[0].id()))
        }
      }
    }
  }
  None
}

///|
/// Generate a deterministic PlaybackTrace using the existing Simulator (M05).
/// Never implements a parallel BPMN execution engine.
pub fn build_playback_trace(
  doc : Document,
  scenario~ : Map[String, String] = Map([]),
  max_steps~ : Int = 100,
  step_duration_ms~ : Int = 800,
) -> PlaybackTrace {
  guard find_first_simulatable_process(doc) is Some((process_id, start_id)) else {
    return {
      process_id: "",
      steps: [],
      total_duration_ms: 0,
      truncated: false,
      diagnostics: [],
    }
  }
  let sim = try {
    Simulator::new(doc, process_id, start_id?)
  } catch {
    @model.Failure::Failure(diag) =>
      return {
        process_id,
        steps: [],
        total_duration_ms: 0,
        truncated: false,
        diagnostics: [diag],
      }
  }

  let steps : Array[PlaybackStep] = []
  let completed : Array[String] = []
  let diagnostics : Array[Diagnostic] = []
  let cap = @cmp.maximum(1, @cmp.minimum(max_steps, 500))
  let dur = @cmp.maximum(100, step_duration_ms)
  let mut time_ms = 0
  let mut prev_transition_count = 0

  // Record initial start token
  let init_state = sim.state()
  for t in init_state.transitions {
    steps.push({
      step_index: steps.length(),
      token: t.token,
      from_id: t.from,
      to_id: t.to,
      via_flow: t.via,
      action: t.action,
      active_nodes: init_state.tokens.map(fn(tok) { tok.at }),
      completed_nodes: completed.copy(),
      waiting_nodes: [],
      start_ms: time_ms,
      duration_ms: dur / 2,
    })
    time_ms += dur / 2
  }
  prev_transition_count = init_state.transitions.length()

  let mut truncated = false
  let mut guard_iter = 0
  while !sim.tokens.is_empty() && guard_iter < cap {
    guard_iter += 1
    let current_tok = sim.tokens[0]
    let chosen_flow : String? = match scenario.get(current_tok.at) {
      Some(c) => Some(c)
      None =>
        match doc.lookup(current_tok.at) {
          Some(node_entry) if node_entry.kind == "bpmn:ExclusiveGateway" ||
            node_entry.kind == "bpmn:InclusiveGateway" => {
            let def_flow = @model_ops.node_ref(doc, node_entry, "default")
            if def_flow != "" {
              Some(def_flow)
            } else {
              // Pick first outgoing sequenceFlow if conditional flows exist
              let mut first_out : String? = None
              for child in node_entry.node.children() {
                if child.name_part == "outgoing" {
                  let fid = child.text().trim(chars=" \t\r\n").to_owned()
                  if fid != "" {
                    first_out = Some(fid)
                    break
                  }
                }
              }
              first_out
            }
          }
          _ => None
        }
    }
    let state_after = try {
      sim.step(serial=current_tok.serial, choice?=chosen_flow, trigger=false)
    } catch {
      @model.Failure::Failure(diag) => {
        diagnostics.push(diag)
        break
      }
    }
    // Check if waiting on catch event / receive task; if so, record waiting step and then trigger
    let is_waiting = state_after.diagnostics.any(fn(d) {
      d.code == "simulation-waiting"
    })
    let state_final = if is_waiting {
      steps.push({
        step_index: steps.length(),
        token: current_tok.serial,
        from_id: Some(current_tok.at),
        to_id: Some(current_tok.at),
        via_flow: None,
        action: "waiting",
        active_nodes: state_after.tokens.map(fn(tok) { tok.at }),
        completed_nodes: completed.copy(),
        waiting_nodes: [current_tok.at],
        start_ms: time_ms,
        duration_ms: dur / 2,
      })
      time_ms += dur / 2
      try {
        sim.step(serial=current_tok.serial, choice?=chosen_flow, trigger=true)
      } catch {
        @model.Failure::Failure(diag) => {
          diagnostics.push(diag)
          break
        }
      }
    } else {
      state_after
    }

    if state_final.diagnostics.length() > 0 {
      for d in state_final.diagnostics {
        diagnostics.push(d)
      }
      if state_final.transitions.length() == prev_transition_count {
        break
      }
    }

    if !completed.contains(current_tok.at) {
      completed.push(current_tok.at)
    }

    let new_count = state_final.transitions.length()
    if new_count == prev_transition_count {
      // Token may be waiting at a join; try next token if available
      if sim.tokens.length() > 1 {
        let mut progressed = false
        for ti in 1..<sim.tokens.length() {
          let alt = sim.tokens[ti]
          let alt_choice = scenario.get(alt.at)
          let alt_res = try {
            sim.step(serial=alt.serial, choice?=alt_choice, trigger=true)
          } catch {
            _ => continue
          }
          if alt_res.transitions.length() > prev_transition_count {
            if !completed.contains(alt.at) {
              completed.push(alt.at)
            }
            for k in prev_transition_count..<alt_res.transitions.length() {
              let tr = alt_res.transitions[k]
              steps.push({
                step_index: steps.length(),
                token: tr.token,
                from_id: tr.from,
                to_id: tr.to,
                via_flow: tr.via,
                action: tr.action,
                active_nodes: alt_res.tokens.map(fn(tok) { tok.at }),
                completed_nodes: completed.copy(),
                waiting_nodes: [],
                start_ms: time_ms,
                duration_ms: dur,
              })
            }
            time_ms += dur
            prev_transition_count = alt_res.transitions.length()
            progressed = true
            break
          }
        }
        if !progressed {
          break
        }
      } else {
        break
      }
    } else {
      for k in prev_transition_count..<new_count {
        let tr = state_final.transitions[k]
        steps.push({
          step_index: steps.length(),
          token: tr.token,
          from_id: tr.from,
          to_id: tr.to,
          via_flow: tr.via,
          action: tr.action,
          active_nodes: state_final.tokens.map(fn(tok) { tok.at }),
          completed_nodes: completed.copy(),
          waiting_nodes: [],
          start_ms: time_ms,
          duration_ms: dur,
        })
      }
      time_ms += dur
      prev_transition_count = new_count
    }
  }

  if !sim.tokens.is_empty() && guard_iter >= cap {
    truncated = true
  }

  {
    process_id,
    steps,
    total_duration_ms: time_ms,
    truncated,
    diagnostics,
  }
}

///|
/// M06 — Gateway branch candidate for conditional path highlighting
#derive(ToJson)
pub(all) struct GatewayBranch {
  gateway_id : String
  gateway_type : String
  flow_id : String
  target_id : String
  label : String
  condition_expr : String
  is_default : Bool
}

///|
/// Extract all gateway outgoing branches for interactive path selection (M06)
pub fn extract_gateway_branches(scene : SceneGraph) -> Array[GatewayBranch] {
  let branches : Array[GatewayBranch] = []
  let node_map : Map[String, SceneNode] = Map([])
  for n in scene.nodes {
    node_map[n.id] = n
  }
  for e in scene.edges {
    if e.source_id is Some(src) && e.target_id is Some(tgt) {
      if node_map.get(src) is Some(gw) && gw.kind == "gateway" {
        branches.push({
          gateway_id: src,
          gateway_type: gw.bpmn_type,
          flow_id: e.id,
          target_id: tgt,
          label: e.label,
          condition_expr: e.condition_expr,
          is_default: e.is_default,
        })
      }
    }
  }
  branches
}

///|
/// M07 — Animated BPMN Diff entry derived from @diff.diff_detailed
#derive(ToJson)
pub(all) struct DiffAnimationEntry {
  id : String
  change_kind : String // added | removed | moved | resized | renamed | reconnected | changed_type | changed_lane | unchanged
  label_before : String
  label_after : String
  bounds_before : Bounds?
  bounds_after : Bounds?
  detail : String
}

///|
/// M07 — Full diff animation plan between before and after BPMN Documents
#derive(ToJson)
pub(all) struct DiffAnimationPlan {
  scene_before : SceneGraph
  scene_after : SceneGraph
  entries : Array[DiffAnimationEntry]
  added_count : Int
  removed_count : Int
  modified_count : Int
  unchanged_count : Int
}

///|
/// Build an Animated Diff Plan using existing @diff.diff_detailed (M07).
/// Never guesses identity across mismatched IDs.
pub fn build_diff_animation(
  before : Document,
  after : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> DiffAnimationPlan raise Failure {
  let scene_before = build_scene(before, options~)
  let scene_after = build_scene(after, options~)
  let detailed = @diff.diff_detailed(before, after)

  let before_map : Map[String, SceneNode] = Map([])
  for n in scene_before.nodes {
    before_map[n.id] = n
  }
  let after_map : Map[String, SceneNode] = Map([])
  for n in scene_after.nodes {
    after_map[n.id] = n
  }

  let semantic_props : Map[String, Array[String]] = Map([])
  for ch in detailed.semantic {
    let arr = semantic_props.get(ch.id).unwrap_or([])
    arr.push(ch.property)
    semantic_props[ch.id] = arr
  }
  let geom_props : Map[String, Array[String]] = Map([])
  for ch in detailed.geometry {
    let arr = geom_props.get(ch.id).unwrap_or([])
    arr.push(ch.property)
    geom_props[ch.id] = arr
  }

  let entries : Array[DiffAnimationEntry] = []
  let mut added_count = 0
  let mut removed_count = 0
  let mut modified_count = 0
  let mut unchanged_count = 0
  let seen : Map[String, Bool] = Map([])

  for n in scene_after.nodes {
    seen[n.id] = true
    if detailed.added.contains(n.id) || !before_map.contains(n.id) {
      added_count += 1
      entries.push({
        id: n.id,
        change_kind: "added",
        label_before: "",
        label_after: n.label,
        bounds_before: None,
        bounds_after: Some(n.bounds),
        detail: "Added " + n.bpmn_type,
      })
    } else if before_map.get(n.id) is Some(bn) {
      let sprops = semantic_props.get(n.id).unwrap_or([])
      let gprops = geom_props.get(n.id).unwrap_or([])
      let change_kind = if bn.bpmn_type != n.bpmn_type {
        "changed_type"
      } else if bn.lane_id != n.lane_id {
        "changed_lane"
      } else if bn.label != n.label || sprops.contains("name") {
        "renamed"
      } else if bounds_resized(bn.bounds, n.bounds) {
        "resized"
      } else if bounds_moved(bn.bounds, n.bounds) || gprops.length() > 0 {
        "moved"
      } else if sprops.length() > 0 {
        "reconnected"
      } else {
        "unchanged"
      }
      if change_kind == "unchanged" {
        unchanged_count += 1
      } else {
        modified_count += 1
      }
      entries.push({
        id: n.id,
        change_kind,
        label_before: bn.label,
        label_after: n.label,
        bounds_before: Some(bn.bounds),
        bounds_after: Some(n.bounds),
        detail: if change_kind == "unchanged" {
          "Unchanged"
        } else {
          change_kind + ": " + bn.label + " -> " + n.label
        },
      })
    }
  }

  for n in scene_before.nodes {
    if !seen.contains(n.id) {
      removed_count += 1
      entries.push({
        id: n.id,
        change_kind: "removed",
        label_before: n.label,
        label_after: "",
        bounds_before: Some(n.bounds),
        bounds_after: None,
        detail: "Removed " + n.bpmn_type,
      })
    }
  }

  // Also capture edge additions/removals/reconnections
  let before_edges : Map[String, SceneEdge] = Map([])
  for e in scene_before.edges {
    before_edges[e.id] = e
  }
  let seen_edges : Map[String, Bool] = Map([])
  for e in scene_after.edges {
    seen_edges[e.id] = true
    match before_edges.get(e.id) {
      None => {
        added_count += 1
        entries.push({
          id: e.id,
          change_kind: "added",
          label_before: "",
          label_after: e.label,
          bounds_before: None,
          bounds_after: None,
          detail: "Added flow",
        })
      }
      Some(be) => {
        if be.source_id != e.source_id ||
          be.target_id != e.target_id ||
          points_differ(be.points, e.points) {
          modified_count += 1
          entries.push({
            id: e.id,
            change_kind: "reconnected",
            label_before: be.label,
            label_after: e.label,
            bounds_before: None,
            bounds_after: None,
            detail: "Reconnected or rerouted flow",
          })
        }
      }
    }
  }
  for e in scene_before.edges {
    if !seen_edges.contains(e.id) {
      removed_count += 1
      entries.push({
        id: e.id,
        change_kind: "removed",
        label_before: e.label,
        label_after: "",
        bounds_before: None,
        bounds_after: None,
        detail: "Removed flow",
      })
    }
  }

  {
    scene_before,
    scene_after,
    entries,
    added_count,
    removed_count,
    modified_count,
    unchanged_count,
  }
}

///|
/// Validate Guided Tour step definitions (Section 18)
pub fn validate_tour_steps(steps : Array[TourStep]) -> Array[Diagnostic] {
  let valid_actions = [
    "fit", "zoom", "pan", "focus", "unfocus", "expand", "collapse",
    "highlight", "clear-highlight", "play-path", "show-documentation",
    "hide-documentation", "wait",
  ]
  let needs_target = [
    "focus", "expand", "collapse", "highlight", "show-documentation", "zoom",
  ]
  let issues : Array[Diagnostic] = []
  for i, step in steps {
    if !valid_actions.contains(step.action) {
      issues.push(
        @model.diagnostic(
          "invalid-tour-action",
          "Tour step " + i.to_string() + " has unknown action: " + step.action,
        ),
      )
    }
    if needs_target.contains(step.action) &&
      (step.target is None || step.target == Some("")) {
      issues.push(
        @model.diagnostic(
          "missing-tour-target",
          "Tour step " + i.to_string() + " (" + step.action + ") requires a target ID",
        ),
      )
    }
    if step.duration_ms <= 0 {
      issues.push(
        @model.diagnostic(
          "invalid-tour-duration",
          "Tour step " + i.to_string() + " duration must be positive",
        ),
      )
    }
  }
  issues
}
