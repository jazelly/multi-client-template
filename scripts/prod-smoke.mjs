import assert from 'node:assert/strict';

export async function get(origin, path, status = 200) {
  const response = await fetch(new URL(path, origin), {
    redirect: 'error', signal: AbortSignal.timeout(15_000), cache: 'no-store',
  });
  assert.equal(response.status, status, origin + path + ' returned ' + response.status);
  return response;
}

if (import.meta.main) {
  const web = process.env.WEB_ORIGIN;
  const api = process.env.API_ORIGIN || web;
  assert.match(await (await get(web, '/')).text(), /id="root"/);
  for (const origin of new Set([web, api])) {
    const health = await (await get(origin, '/api/health')).json();
    assert.equal(health.ok, true);
    const config = await (await get(origin, '/api/session/config')).json();
    assert.equal(config.audience, api);
    assert.ok(config.hosted && config.products.length && config.products.every(p => p.issuer && p.audience && p.callback), 'Expected registered Vertile clients');
    await get(origin, '/api/me', 401);
    console.log('Production smoke passed for ' + origin);
  }
}
