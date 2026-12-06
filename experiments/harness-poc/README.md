# harness-poc

Drive **Claude Code** through Vercel **AI SDK `HarnessAgent`** — on a **host-backed
(non-Vercel) sandbox**, authenticated with your **Claude subscription**.

```
┌─────────────────────────────────────────────────────────────────┐
│ poc.ts  (control plane / your Node script)                      │
│   HarnessAgent({ harness: claudeCode, sandbox: hostSandbox })   │
│        │ createSession() → stream({ prompt })                   │
│        ▼                                                         │
│   @ai-sdk/harness-claude-code  ── bootstrap recipe ──┐          │
└──────────────────────────────────────────────────────┼─────────┘
                                                        ▼
            host-sandbox.ts  (HarnessV1SandboxProvider, THIS host)
              run/spawn → child_process     files → fs
              getPortUrl → ws://127.0.0.1:<port>
                                                        │
                            installs @anthropic-ai/claude-agent-sdk,
                            starts a bridge that binds <port>, then:
                                                        ▼
                    ┌──────────────── WebSocket ────────────────┐
                    │  real `claude` CLI  ⇄  HarnessAgent stream │
                    │  auth: your subscription (no API key set)  │
                    └────────────────────────────────────────────┘
```

Why host-backed instead of Vercel: the `claudeCode` adapter is *bridge-backed* —
it runs the real `claude` over a WebSocket on a real port, so the sandbox must
run real processes and expose a port. The only bundled provider that qualifies
is `@ai-sdk/sandbox-vercel` (cloud). `@ai-sdk/sandbox-just-bash` is an in-process
FS simulator and can't host the bridge. The sandbox slot is a pluggable
interface, so `host-sandbox.ts` implements it over this machine.

⚠️ **No isolation.** `claude` runs on your real box against a scratch temp dir.
Throwaway POC only.

## Prerequisites

- **Node 24** (runs `.ts` directly).
- **Logged into Claude Code** on this machine with the subscription you want to
  use (`claude` → check with `claude /status`), or a `CLAUDE_CODE_OAUTH_TOKEN`
  exported (see Auth below).
- **Approve pnpm build scripts once.** The adapter bootstraps the runtime with
  `pnpm` (via corepack), and pnpm 11 refuses the `@anthropic-ai/claude-code`
  native postinstall (`ERR_PNPM_IGNORED_BUILDS`) until you approve it. This is
  config-only — env vars don't work:
  ```bash
  pnpm config set dangerouslyAllowAllBuilds true
  ```
  (Corepack's first-run download prompt is already handled by the provider.)

## Run

```bash
cd experiments/harness-poc
npm install
npm start            # uses a default prompt
npm start "list the files here and summarise the repo in one line"
```

Expected first-run boot: corepack fetches pnpm, the adapter installs the Claude
Agent SDK into `/tmp/harness/claude-code`, starts a WebSocket bridge, and streams
Claude Code's `bash`/text events back. Example output:

```
  ⚙︎ bash({"command":"pwd"})
  ✓ bash done
The working directory is `…/harness-host/session-…/claude-code-…`.
— done —
usage: { inputTokens: …, outputTokens: …, totalTokens: … }
```

## Auth — using your Claude subscription (not an API key)

The adapter only exposes API-key auth (`auth.anthropic.apiKey` / `authToken` /
`gateway.apiKey`). To ride your subscription we go *around* it: pass no `auth`,
and `host-sandbox.ts` strips `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` from
the child env (they outrank the subscription credential in Claude's resolution
order — leave one in and you get billed pay-as-you-go silently).

Two ways the spawned `claude` then finds your subscription:

1. **You're logged into Claude Code on this machine** — it reads the stored
   OAuth creds. Simplest, but on macOS those live in the Keychain and a freshly
   installed `claude` binary *may* be denied access (you'd see an auth error).
2. **Deterministic (recommended):** mint a subscription token and export it —
   the host sandbox passes it straight through:
   ```bash
   claude setup-token                     # prints a long-lived sub token
   export CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...
   npm start
   ```

> Billing note (as of 2026-06-16): Anthropic's June-15 change that would move
> Agent-SDK usage to a separate capped monthly credit ($20 Pro / $100 Max-5x /
> $200 Max-20x at API rates) is **paused**, so subscription SDK usage currently
> draws from your normal interactive limits. That can flip back — don't rely on
> it.

## Known caveats

- **Canary, pinned.** Versions are pinned (`harness@1.0.0-canary.13`,
  `harness-claude-code@1.0.0-canary.9`); newer canaries may break the API this
  was written against.
- **Subscription-through-the-adapter is empirical.** The adapter is built for
  API keys; the host-credential-inheritance path isn't documented. If boot
  hangs ~120s then fails, it's the bridge not authenticating — use the
  `CLAUDE_CODE_OAUTH_TOKEN` path above.
- **Stream part shapes** vary across canaries; `poc.ts` reads defensively.
