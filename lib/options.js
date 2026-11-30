const extraValues = new Set(['--append-prompt', '--name', '--provider', '--model', '--max-tokens', '--effort']);
// Operand boundaries, not a second implementation of official validation.
const officialValues = new Set(['--session-id', '--permission-mode', '--approval-policy', '--add-dir']);
export class InvocationError extends Error {
    json;
    constructor(message, json) {
        super(message);
        this.json = json;
    }
}
export function extractOptions(input) {
    const options = { appendPrompts: [], continueLatest: false };
    const argv = [];
    const sessionValueIndexes = [];
    let json = false;
    let help = false;
    let error;
    for (let index = 0; index < input.length; index++) {
        const token = input[index];
        if (token === '--') {
            argv.push(...input.slice(index));
            break;
        }
        const equals = token.indexOf('=');
        const flag = equals < 0 ? token : token.slice(0, equals);
        if (extraValues.has(flag)) {
            const value = equals < 0 ? input[index + 1] : token.slice(equals + 1);
            if (value === undefined || (equals < 0 && value.startsWith('--') && flag !== '--append-prompt')) {
                error ??= `${flag} requires a value`;
                continue;
            }
            if (equals < 0)
                index++;
            if (flag === '--append-prompt')
                options.appendPrompts.push(value);
            else if (flag === '--max-tokens') {
                const number = Number(value);
                if (!Number.isSafeInteger(number) || number < 1)
                    error ??= '--max-tokens needs a positive safe integer';
                else
                    options.maxTokens = number;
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
            if (flag === '--session-id' && equals >= 0)
                sessionValueIndexes.push(argv.length - 1);
            if (equals < 0 && index + 1 < input.length) {
                argv.push(input[++index]);
                if (flag === '--session-id')
                    sessionValueIndexes.push(argv.length - 1);
            }
        }
    }
    if (options.continueLatest && sessionValueIndexes.length)
        error ??= '--continue and --session-id are mutually exclusive';
    if (error)
        throw new InvocationError(error, json);
    return { argv, options, json, help, sessionValueIndexes };
}
