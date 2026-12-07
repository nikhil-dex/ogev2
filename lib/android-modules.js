import { HOME_MODULES, parseHomeModules, homeModuleVisible } from './home-modules.js';
import { DEFAULT_OPTIONAL_FEATURES, optionalFeatureEnabled } from './optional-features.js';

const homeIds = HOME_MODULES.map(module => module.id);
const phoneIds = ['calendar', 'news', 'dictionary', 'notes', 'airnotes', 'files', 'quick-notes'];

export function mobileModuleChoices(account) {
  const home = parseHomeModules(account.homeModules);
  return Object.fromEntries(phoneIds.map(id => [id, DEFAULT_OPTIONAL_FEATURES.includes(id)
    ? optionalFeatureEnabled(account.optionalFeatures, id) : homeModuleVisible(home, id)]));
}

// Apply one choice against the latest stored array. Missing preferences mean
// all web modules are visible for legacy accounts, including desktop-only ones.
export function moduleUpdate(id, enabled) {
  if (!phoneIds.includes(id) || typeof enabled !== 'boolean') return null;
  const optional = DEFAULT_OPTIONAL_FEATURES.includes(id);
  const field = optional ? 'optionalFeatures' : 'homeModules';
  const current = { $cond: [{ $isArray: '$' + field }, '$' + field, optional ? DEFAULT_OPTIONAL_FEATURES : homeIds] };
  const values = enabled ? { $setUnion: [current, [id]] } : { $setDifference: [current, [id]] };
  return [{ $set: { [field]: values } }];
}
