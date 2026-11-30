import { createHash, randomBytes } from 'node:crypto';
import { ownerMutationFilter } from './active-owner-mutation.js';
import { publicSiteOrigin } from './site-metadata.js';

export const SCOPES = ['notes:read', 'notes:write', 'subjects:write', 'subjects:delete'];
const hash = (value) => createHash('sha256').update(value).digest('hex');
const secret = (prefix) => prefix + randomBytes(32).toString('base64url');
const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
export const pkceChallenge = (verifier) => createHash('sha256').update(verifier).digest('base64url');
export function pluginOAuthConfig(env = process.env) {
  if (env.OGE_CHATGPT_PLUGIN_ENABLED !== 'true') return null;
  const origin = publicSiteOrigin(env.OGE_PUBLIC_SITE_URL);
  const clientId = env.OGE_CHATGPT_CLIENT_ID;
  const redirectUri = env.OGE_CHATGPT_REDIRECT_URI;
  if (!origin || !clientId || clientId.length > 256 || !redirectUri) return null;
  try {
    const uri = new URL(redirectUri);
    if (uri.protocol !== 'https:' || uri.username || uri.password || uri.hash || uri.search || uri.origin !== 'https://chatgpt.com' || !/^\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/.test(uri.pathname)) return null;
  } catch { return null; }
  return { origin, resource: origin + '/mcp', clientId, redirectUri };
}

export function parseAuthorization(params, config) {
  if (!config) throw new TypeError('Plugin authorization is unavailable.');
  const get = (key) => params.get(key);
  for (const key of ['client_id','redirect_uri','resource','response_type','code_challenge_method','code_challenge','scope','state']) {
    if (params.getAll(key).length > 1) throw new TypeError('Duplicate authorization parameter.');
  }
  const scopes = [...new Set((get('scope') || 'notes:read').split(' ').filter(Boolean))];
  if (get('client_id') !== config.clientId || get('redirect_uri') !== config.redirectUri ||
      get('resource') !== config.resource || get('response_type') !== 'code' ||
      get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(get('code_challenge') || '') ||
      !scopes.length || scopes.some(s => !SCOPES.includes(s)) || (get('state') || '').length > 1024)
    throw new TypeError('Invalid authorization request.');
  return { clientId: config.clientId, redirectUri: config.redirectUri, resource: config.resource, challenge: get('code_challenge'), scopes, state: get('state') || '' };
}

export async function issuePluginCode(db, ownerId, sessionVersion, request, now = Date.now()) {
  const code = secret('ogec_');
  const result = await db.collection('users').updateOne(ownerMutationFilter(ownerId, { sessionVersion }), {
    $set: { ogePluginCode: { hash: hash(code), clientId: request.clientId, redirectUri: request.redirectUri, resource: request.resource, challenge: request.challenge, scopes: request.scopes, sessionVersion, expiresAt: new Date(now + 5 * 60000) } },
  });
  if (result.matchedCount !== 1) throw new Error('Account session changed.');
  return code;
}

export async function exchangePluginCode(db, params, config, now = Date.now()) {
  const get = key => params.get(key);
  for (const key of ['grant_type','client_id','redirect_uri','resource','code','code_verifier']) if (params.getAll(key).length !== 1) return null;
  if (!config || get('grant_type') !== 'authorization_code' || get('client_id') !== config.clientId ||
      get('redirect_uri') !== config.redirectUri || get('resource') !== config.resource ||
      !/^ogec_[A-Za-z0-9_-]{43}$/.test(get('code') || '') || !verifierPattern.test(get('code_verifier') || '')) return null;
  const filter = {
    'ogePluginCode.hash': hash(get('code')), 'ogePluginCode.clientId': config.clientId,
    'ogePluginCode.redirectUri': config.redirectUri, 'ogePluginCode.resource': config.resource,
    'ogePluginCode.challenge': pkceChallenge(get('code_verifier')),
    'ogePluginCode.expiresAt': { $gt: new Date(now) },
  };
  const users = db.collection('users');
  const owner = await users.findOne(filter, { projection: { googleSub: 1, ogePluginCode: 1 } });
  if (!owner?.googleSub) return null;
  const pending = owner.ogePluginCode;
  const accessToken = secret('ogep_');
  const seconds = 86400;
  const grant = { hash: hash(accessToken), clientId: config.clientId, resource: config.resource, scopes: pending.scopes, sessionVersion: pending.sessionVersion, createdAt: new Date(now), expiresAt: new Date(now + seconds * 1000) };
  const changed = await users.updateOne({ ...ownerMutationFilter(owner.googleSub, { sessionVersion: pending.sessionVersion }), ...filter }, { $set: { ogePluginGrant: grant }, $unset: { ogePluginCode: '' } });
  if (changed.matchedCount !== 1) return null;
  return { access_token: accessToken, token_type: 'Bearer', expires_in: seconds, scope: grant.scopes.join(' ') };
}

export async function authenticatePluginToken(db, authorization, config, now = Date.now()) {
  if (!config || typeof authorization !== 'string') return null;
  // HTTP auth schemes are case-insensitive (RFC 9110); Bearer allows one or
  // more spaces (RFC 6750). The credential itself stays byte-for-byte exact.
  const credential = /^Bearer +([^\s]+)$/i.exec(authorization)?.[1];
  if (!/^ogep_[A-Za-z0-9_-]{43}$/.test(credential || '')) return null;
  const filter = { 'ogePluginGrant.hash': hash(credential), 'ogePluginGrant.clientId': config.clientId, 'ogePluginGrant.resource': config.resource, 'ogePluginGrant.expiresAt': { $gt: new Date(now) } };
  const users = db.collection('users');
  const owner = await users.findOne(filter, { projection: { googleSub: 1, ogePluginGrant: 1 } });
  if (!owner?.googleSub || !Array.isArray(owner.ogePluginGrant.scopes)) return null;
  const grant = owner.ogePluginGrant;
  const live = await users.findOne({ ...ownerMutationFilter(owner.googleSub, { sessionVersion: grant.sessionVersion }), ...filter }, { projection: { _id: 1 } });
  return live ? { ownerId: owner.googleSub, sessionVersion: grant.sessionVersion, scopes: grant.scopes, grantHash: grant.hash } : null;
}

export async function revokePluginGrant(db, ownerId, sessionVersion) {
  const changed = await db.collection('users').updateOne(ownerMutationFilter(ownerId, { sessionVersion }), { $unset: { ogePluginGrant: '', ogePluginCode: '' } });
  return changed.matchedCount === 1;
}

export function authorizationMetadata(config) {
  return { issuer: config.origin, authorization_response_iss_parameter_supported: true, authorization_endpoint: config.origin + '/chatgpt/authorize', token_endpoint: config.origin + '/api/chatgpt/token', response_types_supported: ['code'], grant_types_supported: ['authorization_code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: SCOPES };
}
export function resourceMetadata(config) {
  return { resource: config.resource, authorization_servers: [config.origin], scopes_supported: SCOPES, bearer_methods_supported: ['header'] };
}
