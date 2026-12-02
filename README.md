# Sliders

Live audience sliders for presentations. One big screen, one presenter phone, everyone else votes from their own phone.

- **Display** (`index.html`): open on the big screen.
- **Controls** (`admin.html`): the presenter scans the code on the display to pair their phone.
- **Voting** (`vote.html`): participants scan the join code, pick a name and mascot, and drag.

It's static HTML/CSS/JS with no build step, server or account. It runs free on GitHub Pages.

## Put it online (GitHub Pages)

1. Create a new public repository on GitHub, e.g. `sliders`.
2. Upload every file in this folder to the repository root (drag them into **Add file → Upload files**), then commit.
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, branch `main`, folder `/ (root)`, and save.
4. After a minute your tool is live at `https://<your-username>.github.io/sliders/`.

## Running a session

1. Open `https://<you>.github.io/sliders/` on the big screen and press **F** for full screen.
2. Scan the code on screen with your phone. That phone now controls the display. The phone remembers it, so next time just open `admin.html`.
3. While people scan the join code, tap **Write the sliders**: a title, then up to 12 sliders. Each end can be a word, an image (the picture button next to it), or both. Or tap **Start** next to a saved template.
   - **Show slider titles on screen** adds a question above each slider.
   - **Also save as a template** keeps these sliders for next time.
4. The session opens on the full-screen join code so people can arrive; their phones wait. Tap **Open voting** when you're ready. People drag their mascot on each slider, then tap **Done**. Your phone shows how many are ready. Nobody can sit on the fence: 40–60% can't be chosen, so the handle snaps to one side.
5. Tap **Reveal results**. Each slider's average marker sweeps in from the side the room leans away from.
6. After the reveal, **Who voted where** lists every person on every slider. Switch **On screen** to show everyone's mascots with names on the big screen.
7. **New session** goes straight to the next set of sliders; **End session** puts the screen back to the join code. Less common controls (join code size, clearing votes or the audience) are under **More options**.

The display keeps its room code across reloads, so a refresh mid-session loses nothing. Votes and the reveal state come back on their own.

### Display keyboard shortcuts

Shortcuts work with any keyboard language and with Caps Lock on. Click once on the big screen's page first so it has the keyboard focus.

| Key | Action |
| --- | --- |
| F | Full screen |
| R | Reveal / reopen voting |
| W | After a reveal: show or hide who voted where |
| Q | Toggle the full-screen join code |
| C | Clear everything (sliders, votes, everyone in the room) and show a new control code. Asks first. |
| N | Start a fresh room with a new code |

## Templates

Without GitHub storage, templates are saved on the presenter's phone, in the browser's local storage. To move them to another device, use **Export all** and **Import**.


## Saving templates and results to a private GitHub repository

1. Create a **private** repository for the data, e.g. `sliders-data`. Keep it separate from the site's public repository.
2. On GitHub go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - Repository access: **Only select repositories** → your data repository.
   - Permissions → Repository permissions → **Contents: Read and write**. Nothing else.
   - Pick an expiry that suits you; you'll paste a new token when it runs out.
3. On the presenter's phone open **Templates → Save to GitHub**, enter `owner/sliders-data` and the token, and tap **Connect**.

From then on:

- **Templates** sync to `templates.json` in the data repository whenever you create, edit, duplicate, delete or import one. Connect a second phone with the same repository and token and it gets the same templates. Deletions sync too.
- **Results** are saved every time you reveal, as `results/<date>/<time>-<template>-<round>.json` and a matching `.csv` you can open in Excel or Google Sheets. Reopening and revealing the same round again updates those two files rather than making new ones. The CSV has one row per person, one column per slider (0 = left end, 100 = right end), and an average row.
- Each reveal also saves a `.png` picture of the results next to them.
- **Download results** under *Who voted where* makes that picture on the phone (on a phone it opens the share sheet, so you can save it to Photos or send it), with or without GitHub.

The token is stored only on the phone that connected; **Disconnect** removes it. Because it can only touch the contents of the one data repository, that's the most it can ever change. The phone that saves results needs to be open when you reveal.

## Images

Images you add to a template are shrunk to a small size and saved with the template on your phone. When you present, they're sent to the screen and to everyone's phones along with the sliders.

## How live sync works

Devices talk through a free public MQTT relay over secure WebSockets: EMQX first, with HiveMQ and Mosquitto as fallbacks. The display picks the first relay that answers and puts it into every QR code, so all phones in the room use the same one. The relays are listed in `assets/config.js`.

Good to know:

- Public relays are shared infrastructure. Rooms use random codes, but treat what you put on a slider as public: no confidential questions or personal data.
- If you fork this, change `namespace` in `assets/config.js` so your rooms are separate from other copies.
- Venue networks that block WebSockets on port 8084 will fail over to the next relay automatically.

## Files

```
index.html      big-screen display
vote.html       participant page
admin.html      presenter controls + template editor
assets/         styles, scripts, Polin fonts (check your licence covers web use)
vendor/         mqtt.js (MIT), qrcode-generator (MIT)
```
