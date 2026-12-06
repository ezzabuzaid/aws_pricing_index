/**
 * host-sandbox.ts — a non-Vercel, runs-on-your-laptop sandbox provider for the
 * AI SDK harness layer.
 *
 * The `claudeCode` harness is "bridge-backed": it installs
 * `@anthropic-ai/claude-agent-sdk` and runs the real `claude` CLI *inside the
 * sandbox*, then talks to it over a WebSocket on an exposed port. The only
 * bundled provider that satisfies that (real processes + a real port) is
 * `@ai-sdk/sandbox-vercel`. `@ai-sdk/sandbox-just-bash` can't — it's an
 * in-process FS simulator with no real processes and no port exposure.
 *
 * The sandbox slot is a pluggable interface (`HarnessV1SandboxProvider`,
 * modelled like a language-model provider), so we implement our own backed by
 * the *host machine*: `child_process` for exec, `fs` for files, and
 * `ws://127.0.0.1:<port>` for the bridge — because "inside the sandbox" and
 * "on this host" are the same place. No Docker, no cloud.
 *
 * Trade-off: ZERO isolation. `claude` runs on your real machine against a
 * scratch working directory. Fine for a throwaway POC; do not point it at
 * anything you care about.
 */
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type {
  HarnessV1NetworkSandboxSession,
  HarnessV1SandboxProvider,
} from '@ai-sdk/harness';
import type {
  Experimental_SandboxProcess as SandboxProcess,
  Experimental_SandboxSession as SandboxSession,
} from '@ai-sdk/provider-utils';

export type HostSandboxOptions = {
  /** Base directory under which each session gets its own work dir. */
  readonly workdirBase?: string;
  /**
   * Strip subscription-overriding auth from the child environment so the
   * underlying `claude` falls back to your logged-in Claude subscription.
   * `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` sit ABOVE the OAuth
   * subscription credential in Claude's resolution order — if either leaks in,
   * you silently get billed pay-as-you-go. Default: true.
   */
  readonly forceSubscriptionAuth?: boolean;
};

const asWeb = (s: Readable) => Readable.toWeb(s) as ReadableStream<Uint8Array>;
const isENOENT = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as { code?: string }).code === 'ENOENT';

function getFreePort(): Promise<number> {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => res(port));
    });
  });
}

