# Square checkout incident — 3 December 2026

## Target and acceptance

Live target: `https://picklenick.au`, Worker `pickle-nick-worker`, route
`picklenick.au/api/*`, D1 `pickle-nick-db`.

The public settings report production application `sq0idp-h1sXBmg85NamfHRp7zzh6w`
and location `LP2TNXZNHDKJ1`. The browser selects the production SDK from that
application ID. The server must select the matching production API, regardless
of access-token prefix. Sandbox application IDs must continue to use sandbox.
Payment amount, currency, location, idempotency key, and failure propagation must
remain unchanged. No real card charge is required or performed for diagnosis.

Acceptance checks:

1. `node --test tests/square-environment.test.mjs` exercises the real Worker
   request handler: production application plus observed `EAAAl` token prefix
   must select `https://connect.squareup.com/v2/payments`; sandbox application
   must select the sandbox API. Preserve the request fields and authorization
   failure response. The production checks failed before the fix.
2. Live guest checkout must reach the Square secure card form with an enabled
   pay button, using `https://web.squarecdn.com/v1/square.js`.
3. A live request with a deliberately invalid source must progress past Square
   authorization to source validation, without a charge or order.

## Root cause and exact change

The server inferred the environment from the access token. The actual stored
token selected sandbox even though the application ID selected production.
Select the server environment from the same application ID as the browser.
No credentials, database settings, frontend assets, or order data were changed.

The live Worker was downloaded through Wrangler before deployment. Its SHA256
was `7e0836da81550ddaa4b3601112176bfa6ca50b6cd1c5038c401f007fe7a331fe`.
The new deployment bundle differed only in removal of the unused `isSandbox`
variable and replacement of the `squareBase` expression. Prior version:
`0a7c1d21-7f91-4b97-829c-ac76a260f532`.

## Measured results

- All 21 repository tests passed, including three new payment routing tests.
- TypeScript `tsc --noEmit` passed through the shared runner.
- Wrangler deployment dry run passed; completed in 10.6 seconds in the runner.
- Deployment completed in 14.9 seconds in the runner. Live version:
  `28f7de14-fd83-4556-9f2a-cfbefad6f69a`.
- Live browser: one Roast Habanero at $20 plus $9.95 standard shipping; secure
  Square card iframe on `web.squarecdn.com`; `Pay $29.95` button enabled.
  Used synthetic verification shipping details, without submitting a payment.
- Before deployment, an invalid-source probe returned HTTP 402 with
  `This request could not be authorized.`
- After deployment, at 2026-12-03 06:52:09 UTC (16:52 Brisbane), an invalid-source
  probe returned HTTP 402 with
  `Invalid source_id codex-diagnostic-invalid-source`.
  This proves the production request now progresses to payment-source
  validation; it does not prove a settled card payment or completed order.

To repeat the non-chargeable probe in PowerShell 7:

```powershell
$body = @{
  sourceId = 'codex-diagnostic-invalid-source'
  amount = 1
  currency = 'AUD'
  idempotencyKey = 'diag-' + [guid]::NewGuid().ToString('N')
} | ConvertTo-Json -Compress
$r = Invoke-WebRequest -Uri https://picklenick.au/api/payments -Method Post `
  -ContentType application/json -Body $body -TimeoutSec 20 -SkipHttpErrorCheck
if ($r.StatusCode -ne 402 -or
    ($r.Content | ConvertFrom-Json).error -ne 'Invalid source_id codex-diagnostic-invalid-source') {
  throw 'Live Square payment-source validation failed.'
}
```

Probe idempotency keys must remain within Square's 45-character limit. The
first post-deploy probe used a 47-character key and returned the corresponding
length validation error; shortening the diagnostic key reached source validation.
The application-generated keys already fit the limit.

## Recovery

The prior Worker version is recorded above for rollback if a deployment regression
is observed. The permanent regression check is included in `npm test`.
No test card, real card, charge, refund, or order was created. A real completed
payment and its subsequent order/email lifecycle remain unverified.
