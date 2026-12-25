///|
pub using @model {
  type Document,
  type Diagnostic,
  type Failure,
  parse,
  stringify,
  stringify_interoperable,
}

///|
pub using @di {type DiAddress, diagram_ids}

///|
pub using @render {render_svg}

///|
pub using @diff {diff_xml}

///|
pub using @simulation {validate_simulation}

///|
pub using @extensions {type TemplateField, validate_template}

///|
#derive(Eq, ToJson)
pub(all) struct Point {
  x : Double
  y : Double
}

///|
#derive(Eq, ToJson)
pub(all) struct Bounds {
  x : Double
  y : Double
  width : Double
  height : Double
}

///|
#derive(ToJson)
pub struct Shape {
  id : String
  kind : String
  label : String
  bounds : Bounds
  label_bounds : Bounds?
  expanded : Bool
  horizontal : Bool
  marked : Bool
  pool_with_process : Bool
  di_id : String
  band_kind : String
  band_owner : String
  band_message : String
  throwing : Bool
  dashed : Bool
  markers : Array[String]
  label_style : LabelStyle
  symbol : String
  fill : String
  stroke : String
}

///|
#derive(ToJson)
pub struct Edge {
  id : String
  source_id : String?
  target_id : String?
  kind : String
  label : String
  points : Array[Point]
  label_bounds : Bounds?
  stroke : String
  label_style : LabelStyle
  marker : String
}

///|
#derive(ToJson)
pub struct LabelStyle {
  color : String
  family : String
  size : Double?
  bold : Bool
  italic : Bool
  underline : Bool
  strike : Bool
}

///|
#derive(ToJson)
pub struct Drawing {
  diagram_id : String?
  shapes : Array[Shape]
  edges : Array[Edge]
  viewport : Bounds
  diagnostics : Array[Diagnostic]
}

///|
#derive(ToJson)
pub struct Change {
  id : String
  diagram_id : String?
  property : String
  before : Json
  after : Json
}

///|
#derive(ToJson)
pub struct Diff {
  added : Array[String]
  removed : Array[String]
  semantic : Array[Change]
  geometry : Array[Change]
}

///|
#derive(ToJson)
pub struct GeometryChange {
  id : String
  diagram_id : String
  property : String
  before : Json
  after : Json
  di_kind : String
  di_key : String
  di_id : String?
}

///|
#derive(ToJson)
pub struct DetailedDiff {
  added : Array[String]
  removed : Array[String]
  semantic : Array[Change]
  geometry : Array[GeometryChange]
}

///|
#derive(ToJson)
pub struct PropertyField {
  key : String
  value : String
  kind : String
  condition_edit : String?
}

///|
pub(all) struct LintConfig {
  preset : String
  rules : Map[String, String]
}

///|
pub(all) struct LayoutOptions {
  root_id : String?
  regenerate : Bool
}

///|
fn public_point(value : @di.Point) -> Point {
  { x: value.x, y: value.y, }
}

///|
fn internal_point(value : Point) -> @di.Point {
  { x: value.x, y: value.y, }
}

///|
fn public_bounds(value : @di.Bounds) -> Bounds {
  { x: value.x, y: value.y, width: value.width, height: value.height, }
}

///|
fn internal_bounds(value : Bounds) -> @di.Bounds {
  { x: value.x, y: value.y, width: value.width, height: value.height, }
}

///|
fn public_shape(value : @render.Shape) -> Shape {
  {
    id: value.id,
    kind: value.kind,
    label: value.label,
    bounds: public_bounds(value.bounds),
    label_bounds: value.label_bounds.map(public_bounds),
    expanded: value.expanded,
    horizontal: value.horizontal,
    marked: value.marked,
    pool_with_process: value.pool_with_process,
    di_id: value.di_id,
    band_kind: value.band_kind,
    band_owner: value.band_owner,
    band_message: value.band_message,
    throwing: value.throwing,
    dashed: value.dashed,
    markers: value.markers,
    label_style: public_label_style(value.label_style),
    symbol: value.symbol,
    fill: value.fill,
    stroke: value.stroke,
  }
}

