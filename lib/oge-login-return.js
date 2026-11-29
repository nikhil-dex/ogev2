// Only allow the two internal consent routes; never accept an external redirect.
export function loginReturn(value) {
  return typeof value === 'string' && value.length <= 4096 &&
    /^\/(?:extension|chatgpt)\/authorize\?[^#]*$/.test(value) ? value : '/';
}
