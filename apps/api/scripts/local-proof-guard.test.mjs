import test from 'node:test'
import assert from 'node:assert/strict'
import { validateProofDatabaseUrl } from './local-proof-guard.mjs'

const confirm = 'disposable-empty-db'
const name = 'cfproof_abcd1234'
const local = `postgresql://${name}:synthetic-test-only@127.0.0.1:15432/${name}`

test('dedicated synthetic database on explicit loopback accepted', () => {
  const result = validateProofDatabaseUrl(local + '?schema=public', confirm)
  assert.equal(result.name, name)
  assert.equal(result.port, 15432)
  assert.equal(result.databaseUrl, local + '?schema=public')
  assert(Object.isFrozen(result))
})

test('confirmation and dedicated database identity required', () => {
  for (const value of [undefined, '', 'yes', 'production']) {
    assert.throws(() => validateProofDatabaseUrl(local, value), /confirmation/)
  }
  for (const url of [
    undefined, '', 'not a URL',
    local.replace('/' + name, '/production'),
    local.replace(name + ':', 'postgres:'),
    local.replace(':synthetic-test-only', ''),
  ]) assert.throws(() => validateProofDatabaseUrl(url, confirm))
})

test('remote, ambiguous and configuration-redirecting database URLs rejected', () => {
  for (const url of [
    local.replace('127.0.0.1', 'localhost'),
    local.replace('127.0.0.1', '192.0.2.10'),
    local.replace('127.0.0.1', '[::1]'),
    local.replace(':15432', ''),
    local.replace(':15432', ':443'),
    local + '?host=example.com',
    local + '?schema=public&schema=public',
    local + '?schema=other',
    local + '?sslcert=/example',
    local + '#unexpected',
    local.replace('postgresql:', 'https:'),
  ]) assert.throws(() => validateProofDatabaseUrl(url, confirm))
})

test('error messages do not disclose the supplied URI or synthetic secret', () => {
  try {
    validateProofDatabaseUrl(local.replace('127.0.0.1', 'example.com'), confirm)
    assert.fail('expected refusal')
  } catch (error) {
    assert(!String(error).includes('synthetic-test-only'))
    assert(!String(error).includes('example.com'))
  }
})
