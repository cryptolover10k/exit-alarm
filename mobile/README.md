# Exit Alarm — Seeker app (Solana Mobile webshell) — NOT part of this submission

> Dropped 2026-12-11: Francis locked in **Consumer Apps**. The Seeker
> track rejects wrapped web apps, so no APK is built and nothing goes to
> the dApp Store for this entry. Kept here only for a possible later step.

The Android app would be a webshell wrapper around the live site:
**https://exitalarm.govmind.xyz** (canonical home).

## Build the APK

Prerequisites on the build machine: Node 20+, JDK 17+, Android SDK build
tools (via Android Studio). Do **not** create the keystore in this step —
that needs a human backup decision (see below).

```bash
# 1. Make sure the site serves the manifest (verify in a browser first):
#    https://exitalarm.govmind.xyz/manifest.webmanifest
curl -s https://exitalarm.govmind.xyz/manifest.webmanifest

# 2. Initialise the webshell project (app id: xyz.govmind.exitalarm)
npx solana-mobile@latest webshell init --manifest https://exitalarm.govmind.xyz/manifest.webmanifest

# 3. Build the signed release APK
webshell build
# -> app/build/outputs/apk/release/app-release.apk
```

Use webshell, **not Bubblewrap**: the shell handles Solana wallet intents
natively (Mobile Wallet Adapter).

## Keystore — human decision required

The release keystore is created once during the first signed build. **Back
it up off the machine in two places.** Losing it means no future updates to
the app can be published under the same identity. Never commit it
(`*.keystore` is gitignored). Keystore passwords go in env vars, never in
the repo:

```bash
export SOLANA_MOBILE_KEYSTORE_PASSWORD='...'
export SOLANA_MOBILE_KEY_PASSWORD='...'
```

## Test on a phone

Test on an Android phone or the Android Studio emulator with a mobile
wallet installed: connect, sign a small swap, open a Telegram alert link.
Then submit through the **dApp Store Publisher Portal**
(publish.solanamobile.com) as early as possible — review can take time, and
it needs a publisher wallet with a little SOL. Confirm with the human
before submitting.

## Confirm first

- Track is Consumer Apps (locked in 2026-12-11). Do not build the APK or
  submit to the dApp Store for this entry.
- DNS: `exitalarm.govmind.xyz` must be attached to the web hosting project
  (Vercel, dashboard step — govmind.xyz DNS is Vercel-managed). The
  subdomain 404s until attached; verify with a live HTTP check.
