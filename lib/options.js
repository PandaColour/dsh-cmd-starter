const extraValues = new Set(['--append-prompt', '--append-prompt-file', '--name', '--provider', '--model', '--max-tokens', '--effort', '--at-seq']);
// Operand boundaries, not a second implementation of official validation.
const officialValues = new Set(['--session-id', '--permission-mode', '--approval-policy', '--add-dir']);
/** A rejected invocation. Fork-mode rejections carry the public `fork/usage` code and exit 2. */
export class InvocationError extends Error {
    json;
    code;
    exitCode;
    constructor(message, json, code = 'usage', exitCode = 1) {
        super(message);
        this.json = json;
        this.code = code;
        this.exitCode = exitCode;
        this.name = 'InvocationError';
    }
}
export function extractOptions(input) {
    const options = { appendPrompts: [], continueLatest: false, fork: false };
    const argv = [];
    const sessionValueIndexes = [];
    const sessionFlagIndexes = [];
    let json = false;
    let help = false;
    let forkMentioned = false;
    let error;
    for (let index = 0; index < input.length; index++) {
        const token = input[index];
        if (token === '--') {
            argv.push(...input.slice(index));
            break;
        }
        const equals = token.indexOf('=');
        const flag = equals < 0 ? token : token.slice(0, equals);
        if (token === '--fork') {
            options.fork = true;
            forkMentioned = true;
            continue;
        }
        if (token.startsWith('--fork=')) {
            forkMentioned = true;
            error ??= '--fork does not take a value';
            continue;
        }
        if (extraValues.has(flag)) {
            const value = equals < 0 ? input[index + 1] : token.slice(equals + 1);
            if (value === undefined || (equals < 0 && value.startsWith('--') && flag !== '--append-prompt' && flag !== '--append-prompt-file')) {
                error ??= `${flag} requires a value`;
                continue;
            }
            if (equals < 0)
                index++;
            if (flag === '--append-prompt')
                options.appendPrompts.push({ kind: 'text', text: value });
            else if (flag === '--append-prompt-file') {
                if (!value.trim())
                    error ??= '--append-prompt-file requires a non-empty path';
                else
                    options.appendPrompts.push({ kind: 'file', path: value });
            }
            else if (flag === '--max-tokens') {
                const number = Number(value);
                if (!Number.isSafeInteger(number) || number < 1)
                    error ??= '--max-tokens needs a positive safe integer';
                else
                    options.maxTokens = number;
            }
            else if (flag === '--at-seq') {
                const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
                if (!Number.isSafeInteger(number))
                    error ??= '--at-seq needs a non-negative integer';
                else
                    options.atSeq = number;
            }
            else if (!value.trim())
                error ??= `${flag} requires a non-empty value`;
            else if (flag === '--name')
                options.name = value;
            else if (flag === '--provider')
                options.provider = value;
            else if (flag === '--model')
                options.model = value;
            else if (flag === '--effort')
                options.effort = value;
            continue;
        }
        if (token === '-c' || token === '--continue') {
            options.continueLatest = true;
            continue;
        }
        if (token === '--json')
            json = true;
        if (token === '-h' || token === '--help')
            help = true;
        argv.push(token);
        if (officialValues.has(flag)) {
            if (flag === '--session-id' && equals >= 0) {
                sessionValueIndexes.push(argv.length - 1);
                sessionFlagIndexes.push(argv.length - 1);
            }
            if (equals < 0 && index + 1 < input.length) {
                if (flag === '--session-id')
                    sessionFlagIndexes.push(argv.length - 1);
                argv.push(input[++index]);
                if (flag === '--session-id')
                    sessionValueIndexes.push(argv.length - 1);
            }
        }
    }
    if (options.atSeq !== undefined && !options.fork)
        error ??= '--at-seq requires --fork';
    if (options.fork)
        error ??= forkViolation(options, argv, sessionValueIndexes, sessionFlagIndexes);
    if (options.continueLatest && sessionValueIndexes.length && !options.fork)
        error ??= '--continue and --session-id are mutually exclusive';
    const forkUsage = forkMentioned || options.atSeq !== undefined;
    if (error)
        throw new InvocationError(error, json, forkUsage ? 'fork/usage' : 'usage', forkUsage ? 2 : 1);
    return { argv, options, json, help, sessionValueIndexes };
}
/** Why fork-only mode rejects this invocation, if it does. */
function forkViolation(options, argv, sessionValueIndexes, sessionFlagIndexes) {
    if (options.continueLatest)
        return '--fork requires --session-id; --continue is not supported';
    if (options.name !== undefined)
        return '--fork does not create a --name alias';
    if (options.appendPrompts.length > 0)
        return '--fork does not accept --append-prompt or --append-prompt-file';
    if (options.provider !== undefined || options.model !== undefined || options.maxTokens !== undefined || options.effort !== undefined) {
        return '--fork does not accept model overrides';
    }
    if (sessionValueIndexes.length === 0)
        return '--fork requires --session-id';
    if (sessionValueIndexes.length > 1)
        return '--fork accepts exactly one --session-id';
    const allowed = new Set([...sessionValueIndexes, ...sessionFlagIndexes]);
    if (argv.some((token, index) => token !== '--json' && !allowed.has(index))) {
        return '--fork accepts only --session-id, --at-seq, --json and --help';
    }
    return undefined;
}
