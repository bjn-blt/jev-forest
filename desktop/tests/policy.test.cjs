const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isInternal, readyMessage, csp, readBody } = require('../policy.cjs');

test('only the exact studio origin is privileged', () => {
  assert.ok(isInternal('jevforest://studio/api/configs'));
  for (const url of ['http://studio/', 'jevforest://studio.evil/', 'jevforest://studio:80/',
    'jevforest://user@studio/', 'file:///C:/secret', 'javascript:alert(1)', 'malformed']) {
    assert.equal(isInternal(url), false, url);
  }
});
test('request body is limited while streaming even without a Content-Length header', async () => {
  const request = () => ({body: new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array([1,2]));
    controller.enqueue(new Uint8Array([3,4]));
    controller.close();
  }})});
  assert.deepEqual(await readBody(request(), 4), Buffer.from([1,2,3,4]));
  await assert.rejects(readBody(request(), 3), {code:'BODY_TOO_LARGE'});
});
test('readiness cannot redirect the application to another service', () => {
  const good = { service: 'jev-forest', event: 'ready', port: 1234, url: 'http://127.0.0.1:1234' };
  assert.deepEqual(readyMessage(JSON.stringify(good)), good);
  for (const change of [{port: 0}, {port: 65536}, {port: '1234'}, {url: 'http://example.com'},
    {url: 'http://127.0.0.1:1235'}, {service:'other'}, {event:'starting'}]) {
    assert.equal(readyMessage(JSON.stringify({...good, ...change})), null);
  }
});
test('CSP hashes only actual inline scripts without allowing arbitrary scripts', () => {
  const policy = csp('<script src="/a.js"></script><script>hello()</script>');
  assert.match(policy, /script-src 'self' 'sha256-/);
  assert.equal(policy.includes("script-src 'self' 'unsafe-inline'"), false);
  assert.equal((policy.match(/sha256-/g) || []).length, 1);
  assert.match(policy, /connect-src 'self';/);
  assert.match(policy, /object-src 'none'/);
});