///|
fn internal_shape(value : Shape) -> @render.Shape {
  {
    id: value.id,
    kind: value.kind,
    label: value.label,
    bounds: internal_bounds(value.bounds),
    label_bounds: value.label_bounds.map(internal_bounds),
    expanded: value.expanded,
    horizontal: value.horizontal,
    marked: value.marked,
    pool_with_process: value.pool_with_process,
    di_id: value.di_id,
    band_kind: value.band_kind,
    band_owner: value.band_owner,
    band_message: value.band_message,
    throwing: value.throwing,
    dashed: value.dashed,
    markers: value.markers,
    label_style: internal_label_style(value.label_style),
    symbol: value.symbol,
    fill: value.fill,
    stroke: value.stroke,
  }
}

///|
fn public_edge(value : @render.Edge) -> Edge {
  {
    id: value.id,
    source_id: value.source_id,
    target_id: value.target_id,
    kind: value.kind,
    label: value.label,
    points: value.points.map(public_point),
    label_bounds: value.label_bounds.map(public_bounds),
    stroke: value.stroke,
    label_style: public_label_style(value.label_style),
    marker: value.marker,
  }
}

///|
fn internal_edge(value : Edge) -> @render.Edge {
  {
    id: value.id,
    source_id: value.source_id,
    target_id: value.target_id,
    kind: value.kind,
    label: value.label,
    points: value.points.map(internal_point),
    label_bounds: value.label_bounds.map(internal_bounds),
    stroke: value.stroke,
    label_style: internal_label_style(value.label_style),
    marker: value.marker,
  }
}

///|
fn public_label_style(value : @render.LabelStyle) -> LabelStyle {
  {
    color: value.color,
    family: value.family,
    size: value.size,
    bold: value.bold,
    italic: value.italic,
    underline: value.underline,
    strike: value.strike,
  }
}

///|
fn internal_label_style(value : LabelStyle) -> @render.LabelStyle {
  {
    color: value.color,
    family: value.family,
    size: value.size,
    bold: value.bold,
    italic: value.italic,
    underline: value.underline,
    strike: value.strike,
  }
}

///|
fn public_drawing(value : @render.Drawing) -> Drawing {
  {
    diagram_id: value.diagram_id,
    shapes: value.shapes.map(public_shape),
    edges: value.edges.map(public_edge),
    viewport: public_bounds(value.viewport),
    diagnostics: value.diagnostics,
  }
}

///|
fn internal_drawing(value : Drawing) -> @render.Drawing {
  {
    diagram_id: value.diagram_id,
    shapes: value.shapes.map(internal_shape),
    edges: value.edges.map(internal_edge),
    viewport: internal_bounds(value.viewport),
    diagnostics: value.diagnostics,
  }
}

///|
fn public_change(value : @diff.Change) -> Change {
  {
    id: value.id,
    diagram_id: value.diagram_id,
    property: value.property,
    before: value.before,
    after: value.after,
  }
}

///|
fn public_diff(value : @diff.Diff) -> Diff {
  {
    added: value.added,
    removed: value.removed,
    semantic: value.semantic.map(public_change),
    geometry: value.geometry.map(public_change),
  }
}

///|
fn public_property_field(value : @extensions.PropertyField) -> PropertyField {
  {
    key: value.key,
    value: value.value,
    kind: value.kind,
    condition_edit: value.condition_edit,
  }
}

///|
fn internal_lint_config(value : LintConfig) -> @lint.LintConfig {
  { preset: value.preset, rules: value.rules, }
}

///|
fn internal_layout_options(value : LayoutOptions) -> @layout.LayoutOptions {
  { root_id: value.root_id, regenerate: value.regenerate, }
}

///|
pub fn validate_appearance(doc : Document) -> Array[Diagnostic] {
  @di.validate_appearance(doc)
}

