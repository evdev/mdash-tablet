# mDash Tablet

A Hubitat Elevation dashboard made for tablets, on a wall or in your hands. It comes
from [mDash (Modern Dashboard)](https://github.com/evdev/hubitat-modern-dashboard)
and keeps its look, but it is its own app with its own layout. The two can run on the
same hub. The hub serves everything itself.

- **Two views at once.** Press a view in the side menu to make it the main one. Hold it for
  half a second to open it beside the main one, and hold it again to close it. Drag the line
  between the two, swap them, or let one fill the screen. Portrait stacks them.
- **Whole rooms.** In **Rooms**, tap a room to see its lights, outlets, climate, blinds, fans, locks,
  music and sensors on one page, beside the room list. Arrange and resize its cards as you like.
- **Or by kind.** Lights, thermostats, blinds, fans, locks, sensors and more have tabs of their own.
  Turn off the ones you do not use under **Side menu** in the Hubitat app.
- **What happened today.** Tap a door, lock or thermostat to see its day and the day before.
- **House drawer.** Pull it from the right edge for what needs attention, hub mode,
  security and scenes.
- **Your own screensaver.** Clock, weather, alerts, sensors, music, photos and more, placed where
  you want them, on screens that change with the time of day, the hub mode and what is happening.
  One tap dismisses it.
- **Google Calendar.** By day, 4 days, week, month, year or agenda, in a tab, in Favorites and on the screensaver.
  One tap changes the view.
- **Copies your phone dashboard.** Devices, favorites, room order, triggers and options
  come over in one step.

## Install

The package is not in Hubitat Package Manager's search yet.

1. Hubitat Package Manager → **Install** → **From a URL**, and enter
   `https://raw.githubusercontent.com/evdev/mdash-tablet/main/hubitat/packageManifest.json`
2. **Apps → Add User App → mDash Tablet**.
3. Open **Copy from your phone dashboard** and press **Copy settings**, or choose your
   devices yourself. Press **Done**.
4. Open the **Local** or **Cloud** link from the app page on the tablet, and add it to the
   home screen to use it full screen.

HPM reads the files from this repository, so the repository has to be public.

**By hand:** run `node build.mjs`. Paste `dist/mDashTablet.groovy` under **Apps Code** and
enable **OAuth**, paste `dist/mDashTabletSpeakers.groovy` there too, paste `drivers/mDashNotifications.groovy` under **Drivers Code** if you do
not have it from mDash, and upload the `mdt-*` files that the app page lists from
`dist/upload/` to **Settings → File Manager**.

If **Hub Login Security** is on, fill in **Hub file access** on the app page with your hub
login first. Both the files and the copy need it.

## Copying from the phone dashboard

The copy reads the mDash app on the same hub and changes nothing there. It brings:

- every device selection, including the ones for triggers and notifications
- favorites with their sizes, order, titles, embeds and clocks
- the order of rooms, thermostats, cameras and menu items, and saved light snapshots
- options, the dashboard password, and the PINs

After that the two are independent. Copying again replaces what the tablet has.

## Schedules on both dashboards

**Schedules are shared, not copied.** There is one list. The phone dashboard keeps it and
runs it, and the tablet shows and edits that same list, including Shabbat, holidays and
Synagogue when those packages are installed. Two copies would send every command twice.

Copying the settings also shares the schedules. To share them without copying anything, press
**Share schedules** on the app page. **Check the connection** tells you whether it works.

- An edit on one dashboard appears on the other within seconds when both are open. If the
  same schedule is edited on both at once, the last save wins.
- A schedule can only use devices that are selected in the phone dashboard.
- Schedules made on the tablet before sharing are paused, not deleted. **Move them to the
  phone dashboard** puts them in the shared list.
- **Stop sharing schedules** gives the tablet its own list again. Copying again does not turn
  sharing back on.

Copying and sharing use two pages that the hub's own interface uses (`/hub2/appsList` and
`/installedapp/statusJson`). Hubitat does not document them, so an update could change them.

## Google Calendar

