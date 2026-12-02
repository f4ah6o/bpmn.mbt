# Changes

## Unreleased

### Added

- Export resolved qualified BPMN and DI references as bare IDs with the opt-in interoperable export in MoonBit, JS, Wasm GC, the CLI and the workbench. [Issue](issues/done/20261202-qname-interoperable-export.md)

- Detailed geometry diffs identify the specific DI representation in MoonBit, JS, Wasm GC, the CLI and the workbench.

### Changed

### Fixed

- Data associations reroute when their visual endpoints move or resize. Reconnect updates all diagram representations and preserves the association’s authored content.

- SVG labels wrap to the available width at the configured font size, including Japanese text, explicit line breaks and authored edge labels.

### Deprecated

### Removed

### Security

### Migration
