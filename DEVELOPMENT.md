# Developing Simply Poe2 Campaign

For the ready-to-run Windows app, follow the [Quick Start](README.md#quick-start).

## Run from source

Install Node.js 22.12 or newer. From the repository root, run

```sh
npm ci
npm run assets
npm run companion
```

The assets command downloads map icons from PoE2DB for local use. You can optionally supply your own banner at `public/hero.png`.

After setup, use `npm start` to launch the companion again.

## Test

After downloading the icons, run `npm test` for the automated tests and `npm run test:desktop` to exercise the Electron interface with temporary character data.

## Package for Windows

On Windows, run `npm run build:windows` from the repository root. The build creates a `Simply Poe2 Campaign` folder. Keep the executable and supporting files together when packaging the ZIP.
