import { createHash, randomBytes } from 'node:crypto';
export const codeHash = value => createHash('sha256').update(value).digest('hex');
export const newAuthorizationCode = () => randomBytes(32).toString('base64url');
export const validProof = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export function validAuthorizationRequest(input) {
  if (!validProof(input?.state) || !validProof(input?.challenge) || typeof input.redirect !== 'string') return false;
  return /^https:\/\/[a-p]{32}\.chromiumapp\.org\/oge-login$/.test(input.redirect);
}
export const verifierChallenge = verifier => createHash('sha256').update(verifier).digest('base64url');