export function createHostSandbox(opts: HostSandboxOptions = {}): HarnessV1SandboxProvider {
  const workdirBase = opts.workdirBase ?? resolve(tmpdir(), 'harness-host');
  const forceSub = opts.forceSubscriptionAuth ?? true;

  const createSession: HarnessV1SandboxProvider['createSession'] = async (options) => {
    const sessionId = options?.sessionId ?? randomUUID();
    const workDir = resolve(workdirBase, `session-${sessionId}`);
    await mkdir(workDir, { recursive: true });
    const port = await getFreePort();
    const children = new Set<ChildProcess>();

    const abs = (p?: string) => (p && isAbsolute(p) ? p : resolve(workDir, p ?? '.'));
    const childEnv = (extra?: Record<string, string>) => {
      const env = { ...process.env, ...extra } as Record<string, string>;
      // The adapter's bootstrap installs deps with pnpm via corepack. With no
      // TTY, corepack's download prompt aborts (exit 1) — make it headless.
      env.COREPACK_ENABLE_DOWNLOAD_PROMPT = '0';
      // NOTE: pnpm 11 also blocks the @anthropic-ai/claude-code native
      // postinstall (ERR_PNPM_IGNORED_BUILDS). That is NOT fixable via env —
      // pnpm only honours `dangerouslyAllowAllBuilds` from its config file, so
      // it's a one-time host prerequisite (see README):
      //   pnpm config set dangerouslyAllowAllBuilds true
      if (forceSub) {
        delete env.ANTHROPIC_API_KEY;
        delete env.ANTHROPIC_AUTH_TOKEN;
      }
      return env;
    };

    const base: SandboxSession = {
      description:
        `Local host sandbox (no isolation). Root: ${workDir}. ` +
        `Bridge port ${port} reachable at ws://127.0.0.1:${port}. ` +
        `Commands run on the host via the system shell.`,

      run: async ({ command, workingDirectory, env, abortSignal }) => {
        const cwd = abs(workingDirectory);
        await mkdir(cwd, { recursive: true }).catch(() => {});
        return await new Promise((res, rej) => {
          const child = nodeSpawn(command, { shell: true, cwd, env: childEnv(env), signal: abortSignal });
          children.add(child);
          let stdout = '';
          let stderr = '';
          child.stdout?.on('data', (d) => (stdout += d));
          child.stderr?.on('data', (d) => (stderr += d));
          child.once('error', (e) => {
            children.delete(child);
            rej(e);
          });
          child.once('close', (code) => {
            children.delete(child);
            res({ exitCode: code ?? 0, stdout, stderr });
          });
        });
      },

      spawn: async ({ command, workingDirectory, env, abortSignal }) => {
        const cwd = abs(workingDirectory);
        await mkdir(cwd, { recursive: true }).catch(() => {});
        const child = nodeSpawn(command, { shell: true, cwd, env: childEnv(env), signal: abortSignal });
        children.add(child);
        const proc: SandboxProcess = {
          pid: child.pid,
          stdout: asWeb(child.stdout!),
          stderr: asWeb(child.stderr!),
          wait: () =>
            new Promise((res) =>
              child.once('close', (code) => {
                children.delete(child);
                res({ exitCode: code ?? 0 });
              }),
            ),
          kill: async () => {
            child.kill('SIGTERM');
            children.delete(child);
          },
        };
        return proc;
      },

      readFile: async ({ path }) => (existsSync(abs(path)) ? asWeb(createReadStream(abs(path))) : null),
      readBinaryFile: async ({ path }) => {
        try {
          return new Uint8Array(await readFile(abs(path)));
        } catch (e) {
          if (isENOENT(e)) return null;
          throw e;
        }
      },
      readTextFile: async ({ path, encoding = 'utf-8', startLine, endLine }) => {
        try {
          const text = await readFile(abs(path), { encoding: encoding as BufferEncoding });
          if (startLine == null && endLine == null) return text;
          const lines = text.split(/\r?\n/);
          return lines.slice((startLine ?? 1) - 1, endLine ?? lines.length).join('\n');
        } catch (e) {
          if (isENOENT(e)) return null;
          throw e;
        }
      },

      writeFile: async ({ path, content }) => {
        await mkdir(dirname(abs(path)), { recursive: true });
        const chunks = await Array.fromAsync(Readable.fromWeb(content));
        await writeFile(abs(path), Buffer.concat(chunks.map((c: Uint8Array) => Buffer.from(c))));
      },
      writeBinaryFile: async ({ path, content }) => {
        await mkdir(dirname(abs(path)), { recursive: true });
        await writeFile(abs(path), content);
      },
      writeTextFile: async ({ path, content, encoding = 'utf-8' }) => {
        await mkdir(dirname(abs(path)), { recursive: true });
        await writeFile(abs(path), content, { encoding: encoding as BufferEncoding });
      },
    };

    const killAll = () => {
      for (const c of children) c.kill('SIGTERM');
      children.clear();
    };

    const session: HarnessV1NetworkSandboxSession = {
      ...base,
      id: sessionId,
      defaultWorkingDirectory: workDir,
      ports: [port],
      getPortUrl: async ({ port: p, protocol = 'ws' }) => `${protocol}://127.0.0.1:${p}`,
      stop: async () => killAll(),
      destroy: async () => {
        killAll();
        await rm(workDir, { recursive: true, force: true });
      },
      // The reduced, infra-free view handed to user-tool execute() calls.
      restricted: () => base,
    };

    // create-new providers (we mint a fresh sandbox per session) must run the
    // adapter's bootstrap recipe themselves — this is what installs the Claude
    // Agent SDK and starts the in-sandbox bridge. Skip it and the bridge never
    // advertises its port, and startup hangs until `startupTimeoutMs`.
    await options?.onFirstCreate?.(base, { abortSignal: options?.abortSignal });

    return session;
  };

  const provider = {
    specificationVersion: 'harness-sandbox-v1',
    providerId: 'host-local',
    createSession,
  } satisfies HarnessV1SandboxProvider;

  // Defensive alias: the canary settings doc references `provider.create()`
  // while the type declares `createSession`. Expose both so either wins.
  (provider as Record<string, unknown>).create = createSession;

  return provider;
}
