/**
 * poc.ts — drive Claude Code through Vercel AI SDK's HarnessAgent, on a
 * host-backed (non-Vercel) sandbox, authenticated with your Claude
 * subscription.
 *
 * Auth: we pass NO `auth` to the adapter and the host sandbox strips
 * ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN from the child env, so the spawned
 * `claude` falls back to your logged-in subscription (or CLAUDE_CODE_OAUTH_TOKEN
 * if you exported one via `claude setup-token`).
 *
 *   node poc.ts "your prompt here"
 */
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';
import { createHostSandbox } from './host-sandbox.ts';

const prompt =
  process.argv.slice(2).join(' ').trim() ||
  'Use the bash tool to run `pwd` and `node -v`, then tell me the working directory and node version in one sentence.';

const agent = new HarnessAgent({
  // No `auth` block -> the underlying `claude` uses your subscription creds.
  harness: claudeCode,
  sandbox: createHostSandbox(),
  // POC convenience: don't pause for per-tool approval.
  permissionMode: 'allow-all',
});

console.log('▶ booting host-backed Claude Code (subscription auth, no isolation)…');
console.log(`▶ prompt: ${prompt}\n`);

const session = await agent.createSession();
try {
  const result = await agent.stream({ session, prompt });

  // The harness exposes the full event stream as `.stream`; fall back to
  // `.fullStream` (AI SDK's name) across canary revisions.
  const stream = (result as any).fullStream ?? (result as any).stream;

  for await (const part of stream as AsyncIterable<any>) {
    switch (part.type) {
      case 'text':
      case 'text-delta':
        process.stdout.write(part.text ?? part.delta ?? '');
        break;
      case 'tool-call':
        console.log(`\n  ⚙︎ ${part.toolName}(${JSON.stringify(part.input ?? part.args ?? {})})`);
        break;
      case 'tool-result':
        console.log(`  ✓ ${part.toolName} done`);
        break;
      case 'error':
        console.error('\n  ✗', part.error);
        break;
      // text-start/finish/step-* etc. are intentionally ignored.
    }
  }

  const usage = await Promise.resolve((result as any).usage).catch(() => undefined);
  console.log('\n\n— done —');
  if (usage) console.log('usage:', usage);
} finally {
  await session.destroy();
}
