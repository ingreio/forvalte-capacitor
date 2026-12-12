# @ingreio/forvalte-capacitor

Forvalte for Capacitor 6 and 7 apps. The app hands over an offering and a seat count; the plugin buys it
with StoreKit 2 on iOS, Google Play Billing on Android, or Stripe Checkout on the web, and Forvalte verifies it.

## Install from npm

```sh
npm install @ingreio/forvalte-capacitor
```

```ts
import { createForvalte } from "@ingreio/forvalte-capacitor";

const forvalte = createForvalte({
  baseUrl: "https://api.forvalte.com",
  apiKey: "fvt_pub_live_…",          // the app's publishable key
  userToken: await signedInUserToken(),
  customerId: workspaceId,
});

const out = await forvalte.buy({ offeringId: "hosted_monthly", seats: 3 });
if (out.outcome === "retryable") await forvalte.restore(); // later: an outage never finishes a purchase
```

| Method | iOS / Android | Web |
| --- | --- | --- |
| `getSupport()` | `{ provider: "apple" \| "google" }` | `{ provider: "stripe" }` |
| `getOfferings()`, `getEntitlement()` | Forvalte API | Forvalte API |
| `buy({ offeringId, seats })` | purchase context → store purchase → server verification → finish | opens Stripe Checkout |
| `restore()` | resubmits owned store purchases, then reads the entitlement once | reads the entitlement |
| `manageSubscriptions()` | store subscription settings | opens the Stripe portal |
| `verifyLicense({ license, app, keys? })` | offline Ed25519 check (WebCrypto) | same |

## Purchase rules

These follow `testdata/flow-vectors.json`, which the tests run:

- A store purchase is finished (Apple) or acknowledged (Google) only after Forvalte verified it, or refused it
  permanently (`purchase_owned_by_another_customer`, `purchase_unbound`, `purchase_not_eligible`).
- An outage (`503`, network error) never finishes: the outcome is `retryable`, and `restore()` resubmits it.
  Retried submits reuse an idempotency key derived from the store evidence.
- Other refusals (`other_provider_active`, `invalid_evidence`) are reported without finishing.
- On Play, a buyer who is not eligible for the offer (for example a used trial) gets the base plan, once.
  Upgrade replacement (`oldPurchaseToken`, `replacementMode`) passes through from the purchase context.

## Native parts

The native plugins (`ios/Plugin/ForvaltePlugin.swift`, `android/.../ForvaltePlugin.kt`) only talk to the store.
All Forvalte calls happen in TypeScript with the user's token; no server credential is in the app.
iOS needs 15.0 or later (StoreKit 2). Android uses Play Billing 7.

`@capacitor/core` is a peer dependency. The plugin is found through the `Capacitor` global it installs,
so tests and web builds run without it.

## Development

```sh
mise exec -- npm --prefix sdk/capacitor install
mise exec -- npm --prefix sdk/capacitor test
```

The tests are offline: a mock native bridge and a mock `fetch`. They do not compile or run the Swift and
Kotlin plugins, and they are not store sandbox evidence.

## Identify

`await forvalte.identify({ name, email })` registers the configured `customerId` (omitted fields are kept, `""` clears). Call it at signup or login; it never grants access.
