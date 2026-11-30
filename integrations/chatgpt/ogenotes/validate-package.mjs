#!/usr/bin/env node
// Offline preparation checks only. This script does not create an archive,
// call a provider, inspect credentials, or certify public-submission readiness.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const requireMetadata = process.argv.includes('--require-metadata');
const allowedArguments = new Set(['--require-metadata']);
const errors = [];
const pending = [];
const checked = [];
const uploadFiles = ['plugin.json', 'mcp.json', 'assets/ogenotes-logo.png'];
const preparationFiles = new Set([...uploadFiles, 'README.md', 'validate-package.mjs']);
const allowedCategories = new Set([
  'Business & Operations', 'Communication', 'Creativity', 'Data & Analytics',
  'Developer Tools', 'Education & Research', 'Entertainment', 'Finance',
  'Healthcare', 'Other', 'Productivity', 'Scientific Research', 'Security', 'Travel',
]);
const credentialFields = new Set([
  'clientsecret', 'accesstoken', 'refreshtoken', 'password', 'privatekey',
  'authorization', 'apikey', 'credentials', 'reviewercredentials',
]);
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:ogep|ogec)_[A-Za-z0-9_-]{43}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
];
const privateBindingPattern = /\b(?:asdk_app_|plugin_asdk_app_|PluginRelease_|pluginrel_)[A-Za-z0-9_]+/;
const own = (object, key) => Object.hasOwn(object || {}, key);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const textValue = (value, max = Infinity) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

function check(condition, message) {
  if (!condition) errors.push(message);
}
function equal(actual, expected, message) {
  try { assert.deepEqual(actual, expected); }
  catch { errors.push(message); }
}
function jsonFile(relative) {
  try {
    const raw = fs.readFileSync(path.join(root, relative), 'utf8');
    check(!raw.startsWith('\uFEFF'), relative + ' must be UTF-8 JSON without a BOM');
    for (const pattern of secretPatterns) check(!pattern.test(raw), relative + ' contains a possible credential');
    check(!privateBindingPattern.test(raw), relative + ' contains a private App/release binding');
    const parsed = JSON.parse(raw);
    check(object(parsed), relative + ' must contain a JSON object');
    return parsed;
  } catch {
    errors.push('Cannot parse ' + relative + ' as UTF-8 JSON');
    return {};
  }
}
function inspectFields(value, location) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => inspectFields(entry, location + '[' + index + ']'));
    return;
  }
  if (!object(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, '');
    check(!(credentialFields.has(normalized) && entry !== null && entry !== ''),
      location + '.' + key + ' must not contain credentials');
    check(!(key === 'apps' && entry !== null), location + '.apps is prohibited in an author public upload');
    check(!(key === 'hooks' && entry !== null), location + '.hooks is prohibited in this public upload');
    if (key === 'headers') check(object(entry) && Object.keys(entry).length === 0,
      location + '.headers must not contain fixed authentication or other headers');
    inspectFields(entry, location + '.' + key);
  }
}
function httpsUrl(value, label) {
  if (!textValue(value, 1024)) { errors.push(label + ' must be a nonblank HTTPS URL of at most 1024 characters'); return; }
  try {
    const url = new URL(value);
    check(url.protocol === 'https:' && !url.username && !url.password && !url.hash,
      label + ' must be absolute HTTPS without credentials or fragments');
    check(!/(^|\.)example\.(com|org|net)$/.test(url.hostname), label + ' must not use an example domain');
  } catch { errors.push(label + ' is not a valid absolute URL'); }
}
function walk(directory, prefix = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    const absolute = path.join(directory, entry.name);
    const info = fs.lstatSync(absolute);
    if (info.isSymbolicLink()) { errors.push('Symlink prohibited: ' + relative); continue; }
    check(!['.app.json', '.mcp.json', '.codex-plugin', '.git', 'node_modules'].includes(entry.name),
      'Unexpected private/compatibility/dependency component: ' + relative);
    check(!/^\.env(?:\.|$)/.test(entry.name), 'Environment file prohibited: ' + relative);
    check(!/\.(?:zip|tgz|tar|gz)$/i.test(entry.name), 'Archive must be outside the source directory: ' + relative);
    if (info.isDirectory()) walk(absolute, relative + '/');
    else check(preparationFiles.has(relative), 'Unreviewed file in preparation source: ' + relative);
  }
}
function pngAsset(relative, label, minSize) {
  check(typeof relative === 'string' && relative.length > 0 && !path.isAbsolute(relative) &&
    !relative.split(/[\\/]/).includes('..'), label + ' must be a contained relative asset path');
  if (typeof relative !== 'string' || !preparationFiles.has(relative)) {
    errors.push(label + ' must reference an included asset');
    return;
  }
  try {
    const data = fs.readFileSync(path.join(root, relative));
    check(data.length <= 5 * 1024 * 1024, label + ' exceeds 5 MiB');
    check(data.length >= 33 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      data.subarray(12, 16).toString('ascii') === 'IHDR', label + ' must be an actual PNG');
    if (data.length < 33) return;
    const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
    check(width === height && width >= minSize && width <= 4096,
      label + ' must be square, at least ' + minSize + ' pixels, and at most 4096 pixels');
    checked.push(label + ': ' + width + 'x' + height + ', ' + data.length + ' bytes');
  } catch { errors.push(label + ' asset is missing or unreadable'); }
}
function caseList(cases, count, positive) {
  const label = positive ? 'positive' : 'negative';
  check(Array.isArray(cases) && cases.length === count, 'Require exactly ' + count + ' ' + label + ' review cases');
  if (!Array.isArray(cases)) return;
  const allowed = new Set(['description', 'prompt', 'file_attachment_urls', 'expected_output_url',
    ...(positive ? ['tools_triggered', 'expected_behavior'] : [])]);
  cases.forEach((entry, index) => {
    const location = label + '[' + index + ']';
    check(object(entry), location + ' must be an object');
    if (!object(entry)) return;
    for (const key of Object.keys(entry)) check(allowed.has(key), location + ' contains unsupported field ' + key);
    for (const key of ['description', 'prompt', ...(positive ? ['tools_triggered', 'expected_behavior'] : [])])
      check(textValue(entry[key], 4000), location + '.' + key + ' must be nonblank text, not an array');
    if (own(entry, 'file_attachment_urls')) {
      check(Array.isArray(entry.file_attachment_urls), location + '.file_attachment_urls must be an array');
      if (Array.isArray(entry.file_attachment_urls)) entry.file_attachment_urls.forEach((url) => httpsUrl(url, location + ' fixture URL'));
    }
    if (own(entry, 'expected_output_url')) httpsUrl(entry.expected_output_url, location + '.expected_output_url');
  });
}

