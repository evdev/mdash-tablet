# Changelog

## 0.8.0

- **Just for now:** Hold a button, slide right for longer, and let go. The light, outlet, fan, blind, thermostat or whole room changes for that long and then goes back by itself. The hub keeps the time, so it works with the tablet asleep. If someone changes the device meanwhile, their change stays.
- **Just for now, how long:** From 5 minutes to 4 hours, until bedtime or until morning. Set both times under **Menu → Bedtime and morning**.
- **Just for now, locks:** A lock locks again after up to an hour. With a door sensor chosen in the Hubitat app under **Locks & garage**, it can stay unlocked for one entry, and it never locks while the door is open.
- **Just for now, garage doors:** When the time is up you get a reminder with a button to close the door. A door closes by itself only if you choose that for it in the Hubitat app.
- **The coming hours:** While something is temporary, a bar shows what, and for how long. Open it to see the evening with your schedules, drag an end, or put everything back.
- **Skip a schedule once:** In the Scheduler, in the coming hours, or where a schedule would change what you are setting. Schedules shared from the phone dashboard cannot be skipped yet.
- **Rooms:** Saving and restoring a room's lights moved from sliding its buttons to the panel that opens when you hold one.
- **Fix:** Pressing Lock or Unlock while the lock was still moving did nothing. The press is now remembered and goes out when the lock is done.
- **Fix:** Messages such as "Wrong PIN" could disappear before anyone read them. They now stay for two seconds.
- **Menu:** One short list in place of the long one: Screensaver, Theme, Sounds and vibration, Connection and Reorder side menu. Each row says how it is set now, and buttons are larger. Sounds and the connection have pages of their own, one tap away.
- **Menu:** Screensaver is one row. Press it to design the screensaver, or **Show now** to start it.
- **Menu:** Connection says whether you are on the local or the cloud link, and switches between them.

## 0.7.1

- **Google Calendar:** One date of a repeating event that you declined stays out, also when the event was made in another time zone than your hub's. It could still show.
- **What happened today:** When the hub no longer has a device's older events, the history says so. It could show a door as open all day.
- **What happened today:** A lock with a name like "Door by Garage" no longer shows part of its name as who unlocked it.
- **Announcements:** Stop works for the message that a tablet sent, also after another tablet sent one to other speakers. It stops only that message.
- **Announcements:** Messages stopped while they were being sent no longer keep the next one from being accepted.

## 0.7.0

- **Add a widget:** The menu of Favorites opens a list of every widget, with what each one does: Google Calendar, Announce, Time, Notifications, web pages and HTML tiles. One that needs something in the Hubitat app first says where to find it.
- **Google Calendar in Favorites:** The calendar as a card, with the same views as its tab, in four sizes.
- **Announce** can be removed from Favorites and added again.
- **Fix:** The menu of a small card was cut off, so a compact clock could not be deleted. Menus now open on top of the page, with larger buttons.

## 0.6.0

- **Announcements:** Hold a button, talk, and your own voice plays on the speakers you check, or on all of them. For Chromecast, Google Home, AirPlay, HomePod, Sonos and other speakers that can play a file. Choose the speakers in the Hubitat app under **Announcements**, and the card appears in Favorites.
- Slide up to keep recording without holding. Then tap to pause and continue, listen first, delete, or send. Slide left to cancel. A message can be up to a minute long.
- All checked speakers are started together, at a volume of their own, and go back to their volume afterwards.
- Record from the cloud link, because browsers block the microphone on the local one. The recording goes straight to the hub over your own network when the browser allows it, and through Hubitat's cloud when it does not.
- A second small app, **mDash Tablet Speakers**, comes with the package and plays the messages. There is nothing to set up in it.

## 0.5.0

- **What happened today:** Tap a door, garage door, lock or thermostat to see when it opened, unlocked, heated or cooled today and yesterday, for how long, and who unlocked it when the lock reports that. Thermostats show the temperature inside, how long they ran in each hour, and the temperature outside. On a small lock or thermostat card, hold it instead. A thermostat's controls have a button for it too.
- The hub is asked for a history only when you tap, for that one device. The dashboard loads and refreshes as before.

## 0.4.0

- **Google Calendar:** Paste a calendar's secret address in the Hubitat app under **Google Calendar**, and it is connected. No Google developer account or sign-in. Up to eight calendars, each with its own color.
- **Calendar tab:** Day, 4 days, week, month, year and agenda. One tap changes the view, and the tablet remembers it. Long titles are shown in full wherever there is room. Tap an event for its details.
- **Screensaver:** A **Google Calendar** widget with the same views. A tap on a view or an arrow changes the calendar, a tap on an event shows all of it, and a tap anywhere else still closes the screensaver. There is a ready-made **Calendar** screen.