///|
pub fn validate_diagram(doc : Document) -> Array[Diagnostic] {
  @di.validate_diagram(doc)
}

///|
/// Check BPMN graph constraints using the sequence flows' endpoints.
/// Independent of schema validation and lint presets.
pub fn validate_semantics(doc : Document) -> Array[Diagnostic] {
  @lint.validate_semantics(doc)
}

///|
pub fn lint(
  doc : Document,
  config~ : LintConfig = { preset: "recommended", rules: {}, },
) -> Array[Diagnostic] {
  if config.preset == "business-flow" { return lint_view(doc) }
  @lint.lint(doc, config=internal_lint_config(config))
}

///|
pub fn layout(
  doc : Document,
  options~ : LayoutOptions = { root_id: None, regenerate: false, },
  direction~ : String = "LR",
  data_store_placement~ : String = "outside",
  store_lanes~ : Json = Json::null(),
  lane_roles~ : Json = Json::null(),
) -> (Document, Array[Diagnostic]) raise Failure {
  @layout.layout(
    doc,
    options=internal_layout_options(options),
    direction~,
    data_store_placement~,
    store_lanes~,
    lane_roles~,
  )
}

///|
pub fn draw(doc : Document, diagram_id? : String) -> Drawing raise Failure {
  public_drawing(@render.draw(doc, diagram_id?))
}

///|
/// Shape and edge key arrays are parallel to the corresponding drawing arrays.
#derive(ToJson)
pub struct DetailedDrawing {
  drawing : Drawing
  diagram_key : String?
  diagram_keys : Array[String]
  shape_keys : Array[String]
  edge_keys : Array[String]
}

///|
pub fn draw_detailed(
  doc : Document,
  diagram_key? : String,
) -> DetailedDrawing raise Failure {
  let detailed = @render.draw_detailed(doc, diagram_key?)
  {
    drawing: public_drawing(detailed.drawing),
    diagram_key: detailed.diagram_key,
    diagram_keys: detailed.diagram_keys,
    shape_keys: detailed.shape_keys,
    edge_keys: detailed.edge_keys,
  }
}

///|
pub fn drawing_svg_detailed(drawing : DetailedDrawing) -> String {
  @render.drawing_svg(
    internal_drawing(drawing.drawing),
    shape_keys=drawing.shape_keys,
    edge_keys=drawing.edge_keys,
  )
}

///|
pub fn render_svg_detailed(
  doc : Document,
  diagram_key? : String,
) -> String raise Failure {
  @render.render_svg_detailed(doc, diagram_key?)
}

///|
pub fn drawing_svg(drawing : Drawing) -> String {
  @render.drawing_svg(internal_drawing(drawing))
}

///|
pub fn diff(before : Document, after : Document) -> Diff {
  public_diff(@diff.diff(before, after))
}

///|
/// Compare BPMN files and include the diagram-local identity of each changed DI entry.
pub fn diff_detailed(before : Document, after : Document) -> DetailedDiff {
  let result = @diff.diff_detailed(before, after)
  {
    added: result.added,
    removed: result.removed,
    semantic: result.semantic.map(public_change),
    geometry: result.geometry.map(fn(change) {
      {
        id: change.id,
        diagram_id: change.diagram_id,
        property: change.property,
        before: change.before,
        after: change.after,
        di_kind: change.di_kind,
        di_key: change.di_key,
        di_id: change.di_id,
      }
    }),
  }
}

///|
pub fn properties(
  doc : Document,
  element_id : String,
) -> Array[PropertyField] raise Failure {
  @extensions.properties(doc, element_id).map(public_property_field)
}

///|
pub fn template_fields(
  doc : Document,
  id : String,
  template : Json,
) -> Array[TemplateField] raise Failure {
  @extensions.template_fields(doc, @model_ops.required(doc, id), template)
}

///|
pub fn template_compatible(
  doc : Document,
  id : String,
  template : Json,
) -> Bool raise Failure {
  @extensions.template_compatible(doc, @model_ops.required(doc, id), template)
}
