import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Execute the real Worker and auth code without a service, build, or live charge.
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const authUrl = moduleUrl(compile('../worker/auth.ts').replace("'@clerk/backend'", JSON.stringify(import.meta.resolve('@clerk/backend'))));
const { default: worker } = await import(moduleUrl(compile('../worker/index.ts').replace("'./auth'", JSON.stringify(authUrl))));

for (const [name, appId, token, expectedBase] of [
  ['live production application with the observed token prefix', 'sq0idp-h1sXBmg85NamfHRp7zzh6w', 'EAAAl-redacted-test-token', 'https://connect.squareup.com'],
  ['sandbox application', 'sandbox-sq0idb-test', 'EAAAl-redacted-test-token', 'https://connect.squareupsandbox.com'],
  ['production application ignores a token prefix suggesting sandbox', 'sq0idp-test', 'sandbox-redacted-test-token', 'https://connect.squareup.com'],
]) {
  test(name, async () => {
    const originalFetch = globalThis.fetch;
    let calledUrl;
    let paymentBody;
    globalThis.fetch = async (url, init) => {
      calledUrl = url;
      paymentBody = JSON.parse(init.body);
      // Recorded live authorization failure: it must remain a failure.
      return Response.json({ errors: [{ detail: 'This request could not be authorized.' }] }, { status: 401 });
    };
    try {
      const settings = { squareApplicationId: appId, squareLocationId: 'LP2TNXZNHDKJ1', squareAccessToken: token };
      const env = { DB: { prepare: () => ({ bind() { return this; }, first: async () => ({ data: JSON.stringify(settings) }) }) } };
      const response = await worker.fetch(new Request('https://picklenick.au/api/payments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: 'codex-diagnostic-invalid-source', amount: 29.95, currency: 'AUD', idempotencyKey: 'environment-regression' }),
      }), env, {});
      assert.equal(calledUrl, `${expectedBase}/v2/payments`);
      assert.equal(paymentBody.location_id, 'LP2TNXZNHDKJ1');
      assert.deepEqual(paymentBody.amount_money, { amount: 2995, currency: 'AUD' });
      assert.equal(paymentBody.idempotency_key, 'environment-regression');
      assert.equal(response.status, 402);
      assert.deepEqual(await response.json(), { error: 'This request could not be authorized.' });
    } finally { globalThis.fetch = originalFetch; }
  });
}
