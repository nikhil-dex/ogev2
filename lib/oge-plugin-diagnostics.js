import { randomUUID } from 'node:crypto';
import { OGE_NOTE_TOOLS } from './oge-plugin-tools.js';

const operations = new Set(OGE_NOTE_TOOLS.map((tool) => tool.name));
const names = new Set([
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError',
  'OgePluginError', 'VaultGitHubError', 'VaultSubjectLockedError',
  'MongoError', 'MongoServerError', 'MongoNetworkError', 'MongoNetworkTimeoutError',
  'MongoServerSelectionError', 'MongoOperationTimeoutError', 'MongoTransactionError',
  'MongoUnexpectedServerResponseError',
]);
const timeoutCodes = new Set(['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT']);
const networkCodes = new Set(['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_SOCKET']);
const codes = new Set([...timeoutCodes, ...networkCodes, 50, 91, 112, 189, 251, 11000, 11600, 11601, 11602]);
const statuses = new Set([400, 401, 403, 404, 408, 409, 413, 422, 429, 500, 502, 503, 504]);

function field(error, key) {
  // A thrown value may have getters or be a Proxy. Diagnostics must never
  // replace the original failure, and never serialize the thrown object.
  try { return error?.[key]; } catch { return undefined; }
}

function summary(error) {
  const name = field(error, 'name'), code = field(error, 'code'), status = field(error, 'status');
  return {
    name: names.has(name) ? name : 'UnknownError',
    code: codes.has(code) ? code : null,
    status: statuses.has(status) ? status : null,
  };
}

function category({ name, code, status }) {
  if (name === 'OgePluginError' || name === 'VaultSubjectLockedError') return 'domain';
  if (name === 'AbortError') return 'aborted';
  if (name === 'TimeoutError' || name === 'MongoNetworkTimeoutError' ||
      name === 'MongoOperationTimeoutError' || timeoutCodes.has(code)) return 'timeout';
  if (networkCodes.has(code) || name === 'MongoNetworkError') return 'network';
  if (name.startsWith('Mongo')) return 'database';
  if (name === 'VaultGitHubError') {
    if (status === 401 || status === 403) return 'provider_authorization';
    if (status === 409 || status === 422) return 'provider_conflict';
    if (status === 429) return 'provider_rate_limit';
    return 'provider';
  }
  return name === 'UnknownError' ? 'unknown' : 'runtime';
}

function defaultReporter(record) {
  console.error(JSON.stringify(record));
}

// Only this newly constructed, finite-shape record crosses the logging
// boundary. Never add request IDs/headers, arguments, principals, error
// messages, stacks, provider responses or recursive causes here.
export function reportPluginFailure({ operation, phase, error }, reporter = defaultReporter) {
  const diagnosticId = randomUUID();
  const failure = summary(error), cause = field(error, 'cause');
  const record = Object.freeze({
    event: 'ogenotes.mcp.failure', diagnosticId,
    operation: operations.has(operation) ? operation : 'unknown',
    phase: phase === 'authenticate' || phase === 'execute' ? phase : 'unknown',
    errorName: failure.name, errorCode: failure.code, status: failure.status,
    errorCategory: category(failure),
    causeCategory: cause == null ? 'none' : category(summary(cause)),
  });
  try {
    // Logging is best-effort and never awaited: a failed or slow reporter
    // cannot change the tool outcome or cause a note operation to be retried.
    Promise.resolve(reporter(record)).catch(() => {});
  } catch { /* Diagnostics must not make an existing failure worse. */ }
  return diagnosticId;
}
