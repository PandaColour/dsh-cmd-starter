import * as officialStartup from '@deepseek-ai/dsh-headless/startup';
import { extractOptions, InvocationError } from './options.js';
import { resolveAlias } from './aliases.js';
import { installEnhancements } from './enhancements.js';
export const name = 'cmd-startup';
export const inject = ['cmdlineArgs', 'sessionQuery'];
const extraHelp = `
Plugin additions (dsh-cmd-starter):
  --append-prompt <text>  append a system-prompt section for this invocation (repeatable)
  --name <alias>          name the session; restore with --session-id <alias>
  -c, --continue         resume the newest top-level session
  --provider <name>      override provider for this invocation
  --model <name>         override model for this invocation
  --max-tokens <n>       positive per-request output token cap
  --effort <level>       adapter-specific reasoning effort

--resume was removed; use the official --session-id <id|alias>.
--json and all execution/permission behavior are provided by official headless.
`;
export async function apply(ctx) {
    let json = false;
    try {
        const invocation = extractOptions(ctx.get('cmdlineArgs')?.get() ?? []);
        json = invocation.json;
        const { argv, options } = invocation;
        if (invocation.help) {
            process.stdout.write(extraHelp);
        }
        else {
            for (const index of invocation.sessionValueIndexes) {
                const value = argv[index];
                argv[index] = value.startsWith('--session-id=')
                    ? `--session-id=${resolveAlias(value.slice('--session-id='.length))}`
                    : resolveAlias(value);
            }
            if (options.continueLatest) {
                const records = await ctx.sessionQuery.listSessions();
                const latest = records.find(record => record.header.origin !== 'subagent');
                if (!latest)
                    throw new Error('No session to continue');
                argv.unshift('--session-id', latest.header.id);
            }
        }
        // Only argv is isolated. headlessStartup remains visible to the official
        // runner AND sandbox-policy (file/bash tools depend on that provider).
        const parserContext = ctx.isolate('cmdlineArgs');
        parserContext.provide('cmdlineArgs', { get: () => argv });
        // A child plugin waits for this fiber's argv provider to become ACTIVE.
        // Calling the parser inline would read an unpublished service during boot.
        parserContext.plugin({
            name: 'cmd-official-intake',
            inject: officialStartup.inject,
            apply(intakeContext) {
                officialStartup.apply(intakeContext);
                const startup = intakeContext.get('headlessStartup', false);
                if (startup && !invocation.help)
                    installEnhancements(intakeContext, options, startup.sessionId);
            },
        });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof InvocationError ? error.json : json) {
            process.stdout.write(`${JSON.stringify({ type: 'error', message })}\n`);
        }
        else {
            process.stderr.write(`dsh-cmd-starter: ${message}\n`);
        }
        const exit = ctx.get('appExit');
        if (!exit)
            throw error;
        exit(1);
    }
}
