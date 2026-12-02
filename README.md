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
3. In **Templates**, create or edit a presentation: a title, then up to 12 sliders. Each end of a slider can be a word, an image (tap the picture button next to it), or both. Turn on **Show slider titles on screen** if you want each slider's question shown above it.
4. Tap **Present**. The join code appears in the corner of the display. Use **Join code on screen → Full screen** while people are arriving.
5. People scan, enter a name, pick a mascot and drag. Their mascots move live on the screen. Nobody can sit on the fence: 40–60% can't be chosen, so the handle snaps to one side.
6. Tap **Reveal results**. Each slider's average marker sweeps in from the side the room leans away from. **Reopen voting** goes back, **Reset votes** starts the round over.
7. After the reveal, **Who voted where** on your phone lists every person on every slider. Switch **On screen** to bring everyone's mascots back on the big screen with their names.

The display keeps its room code across reloads, so a refresh mid-session loses nothing. Votes and the reveal state come back on their own.

### Display keyboard shortcuts

| Key | Action |
| --- | --- |
| F | Full screen |
| R | Reveal / reopen voting |
| W | After a reveal: show or hide who voted where |
| Q | Toggle the full-screen join code |
| C | Show the pairing code again (to control from another phone) |
| N | Start a fresh room with a new code |

## Templates

Templates are saved on the presenter's phone, in the browser's local storage. To move them to another device, use **Export all** and **Import**.

To ship default templates with your copy, edit `templates.json`. Those load the first time a phone opens the controls.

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
templates.json  starter templates
assets/         styles, scripts, Polin fonts (check your licence covers web use)
vendor/         mqtt.js (MIT), qrcode-generator (MIT)
```