for (const argument of process.argv.slice(2)) check(allowedArguments.has(argument), 'Unknown option: ' + argument);
walk(root);
const manifest = jsonFile('plugin.json');
const mcp = jsonFile('mcp.json');
inspectFields(manifest, 'plugin.json');
inspectFields(mcp, 'mcp.json');

equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', 'Portable plugin schema declaration is missing or incorrect');
equal(manifest.name, 'ogenotes', 'Stable package name must be ogenotes');
check(typeof manifest.version === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(manifest.version),
  'Use an explicit semantic release version');
check(textValue(manifest.description, 4000), 'Package description is required');
check(object(manifest.author) && manifest.author.name === 'Nikhil', 'Keep intended author Nikhil consistent; verification remains a separate gate');
for (const key of ['skills', 'mcpServers', 'apps', 'interface']) check(!own(manifest, key), 'Do not use top-level ' + key + ' in the portable manifest');
const openai = manifest.extensions?.['com.openai'];
check(object(openai), 'OpenAI metadata must be under extensions.com.openai');
const listing = openai?.interface || {};
equal(listing.displayName, 'ogenotes', 'Display name must be exactly ogenotes');
equal(listing.developerName, 'Nikhil', 'Intended developer name must be Nikhil');
check(textValue(listing.shortDescription, 30), 'Subtitle must contain 1–30 characters');
check(textValue(listing.longDescription, 4000), 'Long description must contain 1–4000 characters');
check(allowedCategories.has(listing.category), 'Category must be an exact supported title');
equal(listing.capabilities, [], 'This tools-only plugin declares no UI capabilities');
const prompts = Array.isArray(listing.defaultPrompt) ? listing.defaultPrompt : [listing.defaultPrompt];
check(prompts.length >= 1 && prompts.length <= 3 && prompts.every((value) => textValue(value, 128) && !/[\r\n]/.test(value) && !/@/.test(value)),
  'Provide at most three single-line starter prompts of at most 128 characters without app mentions');
check(new Set(prompts.map((value) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value)).size === prompts.length,
  'Starter prompts must be unique');
for (const key of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
  if (!own(listing, key)) pending.push('Missing required public listing field: ' + key);
  else httpsUrl(listing[key], key);
}
pngAsset(listing.logo, 'logo', 256);
pngAsset(listing.composerIcon, 'composerIcon', 48);

const review = openai?.review || {};
caseList(review.test_cases?.positive, 5, true);
caseList(review.test_cases?.negative, 3, false);
check(Array.isArray(review.prompts) && review.prompts.length <= 20 &&
  review.prompts.every((value) => textValue(value, 4000)), 'Review prompts must be an array of at most 20 nonblank strings');
