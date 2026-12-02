///|
pub struct Property {
  name : String
  uri : String
  kind : String
  attribute : Bool
  reference : Bool
  identifier : Bool
  many : Bool
  body : Bool
  default_value : Json?
  override_name : String
  override_type : String
  serialize : String
}

///|
pub struct SchemaType {
  key : String
  xsi_name : String
  tag : String
  uri : String
  parents : Array[String]
  traits : Array[String]
  properties : Array[Property]
}

///|
pub struct Registry {
  priv types : Map[String, SchemaType]
  priv tags : Map[String, String]
  priv prefixes : Map[String, String]
  priv xsi_types : Map[String, String]
  priv cache : Map[String, Array[Property]]
}

///|
pub fn get(json : Json, name : String) -> Json {
  match json {
    Object(fields) => fields.get(name).unwrap_or(Json::null())
    _ => Json::null()
  }
}

///|
pub fn string(json : Json) -> String {
  match json {
    String(value) => value
    _ => ""
  }
}

///|
pub fn array(json : Json) -> Array[Json] {
  match json {
    Array(values) => values
    _ => []
  }
}

///|
pub fn name_part(name : String) -> String {
  match name.split_once(":") {
    Some((_, name_part)) => name_part.to_owned()
    None => name
  }
}

///|
fn qualified(prefix : String, name : String) -> String {
  if name.contains(":") ||
    ["String", "Boolean", "Integer", "Real", "Element"].contains(name) {
    name
  } else {
    prefix + ":" + name
  }
}

///|
pub fn Registry::new(descriptors : Array[Json]) -> Registry {
  let registry = {
    types: {},
    tags: {},
    prefixes: {},
    xsi_types: {},
    cache: {},
  }
  for descriptor in descriptors {
    let prefix = string(get(descriptor, "prefix"))
    let uri = string(get(descriptor, "uri"))
    registry.prefixes[prefix] = uri
    let xml = get(descriptor, "xml")
    let lower = string(get(xml, "tagAlias")) == "lowerCase"
    let xsi_prefix = string(get(xml, "typePrefix"))
    for entry in array(get(descriptor, "types")) {
      let name = string(get(entry, "name"))
      if name == "" {
        continue
      }
      let key = qualified(prefix, name)
      let tag = if lower {
        name[:1].to_owned().to_lower() + name[1:].to_owned()
      } else {
        name
      }
      let properties = array(get(entry, "properties")).map(fn(p) {
        let raw = string(get(p, "name"))
        let redefines = string(get(p, "redefines"))
        let override_spec = if redefines == "" {
          string(get(p, "replaces"))
        } else {
          redefines
        }
        let (override_type, override_name) = match
          override_spec.split_once("#") {
          Some((owner, value)) =>
            (qualified(prefix, owner.to_owned()), name_part(value.to_owned()))
          None => ("", "")
        }
        {
          name: name_part(raw),
          uri,
          kind: qualified(prefix, string(get(p, "type"))),
          attribute: get(p, "isAttr") is True,
          reference: get(p, "isReference") is True,
          identifier: get(p, "isId") is True,
          many: get(p, "isMany") is True,
          body: get(p, "isBody") is True,
          default_value: match get(p, "default") {
            Null => None
            value => Some(value)
          },
          override_name,
          override_type,
          serialize: string(get(get(p, "xml"), "serialize")),
        }
      })
      let parents = array(get(entry, "superClass")).map(fn(v) {
        qualified(prefix, string(v))
      })
      let traits = array(get(entry, "extends")).map(fn(v) {
        qualified(prefix, string(v))
      })
      registry.types[key] = {
        key,
        xsi_name: xsi_prefix + name,
        tag,
        uri,
        parents,
        traits,
        properties,
      }
      registry.tags[uri + "#" + tag] = key
      registry.xsi_types[uri + "#" + name] = key
      registry.xsi_types[uri + "#" + xsi_prefix + name] = key
    }
  }
  registry
}

///|
pub fn Registry::type_by_name(self : Registry, name : String) -> SchemaType? {
  self.types.get(name)
}

///|
pub fn Registry::uri_for(self : Registry, prefix : String) -> String? {
  self.prefixes.get(prefix)
}

///|
pub fn Registry::xsi_type(
  self : Registry,
  uri : String,
  name : String,
) -> String? {
  self.xsi_types.get(uri + "#" + name)
}

///|
pub fn Registry::type_for(
  self : Registry,
  uri : String,
  tag : String,
) -> String {
  self.tags.get(uri + "#" + tag).unwrap_or("")
}

///|
pub fn Registry::is_a(self : Registry, kind : String, parent : String) -> Bool {
  let seen : Map[String, Bool] = Map([])
  let queue = [kind]
  for index = 0; index < queue.length(); index = index + 1 {
    let key = queue[index]
    if key == parent {
      return true
    }
    if seen.contains(key) {
      continue
    }
    seen[key] = true
    if self.types.get(key) is Some(entry) {
      queue.append(entry.parents)
    }
  }
  false
}

///|
fn collect(
  registry : Registry,
  key : String,
  seen : Map[String, Bool],
  result : Map[String, Property],
) -> Unit {
  if seen.contains(key) {
    return
  }
  seen[key] = true
  if registry.types.get(key) is Some(entry) {
    for parent in entry.parents {
      collect(registry, parent, seen, result)
    }
    for property in entry.properties {
      if registry.types.get(property.override_type) is Some(owner) {
        result.remove(owner.uri + "#" + property.override_name)
      }
      result[property.uri + "#" + property.name] = property
    }
  }
}

///|
pub fn Registry::properties(self : Registry, kind : String) -> Array[Property] {
  if self.cache.get(kind) is Some(properties) {
    return properties
  }
  let result : Map[String, Property] = Map([])
  let seen = Map([])
  collect(self, kind, seen, result)
  for entry in self.types.values() {
    for trait_type in entry.traits {
      if self.is_a(kind, trait_type) {
        collect(self, entry.key, seen, result)
      }
    }
  }
  let ordered = result.values().to_array()
  self.cache[kind] = ordered
  ordered
}
