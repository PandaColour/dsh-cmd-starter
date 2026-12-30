import assert from 'node:assert/strict'
import { test } from 'node:test'
import semver from 'semver'
import manifest from '../package.json' with { type: 'json' }

// The profile loader checks engines.dsh before importing the plugin. A passing
// fork unit test alone does not mean the command is actually available.
for (const [dsh, cordis] of [
  ['0.3.0-rc.5', '4.2.1'],
  ['0.4.0-alpha.1', '4.2.2-alpha.3'],
  ['0.4.0-rc.1', '4.3.0'],
  ['0.4.0-rc.2', '4.3.0'],
]) {
  test(`the profile loader and npm peers accept DSH ${dsh}`, () => {
    assert.ok(semver.satisfies(dsh, manifest.engines.dsh, { includePrerelease: true }))
    const peers = manifest.peerDependencies
    assert.ok(semver.satisfies(cordis, peers['@deepseek-ai/cordis']), `Cordis ${cordis}`)
    assert.ok(peers['@deepseek-ai/dsh-session'])
    for (const [name, range] of Object.entries(peers)) {
      if (name.startsWith('@deepseek-ai/dsh-')) assert.ok(semver.satisfies(dsh, range), name)
    }
  })
}
