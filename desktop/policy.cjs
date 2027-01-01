const { createHash } = require('node:crypto');

const ORIGIN = 'jevforest://studio';
function isInternal(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'jevforest:' && url.host === 'studio' && !url.username && !url.password;
  } catch { return false; }
}
function readyMessage(line) {
  try {
    const value = JSON.parse(line);
    if (value.service !== 'jev-forest' || value.event !== 'ready' || !Number.isInteger(value.port)
        || value.port < 1 || value.port > 65535
        || value.url !== `http://127.0.0.1:${value.port}`) return null;
    return value;
  } catch { return null; }
}
function csp(html = '') {
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => !/\bsrc\s*=/i.test(match[1]))
    .map((match) => `'sha256-${createHash('sha256').update(match[2]).digest('base64')}'`);
  return `default-src 'none'; script-src 'self' ${hashes.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'self'; object-src 'none'; frame-ancestors 'none'`;
}
async function readBody(request, limit = 262144) {
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  let total = 0;
  const chunks = [];
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw Object.assign(new Error('Body too large'), {code:'BODY_TOO_LARGE'});
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, total);
}
module.exports = { ORIGIN, isInternal, readyMessage, csp, readBody };
