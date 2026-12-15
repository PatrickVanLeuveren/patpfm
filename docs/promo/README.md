# Promo material

What to hand out, for a bank that considers PFM. The current versions:

| File | What it is |
| --- | --- |
| `PFM-customers-v4.mp4` | The film for customers, with voice-over (4 min 13 s) |
| `PFM-bank-v3.mp4` | The film for the bank's own teams, with voice-over (4 min 16 s) |
| `PFM-brochure-customers.pdf` | The brochure about what customers get (12 pages) |
| `PFM-brochure-bank.pdf` | The brochure for product, data and customer care teams (6 pages) |

The other files are earlier versions.

## How it is made

`src/` holds what the films and brochures are made with. Everything runs against the app on this
computer (port 3000, `APP_PASSWORD=demo`) with the example households; nothing touches the live app.

- `runall.sh <script>` puts the example data back (`reset.sh`, from a dump of the example database
  that is not in the repository), starts the app and runs one script.
- `v1c.js` records the film for customers and `v2c.js` the film for the bank, scene by scene, with
  `lib2.js` (the stage: a phone or a desktop frame around the app, captions, the free-to-spend
  badge). A scene lasts as long as its voice clip.
- `voice/` holds the narration, one line per scene. The voice is made with ElevenLabs (one
  recording per text, cut into a clip per line with `split.py`).
- `assemble.py <recording> <film.mp4>` lays the voice clips under the recording.
- `pdf3.js cust` and `pdf3.js bank` take the screenshots, and `pdf3.js build <pages.json> <out.pdf>`
  makes a brochure from `pages-customer3.json` or `pages-admin3.json`.
