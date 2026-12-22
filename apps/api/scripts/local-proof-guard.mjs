import { URL } from 'node:url'

/**
 * Local proof runner guard, not a database identity/authentication mechanism.
 * Only an operator-owned, newly created, throwaway loopback database is valid.
 * A loopback tunnel/proxy to another database is explicitly forbidden.
 */
export function validateProofDatabaseUrl(raw, confirmation) {
  if (confirmation !== 'disposable-empty-db') {
    throw new Error('Explicit disposable-empty-db confirmation required')
  }
  if (typeof raw !== 'string' || !raw.length) {
    throw new Error('Set CODEFORGE_LOCAL_PROOF_DATABASE_URL for a synthetic database')
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Invalid local proof database URL')
  }
  const port = Number(url.port)
  const name = url.pathname.slice(1)
  // Explicitly disallow socket paths, redirects, implicit ports, escaped names,
  // additional query options, remote hosts, and non-dedicated usernames.
  const namePattern = /^cfproof_[a-z0-9]{8,32}$/
  if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
      url.hostname !== '127.0.0.1' || !url.port ||
      !Number.isInteger(port) || port < 1024 || port > 65535 ||
      !namePattern.test(name) || url.username !== name || !url.password ||
      url.hash || [...url.searchParams].some(([key, value]) =>
        key !== 'schema' || value !== 'public') ||
      url.searchParams.getAll('schema').length > 1) {
    throw new Error('Refusing database URL: use a dedicated cfproof_<random> user/database on explicit 127.0.0.1 port')
  }
  return Object.freeze({ databaseUrl: raw, name, port })
}