if (!own(review, 'demo_recording_url')) pending.push('Missing verified demo recording URL');
else httpsUrl(review.demo_recording_url, 'review.demo_recording_url');
if (!own(review, 'commerce')) pending.push('Commerce behavior has not been confirmed; declaration is intentionally absent');
else {
  check(typeof review.commerce === 'boolean', 'review.commerce must be a JSON boolean');
  if (typeof review.commerce === 'boolean') checked.push('Commerce declaration: ' + review.commerce);
}
if (own(review, 'commerce_description')) check(textValue(review.commerce_description, 4000), 'Commerce description must be nonblank text when supplied');
check(textValue(openai?.publication?.release_notes, 4000), 'Release notes are required for this preparation source');
if (!own(openai?.publication, 'countries')) pending.push('Country targeting has not been selected; countries is intentionally absent');
else {
  const countries = openai.publication.countries;
  check(Array.isArray(countries) && countries.every((country) => typeof country === 'string' && /^[A-Z]{2}$/.test(country)),
    'Country targeting must be an array of uppercase country codes; [] requires an explicit unrestricted-targeting decision');
  if (Array.isArray(countries)) {
    check(new Set(countries).size === countries.length, 'Country codes must be unique');
    checked.push(countries.length ? 'Country targeting: ' + countries.join(', ') : 'Country targeting: unrestricted (all platform-supported countries)');
  }
}

equal(mcp.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', 'Portable MCP schema declaration is missing or incorrect');
equal(Object.keys(mcp.mcpServers || {}), ['ogenotes'], 'Require one named ogenotes MCP server');
const server = mcp.mcpServers?.ogenotes || {};
equal(server.type, 'streamable-http', 'MCP transport must be streamable-http');
equal(server.url, 'https://oge.noyau.in/mcp', 'Preserve the verified hosted MCP endpoint');
for (const key of Object.keys(server)) check(['type', 'url', 'extensions'].includes(key), 'Unsupported server-level key: ' + key);
const auth = server.extensions?.['com.openai']?.auth;
equal(auth?.type, 'oauth', 'Private Notes tools require OAuth');
equal(auth?.client, { mode: 'provided', clientId: 'oge-chatgpt', tokenEndpointAuthMethod: 'none' },
  'Preserve the predefined public OAuth client; do not add a secret or change registration mode');
equal(auth?.baseScopes, ['notes:read', 'notes:write', 'subjects:write', 'subjects:delete'], 'Request only the supported Notes and subject scopes');
equal(auth?.defaultScopes, [], 'Do not inherit additional default scopes');
equal(auth?.oidcEnabled, false, 'This connection does not use OpenID Connect');
check(!own(server.extensions?.['com.openai'], 'review'), 'Single-MCP cases belong only in plugin.json');

try {
  const source = path.resolve(root, '../../../lib/oge-plugin-tools.js');
  const { OGE_NOTE_TOOLS } = await import(pathToFileURL(source).href);
  const expectedNames = ['list_subjects', 'list_notes', 'get_note', 'create_note', 'update_note', 'delete_note', 'create_subject', 'delete_subject'];
  equal(OGE_NOTE_TOOLS.map((tool) => tool.name), expectedNames, 'Actual local tool inventory differs from the eight declared behaviors');
  OGE_NOTE_TOOLS.forEach((tool, index) => {
    for (const key of ['readOnlyHint', 'openWorldHint', 'destructiveHint'])
      check(typeof tool.annotations?.[key] === 'boolean', tool.name + ' is missing boolean annotation ' + key);
    equal(tool.annotations.readOnlyHint, index < 3, tool.name + ' read-only annotation is incorrect');
    equal(tool.annotations.destructiveHint, ['update_note', 'delete_note', 'delete_subject'].includes(tool.name), tool.name + ' destructive annotation is incorrect');
    equal(tool.securitySchemes, [{ type: 'oauth2', scopes: [tool.name === 'delete_subject' ? 'subjects:delete' : tool.name === 'create_subject' ? 'subjects:write' : index < 3 ? 'notes:read' : 'notes:write'] }],
      tool.name + ' OAuth scope declaration is incorrect');
  });
  checked.push('Actual local eight-tool inventory and required annotation types');
} catch { errors.push('Cannot inspect the local eight-tool contract'); }

if (errors.length) {
  console.error('Preparation validation FAILED:');
  errors.forEach((message) => console.error('- ' + message));
} else {
  console.log('Offline package structure checks PASSED.');
  checked.forEach((message) => console.log('- ' + message));
  console.log('- Intended upload inventory: ' + uploadFiles.join(', '));
}
if (pending.length) {
  console.log('Incomplete metadata:');
  pending.forEach((message) => console.log('- ' + message));
}
console.log('Manual gates remain: verified publisher identity, actual listing-page content/access, reviewer account and fixture access, formal case evidence, playable hosted demo, and final portal connection/scans/attestations.');
console.log('This command creates no archive and does not certify submission readiness.');
process.exitCode = errors.length || (requireMetadata && pending.length) ? 1 : 0;

