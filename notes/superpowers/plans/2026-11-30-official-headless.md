# Official Headless Integration Implementation Plan

**Goal:** Remove duplicated resume/JSON/driver implementation while preserving alias, continue, append-prompt and model options on the current official headless runtime.

**Architecture:** A startup adapter extracts only extension flags, resolves aliases / latest sessions, registers per-agent enhancements, then calls the public official startup provider using an isolated cmdlineArgs context. The official headlessStartup provider and runner own permissions, stdin, session adoption, execution, JSON streaming and exit status. No custom run loop or JSON projector remains.

**Tech Stack:** TypeScript NodeNext, Node built-in test runner, public DSH 0.2.2-rc.5 APIs.

## Constraints

- Upgrade after git pull: completed, main already current at 37dd414.
- Remove --resume; preserve official --session-id and --json unchanged except alias resolution.
- Extension options precede the task; -- protects literal task arguments.
- Name mappings persist; append-prompt / output cap are scoped to this invocation, no profile writes.
- Official runner remains enabled and headlessStartup must be provided.
- Do not publish or push without a request. Preserve local credentials and other profiles.

## Tasks

- [x] Add Node tests for flag extraction/forwarding, missing/invalid values, session conflicts, literal task protection; run them red before implementing src/options.ts.
- [x] Replace src/startup.ts with the official-startup adapter. Implement agent/created enhancements in src/enhancements.ts; validate targeted root agent only, model overrides, output cap, prompt scope, alias save. Delete src/runner.ts and src/json-stream.ts and compiled duplicates.
- [x] Update bundle patch to disable only the original startup row, keep official runner, install adapter. Upgrade dependency declarations/build outputs, update README and Python example to --session-id and stdin.
- [x] Build and run offline tests including real official startup help/error parsing and plugin patch checks. Smoke-test the packed plugin in an isolated DSH_HOME profile: real file read, stdin, JSON final/exit, name, ID/alias/continue resume, prompt, model options, unknown resume rejection. Keep live probe records in ignored .dsh-test.

## Verification evidence

- `git pull --ff-only`: already up to date (main, 37dd414).
- `npm run build`; `npm test`: 15 passing tests, including real Cordis fiber startup (not just direct function calls).
- `npm pack --dry-run` and offline installation of the tarball into an isolated profile: passed; obsolete runner/projector excluded.
- DSH 0.2.2-rc.5 real calls: stdin task, file read/write (byte-for-byte match), appended prompt, official JSON final and exit 0.
- Alias resume and `-c`: same session ID, remembered the unique file token. Actual persisted request headers confirm 2048/1024 output limits and model/effort override; the following invocation restored defaults.
- CLI failure checks: removed `--resume`, invalid output limit, missing session and invalid approval policy all exit nonzero with JSON error events.
- Probe records: ignored `.tools/smoke/` and `.dsh-test/`; no credentials or model transcripts included in the release package.

Review fixes: preserve literal appended prompt templates; leave effective cwd validation to official resume; reset invocation-only reasoning effort to profile defaults on the next plugin invocation.