## 0.3.2

- **Order:** Lights and other devices with a number in their name are listed by that number: Track 1, Track 2, Track 10. This includes choosing devices for a schedule. A room you arranged yourself keeps its order.

## 0.3.1

- **Screensaver:** Leaving out every screen on a tablet turns the screensaver off there. It showed anyway.
- **Screensaver:** A new screen could be missing on a tablet that had left out a screen you later removed.
- **Screensaver:** Hours that start and end at the same time last all day. They never showed.
- **Screensaver:** A screen that showed a removed album goes back to all photos, and no longer to the next album you add.
- **Weather:** Looking at the ready-made screens no longer asks Open-Meteo for the weather. The hub's location is sent only after you add something that shows the weather.
- **Side menu:** Fans keeps its place when you change the order of the menu.

## 0.3.0

- **Screens:** The screensaver can have up to six screens, each with its own widgets and background. A screen can always show, or only at certain hours, by day or night, in a hub mode, or while something happens: music plays, a light is on, a sensor changes, something needs attention. Screens that fit at the same time take turns.
- **Widgets that come and go:** Any widget can have the same conditions.
- **Ready-made screens:** Photos, Morning, House, Night and Music, to start from and change.
- **Preview:** Drag through a whole day, or play it, and see which screen shows when. Try another hub mode, music or an alert without touching the house.
- **Designer:** Undo and redo, resizing from every corner, a grid and lines to align with, duplicate, and front or back.
- **Looks:** Card, see-through or no card for every widget, colors for clocks, text and weather, analog and light clocks, and brightness for each screen.
- **New widgets:** Text that can hold a greeting, the day, the hub mode or the lights that are on, and sunrise and sunset. The forecast can show hours. House status can show locks and doors.
- **Backgrounds:** A sky that follows the sun, and photos with a slow zoom.
- **Photos:** Up to five Google Photos albums, chosen for each background and frame. An album shows as soon as its link is pasted.
- **Tablets:** Leave a screen out on one tablet.
- Designs from earlier versions open as one screen named Main and look the same.

## 0.2.0

- **Rooms tab:** The list of rooms is now called **Rooms** and has its own icon. A tablet that showed it keeps showing it.
- **Lights tab:** Every light in the house and nothing else, in a section for each room that opens and closes.
- **Side menu:** Turn off the Lights, Thermostats, Blinds, Fans, Locks or Sensors tab in the Hubitat app. Their devices stay in Rooms and Favorites. With a tab off, a warning in the house drawer opens the room instead.
- **Rooms:** Put the cards of a room in any order, and resize each one. Open a room, then its menu, then **Reorder/Resize**. Every tablet shows the same arrangement.
- **Card sizes:** Room cards go from one column by one row up to six columns by four rows. Text and controls grow with the card, and the smallest ones work as a single button.
- **Rooms:** Names leave out the room they are already in.
- **Fixes:** A thermostat on a wide room page no longer runs outside its card.

## 0.1.1

- **Side menu:** A press changes the main view. Holding a button opens that view beside it.
- **Shared schedules:** Share, check or stop sharing without copying settings. Edits made on the phone appear on the tablet within seconds. Schedules made on the tablet before sharing can move to the phone dashboard.
- **Shared schedules:** The two dashboards can have different passwords. A refused password is not sent again and again, which could lock out the phone dashboard.
- **Copy:** Selections that are empty on the phone dashboard are cleared on the tablet. Nothing changes when the hub returns no devices, and a hidden password is not copied.
- **Alerts:** The dashboard and the screensaver say so when the hub cannot be reached. Water, smoke and CO alarms are also found on sensors that report several readings.
- **Fixes:** A double tap on the screensaver no longer reaches a button underneath. House drawer buttons keep a tap made during an update.

## 0.1.0

First version, forked from Modern Dashboard (mDash) 0.4.83.

- **Layout:** Side menu, two views side by side with a movable divider, and full-screen views. Portrait stacks the two views.
- **Rooms:** A room opens on one page with every device in it. Room cards show locks, doors, blinds, fans, music and motion.
- **House drawer:** What needs attention, hub mode, security and scenes, from the right edge.
- **Screensaver:** Design it from a clock, weather, forecast, alerts, sensors, thermostat, house status, music, notifications and photos. One tap dismisses it.
- **Copy from the phone dashboard:** Devices, favorites, order, triggers and options in one step. Schedules are shared with the phone dashboard, which keeps running them.
