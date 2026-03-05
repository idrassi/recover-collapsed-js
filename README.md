# recover-collapsed-js

Recover JavaScript files that were accidentally flattened into one line, especially when removed newlines cause `//` comments to swallow following code.

## Why This Exists

A common copy/paste or editor failure mode is:

- Newlines are removed.
- Line comments (`// ...`) no longer end where expected.
- Large portions of code become commented-out and unreadable.

This tool reconstructs line breaks heuristically and validates the recovered output with a syntax check.

## Features

- Recovers collapsed JavaScript from a single-line form.
- Handles `//` corruption with two strategies:
  - `stateful`: tracks strings, template literals, and block comments.
  - `aggressive`: fallback strategy for heavily corrupted inputs.
- Automatically picks the first strategy that passes syntax check.
- Optional syntax-check modes: `auto`, `script`, `module`.
- Deterministic CLI output with clear exit codes.

## Requirements

- Node.js 16+ recommended.
- No external npm dependencies required.

## Installation

Clone this repository and run directly with Node:

```bash
node recover-collapsed-js.js --help
```

## Usage

```bash
node recover-collapsed-js.js <input.js> <output.js> [options]
```

### Options

- `--no-check`
  - Skip syntax validation after recovery.
- `--check-mode <mode>`
  - One of: `auto`, `script`, `module` (default: `auto`).
  - In `auto`, script parsing is attempted first, then module parsing when supported by the runtime.
- `--lookahead <n>`
  - Anchor lookahead length used in heuristics (default: `280`).
- `-h`, `--help`
  - Show help text.

## Example

```bash
node recover-collapsed-js.js examples/basic/collapsed.js examples/basic/recovered.js
```

Typical output:

```text
Recovered: /.../examples/basic/recovered.js
Strategy: stateful
Bytes: 1234
Recovered line comments: 7
Syntax check: PASS (script)
```

After recovery, run a formatter for readability:

```bash
npx js-beautify -r examples/basic/recovered.js
# or
npx prettier --write examples/basic/recovered.js
```

## Exit Codes

- `0`: recovery completed, syntax check passed (or `--no-check` used)
- `1`: invalid arguments / missing input file / option parsing failure
- `2`: recovery completed but no strategy produced syntactically valid JS

## Included Recoverable Samples

See [`examples/`](./examples):

- `examples/basic` - simple functions + export block
- `examples/urls-and-strings` - URLs and `//` inside string literals
- `examples/class-async` - class methods with inline comments
- `examples/block-comment-template` - block comments and template literals

Each sample contains:

- `original.js`: reference source before collapse
- `collapsed.js`: single-line corrupted input

## Validate All Samples

Run from repository root:

```bash
node recover-collapsed-js.js examples/basic/collapsed.js examples/basic/recovered.js
node recover-collapsed-js.js examples/urls-and-strings/collapsed.js examples/urls-and-strings/recovered.js
node recover-collapsed-js.js examples/class-async/collapsed.js examples/class-async/recovered.js
node recover-collapsed-js.js examples/block-comment-template/collapsed.js examples/block-comment-template/recovered.js
```

## Limitations

- Recovery is heuristic-based, not a lossless parser.
- If original formatting was heavily customized, reconstructed line breaks can differ.
- Some severely damaged inputs may require manual edits after recovery.
- Some Node.js runtimes may not expose module syntax parsing through `vm.SourceTextModule`.

## Contributing

- Add failing input samples under `examples/`.
- Include both `original.js` and `collapsed.js`.
- Share command output showing whether recovery succeeds or fails.

## Author

Mounir IDRASSI

## License

MIT. See [LICENSE](./LICENSE).
