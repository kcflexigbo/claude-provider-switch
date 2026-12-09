'use strict';

const { spawn, execFileSync } = require('child_process');

/** Quote an argument for cmd.exe when shell:true is used on Windows. */
function quoteWin(arg) {
  if (/^[\w./:=@-]+$/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

/**
 * Find the claude executable.
 *
 * Windows has no single shim name: the npm package installs `claude.cmd`,
 * while the native installer installs `claude.exe`. Ask `where` what is
 * actually on PATH instead of hardcoding either. Only .cmd/.bat need a
 * shell; a real .exe is spawned directly (and its path may contain spaces).
 */
function resolveClaude() {
  if (process.platform !== 'win32') return { command: 'claude', shell: false };

  let candidates = [];
  try {
    candidates = execFileSync('where.exe', ['claude'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    /* not found on PATH; fall through to the default */
  }

  const exe = candidates.find((p) => /\.exe$/i.test(p));
  if (exe) return { command: exe, shell: false };

  const script = candidates.find((p) => /\.(cmd|bat)$/i.test(p));
  if (script) return { command: script, shell: true };

  // Last resort: keep the previous behaviour.
  return { command: 'claude.cmd', shell: true };
}

/**
 * Launch the `claude` CLI with inherited stdio so it behaves exactly as if the
 * user had typed the command themselves. Returns nothing; exits with the
 * child's status.
 */
function runClaude(args) {
  const { command, shell } = resolveClaude();
  const finalArgs = shell ? args.map(quoteWin) : args;

  // A CLAUDE_CODE_CHILD_SESSION marker can be inherited from a parent process
  // (a shell or editor started inside another Claude Code session). When that
  // happens a *top-level* launch is misread as a nested child and transcript
  // saving is silently disabled, which breaks --resume. Strip it so sessions
  // launched through cc-run always persist.
  const env = { ...process.env };
  const inheritedMarker = env.CLAUDE_CODE_CHILD_SESSION;
  delete env.CLAUDE_CODE_CHILD_SESSION;
  if (inheritedMarker) {
    console.error('· cleared inherited CLAUDE_CODE_CHILD_SESSION — this session will be saved');
  }

  const child = spawn(command, finalArgs, {
    stdio: 'inherit',
    shell,
    env
  });

  child.on('error', (err) => {
    if (err.code === 'ENOENT') {
      console.error('\n  claude was not found on your PATH.');
      console.error('  Install it first:  npm install -g @anthropic-ai/claude-code\n');
    } else {
      console.error(`\n  failed to start claude: ${err.message}\n`);
    }
    process.exit(127);
  });

  child.on('exit', (code, signal) => {
    if (signal) process.exit(128 + (signal === 'SIGINT' ? 2 : 15));
    process.exit(code ?? 0);
  });
}

module.exports = { runClaude };
