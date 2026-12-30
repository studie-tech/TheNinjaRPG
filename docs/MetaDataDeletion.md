# Facebook Login data deletion

TheNinja-RPG accepts [Meta data deletion callbacks](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/) at
`https://www.theninja-rpg.com/api/webhooks/meta/data-deletion`. This callback is for the Facebook Login app connected to TNR in Clerk. A Facebook request leaves game progress and the Clerk user intact. Full account deletion has its own confirmation flow.

## Activation

1. Apply the migration that creates `MetaDeletion`. Configure `FACEBOOK_APP_SECRET` on the production server with the Facebook Login app secret from Meta. Use the same app as Clerk's Facebook connection. Keep the existing `CLERK_SECRET_KEY` and `IP_HASH_SECRET` available. A Page token or Conversions API token cannot verify these requests.
2. Deploy the route and hourly cleaner together. Verify that an unsigned form POST is rejected and that the endpoint is reachable without a session or redirect.
3. In Meta for Developers, open the app's **App settings → Basic → User data deletion**. Select **Data deletion callback URL**, paste the HTTPS endpoint above and save. Keep the deletion instructions in the privacy policy up to date.
4. Use a disposable Facebook login with a separately verified game email. Follow Meta's callback test in Apps and Websites. Check that the confirmation link works while signed out, reaches completion and leaves the character intact. Removing a Facebook login can require account recovery if the player has no other sign-in method.

## Processing and recovery

The callback checks Meta's signature and accepts requests issued within seven days, allowing five minutes of clock skew. Each signed user ID and issuance time has one opaque receipt. The encrypted ID is available only while cleanup is pending. Keep the hashing secret stable while requests are outstanding. The hourly cleaner retries unfinished work while independently expiring up to 10,000 completed receipts older than 90 days, oldest first.

The worker matches the exact Facebook provider ID in Clerk, clears matching names and Facebook profile images, unlinks the connection and removes its keyed hash from sanction records. It preserves independent email verification and unrelated providers. Meta reports the request time to the second, so the worker skips cleanup of any authorization created during that second or later to protect possible reconnections. An absent match can complete without revealing whether the person has an account.

Before unlinking, the worker clears matching Facebook names copied into email reminders. It clears reminder addresses that depend on Facebook verification or that match a Facebook address no longer listed in Clerk. Delivery stops before email review because the owner may disconnect Facebook during review. A first daily sync during a pending request also withholds the dependent address. The reminder row preserves opt-outs and signup bonus eligibility. If a daily sync could still insert the removed address from an earlier Clerk snapshot, the receipt stays pending and the cleaner repeats the scrub before unlinking.

Anyone with the confirmation link can view the request status. For support at `contact@theninja-rpg.com`, share only the first 12 characters of the confirmation code. Keep the full code and link private.

Monitor Sentry events tagged `task=meta-deletion`. Use the receipt prefix to locate a pending row in `MetaDeletion`. If an address depends on Facebook verification, arrange independent verification or replacement of that address before unlinking. Only a verified email code or link counts as independent verification for a linked address. The worker rechecks pending reviews after 24 hours and alerts staff each time review is still needed. Other failures remain eligible for the next hourly run. Do not remove the game account or mark the request complete to clear a pending job.
