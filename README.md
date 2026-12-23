# Simply Poe2 Campaign

Visit [www.simplypoe.com](https://www.simplypoe.com/) to download the windows app and see screenshots.

Simply Poe2 Campaign is an unofficial Path of Exile 2 campaign companion for Windows. Track each character’s permanent rewards, see zone reminders and review missed unlocks. Progress stays on your computer.

## Quick start

Install Node.js 22.12 or newer. From the project directory, run

```sh
npm ci
npm run assets
npm run companion
```

The assets command downloads the map icons from PoE2DB for local use. Run `npm run build:windows` on Windows to package the desktop app. Log tracking requires no account or API key.

## Using the companion

Launch with `npm start`. Select your character and check the game log location in Settings. The companion monitors LatestClient.txt for zone changes and shows reminders for important objectives. To import older progress for all characters, run the full Client.txt analysis from Settings.

Use Outstanding Rewards to review permanent bonuses and unlocks. Some completions are inferred from dialogue and travel. Check uncertain rewards in game before returning to a zone.

## Development

Run `npm test` after downloading the icons. Run `npm run test:desktop` to exercise the Electron interface with temporary character data.

## License

The original project code is available under the [MIT License](LICENSE). This project is independent of Grinding Gear Games. Path of Exile names, game content and artwork belong to their respective owners. Game images are excluded from the repository. Optionally supply your own banner as `public/hero.png`. The bundled [Inter](public/inter-license.txt), [Cinzel](public/cinzel-license.txt) and [Lucide](public/icons-license.txt) assets retain their own licenses.
