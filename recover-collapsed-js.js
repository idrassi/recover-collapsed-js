#!/usr/bin/env node
/**
 * Recover a JavaScript file accidentally collapsed into one line.
 *
 * This script targets a common corruption pattern where removed newlines make
 * `//` comments consume subsequent code.
 *
 * Usage:
 *   node recover-collapsed-js.js <input.js> <output.js> [options]
 *
 * Options:
 *   --no-check                Skip syntax validation after recovery
 *   --check-mode <mode>       Syntax mode: auto | script | module (default: auto)
 *   --lookahead <n>           Anchor lookahead length (default: 280)
 *   -h, --help                Show help
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DEFAULT_LOOKAHEAD = 280;
const CHECK_MODES = new Set(['auto', 'script', 'module']);
const URL_PLACEHOLDER_HTTPS = '__RECOVER_HTTPS__';
const URL_PLACEHOLDER_HTTP = '__RECOVER_HTTP__';

function usage() {
  console.log('Usage: node recover-collapsed-js.js <input.js> <output.js> [options]');
  console.log('Options:');
  console.log('  --no-check                Skip syntax validation after recovery');
  console.log('  --check-mode <mode>       auto | script | module (default: auto)');
  console.log(`  --lookahead <n>           Anchor lookahead length (default: ${DEFAULT_LOOKAHEAD})`);
  console.log('  -h, --help                Show help');
}

function parseArgs(argv) {
  const options = {
    checkSyntax: true,
    checkMode: 'auto',
    lookahead: DEFAULT_LOOKAHEAD,
  };
  const positional = [];

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
      continue;
    }
    if (arg === '--no-check') {
      options.checkSyntax = false;
      continue;
    }
    if (arg === '--check-mode') {
      const value = argv[i + 1];
      if (!value) throw new Error('--check-mode requires a value');
      options.checkMode = value.toLowerCase();
      i += 1;
      continue;
    }
    if (arg.startsWith('--check-mode=')) {
      options.checkMode = arg.split('=', 2)[1].toLowerCase();
      continue;
    }
    if (arg === '--lookahead') {
      const value = argv[i + 1];
      if (!value) throw new Error('--lookahead requires a numeric value');
      options.lookahead = Number(value);
      i += 1;
      continue;
    }
    if (arg.startsWith('--lookahead=')) {
      options.lookahead = Number(arg.split('=', 2)[1]);
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }
    positional.push(arg);
  }

  if (!CHECK_MODES.has(options.checkMode)) {
    throw new Error(`Invalid --check-mode '${options.checkMode}'. Use: auto, script, module`);
  }
  if (!Number.isInteger(options.lookahead) || options.lookahead < 20) {
    throw new Error('--lookahead must be an integer >= 20');
  }
  if (positional.length < 2 && !options.help) {
    throw new Error('Missing required arguments: <input.js> <output.js>');
  }

  return {
    ...options,
    inputPath: positional[0],
    outputPath: positional[1],
  };
}

function isIdentStart(ch) {
  return /[A-Za-z_$]/.test(ch || '');
}

function isIdent(ch) {
  return /[A-Za-z0-9_$]/.test(ch || '');
}

function isConcatBoundaryChar(ch) {
  return /[A-Za-z0-9_$)]/.test(ch || '');
}

function findWhitespaceBoundary(text, start, keywords) {
  const n = text.length;
  let i = start;

  while (i < n) {
    if (text[i] !== ' ') {
      i += 1;
      continue;
    }

    let j = i;
    while (j < n && text[j] === ' ') j += 1;

    // Heuristic: 2+ spaces often indicate where a newline was removed.
    if (j - i >= 2) {
      const k = j;
      const ch = text[k];

      if (ch === '}' || ch === ']' || ch === ')') return k;

      if (isIdentStart(ch)) {
        let t = k + 1;
        while (t < n && isIdent(text[t])) t += 1;

        const word = text.slice(k, t);
        let u = t;
        while (u < n && text[u] === ' ') u += 1;

        const next = text[u];
        if (
          keywords.has(word) ||
          next === ':' ||
          next === '(' ||
          next === '=' ||
          next === '.' ||
          next === '[' ||
          (next === '=' && text[u + 1] === '>')
        ) {
          return k;
        }
      }
    }

    i = j;
  }

  return n;
}

function findAnchorBoundary(text, start, anchorPatterns, lookahead) {
  const end = Math.min(text.length, start + lookahead);
  const segment = text.slice(start, end);
  let best = -1;

  for (const pattern of anchorPatterns) {
    let pos = 0;
    while (pos < segment.length) {
      const idx = segment.indexOf(pattern, pos);
      if (idx < 0) break;

      const absolute = start + idx;
      const prev = absolute > start ? text[absolute - 1] : '';

      // Anchor should usually be attached to previous code when newline vanished.
      if (idx > 0 && isConcatBoundaryChar(prev)) {
        if (best === -1 || absolute < best) best = absolute;
        break;
      }

      pos = idx + 1;
    }
  }

  return best === -1 ? text.length : best;
}

function findLineBreakBoundary(text, start) {
  const lf = text.indexOf('\n', start);
  const cr = text.indexOf('\r', start);
  if (lf === -1) return cr === -1 ? text.length : cr;
  if (cr === -1) return lf;
  return Math.min(lf, cr);
}

function skipSingleLineBreak(text, index) {
  if (index >= text.length) return index;
  if (text[index] === '\r' && text[index + 1] === '\n') return index + 2;
  if (text[index] === '\n' || text[index] === '\r') return index + 1;
  return index;
}

function protectUrls(text) {
  return text
    .replaceAll('https://', URL_PLACEHOLDER_HTTPS)
    .replaceAll('http://', URL_PLACEHOLDER_HTTP);
}

function restoreUrls(text) {
  return text
    .replaceAll(URL_PLACEHOLDER_HTTPS, 'https://')
    .replaceAll(URL_PLACEHOLDER_HTTP, 'http://');
}

function commonHeuristics() {
  return {
    keywords: new Set([
      'const',
      'let',
      'var',
      'class',
      'function',
      'if',
      'for',
      'while',
      'switch',
      'return',
      'else',
      'case',
      'break',
      'continue',
      'try',
      'catch',
      'finally',
      'throw',
      'await',
      'async',
    ]),
    anchorPatterns: [
      'const ',
      'let ',
      'var ',
      'class ',
      'function ',
      'async ',
      'document.',
      'window.',
      'this.',
      'localStorage.',
      'sessionStorage.',
      'fetch(',
      'return ',
    ],
  };
}

function recoverStateful(input, { lookahead }) {
  const { keywords, anchorPatterns } = commonHeuristics();
  const stack = [{ type: 'code' }];
  let out = '';
  let i = 0;
  let recoveredComments = 0;

  function currentContext() {
    return stack[stack.length - 1];
  }

  while (i < input.length) {
    const ctx = currentContext();
    const ch = input[i];
    const next = input[i + 1];

    if (ctx.type === 'string') {
      out += ch;
      if (ctx.escaped) {
        ctx.escaped = false;
        i += 1;
        continue;
      }
      if (ch === '\\') {
        ctx.escaped = true;
        i += 1;
        continue;
      }
      if (ch === ctx.quote) {
        stack.pop();
      }
      i += 1;
      continue;
    }

    if (ctx.type === 'template') {
      out += ch;
      if (ctx.escaped) {
        ctx.escaped = false;
        i += 1;
        continue;
      }
      if (ch === '\\') {
        ctx.escaped = true;
        i += 1;
        continue;
      }
      if (ch === '`') {
        stack.pop();
        i += 1;
        continue;
      }
      if (ch === '$' && next === '{') {
        out += '{';
        i += 2;
        stack.push({ type: 'template_expr', braceDepth: 0 });
        continue;
      }
      i += 1;
      continue;
    }

    if (ctx.type === 'block_comment') {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        i += 2;
        stack.pop();
        continue;
      }
      i += 1;
      continue;
    }

    // code or template_expr
    if (ch === "'" || ch === '"') {
      out += ch;
      i += 1;
      stack.push({ type: 'string', quote: ch, escaped: false });
      continue;
    }

    if (ch === '`') {
      out += ch;
      i += 1;
      stack.push({ type: 'template', escaped: false });
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '/*';
      i += 2;
      stack.push({ type: 'block_comment' });
      continue;
    }

    if (ch === '/' && next === '/') {
      const start = i + 2;
      const wsBoundary = findWhitespaceBoundary(input, start, keywords);
      const anchorBoundary = findAnchorBoundary(input, start, anchorPatterns, lookahead);
      const lineBreakBoundary = findLineBreakBoundary(input, start);
      const end = Math.min(wsBoundary, anchorBoundary, lineBreakBoundary);
      const comment = input.slice(start, end).trim();

      out += comment.length > 0 ? `// ${comment}\n` : '\n';
      recoveredComments += 1;
      i = skipSingleLineBreak(input, end);
      continue;
    }

    if (ctx.type === 'template_expr') {
      if (ch === '{') {
        ctx.braceDepth += 1;
      } else if (ch === '}') {
        if (ctx.braceDepth === 0) {
          out += ch;
          i += 1;
          stack.pop();
          continue;
        }
        ctx.braceDepth -= 1;
      }
    }

    out += ch;
    i += 1;
  }

  return {
    strategy: 'stateful',
    code: out,
    recoveredComments,
  };
}

function recoverAggressive(input, { lookahead }) {
  const { keywords, anchorPatterns } = commonHeuristics();
  const protectedInput = protectUrls(input);
  let out = '';
  let i = 0;
  let recoveredComments = 0;

  while (i < protectedInput.length) {
    if (protectedInput[i] === '/' && protectedInput[i + 1] === '/') {
      const start = i + 2;
      const wsBoundary = findWhitespaceBoundary(protectedInput, start, keywords);
      const anchorBoundary = findAnchorBoundary(protectedInput, start, anchorPatterns, lookahead);
      const lineBreakBoundary = findLineBreakBoundary(protectedInput, start);
      const end = Math.min(wsBoundary, anchorBoundary, lineBreakBoundary);
      const comment = protectedInput.slice(start, end).trim();

      out += comment.length > 0 ? `// ${comment}\n` : '\n';
      recoveredComments += 1;
      i = skipSingleLineBreak(protectedInput, end);
      continue;
    }

    out += protectedInput[i];
    i += 1;
  }

  return {
    strategy: 'aggressive',
    code: restoreUrls(out),
    recoveredComments,
  };
}

function syntaxCheck(code, filename, mode) {
  function ok(resolvedMode) {
    return { ok: true, mode: resolvedMode };
  }

  function fail(resolvedMode, error, extra = null) {
    return { ok: false, mode: resolvedMode, error, extra };
  }

  if (mode === 'script' || mode === 'auto') {
    try {
      new vm.Script(code, { filename, displayErrors: true });
      return ok('script');
    } catch (scriptError) {
      if (mode === 'script') return fail('script', scriptError);

      if (typeof vm.SourceTextModule !== 'function') {
        return fail(
          'auto',
          scriptError,
          'Module syntax check unavailable on this Node.js runtime (vm.SourceTextModule missing)'
        );
      }

      try {
        new vm.SourceTextModule(code, { identifier: filename });
        return ok('module');
      } catch (moduleError) {
        return fail('auto', moduleError, { scriptError });
      }
    }
  }

  if (mode === 'module') {
    if (typeof vm.SourceTextModule !== 'function') {
      return fail(
        'module',
        new Error('Module syntax check unavailable on this Node.js runtime (vm.SourceTextModule missing)')
      );
    }
    try {
      new vm.SourceTextModule(code, { identifier: filename });
      return ok('module');
    } catch (error) {
      return fail('module', error);
    }
  }

  return fail('unknown', new Error(`Unsupported syntax mode: ${mode}`));
}

function formatError(error) {
  if (!error) return 'Unknown error';
  return error.stack || `${error.name || 'Error'}: ${error.message || String(error)}`;
}

function printCheckFailure(check) {
  console.error(`Syntax check: FAIL (${check.mode})`);
  console.error(formatError(check.error));

  if (check.extra?.scriptError) {
    console.error('\nScript parse error (auto mode fallback detail):');
    console.error(formatError(check.extra.scriptError));
  } else if (typeof check.extra === 'string') {
    console.error(check.extra);
  }
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv);
  } catch (error) {
    console.error(error.message);
    usage();
    process.exit(1);
  }

  if (args.help) {
    usage();
    process.exit(0);
  }

  if (!fs.existsSync(args.inputPath)) {
    console.error(`Input file not found: ${args.inputPath}`);
    process.exit(1);
  }

  const input = fs.readFileSync(args.inputPath, 'utf8');
  const candidates = [recoverStateful(input, args), recoverAggressive(input, args)];
  let selected = candidates[0];

  if (args.checkSyntax) {
    const checks = candidates.map((candidate) => ({
      candidate,
      check: syntaxCheck(candidate.code, path.resolve(args.outputPath), args.checkMode),
    }));

    const firstPassing = checks.find((entry) => entry.check.ok);
    if (firstPassing) {
      selected = firstPassing.candidate;
      fs.writeFileSync(args.outputPath, selected.code, 'utf8');

      console.log(`Recovered: ${path.resolve(args.outputPath)}`);
      console.log(`Strategy: ${selected.strategy}`);
      console.log(`Bytes: ${Buffer.byteLength(selected.code, 'utf8')}`);
      console.log(`Recovered line comments: ${selected.recoveredComments}`);
      console.log(`Syntax check: PASS (${firstPassing.check.mode})`);

      if (selected.strategy !== 'stateful') {
        console.warn('Stateful strategy failed syntax check; used aggressive fallback.');
      }
      return;
    }

    selected = candidates[0];
    fs.writeFileSync(args.outputPath, selected.code, 'utf8');

    console.log(`Recovered: ${path.resolve(args.outputPath)}`);
    console.log(`Strategy: ${selected.strategy}`);
    console.log(`Bytes: ${Buffer.byteLength(selected.code, 'utf8')}`);
    console.log(`Recovered line comments: ${selected.recoveredComments}`);
    console.error('\nNo strategy produced syntactically valid JavaScript.');
    console.error('\nStateful strategy diagnostics:');
    printCheckFailure(checks[0].check);
    console.error('\nAggressive strategy diagnostics:');
    printCheckFailure(checks[1].check);
    process.exit(2);
  }

  fs.writeFileSync(args.outputPath, selected.code, 'utf8');
  console.log(`Recovered: ${path.resolve(args.outputPath)}`);
  console.log(`Strategy: ${selected.strategy}`);
  console.log(`Bytes: ${Buffer.byteLength(selected.code, 'utf8')}`);
  console.log(`Recovered line comments: ${selected.recoveredComments}`);
}

main();
