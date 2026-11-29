import test from 'node:test';
import assert from 'node:assert/strict';
import { pluginOAuthConfig, parseAuthorization, pkceChallenge, issuePluginCode, exchangePluginCode, authenticatePluginToken, revokePluginGrant, authorizationMetadata, resourceMetadata } from '../lib/oge-plugin-oauth.js';
import { loginReturn } from '../lib/oge-login-return.js';

const sessionVersion = '12345678-1234-4234-8234-123456789abc';
const env = { OGE_CHATGPT_PLUGIN_ENABLED: 'true', OGE_PUBLIC_SITE_URL: 'https://oge.example.com', OGE_CHATGPT_CLIENT_ID: 'test-client', OGE_CHATGPT_REDIRECT_URI: 'https://chatgpt.com/connector_platform_oauth_redirect' };
const config = pluginOAuthConfig(env);
const verifier = 'a'.repeat(43);
const now = 1700000000000;
function authorization() {
  return new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, resource: config.resource, response_type: 'code', code_challenge_method: 'S256', code_challenge: pkceChallenge(verifier), scope: 'notes:read notes:write', state: 'test-state' });
}
function exchange(code, proof = verifier) {
  return new URLSearchParams({ grant_type: 'authorization_code', client_id: config.clientId, redirect_uri: config.redirectUri, resource: config.resource, code, code_verifier: proof });
}
function database() {
  const user = { googleSub: 'test-owner', sessionVersion };
  const value = (key) => key.split('.').reduce((x, part) => x?.[part], user);
  const matches = filter => Object.entries(filter).every(([key, wanted]) => {
    const actual = value(key);
    return wanted && typeof wanted === 'object' && '$gt' in wanted ? actual > wanted.$gt : actual === wanted;
  });
  const collection = {
    async findOne(filter) { return matches(filter) ? structuredClone(user) : null; },
    async updateOne(filter, update) {
      if (!matches(filter)) return { matchedCount: 0 };
      Object.assign(user, update.$set || {});
      for (const key of Object.keys(update.$unset || {})) delete user[key];
      return { matchedCount: 1 };
    }
  };
  return { user, db: { collection(name) { assert.equal(name, 'users'); return collection; } } };
}

test('OAuth is disabled by default and bound to configured client, HTTPS callback, resource and S256', () => {
  assert.equal(pluginOAuthConfig({ ...env, OGE_CHATGPT_PLUGIN_ENABLED: 'false' }), null);
  assert.equal(pluginOAuthConfig({ ...env, OGE_CHATGPT_REDIRECT_URI: 'https://evil.example/callback' }), null);
  assert.equal(authorizationMetadata(config).code_challenge_methods_supported[0], 'S256');
  assert.equal(authorizationMetadata(config).authorization_response_iss_parameter_supported, true);
  assert.equal(authorizationMetadata(config).issuer, resourceMetadata(config).authorization_servers[0]);
  assert.equal(resourceMetadata(config).resource, config.resource);
  assert.deepEqual(parseAuthorization(authorization(), config).scopes, ['notes:read','notes:write']);
  for (const [key, invalid] of [['client_id','unknown'], ['redirect_uri','https://evil.example'], ['resource','https://other.example/mcp'], ['code_challenge_method','plain'], ['scope','admin']]) {
    const params = authorization(); params.set(key, invalid);
    assert.throws(() => parseAuthorization(params, config), /Invalid authorization/);
  }
  const duplicate = authorization(); duplicate.append('client_id','test-client');
  assert.throws(() => parseAuthorization(duplicate, config), /Duplicate/);
});

test('authorization code is hashed, short-lived, PKCE-bound and consumed exactly once', async () => {
  const { db, user } = database();
  const code = await issuePluginCode(db, user.googleSub, sessionVersion, parseAuthorization(authorization(), config), now);
  assert.notEqual(user.ogePluginCode.hash, code);
  assert.equal(await exchangePluginCode(db, exchange(code, 'b'.repeat(43)), config, now), null);
  const token = await exchangePluginCode(db, exchange(code), config, now);
  assert.equal(token.token_type, 'Bearer');
  assert.equal(token.expires_in, 86400);
  assert.notEqual(user.ogePluginGrant.hash, token.access_token);
  assert.equal(await exchangePluginCode(db, exchange(code), config, now), null);
  assert.equal((await authenticatePluginToken(db, 'Bearer ' + token.access_token, config, now)).ownerId, user.googleSub);
  assert.equal(await authenticatePluginToken(db, 'Bearer ' + token.access_token, {...config, resource: 'https://other.example/mcp'}, now), null);
  assert.equal(await authenticatePluginToken(db, 'Bearer ' + token.access_token, config, now + 86400000), null);
  assert.equal(await revokePluginGrant(db, user.googleSub, sessionVersion), true);
  assert.equal(await authenticatePluginToken(db, 'Bearer ' + token.access_token, config, now), null);
});

test('expired codes and changed account sessions cannot issue or authenticate grants', async () => {
  const { db, user } = database();
  const request = parseAuthorization(authorization(), config);
  let code = await issuePluginCode(db, user.googleSub, sessionVersion, request, now);
  assert.equal(await exchangePluginCode(db, exchange(code), config, now + 300000), null);
  code = await issuePluginCode(db, user.googleSub, sessionVersion, request, now);
  user.sessionVersion = '87654321-1234-4234-8234-123456789abc';
  assert.equal(await exchangePluginCode(db, exchange(code), config, now), null);
  code = await issuePluginCode(db, user.googleSub, user.sessionVersion, request, now);
  const token = await exchangePluginCode(db, exchange(code), config, now);
  user.sessionVersion = sessionVersion;
  assert.equal(await authenticatePluginToken(db, 'Bearer ' + token.access_token, config, now), null);
});

test('login resume allows only internal authorization routes', () => {
  assert.equal(loginReturn('/chatgpt/authorize?state=test'), '/chatgpt/authorize?state=test');
  assert.equal(loginReturn('/extension/authorize?state=test'), '/extension/authorize?state=test');
  for (const url of ['//evil.example', 'https://evil.example', '/chatgpt/authorize/else?x=1', '/chatgpt/authorize?x=1#fragment']) assert.equal(loginReturn(url), '/');
});
