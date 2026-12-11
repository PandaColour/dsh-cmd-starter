import * as officialStartup from '@deepseek-ai/dsh-headless/startup';
import { extractOptions, InvocationError } from './options.js';
import { resolveAlias } from './aliases.js';
import { installEnhancements } from './enhancements.js';
import { resolveAppendedPrompts } from './prompts.js';
import { ForkError, runFork } from './fork.js';
export const name = 'cmd-startup';
export const inject = ['cmdlineArgs', 'sessionQuery', 'sessionPersistence', 'sessions'];
const extraHelp = `
Plugin additions (dsh-cmd-starter):
  --append-prompt <text>  append a system-prompt section for this invocation (repeatable)
  --append-prompt-file <path>  append a UTF-8 file's text the same way (repeatable)
  --name <alias>          name the session; restore with --session-id <alias>
  -c, --continue         resume the newest top-level session
  --provider <name>      override provider for this invocation
  --model <name>         override model for this invocation
  --max-tokens <n>       positive per-request output token cap
  --effort <level>       adapter-specific reasoning effort
  --fork                 create a child session from --session-id and exit
  --at-seq <n>           inclusive source event seq to copy (default: latest completed turn)

--resume was removed; use the official --session-id <id|alias>.
--json and all execution/permission behavior are provided by official headless.
--fork changes nothing in the source session and never starts a turn.
`;
export async function apply(ctx) {
    let json = false;
    try {
        const invocation = extractOptions(ctx.get('cmdlineArgs')?.get() ?? []);
        json = invocation.json;
        const { argv, options } = invocation;
        let appendedPrompts = [];
        if (options.fork) {
            if (invocation.help) {
                process.stdout.write(extraHelp);
            }
            else {
                const index = argv.findIndex(token => token === '--session-id' || token.startsWith('--session-id='));
                const token = argv[index] ?? '';
                const raw = token.startsWith('--session-id=') ? token.slice('--session-id='.length) : argv[index + 1];
                if (raw === undefined)
                    throw new ForkError('fork/usage', '--fork requires --session-id');
                const result = await runFork(ctx, { sessionId: resolveAlias(raw), ...(options.atSeq === undefined ? {} : { atSeq: options.atSeq }) });
                if (json) {
                    process.stdout.write(`${JSON.stringify({
                        type: 'fork',
                        sourceSessionId: result.sourceSessionId,
                        sessionId: result.sessionId,
                        ...(result.atSeq === undefined ? {} : { atSeq: result.atSeq }),
                    })}\n`);
                }
                else {
                    process.stdout.write(`${result.sessionId}\n`);
                }
            }
            exit(ctx, 0);
            return;
        }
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
            appendedPrompts = await resolveAppendedPrompts(options.appendPrompts);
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
                if (startup && !invocation.help) {
                    installEnhancements(intakeContext, {
                        appendPrompts: appendedPrompts,
                        name: options.name,
                        provider: options.provider,
                        model: options.model,
                        maxTokens: options.maxTokens,
                        effort: options.effort,
                    }, startup.sessionId);
                }
            },
        });
    }
    catch (error) {
        if (error instanceof ForkError) {
            report(ctx, error.code, error.message, json);
            exit(ctx, error.exitCode);
            return;
        }
        const message = error instanceof Error ? error.message : String(error);
        const forkUsage = error instanceof InvocationError && error.code === 'fork/usage';
        if (error instanceof InvocationError ? error.json : json) {
            process.stdout.write(`${JSON.stringify({ type: 'error', ...(forkUsage ? { code: error.code } : {}), message })}\n`);
        }
        else {
            process.stderr.write(`dsh-cmd-starter: ${message}\n`);
        }
        exit(ctx, error instanceof InvocationError ? error.exitCode : 1);
    }
}
/** Write one fork failure in the requested stream. */
function report(ctx, code, message, json) {
    if (json)
        process.stdout.write(`${JSON.stringify({ type: 'error', code, message })}\n`);
    else
        process.stderr.write(`dsh-cmd-starter: ${message}\n`);
}
/** Request process exit through the host, or fail loudly when the host cannot. */
function exit(ctx, code) {
    const quit = ctx.get('appExit');
    if (!quit) {
        process.exitCode = code;
        return;
    }
    quit(code);
}
