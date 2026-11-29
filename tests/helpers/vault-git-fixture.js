import { createHash } from 'node:crypto';
import { VaultGitHubError } from '../../lib/oge-vault-github.js';

export const H = (value) => createHash('sha1').update(value).digest('hex');
export function fixture() {
  const files = new Map();
  let head = H('head-0');
  const commits = new Map([[head, { sha: head, tree: { sha: H('tree-0') } }]]);
  const trees = new Map([[H('tree-0'), new Map()]]);
  const failRef = { value: false };
  const client = {
    branch: 'main',
    async call(path, options = {}) {
      if (path === '/git/ref/heads/main' && !options.method) return { object: { sha: head } };
      if (path === '/git/refs/heads/main' && options.method === 'PATCH') {
        if (failRef.value) throw new VaultGitHubError('github-api-error', 422);
        if (options.body.force !== false || !commits.get(options.body.sha)?.parents.includes(head)) {
          throw new VaultGitHubError('github-api-error', 422);
        }
        head = options.body.sha;
        if (failRef.afterWrite)
          throw new VaultGitHubError('github-api-error', failRef.afterWrite === 'conflict' ? 422 : 503);
        return { object: { sha: head } };
      }
      if (path.startsWith('/git/commits/') && !options.method) return commits.get(path.slice(13));
      if (path.startsWith('/git/trees/') && !options.method) {
        const tree = trees.get(path.slice(11).split('?')[0]);
        return { truncated: false, tree: [...tree].map(([filePath, value]) => ({
          path: filePath, type: 'blob', sha: value.sha,
        })) };
      }
      if (path === '/git/trees' && options.method === 'POST') {
        const copy = new Map(trees.get(options.body.base_tree));
        for (const change of options.body.tree) {
          if (change.sha === null) copy.delete(change.path);
          else copy.set(change.path, { text: change.content, sha: H(change.content) });
        }
        const next = H('tree' + trees.size);
        trees.set(next, copy);
        return { sha: next };
      }
      if (path === '/git/commits' && options.method === 'POST') {
        const next = H('commit' + commits.size);
        commits.set(next, { sha: next, tree: { sha: options.body.tree },
          parents: options.body.parents, message: options.body.message });
        return { sha: next };
      }
      if (path.startsWith('/git/blobs/')) {
        const sha = path.slice('/git/blobs/'.length);
        for (const tree of trees.values()) {
          const value = [...tree.values()].find(item => item.sha === sha);
          if (value) return { encoding: 'base64', content: Buffer.from(value.text).toString('base64') };
        }
        throw new VaultGitHubError('github-api-error', 404);
      }
      if (path.startsWith('/contents/')) {
        const filePath = path.slice(10).split('?')[0];
        const current = trees.get(commits.get(head).tree.sha).get(filePath);
        if (!current) throw new VaultGitHubError('github-api-error', 404);
        return { type: 'file', encoding: 'base64', sha: current.sha,
          content: Buffer.from(current.text).toString('base64') };
      }
      throw new Error('Unexpected GitHub request: ' + path);
    },
  };
  return { client, failRef, files, getHead: () => head, getFiles: () => trees.get(commits.get(head).tree.sha) };
}
