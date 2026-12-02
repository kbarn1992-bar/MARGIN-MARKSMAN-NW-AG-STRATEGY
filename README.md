# Farm OS

**By NW AG STRATEGY × MARGIN MARKSMAN**

A client-ready, blank-slate farm operations system. Each client gets their own install: you enter their
logins once, pick where their data is stored, and they get input procurement with vendor bid links,
irrigation scheduling connected to FieldNET, BaseStation3 or AgSense, and a farm map. It runs on its own
or pulls fields from Agworld.

No client data ships in this repo. Logins and keys live only in the server's environment.

| Module                | What it does                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Client setup**      | `npm run setup` asks for the client profile, operator password, storage, irrigation system and Agworld token, and writes them to git-ignored files. The Setup page shows what's set and tests each connection.                                                                                                                                                                        |
| **Storage**           | `local` (JSON files on one always-on machine) or `supabase` (hosted Postgres). Same app either way.                                                                                                                                                                                                                                                                                   |
| **Input procurement** | The AIO bid format: season bid list → bid round → one private no-login link per vendor → vendors price each product in their own unit with discount, note or alternative → compare per gal/lb after discount → award one seller per product → publish so each vendor's link shows only their awards. CSV export, invite and award emails open in your own mail app.                   |
| **Irrigation**        | Read-only pivot status from FieldNET, BaseStation3 or AgSense (or a simulator for demos). Weekly on/off schedule per pivot in half-day blocks, scheduled inches vs crop ET with red/yellow/green bands, and a soil water-balance "Suggest" that fills the week.                                                                                                                       |
| **Farm map**          | Import Google My Maps / Earth (KML, KMZ) or GeoJSON; fields coloured by crop with acres, pivot circles, and pins (shops, fuel, pumps…).                                                                                                                                                                                                                                               |
| **Potato storage**    | The AIO storage format: sites → bays (pipe count, cwt/pipe, 18 or 9 ft pile, fill date) → the fields stored in each bay by pipe range. Pipe log (hauled / refilled) drives cwt in storage, logged loads give shrink, top/bottom pile temps are graded against your target, plus storage checklists, sprout-inhibitor treatments, inventory by variety and customer, and a CSV export. |
| **Users**             | Everyone signs in with their own username. Admins add people, set roles (admin or staff), turn accounts off, reset passwords and remove users. Anyone can change their own password under their name in the top bar.                                                                                                                                                                  |
| **Agworld**           | `INTEGRATION_MODE=agworld` syncs seasons and fields (crop, variety, plant date, acres, boundary) into the map and irrigation modules. `standalone` needs nothing.                                                                                                                                                                                                                     |

![Bid round](docs/preview/procurement-round.png)

## Onboard a new client

```bash
git clone <this repo> client-name && cd client-name
npm install
npm run setup     # client profile, operator password, storage, irrigation, Agworld
npm run check     # confirms every required value is present (never prints them)
npm run dev       # http://localhost:3000, sign in as admin with the password you set
```

Then open **Setup** in the app and press **Test connection** for storage, irrigation and Agworld.

### Where things go

| What                                                           | Where                                                           | In git? |
| -------------------------------------------------------------- | --------------------------------------------------------------- | ------- |
| Farm name, time zone, modules, map center, irrigation defaults | `config/client.config.json` (or `CLIENT_CONFIG_JSON` on a host) | No      |
| Passwords, API keys, tokens, provider choices                  | `.env.local` or the host's environment settings                 | No      |
| Client records (fields, pivots, schedules, bids, quotes)       | `DATA_DIR` or the client's Supabase project                     | No      |
| Templates                                                      | `.env.example`, `config/client.config.example.json`             | Yes     |

`config/client.config.json` refuses any key that looks like a credential, so a password can't end up there.

## Hosting

**One machine (office PC, small server):** `STORAGE_PROVIDER=local`, `npm run build && npm start`. Back up the
`data/` folder. Put it behind HTTPS before sending vendor links.