1. On a computer, open [Google Calendar settings](https://calendar.google.com/calendar/r/settings) and choose your
   calendar under **Settings for my calendars**.
2. Scroll to **Integrate calendar** and copy **Secret address in iCal format**.
3. In Hubitat, open **Apps → mDash Tablet → Google Calendar** and paste it.

The **Calendar** tab appears within a few seconds. For Favorites, open its menu and choose
**Add a widget → Google Calendar**. For the screensaver, add the **Google Calendar** widget
or the ready-made **Calendar** screen. Repeat the steps for more calendars, up to eight.

- Tap **Day**, **4 days**, **Week**, **Month**, **Year** or **Agenda** on the calendar to change it. Each tablet remembers
  its choice.
- A long title goes on below its event while there is room, and is cut off only where another event is in the way. Tap an
  event, also on the screensaver, to see all of it.
- On the screensaver, a tap anywhere else goes back to the dashboard.
- It is read only, and shows last year to next year. The hub asks Google for changes every 15 minutes while a
  calendar is on a screen.
- The secret address stays on the hub. Tablets get the events. Anyone who can open the dashboard can see them.
- Invitations you declined stay out. Google Tasks are not in this address, so they do not show.
- If you reset the address in Google, remove the calendar and paste the new one. Work and school accounts may not offer one.

## What happened today

Tap a door sensor, garage door, lock or thermostat, anywhere but on its buttons. You see when it opened, unlocked, heated or
cooled today and yesterday, and for how long. Doors and locks show both days on one 24-hour clock, over night and day. Tap an opening for its times. A thermostat shows the temperature inside, how long it ran in each hour, and the temperature outside with the forecast for the rest of the day. Drag across to read all three at one moment. On a small lock or thermostat
card a tap already does something, so hold it for half a second and press **History**.

- It comes from the hub's own event log, read once when you tap. How far back it goes depends on the event history size the hub keeps for the
  device. A device that reports very often may show only part of the time, and the window says so.
- The temperature outside comes from [Open-Meteo](https://open-meteo.com) for your hub's location, not from a sensor. Without a location in Hubitat, or without internet, the other two graphs take its place.
- Locks show who unlocked them when their driver reports it. Anyone who can open the dashboard can see this.
- The window is a file of its own, `mdt-history.js`, that a tablet loads at the first tap.

## Announcements

Record a message on the tablet and play your own voice on the speakers of the house.

1. In the mDash Tablet app on the hub, open **Announcements** and choose the speakers. The card appears at the top of Favorites. Move it like any favorite. If you remove it, **Add a widget** in the menu of Favorites brings it back.
2. Open the dashboard from its **Cloud** link. Browsers give a page on a plain `http` address no microphone.
3. Check the speakers, or **All**. Hold the button, talk, and let go to send. Slide left to cancel.
4. Slide up to lock, and it keeps recording without your finger. Then tap to pause or continue, listen before sending, delete, or send.

- **Speakers:** any that can play a file from an address: Chromecast, Google Home, AirPlay, HomePod, Sonos. Amazon Echo devices only speak text.
- **AirPlay and HomePod:** in the Apple Home app, set **Home Settings → Speakers & TV** to **Anyone on the same network**. Hubitat added playing a file on AirPlay in 2.4.2, and it has not been tried here on a real AirPlay speaker.
- **Several speakers** are started together, but each fetches the message itself, so they can be slightly apart. Hubitat has no groups of AirPlay speakers. For exact sync, make a speaker group in the Google Home app and choose that.
- **How it gets to the hub:** straight over your own network when the browser allows it. Chrome 142 and later asks once to connect to devices on the local network. Otherwise it goes through Hubitat's cloud, in pieces.
- **Volume:** the slider is for announcements only. A speaker goes back to its own volume afterwards, unless someone changed it meanwhile.
- **"Sent", not "heard":** the hub knows that a speaker took the message, not that it was heard. "Didn't play" means that the speaker reported a problem.
- **If the first word is cut off,** raise **Silence before the message** in the app.
- **Where it is kept:** the recording is in File Manager for about ten minutes, under a random name, and is then removed. With **Hub Login Security** on, speakers get it from mDash Tablet instead, with an address that contains the dashboard's access token.
- The card is a file of its own, `mdt-announce.js`, that only loads when a speaker is chosen. The MP3 encoder loads at the first press.

## Just for now

Hold a control, slide right for longer, and let go. It changes for that long and then goes back by
itself. Hold without sliding to choose at leisure. Pull away to cancel. A normal tap works as before.

- **What:** lights, outlets, fans, blinds, thermostats in Heat or Cool, locks, garage doors, and the Off and On buttons of a room.
- **The hub keeps the time,** so nothing depends on the tablet. After a restart the hub carries on.
- **Someone else's change wins.** If the device is changed meanwhile, by hand, by a rule or by a schedule, it stays that way.
- **Bedtime and morning** are set once for the house, in **Menu → Bedtime and morning**.
- **Locks** stay unlocked for an hour at most. Choose a door sensor for a lock in the Hubitat app under **Locks & garage** to get **One entry**: it locks 5 seconds after the door has closed again, or after 10 minutes if nobody came. The hub checks that it locked, tries once more, and otherwise tells you.
- **Garage doors** get a reminder with a button. In the Hubitat app you can let a door close by itself. Do that only for a sectional door whose opener flashes and beeps for at least 5 seconds before it closes.
- **PIN:** unlocking, opening and adding time ask for it, if you use one.
- **Schedules** can be skipped once. Those shared from the phone dashboard only show.
- It is a file of its own, `mdt-now.js`, that loads after the dashboard has been drawn.

## Arranging a room

Open a room, then its **⋮** menu, then **Reorder/Resize**. Hold a card and drag it anywhere in
the room. Drag its blue corner to resize it, from one column by one row to six by four. A card
shows more, and bigger controls, as it grows. At the smallest size, a tap on a light or a lock
switches it and a tap on a thermostat opens its controls.

The arrangement is stored on the hub, so every tablet shows it. Order and sizes are kept when a
pane is narrower, and a card is never wider than its pane. New devices join the others of their
kind. **Start over** brings back the page with a heading for each kind.

## Screensaver

**Menu → Screensaver.** Add widgets, drag to move, drag a corner to resize, and tap one for
its settings. The design is stored on the hub, so every tablet shows the same one, except screens
you leave out on a tablet under **This screen → Tablets**.

- **Screens.** A design has up to six. Each has its own widgets, background and brightness.
- **When it shows.** A screen or a widget shows always, or only at certain hours, by day or by night,
  in some hub modes, or while music plays, a light is on, a sensor is in some state, or something
  needs attention. Every condition you set has to fit. Screens whose conditions fit go before the ones
  that always show, and if several fit they take turns.
- **Preview.** Drag through the day or play it, and try hub modes and events. It changes nothing in the house.
- Water, smoke and security alarms appear over every screen, whether or not you added **Alerts**.
- The tap that dismisses it never reaches a button underneath.
- Everything moves by a few pixels each minute to protect the screen.

**Photos.** In Google Photos, open an album, tap **Share**, create a link, and paste it in the
designer under **All screens**. You can add five, and choose one for each background or frame. Anyone who has that link can see the album. The hub reads the list of photos every six
hours, and the tablet loads the pictures from Google. Google has no official way to do this
for a dashboard like this one, so it can stop working. Direct picture addresses work too.

**Weather** comes from [Open-Meteo](https://open-meteo.com). If you add a weather widget or a
text with the outside temperature, or open a thermostat's history, the tablet sends it your hub's location, rounded to about a kilometer. Nothing is sent otherwise.

**Keeping the screen on** is up to the tablet: raise its display timeout or use a kiosk
browser. Browsers do not let a page on a local `http` address do it.

## Limits

- Cameras, and pictures or embeds with an `http` address, work only over the local link.
- The Cloud link goes through Hubitat's servers, which limit each file to about 128 KB. The
  build stops if a file gets too close.

## Development

```
npm install
npm run preview        # http://localhost:4321 with sample devices (PREVIEW_ANNOUNCE=1 adds the announcement card)
npm run build          # writes dist/ and hubitat/packageManifest.json
npm run verify:calendar  # after a build: repeats, time zones and the calendar on screen (needs Playwright)
npm run verify:widgets   # after a build: adding, removing and resizing the widgets of Favorites (needs Playwright)
npm run verify:announce  # after a build: recording with a made-up microphone, and both ways to the hub (needs Playwright)
npm run verify:history  # after a build: which taps open a history and what it says (needs Playwright)
npm run verify:now      # after a build: holding a control, and what shows while it is temporary (needs Playwright)
npm run verify:tablet  # after a build: drives it in Chromium at tablet sizes (needs Playwright)
```

| Path | What it is |
| ---- | ---------- |
| `app/mDashTablet.groovy.template` | The hub app: settings, device data, commands, scheduler, settings copy |
| `app/mDashTabletSpeakers.groovy.template` | Plays an announcement: one job for each speaker, so that they start together and the dashboard stays free |
| `src/app-pre.js`, `src/app.js` | Views and device controls, shared history with mDash. Split into files at the `__MLD_SPLIT*` markers |
| `src/tablet.js`, `src/tablet.css` | Panes, side menu, room view and house drawer |
| `src/cards.js` | The cards of a room: sizes, order, moving and resizing |
| `src/calendar-core.js`, `src/calendar.js` | Google Calendar: repeats and time zones, and its views |
| `src/history.js`, `src/history.css` | What a device did today. Built into `mdt-history.js`, which loads at the first tap |
| `src/announce.js`, `src/announce.css` | The announcement card and its recorder. Built into `mdt-announce.js` |
| `src/now.js`, `src/now.css` | Just for now: the hold, the panel and the coming hours. Built into `mdt-now.js` |
| `vendor/lamejs/` | The MP3 encoder (LGPL-3.0) |
| `src/saver.js`, `src/saver-editor.js` | Screensaver, and its designer |
| `preview/` | Preview server and the `verify:*` checks |

`npm run verify:hub-regressions` runs the hub app's code against small stand-ins for Hubitat.
It needs Groovy 2.4, which is what the hub uses.

## License

Apache License 2.0. The MP3 encoder in `vendor/lamejs` is LGPL-3.0. See [LICENSE](LICENSE), [NOTICE](NOTICE) and the [changelog](CHANGELOG.md).
