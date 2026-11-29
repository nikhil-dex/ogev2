'use server';
import { signIn } from '../../auth.js';
function destination(formData) {
  const value = formData?.get('extensionReturn');
  return typeof value === 'string' && /^\/extension\/authorize\?[^#]*$/.test(value) ? value : '/';
}
export async function signInWithGoogle(formData) {
  await signIn('google', { redirectTo: destination(formData) });
}
export async function signInWithGitHub(formData) {
  await signIn('github', { redirectTo: destination(formData) });
}
