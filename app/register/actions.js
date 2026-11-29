'use server';
import { signIn } from '../../auth.js';
import { loginReturn } from '../../lib/oge-login-return.js';
function destination(formData) {
  const value = formData?.get('extensionReturn');
  return loginReturn(value);
}
export async function signInWithGoogle(formData) {
  await signIn('google', { redirectTo: destination(formData) });
}
export async function signInWithGitHub(formData) {
  await signIn('github', { redirectTo: destination(formData) });
}