**Vercel or another host:** use `STORAGE_PROVIDER=supabase` (serverless hosts don't keep local files).

1. Create a Supabase project and run `supabase/migrations/*.sql` (SQL Editor or `supabase db push`). The table has
   row-level security on with no policies, so only the server's service-role key can read it.
2. In the host's environment settings add the values from `.env.local`, plus `CLIENT_CONFIG_JSON` with the
   contents of `config/client.config.json`.
3. Set `APP_BASE_URL` to the public address: vendor links are built from it.

## Irrigation providers

Set `IRRIGATION_PROVIDER` to the one the client uses. All are read-only: nothing here starts, stops or changes a pivot.

| Provider      | Env                                                                                            | Notes                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `fieldnet`    | `FIELDNET_CLIENT_ID`, `FIELDNET_CLIENT_SECRET` (`FIELDNET_API_BASE` optional)                  | OAuth client credentials against `v2.api.myfieldnet.com`; reads `/irrigation-controllers`. Get API credentials from Lindsay.                |
| `basestation` | `BASESTATION_API_BASE`, `BASESTATION_USERNAME`, `BASESTATION_PASSWORD`, `BASESTATION_FARM_IDS` | The farm's own BaseStation3 server (`http://<farm>.basestation3.com:8080/basestation3services`).                                            |
| `agsense`     | same as BaseStation3                                                                           | AgSense 365 panels as listed in the farm's BaseStation3 account (read from the farm device list). Each pivot needs its BaseStation farm ID. |
| `simulator`   | none                                                                                           | Four demo pivots for training and demos.                                                                                                    |

**Import pivots** on the Irrigation page pulls the device list; then set each pivot's GPM, length (or acres for
corner machines), linked field, and optionally soil AWC, root zone and location.

How the numbers work:

- **Scheduled inches** = wet hours × GPM × 60 ÷ (27,154 × acres). Acres = π × length² scaled by the pivot's arc, or
  the field acres for corner machines.
- **Crop ET** = Kc (crop curve by plant date) × reference ET. Reference ET comes from Open-Meteo (grass reference)
  × `alfalfaToGrassRatio` (default 1.2) to match the alfalfa-reference curves. Calibrate that ratio against a local
  AgriMet or CoAgMet station for each client.
- **Suggest** runs a daily soil water balance (AWC × root zone, irrigate before `managementAllowedDepletion`) over the
  past week and the forecast, then writes on/off marks. It is a starting point for the operator, not a command.

## Agworld

Set `INTEGRATION_MODE=agworld`, `AGWORLD_API_TOKEN`, and `AGWORLD_API_BASE` for the region (US
`https://us.agworld.co`, AU `https://my.agworld.com.au`, NZ `https://nz.agworld.co`). The Farm map page then shows
**Sync fields from Agworld** for a chosen season. Sync matches on the Agworld field ID, never deletes local fields,
and keeps a locally drawn outline if Agworld has none.

## Security

- Per-user accounts with scrypt-hashed passwords stored in the client's storage, signed session cookie, 5 tries per 15 minutes.
  `ADMIN_PASSWORD_HASH` is only for the first sign-in (username `admin`): it creates the admin account, which is asked
  to set its own password. Changing a password, role or turning someone off signs out their other sessions.
- Locked out? Delete the rows in the `users` collection (Supabase: `delete from farm_records where collection = 'users'`;
  local: `data/users.json`) and sign in again as `admin` with the `ADMIN_PASSWORD_HASH` password.
- Vendor links are random 144-bit codes stored server-side; turning a link off kills it. Vendors only ever see
  their own prices and awards. Links stop accepting prices when the round closes or its due date passes.
- CSV exports neutralise spreadsheet formulas typed by vendors.
- Secrets are never sent to the browser and the Setup page shows only whether each one is set.

## Development

```bash
npm test          # vitest: config, security, storage, bids, irrigation, adapters, map, Agworld
npm run build
```

Code map: `lib/procurement` (bid format and flow), `lib/irrigation` (ET, schedule, water balance, provider
adapters), `lib/map`, `lib/agworld`, `lib/potato` (storage math and records), `lib/users.js`, `lib/storage`, `app/` (Next.js pages), `scripts/` (setup tools).

To change the bid format, start at `lib/procurement/bid-format.js`.

---

© 2026 NW AG STRATEGY and MARGIN MARKSMAN. See [LICENSE](LICENSE) and [CREDITS](CREDITS.md).
