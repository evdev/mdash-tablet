// mDash Tablet v0.8.0
// Author: Ephrayim (evdev)
// Distribution: https://github.com/evdev/mdash-tablet
// License: Apache License 2.0 (see LICENSE in repository)
//
// INSTALL:
//   1. Paste this file into Apps Code, enable OAuth, Save.
//   2. Upload the 19 files from dist/upload/ to Settings -> File Manager:
//        mdt-index.html, mdt-app.css, mdt-app-post.css, mdt-app.js, mdt-app-core.js, mdt-app-post.js, mdt-app-post2.js, mdt-app-post3.js, mdt-tablet.js, mdt-history.js, mdt-announce.js, mdt-now.js, mdt-mp3-1.js, mdt-mp3-2.js, mdt-tablet.css,
//        mdt-manifest.webmanifest, mdt-sw.js, mdt-icon-192.b64, mdt-icon-512.b64
//   3. For announcements, also paste mDashTabletSpeakers.groovy into Apps Code and Save.
//   4. Apps -> Add User App -> mDash Tablet -> select devices -> Done

import groovy.transform.Field

@Field private static Map LOCAL_ASSET_CACHE = [:]
@Field private static String LOCAL_ASSET_CACHE_VERSION = ""
@Field private static int LOCAL_ASSET_CACHE_BYTES = 0
@Field private static final int LOCAL_ASSET_CACHE_MAX_BYTES = 768 * 1024
@Field private static final String MLD_DEPLOYED_VERSION = "0.8.0"
@Field private static List LOCAL_FILE_NAME_CACHE = null
@Field private static long LOCAL_FILE_NAME_CACHE_AT = 0L
@Field private static final long LOCAL_FILE_NAME_CACHE_TTL = 30000L
@Field private static final String ANNOUNCE_LAYOUT_KEY = "a:announce"
@Field private static final String CALENDAR_LAYOUT_KEY = "a:calendar"
// Sunrise/sunset, the LAN schedule list, and room/capability facts survive from one refresh to the next.
// Live device attributes do not.
@Field private static Map SUN_MS_CACHE = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map SCHEDULES_FRAGMENT_CACHE = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map DEVICE_FACT_CACHE = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map HTML_SANITIZED = new java.util.concurrent.ConcurrentHashMap()
// Per installed app, so one dashboard's refresh does not make another app's commands use the refresh cache.
@Field private static Map POLL_FLAGS = new java.util.concurrent.ConcurrentHashMap()
// Recordings on their way in, by app and upload id: [at, size, parts].
@Field private static Map ANNOUNCE_PARTS = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map POLL_STATE_BOXES = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map POLL_ROOM_MAPS = new java.util.concurrent.ConcurrentHashMap()
@Field private static final long DEVICE_FACT_CACHE_TTL = 30000L
@Field private static Map SAVER_PHOTO_CACHE = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map CALENDAR_CACHE = new java.util.concurrent.ConcurrentHashMap()

definition(
    name: "mDash Tablet",
    namespace: "mDash",
    author: "Ephrayim (evdev)",
    description: "Control-first Hubitat dashboard: select your devices and you're done. Bulk room/house lights and multi-thermostat control. Installable PWA, built-in remote scheduler (no Hubitat login), runs entirely on your hub.",
    category: "My Apps",
    iconUrl: "",
    iconX2Url: "",
    iconX3Url: "",
    oauth: [displayName: "mDash Tablet", displayLink: ""],
    singleThreaded: true
)

preferences {
    page(name: "mainPage", uninstall: true, install: true)
    page(name: "triggersPage", title: "Tablet triggers", install: false, uninstall: false)
}

def mainPage() {
    if (!state.accessToken) { createAccessToken() }
    try { clearLocalFileNameCache() } catch (e) {}
    try { calendarAddFromUi() } catch (e) { log.warn "mDash Tablet: calendar not added: ${e.message ?: e}" }
    def assetsOk = assetsPresent()
    def localUrl = dashboardUrl(true)
    def cloudUrl = dashboardUrl(false)
    def lightsCount = devicePickerCount(lights) + devicePickerCount(outletSwitches)
    def climateCount = allThermostats().size() + devicePickerCount(tempSensors)
    def shadesMediaCount = devicePickerCount(windowShades) + devicePickerCount(windowBlinds) +
        devicePickerCount(windowShadesLevel) + devicePickerCount(ceilingFans) +
        devicePickerCount(musicPlayers) + devicePickerCount(audioSpeakers) +
        devicePickerCount(mediaTransportPlayers)
    def locksCount = devicePickerCount(locks) + devicePickerCount(garageDoors)
    def sensorsCount = devicePickerCount(motionSensors) + devicePickerCount(shockSensors) +
        devicePickerCount(contactSensors) + devicePickerCount(waterSensors) +
        devicePickerCount(presenceSensors) + devicePickerCount(humiditySensors) +
        devicePickerCount(illuminanceSensors) + devicePickerCount(smokeSensors) +
        devicePickerCount(genericSensors) + devicePickerCount(valves)
    def camerasCount = devicePickerCount(cameras) + devicePickerCount(rtspCameras)
    def htmlTilesCount = devicePickerCount(htmlTileDevices)
    def notifCount = notificationsConfiguredCount()
    dynamicPage(name: "mainPage", uninstall: true, install: true) {
        section("Get started", hideable: true, hidden: introSectionCollapsed()) {
            paragraph mldStepList([
                "Already use mDash on your phone? <b>Copy its settings</b> below. Otherwise select your <b>lights</b>. Rooms come from Hubitat automatically.",
                "Open the <b>Local</b> link on your tablet and add it to the home screen.",
                "Everything else — sensors, locks, cameras, scheduler — is optional. Expand a section when you need it."
            ])
            paragraph mldTipCallout(
                "<b>Control-first:</b> bulk room/house lights and multi-thermostat control. " +
                "<b>Hub-only:</b> UI and API run on your hub — no Maker API." +
                (schedulerDisabled != true ? " <b>Scheduler:</b> manage schedules from the dashboard, including remotely." : "")
            )
            paragraph "<small>Version 0.8.0 · Ephrayim (evdev) · Apache License 2.0 · <a href='https://github.com/evdev/mdash-tablet' target='_blank'>Source</a></small>"
        }
        if (assetsOk) {
            section("Dashboard links") {
                paragraph mldLinkCard("Local", "On your home network — fastest at home", localUrl, "info")
                paragraph mldLinkCard("Cloud", "Works away from home", cloudUrl, "warm")
            }
        } else {
            section("Required: upload dashboard files") {
                def names = listLocalFileNames()
                def need = requiredAssetFiles()
                def missing = need.findAll { n -> !fileNamePresent(names, n) }
                paragraph mldCallout("warning", "Dashboard files missing",
                    "Upload these files via <b>Settings → File Manager</b> (root folder, exact names). " +
                    "Easiest: install/update via <b>Hubitat Package Manager</b>.")
                paragraph "<ul><li><code>mdt-index.html</code></li><li><code>mdt-app.css</code></li><li><code>mdt-app-post.css</code></li><li><code>mdt-app.js</code></li><li><code>mdt-app-core.js</code></li><li><code>mdt-app-post.js</code></li><li><code>mdt-app-post2.js</code></li><li><code>mdt-app-post3.js</code></li><li><code>mdt-tablet.js</code></li><li><code>mdt-history.js</code></li><li><code>mdt-announce.js</code></li><li><code>mdt-now.js</code></li><li><code>mdt-mp3-1.js</code></li><li><code>mdt-mp3-2.js</code></li><li><code>mdt-tablet.css</code></li><li><code>mdt-manifest.webmanifest</code></li><li><code>mdt-sw.js</code></li><li><code>mdt-icon-192.b64</code></li><li><code>mdt-icon-512.b64</code></li></ul>"
                if (names) {
                    def mld = names.findAll { it?.contains("mdt-") }
                    paragraph "<small>Files seen on hub: ${mld ? mld.join(', ') : '(none matching mdt-*)'}</small>"
                }
                if (missing) {
                    paragraph mldCallout("danger", "Still missing", htmlEsc(missing.join(', ')))
                }
                if (!hubSecurity) {
                    paragraph mldCallout("warning", "Hub Login Security?",
                        "If enabled on your hub, expand <b>Hub file access</b> below, turn on the toggle, and enter your hub admin username/password (not the optional dashboard password).")
                } else if (!hubCredentials().user || !hubCredentials().pass) {
                    paragraph mldCallout("warning", "Hub file access",
                        "Enter your hub admin username and password below, then press <b>Done</b> again.")
                } else if (state.hubLoginLastOutcome == "rejected") {
                    paragraph mldCallout("danger", "Hub login rejected",
                        "Re-check admin username/password under <b>Hub file access</b> (from <b>Settings → Hub Login Security</b>), re-enter the password, and press <b>Done</b>.")
                } else if (!names) {
                    paragraph mldCallout("warning", "Could not list File Manager",
                        "Upload the <code>mdt-*</code> files above. If Hubitat Logs show <code>hub login rejected</code>, re-check credentials; otherwise re-enter the password and press <b>Done</b>.")
                }
            }
        }
        def phones = phoneDashboards()
        section("Copy from your phone dashboard", hideable: true, hidden: state.phoneCopyOk ? true : false) {
            paragraph "<small>Copies the devices, favorites, room order, triggers and options you already chose in mDash. Your phone dashboard is not changed. Copying again replaces what is selected here.</small>"
            if (phones) {
                input "phoneDashboard", "enum", title: "Phone dashboard", options: phones, required: false,
                    defaultValue: phones.keySet().first(), submitOnChange: true
            } else {
                input "phoneDashboardLink", "text", title: "Paste your phone dashboard's link", required: false, submitOnChange: true
                paragraph "<small>No mDash app was found on this hub. If it is here, copy its Local link from its app page. With Hub Login Security on, fill in <b>Hub file access</b> below first.</small>"
            }
            input name: "btnPhoneCopy", type: "button", title: "Copy settings"
            if (state.phoneCopyError) paragraph mldCallout("danger", "Not copied", htmlEsc(state.phoneCopyError.toString()))
        }
        if (state.phoneCopyOk) {
            section("") {
                paragraph mldCallout("success", "Settings copied", htmlEsc(state.phoneCopyOk.toString()) + " Press <b>Done</b> to finish.")
            }
        }
        if (phoneLinked() || phones || phoneDashboardLink) {
            section("Schedules on both dashboards") {
                if (phoneLinked()) {
                    paragraph "<small><b>Schedules are shared.</b> Both dashboards show and edit one list, including Shabbat, holidays and Synagogue. The phone dashboard keeps it and runs it, so nothing runs twice.</small>"
                } else {
                    paragraph "<small>Not shared now: the tablet has its own schedules. Share them to see and edit the phone dashboard's schedules on both. This copies nothing else.</small>"
                }
                if (state.phoneShareError) paragraph mldCallout("danger", phoneLinked() ? "Problem with sharing" : "Schedules are not shared", htmlEsc(state.phoneShareError.toString()))
                else if (state.phoneShareOk && phoneLinked()) paragraph mldCallout("success", "Sharing works", htmlEsc(state.phoneShareOk.toString()))
                input name: "btnPhoneShare", type: "button", title: phoneLinked() ? "Check the connection" : "Share schedules"
                if (phoneLinked()) {
                    int paused = phonePausedSchedules().size()
                    if (paused) {
                        paragraph mldCallout("warning", "${paused} paused on this tablet".toString(), "Made here before sharing. They do not run while schedules are shared.")
                        input name: "btnPhoneMove", type: "button", title: "Move them to the phone dashboard"
                    }
                    input name: "btnPhoneUnlink", type: "button", title: "Stop sharing schedules"
                }
            }
        }
        section(sectionTitleWithCount("Lights & outlets", lightsCount)) {
            paragraph mldTipCallout("Rooms and layout are automatic based on your Hubitat room assignments.")
            input "lights", "capability.switch", title: "Select your light devices (switches and dimmers)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "outletSwitches", "capability.switch", title: "Outlets",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "outletsSeparateTab", "bool", title: "Show outlets in separate Outlets view", defaultValue: false, submitOnChange: true
            paragraph "<small>Outlets may also appear in the lights list. With <b>separate Outlets view</b> off, outlets show in room cards; when on, they move to the Outlets view. Room On/Off never controls outlets.</small>"
        }
        section(sectionTitleWithCount("Climate", climateCount), hideable: true, hidden: climateSectionCollapsed()) {
            input "thermostats", "capability.thermostat", title: "Select your thermostats",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "ecobeeThermostats", "device.EcobeeThermostat", title: "Ecobee thermostats (built-in Hubitat driver)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            paragraph "<small>Hubitat's built-in <b>Ecobee Thermostat</b> driver is its own device type. Select those thermostats in the second list. Remote Ecobee sensors stay under Temperature sensors.</small>"
            input "tempSensors", "capability.temperatureMeasurement", title: "Temperature sensors (display only)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "roomClimateEnabled", "bool", title: "Show temperature and thermostat on room cards",
                defaultValue: true, submitOnChange: true
            paragraph "<small>When <b>side menu</b> or <b>room cards</b> is off, thermostats and temperature sensors remain available in their other views. Multi-sensors selected under Sensors that report temperature also show on Lights room cards.</small>"
        }
        section(sectionTitleWithCount("Shades, fans & media", shadesMediaCount), hideable: true, hidden: shadesMediaSectionCollapsed()) {
            input "windowShades", "capability.windowShade", title: "Shades & blinds (Window Shade drivers)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "windowBlinds", "capability.windowBlind", title: "Blinds (Window Blind drivers)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "windowShadesLevel", "capability.switchLevel", title: "Shades & blinds (dimmer / Switch Level drivers)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            paragraph mldCallout("warning", "Switch Level list includes lights",
                "Use the first two lists for <b>Window Shade</b> / <b>Window Blind</b> drivers. Many motors only advertise <b>Switch Level</b> — pick those in the third list. That list also includes ordinary lights; select <b>shades only</b> and put real lights under Lights.")
            input "ceilingFans", "capability.fanControl", title: "Ceiling fans",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "musicPlayers", "capability.musicPlayer", title: "Music / media players (Sonos, Echo Speaks, AirPlay, …)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "audioSpeakers", "capability.audioVolume", title: "Additional speakers (Chromecast, Google Home, Bluetooth volume, …)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "mediaTransportPlayers", "capability.mediaTransport", title: "Media transport (HomeKit speakers, TVs, …)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            paragraph "<small>The Music tab only lists devices you can control from the dashboard (play/pause/stop or volume). TTS-only Bluetooth speakers are not shown — use Rule Machine to speak or play a track. C-8 Pro <b>BTHome</b> sensors belong under Sensors, not here.</small>"
        }
        section(sectionTitleWithCount("Locks & garage", locksCount), hideable: true, hidden: locksSectionCollapsed()) {
            paragraph "<small>Locks and garage doors appear in the Locks view.</small>"
            input "locks", "capability.lock", title: "Locks",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "garageDoors", "capability.garageDoorControl", title: "Garage door openers",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "unlockPinEnabled", "bool", title: "Require PIN to unlock doors / open garage doors from dashboard", defaultValue: false, submitOnChange: true
            if (unlockPinEnabled) {
                input "unlockPin", "password", title: "Unlock PIN", required: false
                paragraph "<small>PIN is validated before unlock and garage-open commands. Locking and closing do not require a PIN.</small>"
            }
            jfnSettingsInputs()
        }
        section(sectionTitleWithCount("Sensors", sensorsCount), hideable: true, hidden: sensorsSectionCollapsed()) {
            paragraph "<small>Sensors appear in the Sensors view. Multi-sensors may overlap with other pickers; temperature + humidity or illuminance merge into one tile. Alert types (motion, contact, etc.) stay primary with other readings in the footer. C-8 Pro <b>BTHome</b> / Shelly BLU devices use the matching typed lists (motion, contact, temperature, …); occupancy-only and button devices go under <b>Other / generic sensors</b>.</small>"
            input "motionSensors", "capability.motionSensor", title: "Motion sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "shockSensors", "capability.accelerationSensor", title: "Shock / glass-break sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "contactSensors", "capability.contactSensor", title: "Contact / door / window sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "waterSensors", "capability.waterSensor", title: "Water / leak sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "presenceSensors", "capability.presenceSensor", title: "Presence sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "humiditySensors", "capability.relativeHumidityMeasurement", title: "Humidity sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "illuminanceSensors", "capability.illuminanceMeasurement", title: "Illuminance / light sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "smokeSensors", "capability.smokeDetector", title: "Smoke / CO detectors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "genericSensors", "capability.sensor", title: "Other / generic sensors",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "valves", "capability.valve", title: "Valves (water shutoff, irrigation)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
        }
        section(sectionTitleWithCount("Cameras", camerasCount), hideable: true, hidden: camerasSectionCollapsed()) {
            paragraph "<small>Select <b>go2rtc Camera</b> and/or <b>native RTSP Camera Stream</b> devices. Requires the <b>local hub dashboard URL</b>. go2rtc tiles use the sub stream with an <b>HD</b> toggle; native RTSP uses the hub MJPEG proxy (C-8 Pro).</small>"
            input "cameras", "capability.imageCapture", title: "Cameras (go2rtc)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "rtspCameras", "device.RTSPCameraStream", title: "Cameras (native RTSP)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
        }
        section(sectionTitleWithCount("HTML tiles", htmlTilesCount), hideable: true, hidden: htmlTilesSectionCollapsed()) {
            paragraph "<small>Select devices that publish dashboard HTML (for example <b>Tile Builder Storage Driver</b>, vehicle status drivers, or weather tiles). On the Favorites tab, use <b>Add a widget → HTML tile</b> to choose which attributes appear. Attribute names are detected automatically.</small>"
            input "htmlTileDevices", "capability.*", title: "HTML source devices",
                multiple: true, required: false, showFilter: true, submitOnChange: true
        }
        section(sectionTitleWithCount("Notifications", notifCount), hideable: true, hidden: notificationsSectionCollapsed()) {
            paragraph "<small>Rule Machine and other apps can send notifications to <b>mDash Notifications</b> devices. <b>Popup</b> devices show full-screen banners; <b>tile</b> devices appear in Favorites notification tiles.</small>"
            def notifChild = getNotificationChildDevice()
            if (notifChild) {
                paragraph mldCallout("success", "Popup notification device",
                    "${htmlEsc(notifChild.displayName)} (created by this app).")
            } else {
                input "notifDeviceLabel", "string", title: "Name for new popup mDash Notifications device",
                    defaultValue: "Dashboard Notifications", required: false
                input name: "btnCreateNotifDevice", type: "button", title: "Create popup mDash Notifications device"
                paragraph "<small>Requires the <b>mDash Notifications</b> driver from this package (installed automatically via HPM). The device can be renamed under <b>Devices</b>; deleting it only removes it from the hub — use <b>Create</b> again to add a new one.</small>"
                if (state.notifDeviceCreateError) {
                    paragraph mldCallout("danger", "Could not create popup device",
                        htmlEsc(state.notifDeviceCreateError.toString()))
                }
                if (state.notifDeviceCreateOk) {
                    paragraph mldCallout("success", "Created popup device",
                        htmlEsc(state.notifDeviceCreateOk.toString()))
                }
            }
            input "notificationDevices", "capability.notification", title: "Popup notification devices",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            def tileNotifChild = getTileNotificationChildDevice()
            if (tileNotifChild) {
                paragraph mldCallout("success", "Tile notification device",
                    "${htmlEsc(tileNotifChild.displayName)} (created by this app).")
            } else {
                input "tileNotifDeviceLabel", "string", title: "Name for new tile mDash Notifications device",
                    defaultValue: "Dashboard Notifications (Tile)", required: false
                input name: "btnCreateTileNotifDevice", type: "button", title: "Create tile mDash Notifications device"
                paragraph "<small>Same driver as popup; this device is selected for <b>tile</b> messages only. Rename or delete it under <b>Devices</b> like any other device.</small>"
                if (state.tileNotifDeviceCreateError) {
                    paragraph mldCallout("danger", "Could not create tile device",
                        htmlEsc(state.tileNotifDeviceCreateError.toString()))
                }
                if (state.tileNotifDeviceCreateOk) {
                    paragraph mldCallout("success", "Created tile device",
                        htmlEsc(state.tileNotifDeviceCreateOk.toString()))
                }
            }
            input "tileNotificationDevices", "capability.notification", title: "Tile notification devices",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            paragraph "<small>Each <b>Create</b> button adds an mDash Notifications child and selects it in the matching picker. Assign existing devices to either list. A device in both lists is treated as popup-only.</small>"
        }
        section("Dashboard triggers", hideable: true, hidden: triggersSectionCollapsed()) {
            paragraph "<small>Make open tablets react when something happens at home — show a camera, play a sound, leave a short message. Turn triggers on, pick the devices you want to use, then <b>Set up tablet triggers…</b>. An optional switch can silence sounds for quiet hours (camera and text still run). Each tablet’s own sound preference still applies.</small>"
            input "triggersEnabled", "bool", title: "Enable tablet triggers", defaultValue: false, submitOnChange: true
            if (triggersEnabled == true) {
                input "alertsArmSwitch", "capability.switch", title: "Quiet-hours switch (ON = sounds allowed)",
                    multiple: false, required: false
                def armSw = alertsArmSwitch
                if (armSw) {
                    def armOn = safeCurrent(armSw, "switch")
                    paragraph "<small><b>Right now:</b> ${htmlEsc(armSw.displayName)} is <b>${armOn == "on" ? "allowing sounds" : "silencing sounds"}</b>. Flip it from Rule Machine, Mode Manager, or the dashboard overflow menu.</small>"
                } else {
                    paragraph "<small>Optional. Without a switch, trigger sounds play on every tablet. When a switch is selected and <b>off</b>, sounds are silenced; cameras and messages still run.</small>"
                }
                def overlayDurOpts = overlayDurationChoices()
                input "triggerOverlaySec", "enum", title: "Default how long cameras stay up",
                    options: overlayDurOpts,
                    defaultValue: "60", required: false
                input "triggerContactDevices", "capability.contactSensor", title: "Doors & windows you might use",
                    multiple: true, required: false, showFilter: true
                input "triggerMotionDevices", "capability.motionSensor", title: "Motion sensors you might use",
                    multiple: true, required: false, showFilter: true
                input "triggerButtonDevices", "capability.pushableButton", title: "Buttons & doorbells you might use",
                    multiple: true, required: false, showFilter: true
                href "toTriggers", title: "Set up tablet triggers…",
                    description: triggerRulesSummary(),
                    page: "triggersPage"
                input name: "btnTriggerTest", type: "button", title: "Send a test to open dashboards"
                paragraph "<small>Test uses the default camera duration above (press <b>Done</b> first if you changed it). It does not use a trigger’s own duration.</small>"
                if (state.triggerTestOk) {
                    paragraph mldCallout("success", "Test", htmlEsc(state.triggerTestOk.toString()))
                }
                if (state.triggerTestError) {
                    paragraph mldCallout("danger", "Test failed", htmlEsc(state.triggerTestError.toString()))
                }
            }
        }
        section("Side menu") {
            paragraph "<small>The <b>Rooms</b> tab shows every device by room and is always there. Turn off the tabs you don't need besides it. Their devices stay in Rooms, Favorites, triggers and schedules.</small>"
            input "lightsTabEnabled", "bool", title: "Lights tab", defaultValue: true
            input "thermostatsPopupEnabled", "bool", title: "Thermostats tab", defaultValue: true
            input "blindsTabEnabled", "bool", title: "Blinds tab", defaultValue: true
            input "fansTabEnabled", "bool", title: "Fans tab", defaultValue: true
            input "locksTabEnabled", "bool", title: "Locks tab (with garage doors)", defaultValue: true
            input "sensorsTabEnabled", "bool", title: "Sensors tab", defaultValue: true
            input "calendarTabEnabled", "bool", title: "Calendar tab (when a Google Calendar is connected)", defaultValue: true
        }
        section("Screensaver") {
            paragraph "<small>Design it on the tablet: <b>Menu → Screensaver</b>. It is saved here, so every tablet that uses this dashboard shows it.</small>"
        }
        section(calendarList() ? "Google Calendar (${calendarList().size()})".toString() : "Google Calendar", hideable: true, hidden: calendarSectionCollapsed()) {
            for (cal in calendarList()) {
                def got = CALENDAR_CACHE.get(calendarKey(cal))
                if (got?.error) paragraph mldCallout("danger", calendarName(cal), htmlEsc(got.error.toString()))
                else paragraph mldCallout("success", calendarName(cal), got?.events != null ? "Connected. ${got.events.size()} events from last year to next year.".toString() : "Connected.")
                input "calendarName_${cal.id}".toString(), "text", title: "Name on the tablet", required: false, defaultValue: calendarName(cal), submitOnChange: true
                input name: "btnCalendarRemove_${cal.id}".toString(), type: "button", title: "Remove ${calendarName(cal)}".toString()
            }
            paragraph mldStepList([
                "On a computer, open <a href='https://calendar.google.com/calendar/r/settings' target='_blank'>Google Calendar settings</a> and choose your calendar on the left, under <b>Settings for my calendars</b>.",
                "Scroll to <b>Integrate calendar</b> and copy <b>Secret address in iCal format</b>.",
                "Paste it here and click outside the box."
            ])
            if (state.calendarError) paragraph mldCallout("danger", "Not added", htmlEsc(state.calendarError.toString()))
            if (calendarList().size() < maxCalendars()) {
                input "calendarLinkInput", "text", title: calendarList() ? "Add another calendar" : "Secret address in iCal format", required: false, submitOnChange: true
            }
            paragraph "<small>Read only: nothing in your calendar can be changed from the tablet. The address stays on this hub and is not sent to tablets. Anyone who can open the dashboard can see the events. A work or school account may not offer this address.</small>"
        }
        section(sectionTitleWithCount("Announcements", announceDevices().size()), hideable: true, hidden: !announceOn()) {
            paragraph "<small>Record a message on the tablet and play it on the speakers you check. The widget appears in Favorites when you choose a speaker here.</small>"
            input "announceSpeakers", "capability.audioNotification", title: "Speakers (Chromecast, Google Home, AirPlay, HomePod, …)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            input "announcePlayers", "capability.musicPlayer", title: "Speakers that are only listed as music players (Sonos, …)",
                multiple: true, required: false, showFilter: true, submitOnChange: true
            def cannot = announceChosen().findAll { !announceCanPlay(it) }
            if (cannot) paragraph mldCallout("warning", "Cannot play a recording", htmlEsc(cannot.collect { it.displayName ?: it.name }.join(", ")) + " will not be listed on the tablet. Amazon Echo devices only speak text.")
            if (announceOn()) {
                input "announceLead", "enum", title: "Silence before the message", options: [["0": "None"], ["1": "1 second"], ["2": "2 seconds"]], defaultValue: "1", required: false
                paragraph "<small>Raise this if a speaker cuts off the first word.</small>"
                if (state.announceError) paragraph mldCallout("danger", "Announcements are not ready", htmlEsc(state.announceError.toString()))
                paragraph mldCallout("info", "Good to know",
                    "<b>Microphone:</b> browsers only allow it on a secure page, so record from the <b>cloud link</b>. On your own network the recording still goes straight to the hub when the browser allows it.<br>" +
                    "<b>AirPlay and HomePod:</b> in the Apple Home app, set <b>Home Settings → Speakers &amp; TV</b> to <b>Anyone on the same network</b>.<br>" +
                    "<b>Several speakers:</b> they are started together, but each fetches the message itself, so they can be slightly apart. For exact sync, choose a Google Home speaker group.")
            }
        }
        section("Dashboard options") {
            input "dashboardName", "string", title: "Dashboard name", defaultValue: "mDash Tablet", required: false
            input "defaultTab", "enum", title: "Open beside Rooms when the dashboard loads",
                options: [
                    ["lights": "Nothing, only Rooms"],
                    ["lightsTab": "Lights"],
                    ["favorites": "Favorites"],
                    ["sensors": "Sensors"],
                    ["thermostats": "Thermostats"],
                    ["music": "Music"],
                    ["cameras": "Cameras"],
                    ["blinds": "Blinds"],
                    ["fans": "Fans"],
                    ["outlets": "Outlets"],
                    ["calendar": "Calendar"],
                    ["scheduling": "Scheduler"],
                    ["synagogue": "Synagogue"]
                ],
                defaultValue: "lights", required: false
            paragraph "<small>A tablet reopens what it showed last. This is for its first start.</small>"
        }
        section("Dashboard options — advanced", hideable: true, hidden: true) {
            input "pollSec", "number", title: "Refresh interval (seconds)", defaultValue: 5, required: false, range: "2..60"
            input "enableWs", "bool", title: "Enable real-time updates on local network (eventsocket)", defaultValue: true, required: false
            input "hubModePopupEnabled", "bool", title: "Show hub mode in the house drawer", defaultValue: true, submitOnChange: true
            input "scenesPopupEnabled", "bool", title: "Show scenes in the house drawer", defaultValue: true, submitOnChange: true
            paragraph "<small>Hub mode and scene options only hide them in the drawer; the scheduler and other features still use them.</small>"
            input "schedulerDisabled", "bool",
                title: "Hide scheduler (also stops schedules from running)",
                defaultValue: false, submitOnChange: true
            if (schedulerDisabled != true) {
                input "schedulerUse24Hour", "bool", title: "Use 24-hour time in scheduler", defaultValue: false
            }
            paragraph "<small>When scheduler is hidden, no schedules run from this dashboard. Saved schedules are kept if you turn it back on.</small>"
            input "debugLogging", "bool", title: "Enable debug logging", defaultValue: false, submitOnChange: true
            paragraph "<small>Logs command traces to Hubitat Logs for troubleshooting. Auto-disables after 30 minutes. Failures are always logged regardless of this setting.</small>"
        }
        section(securitySectionTitle(), hideable: true, hidden: securitySectionCollapsed()) {
            input "dashboardPasswordEnabled", "bool", title: "Require password to open dashboard", defaultValue: false, submitOnChange: true
            if (dashboardPasswordEnabled) {
                input "dashboardPassword", "password", title: "Dashboard password", required: false
                paragraph "<small>Visitors must enter this password before the dashboard loads. Unlock lasts seven days while the dashboard is used.</small>"
            }
            input "hsmEnabled", "bool", title: "Enable HSM security control", defaultValue: false, submitOnChange: true
            if (hsmEnabled) {
                input "hsmPinEnabled", "bool", title: "Require PIN to arm/disarm from dashboard", defaultValue: false, submitOnChange: true
                if (hsmPinEnabled) {
                    input "hsmPin", "password", title: "HSM PIN", required: false
                    paragraph "<small>PIN is validated before arm/disarm commands to Hubitat Safety Monitor.</small>"
                }
            }
        }
        section("Hub file access", hideable: true, hidden: !(hubSecurity || !assetsOk)) {
            paragraph "Required when <b>Settings → Hub Login Security</b> is enabled. Use your <b>hub admin</b> login (Settings → Hub Login Security), not the optional dashboard password above."
            input "hubSecurity", "bool", title: "Hub Login Security is enabled", defaultValue: false, submitOnChange: true
            if (hubSecurity) {
                input "hubUsername", "string", title: "Hub username", required: false
                input "hubPassword", "password", title: "Hub password", required: false
                paragraph "<small>Re-enter the password whenever you change other settings — Hubitat clears password fields on save.</small>"
            }
        }
    }
}

def triggersPage() {
    // Edit/Add runs on this same page (state.triggerUiMode) — avoids Hubitat href params,
    // which can throw String.call() when the page method signature does not match.
    if (state.triggerUiMode == "edit") {
        return triggerEditUi()
    }
    dynamicPage(name: "triggersPage", title: "Tablet triggers", install: false, uninstall: false) {
        section("") {
            paragraph "Tell open dashboards what to do when something happens at home — a door opens, motion starts, or a doorbell rings. Each trigger can show a camera, play a sound, and leave a short message."
            href name: "backMainTrig", page: "mainPage", title: "← Back to settings"
        }
        def rules = parseTriggerRulesMap()
        def ids = rules.keySet().collect { it.toString() }.sort()
        def atLimit = ids.size() >= maxTriggerRules()

        if (!ids) {
            section("Get started") {
                paragraph "You don't have any triggers yet. Pick a device event, then choose what tablets should show or say."
                if (!atLimit) {
                    input name: "btnTrigAdd", type: "button", title: "Create your first trigger"
                }
                paragraph "<small>Tip: choose contact, motion, and button devices under <b>Dashboard triggers</b> on the main settings page first.</small>"
            }
        } else {
            section(ids.size() == 1 ? "Your trigger" : "Your triggers (${ids.size()})") {
                if (!atLimit) {
                    input name: "btnTrigAdd", type: "button", title: "Add another trigger"
                } else {
                    paragraph "<small>You've reached the limit of ${maxTriggerRules()} triggers.</small>"
                }
                for (rid in ids) {
                    def r = rules[rid]
                    if (!(r instanceof Map)) continue
                    def broken = !triggerDeviceById(r.deviceId)
                    def camMissing = r.cameraId && !validCameraIdSet().contains(r.cameraId?.toString())
                    def status = (r.enabled == false) ? "Paused" : "On"
                    def warn = ""
                    if (broken) warn = "<br><small><b>Needs attention:</b> the source device is no longer available.</small>"
                    else if (camMissing) warn = "<br><small><b>Needs attention:</b> that camera is no longer configured.</small>"
                    paragraph "<b>${htmlEsc(triggerRuleLabel(r))}</b> · ${htmlEsc(status)}<br>" +
                        "<small>${htmlEsc(triggerRuleStory(r))}</small>${warn}"
                    input name: "btnTrigEdit_${rid}", type: "button", title: "Edit: ${triggerRuleLabel(r)}"
                    input name: "btnTrigDel_${rid}", type: "button", title: "Remove: ${triggerRuleLabel(r)}"
                }
            }
        }
    }
}

def triggerBeginEdit(ruleId) {
    state.triggerUiMode = "edit"
    state.triggerEditRuleId = (ruleId ?: "").toString().trim()
    state.remove("triggerEditLoadedId")
    state.remove("triggerEditError")
    state.remove("triggerEditReturnToList")
    state.remove("triggerReturnToListMsg")
}

def triggerCancelEdit() {
    state.remove("triggerUiMode")
    state.remove("triggerEditRuleId")
    state.remove("triggerEditLoadedId")
    state.remove("triggerEditError")
    state.remove("triggerEditReturnToList")
    state.remove("triggerReturnToListMsg")
}

def triggerEditUi() {
    def ruleId = state.triggerEditRuleId?.toString()?.trim() ?: ""
    def existing = ruleId ? parseTriggerRulesMap()[ruleId] : null
    if (ruleId && !(existing instanceof Map)) {
        // Stale id (deleted elsewhere) — return to list.
        triggerCancelEdit()
        return triggersPage()
    }
    if (existing instanceof Map) {
        try {
            if (state.triggerEditLoadedId?.toString() != ruleId) {
                app.updateSetting("trigEditEnabled", [type: "bool", value: existing.enabled != false])
                app.updateSetting("trigEditName", [type: "text", value: existing.name?.toString() ?: ""])
                app.updateSetting("trigEditKind", [type: "enum", value: existing.kind?.toString() ?: "contact"])
                app.updateSetting("trigEditDevice", [type: "enum", value: existing.deviceId?.toString() ?: ""])
                app.updateSetting("trigEditButton", [type: "number", value: existing.button ?: 1])
                app.updateSetting("trigEditCamera", [type: "enum", value: existing.cameraId?.toString() ?: "none"])
                app.updateSetting("trigEditTone", [type: "enum", value: existing.toneId?.toString() ?: "none"])
                app.updateSetting("trigEditText", [type: "text", value: existing.text?.toString() ?: ""])
                app.updateSetting("trigEditDuration", [type: "enum", value: existing.durationSec != null ? existing.durationSec.toString() : "default"])
                app.updateSetting("trigEditCooldown", [type: "number", value: existing.cooldownSec ?: 10])
                state.triggerEditLoadedId = ruleId
            }
        } catch (e) {}
    } else {
        // New rule: reset form fields so Hubitat does not keep the last edit's values.
        try {
            if (state.triggerEditLoadedId?.toString() != "__new__") {
                app.updateSetting("trigEditEnabled", [type: "bool", value: true])
                try { app.clearSetting("trigEditName") } catch (e1) {
                    try { app.updateSetting("trigEditName", [type: "text", value: ""]) } catch (e2) {}
                }
                app.updateSetting("trigEditKind", [type: "enum", value: "contact"])
                try { app.clearSetting("trigEditDevice") } catch (e1) {
                    try { app.updateSetting("trigEditDevice", [type: "enum", value: ""]) } catch (e2) {}
                }
                app.updateSetting("trigEditButton", [type: "number", value: 1])
                try { app.updateSetting("trigEditCamera", [type: "enum", value: "none"]) } catch (e1) {
                    try { app.clearSetting("trigEditCamera") } catch (e2) {}
                }
                app.updateSetting("trigEditTone", [type: "enum", value: "none"])
                try { app.clearSetting("trigEditText") } catch (e1) {
                    try { app.updateSetting("trigEditText", [type: "text", value: ""]) } catch (e2) {}
                }
                try { app.updateSetting("trigEditDuration", [type: "enum", value: "default"]) } catch (e1) {
                    try { app.clearSetting("trigEditDuration") } catch (e2) {}
                }
                app.updateSetting("trigEditCooldown", [type: "number", value: 10])
                state.triggerEditLoadedId = "__new__"
            }
        } catch (e) {}
    }

    def isNew = !(existing instanceof Map)
    dynamicPage(name: "triggersPage", title: isNew ? "New trigger" : "Edit trigger", install: false, uninstall: false) {
        section("") {
            input name: "btnTrigCancel", type: "button", title: "← All triggers"
            paragraph isNew ?
                "Describe what happens, then what your tablets should do. You’ll see a plain-English preview as you go." :
                "Update when this runs and what tablets should do. The preview below follows your choices."
        }

        def kindOpts = [
            ["contact": "A door or window opens"],
            ["motion": "Motion is detected"],
            ["button": "A button is pressed"]
        ]
        def curKind = trigEditKind?.toString() ?: (existing instanceof Map ? existing.kind?.toString() : null) ?: "contact"
        def deviceOpts = triggerDeviceEnumOptions(curKind)
        def cameraOpts = triggerCameraEnumOptions()
        def toneOpts = [
            ["none": "No sound"],
            ["chime": "Gentle chime"],
            ["alert": "Alert tone"]
        ]
        def durOpts = overlayDurationOverrideChoices()
        def camSel = trigEditCamera?.toString()?.trim()
        def showCameraExtras = camSel && camSel != "none" && camSel != ""
        def coolVal = 10
        try { if (trigEditCooldown != null) coolVal = trigEditCooldown.toString().toInteger() } catch (e) { coolVal = 10 }
        def advancedOpen = (coolVal != 10)

        section("Preview") {
            paragraph triggerEditPreviewHtml()
        }

        if (state.triggerEditError) {
            section("Almost there") {
                paragraph "<b>${htmlEsc(state.triggerEditError.toString())}</b>"
            }
        }

        section("When this happens") {
            input "trigEditEnabled", "bool", title: "This trigger is on", defaultValue: true, submitOnChange: true
            input "trigEditName", "text", title: "Short name (optional)", description: "e.g. Front door, Doorbell", required: false
            input "trigEditKind", "enum", title: "What kind of event?", options: kindOpts,
                defaultValue: "contact", required: true, submitOnChange: true
            if (!deviceOpts) {
                paragraph "No devices of this type are available yet. On the main settings page, open <b>Dashboard triggers</b> and pick the contact, motion, or button devices you want to use — then come back here."
            } else {
                input "trigEditDevice", "enum", title: "Which device?", options: deviceOpts, required: true, submitOnChange: true
            }
            if (curKind == "button") {
                input "trigEditButton", "number", title: "Which button number?", defaultValue: 1, required: false, range: "1..20",
                    submitOnChange: true
            }
        }

        section("What tablets should do") {
            paragraph "<small>Pick at least one: a camera, a sound, or a message.</small>"
            input "trigEditCamera", "enum", title: "Show a camera?", options: cameraOpts, required: false, submitOnChange: true
            if (showCameraExtras) {
                input "trigEditDuration", "enum", title: "How long should it stay up?", options: durOpts,
                    defaultValue: "default", required: false, submitOnChange: true
            }
            input "trigEditTone", "enum", title: "Play a sound?", options: toneOpts, defaultValue: "none", required: false,
                submitOnChange: true
            input "trigEditText", "text", title: "Message to show (optional)",
                description: "Appears as a caption while the camera is up, then as a notification", required: false,
                submitOnChange: true
        }

        section("Quiet between repeats", hideable: true, hidden: !advancedOpen) {
            input "trigEditCooldown", "number", title: "Wait this many seconds before firing again",
                defaultValue: 10, required: false, range: "1..600"
            paragraph "<small>Helps when a sensor chatters (door bounce, brief motion). Default is 10 seconds.</small>"
        }

        section("") {
            input name: "btnTrigSave", type: "button", title: isNew ? "Create trigger" : "Save trigger"
            paragraph "<small>Or use <b>← All triggers</b> above to leave without saving.</small>"
        }
    }
}

def uninstalled() {
    try { announceCleanup(0L) } catch (e) {}
}

def installed() {
    try { clearLocalFileNameCache() } catch (e) {}
    try { clearDashboardPollMemos() } catch (e) {}
    if (!state.accessToken) { createAccessToken() }
    logInit()
    try { syncHubCredentials() } catch (e) { log.warn "mDash Tablet: hub credential sync failed: ${e}" }
    try { initializeScheduler() } catch (e) { log.warn "mDash Tablet: scheduler init failed: ${e}" }
    try { initializeHsm() } catch (e) { log.warn "mDash Tablet: HSM init failed: ${e}" }
    try { initializeNotifications() } catch (e) { log.warn "mDash Tablet: notifications init failed: ${e}" }
    try { initializeTriggers() } catch (e) { log.warn "mDash Tablet: triggers init failed: ${e}" }
    try { initializeAnnounce() } catch (e) { log.warn "mDash Tablet: announcements init failed: ${e}" }
    try { initializeJfn() } catch (e) { log.warn "mDash Tablet: temporary changes init failed: ${e}" }
    ensureSystemStartSubscription()
}

def updated() {
    try { clearLocalFileNameCache() } catch (e) {}
    try { clearDashboardPollMemos() } catch (e) {}
    logInit()
    try { clearLocalAssetCache() } catch (e) { log.warn "mDash Tablet: asset cache clear failed: ${e}" }
    try { syncHubCredentials() } catch (e) { log.warn "mDash Tablet: hub credential sync failed: ${e}" }
    try { syncDashPasswordEpoch() } catch (e) { log.warn "mDash Tablet: dash password sync failed: ${e}" }
    try { initializeScheduler() } catch (e) { log.warn "mDash Tablet: scheduler init failed: ${e}" }
    try { initializeHsm() } catch (e) { log.warn "mDash Tablet: HSM init failed: ${e}" }
    try { initializeNotifications() } catch (e) { log.warn "mDash Tablet: notifications init failed: ${e}" }
    try { initializeTriggers() } catch (e) { log.warn "mDash Tablet: triggers init failed: ${e}" }
    try { initializeAnnounce() } catch (e) { log.warn "mDash Tablet: announcements init failed: ${e}" }
    try { initializeJfn() } catch (e) { log.warn "mDash Tablet: temporary changes init failed: ${e}" }
    ensureSystemStartSubscription()
    syncDebugLoggingAutoOff()
}

// Hubitat apps do not auto-call initialize() on reboot. Subscribe to location
// systemStart so schedules (especially runOnce sun/once jobs), mode/sun
// subscriptions, HSM, notifications, and triggers are re-armed after boot.
def ensureSystemStartSubscription() {
    try { unsubscribe("hubSystemStart") } catch (e) {}
    try {
        subscribe(location, "systemStart", "hubSystemStart")
    } catch (e) {
        log.warn "mDash Tablet: systemStart subscribe failed: ${e}"
    }
}

def hubSystemStart(evt) {
    log.info "mDash Tablet: hub started — re-arming scheduler and subscriptions"
    try { initializeScheduler() } catch (e) { log.warn "mDash Tablet: scheduler init failed after reboot: ${e}" }
    try { initializeHsm() } catch (e) { log.warn "mDash Tablet: HSM init failed after reboot: ${e}" }
    try { initializeNotifications() } catch (e) { log.warn "mDash Tablet: notifications init failed after reboot: ${e}" }
    try { initializeTriggers() } catch (e) { log.warn "mDash Tablet: triggers init failed after reboot: ${e}" }
    try { initializeJfn() } catch (e) { log.warn "mDash Tablet: temporary changes init failed after reboot: ${e}" }
    try { syncDebugLoggingAutoOff() } catch (e) { log.warn "mDash Tablet: debug-log re-arm failed after reboot: ${e}" }
}

def appButtonHandler(btn) {
    if (btn == "btnCreateNotifDevice") {
        createNotificationChildDeviceFromUi()
    } else if (btn == "btnCreateTileNotifDevice") {
        createTileNotificationChildDeviceFromUi()
    } else if (btn == "btnPhoneCopy") {
        phoneCopyFromUi()
    } else if (btn == "btnPhoneShare") {
        phoneShareFromUi()
    } else if (btn == "btnPhoneMove") {
        phoneMoveSchedulesFromUi()
    } else if (btn == "btnPhoneUnlink") {
        phoneUnlinkFromUi()
    } else if (btn == "btnTriggerTest") {
        triggerSendTestAction()
    } else if (btn == "btnTrigSave") {
        triggerSaveRuleFromUi()
    } else if (btn == "btnTrigCancel" || btn == "btnTrigAdd") {
        if (btn == "btnTrigAdd") triggerBeginEdit("")
        else triggerCancelEdit()
    } else if (btn?.toString()?.startsWith("btnTrigEdit_")) {
        def rid = btn.toString().substring("btnTrigEdit_".length())
        triggerBeginEdit(rid)
    } else if (btn?.toString()?.startsWith("btnCalendarRemove_")) {
        calendarRemoveFromUi(btn.toString().substring("btnCalendarRemove_".length()))
    } else if (btn?.toString()?.startsWith("btnTrigDel_")) {
        def rid = btn.toString().substring("btnTrigDel_".length())
        triggerDeleteRule(rid)
        triggerCancelEdit()
    }
}

def initialize() {
    syncDebugLoggingAutoOff()
}

def syncDebugLoggingAutoOff() {
    if (debugLogging != true) {
        state.remove("debugLogExpiresAt")
        state.debugLogWasOn = false
        try { unschedule("logsOff") } catch (e) {}
        return
    }
    def nowMs = now()
    def expiresAt = null
    if (state.debugLogExpiresAt != null) {
        try { expiresAt = state.debugLogExpiresAt.toLong() } catch (e) { expiresAt = null }
    }
    def newlyEnabled = (state.debugLogWasOn != true)
    if (newlyEnabled || expiresAt == null) {
        expiresAt = nowMs + 1800000L
        state.debugLogExpiresAt = expiresAt
    }
    state.debugLogWasOn = true
    if (nowMs >= expiresAt) {
        logsOff()
        return
    }
    def remainingSec = Math.max(1, Math.ceil((expiresAt - nowMs) / 1000.0).toInteger())
    try { unschedule("logsOff") } catch (e) {}
    runIn(remainingSec, "logsOff")
}

def logsOff() {
    state.debugLogExpiresAt = now()
    state.debugLogWasOn = false
    if (debugLogging != true) return
    log.warn "mDash Tablet: debug logging disabled (auto-off after 30 minutes)"
    // String "false" matches Hubitat community apps; boolean false also works on newer hubs.
    app?.updateSetting("debugLogging", [value: "false", type: "bool"])
}

def debugLogActive() {
    if (debugLogging != true) return false
    if (state.debugLogExpiresAt != null) {
        try {
            if (now() > state.debugLogExpiresAt.toLong()) return false
        } catch (e) {}
    }
    return true
}

def logDbg(msg) {
    if (debugLogActive()) log.debug "mDash Tablet: ${msg}"
}

def logControl(source, detail) {
    log.info "mDash Tablet: ${source} — ${detail}"
}

def cmdDetail(cmd, val) {
    if (val != null && val.toString() != "") return "${cmd} v=${val}"
    return cmd?.toString() ?: ""
}

def deviceLabel(dev) {
    if (!dev) return "?"
    def n = dev.displayName ?: dev.name ?: "device"
    return "${n} (${dev.id})"
}

def logCmdFailure(dev, cmd, val, err) {
    def v = (val != null && val.toString() != "") ? " v=${val}" : ""
    log.warn "mDash Tablet: cmd failed — ${deviceLabel(dev)} ${cmd}${v}: ${err}"
}

def logInit() {
    if (lights) { log.info "mDash Tablet: ${lights.size()} light(s) authorized" }
    if (outletSwitches) { log.info "mDash Tablet: ${outletSwitches.size()} outlet(s) authorized" }
    def thermoCount = allThermostats().size()
    if (thermoCount) { log.info "mDash Tablet: ${thermoCount} thermostat(s) authorized" }
    if (tempSensors) { log.info "mDash Tablet: ${tempSensors.size()} temperature sensor(s) authorized" }
    def sensorCount = allSensorDevices()?.size() ?: 0
    if (sensorCount) { log.info "mDash Tablet: ${sensorCount} other sensor(s) authorized" }
    def audioCount = allAudioDevices()?.size() ?: 0
    if (audioCount) { log.info "mDash Tablet: ${audioCount} audio device(s) authorized" }
    def shadeCount = allWindowShades()?.size() ?: 0
    if (shadeCount) { log.info "mDash Tablet: ${shadeCount} shade(s) authorized" }
    if (ceilingFans) { log.info "mDash Tablet: ${ceilingFans.size()} ceiling fan(s) authorized" }
    if (valves) { log.info "mDash Tablet: ${valves.size()} valve(s) authorized" }
    if (garageDoors) { log.info "mDash Tablet: ${garageDoors.size()} garage door(s) authorized" }
    def camDevs = allCameraDevices()
    def cameraCount = camDevs ? camDevs.size() : 0
    if (cameraCount) { log.info "mDash Tablet: ${cameraCount} camera(s) authorized" }
    if (state.accessToken == null) { state.accessToken = createAccessToken() }
    if (!assetsPresent()) { log.warn "mDash Tablet: upload all mdt-* dashboard files to File Manager (see app setup page)" }
}

def audioHasDashboardControls(d) {
    if (d == null) return false
    return deviceHasCommand(d, "play") || deviceHasCommand(d, "pause") || deviceHasCommand(d, "stop") ||
        deviceHasCommand(d, "previousTrack") || deviceHasCommand(d, "nextTrack") ||
        deviceHasCommand(d, "setVolume") || deviceHasCommand(d, "setLevel")
}

def allAudioDevices() {
    def out = []
    def seen = [:]
    for (list in [musicPlayers, audioSpeakers, mediaTransportPlayers]) {
        for (d in asDeviceList(list)) {
            if (d == null) continue
            def key = null
            try { key = d.id?.toString() } catch (e) { key = null }
            if (!key || seen[key]) continue
            if (!audioHasDashboardControls(d)) continue
            seen[key] = true
            out << d
        }
    }
    return out
}

def allWindowShades() {
    def out = []
    def seen = [:]
    // Window Shade, Window Blind, and Switch Level (dimmer-style) shade drivers.
    // settings.windowShadesVirtual: one-release migration from an earlier Virtual Shade-only picker.
    for (list in [windowShades, windowBlinds, windowShadesLevel, settings?.windowShadesVirtual]) {
        for (d in asDeviceList(list)) {
            if (d == null) continue
            def key = null
            try { key = d.id?.toString() } catch (e) { key = null }
            if (!key || seen[key]) continue
            seen[key] = true
            out << d
        }
    }
    return out
}

def shadePosition(dev) {
    def pos = safeCurrent(dev, "position")
    if (pos != null) return pos
    return safeCurrent(dev, "level")
}

def shadeSupportsPosition(dev) {
    return deviceHasCommand(dev, "setPosition") || deviceHasCommand(dev, "setLevel")
}

def shadeSupportsStop(dev) {
    return deviceHasCommand(dev, "stopPositionChange") || deviceHasCommand(dev, "stop")
}

def shadeStatus(dev) {
    def st = safeCurrent(dev, "windowShade")
    if (st != null) return st
    st = safeCurrent(dev, "windowBlind")
    if (st != null) return st
    def pos = shadePosition(dev)
    if (pos != null && isNumberLike(pos)) {
        int p = new BigDecimal(pos.toString()).intValue()
        if (p <= 0) return "closed"
        if (p >= 99) return "open"
        return "partially open"
    }
    def sw = safeCurrent(dev, "switch")
    if (sw == "off") return "closed"
    if (sw == "on") return "open"
    return null
}

// Sensor descriptors as methods (not fields) — Hubitat can leave Groovy field
// initializers null (same class of bug as dashSessionTtlMs).
// Ordered for dedup priority (safety first).
def sensorTypeInputs() {
    return [
        [list: smokeSensors,       t: "smoke",       attr: "smoke",        alerts: ["detected"]],
        [list: waterSensors,       t: "leak",        attr: "water",        alerts: ["wet"]],
        [list: contactSensors,     t: "contact",     attr: "contact",      alerts: ["open"]],
        [list: motionSensors,      t: "motion",      attr: "motion",       alerts: ["active"]],
        [list: shockSensors,       t: "shock",       attr: "acceleration", alerts: ["active"]],
        [list: presenceSensors,    t: "presence",    attr: "presence",     alerts: ["present"]],
        [list: humiditySensors,    t: "humidity",    attr: "humidity",     alerts: []],
        [list: illuminanceSensors, t: "illuminance", attr: "illuminance",  alerts: []],
        [list: genericSensors,     t: "generic",     attr: null,           alerts: []]
    ]
}

// Noisy / internal attributes to skip when building ex[].
def sensorSkipAttrs() {
    return [
        "lastupdate", "lastevent", "epevent", "devicewatch-devicestatus", "checkinterval", "status", "name",
        "switch", "power", "energy", "rssi", "lqi", "lastactivity", "lastopened", "lastclosed", "datatype", "level", "healthstatus",
        "tamper", "enrollment", "encap", "destinationendpoint", "cluster", "fccdeviceclass", "firmware",
        "hardware", "software", "supportedthermostatmodes", "supportedfanmodes"
    ] as Set
}

def sensorExtraAttrKey(nm) {
    def n = nm?.toString()?.toLowerCase()
    if (n == "relativehumidity") return "humidity"
    return n
}

def sensorExtraStateEntry(d, nm) {
    if (!nm) return null
    def raw = null
    def unit = null
    try {
        def st = pollCurrentState(d, nm?.toString())
        raw = st?.value
        unit = st?.unit
    } catch (e) {}
    if (raw == null) return null
    def v = raw.toString()
    if (v.isEmpty()) return null
    return [k: sensorExtraAttrKey(nm), v: v, u: unit != null ? unit.toString() : null]
}

// Normalize a device input to a List (Hubitat may return a single DeviceWrapper).
def asDeviceList(val) {
    if (val == null) return []
    if (val instanceof Collection) return val as List
    return [val]
}

// capability.thermostat plus Hubitat's built-in Ecobee Thermostat driver, which
// is a separate device type and is left out of that capability list.
def allThermostats() {
    def out = []
    def seen = [:]
    for (list in [thermostats, ecobeeThermostats]) {
        for (d in asDeviceList(list)) {
            if (d == null) continue
            def key = null
            try { key = d.id?.toString() } catch (e) { key = null }
            if (!key || seen[key]) continue
            seen[key] = true
            out << d
        }
    }
    return out
}

def allSensorDevices() {
    def out = []
    def seen = [:]
    for (spec in sensorTypeInputs()) {
        for (d in asDeviceList(spec.list)) {
            if (d == null) continue
            def key = null
            try { key = d.id?.toString() } catch (e) { key = null }
            if (!key || seen[key]) continue
            seen[key] = true
            out << [device: d, type: spec.t, attr: spec.attr, alerts: spec.alerts]
        }
    }
    return out
}

def sensorRoomId(d, roomsList) {
    return pollRoomId(d, roomsList)
}

// Card-worthy secondary attrs only (typed sensors); generic may discover more via sensorSkipAttrs.
def sensorCardworthyExtraAttrNames() {
    return ["battery", "temperature", "humidity", "relativehumidity", "illuminance", "pressure", "co2", "carbonmonoxide"]
}

// Build ex[]: battery when present (not counted toward maxNonBattery), then up to maxNonBattery other attrs.
def sensorExtraAttrs(d, primaryAttr, int maxNonBattery, String sensorType = null) {
    def out = []
    def primary = primaryAttr?.toString()?.toLowerCase()
    def primaryKey = sensorExtraAttrKey(primary)
    def skip = sensorSkipAttrs()
    def ordered = []
    for (nm in sensorCardworthyExtraAttrNames()) {
        if (!ordered.contains(nm)) ordered << nm
    }
    boolean genericDiscovery = (sensorType == "generic")
    if (genericDiscovery) {
        def present = []
        try {
            for (st in deviceCurrentStates(d)) {
                def nm = st?.name?.toString()?.toLowerCase()
                if (!nm || skip.contains(nm)) continue
                def key = sensorExtraAttrKey(nm)
                if (key == primaryKey) continue
                if (!ordered.contains(nm)) present << nm
            }
        } catch (e) {}
        for (nm in ((present as Set).sort())) {
            if (!ordered.contains(nm)) ordered << nm
        }
    }
    int addedNonBattery = 0
    def seenKeys = [] as Set
    for (nm in ordered) {
        def key = sensorExtraAttrKey(nm)
        if (key == primaryKey || seenKeys.contains(key)) continue
        def entry = sensorExtraStateEntry(d, nm)
        if (!entry) continue
        if (key == "battery") {
            out << entry
            seenKeys << key
            continue
        }
        if (addedNonBattery >= maxNonBattery) continue
        out << entry
        seenKeys << key
        addedNonBattery++
    }
    return out
}

def sensorExMaxForType(t) {
    return (t == "generic") ? 5 : 4
}

def sensorShowsLastEvent(t) {
    return ["motion", "contact", "shock", "smoke", "leak", "presence"].contains(t)
}

def sensorLastEventAttrCandidates(t) {
    switch (t) {
        case "contact": return ["lastOpened", "lastClosed", "lastActivity", "lastEvent"]
        case "motion": return ["lastActivity", "lastEvent"]
        case "shock": return ["lastActivity", "lastEvent"]
        default: return ["lastActivity", "lastEvent"]
    }
}

def parseSensorEventTimeMs(raw) {
    if (raw == null) return null
    try {
        String v = raw.toString().trim()
        if (v.isEmpty()) return null
        if (v ==~ /^\d+$/) {
            long n = Long.parseLong(v)
            if (n < 10000000000L) return n * 1000L
            return n
        }
        def tz = location.timeZone
        def patterns = [
            "yyyy-MM-dd'T'HH:mm:ss.SSSZ",
            "yyyy-MM-dd'T'HH:mm:ssZ",
            "yyyy-MM-dd'T'HH:mm:ss.SSS",
            "yyyy-MM-dd'T'HH:mm:ss",
            "yyyy-MM-dd'T'HH:mm",
            "yyyy-MM-dd HH:mm:ss",
            "MMM d, yyyy h:mm:ss a",
            "MMM d, yyyy h:mm a"
        ]
        for (pat in patterns) {
            try {
                def fmt = new java.text.SimpleDateFormat(pat, java.util.Locale.US)
                if (tz) fmt.setTimeZone(tz)
                return fmt.parse(v).getTime()
            } catch (e) {}
        }
    } catch (e) {}
    return null
}

def resolveSensorLastEventMs(d, t) {
    if (!sensorShowsLastEvent(t)) return null
    Long best = null
    for (attr in sensorLastEventAttrCandidates(t)) {
        def raw = safeCurrent(d, attr)
        def ms = parseSensorEventTimeMs(raw)
        if (ms != null && (best == null || ms > best)) best = ms
    }
    if (best == null) {
        try {
            def la = d.getLastActivity()
            if (la) best = la.time
        } catch (e) {}
    }
    return best
}

def appendExJsonArray(out, extras) {
    out << ",\"ex\":["
    boolean exFirst = true
    for (ex in extras) {
        if (!exFirst) out << ","; exFirst = false
        out << "{\"k\":" << jsonStr(ex.k)
        if (isNumberLike(ex.v)) {
            out << ",\"v\":" << numOrNull(ex.v)
        } else {
            out << ",\"v\":" << jsonStr(ex.v)
        }
        out << ",\"u\":" << jsonStr(ex.u)
        out << "}"
    }
    out << "]"
}

def audioControlFlags(d) {
    if (d == null) return 0
    int f = 0
    if (deviceHasCommand(d, "play")) f |= 1
    if (deviceHasCommand(d, "pause")) f |= 2
    if (deviceHasCommand(d, "stop")) f |= 4
    if (deviceHasCommand(d, "previousTrack")) f |= 8
    if (deviceHasCommand(d, "nextTrack")) f |= 16
    if (deviceHasCommand(d, "setVolume") || deviceHasCommand(d, "setLevel")) f |= 32
    if (deviceHasCommand(d, "mute")) f |= 64
    return f
}

def normalizeAudioStatus(d) {
    def st = safeCurrent(d, "status")
    if (st != null) {
        def s = st.toString().toLowerCase()
        if (s == "running") return "playing"
        if (s == "idle") return "idle"
        return s
    }
    def ts = safeCurrent(d, "transportStatus")
    if (ts != null) return ts.toString().toLowerCase()
    return "idle"
}

def normalizeAudioVolume(d) {
    def lvl = safeCurrent(d, "level")
    if (lvl != null) return lvl
    return safeCurrent(d, "volume")
}

def normalizeAudioTrack(d) {
    def tr = safeCurrent(d, "trackDescription")
    if (tr) return tr.toString()
    for (attr in ["currentAlbum", "currentStation", "mediaTitle"]) {
        def v = safeCurrent(d, attr)
        if (v) return v.toString()
    }
    def src = safeCurrent(d, "mediaSource")
    if (src && src.toString().toLowerCase() != "none") return src.toString()
    return ""
}

def audioRoomId(d, roomsList) {
    return pollRoomId(d, roomsList)
}

def appendAudioDeviceJson(out, d, roomsList) {
    def rid = audioRoomId(d, roomsList)
    def statusVal = normalizeAudioStatus(d)
    def lvl = normalizeAudioVolume(d)
    def track = normalizeAudioTrack(d)
    def muteVal = safeCurrent(d, "mute")
    def flags = audioControlFlags(d)
    out << "{\"i\":" << d.id
    out << ",\"n\":" << jsonStr(pollDisplayName(d))
    out << ",\"r\":" << (rid == null ? "null" : rid.toString())
    out << ",\"st\":" << jsonStr(statusVal ?: "idle")
    out << ",\"v\":" << (lvl == null ? "null" : lvl.toString())
    out << ",\"tr\":" << jsonStr(track ?: "")
    out << ",\"m\":" << jsonStr(muteVal ?: "unmuted")
    out << ",\"f\":" << flags.toString()
    out << pollFlagJson(d)
    out << "}"
}

// Cloud API Gateway does not route path("/") — use a named endpoint (see Hubitat community webhook examples).
def dashboardUrl(boolean local) {
    def base = local ? getFullLocalApiServerUrl() : getFullApiServerUrl()
    return "${base}/dashboard?access_token=${state.accessToken}"
}

// ---------------------------------------------------------------------------
// File Manager asset cache + HTTP cache headers
// ---------------------------------------------------------------------------
def noStoreHeaders() {
    return [
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0"
    ]
}

def versionedAssetHeaders() {
    return ["Cache-Control": "private, max-age=31536000, immutable"]
}

def renderNoStore(String contentType, String data, int status = 200) {
    render contentType: contentType, data: data, status: status, headers: noStoreHeaders()
}

def renderJsonNoStore(String data, int status = 200) {
    render contentType: "application/json", data: data, status: status, headers: noStoreHeaders()
}

def renderVersionedAsset(String contentType, String data) {
    render contentType: contentType, data: data, status: 200, headers: versionedAssetHeaders()
}

def useDirectLocalAssets() {
    try {
        return request?.requestSource == "local" && !hubSecurity
    } catch (e) {
        return false
    }
}

def cacheableAssetFileNames() {
    return requiredAssetFiles() + [assetIcon512File()]
}

def isCacheableAsset(String fileName) {
    return cacheableAssetFileNames().contains(fileName)
}

def assetBodyByteLength(String body) {
    return body ? body.getBytes("UTF-8").length : 0
}

def ensureLocalAssetCache() {
    if (LOCAL_ASSET_CACHE == null) LOCAL_ASSET_CACHE = [:]
    if (LOCAL_ASSET_CACHE_VERSION == null) LOCAL_ASSET_CACHE_VERSION = ""
}

def clearLocalAssetCache(boolean keepGeneration = false) {
    ensureLocalAssetCache()
    def gen = LOCAL_ASSET_CACHE_VERSION
    LOCAL_ASSET_CACHE.clear()
    LOCAL_ASSET_CACHE_BYTES = 0
    LOCAL_ASSET_CACHE_VERSION = keepGeneration ? (gen ?: "") : ""
}

def assetCacheGeneration() {
    return LOCAL_ASSET_CACHE_VERSION ?: "${MLD_DEPLOYED_VERSION}|"
}

def assetCacheKey(String fileName) {
    return "${assetCacheGeneration()}:${fileName}"
}

def ensureAssetCacheVersion() {
    // Groovy app code updated while an older generation is still in memory.
    if (LOCAL_ASSET_CACHE_VERSION && !LOCAL_ASSET_CACHE_VERSION.startsWith("${MLD_DEPLOYED_VERSION}|")) {
        clearLocalAssetCache()
    }
}

def rememberCachedAsset(String fileName, String body) {
    if (!body || !isCacheableAsset(fileName)) return
    ensureLocalAssetCache()
    ensureAssetCacheVersion()
    def key = assetCacheKey(fileName)
    def bytes = assetBodyByteLength(body)
    if (bytes <= 0) return
    if (LOCAL_ASSET_CACHE_BYTES + bytes > LOCAL_ASSET_CACHE_MAX_BYTES) {
        clearLocalAssetCache(true)
    }
    def prev = LOCAL_ASSET_CACHE.remove(key)
    if (prev) LOCAL_ASSET_CACHE_BYTES -= assetBodyByteLength(prev)
    LOCAL_ASSET_CACHE[key] = body
    LOCAL_ASSET_CACHE_BYTES += bytes
}

def readCachedAsset(String fileName) {
    if (!isCacheableAsset(fileName)) return null
    ensureLocalAssetCache()
    ensureAssetCacheVersion()
    return LOCAL_ASSET_CACHE[assetCacheKey(fileName)]
}

/** Build version stamped into File Manager HTML (`app.js?v=…`). */
def assetVersionFromHtml(String html) {
    if (!html) return null
    def m = (html =~ /(?:^|["\s])(?:app\.js|mdt-app\.js)\?v=([0-9A-Za-z._+-]+)/)
    if (m.find()) return m.group(1)?.toString()
    m = (html =~ /\?v=([0-9]+\.[0-9]+\.[0-9]+[0-9A-Za-z._+-]*)/)
    if (m.find()) return m.group(1)?.toString()
    return null
}

def fetchLocalAssetUncached(String fileName) {
    def result = ""
    try {
        def params = [
            uri: "${hubBaseUri()}/local/${fileName}".toString(),
            contentType: "text/plain",
            textParser: true,
            timeout: 30,
            ignoreSSLIssues: true
        ]
        def headers = hubRequestHeaders()
        if (headers) params.headers = headers
        httpGet(params) { resp ->
            def code = resp?.status ?: resp?.statusCode
            if (code == 200 && resp?.data != null) {
                def data = resp.getData() != null ? resp.getData() : resp.data
                result = readHttpBody(data)
            }
        }
    } catch (e) {
        // Shabbat and Synagogue are optional. A hub without the file must not log the 404.
        def msg = e?.message?.toString() ?: "${e}"
        def optionalFile = fileName == assetJsHolidayFile() || fileName == assetJsSynagogueFile()
        def optionalMiss = optionalFile && (msg.contains("status code: 404") || msg.contains("Not Found"))
        if (!optionalMiss) log.error "fetchLocalAssetUncached ${fileName}: ${msg}"
    }
    return result
}

/**
 * Always re-read mdt-index.html from File Manager. If its embedded ?v= (or the Groovy
 * app version) differs from the in-memory cache generation, drop cached JS/CSS so cloud
 * picks up HPM file updates without Done/reboot. Keeps the cache warm across reloads
 * when versions match.
 */
def syncAssetCacheWithFileManagerHtml() {
    def html = fetchLocalAssetUncached(assetHtmlFile())
    if (!html) return null
    def fileVer = assetVersionFromHtml(html) ?: "unknown"
    def stamp = "${MLD_DEPLOYED_VERSION}|${fileVer}"
    if (LOCAL_ASSET_CACHE_VERSION != stamp) {
        clearLocalAssetCache()
        LOCAL_ASSET_CACHE_VERSION = stamp
    }
    rememberCachedAsset(assetHtmlFile(), html)
    return html
}

def rewriteDashboardAssetRefsToFileManager(String html) {
    if (!useDirectLocalAssets()) return html
    def base = "${hubBaseUri()}/local"
    [
        ["href", "app.css", assetCssFile()],
        ["href", "app-post.css", assetCssPostFile()],
        ["src", "app.js", assetJsFile()],
        ["src", "app-core.js", assetJsCoreFile()],
        ["src", "app-post.js", assetJsPostFile()],
        ["src", "app-post2.js", assetJsPost2File()],
        ["src", "app-post3.js", assetJsPost3File()],
        ["href", "tablet.css", assetCssTabletFile()],
        ["src", "tablet.js", assetJsTabletFile()],
        ["src", "app-holiday.js", assetJsHolidayFile()],
        ["src", "app-synagogue.js", assetJsSynagogueFile()],
        ["content", "app-post3.js", assetJsPost3File()],
        ["content", "app-history.js", assetJsHistoryFile()],
        ["content", "app-announce.js", assetJsAnnounceFile()],
        ["content", "app-now.js", assetJsNowFile()],
        ["content", "app-holiday.js", assetJsHolidayFile()],
        ["content", "app-synagogue.js", assetJsSynagogueFile()],
    ].each { spec ->
        def attr = spec[0], assetPath = spec[1], fmFile = spec[2]
        def escaped = assetPath.replace(".", "\\.")
        html = html.replaceAll(/${attr}="${escaped}(\?[^"]*)?"/) { m ->
            "${attr}=\"${base}/${fmFile}${m[1] ?: ''}\""
        }
    }
    return html
}

/** Drop one dashboard <script src="asset.js"> tag, including a version or access token query. */
def omitDashboardScript(String html, String assetPath) {
    if (!html || !assetPath) return html
    def escaped = assetPath.replace(".", "\\.")
    return html.replaceAll("(?s)<script[^>]*\\ssrc=\"" + escaped + "(\\?[^\"]*)?\"[^>]*>\\s*</script>\\s*", "")
}

// File Manager asset names (uploaded to /local/)
def assetHtmlFile() { return "mdt-index.html" }
def assetCssFile()  { return "mdt-app.css" }
def assetCssPostFile() { return "mdt-app-post.css" }
def assetJsFile()   { return "mdt-app.js" }
def assetJsCoreFile() { return "mdt-app-core.js" }
def assetJsPostFile() { return "mdt-app-post.js" }
def assetJsPost2File() { return "mdt-app-post2.js" }
def assetJsPost3File() { return "mdt-app-post3.js" }
def assetJsTabletFile() { return "mdt-tablet.js" }
def assetJsHistoryFile() { return "mdt-history.js" }
def assetJsAnnounceFile() { return "mdt-announce.js" }
def assetJsNowFile() { return "mdt-now.js" }
// The MP3 encoder, in two files because one would be over the hub's limit.
def assetJsMp3File(int part) { return "mdt-mp3-${part}.js".toString() }
def assetCssTabletFile() { return "mdt-tablet.css" }
// Installed by the phone dashboard's optional packages.
def assetJsHolidayFile() { return "mld-holiday.js" }
def assetJsSynagogueFile() { return "mld-synagogue.js" }
def assetManifestFile() { return "mdt-manifest.webmanifest" }
def assetSwFile() { return "mdt-sw.js" }
def assetIcon192File() { return "mdt-icon-192.b64" }
def assetIcon512File() { return "mdt-icon-512.b64" }

def requiredAssetFiles() {
    return [
        assetHtmlFile(), assetCssFile(), assetCssPostFile(), assetJsFile(), assetJsCoreFile(), assetJsPostFile(), assetJsPost2File(), assetJsPost3File(),
        assetJsTabletFile(), assetJsHistoryFile(), assetJsAnnounceFile(), assetJsNowFile(), assetJsMp3File(1), assetJsMp3File(2), assetCssTabletFile(), assetManifestFile(), assetSwFile(), assetIcon192File()
    ]
}

def hubBaseUri() {
    return "http://${location.hub.localIP}:8080".toString()
}

def hubLoginUri() {
    return "http://127.0.0.1:8080"
}

def hubCredentials() {
    def user = hubUsername?.toString()?.trim() ?: state.hubUsername?.toString()?.trim() ?: ""
    def pass = hubPassword?.toString() ?: state.hubPassword?.toString() ?: ""
    return [user: user, pass: pass]
}

def syncHubCredentials() {
    def user = hubUsername?.toString()?.trim()
    if (user) state.hubUsername = user
    def pass = hubPassword?.toString()
    if (pass) state.hubPassword = pass
    state.remove("hubAuthCookie")
    state.remove("hubAuthCookieExpiresAt")
}

def extractHubSessionCookie(resp) {
    try {
        def setCookie = resp?.headers?.'Set-Cookie'
        if (!setCookie && resp?.headers) setCookie = resp.headers["Set-Cookie"]
        if (!setCookie) return null
        def raw = (setCookie instanceof List) ? setCookie.join(", ") : setCookie.toString()
        def m = raw =~ /HUBSESSION=[^;,\s]+/
        if (m.find()) return m.group(0)
        def first = raw.split(";")[0]?.trim()
        return first ?: null
    } catch (e) {
        return null
    }
}

def hubRequestHeaders() {
    def cookie = hubAuthCookie()
    return cookie ? ["Cookie": cookie] : null
}

def hubAuthCookie(boolean forceRefresh = false) {
    if (!hubSecurity) return null
    def creds = hubCredentials()
    if (!creds.user || !creds.pass) {
        log.warn "hubAuthCookie: Hub Login Security is enabled but hub username/password are missing"
        return null
    }
    def nowMs = now()
    if (!forceRefresh && state.hubAuthCookie) {
        try {
            if (state.hubAuthCookieExpiresAt?.toLong() > nowMs) return state.hubAuthCookie.toString()
        } catch (e) {}
    }
    try {
        def cookie = null
        def loginRejected = false
        httpPost([
            uri: hubLoginUri(),
            path: "/login",
            query: [loginRedirect: "/"],
            body: [username: creds.user, password: creds.pass, submit: "Login"],
            textParser: true,
            ignoreSSLIssues: true
        ]) { resp ->
            def bodyText = resp?.data?.text?.toString() ?: ""
            if (bodyText.contains("The login information you supplied was incorrect.")) {
                loginRejected = true
            } else {
                cookie = extractHubSessionCookie(resp)
            }
        }
        if (loginRejected) {
            state.hubLoginLastOutcome = "rejected"
            state.remove("hubAuthCookie")
            state.remove("hubAuthCookieExpiresAt")
            state.remove("hubPassword")
            log.error "hubAuthCookie: hub login rejected — verify Hub file access username/password"
            return null
        }
        if (!cookie) {
            state.hubLoginLastOutcome = "no_cookie"
            state.remove("hubAuthCookie")
            state.remove("hubAuthCookieExpiresAt")
            log.error "hubAuthCookie: hub login succeeded but no session cookie — retry or check hub firmware"
            return null
        }
        state.hubLoginLastOutcome = "ok"
        state.hubAuthCookie = cookie
        state.hubAuthCookieExpiresAt = nowMs + 1800000L
        return cookie
    } catch (e) {
        log.error "hubAuthCookie: ${e.message}"
        return null
    }
}

def parseFileManagerJson(data) {
    if (data == null) return null
    if (data instanceof Map) return data
    def text = data.toString()?.trim()
    if (!text || text.startsWith("<")) return null
    try {
        return new groovy.json.JsonSlurper().parseText(text)
    } catch (e) {
        return null
    }
}

def logHubFileAuthHint(String context) {
    if (hubSecurity) {
        log.error "${context}: hub returned a login page — verify Hub file access username/password"
    } else {
        log.error "${context}: hub returned a login page — enable Hub Login Security under Hub file access and enter hub admin credentials"
    }
}

def clearLocalFileNameCache() {
    LOCAL_FILE_NAME_CACHE = null
    LOCAL_FILE_NAME_CACHE_AT = 0L
}

def listLocalFileNames() {
    long at = 0L
    try { at = now() as long } catch (e) { at = 0L }
    if (LOCAL_FILE_NAME_CACHE != null && at > LOCAL_FILE_NAME_CACHE_AT && (at - LOCAL_FILE_NAME_CACHE_AT) < LOCAL_FILE_NAME_CACHE_TTL) {
        return new ArrayList(LOCAL_FILE_NAME_CACHE)
    }
    def names = fetchLocalFileNames()
    LOCAL_FILE_NAME_CACHE = names instanceof List ? new ArrayList(names) : []
    LOCAL_FILE_NAME_CACHE_AT = at > 0L ? at : 0L
    return new ArrayList(LOCAL_FILE_NAME_CACHE)
}

def fetchLocalFileNames() {
    def names = []
    try {
        def params = [
            uri: "${hubBaseUri()}/hub/fileManager/json".toString(),
            timeout: 15,
            ignoreSSLIssues: true
        ]
        def headers = hubRequestHeaders()
        if (headers) params.headers = headers
        httpGet(params) { resp ->
            def code = resp?.status ?: resp?.statusCode
            def json = parseFileManagerJson(resp?.data)
            if (code == 200 && json?.files) {
                json.files.each { f ->
                    if (f.type == "file" && f.name) names << f.name.trim()
                }
            } else if (json == null && (code == 200 || code == 401 || code == 403)) {
                logHubFileAuthHint("listLocalFileNames")
            }
        }
    } catch (e) {
        def msg = e.message?.toString() ?: "${e}"
        if (msg.contains("'<',") || msg.toLowerCase().contains("lexing failed")) {
            logHubFileAuthHint("listLocalFileNames")
        } else {
            log.error "listLocalFileNames: ${msg}"
        }
    }
    return names
}

def fileNamePresent(List names, String want) {
    if (!names || !want) return false
    return names.any { n -> n == want || n.endsWith("/${want}") || n.endsWith(want) }
}

def assetsPresent() {
    def names = listLocalFileNames()
    if (names) {
        return requiredAssetFiles().every { n -> fileNamePresent(names, n) }
    }
    // fallback if file list API unavailable
    return requiredAssetFiles().every { n -> readLocalAsset(n)?.length() > 0 }
}

def readHttpBody(data) {
    if (data == null) return ""
    try {
        def sb = new StringBuilder()
        int i = data.read()
        while (i != -1) {
            sb.append((char) i)
            i = data.read()
        }
        if (sb.length() > 0) return sb.toString()
    } catch (e) {}
    def s = data.toString()
    return s.startsWith("java.io.") ? "" : s
}

def readLocalAsset(String fileName) {
    def cached = readCachedAsset(fileName)
    if (cached != null) return cached
    def result = fetchLocalAssetUncached(fileName)
    if (result) rememberCachedAsset(fileName, result)
    return result
}

def renderPngFromBase64Asset(String b64FileName, String missingMsg) {
    def b64 = readLocalAsset(b64FileName)
    if (!b64) {
        return renderNoStore("text/plain", missingMsg, 404)
    }
    try {
        def bytes = b64.trim().decodeBase64()
        return renderNoStore("image/png", new String(bytes, "ISO-8859-1"), 200)
    } catch (e) {
        log.error "renderPngFromBase64Asset ${b64FileName}: ${e.message}"
        return renderNoStore("text/plain", "Invalid icon file", 500)
    }
}

def missingAssetHtml() {
    return """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Setup</title></head><body style="font-family:system-ui;padding:24px;max-width:520px;margin:auto;line-height:1.5"><h1>Setup required</h1><p>mDash Tablet serves its UI from File Manager on your hub. Upload these nineteen files to <b>Settings &rarr; File Manager</b> (root folder, exact names):</p><ul><li>mdt-index.html</li><li>mdt-app.css</li><li>mdt-app-post.css</li><li>mdt-app.js</li><li>mdt-app-core.js</li><li>mdt-app-post.js</li><li>mdt-app-post2.js</li><li>mdt-app-post3.js</li><li>mdt-tablet.js</li><li>mdt-history.js</li><li>mdt-announce.js</li><li>mdt-now.js</li><li>mdt-mp3-1.js</li><li>mdt-mp3-2.js</li><li>mdt-tablet.css</li><li>mdt-manifest.webmanifest</li><li>mdt-sw.js</li><li>mdt-icon-192.b64</li><li>mdt-icon-512.b64</li></ul><p><b>Easiest install:</b> use <a href="https://github.com/evdev/mdash-tablet#readme">Hubitat Package Manager</a> — OAuth and File Manager files are deployed automatically.</p><p>Then reopen the mDash Tablet app, select your devices, and open the dashboard link.</p></body></html>"""
}

// ---------------------------------------------------------------------------
// HTTP mappings
// ---------------------------------------------------------------------------
mappings {
    path("/dashboard") { action: [GET: "renderIndex"] }
    path("/")          { action: [GET: "renderIndex"] }
    path("/app.css")   { action: [GET: "renderCss"] }
    path("/app-post.css") { action: [GET: "renderCssPost"] }
    path("/app.js")    { action: [GET: "renderJs"] }
    path("/app-core.js") { action: [GET: "renderJsCore"] }
    path("/app-post.js") { action: [GET: "renderJsPost"] }
    path("/app-post2.js") { action: [GET: "renderJsPost2"] }
    path("/app-post3.js") { action: [GET: "renderJsPost3"] }
    path("/tablet.js") { action: [GET: "renderJsTablet"] }
    path("/app-history.js") { action: [GET: "renderJsHistory"] }
    path("/app-announce.js") { action: [GET: "renderJsAnnounce"] }
    path("/app-now.js") { action: [GET: "renderJsNow"] }
    path("/app-mp3-1.js") { action: [GET: "renderJsMp3a"] }
    path("/app-mp3-2.js") { action: [GET: "renderJsMp3b"] }
    path("/tablet.css") { action: [GET: "renderCssTablet"] }
    path("/app-holiday.js") { action: [GET: "renderJsHoliday"] }
    path("/app-synagogue.js") { action: [GET: "renderJsSynagogue"] }
    path("/manifest.webmanifest") { action: [GET: "renderManifest"] }
    path("/sw.js") { action: [GET: "renderSw"] }
    path("/icons/icon-192.png") { action: [GET: "renderIcon192"] }
    path("/icons/icon-512.png") { action: [GET: "renderIcon512"] }
    path("/lan-probe") { action: [GET: "renderLanProbe"] }
    path("/auth/status") { action: [GET: "authStatus"] }
    path("/auth/unlock") { action: [GET: "authUnlock", POST: "authUnlock"] }
    path("/auth/renew") { action: [GET: "authRenew", POST: "authRenew"] }
    path("/data")      { action: [GET: "renderData"] }
    path("/device")    { action: [GET: "renderDevice"] }
    path("/cmd")       { action: [GET: "doCmd"] }
    path("/cmd/batch") { action: [POST: "doCmdBatch"] }
    path("/settings/room-order") { action: [GET: "saveRoomOrderGet", POST: "saveRoomOrder"] }
    path("/settings/room-cards") { action: [POST: "saveRoomCards"] }
    path("/room-order") { action: [GET: "saveRoomOrderGet", POST: "saveRoomOrder"] }
    path("/settings/nav-order") { action: [GET: "saveNavOrderGet", POST: "saveNavOrder"] }
    path("/nav-order") { action: [GET: "saveNavOrderGet", POST: "saveNavOrder"] }
    path("/settings/camera-order") { action: [GET: "saveCameraOrderGet", POST: "saveCameraOrder"] }
    path("/camera-order") { action: [GET: "saveCameraOrderGet", POST: "saveCameraOrder"] }
    path("/settings/thermostat-order") { action: [GET: "saveThermostatOrderGet", POST: "saveThermostatOrder"] }
    path("/thermostat-order") { action: [GET: "saveThermostatOrderGet", POST: "saveThermostatOrder"] }
    path("/hub-mode") { action: [GET: "setHubModeGet", POST: "setHubMode"] }
    path("/hsm") { action: [GET: "setHsmGet", POST: "setHsm"] }
    path("/scene/activate") { action: [GET: "activateSceneGet", POST: "activateScene"] }
    path("/favorites") { action: [GET: "saveFavoritesGet", POST: "saveFavorites"] }
    path("/device/label") { action: [GET: "saveDeviceLabel", POST: "saveDeviceLabel"] }
    path("/room/name") { action: [GET: "saveRoomName", POST: "saveRoomName"] }
    path("/embed-cards") { action: [POST: "saveEmbedCards"] }
    path("/time-cards") { action: [POST: "saveTimeCards"] }
    path("/notification-cards") { action: [POST: "saveNotificationCards"] }
    path("/settings/favorites-layout") { action: [POST: "saveFavoritesLayout"] }
    path("/snapshot/save") { action: [GET: "snapshotSaveGet", POST: "snapshotSave"] }
    path("/snapshot/restore") { action: [GET: "snapshotRestoreGet", POST: "snapshotRestore"] }
    path("/snapshot/status") { action: [GET: "snapshotStatus"] }
    path("/lights/bulk") { action: [GET: "lightsBulkGet", POST: "lightsBulk"] }
    path("/schedules") { action: [GET: "schedulesGet", POST: "schedulesSave"] }
    path("/schedules/save") { action: [POST: "schedulesSave"] }
    path("/schedules/delete") { action: [POST: "schedulesDelete"] }
    path("/schedules/toggle") { action: [POST: "schedulesToggle"] }
    path("/schedules/test") { action: [POST: "schedulesTest"] }
    path("/schedules/skip") { action: [POST: "schedulesSkip"] }
    path("/now") { action: [POST: "jfnPost"] }
    path("/saver") { action: [POST: "saveSaver"] }
    path("/saver/photos") { action: [GET: "saverPhotosGet"] }
    path("/history") { action: [GET: "historyGet"] }
    path("/calendar") { action: [GET: "calendarGet"] }
    path("/announce") { action: [GET: "announceGet"] }
    path("/announce/part") { action: [POST: "announcePart"] }
    path("/announce/play") { action: [POST: "announcePlay"] }
    path("/announce/message.mp3") { action: [GET: "announceMessage"] }
    path("/announce/status") { action: [GET: "announceStatus"] }
    path("/announce/stop") { action: [POST: "announceStop"] }
    path("/holidays") { action: [GET: "holidaysGet"] }
    path("/holidays/later") { action: [GET: "holidaysLaterGet"] }
    path("/holidays/save") { action: [POST: "holidaysSave"] }
    path("/holidays/preview") { action: [POST: "holidaysPreview"] }
    path("/holidays/test") { action: [POST: "holidaysTest"] }
    path("/holidays/skip") { action: [POST: "holidaysSkip"] }
    path("/holidays/refresh") { action: [POST: "holidaysRefresh"] }
    path("/synagogue") { action: [GET: "synagogueGet"] }
    path("/synagogue/days") { action: [GET: "synagogueDaysGet"] }
    path("/synagogue/save") { action: [POST: "synagogueSave"] }
    path("/synagogue/preview") { action: [POST: "synagoguePreview"] }
    path("/synagogue/skip") { action: [POST: "synagogueSkip"] }
    path("/synagogue/refresh") { action: [POST: "synagogueRefresh"] }
    path("/notifications") { action: [GET: "notificationsGet"] }
    path("/notifications/ack") { action: [GET: "notificationsAckGet", POST: "notificationsAck"] }
    path("/tile-notifications") { action: [GET: "tileNotificationsGet"] }
    path("/tile-notifications/ack") { action: [GET: "tileNotificationsAckGet", POST: "tileNotificationsAck"] }
    path("/trigger-actions") { action: [GET: "triggerActionsGet"] }
    path("/trigger-actions/ack") { action: [GET: "triggerActionsAckGet", POST: "triggerActionsAck"] }
    path("/alerts/arm") { action: [GET: "alertsArmGet", POST: "alertsArm"] }
}

def appendAccessToken(String html, String attr, String assetPath, String token) {
    if (!token) return html
    def pattern = /(${attr}="${assetPath.replace('.', '\\.')})(\?[^"]*)?(")/
    return html.replaceAll(pattern) { m ->
        def query = m[2] ?: ""
        def sep = query ? "&" : "?"
        return "${m[1]}${query}${sep}access_token=${token}${m[3]}"
    }
}

def renderIndex() {
    // Revalidate against File Manager HTML ?v= so cloud cache invalidates on HPM
    // file updates without clearing on every reload when versions already match.
    def html = syncAssetCacheWithFileManagerHtml()
    if (!html) { html = missingAssetHtml() }
    def token = params?.access_token
    // Same public release PNGs as renderManifest (0.3.77). Do not inline data: URIs
    // and do not proxy icons through Hubitat Cloud (binary responses get corrupted).
    // Version lives in the FILENAME, not a query string: raw.githubusercontent.com
    // caches by path only and ignores "?v=" for cache-key purposes (0.3.86).
    def iconHref = "https://raw.githubusercontent.com/evdev/mdash-tablet/main/dist/upload/mdt-icon-192-0.8.0.png"
    html = html.replaceAll(/href="icons\/icon-192\.png[^"]*"/, "href=\"${iconHref}\"")
    def title = htmlEsc(resolvedDashboardName())
    html = html.replace('<title>mDash Tablet</title>', "<title>${title}</title>")
    html = html.replace('id="dashboard-title">mDash Tablet</span>', "id=\"dashboard-title\">${title}</span>")
    html = html.replace('name="apple-mobile-web-app-title" content="mDash Tablet"', "name=\"apple-mobile-web-app-title\" content=\"${title}\"")
    if (token) {
        def q = "?access_token=${token}"
        html = appendAccessToken(html, "href", "app.css", token)
        html = appendAccessToken(html, "href", "app-post.css", token)
        html = appendAccessToken(html, "href", "tablet.css", token)
        html = html.replace('href="manifest.webmanifest"', "href=\"manifest.webmanifest${q}\"")
        for (def asset : ["app.js", "app-core.js", "app-post.js", "app-post2.js", "app-post3.js", "tablet.js", "app-holiday.js", "app-synagogue.js"]) {
            html = appendAccessToken(html, "src", asset, token)
        }
        html = appendAccessToken(html, "content", "app-post3.js", token)
        html = appendAccessToken(html, "content", "app-history.js", token)
        html = appendAccessToken(html, "content", "app-announce.js", token)
        html = appendAccessToken(html, "content", "app-now.js", token)
        html = appendAccessToken(html, "content", "app-holiday.js", token)
        html = appendAccessToken(html, "content", "app-synagogue.js", token)
    }
    // Optional packages. A missing file must not be requested: Hubitat logs that 404.
    if (!holidayFilePresent()) html = omitDashboardScript(html, "app-holiday.js")
    if (!synagogueFilePresent()) html = omitDashboardScript(html, "app-synagogue.js")
    html = rewriteDashboardAssetRefsToFileManager(html)
    renderNoStore("text/html", html, 200)
}

// A failed file read can be brief. Without no-store the browser would keep this stand-in
// for a year, and the dashboard would stay broken on that device until the next version.
def renderMissingAsset(String contentType, String body) {
    renderNoStore(contentType, body, 200)
}

def renderCss() {
    def css = readLocalAsset(assetCssFile())
    if (!css) return renderMissingAsset("text/css", "/* upload mdt-app.css to File Manager */")
    renderVersionedAsset("text/css", css)
}

def renderCssPost() {
    def css = readLocalAsset(assetCssPostFile())
    if (!css) return renderMissingAsset("text/css", "/* upload mdt-app-post.css to File Manager */")
    renderVersionedAsset("text/css", css)
}

def renderJs() {
    def js = readLocalAsset(assetJsFile())
    if (!js) return renderMissingAsset("application/javascript", "document.body.innerHTML='<p>Upload mdt-app.js to File Manager</p>';")
    renderVersionedAsset("application/javascript", js)
}

def renderJsCore() {
    def js = readLocalAsset(assetJsCoreFile())
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload mdt-app-core.js to File Manager');")
    renderVersionedAsset("application/javascript", js)
}

def renderJsPost() {
    def js = readLocalAsset(assetJsPostFile())
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload mdt-app-post.js to File Manager');")
    renderVersionedAsset("application/javascript", js)
}

def renderJsPost2() {
    def js = readLocalAsset(assetJsPost2File())
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload mdt-app-post2.js to File Manager');")
    renderVersionedAsset("application/javascript", js)
}

def renderJsPost3() {
    def js = readLocalAsset(assetJsPost3File())
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload mdt-app-post3.js to File Manager');")
    renderVersionedAsset("application/javascript", js)
}

def renderJsTablet() {
    def js = readLocalAsset(assetJsTabletFile())
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload mdt-tablet.js to File Manager');")
    renderVersionedAsset("application/javascript", js)
}

// The page asks for this file at the first tap that opens a history, never while it loads.
def renderJsHistory() {
    def js = readLocalAsset(assetJsHistoryFile())
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload mdt-history.js to File Manager');")
    renderVersionedAsset("application/javascript", js)
}

def renderJsAnnounce() { return renderLateAsset(assetJsAnnounceFile()) }
def renderJsNow() { return renderLateAsset(assetJsNowFile()) }
def renderJsMp3a() { return renderLateAsset(assetJsMp3File(1)) }
def renderJsMp3b() { return renderLateAsset(assetJsMp3File(2)) }

def renderLateAsset(String file) {
    def js = readLocalAsset(file)
    if (!js) return renderMissingAsset("application/javascript", "console.warn('Upload ${file} to File Manager');".toString())
    renderVersionedAsset("application/javascript", js)
}

def renderCssTablet() {
    def css = readLocalAsset(assetCssTabletFile())
    if (!css) return renderMissingAsset("text/css", "/* upload mdt-tablet.css to File Manager */")
    renderVersionedAsset("text/css", css)
}

def renderJsHoliday() {
    if (!holidayFilePresent()) {
        renderNoStore("application/javascript", "globalThis.mldHolidayMissing=true;", 200)
        return
    }
    def js = readLocalAsset(assetJsHolidayFile())
    if (!js) {
        renderNoStore("application/javascript", "globalThis.mldHolidayMissing=true;", 200)
        return
    }
    renderVersionedAsset("application/javascript", js)
}

def renderJsSynagogue() {
    if (!synagogueFilePresent()) {
        renderNoStore("application/javascript", "globalThis.mldSynagogueMissing=true;", 200)
        return
    }
    def js = readLocalAsset(assetJsSynagogueFile())
    if (!js) {
        renderNoStore("application/javascript", "globalThis.mldSynagogueMissing=true;", 200)
        return
    }
    renderVersionedAsset("application/javascript", js)
}

def renderManifest() {
    // Keep the manifest small, but do not proxy PNG bytes through Hubitat Cloud:
    // Hubitat's text-oriented render path corrupts binary image responses. Published
    // release assets are public, valid PNGs that Chrome's WebAPK service can fetch.
    def token = params?.access_token
    def q = token ? "?access_token=${token}" : ""
    def out = new StringBuilder()
    def pwaName = (dashboardName?.trim()) ?: "mDash Tablet"
    out << '{"name":' << jsonStr(pwaName) << ',"short_name":' << jsonStr(pwaName)
    out << ',"id":"/mDashTablet"'
    out << ',"start_url":"./dashboard' << q << '"'
    out << ',"scope":"./"'
    out << ',"display":"fullscreen","display_override":["fullscreen","standalone"]'
    out << ',"background_color":"#0b0d12"'
    out << ',"theme_color":"#0b0d12"'
    out << ',"icons":['
    // Separate any + maskable entries: Chrome installability requires purpose "any",
    // and Android launchers prefer an explicit maskable icon.
    def icons = []
    // 1024: Pixel / hi-DPI splash upscales 512; public PNG only (not a hub File Manager asset).
    // Version lives in the FILENAME (not "?v="): raw.githubusercontent.com ignores query
    // strings for cache-key purposes, so a query-only bump never busts its edge cache (0.3.86).
    for (def size : ["192", "512", "1024"]) {
        def src = "https://raw.githubusercontent.com/evdev/mdash-tablet/main/dist/upload/mdt-icon-${size}-0.8.0.png"
        def sizes = "${size}x${size}"
        icons << '{"src":' + jsonStr(src) + ',"sizes":"' + sizes + '","type":"image/png","purpose":"any"}'
        icons << '{"src":' + jsonStr(src) + ',"sizes":"' + sizes + '","type":"image/png","purpose":"maskable"}'
    }
    out << icons.join(',')
    out << ']}'
    renderNoStore("application/manifest+json", out.toString(), 200)
}

def renderSw() {
    def js = readLocalAsset(assetSwFile())
    if (!js) { js = "self.addEventListener('fetch',e=>e.respondWith(fetch(e.request)));" }
    def headers = noStoreHeaders()
    headers["Service-Worker-Allowed"] = "/"
    render contentType: "application/javascript", data: js, status: 200, headers: headers
}

def renderIcon192() {
    return renderPngFromBase64Asset(assetIcon192File(), "Upload mdt-icon-192.b64 to File Manager")
}

def renderIcon512() {
    return renderPngFromBase64Asset(assetIcon512File(), "Upload mdt-icon-512.b64 to File Manager")
}

// Echoes a one-time nonce so cloud clients can prove this app answered, not a cache or another LAN host.
def renderLanProbe() {
    def nonce = params?.mld_lan_probe?.toString()
    if (!nonce || !(nonce ==~ /[0-9a-fA-F-]{36}/)) {
        return render(contentType: "text/plain", data: "invalid probe", status: 400)
    }
    return render(
        contentType: "text/plain",
        data: nonce,
        status: 200,
        headers: [
            "Access-Control-Allow-Origin": "https://cloud.hubitat.com",
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
            "Vary": "Origin"
        ]
    )
}

// ---------------------------------------------------------------------------
// /data - slim JSON
// ---------------------------------------------------------------------------
def renderData() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    beginDashboardPoll()
    long pollStartedAt = now()
    try {
    def out = new StringBuilder()
    out << "{\"config\":{"
    out << "\"pollIntervalMs\":" << (pollSec ? (pollSec.toInteger() * 1000) : 5000)
    out << ",\"useWebSocket\":" << (enableWs == null ? true : enableWs)
    out << ",\"dashboardName\":" << jsonStr((dashboardName?.trim()) ?: "mDash Tablet")
    out << ",\"defaultTab\":" << jsonStr(normalizedDefaultTab())
    out << ",\"localUrl\":" << jsonStr(dashboardUrl(true))
    out << ",\"cloudUrl\":" << jsonStr(dashboardUrl(false))
    out << roomOrderJsonFragment()
    out << roomCardsJsonFragment()
    out << navOrderJsonFragment()
    out << cameraOrderJsonFragment()
    out << thermostatOrderJsonFragment()
    out << favoritesJsonFragment()
    out << lightControlConfigJsonFragment()
    out << saverJsonFragment()
    out << "},\"rooms\":["
    def roomsList = app.getRooms() ?: []
    boolean first = true
    for (r in roomsList) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << r.id << ",\"name\":" << jsonStr(r.name) << "}"
    }
    out << "],\"devices\":["
    first = true
    if (lights) {
        for (d in lights) {
            if (!first) out << ","; first = false
            def isDim = pollHasCapability(d, "SwitchLevel")
            def rid = pollRoomId(d, roomsList)
            def hasCt = pollHasCapability(d, "ColorTemperature")
            def hasRgb = pollHasCapability(d, "ColorControl")
            def sw = safeCurrent(d, "switch")
            def lvl = isDim ? safeCurrent(d, "level") : null
            def kelvin = hasCt ? safeCurrent(d, "colorTemperature") : null
            def hue = hasRgb ? safeCurrent(d, "hue") : null
            def sat = hasRgb ? safeCurrent(d, "saturation") : null
            def cmode = (hasCt && hasRgb) ? safeCurrent(d, "colorMode") : null
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"d\":" << (isDim ? 1 : 0)
            out << ",\"ct\":" << (hasCt ? 1 : 0)
            out << ",\"rgb\":" << (hasRgb ? 1 : 0)
            out << ",\"s\":" << (sw == "on" ? 1 : 0)
            out << ",\"l\":" << (lvl == null ? "null" : lvl.toString())
            out << ",\"k\":" << (kelvin == null ? "null" : kelvin.toString())
            out << ",\"h\":" << (hue == null ? "null" : hue.toString())
            out << ",\"sat\":" << (sat == null ? "null" : sat.toString())
            out << ",\"cm\":" << jsonStr(cmode)
            out << pollFlagJson(d)
            out << "}"
        }
    }
    out << "],\"outlets\":["
    first = true
    if (outletSwitches) {
        for (d in outletSwitches) {
            if (!first) out << ","; first = false
            appendOnOffDeviceJson(out, d, roomsList)
        }
    }
    out << "],\"thermostats\":["
    first = true
    def thermoList = allThermostats()
    if (thermoList) {
        for (d in thermoList) {
            if (!first) out << ","; first = false
            def rid = pollRoomId(d, roomsList)
            def tmode = safeCurrent(d, "thermostatMode")
            def ostate = safeCurrent(d, "thermostatOperatingState")
            def hsp = safeCurrent(d, "heatingSetpoint")
            def csp = safeCurrent(d, "coolingSetpoint")
            def temp = safeCurrent(d, "temperature")
            def tempUnit = pollCurrentState(d, "temperature")?.unit?.toString() ?: "F"
            def hasFanMode = pollHasCapability(d, "ThermostatFanMode") || deviceHasAttribute(d, "thermostatFanMode")
            def fmode = hasFanMode ? safeCurrent(d, "thermostatFanMode") : null
            def hasFanSpeed = deviceHasAttribute(d, "fanSpeed") || deviceHasCommand(d, "setFanSpeed") || deviceHasAttribute(d, "fanSpeedLevels")
            def fspeed = hasFanSpeed ? safeCurrent(d, "fanSpeed") : null
            def supModes = safeCurrent(d, "supportedThermostatModes")
            def supFanModes = null
            if (hasFanMode) {
                supFanModes = safeCurrent(d, "supportedThermostatFanModes") ?: safeCurrent(d, "supportedFanModes")
            }
            def fsLevels = hasFanSpeed ? safeCurrent(d, "fanSpeedLevels") : null
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"tm\":" << jsonStr(tmode)
            out << ",\"os\":" << jsonStr(ostate)
            out << ",\"hsp\":" << numOrNull(hsp)
            out << ",\"csp\":" << numOrNull(csp)
            out << ",\"temp\":" << numOrNull(temp)
            out << ",\"u\":" << jsonStr(tempUnit)
            out << ",\"hasFm\":" << (hasFanMode ? 1 : 0)
            out << ",\"fm\":" << jsonStr(fmode)
            out << ",\"hasFs\":" << (hasFanSpeed ? 1 : 0)
            out << ",\"fs\":" << jsonStr(fspeed)
            out << ",\"supM\":" << jsonListAttr(supModes)
            out << ",\"supFM\":" << jsonListAttr(supFanModes)
            out << ",\"fsLev\":" << jsonListAttr(fsLevels)
            appendTstatComfortJson(out, d)
            out << pollFlagJson(d)
            out << "}"
        }
    }
    out << "],\"tempSensors\":["
    first = true
    def thermoIds = thermoList ? thermoList.collect { it.id } : []
    if (tempSensors) {
        for (d in tempSensors) {
            if (thermoIds.contains(d.id)) continue
            if (!first) out << ","; first = false
            def rid = pollRoomId(d, roomsList)
            def temp = safeCurrent(d, "temperature")
            def tempUnit = pollCurrentState(d, "temperature")?.unit?.toString() ?: "F"
            def bat = safeCurrent(d, "battery")
            def extras = sensorExtraAttrs(d, "temperature", sensorExMaxForType("temp"), "temp")
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"temp\":" << numOrNull(temp)
            out << ",\"u\":" << jsonStr(tempUnit)
            out << ",\"bat\":" << numOrNull(bat)
            appendExJsonArray(out, extras)
            out << "}"
        }
    }
    out << "],\"sensors\":["
    first = true
    try {
        def sensorDevs = allSensorDevices()
        if (sensorDevs) {
            for (entry in sensorDevs) {
                def d = entry.device
                try {
                    def chunk = new StringBuilder()
                    appendSensorJson(chunk, d, entry, roomsList)
                    if (!first) out << ","
                    first = false
                    out << chunk
                } catch (e) {
                    log.warn "mDash Tablet: skip sensor ${d?.id}: ${e.message ?: e}"
                }
            }
        }
    } catch (e) {
        log.warn "mDash Tablet: sensors list failed: ${e.message ?: e}"
    }
    out << "],\"music\":["
    first = true
    def audioDevs = allAudioDevices()
    if (audioDevs) {
        for (d in audioDevs) {
            if (!first) out << ","; first = false
            appendAudioDeviceJson(out, d, roomsList)
        }
    }
    out << "],\"cameras\":["
    first = true
    def cameraDevs = orderedCamerasList()
    def rtspIds = rtspCameraIdSet()
    if (cameraDevs) {
        for (d in cameraDevs) {
            def key = d.id.toString()
            def urls = rtspIds.contains(key) ? cameraRtspStreamUrls(d) : cameraStreamUrls(d)
            if (urls == null || !urls.u) continue
            if (!first) out << ","; first = false
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"u\":" << jsonStr(urls.u)
            if (urls.uh) out << ",\"uh\":" << jsonStr(urls.uh)
            def streamType = urls.t ? urls.t : "webrtc"
            out << ",\"t\":" << jsonStr(streamType)
            out << "}"
        }
    }
    out << "],\"locks\":["
    first = true
    if (locks) {
        for (d in locks) {
            if (!first) out << ","; first = false
            def rid = pollRoomId(d, roomsList)
            def lockSt = safeCurrent(d, "lock")
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"lk\":" << (lockSt == "locked" ? 1 : 0)
            out << ",\"st\":" << jsonStr(lockSt)
            out << pollFlagJson(d)
            out << "}"
        }
    }
    out << "],\"garageDoors\":["
    first = true
    if (garageDoors) {
        for (d in garageDoors) {
            if (!first) out << ","; first = false
            def rid = pollRoomId(d, roomsList)
            def doorSt = safeCurrent(d, "door")
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"st\":" << jsonStr(doorSt)
            out << pollFlagJson(d)
            out << "}"
        }
    }
    out << "],\"windowShades\":["
    first = true
    for (d in allWindowShades()) {
        if (!first) out << ","; first = false
        def rid = pollRoomId(d, roomsList)
        def shadeSt = shadeStatus(d)
        def shadePos = shadePosition(d)
        out << "{\"i\":" << d.id
        out << ",\"n\":" << jsonStr(pollDisplayName(d))
        out << ",\"r\":" << (rid == null ? "null" : rid.toString())
        out << ",\"st\":" << jsonStr(shadeSt)
        out << ",\"pos\":" << numOrNull(shadePos)
        out << ",\"hasPos\":" << (shadeSupportsPosition(d) ? 1 : 0)
        out << ",\"hasStop\":" << (shadeSupportsStop(d) ? 1 : 0)
        out << pollFlagJson(d)
        out << "}"
    }
    out << "],\"ceilingFans\":["
    first = true
    if (ceilingFans) {
        for (d in ceilingFans) {
            if (!first) out << ","; first = false
            def rid = pollRoomId(d, roomsList)
            def speed = safeCurrent(d, "speed")
            def sw = safeCurrent(d, "switch")
            def hasSw = pollHasCapability(d, "Switch") || deviceHasCommand(d, "on") || deviceHasCommand(d, "off")
            def on = false
            if (sw != null) on = (sw == "on")
            else if (speed != null) on = (speed.toString().toLowerCase() != "off")
            def supSpeeds = safeCurrent(d, "supportedFanSpeeds")
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"s\":" << (on ? 1 : 0)
            out << ",\"sp\":" << jsonStr(speed)
            out << ",\"supSp\":" << jsonListAttr(supSpeeds)
            out << ",\"hasSw\":" << (hasSw ? 1 : 0)
            out << pollFlagJson(d)
            out << "}"
        }
    }
    out << "],\"valves\":["
    first = true
    if (valves) {
        for (d in valves) {
            if (!first) out << ","; first = false
            def rid = pollRoomId(d, roomsList)
            def valveSt = safeCurrent(d, "valve")
            out << "{\"i\":" << d.id
            out << ",\"n\":" << jsonStr(pollDisplayName(d))
            out << ",\"r\":" << (rid == null ? "null" : rid.toString())
            out << ",\"st\":" << jsonStr(valveSt)
            out << pollFlagJson(d)
            out << "}"
        }
    }
    out << "],\"hubModes\":["
    def hubModesList = []
    try { hubModesList = location.modes ?: [] } catch (e) {}
    first = true
    for (m in hubModesList) {
        if (!first) out << ","; first = false
        out << jsonStr(m?.toString())
    }
    def hubModeCurrent = ""
    try { hubModeCurrent = location.mode?.toString() ?: "" } catch (e) {}
    out << "],\"currentHubMode\":" << jsonStr(hubModeCurrent)
    def hsmStatusVal = readHsmStatus()
    def hsmAlertVal = readHsmAlert()
    def hsmAlertDescVal = readHsmAlertDesc()
    out << ",\"hsmStatus\":" << jsonStr(hsmStatusVal)
    out << ",\"hsmAlert\":" << jsonStr(hsmAlertVal)
    out << ",\"hsmAlertDesc\":" << jsonStr(hsmAlertDescVal)
    out << ",\"hsmEnabled\":" << (hsmEnabled == true ? "true" : "false")
    out << ",\"hsmPinRequired\":" << (hsmEnabled == true && hsmPinEnabled == true && hsmPin?.toString()?.trim() ? "true" : "false")
    out << ",\"thermostatsPopupEnabled\":" << (thermostatsPopupEnabled == null ? "true" : (thermostatsPopupEnabled == true ? "true" : "false"))
    out << ",\"hiddenTabs\":[" << hiddenTabs().collect { jsonStr(it) }.join(",") << "]"
    out << ",\"outletsSeparateTab\":" << (outletsSeparateTab == true ? "true" : "false")
    out << ",\"hubModePopupEnabled\":" << (hubModePopupEnabled == null ? "true" : (hubModePopupEnabled == true ? "true" : "false"))
    out << ",\"scenesPopupEnabled\":" << (scenesPopupEnabled == null ? "true" : (scenesPopupEnabled == true ? "true" : "false"))
    out << ",\"roomClimateEnabled\":" << (roomClimateEnabled == null ? "true" : (roomClimateEnabled == true ? "true" : "false"))
    out << ",\"calendars\":" << calendarList().size()
    out << ",\"announceReady\":" << (announceOn() ? "true" : "false")
    out << ",\"schedulerEnabled\":" << (schedulerIsEnabled() ? "true" : "false")
    out << ",\"holidaysAvailable\":" << (holidaysAvailable() ? "true" : "false")
    out << ",\"synagogueAvailable\":" << (synagogueAvailable() ? "true" : "false")
    out << ",\"schedUse24Hour\":" << (schedulerUse24Hour == true ? "true" : "false")
    out << ",\"hubTimeZone\":" << jsonStr(hubTimeZoneId())
    def offsetMin = hubOffsetMin()
    out << ",\"hubOffsetMin\":" << (offsetMin == null ? "null" : offsetMin.toString())
    out << ",\"hubNow\":" << now().toString()
    out << ",\"triggersEnabled\":" << (triggersIsEnabled() ? "true" : "false")
    out << ",\"alertsArmed\":" << (readAlertsArmed() ? "true" : "false")
    out << ",\"alertsArmSwitchId\":" << (alertsArmSwitch?.id != null ? alertsArmSwitch.id.toString() : "null")
    out << ",\"triggerSourceIds\":" << triggerSourceIdsJsonArray()
    out << ",\"unlockPinEnabled\":" << (unlockPinEnabled == true ? "true" : "false")
    out << ",\"unlockPinRequired\":" << (unlockPinEnabled == true && unlockPin?.toString()?.trim() ? "true" : "false")
    out << ",\"dashboardPasswordRequired\":" << (dashboardPasswordRequired() ? "true" : "false")
    out << ",\"scenes\":["
    def sceneEntries = []
    try {
        def scenesMap = location.scenes ?: [:]
        scenesMap.each { sid, sname ->
            sceneEntries << [id: sid, name: sname?.toString() ?: ""]
        }
        sceneEntries.sort { a, b -> a.name <=> b.name }
    } catch (e) {}
    first = true
    for (sc in sceneEntries) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << sc.id << ",\"n\":" << jsonStr(sc.name) << "}"
    }
    out << "]"
    out << snapshotsJsonFragment()
    out << lightJobJsonFragment()
    out << jfnJsonFragment()
    out << sunTimesJsonFragment()
    out << notificationsJsonFragment()
    out << htmlTilesJsonFragment()
    // Cloud MQTT ~128 KB limit: schedules can make /data fail entirely. Client loads via GET /schedules.
    if (request?.requestSource == "cloud") {
        out << ',"schedules":null'
    } else {
        out << schedulesJsonFragment()
    }
    if (authRenewed) {
        out << ",\"dashSession\":" << jsonStr(authRenewed.session)
        out << ",\"dashSessionExpiresAt\":" << authRenewed.expiresAt
    }
    out << "}"
    return renderJsonNoStore(out.toString(), 200)
    } finally {
        endDashboardPoll()
        noteSlowDashboardPoll(pollStartedAt)
    }
}

def dashboardAppId() {
    try {
        def id = app?.id
        if (id != null && id.toString()) return id.toString()
    } catch (e) {}
    return "0"
}

def clearDashboardPollMemos() {
    try { if (DEVICE_FACT_CACHE != null) DEVICE_FACT_CACHE.clear() } catch (e) {}
    try { if (SCHEDULES_FRAGMENT_CACHE != null) SCHEDULES_FRAGMENT_CACHE.remove(dashboardAppId()) } catch (e) {}
}

def ensureDashboardPollCaches() {
    if (SUN_MS_CACHE == null) SUN_MS_CACHE = new java.util.concurrent.ConcurrentHashMap()
    if (SCHEDULES_FRAGMENT_CACHE == null) SCHEDULES_FRAGMENT_CACHE = new java.util.concurrent.ConcurrentHashMap()
    if (DEVICE_FACT_CACHE == null) DEVICE_FACT_CACHE = new java.util.concurrent.ConcurrentHashMap()
    if (HTML_SANITIZED == null) HTML_SANITIZED = new java.util.concurrent.ConcurrentHashMap()
    if (POLL_FLAGS == null) POLL_FLAGS = new java.util.concurrent.ConcurrentHashMap()
    if (POLL_STATE_BOXES == null) POLL_STATE_BOXES = new java.util.concurrent.ConcurrentHashMap()
    if (POLL_ROOM_MAPS == null) POLL_ROOM_MAPS = new java.util.concurrent.ConcurrentHashMap()
}

def pollSlotId() {
    return dashboardAppId()
}

def pollFactsOn() {
    try {
        ensureDashboardPollCaches()
        return POLL_FLAGS.get(pollSlotId()) == Boolean.TRUE
    } catch (e) { return false }
}

def beginDashboardPoll() {
    ensureDashboardPollCaches()
    def id = pollSlotId()
    POLL_FLAGS.put(id, Boolean.TRUE)
    POLL_STATE_BOXES.put(id, new java.util.concurrent.ConcurrentHashMap())
    POLL_ROOM_MAPS.remove(id)
}

def endDashboardPoll() {
    def id = pollSlotId()
    try { if (POLL_FLAGS != null) POLL_FLAGS.remove(id) } catch (e) {}
    try { if (POLL_STATE_BOXES != null) POLL_STATE_BOXES.remove(id) } catch (e) {}
    try { if (POLL_ROOM_MAPS != null) POLL_ROOM_MAPS.remove(id) } catch (e) {}
}

// Hubitat runs one call at a time in this app, so a slow dashboard refresh makes every
// schedule behind it start late. Say so in the log, at most once every five minutes.
// The timestamp lives in a static map, so this never writes app state.
def noteSlowDashboardPoll(long startedAt) {
    try {
        long took = now() - startedAt
        if (took < 1500L) return
        ensureDashboardPollCaches()
        def key = "slow:${pollSlotId()}"
        def prev = POLL_FLAGS.get(key)
        long last = (prev instanceof Long) ? (prev as long) : 0L
        if (now() - last < 300000L) return
        POLL_FLAGS.put(key, now())
        log.warn "mDash Tablet: a dashboard refresh kept the app busy for ${took} ms. Schedules due in that time start late."
    } catch (e) {}
}

// A schedule that starts well after its planned time usually waited behind another call.
def scheduleNoteLateStart(id, s) {
    try {
        if (s?.nextFire == null) return
        long late = now() - (s.nextFire as long)
        if (late >= 5000L && late <= 900000L) {
            log.warn "mDash Tablet: schedule ${scheduleLogName(id, s)} started ${Math.round(late / 1000.0d)} s after its time"
        }
    } catch (e) {}
}

def pollDeviceKey(d) {
    try {
        def id = d?.id?.toString()
        if (id) return id
    } catch (e) {}
    try { return "obj:" + d.hashCode() } catch (e) { return "obj:0" }
}

// One currentStates read for this refresh. Missing names fall back to currentState.
def pollStateBox(d) {
    ensureDashboardPollCaches()
    def boxes = POLL_STATE_BOXES.get(pollSlotId())
    if (!(boxes instanceof Map)) boxes = new java.util.concurrent.ConcurrentHashMap()
    def key = pollDeviceKey(d)
    def hit = boxes.get(key)
    if (hit instanceof Map) return hit
    def byName = [:]
    def list = []
    try {
        def states = d?.currentStates
        if (states) {
            for (st in states) {
                def nm = st?.name?.toString()
                if (!nm) continue
                list << st
                if (!byName.containsKey(nm)) byName[nm] = st
                def low = nm.toLowerCase()
                if (!byName.containsKey(low)) byName[low] = st
            }
        }
    } catch (e) {}
    def box = [byName: byName, list: list]
    boxes.put(key, box)
    POLL_STATE_BOXES.put(pollSlotId(), boxes)
    return box
}

def deviceCurrentStates(d) {
    if (pollFactsOn() && d != null) return pollStateBox(d).list ?: []
    try { return d?.currentStates ?: [] } catch (e) { return [] }
}

def pollCurrentState(d, String attrName) {
    if (d == null || !attrName) return null
    if (pollFactsOn()) {
        def byName = pollStateBox(d).byName
        if (byName instanceof Map) {
            if (byName.containsKey(attrName)) return byName[attrName]
            def lower = attrName.toLowerCase()
            if (lower != attrName && byName.containsKey(lower)) return byName[lower]
        }
    }
    try { return d.currentState(attrName) } catch (e) { return null }
}

def safeCurrent(d, attrName) {
    try {
        return pollCurrentState(d, attrName?.toString())?.value
    } catch (e) { return null }
}

def deviceFactSlot(d) {
    if (!pollFactsOn() || d == null) return null
    long at = 0L
    try { at = now() as long } catch (e) { at = 0L }
    if (at <= 0L) return null
    def key = pollDeviceKey(d)
    def hit = DEVICE_FACT_CACHE.get(key)
    if (hit instanceof Map) {
        long stamp = 0L
        try { stamp = hit.at as long } catch (e) { stamp = 0L }
        long age = at - stamp
        if (age >= 0L && age < DEVICE_FACT_CACHE_TTL) return hit
    }
    def slot = [at: at]
    DEVICE_FACT_CACHE.put(key, slot)
    return slot
}

def deviceFact(d, String key, Closure compute) {
    def slot = deviceFactSlot(d)
    if (!(slot instanceof Map)) return compute()
    if (slot.containsKey(key)) return slot[key]
    def value = compute()
    slot[key] = value
    return value
}

def pollHasCapability(d, String cap) {
    if (d == null || !cap) return false
    if (!pollFactsOn()) {
        try { return d.hasCapability(cap) == true } catch (e) { return false }
    }
    return deviceFact(d, "cap:" + cap) {
        try { return d.hasCapability(cap) == true } catch (e) { return false }
    } == true
}

def deviceHasCommand(d, String cmd) {
    if (d == null || !cmd) return false
    if (!pollFactsOn()) {
        try { return d.hasCommand(cmd) == true } catch (e) { return false }
    }
    return deviceFact(d, "cmd:" + cmd) {
        try { return d.hasCommand(cmd) == true } catch (e) { return false }
    } == true
}

def deviceHasAttribute(d, String attr) {
    if (d == null || !attr) return false
    if (!pollFactsOn()) {
        try { return d.hasAttribute(attr) == true } catch (e) { return false }
    }
    return deviceFact(d, "attr:" + attr) {
        try { return d.hasAttribute(attr) == true } catch (e) { return false }
    } == true
}

// WiFi drivers that drop their own live socket. A command confirm asks these to Refresh.
def deviceNeedsCommandPoll(d) {
    def tn = ""
    try { tn = (d?.typeName ?: "").toString().toLowerCase() } catch (e) { tn = "" }
    if (!tn) return false
    if (tn.contains("blu") || tn.contains("bthome")) return false
    return tn.contains("shelly") || tn.contains("tasmota") || tn.contains("esphome")
}

def pollFlagJson(d) {
    return deviceNeedsCommandPoll(d) ? ",\"poll\":1" : ""
}

def pollDisplayName(d) {
    if (d == null) return null
    if (!pollFactsOn()) {
        try { return d.displayName } catch (e) { return null }
    }
    return deviceFact(d, "name") {
        try { return d.displayName } catch (e) { return null }
    }
}

def pollRoomName(d) {
    if (d == null) return null
    if (!pollFactsOn()) {
        try { return d.getRoomName() } catch (e) { return null }
    }
    return deviceFact(d, "room") {
        try { return d.getRoomName() } catch (e) { return null }
    }
}

def roomIdsByName(roomsList) {
    def map = [:]
    for (r in (roomsList ?: [])) {
        if (r?.name == null) continue
        if (!map.containsKey(r.name)) map[r.name] = r.id
        def text = r.name.toString()
        if (!map.containsKey(text)) map[text] = r.id
    }
    return map
}

def pollRoomId(d, roomsList) {
    if (pollFactsOn()) {
        ensureDashboardPollCaches()
        def roomKey = pollSlotId()
        def roomIds = POLL_ROOM_MAPS.get(roomKey)
        if (!(roomIds instanceof Map)) {
            roomIds = roomIdsByName(roomsList)
            POLL_ROOM_MAPS.put(roomKey, roomIds)
        }
        def name = pollRoomName(d)
        if (name == null) return null
        if (roomIds.containsKey(name)) return roomIds[name]
        def text = name.toString()
        if (text != name && roomIds.containsKey(text)) return roomIds[text]
        return null
    }
    def roomName = null
    try { roomName = d?.getRoomName() } catch (e) { roomName = null }
    if (!roomName) return null
    def rm = roomsList?.find { it.name == roomName }
    return rm ? rm.id : null
}

def appendOnOffDeviceJson(out, d, roomsList) {
    def rid = pollRoomId(d, roomsList)
    def sw = safeCurrent(d, "switch")
    out << "{\"i\":" << d.id
    out << ",\"n\":" << jsonStr(pollDisplayName(d))
    out << ",\"r\":" << (rid == null ? "null" : rid.toString())
    out << ",\"s\":" << (sw == "on" ? 1 : 0)
    out << pollFlagJson(d)
    out << "}"
}

def numOrNull(v) {
    if (v == null) return "null"
    try {
        def n = new BigDecimal(v.toString())
        return n.toString()
    } catch (e) { return "null" }
}

def isNumberLike(v) {
    if (v == null) return false
    try {
        new BigDecimal(v.toString())
        return true
    } catch (e) { return false }
}

// First meaningful (non-skip, non-empty) attribute value for generic sensors.
def firstMeaningfulAttr(d, skipAttr) {
    def states = deviceCurrentStates(d)
    if (states == null) return null
    try {
        for (st in states) {
            def nm = st?.name?.toString()?.toLowerCase()
            if (!nm) continue
            if (nm == skipAttr) continue
            if (sensorSkipAttrs().contains(nm)) continue
            def v = st?.value
            if (v == null) continue
            def s = v.toString()
            if (s.isEmpty()) continue
            return [name: nm, value: s]
        }
    } catch (e) {}
    return null
}

// Alternate Hubitat attribute names per sensor type (tried after the picker's primary attr).
def sensorAttrCandidates() {
    return [
        smoke: ["smoke", "carbonMonoxide"],
        leak: ["water"],
        contact: ["contact"],
        motion: ["motion", "motionStatus"],
        shock: ["acceleration", "shock", "vibration", "moving"],
        presence: ["presence"],
        humidity: ["humidity", "relativeHumidity"],
        illuminance: ["illuminance"]
    ]
}

def normalizeSensorValue(t, attrName, raw) {
    if (raw == null) return null
    def s = raw.toString().trim()
    if (s.isEmpty()) return null
    def lower = s.toLowerCase()
    switch (t) {
        case "motion":
            if (lower == "on" || lower == "true") return "active"
            if (lower == "off" || lower == "false") return "inactive"
            return lower
        case "shock":
            if (lower == "on" || lower == "true" || lower == "active") return "active"
            if (lower == "off" || lower == "false" || lower == "inactive") return "inactive"
            if (isNumberLike(raw)) {
                def n = raw.toDouble()
                if (n >= 1.5d) return "active"
                return "inactive"
            }
            return lower
        case "contact":
            if (lower == "on" || lower == "true") return "open"
            if (lower == "off" || lower == "false") return "closed"
            return lower
        case "leak":
            if (lower == "true" || lower == "wet") return "wet"
            if (lower == "false" || lower == "dry") return "dry"
            return lower
        case "presence":
            if (lower == "home" || lower == "true") return "present"
            if (lower == "away" || lower == "false" || lower == "not home" || lower == "not present") return "not present"
            return lower
        case "smoke":
            if (lower == "tested" || lower == "monitored") return "clear"
            if (attrName == "carbonMonoxide" && (lower == "detected" || lower == "co")) return "detected"
            return lower
        default:
            return s
    }
}

def resolveSensorReading(d, entry) {
    def t = entry.type
    def alerts = entry.alerts as Set
    def primaryAttr = entry.attr
    def rawVal = null
    def candidates = entry.attr ? [entry.attr] : []
    def extra = sensorAttrCandidates()[t]
    if (extra) {
        for (a in extra) {
            if (!candidates.contains(a)) candidates << a
        }
    }
    for (attr in candidates) {
        def raw = safeCurrent(d, attr)
        if (raw == null) continue
        def norm = normalizeSensorValue(t, attr, raw)
        if (norm == null) continue
        rawVal = norm
        primaryAttr = attr
        if (t == "smoke" && attr == "carbonMonoxide") {
            alerts = ["detected"] as Set
        }
        break
    }
    if (rawVal == null) {
        t = "generic"
        def fm = firstMeaningfulAttr(d, null)
        if (fm != null) {
            rawVal = fm.value
            primaryAttr = fm.name
        }
        alerts = [] as Set
    }
    def aFlag = 0
    if (rawVal != null && alerts && alerts.contains(rawVal.toString().toLowerCase())) aFlag = 1
    return [t: t, attr: primaryAttr, v: rawVal, a: aFlag]
}

def appendSensorJson(out, d, entry, roomsList) {
    def reading = resolveSensorReading(d, entry)
    def t = reading.t
    def primaryAttr = reading.attr
    def rawVal = reading.v
    def aFlag = reading.a
    def rid = sensorRoomId(d, roomsList)
    out << "{\"i\":" << d.id
    out << ",\"n\":" << jsonStr(pollDisplayName(d))
    out << ",\"r\":" << (rid == null ? "null" : rid.toString())
    out << ",\"t\":" << jsonStr(t)
    if (rawVal != null && isNumberLike(rawVal)) {
        out << ",\"v\":" << numOrNull(rawVal)
    } else {
        out << ",\"v\":" << jsonStr(rawVal)
    }
    out << ",\"a\":" << aFlag
    def leMs = resolveSensorLastEventMs(d, t)
    if (leMs != null) out << ",\"le\":" << leMs
    def extras = sensorExtraAttrs(d, primaryAttr, sensorExMaxForType(t), t)
    appendExJsonArray(out, extras)
    out << "}"
}

def resolvedDashboardName() {
    return (dashboardName?.trim()) ?: "mDash Tablet"
}

// Tabs of the side menu that are turned off. A setting nobody touched yet is on.
def hiddenTabs() {
    def tabs = [lights: lightsTabEnabled, thermostats: thermostatsPopupEnabled, blinds: blindsTabEnabled,
        fans: fansTabEnabled, locks: locksTabEnabled, sensors: sensorsTabEnabled, calendar: calendarTabEnabled]
    return tabs.findAll { it.value == false }.collect { it.key }
}

// "lights" means only the room list, as it did before Lights was a tab of its own.
def normalizedDefaultTab() {
    def allowed = [
        "lights", "lightsTab", "favorites", "sensors", "thermostats", "music",
        "cameras", "blinds", "fans", "outlets", "calendar", "scheduling", "synagogue"
    ] as Set
    def v = defaultTab?.toString()?.trim()
    return (v && allowed.contains(v)) ? v : "lights"
}

def htmlEsc(s) {
    if (s == null) return ""
    return s.toString()
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")
}

// Companion-app callout styles (mDash palette; Hubitat paragraph HTML only).
def mldCalloutColors(type) {
    switch ((type ?: "info").toString()) {
        case "success":
            return [border: "#3dba6a", bg: "rgba(61,186,106,0.10)", title: "#1f7a45"]
        case "warning":
            return [border: "#d97706", bg: "rgba(217,119,6,0.10)", title: "#9a5b04"]
        case "danger":
            return [border: "#ff5c7a", bg: "rgba(255,92,122,0.10)", title: "#b8324a"]
        case "warm":
            return [border: "#ffb86b", bg: "rgba(255,184,107,0.12)", title: "#b36b1a"]
        case "tip":
            return [border: "#9aa4b8", bg: "rgba(154,164,184,0.12)", title: "#475569"]
        default: // info
            return [border: "#5b8cff", bg: "rgba(91,140,255,0.10)", title: "#3b6bff"]
    }
}

def mldCallout(type, title, bodyHtml) {
    def c = mldCalloutColors(type)
    def t = ""
    if (title) {
        t = "<div style='font-weight:700;margin-bottom:4px;color:${c.title}'>${htmlEsc(title)}</div>"
    }
    return "<div style='border-radius:10px;padding:12px 14px;margin:8px 0;line-height:1.45;" +
        "border-left:4px solid ${c.border};background:${c.bg}'>${t}<div>${bodyHtml ?: ''}</div></div>"
}

def mldTipCallout(bodyHtml) {
    return mldCallout("tip", null, bodyHtml)
}

def mldStepList(steps) {
    def list = (steps instanceof Collection) ? (steps as List) : []
    if (!list) return ""
    def items = []
    for (int i = 0; i < list.size(); i++) {
        items << "<li style='margin:0 0 8px 0'><b>Step ${i + 1}.</b> ${list[i]}</li>"
    }
    return mldCallout("info", "Get started in three steps",
        "<ol style='margin:0;padding-left:18px'>${items.join('')}</ol>")
}

def mldLinkCard(label, subtitle, url, type) {
    def c = mldCalloutColors(type)
    def safeUrl = htmlEsc(url)
    return "<div style='border-radius:10px;padding:12px 14px;margin:8px 0;line-height:1.45;" +
        "border-left:4px solid ${c.border};background:${c.bg}'>" +
        "<div style='font-weight:700;color:${c.title}'>${htmlEsc(label)}</div>" +
        "<div style='font-size:12px;opacity:0.85;margin:2px 0 8px'>${htmlEsc(subtitle)}</div>" +
        "<a href='${safeUrl}' target='_blank' style='word-break:break-all;color:${c.title}'>${safeUrl}</a>" +
        "</div>"
}

def devicePickerCount(val) {
    return asDeviceList(val).size()
}

def sectionTitleWithCount(label, count) {
    int n = 0
    try { n = (count ?: 0) as int } catch (e) { n = 0 }
    if (n > 0) return "${label} (${n} selected)"
    return label?.toString() ?: ""
}

def introSectionCollapsed() {
    // Collapse once the user has picked lights or outlets (setup underway).
    return devicePickerCount(lights) > 0 || devicePickerCount(outletSwitches) > 0
}

def climateSectionCollapsed() {
    return allThermostats().size() == 0 && devicePickerCount(tempSensors) == 0
}

def shadesMediaSectionCollapsed() {
    return devicePickerCount(windowShades) == 0 &&
        devicePickerCount(windowBlinds) == 0 &&
        devicePickerCount(windowShadesLevel) == 0 &&
        devicePickerCount(ceilingFans) == 0 &&
        devicePickerCount(musicPlayers) == 0 &&
        devicePickerCount(audioSpeakers) == 0 &&
        devicePickerCount(mediaTransportPlayers) == 0
}

def locksSectionCollapsed() {
    return devicePickerCount(locks) == 0 && devicePickerCount(garageDoors) == 0
}

def sensorsSectionCollapsed() {
    return devicePickerCount(motionSensors) == 0 &&
        devicePickerCount(shockSensors) == 0 &&
        devicePickerCount(contactSensors) == 0 &&
        devicePickerCount(waterSensors) == 0 &&
        devicePickerCount(presenceSensors) == 0 &&
        devicePickerCount(humiditySensors) == 0 &&
        devicePickerCount(illuminanceSensors) == 0 &&
        devicePickerCount(smokeSensors) == 0 &&
        devicePickerCount(genericSensors) == 0 &&
        devicePickerCount(valves) == 0
}

def camerasSectionCollapsed() {
    return devicePickerCount(cameras) == 0 && devicePickerCount(rtspCameras) == 0
}

def htmlTilesSectionCollapsed() {
    return devicePickerCount(htmlTileDevices) == 0
}

def notificationsConfiguredCount() {
    // Prefer picker selections; child devices are usually already selected in those pickers.
    def n = devicePickerCount(notificationDevices) + devicePickerCount(tileNotificationDevices)
    if (n > 0) return n
    if (getNotificationChildDevice()) n++
    if (getTileNotificationChildDevice()) n++
    return n
}

def notificationsSectionCollapsed() {
    if (getNotificationChildDevice()) return false
    if (getTileNotificationChildDevice()) return false
    return devicePickerCount(notificationDevices) == 0 &&
        devicePickerCount(tileNotificationDevices) == 0
}

def securitySectionCollapsed() {
    return dashboardPasswordEnabled != true && hsmEnabled != true
}

def securitySectionTitle() {
    if (dashboardPasswordEnabled == true || hsmEnabled == true) return "Security & access (on)"
    return "Security & access"
}

def jsonStr(s) {
    if (s == null) return "null"
    String v = s.toString()
    StringBuilder b = new StringBuilder("\"")
    for (int i = 0; i < v.length(); i++) {
        char c = v.charAt(i)
        switch (c) {
            case '"':  b.append("\\\""); break
            case '\\': b.append("\\\\"); break
            case '\n': b.append("\\n");  break
            case '\r': b.append("\\r");  break
            case '\t': b.append("\\t");  break
            default:
                if (c < 0x20) { b.append(String.format("\\u%04x", (int) c)) }
                else { b.append(c) }
        }
    }
    b.append("\"")
    return b.toString()
}

// JSON_OBJECT / list thermostat attributes (supportedThermostatModes, etc.)
def stripListToken(s) {
    if (s == null) return null
    def t = s.toString().trim()
    if (!t) return null
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
        t = t.substring(1, t.length() - 1).trim()
    }
    return t ?: null
}

def isNumericListToken(v) {
    if (v == null) return false
    if (v instanceof Number) return true
    def s = v.toString().trim()
    return s ==~ /^\d+(\.\d+)?$/
}

def normalizeListTokens(v) {
    if (v == null) return null
    def tokens = []
    if (v instanceof Collection) {
        v.each { item ->
            def tok = stripListToken(item)
            if (tok) tokens << tok
        }
        return tokens
    }
    if (v instanceof Map) {
        // Fan speed maps often use names as keys and dim levels as values — send names, not levels.
        def keys = (v.keySet() ?: []) as List
        def vals = (v.values() ?: []) as List
        def valsAllNumeric = !vals.isEmpty() && vals.every { isNumericListToken(it) }
        def source = (valsAllNumeric ? keys : (vals.any { it != null && it.toString().trim() } ? vals : keys))
        source.each { item ->
            def tok = stripListToken(item)
            if (tok) tokens << tok
        }
        return tokens
    }
    def s = v.toString().trim()
    if (!s) return tokens
    if (s.startsWith("[")) {
        try {
            def parsed = new groovy.json.JsonSlurper().parseText(s)
            if (parsed instanceof Collection) {
                parsed.each { item ->
                    def tok = stripListToken(item)
                    if (tok) tokens << tok
                }
                return tokens
            }
            if (parsed instanceof Map) {
                return normalizeListTokens(parsed)
            }
        } catch (e) {
            def inner = s.length() > 2 ? s.substring(1, s.length() - 1).trim() : ""
            if (inner) {
                inner.split(/\s*,\s*/).each { part ->
                    def tok = stripListToken(part)
                    if (tok) tokens << tok
                }
            }
            return tokens
        }
    } else if (s.startsWith("{")) {
        try {
            def parsed = new groovy.json.JsonSlurper().parseText(s)
            return normalizeListTokens(parsed)
        } catch (e) {}
    } else {
        s.split(/[,;|]/).each { part ->
            def tok = stripListToken(part)
            if (tok) tokens << tok
        }
    }
    return tokens
}

def jsonListAttr(v) {
    if (v == null) return "null"
    def tokens = normalizeListTokens(v)
    if (tokens == null) return "null"
    // Empty list is intentional (e.g. supportedThermostatFanModes: []) — not "unknown".
    if (!tokens) return '""'
    return jsonStr(tokens.join(","))
}

def tstatHasComfortMode(d) {
    return deviceHasCommand(d, "setComfortMode") || deviceHasAttribute(d, "comfortMode")
}

def tstatHasComfortFanSpeed(d) {
    return deviceHasCommand(d, "setComfortFanSpeed") || deviceHasAttribute(d, "comfortFanSpeed")
}

def tstatHasVane(d) {
    return deviceHasCommand(d, "setVanePosition") || deviceHasAttribute(d, "vanePosition")
}

def appendTstatComfortJson(out, d) {
    def hasCm = tstatHasComfortMode(d)
    def hasCfs = tstatHasComfortFanSpeed(d)
    def hasVp = tstatHasVane(d)
    def cfs = hasCfs ? (safeCurrent(d, "comfortFanSpeed") ?: safeCurrent(d, "thermostatFanMode")) : null
    def vp = hasVp ? safeCurrent(d, "vanePosition") : null
    def vpLev = hasVp ? safeCurrent(d, "supportedVanePositions") : null
    out << ",\"hasCm\":" << (hasCm ? 1 : 0)
    out << ",\"hasCfs\":" << (hasCfs ? 1 : 0)
    out << ",\"hasVp\":" << (hasVp ? 1 : 0)
    out << ",\"cfs\":" << jsonStr(cfs)
    out << ",\"vp\":" << jsonStr(vp)
    out << ",\"vpLev\":" << jsonListAttr(vpLev)
    appendTstatEcoJson(out, d)
}

def tstatHasEco(d) {
    return deviceHasAttribute(d, "ecoMode") || deviceHasCommand(d, "setEcoMode")
}

// Eco is a Nest overlay, not a thermostat mode. Omit the points when the device has neither.
def appendTstatEcoJson(out, d) {
    def hasEco = tstatHasEco(d)
    out << ",\"hasEco\":" << (hasEco ? 1 : 0)
    if (!hasEco) return
    out << ",\"eco\":" << jsonStr(safeCurrent(d, "ecoMode"))
    out << ",\"ehsp\":" << numOrNull(safeCurrent(d, "ecoHeatPoint"))
    out << ",\"ecsp\":" << numOrNull(safeCurrent(d, "ecoCoolPoint"))
}

// refresh=0 reads the hub cache. Anything else (including refresh=1) asks the driver to poll.
def maybeRefreshDevice(dev) {
    if (params?.refresh?.toString() == "0") return
    try { dev?.refresh() } catch (e) {}
}

// ---------------------------------------------------------------------------
// /device?id=.. - single-device state (reconcile dimmer level after "on")
// ---------------------------------------------------------------------------
def renderDevice() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def id = params.id
    if (id == null) {
        return renderJsonNoStore( '{"error":"missing id"}', 400)
    }
    def dev = lights?.find { it.id.toString() == id.toString() }
    def shadeForDev = allWindowShades()?.find { it.id.toString() == id.toString() }
    if (dev != null) {
        def isDim = dev.hasCapability("SwitchLevel")
        def hasCt = dev.hasCapability("ColorTemperature")
        def hasRgb = dev.hasCapability("ColorControl")
        maybeRefreshDevice(dev)
        def sw = safeCurrent(dev, "switch")
        def lvl = isDim ? safeCurrent(dev, "level") : null
        def kelvin = hasCt ? safeCurrent(dev, "colorTemperature") : null
        def hue = hasRgb ? safeCurrent(dev, "hue") : null
        def sat = hasRgb ? safeCurrent(dev, "saturation") : null
        def out = new StringBuilder()
        out << "{\"i\":" << dev.id << ",\"d\":" << (isDim ? 1 : 0)
        out << ",\"ct\":" << (hasCt ? 1 : 0)
        out << ",\"rgb\":" << (hasRgb ? 1 : 0)
        out << ",\"s\":" << (sw == "on" ? 1 : 0)
        out << ",\"l\":" << (lvl == null ? "null" : lvl.toString())
        out << ",\"k\":" << (kelvin == null ? "null" : kelvin.toString())
        out << ",\"h\":" << (hue == null ? "null" : hue.toString())
        out << ",\"sat\":" << (sat == null ? "null" : sat.toString())
        if (shadeForDev != null) {
            maybeRefreshDevice(shadeForDev)
            out << ",\"st\":" << jsonStr(shadeStatus(shadeForDev))
            out << ",\"pos\":" << numOrNull(shadePosition(shadeForDev))
            out << ",\"hasPos\":" << (shadeSupportsPosition(shadeForDev) ? 1 : 0)
            out << ",\"hasStop\":" << (shadeSupportsStop(shadeForDev) ? 1 : 0)
        }
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def outlet = outletSwitches?.find { it.id.toString() == id.toString() }
    if (outlet != null) {
        maybeRefreshDevice(outlet)
        def sw = safeCurrent(outlet, "switch")
        def out = new StringBuilder()
        out << "{\"i\":" << outlet.id
        out << ",\"s\":" << (sw == "on" ? 1 : 0)
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    // thermostat?
    def t = allThermostats().find { it.id.toString() == id.toString() }
    if (t != null) {
        maybeRefreshDevice(t)
        def hasFanMode = t.hasCapability("ThermostatFanMode") || t.hasAttribute("thermostatFanMode")
        def hasFanSpeed = t.hasAttribute("fanSpeed") || t.hasCommand("setFanSpeed") || t.hasAttribute("fanSpeedLevels")
        def out = new StringBuilder()
        out << "{\"i\":" << t.id
        out << ",\"tm\":" << jsonStr(safeCurrent(t, "thermostatMode"))
        out << ",\"os\":" << jsonStr(safeCurrent(t, "thermostatOperatingState"))
        out << ",\"hsp\":" << numOrNull(safeCurrent(t, "heatingSetpoint"))
        out << ",\"csp\":" << numOrNull(safeCurrent(t, "coolingSetpoint"))
        out << ",\"temp\":" << numOrNull(safeCurrent(t, "temperature"))
        out << ",\"hasFm\":" << (hasFanMode ? 1 : 0)
        out << ",\"fm\":" << jsonStr(hasFanMode ? safeCurrent(t, "thermostatFanMode") : null)
        out << ",\"hasFs\":" << (hasFanSpeed ? 1 : 0)
        out << ",\"fs\":" << jsonStr(hasFanSpeed ? safeCurrent(t, "fanSpeed") : null)
        appendTstatComfortJson(out, t)
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def senEntry = allSensorDevices()?.find { it.device.id.toString() == id.toString() }
    def hasControlRole =
        locks?.any { it.id.toString() == id.toString() } ||
        garageDoors?.any { it.id.toString() == id.toString() } ||
        allWindowShades()?.any { it.id.toString() == id.toString() } ||
        ceilingFans?.any { it.id.toString() == id.toString() } ||
        valves?.any { it.id.toString() == id.toString() } ||
        allAudioDevices()?.any { it.id.toString() == id.toString() }
    def s = tempSensors?.find { it.id.toString() == id.toString() }
    if (s != null && senEntry == null && !hasControlRole) {
        maybeRefreshDevice(s)
        def out = new StringBuilder()
        def extras = sensorExtraAttrs(s, "temperature", sensorExMaxForType("temp"), "temp")
        out << "{\"i\":" << s.id
        out << ",\"temp\":" << numOrNull(safeCurrent(s, "temperature"))
        out << ",\"bat\":" << numOrNull(safeCurrent(s, "battery"))
        appendExJsonArray(out, extras)
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    if (senEntry != null && !hasControlRole) {
        def sd = senEntry.device
        maybeRefreshDevice(sd)
        def roomsList = app.getRooms() ?: []
        def out = new StringBuilder()
        appendSensorJson(out, sd, senEntry, roomsList)
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def lk = locks?.find { it.id.toString() == id.toString() }
    if (lk != null) {
        maybeRefreshDevice(lk)
        def lockSt = safeCurrent(lk, "lock")
        def out = new StringBuilder()
        out << "{\"i\":" << lk.id
        out << ",\"lk\":" << (lockSt == "locked" ? 1 : 0)
        out << ",\"st\":" << jsonStr(lockSt) << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def garage = garageDoors?.find { it.id.toString() == id.toString() }
    if (garage != null) {
        maybeRefreshDevice(garage)
        def out = new StringBuilder()
        out << "{\"i\":" << garage.id
        out << ",\"st\":" << jsonStr(safeCurrent(garage, "door")) << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def shade = allWindowShades()?.find { it.id.toString() == id.toString() }
    if (shade != null) {
        maybeRefreshDevice(shade)
        def shadeSt = shadeStatus(shade)
        def shadePos = shadePosition(shade)
        def out = new StringBuilder()
        out << "{\"i\":" << shade.id
        out << ",\"st\":" << jsonStr(shadeSt)
        out << ",\"pos\":" << numOrNull(shadePos)
        out << ",\"hasPos\":" << (shadeSupportsPosition(shade) ? 1 : 0)
        out << ",\"hasStop\":" << (shadeSupportsStop(shade) ? 1 : 0)
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def fan = ceilingFans?.find { it.id.toString() == id.toString() }
    if (fan != null) {
        maybeRefreshDevice(fan)
        def speed = safeCurrent(fan, "speed")
        def sw = safeCurrent(fan, "switch")
        def on = false
        if (sw != null) on = (sw == "on")
        else if (speed != null) on = (speed.toString().toLowerCase() != "off")
        def out = new StringBuilder()
        out << "{\"i\":" << fan.id
        out << ",\"s\":" << (on ? 1 : 0)
        out << ",\"sp\":" << jsonStr(speed) << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def valve = valves?.find { it.id.toString() == id.toString() }
    if (valve != null) {
        maybeRefreshDevice(valve)
        def out = new StringBuilder()
        out << "{\"i\":" << valve.id
        out << ",\"st\":" << jsonStr(safeCurrent(valve, "valve"))
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    def mp = allAudioDevices()?.find { it.id.toString() == id.toString() }
    if (mp != null) {
        maybeRefreshDevice(mp)
        def out = new StringBuilder()
        out << "{\"i\":" << mp.id
        out << ",\"st\":" << jsonStr(normalizeAudioStatus(mp) ?: "idle")
        def lvl = normalizeAudioVolume(mp)
        out << ",\"v\":" << (lvl == null ? "null" : lvl.toString())
        out << ",\"tr\":" << jsonStr(normalizeAudioTrack(mp) ?: "")
        def muteVal = safeCurrent(mp, "mute")
        out << ",\"m\":" << jsonStr(muteVal ?: "unmuted")
        out << ",\"f\":" << audioControlFlags(mp).toString()
        out << "}"
        return renderJsonNoStore( withAuthJson(out.toString()), 200)
    }
    renderJsonNoStore('{"error":"not found"}', 404)
}

// ---------------------------------------------------------------------------
// /cmd?id=..&c=on|off|setLevel|setCT|setColor&v=..
// POST /cmd/batch  body: {"commands":[{"id":1,"c":"on","v":null},...]}
// ---------------------------------------------------------------------------
def runLightCmd(dev, c, v) {
    switch (c) {
        case "on":       dev.on(); break
        case "off":      dev.off(); break
        case "setLevel":
            int lvl = (v != null) ? Math.max(0, Math.min(100, v.toInteger())) : 0
            dev.setLevel(lvl)
            break
        case "setCT":
            int k = (v != null) ? Math.max(2500, Math.min(6000, v.toInteger())) : 3000
            dev.setColorTemperature(k)
            break
        case "setColor":
            def parts = v?.toString()?.split(",")
            int hue = (parts && parts.length > 0) ? Math.max(0, Math.min(100, parts[0].trim().toInteger())) : 0
            int sat = (parts && parts.length > 1) ? Math.max(0, Math.min(100, parts[1].trim().toInteger())) : 100
            dev.setColor([hue: hue, saturation: sat])
            break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def runThermostatCmd(t, c, v) {
    switch (c) {
        case "setMode":
            if (v != null) t.setThermostatMode(v.toString())
            break
        case "modeAuto": t.auto(); break
        case "modeHeat": t.heat(); break
        case "modeCool": t.cool(); break
        case "off":      t.off(); break
        case "setHeat":
            if (v != null) t.setHeatingSetpoint(v.toInteger())
            break
        case "setCool":
            if (v != null) t.setCoolingSetpoint(v.toInteger())
            break
        case "setFanMode":
            setThermostatFanModeCmd(t, v)
            break
        case "setFanSpeed":
            if (v != null && (t.hasAttribute("fanSpeed") || t.hasCommand("setFanSpeed"))) t.setFanSpeed(v.toString())
            break
        case "setComfortMode":
            setComfortModeCmd(t, v)
            break
        case "setComfortFanSpeed":
            setComfortFanSpeedCmd(t, v)
            break
        case "setVanePosition":
            if (v != null && t.hasCommand("setVanePosition")) t.setVanePosition(v.toString())
            break
        case "setEcoMode":
            setEcoModeCmd(t, v)
            break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

// Google SDM: setEcoMode takes OFF or MANUAL_ECO. Do not fall through to setThermostatMode.
def setEcoModeCmd(t, modeStr) {
    if (modeStr == null) return
    if (!t.hasCommand("setEcoMode")) return
    def mode = modeStr.toString()
    if (!(mode == "OFF" || mode == "MANUAL_ECO")) return
    t.setEcoMode(mode)
}

def setComfortModeCmd(t, modeStr) {
    if (modeStr == null) return
    def mode = modeStr.toString()
    if (t.hasCommand("setComfortMode")) t.setComfortMode(mode)
    else t.setThermostatMode(mode)
}

def setComfortFanSpeedCmd(t, speedStr) {
    if (speedStr == null) return
    def speed = speedStr.toString()
    if (t.hasCommand("setComfortFanSpeed")) t.setComfortFanSpeed(speed)
    else if (t.hasCommand("setThermostatFanMode")) t.setThermostatFanMode(speed)
    else if (t.hasCommand("setFanMode")) t.setFanMode(speed)
}

def tstatSupportsFanMode(t) {
    return t.hasCapability("ThermostatFanMode") || t.hasAttribute("thermostatFanMode") || tstatHasComfortFanSpeed(t)
}

def setThermostatFanModeCmd(t, modeStr) {
    def mode = modeStr?.toString()?.toLowerCase()
    if (!mode) return false
    if (!tstatSupportsFanMode(t)) return false
    boolean dispatched = false
    try {
        if (mode == "auto" && t.hasCommand("fanAuto")) { t.fanAuto(); dispatched = true }
        else if (mode == "on" && t.hasCommand("fanOn")) { t.fanOn(); dispatched = true }
        else if (mode == "circulate" && t.hasCommand("fanCirculate")) { t.fanCirculate(); dispatched = true }
        else if (t.hasCommand("setComfortFanSpeed")) { t.setComfortFanSpeed(modeStr.toString()); dispatched = true }
        else if (t.hasCommand("setThermostatFanMode")) { t.setThermostatFanMode(modeStr.toString()); dispatched = true }
        else if (t.hasCommand("setFanMode")) { t.setFanMode(modeStr.toString()); dispatched = true }
    } catch (e) {
        log.warn "mDash Tablet: setFanMode ${mode} failed for ${t.id}: ${e}"
        throw e
    }
    return dispatched
}

def runLockCmd(dev, c, v) {
    switch (c) {
        case "lock":   dev.lock(); break
        case "unlock": dev.unlock(); break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def runGarageDoorCmd(dev, c, v) {
    switch (c) {
        case "open":  dev.open(); break
        case "close": dev.close(); break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def runShadeCmd(dev, c, v) {
    switch (c) {
        case "open":
            if (dev.hasCommand("open")) dev.open()
            else if (dev.hasCommand("on")) dev.on()
            else throw new IllegalArgumentException("unsupported command")
            break
        case "close":
            if (dev.hasCommand("close")) dev.close()
            else if (dev.hasCommand("off")) dev.off()
            else throw new IllegalArgumentException("unsupported command")
            break
        case "setPosition":
            int pos = (v != null) ? Math.max(0, Math.min(100, v.toInteger())) : 0
            if (dev.hasCommand("setPosition")) dev.setPosition(pos)
            else if (dev.hasCommand("setLevel")) dev.setLevel(pos)
            else throw new IllegalArgumentException("unsupported command")
            break
        case "stop":
            if (dev.hasCommand("stopPositionChange")) dev.stopPositionChange()
            else if (dev.hasCommand("stop")) dev.stop()
            else throw new IllegalArgumentException("unsupported command")
            break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def runFanCmd(dev, c, v) {
    switch (c) {
        case "on":
            if (dev.hasCommand("on")) dev.on()
            else if (dev.hasCommand("setSpeed")) dev.setSpeed("on")
            else if (dev.hasCommand("setFanSpeed")) dev.setFanSpeed("on")
            else throw new IllegalArgumentException("unsupported command")
            break
        case "off":
            if (dev.hasCommand("off")) dev.off()
            else if (dev.hasCommand("setSpeed")) dev.setSpeed("off")
            else if (dev.hasCommand("setFanSpeed")) dev.setFanSpeed("off")
            else throw new IllegalArgumentException("unsupported command")
            break
        case "setSpeed":
            def speed = resolveFanSpeed(dev, v)
            if (!speed) throw new IllegalArgumentException("missing speed")
            if (dev.hasCommand("setSpeed")) {
                dev.setSpeed(speed)
            } else if (dev.hasCommand("setFanSpeed")) {
                dev.setFanSpeed(speed)
            } else if (dev.hasCommand("setLevel")) {
                def lvl = fanSpeedLevel(dev, speed)
                if (lvl == null) throw new IllegalArgumentException("unsupported speed")
                dev.setLevel(lvl)
            } else {
                throw new IllegalArgumentException("unsupported command")
            }
            break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def fanSpeedTokens(dev) {
    def fromAttr = normalizeListTokens(safeCurrent(dev, "supportedFanSpeeds"))
    if (fromAttr) return fromAttr
    def cur = safeCurrent(dev, "speed")
    return cur ? [cur.toString()] : []
}

def resolveFanSpeed(dev, v) {
    if (v == null || !v.toString().trim()) return null
    def req = v.toString().trim()
    def reqLower = req.toLowerCase()
    def tokens = fanSpeedTokens(dev)
    if (tokens) {
        for (tok in tokens) {
            if (tok.toString().equalsIgnoreCase(req)) return tok.toString()
        }
    }
    // Common aliases when supportedFanSpeeds is missing or incomplete.
    def aliases = [
        "med": "medium",
        "medium": "medium",
        "hi": "high",
        "high": "high",
        "lo": "low",
        "low": "low",
    ]
    def canonical = aliases[reqLower] ?: reqLower
    if (tokens) {
        for (tok in tokens) {
            if (tok.toString().equalsIgnoreCase(canonical)) return tok.toString()
        }
    }
    return req
}

def fanSpeedLevel(dev, speed) {
    def raw = safeCurrent(dev, "supportedFanSpeeds")
    if (raw instanceof Map) {
        def direct = raw[speed]
        if (direct == null) {
            raw.each { k, val ->
                if (k.toString().equalsIgnoreCase(speed.toString())) {
                    direct = val
                }
            }
        }
        if (isNumericListToken(direct)) return Math.max(0, Math.min(100, direct.toInteger()))
    }
    def defaults = [low: 25, "medium-low": 33, medium: 50, "medium-high": 67, high: 99, on: 99]
    def key = speed?.toString()?.toLowerCase()
    if (key && defaults.containsKey(key)) return defaults[key]
    return null
}

def runValveCmd(dev, c, v) {
    switch (c) {
        case "open":  dev.open(); break
        case "close": dev.close(); break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def runAudioCmd(dev, c, v) {
    switch (c) {
        case "play":
            if (!dev.hasCommand("play")) throw new IllegalArgumentException("unsupported command")
            dev.play()
            break
        case "pause":
            if (!dev.hasCommand("pause")) throw new IllegalArgumentException("unsupported command")
            dev.pause()
            break
        case "stop":
            if (!dev.hasCommand("stop")) throw new IllegalArgumentException("unsupported command")
            dev.stop()
            break
        case "nextTrack":
            if (!dev.hasCommand("nextTrack")) throw new IllegalArgumentException("unsupported command")
            dev.nextTrack()
            break
        case "previousTrack":
            if (!dev.hasCommand("previousTrack")) throw new IllegalArgumentException("unsupported command")
            dev.previousTrack()
            break
        case "mute":
            if (!dev.hasCommand("mute")) throw new IllegalArgumentException("unsupported command")
            dev.mute()
            break
        case "unmute":
            if (!dev.hasCommand("unmute")) throw new IllegalArgumentException("unsupported command")
            dev.unmute()
            break
        case "setVolume":
            int vol = (v != null) ? Math.max(0, Math.min(100, v.toInteger())) : 0
            if (dev.hasCommand("setVolume")) {
                dev.setVolume(vol)
            } else if (dev.hasCommand("setLevel")) {
                dev.setLevel(vol)
            } else {
                throw new IllegalArgumentException("unsupported command")
            }
            break
        default:
            throw new IllegalArgumentException("unknown command")
    }
}

def validateUnlockPin(pin) {
    if (unlockPinEnabled != true) return [ok: true]
    def expected = unlockPin?.toString()?.trim() ?: ""
    if (!expected) {
        log.warn "mDash Tablet: unlock pin failed — pin not configured"
        return [ok: false, error: "pin not configured"]
    }
    if (!pin?.trim()) {
        log.warn "mDash Tablet: unlock pin failed — wrong pin"
        return [ok: false, error: "wrong pin"]
    }
    if (!pinsMatch(expected, pin.trim())) {
        log.warn "mDash Tablet: unlock pin failed — wrong pin"
        return [ok: false, error: "wrong pin"]
    }
    return [ok: true]
}

def isShadeCmd(c) {
    return c == "open" || c == "close" || c == "setPosition" || c == "stop"
}

def executeOneCmd(id, c, v, pin) {
    if (id == null || c == null) {
        log.warn "mDash Tablet: cmd failed — id=${id} ${c}: missing params"
        return [ok: false, error: "missing params"]
    }
    def dev = lights?.find { it.id.toString() == id.toString() }
    def outletDev = outletSwitches?.find { it.id.toString() == id.toString() }
    def t = allThermostats().find { it.id.toString() == id.toString() }
    def lk = locks?.find { it.id.toString() == id.toString() }
    def garage = garageDoors?.find { it.id.toString() == id.toString() }
    def shade = allWindowShades()?.find { it.id.toString() == id.toString() }
    def fan = ceilingFans?.find { it.id.toString() == id.toString() }
    def valve = valves?.find { it.id.toString() == id.toString() }
    def mp = allAudioDevices()?.find { it.id.toString() == id.toString() }
    if (dev == null && outletDev == null && t == null && lk == null && garage == null && shade == null && fan == null && valve == null && mp == null) {
        log.warn "mDash Tablet: cmd failed — id=${id} ${c}: device not found"
        return [ok: false, error: "device not found"]
    }
    def targetDev = dev ?: outletDev ?: t ?: lk ?: garage ?: shade ?: fan ?: valve ?: mp
    try {
        logControl("manual", "${deviceLabel(targetDev)} ${cmdDetail(c, v)}")
        if (shade != null && isShadeCmd(c)) {
            runShadeCmd(shade, c, v)
        } else if (fan != null && (c == "on" || c == "off" || c == "setSpeed")) {
            runFanCmd(fan, c, v)
        } else if (dev != null) {
            runLightCmd(dev, c, v)
        } else if (outletDev != null) {
            runLightCmd(outletDev, c, v)
        } else if (t != null) {
            runThermostatCmd(t, c, v)
        } else if (lk != null) {
            if (c == "unlock") {
                def pinResult = validateUnlockPin(pin)
                if (!pinResult.ok) return pinResult
            }
            runLockCmd(lk, c, v)
        } else if (garage != null) {
            if (c == "open") {
                def pinResult = validateUnlockPin(pin)
                if (!pinResult.ok) return pinResult
            }
            runGarageDoorCmd(garage, c, v)
        } else if (shade != null) {
            runShadeCmd(shade, c, v)
        } else if (fan != null) {
            runFanCmd(fan, c, v)
        } else if (valve != null) {
            runValveCmd(valve, c, v)
        } else {
            runAudioCmd(mp, c, v)
        }
        jfnTold([id], c, v)
        return [ok: true]
    } catch (e) {
        logCmdFailure(targetDev, c, v, e.message ?: e.toString())
        return [ok: false, error: e.message ?: e.toString()]
    }
}

def doCmd() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def result = executeOneCmd(params.id, params.c, params.v, params.pin)
    if (!result.ok) {
        def status = result.error == "device not found" ? 404 : (result.error == "missing params" ? 400 : 500)
        if (result.error?.contains("unknown command")) status = 400
        if (result.error == "wrong pin") status = 403
        if (result.error == "pin not configured") status = 400
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(result.error)}}", status)
    }
    return renderJsonNoStore( withAuthJson('{"ok":true}'), 200)
}

def doCmdBatch() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def commands = body?.commands
    if (!(commands instanceof List) || commands.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing commands"}', 400)
    }
    def errors = []
    int failed = 0
    for (item in commands) {
        def id = item?.id
        def c = item?.c
        def v = item?.containsKey("v") ? item.v : null
        def pin = item?.containsKey("pin") ? item.pin : null
        def result = executeOneCmd(id, c, v, pin)
        if (!result.ok) {
            failed++
            errors << [id: id, error: result.error]
        }
    }
    if (failed > 0) {
        log.warn "mDash Tablet: batch cmd — ${failed} failed of ${commands.size()}"
    }
    def out = new StringBuilder()
    out << "{\"ok\":" << (failed == 0 ? "true" : "false")
    out << ",\"total\":" << commands.size()
    out << ",\"failed\":" << failed
    out << ",\"errors\":["
    boolean first = true
    for (err in errors) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << (err.id == null ? "null" : err.id.toString())
        out << ",\"error\":" << jsonStr(err.error) << "}"
    }
    out << "]}"
    def status = 200
    return renderJsonNoStore( withAuthJson(out.toString()), status)
}

// ---------------------------------------------------------------------------
// Light control: snapshots, bulk on/off, async command queue
// ---------------------------------------------------------------------------
def parseRequestJson() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    return body
}

def renameError(String message, int status) {
    return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(message)}}", status)
}

def renameRequestValue(String key) {
    def body = parseRequestJson()
    if (body instanceof Map && body.containsKey(key)) return [present: true, value: body[key]]
    try {
        if (params instanceof Map && params.containsKey(key)) return [present: true, value: params[key]]
    } catch (e) {}
    return [present: false, value: null]
}

def sanitizeRenameText(value) {
    def text = value == null ? "" : value.toString()
    text = text.replaceAll("\\p{Cntrl}", " ").trim()
    return text
}

def dashboardDeviceLists() {
    def lists = [
        lights, outletSwitches, allThermostats(), locks, garageDoors, ceilingFans, valves,
        cameras, rtspCameras, htmlTileDevices, tempSensors, allWindowShades(), allAudioDevices()
    ]
    for (spec in sensorTypeInputs()) lists << spec.list
    return lists
}

def findDashboardDevice(id) {
    if (id == null) return null
    def want = id.toString()
    for (list in dashboardDeviceLists()) {
        for (d in asDeviceList(list)) {
            try {
                if (d?.id?.toString() == want) return d
            } catch (e) {}
        }
    }
    return null
}

def selectedDeviceIdsInRoom(String roomName) {
    def ids = new HashSet()
    if (!roomName) return ids
    for (list in dashboardDeviceLists()) {
        for (d in asDeviceList(list)) {
            if (d == null) continue
            def rn = null
            try { rn = d.getRoomName()?.toString() } catch (e) { rn = null }
            if (rn != roomName) continue
            try { ids.add(d.id.toString()) } catch (e) {}
        }
    }
    return ids
}

def roomMembershipIds(room) {
    if (room == null) return null
    def raw = null
    try { raw = room.deviceIds } catch (e) { return null }
    if (raw == null) return null
    def items = (raw instanceof Collection) ? raw : [raw]
    def ids = []
    for (item in items) {
        if (item == null) continue
        try { ids << (item as Long) } catch (e) { return null }
    }
    return ids
}

def postHubRoomSave(Map bodyMap) {
    if (hubSecurity && !hubAuthCookie()) {
        return [ok: false, error: "Hub Login Security is on. Enter hub admin credentials under Hub file access, then try again."]
    }
    def json = new groovy.json.JsonBuilder(bodyMap).toString()
    def params = [
        uri: "http://127.0.0.1:8080",
        path: "/room/save",
        contentType: "application/json",
        requestContentType: "application/json",
        body: json,
        textParser: true,
        timeout: 20
    ]
    def headers = hubRequestHeaders()
    if (headers) params.headers = headers
    try {
        def failed = null
        httpPost(params) { resp ->
            def code = resp?.status ?: resp?.statusCode ?: 200
            def text = ""
            try { text = readHttpBody(resp?.data) } catch (e) { text = "" }
            if ((code as int) >= 400) failed = "room save failed"
            else if (text?.contains("<html") || text?.contains("<HTML")) {
                failed = hubSecurity
                    ? "Hub Login Security is on. Enter hub admin credentials under Hub file access, then try again."
                    : "room save failed"
            }
        }
        if (failed) return [ok: false, error: failed]
        return [ok: true]
    } catch (e) {
        def msg = e?.message?.toString() ?: "room save failed"
        log.warn "mDash Tablet: room save failed — ${msg}"
        if (msg.contains("'<',") || msg.toLowerCase().contains("login")) {
            return [ok: false, error: "Hub Login Security is on. Enter hub admin credentials under Hub file access, then try again."]
        }
        return [ok: false, error: "room save failed"]
    }
}

def saveDeviceLabel() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def idField = renameRequestValue("id")
    def labelField = renameRequestValue("label")
    if (!idField.present || !labelField.present) return renameError("missing params", 400)
    def dev = findDashboardDevice(idField.value)
    if (dev == null) return renameError("device not found", 404)
    def next = sanitizeRenameText(labelField.value)
    if (next.length() > 255) return renameError("label too long", 400)
    try {
        dev.setLabel(next)
    } catch (e) {
        def msg = e?.message?.toString() ?: "could not rename device"
        log.warn "mDash Tablet: device label failed — id=${dev.id} ${msg}"
        return renameError(msg, 500)
    }
    def labelAfter = null
    try { labelAfter = dev.getLabel()?.toString()?.trim() } catch (e) { labelAfter = null }
    if (!next && labelAfter) return renameError("could not clear device label", 500)
    def shown = dev.displayName?.toString() ?: ""
    log.info "mDash Tablet: renamed device ${dev.id} to ${shown}"
    return renderJsonNoStore(withAuthJson("{\"ok\":true,\"id\":${dev.id},\"n\":${jsonStr(shown)}}"), 200)
}

def saveRoomName() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def idField = renameRequestValue("id")
    def nameField = renameRequestValue("name")
    if (!idField.present || !nameField.present) return renameError("missing params", 400)
    def idStr = idField.value?.toString()?.trim()
    if (!idStr) return renameError("missing params", 400)
    if (idStr == "-1") return renameError("unassigned is not a room", 400)
    def next = sanitizeRenameText(nameField.value)
    if (!next) return renameError("room name required", 400)
    if (next.length() > 255) return renameError("room name too long", 400)
    def rooms = app.getRooms() ?: []
    def room = rooms.find { it?.id?.toString() == idStr }
    if (!room) return renameError("room not found", 404)
    def currentName = room.name?.toString()?.trim() ?: ""
    def dup = rooms.find {
        it?.id?.toString() != idStr && it?.name?.toString()?.trim()?.equalsIgnoreCase(next)
    }
    if (dup) return renameError("a room with that name already exists", 400)
    if (currentName == next) {
        return renderJsonNoStore(withAuthJson("{\"ok\":true,\"id\":${room.id},\"name\":${jsonStr(currentName)}}"), 200)
    }
    def membership = roomMembershipIds(room)
    if (membership == null) return renameError("room membership unavailable", 400)
    def beforeSet = new HashSet(membership.collect { it.toString() })
    for (sid in selectedDeviceIdsInRoom(currentName)) {
        if (!beforeSet.contains(sid)) return renameError("room membership snapshot is incomplete", 400)
    }
    def posted = postHubRoomSave([roomId: (room.id as Long), name: next, deviceIds: membership])
    if (!posted.ok) return renameError(posted.error ?: "room save failed", 500)
    def afterRooms = app.getRooms() ?: []
    def saved = afterRooms.find { it?.id?.toString() == idStr }
    if (!saved || saved.name?.toString()?.trim() != next) {
        log.warn "mDash Tablet: room rename did not stick — id=${idStr}"
        return renameError("room name did not update", 500)
    }
    def afterMembership = roomMembershipIds(saved)
    if (afterMembership == null) return renameError("room membership changed unexpectedly", 500)
    def afterSet = new HashSet(afterMembership.collect { it.toString() })
    if (beforeSet != afterSet) {
        log.warn "mDash Tablet: room membership changed during rename — id=${idStr}"
        return renameError("room membership changed unexpectedly", 500)
    }
    log.info "mDash Tablet: renamed room ${saved.id} to ${next}"
    return renderJsonNoStore(withAuthJson("{\"ok\":true,\"id\":${saved.id},\"name\":${jsonStr(next)}}"), 200)
}

def lightControlMeterDelayMsValue() {
    if (lightControlDisableMetering == true) return 0
    def ms = lightControlMeterDelayMs
    if (ms == null) return 75
    try {
        ms = ms.toInteger()
    } catch (e) {
        ms = 75
    }
    return Math.max(0, Math.min(2000, ms))
}

def lightControlConfigJsonFragment() {
    def out = new StringBuilder()
    out << ",\"lightControlDisableMetering\":" << (lightControlDisableMetering == true ? "true" : "false")
    out << ",\"lightControlMeterDelayMs\":" << lightControlMeterDelayMsValue()
    out << ",\"lightControlOnOffOptimization\":" << (lightControlOnOffOptimization == true ? "true" : "false")
    out << ",\"lightControlActivationOptimization\":" << (lightControlActivationOptimization == true ? "true" : "false")
    return out.toString()
}

def snapshotScopeKey(scope, roomId) {
    if (scope == "house") return "house"
    if (scope == "room") {
        def rid = roomId?.toString()?.trim()
        if (!rid) return null
        return "room:${rid}"
    }
    return null
}

def lightsInScope(scope, roomId) {
    if (!lights) return []
    def roomsList = app.getRooms() ?: []
    if (scope == "house") return lights.collect()
    if (scope != "room") return []
    def rid = roomId?.toString()?.trim()
    if (rid == "-1") {
        return lights.findAll { d ->
            def roomName = null
            try { roomName = d.getRoomName() } catch (e) { roomName = null }
            if (!roomName) return true
            return !roomsList.find { it.name == roomName }
        }
    }
    def room = null
    try {
        def ridLong = rid.toLong()
        room = roomsList.find { it.id == ridLong }
    } catch (e) {
        room = roomsList.find { it.id.toString() == rid }
    }
    if (!room) return []
    return lights.findAll { d ->
        def roomName = null
        try { roomName = d.getRoomName() } catch (e) { roomName = null }
        return roomName == room.name
    }
}

def captureLightState(d) {
    def m = [:]
    def sw = safeCurrent(d, "switch")
    m.s = (sw == "on") ? 1 : 0
    if (d.hasCapability("SwitchLevel")) {
        def lvl = safeCurrent(d, "level")
        if (lvl != null) {
            try { m.l = lvl.toInteger() } catch (e) {}
        }
    }
    if (d.hasCapability("ColorTemperature")) {
        def k = safeCurrent(d, "colorTemperature")
        if (k != null) {
            try { m.k = k.toInteger() } catch (e) {}
        }
    }
    if (d.hasCapability("ColorControl")) {
        def hue = safeCurrent(d, "hue")
        def sat = safeCurrent(d, "saturation")
        if (hue != null) {
            try { m.h = hue.toInteger() } catch (e) {}
        }
        if (sat != null) {
            try { m.sat = sat.toInteger() } catch (e) {}
        }
    }
    if (d.hasCapability("ColorTemperature") && d.hasCapability("ColorControl")) {
        def cm = safeCurrent(d, "colorMode")
        if (cm) m.cm = cm.toString()
    }
    return m
}

def parseSnapshotsMap() {
    if (!state.snapshotsJson) return [:]
    try {
        return new groovy.json.JsonSlurper().parseText(state.snapshotsJson.toString()) ?: [:]
    } catch (e) {
        return [:]
    }
}

def saveSnapshotsMap(map) {
    state.snapshotsJson = groovy.json.JsonOutput.toJson(map ?: [:])
}

def parseLightCommandJob() {
    if (!state.lightCommandJobJson) return null
    try {
        return new groovy.json.JsonSlurper().parseText(state.lightCommandJobJson.toString())
    } catch (e) {
        return null
    }
}

def saveLightCommandJob(job) {
    state.lightCommandJobJson = groovy.json.JsonOutput.toJson(job)
}

def clearLightCommandJob() {
    state.remove("lightCommandJobJson")
    try { unschedule("lightCommandNextStep") } catch (e) {}
}

def scheduleLightCommandNextStep(delayMs) {
    def ms = delayMs
    if (ms == null) ms = lightControlMeterDelayMsValue()
    try {
        ms = Math.max(1, ms.toInteger())
    } catch (e) {
        ms = 75
    }
    try {
        runInMillis(ms, "lightCommandNextStep")
    } catch (e) {
        def sec = Math.max(1, Math.ceil(ms / 1000.0).toInteger())
        runIn(sec, "lightCommandNextStep")
    }
}

def snapshotsJsonFragment() {
    def map = parseSnapshotsMap()
    def out = new StringBuilder()
    out << ",\"snapshots\":{"
    boolean first = true
    map.each { key, snap ->
        if (!first) out << ","; first = false
        out << jsonStr(key.toString()) << ":{"
        out << "\"ts\":" << (snap?.ts ?: 0)
        def ids = snap?.deviceIds
        def count = (ids instanceof List) ? ids.size() : 0
        out << ",\"count\":" << count
        out << "}"
    }
    out << "}"
    return out.toString()
}

def lightJobJsonFragment() {
    def job = parseLightCommandJob()
    def out = new StringBuilder()
    out << ",\"lightJob\":{"
    if (job && job.index != null && job.total != null && job.index < job.total) {
        out << "\"active\":true"
        out << ",\"kind\":" << jsonStr(job.kind?.toString() ?: "")
        out << ",\"done\":" << job.index
        out << ",\"total\":" << job.total
        out << ",\"failed\":" << (job.failed ?: 0)
        if (job.scope) out << ",\"scope\":" << jsonStr(job.scope.toString())
        if (job.cmd) out << ",\"cmd\":" << jsonStr(job.cmd.toString())
    } else {
        out << "\"active\":false,\"kind\":null,\"done\":0,\"total\":0,\"failed\":0"
    }
    out << "}"
    return out.toString()
}

def shouldSkipOnOffCmd(dev, cmd) {
    if (lightControlOnOffOptimization != true) return false
    def sw = safeCurrent(dev, "switch")?.toString()
    if (cmd == "on" && sw == "on") return true
    if (cmd == "off" && sw == "off") return true
    return false
}

def shouldSkipActivationCmd(dev, cmd, v, snap) {
    if (lightControlActivationOptimization != true || !snap) return false
    switch (cmd) {
        case "setLevel":
            if (snap.l == null) return false
            def lvl = safeCurrent(dev, "level")
            if (lvl == null) return false
            try {
                return Math.abs(lvl.toInteger() - snap.l.toInteger()) <= 1
            } catch (e) { return false }
        case "setCT":
            if (snap.k == null) return false
            def k = safeCurrent(dev, "colorTemperature")
            if (k == null) return false
            try {
                return Math.abs(k.toInteger() - snap.k.toInteger()) <= 25
            } catch (e) { return false }
        case "setColor":
            if (snap.h == null || snap.sat == null) return false
            def hue = safeCurrent(dev, "hue")
            def sat = safeCurrent(dev, "saturation")
            if (hue == null || sat == null) return false
            try {
                return Math.abs(hue.toInteger() - snap.h.toInteger()) <= 2 &&
                    Math.abs(sat.toInteger() - snap.sat.toInteger()) <= 2
            } catch (e) { return false }
        default:
            return false
    }
}

def shouldSkipLightCmd(dev, cmd, v, snap) {
    if (cmd == "on" || cmd == "off") return shouldSkipOnOffCmd(dev, cmd)
    return shouldSkipActivationCmd(dev, cmd, v, snap)
}

def buildBulkSteps(cmd, scopeDevices) {
    def steps = []
    for (d in scopeDevices) {
        if (shouldSkipOnOffCmd(d, cmd)) continue
        steps << [id: d.id, cmds: [[cmd, null]]]
    }
    return steps
}

def buildRestoreSteps(devicesMap, deviceIds) {
    def offSteps = []
    def onSteps = []
    for (id in deviceIds) {
        def key = id.toString()
        def snap = devicesMap[key]
        if (!snap) continue
        def dev = lights?.find { it.id.toString() == key }
        if (!dev) continue
        def step = buildRestoreDeviceStep(dev, snap)
        if (step) {
            if (snap.s == 0) offSteps << step
            else onSteps << step
        }
    }
    return offSteps + onSteps
}

def buildRestoreDeviceStep(dev, snap) {
    def cmds = []
    def snapCopy = [
        s: snap.s, l: snap.l, k: snap.k, h: snap.h, sat: snap.sat, cm: snap.cm
    ]
    if (snap.s == 0) {
        if (!shouldSkipOnOffCmd(dev, "off")) cmds << ["off", null]
        if (cmds.isEmpty()) return null
        return [id: dev.id, cmds: cmds, snap: snapCopy]
    }
    if (!shouldSkipOnOffCmd(dev, "on")) cmds << ["on", null]
    if (snap.l != null && dev.hasCapability("SwitchLevel")) {
        cmds << ["setLevel", snap.l]
    }
    def cm = snap.cm?.toString()
    if (snap.k != null && dev.hasCapability("ColorTemperature") && (!cm || cm.equalsIgnoreCase("CT"))) {
        cmds << ["setCT", snap.k]
    }
    if (snap.h != null && snap.sat != null && dev.hasCapability("ColorControl") && (!cm || cm.equalsIgnoreCase("RGB"))) {
        cmds << ["setColor", "${snap.h},${snap.sat}"]
    }
    if (cmds.isEmpty()) return null
    // Drop activation-only cmds that optimization would skip; keep on if present
    def filtered = []
    for (pair in cmds) {
        def c = pair[0]
        def v = pair.size() > 1 ? pair[1] : null
        if (!shouldSkipLightCmd(dev, c, v, snapCopy)) filtered << pair
    }
    if (filtered.isEmpty()) return null
    return [id: dev.id, cmds: filtered, snap: snapCopy]
}

// Steps an earlier command has not reached yet. The new command replaces them only for
// the lights it covers, so turning off a second room does not strand the first.
def pendingLightSteps(job, scopeIds) {
    if (!(job?.steps instanceof List)) return []
    def covered = new HashSet((scopeIds ?: []).collect { it.toString() })
    return job.steps.drop((job.index ?: 0) as Integer).findAll { !covered.contains(it?.id?.toString()) }
}

def enqueueLightCommandJob(kind, newSteps, meta, scopeIds) {
    def prior = parseLightCommandJob()
    def pending = pendingLightSteps(prior, scopeIds)
    clearLightCommandJob()
    def added = newSteps ?: []
    def steps = pending + added
    if (steps.isEmpty()) {
        return [ok: true, async: false, total: 0]
    }
    def job = [
        kind: kind,
        index: 0,
        total: steps.size(),
        failed: pending ? (prior.failed ?: 0) : 0,
        steps: steps
    ]
    if (meta) job.putAll(meta)
    saveLightCommandJob(job)
    logDbg("async light job — ${kind ?: 'bulk'} ${steps.size()} steps")
    lightCommandNextStep()
    return [ok: true, async: !added.isEmpty(), total: added.size()]
}

def lightCommandNextStep() {
    def job = parseLightCommandJob()
    if (!job || job.steps == null) {
        clearLightCommandJob()
        return
    }
    def idx = job.index ?: 0
    if (idx >= job.steps.size()) {
        def failed = job.failed ?: 0
        if (failed > 0) {
            log.warn "mDash Tablet: async light job — ${failed} failed of ${job.total ?: job.steps.size()}"
        }
        clearLightCommandJob()
        return
    }
    def step = job.steps[idx]
    def dev = lights?.find { it.id.toString() == step.id.toString() }
    if (dev && step.cmds) {
        def snap = step.snap
        for (pair in step.cmds) {
            def c = pair[0]
            def v = pair.size() > 1 ? pair[1] : null
            if (shouldSkipLightCmd(dev, c, v, snap)) continue
            try {
                // A saved color temperature came from this bulb, so it is not held to the slider's range.
                if (snap && c == "setCT" && v != null) dev.setColorTemperature(v.toInteger())
                else runLightCmd(dev, c, v)
            } catch (e) {
                job.failed = (job.failed ?: 0) + 1
                logCmdFailure(dev, c, v, e.message ?: e.toString())
            }
        }
    }
    job.index = idx + 1
    if (job.index >= job.steps.size()) {
        def failed = job.failed ?: 0
        if (failed > 0) {
            log.warn "mDash Tablet: async light job — ${failed} failed of ${job.total ?: job.steps.size()}"
        }
        clearLightCommandJob()
        return
    }
    saveLightCommandJob(job)
    scheduleLightCommandNextStep(lightControlMeterDelayMsValue())
}

def renderAsyncEnqueueResult(result, extra) {
    def out = new StringBuilder()
    out << "{\"ok\":" << (result.ok ? "true" : "false")
    out << ",\"async\":" << (result.async ? "true" : "false")
    out << ",\"total\":" << (result.total ?: 0)
    if (extra) {
        extra.each { k, v ->
            if (v == null) out << ",\"${k}\":null"
            else if (v instanceof Number) out << ",\"${k}\":" << v
            else out << ",\"${k}\":" << jsonStr(v.toString())
        }
    }
    out << "}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

def parseScopeParams(body) {
    def scope = body?.scope ?: params?.scope
    def roomId = body?.containsKey("roomId") ? body.roomId : params?.roomId
    scope = scope?.toString()?.trim()
    if (!scope) return [error: "missing scope"]
    if (scope != "house" && scope != "room") return [error: "invalid scope"]
    if (scope == "room" && roomId == null) return [error: "missing roomId"]
    return [scope: scope, roomId: roomId]
}

def snapshotSaveGet() {
    def body = [scope: params?.scope, roomId: params?.roomId]
    return snapshotSaveFromParams(body)
}

def snapshotSave() {
    return snapshotSaveFromParams(parseRequestJson())
}

def snapshotSaveFromParams(body) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def parsed = parseScopeParams(body ?: [:])
    if (parsed.error) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(parsed.error)}}", 400)
    }
    def key = snapshotScopeKey(parsed.scope, parsed.roomId)
    if (!key) {
        return renderJsonNoStore( '{"ok":false,"error":"invalid scope"}', 400)
    }
    def scopeDevices = lightsInScope(parsed.scope, parsed.roomId)
    def deviceIds = []
    def devicesMap = [:]
    for (d in scopeDevices) {
        deviceIds << d.id
        devicesMap[d.id.toString()] = captureLightState(d)
    }
    def ts = now()
    def snap = [ts: ts, deviceIds: deviceIds, devices: devicesMap]
    def all = parseSnapshotsMap()
    all[key] = snap
    saveSnapshotsMap(all)
    return renderJsonNoStore(withAuthJson("{\"ok\":true,\"ts\":${ts},\"count\":${deviceIds.size()},\"scope\":${jsonStr(key)}}"), 200)
}

def snapshotRestoreGet() {
    def body = [scope: params?.scope, roomId: params?.roomId]
    return snapshotRestoreFromParams(body)
}

def snapshotRestore() {
    return snapshotRestoreFromParams(parseRequestJson())
}

def snapshotRestoreFromParams(body) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def parsed = parseScopeParams(body ?: [:])
    if (parsed.error) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(parsed.error)}}", 400)
    }
    def key = snapshotScopeKey(parsed.scope, parsed.roomId)
    if (!key) {
        return renderJsonNoStore( '{"ok":false,"error":"invalid scope"}', 400)
    }
    def all = parseSnapshotsMap()
    def snap = all[key]
    if (!snap) {
        return renderJsonNoStore( '{"ok":false,"error":"no snapshot"}', 404)
    }
    def deviceIds = snap.deviceIds ?: []
    def devicesMap = snap.devices ?: [:]
    def steps = buildRestoreSteps(devicesMap, deviceIds)
    def result = enqueueLightCommandJob("restore", steps, [scope: key], deviceIds)
    return renderAsyncEnqueueResult(result, [scope: key])
}

def snapshotStatus() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def job = parseLightCommandJob()
    def out = new StringBuilder()
    out << "{\"ok\":true"
    if (job && job.index != null && job.total != null && job.index < job.total) {
        out << ",\"restoring\":true"
        out << ",\"kind\":" << jsonStr(job.kind?.toString() ?: "")
        out << ",\"done\":" << job.index
        out << ",\"total\":" << job.total
        out << ",\"failed\":" << (job.failed ?: 0)
        if (job.scope) out << ",\"scope\":" << jsonStr(job.scope.toString())
    } else {
        out << ",\"restoring\":false,\"done\":0,\"total\":0,\"failed\":0"
    }
    out << "}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

def lightsBulkGet() {
    def body = [cmd: params?.cmd, scope: params?.scope, roomId: params?.roomId]
    return lightsBulkFromParams(body)
}

def lightsBulk() {
    return lightsBulkFromParams(parseRequestJson())
}

def lightsBulkFromParams(body) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def cmd = body?.cmd ?: params?.cmd
    cmd = cmd?.toString()?.trim()
    if (cmd != "on" && cmd != "off") {
        return renderJsonNoStore( '{"ok":false,"error":"invalid cmd"}', 400)
    }
    def parsed = parseScopeParams(body ?: [:])
    if (parsed.error) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(parsed.error)}}", 400)
    }
    def scopeDevices = lightsInScope(parsed.scope, parsed.roomId)
    def steps = buildBulkSteps(cmd, scopeDevices)
    jfnTold(scopeDevices.collect { it.id }, cmd)
    def result = enqueueLightCommandJob("bulk", steps, [scope: parsed.scope, cmd: cmd, roomId: parsed.roomId], scopeDevices.collect { it.id })
    return renderAsyncEnqueueResult(result, [cmd: cmd, scope: parsed.scope])
}

// ---------------------------------------------------------------------------
// Room order (state.roomOrder — synced across devices)
// ---------------------------------------------------------------------------
def parseRoomOrderState() {
    if (!state.roomOrder) return []
    try {
        return state.roomOrder.split(",").collect { it.trim() }.findAll { it }.collect { it.toInteger() }
    } catch (e) {
        return []
    }
}

def roomOrderJsonFragment() {
    def ids = parseRoomOrderState()
    def out = new StringBuilder()
    out << ",\"roomOrder\":["
    boolean first = true
    for (id in ids) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "]"
    return out.toString()
}

def validRoomIdSet() {
    def set = new HashSet()
    set.add("-1")
    def roomsList = app.getRooms() ?: []
    for (r in roomsList) set.add(r.id.toString())
    return set
}

def saveRoomOrderGet() {
    def orderStr = params?.order
    if (!orderStr?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    def order = orderStr.split(",").collect { it.trim() }.findAll { it }
    return saveRoomOrderFromList(order)
}

def saveRoomOrder() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def order = body?.order
    return saveRoomOrderFromList(order)
}

def saveRoomOrderFromList(order) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!(order instanceof List) || order.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    def valid = validRoomIdSet()
    def validated = []
    def seen = new HashSet()
    for (item in order) {
        def key
        try {
            key = (item instanceof Number) ? item.longValue().toString() : item.toString().trim()
        } catch (e) { continue }
        if (!key || !valid.contains(key)) continue
        if (seen.contains(key)) continue
        seen.add(key)
        validated << (key == "-1" ? -1 : key.toLong())
    }
    if (validated.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"empty order"}', 400)
    }
    state.roomOrder = validated.join(",")
    def out = new StringBuilder()
    out << "{\"ok\":true,\"order\":["
    boolean first = true
    for (id in validated) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "]}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

// ---------------------------------------------------------------------------
// Room cards: the order and sizes of the cards on a room's page, for every tablet.
// state.roomCardsJson is {"<room id>": ["l12:1x2", ...]}: a letter for the kind of card, the
// device id, then columns x rows. A room without an entry shows its devices by kind.
// ---------------------------------------------------------------------------
def parseRoomCardsState() {
    if (!state.roomCardsJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.roomCardsJson.toString())
        return (parsed instanceof Map) ? parsed : [:]
    } catch (e) {
        return [:]
    }
}

def roomCardsJsonFragment() {
    return ',"roomCards":' + (state.roomCardsJson ? state.roomCardsJson.toString() : "{}")
}

def saveRoomCards() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = parseRequestJson()
    def room = (body instanceof Map) ? body.room?.toString() : null
    def valid = validRoomIdSet()
    if (!room || !valid.contains(room) || !(body.cards instanceof List)) {
        return renderJsonNoStore('{"ok":false,"error":"missing room or cards"}', 400)
    }
    def cards = []
    def seen = new HashSet()
    for (item in body.cards) {
        def text = item?.toString() ?: ""
        if (!(text ==~ /[a-z][0-9]{1,10}:[1-6]x[1-4]/)) continue
        if (!seen.add(text.split(":")[0])) continue
        cards << text
        if (cards.size() >= 300) break
    }
    // Rooms that were deleted on the hub go with the next save.
    def next = [:]
    for (entry in parseRoomCardsState()) {
        def key = entry.key?.toString()
        if (key != room && valid.contains(key)) next[key] = entry.value
    }
    if (cards) next[room] = cards
    state.roomCardsJson = groovy.json.JsonOutput.toJson(next)
    return renderJsonNoStore(withAuthJson('{"ok":true,"cards":' + groovy.json.JsonOutput.toJson(cards) + '}'), 200)
}

// ---------------------------------------------------------------------------
// Nav order (state.navOrder — synced across devices)
// ---------------------------------------------------------------------------
def validNavKeySet() {
    return ["rooms", "lights", "locks", "scenes", "hub-mode", "security", "blinds", "fans", "outlets", "scheduling", "sensors", "thermostats", "music", "cameras", "favorites", "calendar", "synagogue"] as Set
}

def cameraGo2rtcServerBase(dev) {
    def snap = safeCurrent(dev, "snapshotUrl")
    if (snap == null) snap = safeCurrent(dev, "image")
    if (snap == null) return null
    def s = snap.toString().trim()
    if (!s) return null
    try {
        def qIdx = s.indexOf("?")
        def base = qIdx >= 0 ? s.substring(0, qIdx) : s
        if (base.endsWith("/api/frame.jpeg")) {
            base = base.substring(0, base.length() - "/api/frame.jpeg".length())
        } else {
            base = base.replaceAll(/\\/api\\/frame\\.jpeg.*$/, "")
        }
        if (base.endsWith("/")) base = base.substring(0, base.length() - 1)
        return base ?: null
    } catch (e) {
        return null
    }
}

def cameraStreamNameFromSnapshot(dev) {
    def snap = safeCurrent(dev, "snapshotUrl")
    if (snap == null) snap = safeCurrent(dev, "image")
    if (snap == null) return null
    def s = snap.toString().trim()
    if (!s) return null
    try {
        def qIdx = s.indexOf("?")
        def q = qIdx >= 0 ? s.substring(qIdx + 1) : ""
        for (part in q.split("&")) {
            if (part.startsWith("src=")) {
                return URLDecoder.decode(part.substring(4), "UTF-8")
            }
        }
    } catch (e) { }
    def sn = safeCurrent(dev, "streamName")
    return sn ? sn.toString().trim() : null
}

def cameraParseStreamRoles(dev) {
    def raw = safeCurrent(dev, "streamRoles")
    if (!raw) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(raw.toString())
        if (parsed instanceof Map) {
            Map out = [:]
            parsed.each { k, v ->
                if (v) out[k.toString().toLowerCase()] = v.toString()
            }
            return out
        }
    } catch (e) { }
    return [:]
}

def cameraPickRoleName(roles, order) {
    for (role in order) {
        if (roles[role]) return roles[role]
    }
    return null
}

def cameraWebrtcEmbedUrl(dev, String streamName) {
    if (!streamName) return null
    def base = cameraGo2rtcServerBase(dev)
    if (!base) return null
    // webrtc.html + media=video+audio: audio track available; go2rtc player starts muted (unmute in iframe controls).
    return base + "/webrtc.html?src=" + URLEncoder.encode(streamName, "UTF-8") + "&media=video+audio"
}

def cameraStreamUrls(dev) {
    Map roles = cameraParseStreamRoles(dev)
    String mainName = cameraPickRoleName(roles, ['main', 'high', 'hd'])
    String loName = cameraPickRoleName(roles, ['sub', 'low', 'sd'])
    String fallback = cameraStreamNameFromSnapshot(dev)
    if (!mainName) mainName = fallback
    if (!loName) loName = mainName ?: fallback
    if (!mainName) mainName = loName
    String u = cameraWebrtcEmbedUrl(dev, loName)
    if (!u) return null
    String uh = cameraWebrtcEmbedUrl(dev, mainName)
    if (uh == u) uh = null
    return [u: u, uh: uh]
}

def allCameraDevices() {
    def out = []
    def seen = [:]
    for (list in [cameras, rtspCameras]) {
        for (d in asDeviceList(list)) {
            if (d == null) continue
            def key = null
            try { key = d.id?.toString() } catch (e) { key = null }
            if (!key || seen[key]) continue
            seen[key] = true
            out << d
        }
    }
    return out
}

def rtspCameraIdSet() {
    def set = new HashSet()
    for (d in asDeviceList(rtspCameras)) {
        try { set.add(d.id.toString()) } catch (e) {}
    }
    return set
}

def cameraRtspMjpegUrl(dev) {
    def urlRaw = safeCurrent(dev, "imageUrl")
    if (urlRaw == null) return null
    def url = urlRaw.toString().trim()
    if (!url) return null
    def expected = "/hub2/videoStream/${dev.id}.mjpg"
    try {
        def path
        if (url.startsWith("http://") || url.startsWith("https://")) {
            path = new java.net.URI(url).path
        } else {
            path = url.split("\\?", 2)[0]
        }
        return path == expected ? expected : null
    } catch (e) {
        return null
    }
}

def cameraRtspStreamUrls(dev) {
    def u = cameraRtspMjpegUrl(dev)
    return u ? [u: u, t: "mjpg"] : null
}

def parseNavOrderState() {
    if (!state.navOrder) return []
    try {
        return state.navOrder.split(",").collect { it.trim() }.findAll { it }
    } catch (e) {
        return []
    }
}

def navOrderJsonFragment() {
    def keys = parseNavOrderState()
    def out = new StringBuilder()
    out << ",\"navOrder\":["
    boolean first = true
    for (key in keys) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]"
    return out.toString()
}

def saveNavOrderGet() {
    def orderStr = params?.order
    if (!orderStr?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    def order = orderStr.split(",").collect { it.trim() }.findAll { it }
    return saveNavOrderFromList(order)
}

def saveNavOrder() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def order = body?.order
    return saveNavOrderFromList(order)
}

def saveNavOrderFromList(order) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!(order instanceof List) || order.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    def valid = validNavKeySet()
    def validated = []
    def seen = new HashSet()
    for (item in order) {
        def key = item?.toString()?.trim()
        if (!key || !valid.contains(key)) continue
        if (seen.contains(key)) continue
        seen.add(key)
        validated << key
    }
    if (validated.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"empty order"}', 400)
    }
    state.navOrder = validated.join(",")
    def out = new StringBuilder()
    out << "{\"ok\":true,\"order\":["
    boolean first = true
    for (key in validated) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

// ---------------------------------------------------------------------------
// Numeric device-id order (cameras, thermostats — synced across devices)
// ---------------------------------------------------------------------------
def parseNumericIdOrderState(raw) {
    if (!raw) return []
    try {
        return raw.toString().split(",").collect { it.trim() }.findAll { it }.collect { it.toLong() }
    } catch (e) {
        return []
    }
}

def numericIdOrderJsonFragment(ids, jsonKey) {
    def out = new StringBuilder()
    out << ",\"" << jsonKey << "\":["
    boolean first = true
    for (id in ids) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "]"
    return out.toString()
}

def parseOrderParamList() {
    def orderStr = params?.order
    if (!orderStr?.trim()) return null
    return orderStr.split(",").collect { it.trim() }.findAll { it }
}

def parseOrderBodyList() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    return body?.order
}

def validateNumericIdOrder(order, valid) {
    if (!(order instanceof List) || order.isEmpty()) return null
    def validated = []
    def seen = new HashSet()
    for (item in order) {
        def key
        try {
            key = (item instanceof Number) ? item.longValue().toString() : item.toString().trim()
        } catch (e) { continue }
        if (!key || !valid.contains(key)) continue
        if (seen.contains(key)) continue
        seen.add(key)
        validated << key.toLong()
    }
    return validated
}

def renderNumericIdOrderResult(validated) {
    if (validated == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    if (validated.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"empty order"}', 400)
    }
    def out = new StringBuilder()
    out << "{\"ok\":true,\"order\":["
    boolean first = true
    for (id in validated) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "]}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

// ---------------------------------------------------------------------------
// Camera order (state.cameraOrder — synced across devices)
// ---------------------------------------------------------------------------
def parseCameraOrderState() {
    return parseNumericIdOrderState(state.cameraOrder)
}

def cameraOrderJsonFragment() {
    return numericIdOrderJsonFragment(parseCameraOrderState(), "cameraOrder")
}

def validCameraIdSet() {
    def set = new HashSet()
    for (d in allCameraDevices()) {
        try { set.add(d.id.toString()) } catch (e) {}
    }
    return set
}

def orderedCamerasList() {
    def list = allCameraDevices()
    if (!list) return []
    def order = parseCameraOrderState()
    if (!order) return list
    def byId = [:]
    for (d in list) byId[d.id.toString()] = d
    def result = []
    def seen = new HashSet()
    for (id in order) {
        def key = id.toString()
        if (byId[key]) {
            result << byId[key]
            seen.add(key)
        }
    }
    for (d in list) {
        if (!seen.contains(d.id.toString())) result << d
    }
    return result
}

def saveCameraOrderGet() {
    def order = parseOrderParamList()
    if (order == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    return saveCameraOrderFromList(order)
}

def saveCameraOrder() {
    return saveCameraOrderFromList(parseOrderBodyList())
}

def saveCameraOrderFromList(order) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def validated = validateNumericIdOrder(order, validCameraIdSet())
    if (validated == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    if (validated.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"empty order"}', 400)
    }
    state.cameraOrder = validated.join(",")
    return renderNumericIdOrderResult(validated)
}

// ---------------------------------------------------------------------------
// Thermostat order (state.thermostatOrder — synced across devices)
// ---------------------------------------------------------------------------
def parseThermostatOrderState() {
    return parseNumericIdOrderState(state.thermostatOrder)
}

def thermostatOrderJsonFragment() {
    return numericIdOrderJsonFragment(parseThermostatOrderState(), "thermostatOrder")
}

def validThermostatIdSet() {
    def set = new HashSet()
    for (d in allThermostats()) {
        try { set.add(d.id.toString()) } catch (e) {}
    }
    return set
}

def saveThermostatOrderGet() {
    def order = parseOrderParamList()
    if (order == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    return saveThermostatOrderFromList(order)
}

def saveThermostatOrder() {
    return saveThermostatOrderFromList(parseOrderBodyList())
}

def saveThermostatOrderFromList(order) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def validated = validateNumericIdOrder(order, validThermostatIdSet())
    if (validated == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing order"}', 400)
    }
    if (validated.isEmpty()) {
        return renderJsonNoStore( '{"ok":false,"error":"empty order"}', 400)
    }
    state.thermostatOrder = validated.join(",")
    return renderNumericIdOrderResult(validated)
}

// ---------------------------------------------------------------------------
// Hub mode, scenes, favorites
// ---------------------------------------------------------------------------
def parseFavoritesState() {
    if (!state.favorites) return []
    try {
        return state.favorites.split(",").collect { it.trim() }.findAll { it }.collect { it.toLong() }
    } catch (e) {
        return []
    }
}

def favoritesJsonFragment() {
    def ids = parseFavoritesState()
    def out = new StringBuilder()
    out << ",\"favorites\":["
    boolean first = true
    for (id in ids) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "]"
    out << favoriteSizesJsonFragment()
    out << htmlTileSizesJsonFragment()
    out << htmlTileZoomsJsonFragment()
    out << htmlTileTitlesJsonFragment()
    out << embedCardsJsonFragment()
    out << timeCardsJsonFragment()
    out << notificationCardsJsonFragment()
    out << widgetSizesJsonFragment()
    out << favoritesLayoutJsonFragment()
    return out.toString()
}

// ---------------------------------------------------------------------------
// Favorites embed cards + time cards + mixed layout (device + embed + time)
// ---------------------------------------------------------------------------
def maxEmbedCards() { return 12 }
def maxTimeCards() { return 12 }
def maxNotificationCards() { return 12 }
def maxEmbedTitleLen() { return 80 }
def maxEmbedUrlLen() { return 4096 }
def maxEmbedCardsStateBytes() { return 32768 }
def maxTimeCardsStateBytes() { return 8192 }
def maxNotificationCardsStateBytes() { return 8192 }
def embedSizePresetSet() { return ["compact", "standard", "wide", "square", "portrait", "full", "tall", "large", "viewport"] as Set }
def timeSizePresetSet() { return ["compact", "standard", "square", "wide", "tall", "large"] as Set }
def notificationSizePresetSet() { return ["compact", "standard", "square", "wide", "tall", "large", "full", "viewport"] as Set }
def timeStyleSet() { return ["time", "time_seconds", "time_date"] as Set }

def parseEmbedCardsState() {
    if (!state.embedCardsJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.embedCardsJson.toString())
        if (!(parsed instanceof List)) return []
        def out = []
        def seen = new HashSet()
        for (item in parsed) {
            if (!(item instanceof Map)) continue
            def id = item.id?.toString()?.trim()
            def url = validateHttpsEmbedUrl(item.url)
            if (!id || !id.startsWith("e_") || !url || seen.contains(id)) continue
            seen.add(id)
            def title = normalizeEmbedTitle(item.title, url)
            def size = item.size?.toString()?.trim()
            if (!embedSizePresetSet().contains(size)) size = "tall"
            out << [id: id, title: title, url: url, size: size]
            if (out.size() >= maxEmbedCards()) break
        }
        return out
    } catch (e) {
        return []
    }
}

def parseTimeCardsState() {
    if (!state.timeCardsJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.timeCardsJson.toString())
        if (!(parsed instanceof List)) return []
        def out = []
        def seen = new HashSet()
        for (item in parsed) {
            if (!(item instanceof Map)) continue
            def id = item.id?.toString()?.trim()
            if (!id || !id.startsWith("t_") || seen.contains(id)) continue
            seen.add(id)
            def style = item.style?.toString()?.trim()
            if (!timeStyleSet().contains(style)) style = "time"
            def size = item.size?.toString()?.trim()
            if (!timeSizePresetSet().contains(size)) size = "square"
            out << [id: id, style: style, size: size]
            if (out.size() >= maxTimeCards()) break
        }
        return out
    } catch (e) {
        return []
    }
}

def parseNotificationCardsState() {
    if (!state.notificationCardsJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.notificationCardsJson.toString())
        if (!(parsed instanceof List)) return []
        def out = []
        def seen = new HashSet()
        for (item in parsed) {
            if (!(item instanceof Map)) continue
            def id = item.id?.toString()?.trim()
            if (!id || !id.startsWith("n_") || seen.contains(id)) continue
            seen.add(id)
            def size = item.size?.toString()?.trim()
            if (!notificationSizePresetSet().contains(size)) size = "tall"
            out << [id: id, size: size]
            if (out.size() >= maxNotificationCards()) break
        }
        return out
    } catch (e) {
        return []
    }
}

def parseFavoritesLayoutState() {
    if (!state.favoritesLayoutJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.favoritesLayoutJson.toString())
        if (!(parsed instanceof List)) return []
        return parsed.collect { it?.toString()?.trim() }.findAll { it }
    } catch (e) {
        return []
    }
}

def deviceLayoutKey(id) { return "d:" + id.toString() }
def htmlLayoutKey(deviceId, attribute) { return "h:" + deviceId.toString() + ":" + attribute.toString() }

def maxHtmlAttrBytes() { return 8192 }
def maxHtmlAttrsPerGenericDevice() { return 6 }
def htmlSizePresetSet() { return ["compact", "standard", "wide", "square", "portrait", "full", "tall", "large", "viewport"] as Set }
def htmlZoomPresetSet() { return [50, 75, 100, 125, 150] as Set }
def htmlNamedAttrs() { return ["html", "tile", "iframe"] as Set }

def isTileBuilderStorageDevice(d) {
    try {
        def tn = (d?.typeName ?: "").toString().toLowerCase()
        return tn.contains("tile builder storage")
    } catch (e) {
        return false
    }
}

def looksLikeDashboardHtml(raw) {
    def s = raw?.toString() ?: ""
    if (s.length() < 8) return false
    def lower = s.toLowerCase()
    return lower.contains("<div") || lower.contains("<table") || lower.contains("<style") || lower.contains("<iframe") ||
        lower.contains("[div") || lower.contains("[table") || lower.contains("[style") || lower.contains("[iframe")
}

def sanitizeHtmlForDashboard(raw) {
    if (raw == null) return null
    ensureDashboardPollCaches()
    def original = raw.toString()
    def cached = HTML_SANITIZED.get(original)
    if (cached instanceof String) return cached
    def s = original
    s = s.replaceAll(/(?is)<script\b[^>]*>.*?<\/script>/, "")
    s = s.replaceAll(/(?is)<script\b[^>]*\/?>/, "")
    s = s.replaceAll(/(?i)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/, "")
    s = s.replaceAll(/(?i)(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/, '$1=$2#$2')
    s = s.replaceAll(/(?is)<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/, "")
    if (HTML_SANITIZED.size() > 40) HTML_SANITIZED.clear()
    HTML_SANITIZED.put(original, s)
    return s
}

def parseTileDescriptionsMap(d) {
    // Only works when a driver publishes tileDescriptions as a device attribute (not Tile Builder state).
    def out = [:]
    try {
        def raw = safeCurrent(d, "tileDescriptions")
        if (raw == null) return out
        def parsed = new groovy.json.JsonSlurper().parseText(raw.toString())
        if (!(parsed instanceof Map)) return out
        for (entry in parsed) {
            def key = entry.key?.toString()?.trim()
            def val = entry.value?.toString()?.trim()
            if (!key || !val || val == "None") continue
            out[key] = val
        }
    } catch (e) {}
    return out
}

def tileBuilderDescriptions(d) {
    // Best-effort: Tile Builder stores descriptions in driver state; getTileList() may not
    // return data to arbitrary SmartApps. mDash title overrides are the reliable path.
    def map = [:]
    try {
        def list = d.getTileList()
        if (list instanceof List) {
            for (item in list) {
                def s = item?.toString() ?: ""
                def m = (s =~ /^(tile\d+)\s*:\s*(.*?)\s*:\s*\(/)
                if (m.find()) {
                    def desc = m.group(2)?.trim()
                    if (desc && desc != "None") map[m.group(1)] = desc
                }
            }
        }
    } catch (e) {}
    return map
}

def mergeTileDescriptionMaps(primary, secondary) {
    def out = [:]
    if (secondary instanceof Map) {
        for (entry in secondary) out[entry.key] = entry.value
    }
    if (primary instanceof Map) {
        for (entry in primary) out[entry.key] = entry.value
    }
    return out
}

def resolveHtmlTileTitle(descMap, attr, fallback) {
    def key = attr?.toString()
    if (key && descMap instanceof Map) {
        def fromMap = descMap[key]?.toString()?.trim()
        if (fromMap && fromMap != "None") return fromMap
    }
    def fb = fallback?.toString()?.trim()
    return fb ?: key ?: "HTML"
}

def htmlTileWantsBody(tileId, includeHtmlBodies, activeIds) {
    if (!includeHtmlBodies) return false
    if (activeIds == null) return true
    return activeIds.contains(tileId)
}

def discoverHtmlTilesForDevice(d, includeHtmlBodies = false, activeIds = null) {
    def out = []
    if (!d) return out
    def deviceName = pollDisplayName(d)?.toString() ?: ("Device " + d.id)
    def deviceId = d.id
    if (isTileBuilderStorageDevice(d)) {
        def descs = mergeTileDescriptionMaps(parseTileDescriptionsMap(d), tileBuilderDescriptions(d))
        for (i in 1..26) {
            def attr = "tile" + i
            def val = safeCurrent(d, attr)
            if (val == null) continue
            def vs = val.toString()
            if (vs.trim() == "") continue
            def title = resolveHtmlTileTitle(descs, attr, "Tile " + i)
            def id = deviceId.toString() + ":" + attr
            def entry = [id: id, deviceId: deviceId, attribute: attr, title: title]
            // Keep HTML strings only for favorited/active tiles — avoids retaining large inactive bodies every /data poll.
            if (htmlTileWantsBody(id, includeHtmlBodies, activeIds)) entry.html = vs
            out << entry
        }
        return out
    }
    def descs = parseTileDescriptionsMap(d)
    def seen = new HashSet()
    def named = htmlNamedAttrs()
    try {
        def states = deviceCurrentStates(d) ?: []
        for (st in states) {
            def nm = st?.name?.toString()
            if (!nm) continue
            def low = nm.toLowerCase()
            if (low == "roomscss" || low == "alignroomtilescss" || low == "emptyattribute" || low == "tiledescriptions") continue
            def val = st?.value
            if (val == null) continue
            def vs = val.toString()
            if (vs.trim() == "") continue
            if (!(named.contains(low) || looksLikeDashboardHtml(vs))) continue
            if (seen.contains(nm)) continue
            seen.add(nm)
            def id = deviceId.toString() + ":" + nm
            def entry = [id: id, deviceId: deviceId, attribute: nm, title: resolveHtmlTileTitle(descs, nm, nm)]
            if (htmlTileWantsBody(id, includeHtmlBodies, activeIds)) entry.html = vs
            out << entry
            if (out.size() >= maxHtmlAttrsPerGenericDevice()) break
        }
    } catch (e) {}
    if (out.size() == 1) {
        if (!descs[out[0].attribute]) out[0].title = deviceName
    } else {
        for (t in out) {
            if (!descs[t.attribute]) t.title = deviceName + " — " + t.attribute
        }
    }
    return out
}

def activeHtmlLayoutIds(preferredLayout = null) {
    def source = preferredLayout != null ? preferredLayout : parseFavoritesLayoutState()
    def out = new HashSet()
    for (raw in source) {
        def parsed = parseHtmlLayoutKey(raw)
        if (parsed?.id) out.add(parsed.id)
    }
    return out
}

def discoverHtmlTileCatalog(includeHtmlBodies = false, activeIds = null) {
    def out = []
    def devices = htmlTileDevices ?: []
    def active = null
    if (activeIds instanceof Set) active = activeIds
    else if (activeIds instanceof Collection) active = new HashSet(activeIds)
    def sizes = parseHtmlTileSizesState()
    def zooms = parseHtmlTileZoomsState()
    def titles = parseHtmlTileTitlesState()
    for (d in devices) {
        def tiles = discoverHtmlTilesForDevice(d, includeHtmlBodies, active)
        def roomsCss = null
        def alignCss = null
        def needsCss = false
        if (includeHtmlBodies && isTileBuilderStorageDevice(d)) {
            for (t in tiles) {
                if (t.html != null) { needsCss = true; break }
            }
            if (needsCss) {
                roomsCss = safeCurrent(d, "roomsCSS")
                alignCss = safeCurrent(d, "alignRoomTilesCSS")
            }
        }
        for (t in tiles) {
            def liveTitle = t.title?.toString()?.trim() ?: ""
            def override = titles[t.id]
            def displayTitle = liveTitle
            if (override && override != liveTitle) displayTitle = override
            def entry = [
                id: t.id,
                deviceId: t.deviceId,
                attribute: t.attribute,
                title: displayTitle,
                liveTitle: liveTitle,
                size: (sizes[t.id] ?: "tall"),
                zoom: (zooms[t.id] ?: 100)
            ]
            if (t.html != null) {
                def raw = t.html
                if (raw.toString().size() > maxHtmlAttrBytes()) {
                    entry.error = "too_large"
                } else {
                    entry.html = sanitizeHtmlForDashboard(raw)
                    if (roomsCss) entry.roomsCss = roomsCss.toString()
                    if (alignCss) entry.alignCss = alignCss.toString()
                }
            }
            out << entry
        }
    }
    return out
}

def liveHtmlTileTitleMap() {
    def out = [:]
    for (d in asDeviceList(htmlTileDevices)) {
        for (t in discoverHtmlTilesForDevice(d, false, null)) {
            out[t.id] = t.title
        }
    }
    return out
}

def validHtmlTileIdSet() {
    def set = new HashSet()
    for (t in discoverHtmlTileCatalog(false, null)) set.add(t.id)
    return set
}

def parseHtmlTileSizesState() {
    if (!state.htmlTileSizesJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.htmlTileSizesJson.toString())
        if (!(parsed instanceof Map)) return [:]
        def allowed = htmlSizePresetSet()
        def out = [:]
        for (entry in parsed) {
            def k = entry.key?.toString()?.trim()
            def v = entry.value?.toString()?.trim()
            if (!k || !(k ==~ /^\d+:[A-Za-z0-9_.-]+$/)) continue
            if (!allowed.contains(v)) continue
            out[k] = v
        }
        return out
    } catch (e) {
        return [:]
    }
}

def parseHtmlTileZoomsState() {
    if (!state.htmlTileZoomsJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.htmlTileZoomsJson.toString())
        if (!(parsed instanceof Map)) return [:]
        def allowed = htmlZoomPresetSet()
        def out = [:]
        for (entry in parsed) {
            def k = entry.key?.toString()?.trim()
            if (!k || !(k ==~ /^\d+:[A-Za-z0-9_.-]+$/)) continue
            def n = null
            try {
                n = entry.value instanceof Number ? entry.value.toInteger() : Integer.parseInt(entry.value?.toString() ?: "")
            } catch (e) { n = null }
            if (n == null || !allowed.contains(n)) continue
            out[k] = n
        }
        return out
    } catch (e) {
        return [:]
    }
}

def normalizeHtmlTileTitle(raw) {
    def t = raw?.toString()?.trim() ?: ""
    if (!t) return ""
    if (t.length() > maxEmbedTitleLen()) t = t.substring(0, maxEmbedTitleLen()).trim()
    return t
}

def parseHtmlTileTitlesState() {
    if (!state.htmlTileTitlesJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.htmlTileTitlesJson.toString())
        if (!(parsed instanceof Map)) return [:]
        def out = [:]
        for (entry in parsed) {
            def k = entry.key?.toString()?.trim()
            def v = normalizeHtmlTileTitle(entry.value)
            if (!k || !(k ==~ /^\d+:[A-Za-z0-9_.-]+$/) || !v) continue
            out[k] = v
        }
        return out
    } catch (e) {
        return [:]
    }
}

def htmlTilesJsonFragment() {
    def activeIds = activeHtmlLayoutIds()
    def tiles = discoverHtmlTileCatalog(true, activeIds)
    def out = new StringBuilder()
    out << ",\"htmlTiles\":["
    boolean first = true
    for (t in tiles) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(t.id)
        out << ",\"deviceId\":" << t.deviceId
        out << ",\"attribute\":" << jsonStr(t.attribute)
        out << ",\"title\":" << jsonStr(t.title)
        if (t.liveTitle) out << ",\"liveTitle\":" << jsonStr(t.liveTitle)
        out << ",\"size\":" << jsonStr(t.size ?: "tall")
        out << ",\"zoom\":" << (t.zoom != null ? t.zoom : 100)
        if (t.html != null) out << ",\"html\":" << jsonStr(t.html)
        if (t.error) out << ",\"error\":" << jsonStr(t.error)
        if (t.roomsCss) out << ",\"roomsCss\":" << jsonStr(t.roomsCss)
        if (t.alignCss) out << ",\"alignCss\":" << jsonStr(t.alignCss)
        out << "}"
    }
    out << "]"
    return out.toString()
}

def normalizeEmbedLayoutKey(raw) {
    def s = raw?.toString()?.trim()
    if (!s) return null
    if (s == ANNOUNCE_LAYOUT_KEY || s == CALENDAR_LAYOUT_KEY) return s
    if (s.startsWith("d:")) {
        def rest = s.substring(2)
        if (!(rest ==~ /^\d+$/)) return null
        return "d:" + rest
    }
    if (s.startsWith("e:")) {
        def rest = s.substring(2).trim()
        if (!rest) return null
        if (rest.startsWith("e_")) rest = rest.substring(2)
        if (!(rest ==~ /^[A-Za-z0-9_-]+$/)) return null
        return "e:" + rest
    }
    if (s.startsWith("e_")) {
        def rest = s.substring(2)
        if (!(rest ==~ /^[A-Za-z0-9_-]+$/)) return null
        return "e:" + rest
    }
    if (s.startsWith("t:")) {
        def rest = s.substring(2).trim()
        if (!rest) return null
        if (rest.startsWith("t_")) rest = rest.substring(2)
        if (!(rest ==~ /^[A-Za-z0-9_-]+$/)) return null
        return "t:" + rest
    }
    if (s.startsWith("t_")) {
        def rest = s.substring(2)
        if (!(rest ==~ /^[A-Za-z0-9_-]+$/)) return null
        return "t:" + rest
    }
    if (s.startsWith("n:")) {
        def rest = s.substring(2).trim()
        if (!rest) return null
        if (rest.startsWith("n_")) rest = rest.substring(2)
        if (!(rest ==~ /^[A-Za-z0-9_-]+$/)) return null
        return "n:" + rest
    }
    if (s.startsWith("n_")) {
        def rest = s.substring(2)
        if (!(rest ==~ /^[A-Za-z0-9_-]+$/)) return null
        return "n:" + rest
    }
    if (s.startsWith("h:")) {
        def rest = s.substring(2).trim()
        def idx = rest.indexOf(":")
        if (idx <= 0) return null
        def idPart = rest.substring(0, idx)
        def attr = rest.substring(idx + 1).trim()
        if (!(idPart ==~ /^\d+$/)) return null
        if (!(attr ==~ /^[A-Za-z0-9_.-]+$/)) return null
        return "h:" + idPart + ":" + attr
    }
    return null
}

def parseHtmlLayoutKey(raw) {
    def k = normalizeEmbedLayoutKey(raw)
    if (!k || !k.startsWith("h:")) return null
    def rest = k.substring(2)
    def idx = rest.indexOf(":")
    if (idx <= 0) return null
    def idPart = rest.substring(0, idx)
    def attr = rest.substring(idx + 1)
    return [id: idPart + ":" + attr, deviceId: idPart.toLong(), attribute: attr]
}

def embedCardIdFromLayoutKey(key) {
    def k = normalizeEmbedLayoutKey(key)
    if (!k || !k.startsWith("e:")) return null
    return "e_" + k.substring(2)
}

def timeCardIdFromLayoutKey(key) {
    def k = normalizeEmbedLayoutKey(key)
    if (!k || !k.startsWith("t:")) return null
    return "t_" + k.substring(2)
}

def notificationCardIdFromLayoutKey(key) {
    def k = normalizeEmbedLayoutKey(key)
    if (!k || !k.startsWith("n:")) return null
    return "n_" + k.substring(2)
}

def hostnameFromHttpsUrl(url) {
    try {
        def u = new java.net.URI(url.toString())
        return (u.host ?: "").toString()
    } catch (e) {
        return ""
    }
}

def normalizeEmbedTitle(raw, url) {
    def t = raw == null ? "" : raw.toString().replaceAll(/[\u0000-\u001F\u007F]/, " ").trim()
    if (t.length() > maxEmbedTitleLen()) t = t.substring(0, maxEmbedTitleLen()).trim()
    if (t) return t
    def host = hostnameFromHttpsUrl(url)
    return host ?: "Embed"
}

def validateHttpsEmbedUrl(raw) {
    if (raw == null) return null
    def s = raw.toString().trim()
    if (!s || s.length() > maxEmbedUrlLen()) return null
    for (int i = 0; i < s.length(); i++) {
        if ((int) s.charAt(i) < 0x20) return null
    }
    if (s.startsWith("//")) return null
    try {
        def u = new java.net.URI(s)
        if (!u.isAbsolute()) return null
        def scheme = (u.scheme ?: "").toLowerCase()
        if (scheme != "https") return null
        if (!u.host) return null
        return s
    } catch (e) {
        return null
    }
}

def persistEmbedCards(cards) {
    def json = groovy.json.JsonOutput.toJson(cards)
    if (json.toString().length() > maxEmbedCardsStateBytes()) {
        return [ok: false, error: "embed cards too large"]
    }
    state.embedCardsJson = json
    return [ok: true]
}

def persistTimeCards(cards) {
    def json = groovy.json.JsonOutput.toJson(cards)
    if (json.toString().length() > maxTimeCardsStateBytes()) {
        return [ok: false, error: "time cards too large"]
    }
    state.timeCardsJson = json
    return [ok: true]
}

def persistNotificationCards(cards) {
    def json = groovy.json.JsonOutput.toJson(cards)
    if (json.toString().length() > maxNotificationCardsStateBytes()) {
        return [ok: false, error: "notification cards too large"]
    }
    state.notificationCardsJson = json
    return [ok: true]
}

def reconcileFavoritesLayout(deviceIds, embedCards, preferredLayout = null, persist = true, timeCards = null, notificationCards = null) {
    def times = timeCards != null ? timeCards : parseTimeCardsState()
    def notifs = notificationCards != null ? notificationCards : parseNotificationCardsState()
    def validDevices = new HashSet(deviceIds.collect { it.toString() })
    def validEmbeds = new HashSet(embedCards.collect { it.id.toString() })
    def validTimes = new HashSet(times.collect { it.id.toString() })
    def validNotifs = new HashSet(notifs.collect { it.id.toString() })
    def validHtml = validHtmlTileIdSet()
    def source = preferredLayout != null ? preferredLayout : parseFavoritesLayoutState()
    def out = []
    def seen = new HashSet()
    boolean announce = announceOn() && !state.announceHidden
    for (raw in source) {
        def key = normalizeEmbedLayoutKey(raw)
        if (!key || seen.contains(key)) continue
        if (key == ANNOUNCE_LAYOUT_KEY) {
            if (!announce) continue
        } else if (key == CALENDAR_LAYOUT_KEY) {
            // Stays when no calendar is connected, and then says where to connect one.
        } else if (key.startsWith("d:")) {
            def id = key.substring(2)
            if (!validDevices.contains(id)) continue
        } else if (key.startsWith("e:")) {
            def eid = embedCardIdFromLayoutKey(key)
            if (!eid || !validEmbeds.contains(eid)) continue
            key = "e:" + eid.substring(2)
        } else if (key.startsWith("t:")) {
            def tid = timeCardIdFromLayoutKey(key)
            if (!tid || !validTimes.contains(tid)) continue
            key = "t:" + tid.substring(2)
        } else if (key.startsWith("n:")) {
            def nid = notificationCardIdFromLayoutKey(key)
            if (!nid || !validNotifs.contains(nid)) continue
            key = "n:" + nid.substring(2)
        } else if (key.startsWith("h:")) {
            def parsed = parseHtmlLayoutKey(key)
            if (!parsed || !validHtml.contains(parsed.id)) continue
            key = htmlLayoutKey(parsed.deviceId, parsed.attribute)
        } else {
            continue
        }
        seen.add(key)
        out << key
    }
    // It starts at the top, where it is found after choosing the speakers. Once removed, it is only added from the widget list.
    if (announce && !seen.contains(ANNOUNCE_LAYOUT_KEY)) out.add(0, ANNOUNCE_LAYOUT_KEY)
    for (id in deviceIds) {
        def key = deviceLayoutKey(id)
        if (!seen.contains(key)) {
            seen.add(key)
            out << key
        }
    }
    for (card in embedCards) {
        def key = "e:" + card.id.toString().substring(2)
        if (!seen.contains(key)) {
            seen.add(key)
            out << key
        }
    }
    for (card in times) {
        def key = "t:" + card.id.toString().substring(2)
        if (!seen.contains(key)) {
            seen.add(key)
            out << key
        }
    }
    for (card in notifs) {
        def key = "n:" + card.id.toString().substring(2)
        if (!seen.contains(key)) {
            seen.add(key)
            out << key
        }
    }
    // HTML tiles are never auto-appended; only explicit h: layout keys are kept.
    if (persist) state.favoritesLayoutJson = groovy.json.JsonOutput.toJson(out)
    return out
}

def replaceDeviceSlotsInLayout(deviceIds) {
    def cards = parseEmbedCardsState()
    def times = parseTimeCardsState()
    def notifs = parseNotificationCardsState()
    def prev = parseFavoritesLayoutState()
    def deviceQueue = deviceIds.collect { deviceLayoutKey(it) }
    def next = []
    def di = 0
    def validHtml = validHtmlTileIdSet()
    for (raw in prev) {
        def key = normalizeEmbedLayoutKey(raw)
        if (!key) continue
        if (key == ANNOUNCE_LAYOUT_KEY || key == CALENDAR_LAYOUT_KEY) {
            next << key
        } else if (key.startsWith("d:")) {
            if (di < deviceQueue.size()) {
                next << deviceQueue[di]
                di++
            }
        } else if (key.startsWith("e:")) {
            def eid = embedCardIdFromLayoutKey(key)
            if (eid && cards.find { it.id == eid }) next << ("e:" + eid.substring(2))
        } else if (key.startsWith("t:")) {
            def tid = timeCardIdFromLayoutKey(key)
            if (tid && times.find { it.id == tid }) next << ("t:" + tid.substring(2))
        } else if (key.startsWith("n:")) {
            def nid = notificationCardIdFromLayoutKey(key)
            if (nid && notifs.find { it.id == nid }) next << ("n:" + nid.substring(2))
        } else if (key.startsWith("h:")) {
            def parsed = parseHtmlLayoutKey(key)
            if (parsed && validHtml.contains(parsed.id)) next << htmlLayoutKey(parsed.deviceId, parsed.attribute)
        }
    }
    while (di < deviceQueue.size()) {
        next << deviceQueue[di]
        di++
    }
    return reconcileFavoritesLayout(deviceIds, cards, next, true, times, notifs)
}

def embedCardsJsonFragment() {
    def cards = parseEmbedCardsState()
    def out = new StringBuilder()
    out << ",\"embedCards\":["
    boolean first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"title\":" << jsonStr(card.title)
        out << ",\"url\":" << jsonStr(card.url)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "]"
    return out.toString()
}

def timeCardsJsonFragment() {
    def cards = parseTimeCardsState()
    def out = new StringBuilder()
    out << ",\"timeCards\":["
    boolean first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"style\":" << jsonStr(card.style)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "]"
    return out.toString()
}

def notificationCardsJsonFragment() {
    def cards = parseNotificationCardsState()
    def out = new StringBuilder()
    out << ",\"notificationCards\":["
    boolean first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "]"
    return out.toString()
}

def calendarCardSize(raw) {
    def size = raw?.toString()
    return ["wide", "tall", "full", "viewport"].contains(size) ? size : "full"
}

def widgetSizesJsonFragment() {
    return ",\"widgetSizes\":{" + jsonStr(CALENDAR_LAYOUT_KEY) + ":" + jsonStr(calendarCardSize(state.calendarCardSize)) + "}"
}

def favoritesLayoutJsonFragment() {
    // Read-only reconcile for the response; do not rewrite hub state on every /data poll.
    def layout = reconcileFavoritesLayout(parseFavoritesState(), parseEmbedCardsState(), parseFavoritesLayoutState(), false, parseTimeCardsState(), parseNotificationCardsState())
    def out = new StringBuilder()
    out << ",\"favoritesLayout\":["
    boolean first = true
    for (key in layout) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]"
    return out.toString()
}

def newEmbedCardId() {
    return "e_" + UUID.randomUUID().toString().replace("-", "")
}

def saveEmbedCards() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def action = body?.action?.toString()?.trim()?.toLowerCase()
    if (!action) return renderJsonNoStore('{"ok":false,"error":"missing action"}', 400)
    def cards = parseEmbedCardsState()
    def deviceIds = parseFavoritesState()

    if (action == "create") {
        if (cards.size() >= maxEmbedCards()) {
            return renderJsonNoStore('{"ok":false,"error":"embed card limit reached"}', 400)
        }
        def url = validateHttpsEmbedUrl(body?.url)
        if (!url) return renderJsonNoStore('{"ok":false,"error":"invalid https url"}', 400)
        def size = body?.size?.toString()?.trim()
        if (!embedSizePresetSet().contains(size)) size = "tall"
        def id = newEmbedCardId()
        def title = normalizeEmbedTitle(body?.title, url)
        cards << [id: id, title: title, url: url, size: size]
        def persisted = persistEmbedCards(cards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def layout = parseFavoritesLayoutState()
        layout << ("e:" + id.substring(2))
        def reconciled = reconcileFavoritesLayout(deviceIds, cards, layout)
        return renderEmbedCardsResponse(cards, reconciled, id)
    }

    if (action == "update") {
        def id = body?.id?.toString()?.trim()
        if (!id || !id.startsWith("e_")) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
        def idx = -1
        for (int i = 0; i < cards.size(); i++) {
            if (cards[i].id == id) { idx = i; break }
        }
        if (idx < 0) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
        def url = body?.url != null ? validateHttpsEmbedUrl(body.url) : cards[idx].url
        if (!url) return renderJsonNoStore('{"ok":false,"error":"invalid https url"}', 400)
        def title = body?.title != null ? normalizeEmbedTitle(body.title, url) : normalizeEmbedTitle(cards[idx].title, url)
        def size = body?.size != null ? body.size.toString().trim() : cards[idx].size
        if (!embedSizePresetSet().contains(size)) size = cards[idx].size
        cards[idx] = [id: id, title: title, url: url, size: size]
        def persisted = persistEmbedCards(cards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def reconciled = reconcileFavoritesLayout(deviceIds, cards)
        return renderEmbedCardsResponse(cards, reconciled, id)
    }

    if (action == "delete") {
        def id = body?.id?.toString()?.trim()
        if (!id || !id.startsWith("e_")) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
        def next = cards.findAll { it.id != id }
        if (next.size() == cards.size()) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
        def persisted = persistEmbedCards(next)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def reconciled = reconcileFavoritesLayout(deviceIds, next)
        return renderEmbedCardsResponse(next, reconciled, id)
    }

    return renderJsonNoStore('{"ok":false,"error":"invalid action"}', 400)
}

def renderEmbedCardsResponse(cards, layout, id = null) {
    def times = parseTimeCardsState()
    def out = new StringBuilder()
    out << "{\"ok\":true"
    if (id != null) out << ",\"id\":" << jsonStr(id)
    out << ",\"embedCards\":["
    boolean first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"title\":" << jsonStr(card.title)
        out << ",\"url\":" << jsonStr(card.url)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"timeCards\":["
    first = true
    for (card in times) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"style\":" << jsonStr(card.style)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"notificationCards\":["
    first = true
    for (card in parseNotificationCardsState()) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"favoritesLayout\":["
    first = true
    for (key in layout) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def newTimeCardId() {
    return "t_" + UUID.randomUUID().toString().replace("-", "")
}

def saveTimeCards() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def action = body?.action?.toString()?.trim()?.toLowerCase()
    if (!action) return renderJsonNoStore('{"ok":false,"error":"missing action"}', 400)
    def cards = parseTimeCardsState()
    def embeds = parseEmbedCardsState()
    def deviceIds = parseFavoritesState()

    if (action == "create") {
        if (cards.size() >= maxTimeCards()) {
            return renderJsonNoStore('{"ok":false,"error":"time card limit reached"}', 400)
        }
        def style = body?.style?.toString()?.trim()
        if (!timeStyleSet().contains(style)) style = "time"
        def size = body?.size?.toString()?.trim()
        if (!timeSizePresetSet().contains(size)) size = "square"
        def id = newTimeCardId()
        cards << [id: id, style: style, size: size]
        def persisted = persistTimeCards(cards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def layout = parseFavoritesLayoutState()
        layout << ("t:" + id.substring(2))
        def reconciled = reconcileFavoritesLayout(deviceIds, embeds, layout, true, cards)
        return renderTimeCardsResponse(cards, reconciled, id)
    }

    if (action == "update") {
        def id = body?.id?.toString()?.trim()
        if (!id || !id.startsWith("t_")) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
        def idx = -1
        for (int i = 0; i < cards.size(); i++) {
            if (cards[i].id == id) { idx = i; break }
        }
        if (idx < 0) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
        def style = body?.style != null ? body.style.toString().trim() : cards[idx].style
        if (!timeStyleSet().contains(style)) style = cards[idx].style
        def size = body?.size != null ? body.size.toString().trim() : cards[idx].size
        if (!timeSizePresetSet().contains(size)) size = cards[idx].size
        cards[idx] = [id: id, style: style, size: size]
        def persisted = persistTimeCards(cards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def reconciled = reconcileFavoritesLayout(deviceIds, embeds, null, true, cards)
        return renderTimeCardsResponse(cards, reconciled, id)
    }

    if (action == "delete") {
        def id = body?.id?.toString()?.trim()
        if (!id || !id.startsWith("t_")) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
        def next = cards.findAll { it.id != id }
        if (next.size() == cards.size()) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
        def persisted = persistTimeCards(next)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def reconciled = reconcileFavoritesLayout(deviceIds, embeds, null, true, next)
        return renderTimeCardsResponse(next, reconciled, id)
    }

    return renderJsonNoStore('{"ok":false,"error":"invalid action"}', 400)
}

def renderTimeCardsResponse(cards, layout, id = null) {
    def embeds = parseEmbedCardsState()
    def out = new StringBuilder()
    out << "{\"ok\":true"
    if (id != null) out << ",\"id\":" << jsonStr(id)
    out << ",\"timeCards\":["
    boolean first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"style\":" << jsonStr(card.style)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"embedCards\":["
    first = true
    for (card in embeds) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"title\":" << jsonStr(card.title)
        out << ",\"url\":" << jsonStr(card.url)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"notificationCards\":["
    first = true
    for (card in parseNotificationCardsState()) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"favoritesLayout\":["
    first = true
    for (key in layout) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def newNotificationCardId() {
    return "n_" + UUID.randomUUID().toString().replace("-", "")
}

def saveNotificationCards() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def action = body?.action?.toString()?.trim()?.toLowerCase()
    if (!action) return renderJsonNoStore('{"ok":false,"error":"missing action"}', 400)
    def cards = parseNotificationCardsState()
    def embeds = parseEmbedCardsState()
    def times = parseTimeCardsState()
    def deviceIds = parseFavoritesState()

    if (action == "create") {
        if (cards.size() >= maxNotificationCards()) {
            return renderJsonNoStore('{"ok":false,"error":"notification card limit reached"}', 400)
        }
        def size = body?.size?.toString()?.trim()
        if (!notificationSizePresetSet().contains(size)) size = "tall"
        def id = newNotificationCardId()
        cards << [id: id, size: size]
        def persisted = persistNotificationCards(cards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def layout = parseFavoritesLayoutState()
        layout << ("n:" + id.substring(2))
        def reconciled = reconcileFavoritesLayout(deviceIds, embeds, layout, true, times, cards)
        return renderNotificationCardsResponse(cards, reconciled, id)
    }

    if (action == "update") {
        def id = body?.id?.toString()?.trim()
        if (!id || !id.startsWith("n_")) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
        def idx = -1
        for (int i = 0; i < cards.size(); i++) {
            if (cards[i].id == id) { idx = i; break }
        }
        if (idx < 0) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
        def size = body?.size != null ? body.size.toString().trim() : cards[idx].size
        if (!notificationSizePresetSet().contains(size)) size = cards[idx].size
        cards[idx] = [id: id, size: size]
        def persisted = persistNotificationCards(cards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def reconciled = reconcileFavoritesLayout(deviceIds, embeds, null, true, times, cards)
        return renderNotificationCardsResponse(cards, reconciled, id)
    }

    if (action == "delete") {
        def id = body?.id?.toString()?.trim()
        if (!id || !id.startsWith("n_")) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
        def next = cards.findAll { it.id != id }
        if (next.size() == cards.size()) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
        def persisted = persistNotificationCards(next)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        def reconciled = reconcileFavoritesLayout(deviceIds, embeds, null, true, times, next)
        return renderNotificationCardsResponse(next, reconciled, id)
    }

    return renderJsonNoStore('{"ok":false,"error":"invalid action"}', 400)
}

def renderNotificationCardsResponse(cards, layout, id = null) {
    def embeds = parseEmbedCardsState()
    def times = parseTimeCardsState()
    def out = new StringBuilder()
    out << "{\"ok\":true"
    if (id != null) out << ",\"id\":" << jsonStr(id)
    out << ",\"notificationCards\":["
    boolean first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"embedCards\":["
    first = true
    for (card in embeds) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"title\":" << jsonStr(card.title)
        out << ",\"url\":" << jsonStr(card.url)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"timeCards\":["
    first = true
    for (card in times) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"style\":" << jsonStr(card.style)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"favoritesLayout\":["
    first = true
    for (key in layout) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def saveFavoritesLayout() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def layoutIn = body?.layout
    if (!(layoutIn instanceof List)) {
        return renderJsonNoStore('{"ok":false,"error":"missing layout"}', 400)
    }
    def cards = parseEmbedCardsState()
    def times = parseTimeCardsState()
    def notifs = parseNotificationCardsState()
    def deviceIds = parseFavoritesState()
    def validDevices = new HashSet(deviceIds.collect { it.toString() })
    def cardById = [:]
    for (card in cards) cardById[card.id] = card
    def timeById = [:]
    for (card in times) timeById[card.id] = card
    def notifById = [:]
    for (card in notifs) notifById[card.id] = card
    def validHtml = validHtmlTileIdSet()

    def nextLayout = []
    def seen = new HashSet()
    def nextDevices = []
    def embedSizes = body?.embedSizes
    if (embedSizes != null && !(embedSizes instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid embedSizes"}', 400)
    }
    def timeSizes = body?.timeSizes
    if (timeSizes != null && !(timeSizes instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid timeSizes"}', 400)
    }
    def notificationSizes = body?.notificationSizes
    if (notificationSizes != null && !(notificationSizes instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid notificationSizes"}', 400)
    }
    def htmlSizes = body?.htmlSizes
    if (htmlSizes != null && !(htmlSizes instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid htmlSizes"}', 400)
    }
    def htmlZooms = body?.htmlZooms
    if (htmlZooms != null && !(htmlZooms instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid htmlZooms"}', 400)
    }
    def htmlTitles = body?.htmlTitles
    if (htmlTitles != null && !(htmlTitles instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid htmlTitles"}', 400)
    }
    def favoriteSizes = body?.favoriteSizes
    if (favoriteSizes != null && !(favoriteSizes instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid favoriteSizes"}', 400)
    }

    def widgetSizes = body?.widgetSizes
    if (widgetSizes != null && !(widgetSizes instanceof Map)) {
        return renderJsonNoStore('{"ok":false,"error":"invalid widgetSizes"}', 400)
    }
    if (body?.announceHidden == true) state.announceHidden = true
    else if (body?.announceHidden == false) state.remove("announceHidden")
    if (widgetSizes != null) state.calendarCardSize = calendarCardSize(widgetSizes[CALENDAR_LAYOUT_KEY])

    for (raw in layoutIn) {
        def key = normalizeEmbedLayoutKey(raw)
        if (!key || seen.contains(key)) continue
        if (key == ANNOUNCE_LAYOUT_KEY || key == CALENDAR_LAYOUT_KEY) {
            seen.add(key)
            nextLayout << key
        } else if (key.startsWith("d:")) {
            def id = key.substring(2)
            if (!validDevices.contains(id)) continue
            seen.add(key)
            nextLayout << key
            nextDevices << id.toLong()
        } else if (key.startsWith("e:")) {
            def eid = embedCardIdFromLayoutKey(key)
            if (!eid || !cardById.containsKey(eid)) continue
            def nk = "e:" + eid.substring(2)
            seen.add(nk)
            nextLayout << nk
        } else if (key.startsWith("t:")) {
            def tid = timeCardIdFromLayoutKey(key)
            if (!tid || !timeById.containsKey(tid)) continue
            def nk = "t:" + tid.substring(2)
            seen.add(nk)
            nextLayout << nk
        } else if (key.startsWith("n:")) {
            def nid = notificationCardIdFromLayoutKey(key)
            if (!nid || !notifById.containsKey(nid)) continue
            def nk = "n:" + nid.substring(2)
            seen.add(nk)
            nextLayout << nk
        } else if (key.startsWith("h:")) {
            def parsed = parseHtmlLayoutKey(key)
            if (!parsed || !validHtml.contains(parsed.id)) continue
            def nk = htmlLayoutKey(parsed.deviceId, parsed.attribute)
            seen.add(nk)
            nextLayout << nk
        }
    }
    // Preserve any omitted devices/embeds/times/notification tiles at the end (deterministic reconcile).
    // HTML tiles are only kept when explicitly present in layoutIn (reconcile does not auto-append them).
    nextLayout = reconcileFavoritesLayout(nextDevices.size() ? nextDevices : deviceIds, cards, nextLayout, true, times, notifs)
    if (nextDevices.size()) {
        state.favorites = nextDevices.join(",")
        deviceIds = nextDevices
    }

    // Device sizes: same rules as saveFavoritesFromList when provided.
    if (favoriteSizes != null) {
        def validSizes = new HashSet(["full", "square", "wide", "tall", "standard", "compact"])
        def validatedSet = new HashSet(deviceIds.collect { it.toString() })
        def nextSizes = [:]
        for (entry in favoriteSizes) {
            def idKey = String.valueOf(entry.key)
            def val = String.valueOf(entry.value)
            if (!validatedSet.contains(idKey)) continue
            if (!validSizes.contains(val)) continue
            nextSizes[idKey] = val
        }
        state.favoriteSizesJson = groovy.json.JsonOutput.toJson(nextSizes)
    }

    // Embed sizes live on each card.
    if (embedSizes != null) {
        def allowed = embedSizePresetSet()
        def nextCards = []
        for (card in cards) {
            def size = card.size
            if (embedSizes.containsKey(card.id)) {
                def cand = embedSizes[card.id]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            } else if (embedSizes.containsKey(card.id.toString().substring(2))) {
                def cand = embedSizes[card.id.toString().substring(2)]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            }
            nextCards << [id: card.id, title: card.title, url: card.url, size: size]
        }
        def persisted = persistEmbedCards(nextCards)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        cards = nextCards
        nextLayout = reconcileFavoritesLayout(deviceIds, cards, nextLayout, true, times, notifs)
    }

    // Time sizes live on each card.
    if (timeSizes != null) {
        def allowed = timeSizePresetSet()
        def nextTimes = []
        for (card in times) {
            def size = card.size
            if (timeSizes.containsKey(card.id)) {
                def cand = timeSizes[card.id]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            } else if (timeSizes.containsKey(card.id.toString().substring(2))) {
                def cand = timeSizes[card.id.toString().substring(2)]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            }
            nextTimes << [id: card.id, style: card.style, size: size]
        }
        def persisted = persistTimeCards(nextTimes)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        times = nextTimes
        nextLayout = reconcileFavoritesLayout(deviceIds, cards, nextLayout, true, times, notifs)
    }

    // Notification tile sizes live on each card.
    if (notificationSizes != null) {
        def allowed = notificationSizePresetSet()
        def nextNotifs = []
        for (card in notifs) {
            def size = card.size
            if (notificationSizes.containsKey(card.id)) {
                def cand = notificationSizes[card.id]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            } else if (notificationSizes.containsKey(card.id.toString().substring(2))) {
                def cand = notificationSizes[card.id.toString().substring(2)]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            }
            nextNotifs << [id: card.id, size: size]
        }
        def persisted = persistNotificationCards(nextNotifs)
        if (!persisted.ok) return renderJsonNoStore("{\"ok\":false,\"error\":${jsonStr(persisted.error)}}", 400)
        notifs = nextNotifs
        nextLayout = reconcileFavoritesLayout(deviceIds, cards, nextLayout, true, times, notifs)
    }

    // HTML tile sizes live in a separate map keyed by deviceId:attribute.
    if (htmlSizes != null) {
        def allowed = htmlSizePresetSet()
        def nextHtmlSizes = [:]
        def activeHtml = activeHtmlLayoutIds(nextLayout)
        for (id in activeHtml) {
            def size = "tall"
            if (htmlSizes.containsKey(id)) {
                def cand = htmlSizes[id]?.toString()?.trim()
                if (allowed.contains(cand)) size = cand
            } else {
                def prev = parseHtmlTileSizesState()[id]
                if (prev && allowed.contains(prev)) size = prev
            }
            nextHtmlSizes[id] = size
        }
        state.htmlTileSizesJson = groovy.json.JsonOutput.toJson(nextHtmlSizes)
    } else {
        def prevHtmlSizes = parseHtmlTileSizesState()
        def activeHtml = activeHtmlLayoutIds(nextLayout)
        def pruned = [:]
        for (entry in prevHtmlSizes) {
            def idKey = String.valueOf(entry.key)
            if (activeHtml.contains(idKey)) pruned[idKey] = String.valueOf(entry.value)
        }
        state.htmlTileSizesJson = groovy.json.JsonOutput.toJson(pruned)
    }

    // HTML tile zoom levels live in a separate map keyed by deviceId:attribute.
    if (htmlZooms != null) {
        def allowedZoom = htmlZoomPresetSet()
        def nextHtmlZooms = [:]
        def activeHtmlZoom = activeHtmlLayoutIds(nextLayout)
        for (id in activeHtmlZoom) {
            def zoom = 100
            if (htmlZooms.containsKey(id)) {
                try {
                    def cand = htmlZooms[id] instanceof Number ? htmlZooms[id].toInteger() : Integer.parseInt(htmlZooms[id]?.toString() ?: "")
                    if (allowedZoom.contains(cand)) zoom = cand
                } catch (e) {}
            } else {
                def prev = parseHtmlTileZoomsState()[id]
                if (prev != null && allowedZoom.contains(prev)) zoom = prev
            }
            nextHtmlZooms[id] = zoom
        }
        state.htmlTileZoomsJson = groovy.json.JsonOutput.toJson(nextHtmlZooms)
    } else {
        def prevHtmlZooms = parseHtmlTileZoomsState()
        def activeHtmlZoom = activeHtmlLayoutIds(nextLayout)
        def prunedZoom = [:]
        for (entry in prevHtmlZooms) {
            def idKey = String.valueOf(entry.key)
            if (activeHtmlZoom.contains(idKey)) prunedZoom[idKey] = entry.value
        }
        state.htmlTileZoomsJson = groovy.json.JsonOutput.toJson(prunedZoom)
    }

    // HTML tile display titles (user overrides only — never persist live hub/Tile Builder names).
    if (htmlTitles != null) {
        def nextHtmlTitles = [:]
        def activeHtmlTitles = activeHtmlLayoutIds(nextLayout)
        def liveTitles = liveHtmlTileTitleMap()
        // Prefer iterating the payload so Hubitat LazyMap key typing cannot drop overrides.
        for (entry in htmlTitles) {
            def id = entry.key?.toString()?.trim()
            if (!id || !activeHtmlTitles.contains(id)) continue
            def title = normalizeHtmlTileTitle(entry.value)
            if (!title) continue
            def live = liveTitles[id]?.toString()?.trim() ?: ""
            if (live && title == live) continue
            nextHtmlTitles[id] = title
        }
        state.htmlTileTitlesJson = groovy.json.JsonOutput.toJson(nextHtmlTitles)
    } else {
        def prevHtmlTitles = parseHtmlTileTitlesState()
        def activeHtmlTitles = activeHtmlLayoutIds(nextLayout)
        def prunedTitles = [:]
        for (entry in prevHtmlTitles) {
            def idKey = String.valueOf(entry.key)
            if (activeHtmlTitles.contains(idKey)) prunedTitles[idKey] = String.valueOf(entry.value)
        }
        state.htmlTileTitlesJson = groovy.json.JsonOutput.toJson(prunedTitles)
    }

    def htmlSizeMap = parseHtmlTileSizesState()
    def htmlZoomMap = parseHtmlTileZoomsState()
    def htmlTitleMap = parseHtmlTileTitlesState()

    def out = new StringBuilder()
    out << "{\"ok\":true,\"favorites\":["
    boolean first = true
    for (id in deviceIds) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "],\"sizes\":"
    out << (state.favoriteSizesJson ? state.favoriteSizesJson.toString() : "{}")
    out << ",\"embedCards\":["
    first = true
    for (card in cards) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"title\":" << jsonStr(card.title)
        out << ",\"url\":" << jsonStr(card.url)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"timeCards\":["
    first = true
    for (card in times) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"style\":" << jsonStr(card.style)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"notificationCards\":["
    first = true
    for (card in notifs) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"htmlSizes\":{"
    first = true
    for (entry in htmlSizeMap) {
        if (!first) out << ","; first = false
        out << jsonStr(entry.key.toString()) << ":" << jsonStr(entry.value.toString())
    }
    out << "},\"htmlZooms\":{"
    first = true
    for (entry in htmlZoomMap) {
        if (!first) out << ","; first = false
        out << jsonStr(entry.key.toString()) << ":" << entry.value
    }
    out << "},\"htmlTitles\":{"
    first = true
    for (entry in htmlTitleMap) {
        if (!first) out << ","; first = false
        out << jsonStr(entry.key.toString()) << ":" << jsonStr(entry.value.toString())
    }
    out << "}" << widgetSizesJsonFragment() << ",\"favoritesLayout\":["
    first = true
    for (key in nextLayout) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "]}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def parseFavoriteSizesState() {
    if (!state.favoriteSizesJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.favoriteSizesJson.toString())
        if (parsed instanceof Map) return parsed
        return [:]
    } catch (e) {
        return [:]
    }
}

def favoriteSizesJsonFragment() {
    def sizes = parseFavoriteSizesState()
    def out = new StringBuilder()
    out << ",\"favoriteSizes\":{"
    boolean first = true
    for (entry in sizes) {
        if (!first) out << ","; first = false
        out << jsonStr(String.valueOf(entry.key)) << ":" << jsonStr(String.valueOf(entry.value))
    }
    out << "}"
    return out.toString()
}

def htmlTileSizesJsonFragment() {
    def sizes = parseHtmlTileSizesState()
    def out = new StringBuilder()
    out << ",\"htmlSizes\":{"
    boolean first = true
    for (entry in sizes) {
        if (!first) out << ","; first = false
        out << jsonStr(String.valueOf(entry.key)) << ":" << jsonStr(String.valueOf(entry.value))
    }
    out << "}"
    return out.toString()
}

def htmlTileZoomsJsonFragment() {
    def zooms = parseHtmlTileZoomsState()
    def out = new StringBuilder()
    out << ",\"htmlZooms\":{"
    boolean first = true
    for (entry in zooms) {
        if (!first) out << ","; first = false
        out << jsonStr(String.valueOf(entry.key)) << ":" << entry.value
    }
    out << "}"
    return out.toString()
}

def htmlTileTitlesJsonFragment() {
    def titles = parseHtmlTileTitlesState()
    def out = new StringBuilder()
    out << ",\"htmlTitles\":{"
    boolean first = true
    for (entry in titles) {
        if (!first) out << ","; first = false
        out << jsonStr(String.valueOf(entry.key)) << ":" << jsonStr(String.valueOf(entry.value))
    }
    out << "}"
    return out.toString()
}

def validFavoriteIdSet() {
    def set = new HashSet()
    lights?.each { set.add(it.id.toString()) }
    outletSwitches?.each { set.add(it.id.toString()) }
    allThermostats().each { set.add(it.id.toString()) }
    tempSensors?.each { set.add(it.id.toString()) }
    allSensorDevices()?.each { set.add(it.device.id.toString()) }
    locks?.each { set.add(it.id.toString()) }
    garageDoors?.each { set.add(it.id.toString()) }
    allWindowShades()?.each { set.add(it.id.toString()) }
    ceilingFans?.each { set.add(it.id.toString()) }
    valves?.each { set.add(it.id.toString()) }
    allAudioDevices()?.each { set.add(it.id.toString()) }
    return set
}

def setHubModeGet() {
    def mode = params?.mode
    if (!mode?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing mode"}', 400)
    }
    return setHubModeFromName(mode.trim())
}

def setHubMode() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def mode = body?.mode
    if (!mode?.toString()?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing mode"}', 400)
    }
    return setHubModeFromName(mode.toString().trim())
}

def setHubModeFromName(modeName) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def modes = []
    try { modes = location.modes ?: [] } catch (e) {}
    // location.modes is List<Mode>; compare by name (contains(String) is unreliable).
    def match = modes.find { m ->
        def n = (m?.name != null) ? m.name.toString() : m?.toString()
        return n == modeName
    }
    if (!match) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr("unknown mode")}}", 400)
    }
    try {
        location.setMode(modeName)
        return renderJsonNoStore( withAuthJson("{\"ok\":true,\"mode\":${jsonStr(modeName)}}"), 200)
    } catch (e) {
        log.warn "mDash Tablet: hub mode failed — ${modeName}: ${e.message ?: e}"
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(e.message ?: e.toString())}}", 500)
    }
}

// ---------------------------------------------------------------------------
// Phone dashboard: copy its settings, and share its schedules
//
// The copy reads the phone app's status page on this hub, so the phone app needs no change.
// Afterwards the two dashboards are independent, except for schedules: those keep running in
// the phone app, and this app passes schedule requests on to it. A second copy of each
// schedule here would send every command twice.
// ---------------------------------------------------------------------------
def phoneAppTypeName() { return "Modern Dashboard" }

def phoneHubJson(String path) {
    def params = [uri: "${hubBaseUri()}${path}".toString(), timeout: 20, ignoreSSLIssues: true]
    def headers = hubRequestHeaders()
    if (headers) params.headers = headers
    def out = null
    httpGet(params) { resp -> out = parseFileManagerJson(resp?.data) }
    return out
}

// Dashboards of the phone version installed on this hub: app id -> label.
def phoneDashboards() {
    def out = [:]
    try {
        def listing = phoneHubJson("/hub2/appsList")
        def todo = []
        if (listing?.apps instanceof List) todo.addAll(listing.apps)
        while (todo) {
            def node = todo.remove(0)
            if (node?.children instanceof List) todo.addAll(node.children)
            def data = node?.data
            if (data?.type?.toString() != phoneAppTypeName() || data?.id == null) continue
            out[data.id.toString()] = data?.name?.toString() ?: phoneAppTypeName()
        }
    } catch (e) {
        log.warn "mDash Tablet: could not list the apps on this hub: ${e.message ?: e}"
    }
    return out
}

// The id in a pasted dashboard link, for hubs where the app list cannot be read.
def phoneIdFromLink(String link) {
    def m = (link ?: "") =~ /\/apps\/(?:api\/)?(\d+)\//
    return m.find() ? m.group(1) : null
}

def phoneSettingNames() {
    return [
        "lights", "outletSwitches", "outletsSeparateTab",
        "thermostats", "ecobeeThermostats", "thermostatsPopupEnabled", "tempSensors", "roomClimateEnabled",
        "windowShades", "windowBlinds", "windowShadesLevel", "ceilingFans",
        "musicPlayers", "audioSpeakers", "mediaTransportPlayers",
        "locks", "garageDoors", "unlockPinEnabled", "unlockPin",
        "motionSensors", "shockSensors", "contactSensors", "waterSensors", "presenceSensors",
        "humiditySensors", "illuminanceSensors", "smokeSensors", "genericSensors", "valves",
        "cameras", "rtspCameras", "htmlTileDevices",
        "notificationDevices", "tileNotificationDevices",
        "triggersEnabled", "alertsArmSwitch", "triggerOverlaySec",
        "triggerContactDevices", "triggerMotionDevices", "triggerButtonDevices",
        "defaultTab", "pollSec", "enableWs", "hubModePopupEnabled", "scenesPopupEnabled",
        "schedulerDisabled", "schedulerUse24Hour",
        "lightControlDisableMetering", "lightControlMeterDelayMs",
        "dashboardPasswordEnabled", "dashboardPassword",
        "hsmEnabled", "hsmPinEnabled", "hsmPin"
    ]
}

def phoneStateNames() {
    return [
        "roomOrder", "navOrder", "cameraOrder", "thermostatOrder",
        "favorites", "favoriteSizesJson", "favoritesLayoutJson",
        "embedCardsJson", "timeCardsJson", "notificationCardsJson",
        "htmlTileSizesJson", "htmlTileZoomsJson", "htmlTileTitlesJson",
        "triggerRulesJson", "triggerRuleSeq", "snapshotsJson"
    ]
}

// One settings row of the status page -> what updateSetting() needs, or null to leave it alone.
def phoneSettingValue(row) {
    def type = row?.type?.toString()
    if (!type) return null
    if (!type.startsWith("capability.") && !type.startsWith("device.")) {
        if (row.value == null) return null
        return [type: type, value: row.value.toString()]
    }
    def ids = []
    def raw = row.deviceIdsForDeviceList
    if (raw instanceof Collection) ids = raw.collect { it?.toString()?.trim() }
    else if (raw != null) ids = raw.toString().replaceAll(/[\[\]"\s]/, "").split(",") as List
    if (!ids.any { it } && row.deviceList instanceof Map) ids = row.deviceList.keySet().collect { it.toString() }
    ids = ids.findAll { it ==~ /\d+/ }.unique()
    if (!ids) return null
    boolean single = row.multiple == false || row.multiple?.toString() == "false"
    return [type: type, value: single ? ids[0] : ids, count: ids.size()]
}

def phoneStateValue(String name, value) {
    if (value == null) return null
    if (name.endsWith("Json")) {
        return (value instanceof Map || value instanceof Collection) ? groovy.json.JsonOutput.toJson(value) : value.toString()
    }
    // The orders are stored as "12,7,3".
    if (name != "triggerRuleSeq") return value instanceof Collection ? value.join(",") : value.toString()
    return value
}

// Some hub versions may hide a password as stars. That must not become the tablet's password.
def phoneHiddenPassword(String name, setting) {
    return setting?.type == "password" && setting.value?.toString() ==~ /[*\u2022\u25CF]+/
}

// The phone app's status page as [rows: settings by name, state: state by name], or [error: why not].
def phoneStatus(String phoneId) {
    def status = null
    try { status = phoneHubJson("/installedapp/statusJson/${phoneId}") } catch (e) {
        return [error: "The hub did not return the phone dashboard's settings: ${e.message ?: e}".toString()]
    }
    if (!(status?.appSettings instanceof List)) {
        return [error: hubSecurity ?
            "The hub did not return the phone dashboard's settings. Check the login under Hub file access." :
            "The hub did not return the phone dashboard's settings. If Hub Login Security is on, fill in Hub file access below first."]
    }
    def stateRows = [:]
    if (status.appState instanceof List) status.appState.each { if (it?.name != null) stateRows[it.name.toString()] = it.value }
    else if (status.appState instanceof Map) stateRows = status.appState
    def rows = [:]
    status.appSettings.each { if (it?.name != null) rows[it.name.toString()] = it }
    if (!rows.containsKey("lights") && !rows.containsKey("thermostats") && !stateRows.accessToken) {
        return [error: "App ${phoneId} is not a phone dashboard.".toString()]
    }
    return [rows: rows, state: stateRows]
}

// What is needed to reach the phone app's schedules. It keeps the phone's own password, so
// the tablet can have a different one.
def phoneLinkFrom(String phoneId, Map status) {
    def token = status.state.accessToken?.toString()
    if (!token) return null
    def link = [id: phoneId, token: token]
    def password = phoneSettingValue(status.rows.dashboardPassword)
    if (password && !phoneHiddenPassword("dashboardPassword", password)) link.password = password.value
    return link
}

def phoneCopyFrom(String phoneId) {
    def status = phoneStatus(phoneId)
    if (status.error) return [ok: false, error: status.error]
    def rows = status.rows
    def found = [:]
    def emptied = []
    def deviceIds = [] as Set
    phoneSettingNames().each { name ->
        def setting = phoneSettingValue(rows[name])
        if (setting?.count) deviceIds.addAll(setting.value instanceof List ? setting.value : [setting.value])
        if (setting != null) found[name] = setting
        else if (rows[name]?.type?.toString() ==~ /(capability|device)\..*/) emptied << name
    }
    // Read everything first: a page this app does not understand must not clear the selections.
    if (!deviceIds) return [ok: false, error: "No devices were found in the phone dashboard's settings. Nothing was changed."]
    int copied = 0
    def failed = []
    found.each { name, setting ->
        if (phoneHiddenPassword(name, setting)) { failed << name; return }
        try {
            app.updateSetting(name, [type: setting.type, value: setting.value])
            copied++
        } catch (e) {
            failed << name
            log.warn "mDash Tablet: could not copy setting ${name}: ${e.message ?: e}"
        }
    }
    // Nothing is selected there any more, so nothing stays selected here.
    emptied.each { name -> try { app.removeSetting(name) } catch (e) { log.warn "mDash Tablet: could not clear setting ${name}: ${e.message ?: e}" } }
    phoneStateNames().each { name ->
        def value = phoneStateValue(name, status.state[name])
        if (value != null) state[name] = value
    }
    def result = [ok: true, settings: copied, devices: deviceIds.size(), failed: failed, linked: false]
    // Stop sharing schedules is a choice that copying again does not undo.
    if (state.phoneShareOff != true) {
        def shared = phoneShare(phoneId, status)
        result.linked = shared.ok
        result.schedules = shared.count
        result.shareError = shared.error
    }
    return result
}

// Links the schedules after checking that the phone app really answers.
def phoneShare(String phoneId, Map known = null) {
    def status = known ?: phoneStatus(phoneId)
    if (status.error) return [ok: false, error: status.error]
    def link = phoneLinkFrom(phoneId, status)
    if (!link) return [ok: false, error: "The phone dashboard has no access token yet. Turn on OAuth for it and open its app page once."]
    def before = state.phoneLink
    state.phoneLink = link
    state.remove("phoneSession")
    def res = phoneCall("/schedules")
    def body = phoneBody(res)
    if (res.status == 200 && body?.schedules instanceof List) {
        state.remove("phoneShareOff")
        return [ok: true, count: body.schedules.size()]
    }
    // Keep a link that is already there: without it, this app would start running schedules of its own.
    if (before == null) state.remove("phoneLink")
    else if (before.id != link.id) state.phoneLink = before
    return [ok: false, error: phoneProblem(res)]
}

def phoneChosenId() {
    def id = phoneDashboard?.toString()?.trim() ?: phoneIdFromLink(phoneDashboardLink?.toString())
    if (id) return id
    def found = phoneDashboards()
    return found.size() == 1 ? found.keySet().first() : null
}

def phoneCopyFromUi() {
    state.remove("phoneCopyError")
    state.remove("phoneCopyOk")
    def id = phoneChosenId()
    if (!id) {
        state.phoneCopyError = "Choose a phone dashboard first."
        return
    }
    def result = phoneCopyFrom(id)
    if (result.ok != true) {
        state.phoneCopyError = result.error
        return
    }
    def text = "Copied ${result.devices} devices and ${result.settings} settings, with your favorites, room order and triggers."
    if (result.failed) text += " Not copied: ${result.failed.join(', ')}. Set these yourself below."
    state.phoneCopyOk = text
    if (result.shareError) state.phoneShareError = result.shareError
    else state.remove("phoneShareError")
    log.info "mDash Tablet: ${text}"
    try { updated() } catch (e) { log.warn "mDash Tablet: refresh after the copy failed: ${e.message ?: e}" }
}

def phoneShareFromUi() {
    state.remove("phoneShareError")
    state.remove("phoneShareOk")
    def id = phoneLinked() ? state.phoneLink.id.toString() : phoneChosenId()
    if (!id) {
        state.phoneShareError = "Choose a phone dashboard under Copy from your phone dashboard first."
        return
    }
    def shared = phoneShare(id)
    if (!shared.ok) {
        state.phoneShareError = shared.error
        return
    }
    state.phoneShareOk = "The phone dashboard answered. It has ${shared.count} schedule${shared.count == 1 ? '' : 's'}.".toString()
    try { initializeScheduler() } catch (e) { log.warn "mDash Tablet: scheduler init failed: ${e}" }
}

def phoneUnlinkFromUi() {
    ["phoneLink", "phoneSession", "phoneShareOk", "phoneShareError"].each { state.remove(it) }
    state.phoneShareOff = true
    try { initializeScheduler() } catch (e) { log.warn "mDash Tablet: scheduler init failed: ${e}" }
}

def phoneLinked() {
    return state.phoneLink?.id != null && state.phoneLink?.token != null
}

// Schedules made on the tablet before sharing. They are kept, but do not run while linked.
def phonePausedSchedules() {
    def parsed = parseSchedulesMapResult()
    return parsed.ok == true && parsed.map instanceof Map ? parsed.map : [:]
}

def phoneMoveSchedulesFromUi() {
    if (!phoneLinked()) return
    state.remove("phoneShareError")
    def map = phonePausedSchedules()
    int moved = 0
    def problems = []
    for (id in map.keySet().toList()) {
        def s = map[id]
        def res = phoneCall("/schedules/save", [:], [name: s?.name, enabled: s?.enabled == true, trigger: s?.trigger, action: s?.action, onlyInModes: s?.onlyInModes ?: []])
        if (res.status == 200 && phoneBody(res)?.ok == true) {
            map.remove(id)
            saveSchedulesMap(map)
            moved++
        } else problems << "${s?.name ?: id}: ${phoneProblem(res)}".toString()
    }
    state.phoneShareOk = "Moved ${moved} schedule${moved == 1 ? '' : 's'} to the phone dashboard.".toString()
    if (problems) state.phoneShareError = "Not moved. " + problems.join(" ")
}

def phoneHttp(String path, Map query, body) {
    def out = [status: 0, text: ""]
    def params = [
        uri: "http://127.0.0.1:8080/apps/api/${state.phoneLink.id}${path}".toString(),
        query: [access_token: state.phoneLink.token.toString()] + (query ?: [:]),
        contentType: "text/plain", textParser: true, timeout: 30
    ]
    def read = { resp ->
        out.status = (resp?.status ?: 0) as Integer
        def data = resp?.data
        def text = null
        try { text = data?.text } catch (e) { text = null }
        out.text = (text != null ? text : (data ?: "")).toString()
    }
    try {
        if (body != null) {
            params.requestContentType = "application/json"
            params.body = groovy.json.JsonOutput.toJson(body)
            httpPost(params, read)
        } else {
            httpGet(params, read)
        }
    } catch (e) {
        // The hub throws for 4xx and 5xx. Those answers carry the message the dashboard shows.
        def resp = null
        try { resp = e.response } catch (ignored) { resp = null }
        if (resp != null) read(resp)
        else out.error = e.message ?: e.toString()
    }
    return out
}

def phoneSend(String path, Map query, body) {
    def session = state.phoneSession?.toString()
    return phoneHttp(path, session ? (query ?: [:]) + [dash_session: session] : query, body)
}

// One request to the phone app, signing in again when it asks for that.
def phoneCall(String path, Map query = [:], body = null) {
    def res = phoneSend(path, query, body)
    if (res.status == 401 && phoneUnlock()) res = phoneSend(path, query, body)
    if (res.status == 401 && phoneRelink()) {
        res = phoneSend(path, query, body)
        if (res.status == 401 && phoneUnlock()) res = phoneSend(path, query, body)
    }
    return res
}

// The phone dashboard may ask for its own password. A refused one is not sent again: five wrong
// tries make the phone dashboard refuse everybody's password for a while.
def phoneUnlock() {
    def link = state.phoneLink
    if (link?.refused == true) return false
    def password = link?.password?.toString() ?: dashboardPassword?.toString()?.trim()
    if (!password) return false
    def res = phoneHttp("/auth/unlock", [:], [password: password])
    def session = phoneBody(res)?.session
    if (session) { state.phoneSession = session.toString(); return true }
    if (res.status == 403) state.phoneLink = link + [refused: true]
    return false
}

// The phone app's password or token may have changed since. Looks again, at most every ten minutes.
def phoneRelink() {
    long last = 0L
    try { last = (state.phoneRelinkAt ?: 0L) as long } catch (e) { last = 0L }
    if (now() - last < 600000L) return false
    state.phoneRelinkAt = now()
    def old = state.phoneLink
    def status = phoneStatus(old.id.toString())
    def link = status.error ? null : phoneLinkFrom(old.id.toString(), status)
    if (!link || (link.token == old.token?.toString() && link.password == old.password?.toString())) return false
    state.phoneLink = link
    state.remove("phoneSession")
    return true
}

def phoneBody(res) {
    def text = res?.text?.trim()
    if (!text?.startsWith("{")) return null
    try { return new groovy.json.JsonSlurper().parseText(text) } catch (e) { return null }
}

// Why a request failed, for the person reading it.
def phoneProblem(res) {
    if (res.status == 401) return "The phone dashboard did not accept this tablet's sign-in. Open the mDash Tablet app on the hub and press Check the connection."
    if (res.status == 404 && !phoneBody(res)?.error) return "The phone dashboard was not found. If you installed it again, stop sharing schedules in the mDash Tablet app and share them again."
    def error = phoneBody(res)?.error?.toString()
    if (error == "scheduler disabled") return "The scheduler is turned off in the phone dashboard's settings."
    def m = (error ?: "") =~ /^(?:device|thermostat) (\d+) is not available in the .* picker$/
    if (m.find()) {
        def name = null
        try { name = findDashboardDevice(m.group(1))?.displayName } catch (e) { name = null }
        return "${name ?: 'Device ' + m.group(1)} is not selected in the phone dashboard. Select it there too, because the phone dashboard runs the schedules.".toString()
    }
    return error ?: "The phone dashboard did not answer. Its schedules cannot be shown."
}

def phoneProxy(String path, boolean post = false) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = null
    if (post) {
        def sent = parseRequestJson()
        body = sent instanceof Map ? sent.findAll { k, v -> k.toString() != "dash_session" } : [:]
    }
    def query = [:]
    ["span", "days", "day"].each { name -> if (params?."${name}" != null) query[name] = params."${name}".toString() }
    def res = phoneCall(path, query, body)
    def answer = phoneBody(res)
    if (answer == null || res.status == 401 || (path.startsWith("/schedules") && answer.ok != true)) {
        if (answer == null) log.warn "mDash Tablet: phone dashboard ${path} failed: ${res.error ?: res.status}"
        // Not 401: the browser would ask for the tablet's own password.
        def status = res.status == 401 ? 409 : (answer == null ? 502 : res.status)
        def failure = (answer instanceof Map && res.status != 401 ? answer : [:]) + [ok: false, error: phoneProblem(res)]
        ["dashSession", "dashSessionExpiresAt"].each { failure.remove(it) }
        return renderJsonNoStore(groovy.json.JsonOutput.toJson(failure), status)
    }
    // Its session belongs to this app, not to the browser.
    def text = res.text.trim().replaceAll(/,"dashSession":"[^"]*","dashSessionExpiresAt":\d+/, "")
    return renderJsonNoStore(withAuthJson(text), res.status ?: 200)
}

// Shabbat, holidays and Synagogue live in packages that belong to the phone dashboard.
def phoneFilePresent(String fileName) {
    if (!phoneLinked()) return false
    try { return fileNamePresent(listLocalFileNames(), fileName) } catch (e) { return false }
}

def holidayFilePresent() { return phoneFilePresent(assetJsHolidayFile()) }
def synagogueFilePresent() { return phoneFilePresent(assetJsSynagogueFile()) }
def holidaysAvailable() { return schedulerIsEnabled() && holidayFilePresent() }
def synagogueAvailable() { return synagogueFilePresent() }

def phoneOnly(String path, boolean post = false) {
    if (!phoneLinked()) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
    return phoneProxy(path, post)
}

def holidaysGet() { return phoneOnly("/holidays") }
def holidaysLaterGet() { return phoneOnly("/holidays/later") }
def holidaysSave() { return phoneOnly("/holidays/save", true) }
def holidaysPreview() { return phoneOnly("/holidays/preview", true) }
def holidaysTest() { return phoneOnly("/holidays/test", true) }
def holidaysSkip() { return phoneOnly("/holidays/skip", true) }
def holidaysRefresh() { return phoneOnly("/holidays/refresh", true) }
def synagogueGet() { return phoneOnly("/synagogue") }
def synagogueDaysGet() { return phoneOnly("/synagogue/days") }
def synagogueSave() { return phoneOnly("/synagogue/save", true) }
def synagoguePreview() { return phoneOnly("/synagogue/preview", true) }
def synagogueSkip() { return phoneOnly("/synagogue/skip", true) }
def synagogueRefresh() { return phoneOnly("/synagogue/refresh", true) }

// ---------------------------------------------------------------------------
// Screensaver: the layout is made on the tablet and stored here, so every tablet shows it
// ---------------------------------------------------------------------------
def maxSaverBytes() { return 32768 }
def maxSaverPhotos() { return 300 }

def saverJsonFragment() {
    def saved = state.saverJson?.toString()
    def out = new StringBuilder()
    out << ',"saver":' << (saved ? saved : "null")
    out << ',"tempScale":' << jsonStr(getTemperatureScale()?.toString() ?: "F")
    // Two decimals is within about a kilometer: enough for a forecast, and all a weather service gets.
    def lat = null, lon = null
    try {
        lat = location.latitude == null ? null : new BigDecimal(location.latitude.toString()).setScale(2, BigDecimal.ROUND_HALF_UP)
        lon = location.longitude == null ? null : new BigDecimal(location.longitude.toString()).setScale(2, BigDecimal.ROUND_HALF_UP)
    } catch (e) { lat = null }
    if (lat != null && lon != null) out << ',"lat":' << lat.toPlainString() << ',"lon":' << lon.toPlainString()
    return out.toString()
}

def saveSaver() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def saver = parseRequestJson()?.saver
    if (!(saver instanceof Map) || !((saver.screens ?: saver.widgets) instanceof List)) {
        return renderJsonNoStore('{"ok":false,"error":"missing screensaver"}', 400)
    }
    def json = groovy.json.JsonOutput.toJson(saver)
    if (json.length() > maxSaverBytes()) {
        return renderJsonNoStore('{"ok":false,"error":"This screensaver is too large to save. Remove some screens, widgets or photo links."}', 413)
    }
    state.saverJson = json
    return renderJsonNoStore(withAuthJson('{"ok":true}'), 200)
}

// The designer asks for an album before it is saved. Only Google's own shared-album addresses,
// so a link cannot make the hub call something else.
def saverAlbumUrl() {
    def url = params?.url?.toString()?.trim()
    return url && url ==~ /https:\/\/(photos\.app\.goo\.gl\/[A-Za-z0-9_-]+|photos\.google\.com\/share\/[A-Za-z0-9_?=&%-]+)/ ? url : null
}

def saverPhotosFromHtml(String html) {
    def found = [] as LinkedHashSet
    def m = (html ?: "") =~ /"(https:\/\/lh3\.googleusercontent\.com\/(?:pw\/)?[A-Za-z0-9_-]{40,})",\s*\d+,\s*\d+/
    while (found.size() < maxSaverPhotos() && m.find()) found << m.group(1)
    return found as List
}

// Sends the photo addresses only. The tablet loads the pictures from Google, not through the hub.
def saverPhotosGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def url = saverAlbumUrl()
    if (!url) return renderJsonNoStore('{"ok":false,"error":"no album"}', 404)
    def key = app.id.toString() + "|" + url
    def cached = SAVER_PHOTO_CACHE.get(key)
    long age = cached ? now() - (cached.at as long) : Long.MAX_VALUE
    long keepMs = params?.fresh?.toString() == "1" ? 600000L : 21600000L
    if (age > keepMs) {
        try {
            def html = ""
            httpGet([uri: url, contentType: "text/html", textParser: true, timeout: 30]) { resp -> html = resp?.data?.text?.toString() ?: "" }
            def photos = saverPhotosFromHtml(html)
            if (photos) {
                cached = [at: now(), photos: photos]
                if (SAVER_PHOTO_CACHE.size() >= 12) SAVER_PHOTO_CACHE.clear()
                SAVER_PHOTO_CACHE.put(key, cached)
            }
        } catch (e) {
            log.warn "mDash Tablet: could not read the photo album: ${e.message ?: e}"
        }
    }
    if (!cached) return renderJsonNoStore('{"ok":false,"error":"No photos found. Check that the album is shared by link."}', 502)
    return renderJsonNoStore(withAuthJson('{"ok":true,"photos":' + groovy.json.JsonOutput.toJson(cached.photos) + '}'), 200)
}

// ---------------------------------------------------------------------------
// Google Calendar: each calendar is read from its secret iCal address. The address stays on
// the hub. A tablet gets the events only, and works out repeats itself.
// ---------------------------------------------------------------------------
def maxCalendars() { return 8 }
// The Cloud link carries about 128 KB per answer, so events are sent in parts.
def calendarPartBytes() { return 90000 }
def calendarKeepMs() { return 900000L }

def calendarList() { return state.calendars instanceof List ? state.calendars : [] }
// Open until a calendar is connected, and for a while after that to show that it worked.
def calendarSectionCollapsed() {
    return calendarList() && !state.calendarError && now() - ((state.calendarAddedAt ?: 0) as long) > 600000L
}
def calendarKey(cal) { return app.id.toString() + "|" + cal.url }

def calendarName(cal) {
    def own = settings["calendarName_${cal.id}".toString()]?.toString()?.trim()
    if (own) return own
    def name = CALENDAR_CACHE.get(calendarKey(cal))?.name ?: cal.name
    // A person's main calendar is named after their address.
    return name?.toString()?.trim()?.replaceAll(/@.*/, "") ?: "Calendar"
}

// [url: ...] or [error: ...]. Only Google's own calendar files, so a link cannot make the hub call something else.
def calendarLink(text) {
    def url = text?.toString()?.trim() ?: ""
    url = url.replaceFirst(/(?i)^webcal:/, "https:")
    if (url ==~ /https:\/\/(calendar|www)\.google\.com\/calendar\/ical\/[A-Za-z0-9_.%@+-]+\/(public|private-[A-Za-z0-9]+)\/(basic|full)\.ics/) return [url: url]
    if (url ==~ /(?i)https?:\/\/(calendar|www)\.google\.com\/.*/) {
        return [error: "That is a link to the calendar's page. Copy the one under Secret address in iCal format. It ends with basic.ics."]
    }
    return [error: "That is not a Google Calendar address. It starts with https://calendar.google.com/calendar/ical/ and ends with basic.ics."]
}

// Pasting the address is all there is to do, so this runs when the page is shown again after it.
def calendarAddFromUi() {
    def text = calendarLinkInput?.toString()?.trim()
    if (!text) return
    app.removeSetting("calendarLinkInput")
    state.remove("calendarError")
    for (part in text.split(/\s+/)) {
        def link = calendarLink(part)
        if (link.error) { state.calendarError = link.error; continue }
        def cals = calendarList()
        if (cals.any { it.url == link.url }) continue
        if (cals.size() >= maxCalendars()) { state.calendarError = "You can add up to ${maxCalendars()} calendars.".toString(); continue }
        int n = 1
        while (cals.any { it.id == "c${n}".toString() }) n++
        def cal = [id: "c${n}".toString(), url: link.url]
        def problem = null
        try {
            httpGet([uri: cal.url, contentType: "text/plain", textParser: true, timeout: 30]) { resp ->
                problem = calendarStore(cal, resp?.data?.text?.toString())
            }
        } catch (e) {
            problem = calendarProblem(calendarStatusOf(e), e.message)
        }
        if (problem) { state.calendarError = problem; continue }
        cal.name = CALENDAR_CACHE.get(calendarKey(cal)).name
        state.calendars = cals + [cal]
        state.calendarAddedAt = now()
    }
}

def calendarRemoveFromUi(String id) {
    calendarList().findAll { it.id == id }.each { CALENDAR_CACHE.remove(calendarKey(it)) }
    state.calendars = calendarList().findAll { it.id != id }
    app.removeSetting("calendarName_${id}".toString())
    state.remove("calendarError")
}

def calendarStatusOf(e) {
    try { return (e.response?.status ?: 0) as int } catch (ignored) { return 0 }
}

def calendarProblem(int status, message) {
    if (status in [401, 403, 404, 410]) return "Google does not know this address. If it was reset, copy the new one."
    return "Google Calendar did not answer: ${message ?: 'status ' + status}".toString()
}

// Keeps what was read. Returns what is wrong, or null.
def calendarStore(cal, String text) {
    if (!text?.contains("BEGIN:VCALENDAR")) return "Google did not send a calendar from this address."
    def me = ""
    try { me = URLDecoder.decode(cal.url.split("/")[5], "UTF-8").toLowerCase() } catch (e) {}
    def range = calendarRange()
    def read = calendarParse(text, me, range.from, range.to)
    CALENDAR_CACHE.put(calendarKey(cal), [at: now(), tried: now(), name: read.name, events: read.events, rev: read.events.hashCode(), from: range.from])
    return null
}

// Last year, this year and next year, as yyyymmdd.
def calendarRange() {
    def today = Calendar.getInstance(hubZone())
    today.setTimeInMillis(now())
    int year = today.get(Calendar.YEAR)
    return [from: (year - 1) * 10000 + 101, to: (year + 1) * 10000 + 1231]
}

def calendarText(String v) {
    if (v.indexOf("\\") < 0) return v
    def out = new StringBuilder()
    for (int i = 0; i < v.length(); i++) {
        def c = v.substring(i, i + 1)
        if (c == "\\" && i + 1 < v.length()) {
            i++
            c = v.substring(i, i + 1)
            if (c == "n" || c == "N") c = " "
        }
        out.append(c)
    }
    return out.toString()
}

// The day in the first line of an event that starts with name, as yyyymmdd, or 0.
def calendarDay(String block, String name) {
    int at = block.indexOf("\n" + name)
    if (at < 0) return 0
    int end = block.indexOf("\n", at + 1)
    def line = block.substring(at + 1, end < 0 ? block.length() : end)
    def value = line.substring(line.lastIndexOf(":") + 1)
    return value.length() >= 8 && value.substring(0, 8).isInteger() ? value.substring(0, 8) as int : 0
}

// Each event becomes a small JSON text: s start, e end, d duration, z and ez their time zones,
// t title, l place, r repeat rule, x days left out, a days added, u the series it belongs to,
// i the time in the series that it replaces, k when that time was cancelled.
def calendarParse(String raw, String me, int from, int to) {
    def text = raw.replace("\r\n", "\n").replace("\n ", "").replace("\n\t", "")
    def events = []
    def series = [:]
    int at = text.indexOf("\nBEGIN:VEVENT")
    def head = at < 0 ? text : text.substring(0, at)
    def name = ""
    head.split("\n").each { if (it.startsWith("X-WR-CALNAME")) name = calendarText(it.substring(it.indexOf(":") + 1)) }
    while (at >= 0) {
        int stop = text.indexOf("\nEND:VEVENT", at)
        if (stop < 0) break
        def block = text.substring(at + 13, stop)
        at = text.indexOf("\nBEGIN:VEVENT", stop)
        boolean repeats = block.indexOf("\nRRULE") >= 0 || block.indexOf("\nRDATE") >= 0
        int start = calendarDay(block, "DTSTART")
        if (!start) continue
        // Most of an old calendar ends here, before the slower part. A day more on both sides covers time zones.
        int last = Math.max(start, calendarDay(block, "DTEND"))
        int replaces = calendarDay(block, "RECURRENCE-ID")
        boolean inRange = start <= to + 1 && (repeats || last >= from - 1)
        if (!inRange && !(replaces >= from - 1 && replaces <= to + 1)) continue
        def e = calendarEvent(block, me)
        if (e.r) {
            def until = e.r =~ /UNTIL=(\d{8})/
            if (until.find() && (until.group(1) as int) < from - 1) continue
        }
        if (e.k && !e.i) continue
        if (e.r || e.a || e.i) {
            def uid = e.u ?: ""
            if (!series.containsKey(uid)) series[uid] = series.size() + 1
            e.u = series[uid]
        } else e.remove("u")
        if (e.k) e.keySet().retainAll(["u", "i", "iz", "z", "k"]) // iz is left out when it is the same as z
        events << groovy.json.JsonOutput.toJson(e)
    }
    return [name: name, events: events]
}

def calendarEvent(String block, String me) {
    def e = [:]
    def left = []
    def added = []
    boolean inside = false
    for (line in block.split("\n")) {
        // An alarm inside the event has a description and times of its own.
        if (line.startsWith("BEGIN:")) { inside = true; continue }
        if (line.startsWith("END:")) { inside = false; continue }
        if (inside) continue
        int colon = line.indexOf(":")
        if (colon < 1) continue
        def key = line.substring(0, colon)
        int semi = key.indexOf(";")
        def params = semi < 0 ? "" : key.substring(semi)
        if (semi > 0) key = key.substring(0, semi)
        if (key == "ATTENDEE") {
            if (me && params.contains("PARTSTAT=DECLINED") && line.toLowerCase().endsWith("mailto:" + me)) e.k = 1
            continue
        }
        if (!(key in ["UID", "SUMMARY", "LOCATION", "DTSTART", "DTEND", "DURATION", "RRULE", "EXDATE", "RDATE", "RECURRENCE-ID", "STATUS"])) continue
        def value = line.substring(colon + 1).trim()
        def zone = ""
        int tz = params.indexOf(";TZID=")
        if (tz >= 0) zone = params.substring(tz + 6).replaceAll(/;.*/, "").replace("\"", "")
        switch (key) {
            case "UID": e.u = value; break
            case "SUMMARY": e.t = calendarText(value); break
            case "LOCATION": if (value) e.l = calendarText(value).take(160); break
            case "DTSTART": e.s = value; if (zone) e.z = zone; break
            case "DTEND": e.e = value; if (zone) e.ez = zone; break
            case "DURATION": e.d = value; break
            case "RRULE": e.r = value; break
            case "EXDATE": value.split(",").each { left << it }; break
            case "RDATE": value.split(",").each { added << it.replaceAll(/\/.*/, "") }; break
            case "RECURRENCE-ID": e.i = value; if (zone) e.iz = zone; break
            case "STATUS": if (value == "CANCELLED") e.k = 1; break
        }
    }
    if (e.ez == e.z) e.remove("ez")
    if (e.iz == e.z) e.remove("iz")
    if (left) e.x = left
    if (added) e.a = added
    return e
}

// Asks Google in the background, so a slow answer never holds up a light. Returns true while waiting.
def calendarRefresh() {
    boolean waiting = false
    int from = calendarRange().from
    for (cal in calendarList()) {
        def key = calendarKey(cal)
        def got = CALENDAR_CACHE.get(key)
        long sinceTry = got?.tried ? now() - (got.tried as long) : Long.MAX_VALUE
        if (got?.busy && sinceTry < 60000L) { waiting = true; continue }
        boolean due = got?.from != from || got?.busy || sinceTry > calendarKeepMs()
        if (!due || sinceTry < 60000L) continue
        CALENDAR_CACHE.put(key, (got ?: [:]) + [tried: now(), busy: true])
        try {
            asynchttpGet("calendarArrived", [uri: cal.url, contentType: "text/plain", timeout: 30], [id: cal.id])
            waiting = true
        } catch (e) {
            calendarFailed(cal, 0, e.message)
        }
    }
    return waiting
}

def calendarArrived(resp, data) {
    def cal = calendarList().find { it.id == data?.id }
    if (!cal) return
    try {
        int status = (resp?.status ?: 0) as int
        if (status != 200) { calendarFailed(cal, status, null); return }
        def problem = calendarStore(cal, resp.data?.toString())
        if (problem) calendarFailed(cal, 200, problem)
    } catch (e) {
        calendarFailed(cal, 0, e.message)
    }
}

// The events read before stay.
def calendarFailed(cal, int status, message) {
    def key = calendarKey(cal)
    def problem = status == 200 ? message : calendarProblem(status, message)
    CALENDAR_CACHE.put(key, (CALENDAR_CACHE.get(key) ?: [:]) + [tried: now(), busy: false, error: problem])
    log.warn "mDash Tablet: could not read the calendar ${calendarName(cal)}: ${problem}"
}

// rev: what the tablet has already. part: how many events it got in the parts before.
// ---------------------------------------------------------------------------
// /history - what one door, lock or thermostat did since yesterday, read when someone taps it
// ---------------------------------------------------------------------------
// The app answers one request at a time, so a long history would hold up the commands behind it.
// max: the most events read for one tap.
def historySpec(String kind) {
    switch (kind) {
        case "lock": return [list: locks, state: "lock", attrs: ["lock"], max: 200]
        case "garage": return [list: garageDoors, state: "door", attrs: ["door"], max: 200]
        case "contact": return [list: contactSensors, state: "contact", attrs: ["contact"], max: 200]
        case "tstat": return [list: allThermostats(), state: "thermostatOperatingState", max: 500,
            attrs: ["thermostatOperatingState", "thermostatMode", "heatingSetpoint", "coolingSetpoint", "thermostatFanMode"]]
    }
    return null
}

// The state before the first change in rows. The hub deletes old events, so it can be unknown.
def historyBefore(dev, spec, List rows) {
    def changes = rows.findAll { it.name == spec.state }
    if (!changes) return null
    try {
        // Newest first, so one more than was read already is the one before.
        def older = asDeviceList(dev.events([max: changes.size() + 1, name: spec.state])).findAll {
            it?.name?.toString() == spec.state && it.date != null && it.date.time < changes[0].at
        }
        return older ? older.max { it.date.time }.value?.toString() : null
    } catch (e) {
        return null
    }
}

// events: [time, attribute, value, text], and temps: [time, degrees], oldest first.
// before: the state it was in before the first of them, or null when the hub no longer knows.
// from: where the history starts. It is later than yesterday when there was too much to read.
def historyGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def kind = params?.kind?.toString()
    def id = params?.id?.toString()
    def spec = historySpec(kind)
    def dev = id ? asDeviceList(spec?.list).find { it?.id?.toString() == id } : null
    if (dev == null) return renderJsonNoStore('{"ok":false,"error":"unknown device"}', 404)
    long started = now()
    def cal = Calendar.getInstance(TimeZone.getTimeZone(hubTimeZoneId()))
    cal.setTimeInMillis(started)
    for (field in [Calendar.HOUR_OF_DAY, Calendar.MINUTE, Calendar.SECOND, Calendar.MILLISECOND]) cal.set(field, 0)
    long today = cal.getTimeInMillis()
    cal.add(Calendar.DATE, 1)
    long tomorrow = cal.getTimeInMillis()
    cal.add(Calendar.DATE, -2)
    long from = cal.getTimeInMillis()
    long yesterday = from
    def found
    try {
        found = asDeviceList(dev.eventsSince(new Date(from), [max: spec.max]))
    } catch (e) {
        log.warn "mDash Tablet: no history for ${dev.displayName}: ${e.message ?: e}"
        return renderJsonNoStore('{"ok":false,"error":"the hub could not read the history"}', 500)
    }
    def rows = []
    for (ev in found) {
        def at = ev?.date?.time
        if (at != null) rows << [at: at as long, name: ev.name?.toString(), ev: ev]
    }
    rows.sort { it.at }
    if (rows && found.size() >= spec.max) from = Math.max(from, rows[0].at)
    def events = []
    def temps = []
    long tempAt = 0L
    def lastTemp = null
    for (row in rows) {
        if (row.name == "temperature" && kind == "tstat") {
            def v = numOrNull(row.ev.value)
            if (v == "null") continue
            lastTemp = "[" + row.at + "," + v + "]"
            // One reading in five minutes draws the same line.
            if (row.at - tempAt < 300000L) continue
            tempAt = row.at
            temps << lastTemp
            lastTemp = null
        } else if (spec.attrs.contains(row.name)) {
            def text = kind == "lock" ? row.ev.descriptionText?.toString() : null
            // A lock's own name can hold words that read like a person, as in "Door by Garage".
            def own = (row.ev.displayName ?: dev.displayName)?.toString()
            if (text && own && text.startsWith(own)) text = text.substring(own.length()).trim()
            if (text && text.length() > 160) text = text.substring(0, 160)
            events << "[" + row.at + "," + jsonStr(row.name) + "," + jsonStr(row.ev.value) + (text ? "," + jsonStr(text) : "") + "]"
        }
    }
    if (lastTemp) temps << lastTemp
    def before = historyBefore(dev, spec, rows)
    def out = new StringBuilder()
    out << '{"ok":true,"now":' << started << ',"tz":' << jsonStr(hubTimeZoneId())
    out << ',"yesterday":' << yesterday << ',"today":' << today << ',"tomorrow":' << tomorrow << ',"from":' << from
    // For day and night in the graph.
    def sun = null
    try { sun = getSunriseAndSunset([:]) } catch (e) { sun = null }
    out << ',"rise":' << (sun?.sunrise?.time ?: "null") << ',"set":' << (sun?.sunset?.time ?: "null")
    out << ',"state":' << jsonStr(spec.state) << ',"current":' << jsonStr(safeCurrent(dev, spec.state)) << ',"before":' << (before == null ? "null" : jsonStr(before))
    out << ',"events":[' << events.join(",") << '],"temps":[' << temps.join(",") << ']'
    out << ',"took":' << (now() - started) << '}'
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

// ---------------------------------------------------------------------------
// Announcements: a recording from the tablet, played on the chosen speakers.
// The tablet sends it as MP3 in small base64 pieces, because Hubitat's cloud limits a message to
// 128 KB and changes binary data. It is kept in File Manager only for as long as the speakers need it.
// Playing is done by the app mDash Tablet Speakers, so that this one stays free for the dashboard.
// ---------------------------------------------------------------------------
def announceChosen() {
    def seen = [:]
    for (d in asDeviceList(announceSpeakers) + asDeviceList(announcePlayers)) {
        def id = d?.id?.toString()
        if (id && !seen.containsKey(id)) seen[id] = d
    }
    return seen.values() as List
}

def announceTypeName(d) {
    try { return (d.typeName ?: "").toString().toLowerCase() } catch (e) { return "" }
}

def announceCanPlay(d) {
    return deviceHasCommand(d, "playTrack") && !announceTypeName(d).contains("echo speaks")
}

def announceDevices() { return announceChosen().findAll { announceCanPlay(it) } }

def announceOn() { return announceChosen().any { announceCanPlay(it) } }

def initializeAnnounce() {
    announceCleanup(600000L)
    if (announceOn()) announcePlayer()
    else {
        state.remove("announceError")
        state.remove("announceHidden") // choosing speakers again brings the card back
    }
}

// The app that uses the speakers. Null when its code is not on the hub.
def announcePlayer() {
    def player = getChildApps()?.find { it.name == "mDash Tablet Speakers" }
    if (player == null) {
        try {
            player = addChildApp("mDash", "mDash Tablet Speakers", "mDash Tablet Speakers")
        } catch (e) {
            state.announceError = "The app code mDash Tablet Speakers is missing on this hub. In Hubitat Package Manager, choose Repair for mDash Tablet."
            log.warn "mDash Tablet: could not add mDash Tablet Speakers: ${e.message ?: e}"
            return null
        }
    }
    if (state.announceError) state.remove("announceError")
    return player
}

def announceGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def out = new StringBuilder('{"ok":true,"ready":')
    out << (announcePlayer() != null) << ',"lead":' << announceLeadSeconds() << ',"speakers":['
    out << announceDevices().collect { d ->
        def type = announceTypeName(d)
        def kind = type.contains("airplay") || type.contains("homepod") ? "AirPlay" : type.contains("chromecast") || type.contains("google") ? "Chromecast" : type.contains("sonos") ? "Sonos" : "Speaker"
        def health = (safeCurrent(d, "healthStatus") ?: safeCurrent(d, "networkStatus"))?.toString()?.toLowerCase()
        '{"id":' + jsonStr(d.id) + ',"name":' + jsonStr(d.displayName ?: d.name) + ',"kind":"' + kind + '"' + (health == "offline" ? ',"offline":true' : "") + "}"
    }.join(",")
    out << "]}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def announceLeadSeconds() {
    def lead = settings?.announceLead?.toString()
    return lead in ["0", "1", "2"] ? lead : "1"
}

// Answers a page from the cloud link that sends straight to the hub over the local network, so it may come
// from that origin. Such a request is plain text to keep the browser from asking for permission first.
def announcePart() {
    if (!guardDashboardAccess()) return renderAnnouncePart('{"ok":false,"error":"auth required"}', 401)
    def body = announceBody()
    def id = body?.id?.toString()
    def data = body?.data?.toString()
    int part = -1, of = 0
    try { part = body.part as int; of = body.of as int } catch (e) {}
    if (!(id ==~ /[0-9a-f]{16,40}/) || !data || of < 1 || of > 8 || part < 0 || part >= of || data.length() > 90000 || !(data ==~ /[A-Za-z0-9+\/=]+/)) {
        return renderAnnouncePart('{"ok":false,"error":"invalid piece"}', 400)
    }
    long started = now()
    String mine = app.id + ":"
    for (key in new ArrayList(ANNOUNCE_PARTS.keySet())) {
        if (started - (ANNOUNCE_PARTS.get(key)?.at ?: 0L) > 300000L) ANNOUNCE_PARTS.remove(key)
    }
    def kept = ANNOUNCE_PARTS.get(mine + id)
    if (kept == null) {
        // At most four are kept. One that was stopped halfway makes room, one that is still arriving does not.
        def others = ANNOUNCE_PARTS.findAll { it.key.startsWith(mine) }
        if (others.size() >= 4) {
            def idle = others.min { it.value.last }
            if (started - idle.value.last < 10000L) return renderAnnouncePart('{"ok":false,"error":"too many recordings at once"}', 429)
            ANNOUNCE_PARTS.remove(idle.key)
        }
        kept = [at: started, last: started, of: of, parts: new java.util.concurrent.ConcurrentHashMap()]
        ANNOUNCE_PARTS.put(mine + id, kept)
    }
    if (kept.of != of) return renderAnnouncePart('{"ok":false,"error":"invalid piece"}', 400)
    kept.parts.put(part, data)
    kept.last = started
    return renderAnnouncePart(withAuthJson('{"ok":true,"got":' + kept.parts.size() + "}"), 200)
}

def renderAnnouncePart(String json, int status) {
    return render(contentType: "application/json", data: json, status: status,
        headers: noStoreHeaders() + ["Access-Control-Allow-Origin": "https://cloud.hubitat.com", "Vary": "Origin"])
}

def announceBody() {
    def body = null
    try { body = request?.JSON } catch (e) {}
    if (body instanceof Map && body) return body
    for (name in ["body", "postBody", "content"]) {
        def raw = null
        try { raw = request?."${name}" } catch (e) {}
        if (raw instanceof Map && raw) return raw
        if (!raw) continue
        try {
            def parsed = new groovy.json.JsonSlurper().parseText(raw.toString())
            if (parsed instanceof Map) return parsed
        } catch (e) {}
    }
    return null
}

def announcePlay() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = announceBody()
    def id = body?.id?.toString()
    def wanted = asDeviceList(body?.speakers).collect { it.toString() }
    def speakers = announceDevices().findAll { wanted.contains(it.id.toString()) }
    if (!speakers) return announceError("Choose a speaker", 400)
    def kept = id ? ANNOUNCE_PARTS.get(app.id + ":" + id) : null
    def missing = kept == null ? null : (0..<(kept.of as int)).findAll { !kept.parts.containsKey(it) }
    if (kept == null || missing) return announceError("The recording did not arrive", 409)
    def player = announcePlayer()
    if (player == null) return announceError("Update mDash Tablet in Hubitat Package Manager", 503)

    byte[] mp3 = null
    try { mp3 = (0..<(kept.of as int)).collect { kept.parts.get(it) }.join("").decodeBase64() } catch (e) {}
    // Every MP3 frame starts with these eleven bits.
    if (mp3 == null || mp3.length < 400 || (mp3[0] & 0xFF) != 0xFF || (mp3[1] & 0xE0) != 0xE0) {
        ANNOUNCE_PARTS.remove(app.id + ":" + id)
        return announceError("The recording could not be read", 400)
    }
    long ms = Math.round(mp3.length / 4.0d) // 32 kbit a second
    announceCleanup(600000L)
    def file = "mdt-announce-${UUID.randomUUID().toString().substring(0, 13)}.mp3".toString()
    // On the list first, so that it is removed even when the hub stops halfway.
    state.announceFiles = asDeviceList(state.announceFiles) + [[name: file, at: now()]]
    if (!announceStore(file, mp3)) return announceError("The hub could not save the recording", 500)
    ANNOUNCE_PARTS.remove(app.id + ":" + id)

    def volume = null
    try { if (body.volume != null) volume = Math.max(0, Math.min(100, body.volume as int)) } catch (e) {}
    def job = UUID.randomUUID().toString()
    // A speaker cannot log in. With Hub Login Security on it gets the recording from this app instead.
    def url = announceNeedsLogin(file) ? "${getFullLocalApiServerUrl()}/announce/message.mp3?access_token=${state.accessToken}&file=${file}" : "http://${location.hub.localIP}/local/${file}"
    player.play([id: job, url: url.toString(), ms: ms, volume: volume], speakers)
    runInMillis(ms + 660000L, "announceCleanupJob", [overwrite: true])
    return renderJsonNoStore(withAuthJson('{"ok":true,"job":' + jsonStr(job) + ',"ms":' + ms + "}"), 200)
}

def announceError(String text, int status) {
    return renderJsonNoStore(withAuthJson('{"ok":false,"error":' + jsonStr(text) + "}"), status)
}

// The hub sometimes refuses a file for a moment.
def announceStore(String file, byte[] bytes) {
    for (int i = 0; i < 3; i++) {
        if (i) pauseExecution(250)
        try {
            uploadHubFile(file, bytes)
            return true
        } catch (e) {
            if (i == 2) log.error "mDash Tablet: the announcement was not saved: ${e.message ?: e}"
        }
    }
    return false
}

// Only a clear answer counts: anything else is left for the speaker to find out.
def announceNeedsLogin(String file) {
    boolean login = false
    try {
        httpGet([uri: "${hubBaseUri()}/local/${file}".toString(), timeout: 5, contentType: "application/octet-stream", followRedirects: false]) { resp ->
            int status = (resp?.status ?: 200) as int
            login = status in [301, 302, 303, 307, 401, 403] || (resp?.contentType ?: "").toString().contains("html")
        }
    } catch (e) {
        def status = null
        try { status = e.response?.status as Integer } catch (x) {}
        login = status in [301, 302, 303, 307, 401, 403]
    }
    return login
}

// For a speaker, which has no dashboard password. The name of the recording is random and only good for minutes.
def announceMessage() {
    def file = asDeviceList(state.announceFiles).find { it.name == params?.file?.toString() }?.name
    byte[] mp3 = null
    try { if (file) mp3 = downloadHubFile(file.toString()) } catch (e) { log.warn "mDash Tablet: the announcement could not be read: ${e.message ?: e}" }
    if (!mp3) return renderNoStore("text/plain", "not found", 404)
    return renderNoStore("audio/mpeg", new String(mp3, "ISO-8859-1"), 200)
}

def announceStatus() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def player = getChildApps()?.find { it.name == "mDash Tablet Speakers" }
    def speakers = player?.progress(params?.job?.toString())
    if (speakers == null) return renderJsonNoStore(withAuthJson('{"ok":true,"gone":true,"speakers":{}}'), 200)
    def rows = speakers.collect { id, s -> jsonStr(id) + ':{"state":' + jsonStr(s.state) + ',"left":' + s.left + "}" }
    return renderJsonNoStore(withAuthJson('{"ok":true,"speakers":{' + rows.join(",") + "}}"), 200)
}

def announceStop() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    getChildApps()?.find { it.name == "mDash Tablet Speakers" }?.halt(announceBody()?.job?.toString())
    return renderJsonNoStore(withAuthJson('{"ok":true}'), 200)
}

def announceCleanupJob() { announceCleanup(600000L) }

def announceCleanup(long olderThan) {
    def files = asDeviceList(state.announceFiles)
    if (!files) return
    long before = now() - olderThan
    def left = files.findAll { f ->
        long at = (f.at ?: 0L) as long
        if (at > before) return true
        try { deleteHubFile(f.name.toString()) } catch (e) {
            // Tried again for a day. After that it is taken to be gone.
            return at > now() - 86400000L
        }
        return false
    }
    if (left) state.announceFiles = left
    else state.remove("announceFiles")
}

def calendarGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def cals = calendarList()
    boolean waiting = calendarRefresh()
    def range = calendarRange()
    def out = new StringBuilder()
    def about = cals.collect { cal ->
        def got = CALENDAR_CACHE.get(calendarKey(cal))
        [id: cal.id, name: calendarName(cal), rev: got?.rev, at: got?.at, error: got?.error]
    }
    def rev = about.collect { [it.id, it.name, it.rev, it.error].join("|") }.join(";").hashCode().toString() + "-" + range.from
    out << '{"ok":true,"rev":' << jsonStr(rev) << ',"wait":' << waiting
    int skip = 0
    try { skip = (params?.part ?: 0) as int } catch (e) { skip = 0 }
    if (params?.rev?.toString() == rev && !skip) {
        out << ',"same":true}'
        return renderJsonNoStore(withAuthJson(out.toString()), 200)
    }
    out << ',"tz":' << jsonStr(hubTimeZoneId()) << ',"from":' << range.from << ',"to":' << range.to << ',"calendars":['
    out << about.collect { '{"id":' + jsonStr(it.id) + ',"name":' + jsonStr(it.name) + ',"at":' + (it.at ?: "null") + ',"error":' + jsonStr(it.error) + '}' }.join(",")
    out << '],"events":{'
    int index = 0, bytes = 0
    int next = 0
    boolean firstCal = true
    for (cal in cals) {
        def list = CALENDAR_CACHE.get(calendarKey(cal))?.events ?: []
        def part = []
        for (int i = Math.max(0, skip - index); i < list.size() && !next; i++) {
            int size = list[i].getBytes("UTF-8").length + 1
            if (bytes && bytes + size > calendarPartBytes()) { next = index + i; break }
            bytes += size
            part << list[i]
        }
        index += list.size()
        if (part) {
            if (!firstCal) out << ","
            firstCal = false
            out << jsonStr(cal.id) << ":[" << part.join(",") << "]"
        }
        if (next) break
    }
    out << "}"
    if (next) out << ',"next":' << next
    out << "}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def pinsMatch(expected, provided) {
    if (expected == null || expected == "") {
        return provided == null || provided == ""
    }
    if (provided == null) provided = ""
    def a = expected.toString()
    def b = provided.toString()
    def diff = a.length() ^ b.length()
    def maxLen = Math.max(a.length(), b.length())
    for (int i = 0; i < maxLen; i++) {
        def ca = i < a.length() ? (int)a.charAt(i) : 0
        def cb = i < b.length() ? (int)b.charAt(i) : 0
        diff |= (ca ^ cb)
    }
    return diff == 0
}

def authRenewed = null

def dashboardPasswordRequired() {
    return dashboardPasswordEnabled == true && (dashboardPassword?.toString()?.trim() ?: "") != ""
}

// 7 days in ms — method (not a field) so Hubitat cannot leave it null.
def dashSessionTtlMs() {
    return 604800000L
}

// Opaque sessions in app state. Sliding expiry: each validated request extends to now+7d.
// (Signed/HMAC tokens were unreliable in Hubitat sandbox and tied to access_token.)
def parseDashSessionsMap() {
    if (!state.dashSessionsJson) return [:]
    try {
        return new groovy.json.JsonSlurper().parseText(state.dashSessionsJson.toString()) ?: [:]
    } catch (e) {
        return [:]
    }
}

def saveDashSessionsMap(map) {
    state.dashSessionsJson = groovy.json.JsonOutput.toJson(map ?: [:])
}

def syncDashPasswordEpoch() {
    def enabled = dashboardPasswordEnabled == true ? "1" : "0"
    def fp = enabled + "|" + (dashboardPassword?.toString()?.trim() ?: "")
    if (state.dashPwFp != fp) {
        state.dashPwFp = fp
        state.dashSessionsJson = "{}"
        clearPasswordFailures()
    }
}

def pruneDashSessionsMap(map, long nowMs) {
    def out = [:]
    map?.each { k, v ->
        try {
            long exp = (v instanceof Number) ? v.longValue() : v.toString().toLong()
            // Sessions from older versions were a time and a counter, which can be guessed.
            if (k?.toString() ==~ /ds-\d+-\d+/) return
            if (k && exp > nowMs) out[k.toString()] = exp
        } catch (e) {}
    }
    return out
}

def newDashSessionToken() {
    return "ds-" + UUID.randomUUID().toString()
}

def issueDashboardSession() {
    syncDashPasswordEpoch()
    long nowMs = now()
    long expiry = nowMs + dashSessionTtlMs()
    def token = newDashSessionToken()
    def map = pruneDashSessionsMap(parseDashSessionsMap(), nowMs)
    map[token] = expiry
    saveDashSessionsMap(map)
    return [session: token, expiresAt: expiry]
}

def validateAndRenewDashboardSession(token) {
    if (!token || !dashboardPasswordRequired()) return null
    syncDashPasswordEpoch()
    def key = token.toString().trim()
    if (!key) return null
    long nowMs = now()
    def map = pruneDashSessionsMap(parseDashSessionsMap(), nowMs)
    def expVal = map[key]
    if (expVal == null) {
        saveDashSessionsMap(map)
        return null
    }
    long expiry
    try {
        expiry = (expVal instanceof Number) ? expVal.longValue() : expVal.toString().toLong()
    } catch (e) {
        map.remove(key)
        saveDashSessionsMap(map)
        return null
    }
    if (expiry <= nowMs) {
        map.remove(key)
        saveDashSessionsMap(map)
        return null
    }
    // Slide window: activity extends expiry another 7 days from now.
    long renewedExpiry = nowMs + dashSessionTtlMs()
    map[key] = renewedExpiry
    saveDashSessionsMap(map)
    return [session: key, expiresAt: renewedExpiry]
}

def extractDashSession() {
    def token = params?.dash_session?.toString()?.trim()
    if (token) return token
    try {
        def body = request?.JSON
        if (body == null) {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        }
        if (body?.dash_session) return body.dash_session.toString().trim()
    } catch (e) {}
    return null
}

def checkDashboardSession() {
    if (!dashboardPasswordRequired()) return [allowed: true, renewed: null]
    def token = extractDashSession()
    def renewed = validateAndRenewDashboardSession(token)
    if (!renewed) return [allowed: false, renewed: null]
    return [allowed: true, renewed: renewed]
}

def guardDashboardAccess() {
    authRenewed = null
    def auth = checkDashboardSession()
    if (!auth.allowed) return false
    authRenewed = auth.renewed
    return true
}

def renderAuthRequired() {
    return renderJsonNoStore('{"ok":false,"error":"auth required"}', 401)
}

def withAuthJson(baseJson) {
    if (!authRenewed) return baseJson
    def suffix = ',"dashSession":' + jsonStr(authRenewed.session) + ',"dashSessionExpiresAt":' + authRenewed.expiresAt
    if (baseJson.endsWith("}")) {
        return baseJson.substring(0, baseJson.length() - 1) + suffix + "}"
    }
    return baseJson + suffix
}

def authStatus() {
    if (!dashboardPasswordRequired()) syncDashPasswordEpoch()
    renderJsonNoStore('{"required":' + (dashboardPasswordRequired() ? "true" : "false") + '}', 200)
}

// After five wrong passwords in a row, each further try waits 30 seconds. A try made during
// the wait is not checked and does not extend it. Fifteen quiet minutes start the count again.
def passwordWaitSeconds() {
    long until = 0L
    try { until = (state.dashPwBlockedUntil ?: 0L) as long } catch (e) { until = 0L }
    long left = until - now()
    return left > 0L ? (long) Math.ceil(Math.min(left, 30000L) / 1000.0d) : 0L
}

def notePasswordFailure() {
    long nowMs = now()
    int fails = 0
    long last = 0L
    try {
        fails = (state.dashPwFails ?: 0) as Integer
        last = (state.dashPwFailAt ?: 0L) as long
    } catch (e) { fails = 0 }
    if (nowMs - last > 900000L) fails = 0
    fails++
    state.dashPwFails = fails
    state.dashPwFailAt = nowMs
    if (fails >= 5) state.dashPwBlockedUntil = nowMs + 30000L
}

def clearPasswordFailures() {
    state.remove("dashPwFails")
    state.remove("dashPwFailAt")
    state.remove("dashPwBlockedUntil")
}

def authUnlock() {
    try {
        def body = request?.JSON
        if (body == null) {
            try {
                def raw = request?.postBody ?: request?.content
                if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
            } catch (e) {}
        }
        if (!dashboardPasswordRequired()) {
            return renderJsonNoStore( '{"ok":true,"required":false}', 200)
        }
        def expected = dashboardPassword?.toString()?.trim() ?: ""
        if (!expected) {
            log.warn "mDash Tablet: auth failed — password not configured"
            return renderJsonNoStore( '{"ok":false,"error":"password not configured"}', 400)
        }
        long waitSec = passwordWaitSeconds()
        if (waitSec > 0L) {
            return renderJsonNoStore('{"ok":false,"error":' + jsonStr("Too many wrong passwords. Try again in ${waitSec} seconds.") + '}', 429)
        }
        def provided = body?.password?.toString() ?: params?.password?.toString() ?: ""
        if (!provided.trim() || !pinsMatch(expected, provided.trim())) {
            log.warn "mDash Tablet: auth failed — wrong password"
            notePasswordFailure()
            return renderJsonNoStore( '{"ok":false,"error":"wrong password"}', 403)
        }
        clearPasswordFailures()
        def issued = issueDashboardSession()
        def out = new StringBuilder()
        out << '{"ok":true,"session":' << jsonStr(issued.session)
        out << ',"expiresAt":' << issued.expiresAt << '}'
        return renderJsonNoStore( out.toString(), 200)
    } catch (e) {
        log.error "mDash Tablet authUnlock: ${e.message}"
        return renderJsonNoStore( '{"ok":false,"error":"unlock failed","detail":' + jsonStr(e.message ?: e.toString()) + '}', 500)
    }
}

def authRenew() {
    if (!dashboardPasswordRequired()) {
        return renderJsonNoStore( '{"ok":true,"required":false}', 200)
    }
    if (!guardDashboardAccess()) return renderAuthRequired()
    def out = new StringBuilder()
    out << '{"ok":true,"session":' << jsonStr(authRenewed.session)
    out << ',"expiresAt":' << authRenewed.expiresAt << '}'
    return renderJsonNoStore( out.toString(), 200)
}

def initializeHsm() {
    try { unsubscribe("hsmStatusChanged") } catch (e) {}
    try { unsubscribe("hsmAlertChanged") } catch (e) {}
    if (hsmEnabled != true) return
    try { subscribe(location, "hsmStatus", hsmStatusChanged) } catch (e) {}
    try { subscribe(location, "hsmAlert", hsmAlertChanged) } catch (e) {}
    def seeded = readHsmStatus()
    if (seeded) state.hsmStatus = seeded
    def alert = readHsmAlert()
    if (alert) state.hsmAlert = alert
    def alertDesc = readHsmAlertDesc()
    if (alertDesc) state.hsmAlertDesc = alertDesc
}

// ---------------------------------------------------------------------------
// Dashboard triggers (camera overlay / tones / notification text)
// ---------------------------------------------------------------------------
def maxTriggerRules() { return 6 }
def maxTriggerQueue() { return 20 }
def maxTriggerTextLen() { return 240 }
def defaultToneExpireMs() { return 15000L }

def triggersSectionCollapsed() {
    if (triggersEnabled == true) return false
    if (alertsArmSwitch) return false
    if (asDeviceList(triggerContactDevices)) return false
    if (asDeviceList(triggerMotionDevices)) return false
    if (asDeviceList(triggerButtonDevices)) return false
    return true
}

def triggersIsEnabled() {
    return triggersEnabled == true
}

def overlayDurationChoices() {
    return [
        ["15": "15 seconds"],
        ["30": "30 seconds"],
        ["60": "60 seconds"],
        ["120": "2 minutes"],
        ["300": "5 minutes"]
    ]
}

def overlayDurationOverrideChoices() {
    return [["default": "Use the app default"]] + overlayDurationChoices()
}

/** Accept enum keys, ints, or Hubitat labels like "15 seconds" / "2 minutes". */
def parseOverlayDurationSec(raw) {
    if (raw == null) return null
    def s = raw.toString().trim()
    if (!s) return null
    def lower = s.toLowerCase()
    if (lower == "default" || lower == "use default" || lower == "none") return null
    try {
        if (s.isInteger()) {
            def n = s.toInteger()
            if (n == 15 || n == 30 || n == 60 || n == 120 || n == 300) return n
        }
    } catch (e) {}
    // Hubitat sometimes stores the display label instead of the option key.
    if (lower == "15 seconds" || lower.startsWith("15 sec")) return 15
    if (lower == "30 seconds" || lower.startsWith("30 sec")) return 30
    if (lower == "60 seconds" || lower.startsWith("60 sec") || lower == "1 minute" || lower == "1 min") return 60
    if (lower == "2 minutes" || lower == "2 minute" || lower == "120 seconds" || lower.startsWith("2 min")) return 120
    if (lower == "5 minutes" || lower == "5 minute" || lower == "300 seconds" || lower.startsWith("5 min")) return 300
    // Leading digits only when the remainder is clearly a unit suffix.
    try {
        def m = (lower =~ /^(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)?$/)
        if (m.matches()) {
            def n = m.group(1).toInteger()
            def unit = m.group(2) ?: "s"
            if (unit.startsWith("m")) n = n * 60
            if (n == 15 || n == 30 || n == 60 || n == 120 || n == 300) return n
        }
    } catch (e) {}
    return null
}

def triggerDefaultDurationSec() {
    def v = parseOverlayDurationSec(triggerOverlaySec)
    return (v != null) ? v : 60
}

def parseTriggerRulesMap() {
    if (!state.triggerRulesJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.triggerRulesJson.toString())
        return (parsed instanceof Map) ? parsed : [:]
    } catch (e) {
        return [:]
    }
}

def saveTriggerRulesMap(map) {
    state.triggerRulesJson = groovy.json.JsonOutput.toJson(map ?: [:])
}

def parseTriggerCooldownMap() {
    if (!state.triggerCooldownJson) return [:]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.triggerCooldownJson.toString())
        return (parsed instanceof Map) ? parsed : [:]
    } catch (e) {
        return [:]
    }
}

def saveTriggerCooldownMap(map) {
    state.triggerCooldownJson = groovy.json.JsonOutput.toJson(map ?: [:])
}

def triggerRulesSummary() {
    def n = parseTriggerRulesMap().size()
    if (!triggersIsEnabled()) return "Off"
    if (n == 0) return "None yet"
    return n == 1 ? "1 trigger" : "${n} triggers"
}

def triggerHumanDuration(sec) {
    def n = null
    try { if (sec != null) n = sec.toString().toInteger() } catch (e) { n = null }
    if (n == 15) return "15 seconds"
    if (n == 30) return "30 seconds"
    if (n == 60) return "1 minute"
    if (n == 120) return "2 minutes"
    if (n == 300) return "5 minutes"
    if (n != null && n > 0) return "${n} seconds"
    return "the default time"
}

def triggerCameraDisplayName(cameraId) {
    def key = cameraId?.toString()?.trim()
    if (!key || key == "none") return null
    for (d in allCameraDevices()) {
        try {
            if (d?.id?.toString() == key) return d.displayName?.toString() ?: key
        } catch (e) {}
    }
    return "camera ${key}"
}

def triggerRuleLabel(r) {
    if (!(r instanceof Map)) return "Trigger"
    def name = r.name?.toString()?.trim()
    if (name) return name
    def dname = r.deviceName?.toString()?.trim()
    if (dname) return dname
    def kind = r.kind?.toString() ?: "trigger"
    return kind.substring(0, 1).toUpperCase() + kind.substring(1) + " trigger"
}

def triggerWhenPhrase(kind, deviceName, button) {
    def dname = (deviceName ?: "that device").toString()
    def k = kind?.toString() ?: ""
    if (k == "contact") return "${dname} opens"
    if (k == "motion") return "motion on ${dname}"
    if (k == "button") return "${dname} button ${button ?: 1} is pressed"
    return dname
}

def triggerActionPhrases(cameraId, toneId, text, durationSec) {
    def actions = []
    def camName = triggerCameraDisplayName(cameraId)
    if (camName) {
        actions << "show ${camName} for ${triggerHumanDuration(durationSec)}"
    }
    def tone = toneId?.toString()
    if (tone && tone != "none") {
        if (tone == "chime") actions << "play a gentle chime"
        else if (tone == "alert") actions << "play an alert tone"
        else actions << "play a sound"
    }
    def msg = text?.toString()?.trim()
    if (msg) {
        def shortMsg = msg.length() > 48 ? (msg.substring(0, 45) + "…") : msg
        actions << "say \"${shortMsg}\""
    }
    return actions
}

def triggerJoinEnglish(parts) {
    if (!parts) return ""
    if (parts.size() == 1) return parts[0]
    if (parts.size() == 2) return parts[0] + " and " + parts[1]
    return parts[0..-2].join(", ") + ", and " + parts[-1]
}

def triggerRuleStory(r) {
    if (!(r instanceof Map)) return ""
    def whenBit = triggerWhenPhrase(r.kind, r.deviceName, r.button)
    def actions = triggerActionPhrases(r.cameraId, r.toneId, r.text, r.durationSec)
    if (!actions) return "When ${whenBit} — no actions configured yet"
    return "When ${whenBit} → ${triggerJoinEnglish(actions)}"
}

def triggerEditPreviewHtml() {
    def kind = trigEditKind?.toString() ?: "contact"
    def dev = triggerDeviceById(trigEditDevice)
    def dname = dev?.displayName?.toString()
    if (!dname) dname = trigEditDevice ? "the selected device" : "a device you choose"
    def button = 1
    try { if (trigEditButton != null) button = trigEditButton.toString().toInteger() } catch (e) { button = 1 }
    def whenBit = triggerWhenPhrase(kind, dname, button)
    def cam = trigEditCamera?.toString()?.trim()
    if (cam == "" || cam == "none") cam = null
    def tone = trigEditTone?.toString()?.trim()
    def text = trigEditText?.toString()?.trim() ?: ""
    def dur = parseOverlayDurationSec(trigEditDuration)
    def actions = triggerActionPhrases(cam, tone, text, dur)
    def enabled = (trigEditEnabled != false)
    def pauseNote = enabled ? "" : " <i>(currently paused)</i>"
    if (!actions) {
        return "When <b>${htmlEsc(whenBit)}</b>, your tablets will… <i>pick a camera, sound, or message below</i>.${pauseNote}"
    }
    return "When <b>${htmlEsc(whenBit)}</b>, your tablets will <b>${htmlEsc(triggerJoinEnglish(actions))}</b>.${pauseNote}"
}

def triggerContactDeviceList() {
    return asDeviceList(triggerContactDevices)
}

def triggerMotionDeviceList() {
    return asDeviceList(triggerMotionDevices)
}

def triggerButtonDeviceList() {
    return asDeviceList(triggerButtonDevices)
}

def triggerDeviceById(id) {
    def key = id?.toString()
    if (!key) return null
    for (list in [triggerContactDeviceList(), triggerMotionDeviceList(), triggerButtonDeviceList()]) {
        for (d in list) {
            try {
                if (d?.id?.toString() == key) return d
            } catch (e) {}
        }
    }
    return null
}

def triggerDeviceEnumOptions(kind) {
    def list = []
    if (kind == "motion") list = triggerMotionDeviceList()
    else if (kind == "button") list = triggerButtonDeviceList()
    else list = triggerContactDeviceList()
    def opts = []
    for (d in list) {
        try {
            opts << ["${d.id}": d.displayName?.toString() ?: d.id.toString()]
        } catch (e) {}
    }
    return opts
}

def triggerCameraEnumOptions() {
    def opts = [["none": "Don't show a camera"]]
    for (d in allCameraDevices()) {
        try {
            opts << ["${d.id}": d.displayName?.toString() ?: d.id.toString()]
        } catch (e) {}
    }
    return opts
}

def triggerNewRuleId() {
    def seq = (state.triggerRuleSeq instanceof Number) ? state.triggerRuleSeq.longValue() : 0L
    seq++
    state.triggerRuleSeq = seq
    return "tr_${now()}_${seq}"
}

def triggerNormalizeRule(Map raw, String existingId) {
    def kind = raw?.kind?.toString()?.trim()?.toLowerCase()
    if (kind != "contact" && kind != "motion" && kind != "button") {
        return [error: "Invalid trigger type"]
    }
    def deviceId = raw?.deviceId?.toString()?.trim()
    if (!deviceId) return [error: "Choose which device should start this trigger"]
    def dev = triggerDeviceById(deviceId)
    if (!dev) return [error: "That device isn't in your Dashboard triggers pickers — add it on the main settings page"]
    // Ensure device matches kind pickers.
    def okKind = false
    if (kind == "contact") okKind = (triggerContactDeviceList().find { it?.id?.toString() == deviceId } != null)
    else if (kind == "motion") okKind = (triggerMotionDeviceList().find { it?.id?.toString() == deviceId } != null)
    else if (kind == "button") okKind = (triggerButtonDeviceList().find { it?.id?.toString() == deviceId } != null)
    if (!okKind) return [error: "That device doesn't match the event type you picked"]

    def cameraId = raw?.cameraId?.toString()?.trim()
    if (cameraId == "" || cameraId == "none") cameraId = null
    if (cameraId && !validCameraIdSet().contains(cameraId)) {
        return [error: "That camera isn't configured in this app anymore — pick another or choose Don't show a camera"]
    }

    def toneId = raw?.toneId?.toString()?.trim()?.toLowerCase()
    if (!toneId || toneId == "none") toneId = null
    else if (toneId != "chime" && toneId != "alert") {
        return [error: "Pick a sound option from the list"]
    }

    def text = raw?.text?.toString()?.trim() ?: ""
    if (text.length() > maxTriggerTextLen()) text = text.substring(0, maxTriggerTextLen())
    if (!cameraId && !toneId && !text) {
        return [error: "Choose at least one action — a camera, a sound, or a message"]
    }

    def button = 1
    if (kind == "button") {
        try { button = (raw?.button != null) ? raw.button.toString().toInteger() : 1 } catch (e) { button = 1 }
        if (button < 1 || button > 20) return [error: "Button number should be between 1 and 20"]
    }

    def cooldownSec = 10
    try {
        if (raw?.cooldownSec != null) cooldownSec = raw.cooldownSec.toString().toInteger()
    } catch (e) { cooldownSec = 10 }
    if (cooldownSec < 1) cooldownSec = 1
    if (cooldownSec > 600) cooldownSec = 600

    def durationSec = null
    def rawDur = raw?.durationSec
    if (rawDur != null && rawDur.toString().trim()) {
        def lower = rawDur.toString().trim().toLowerCase()
        if (lower != "default" && lower != "use default" && lower != "use the app default" && lower != "none") {
            durationSec = parseOverlayDurationSec(rawDur)
            if (durationSec == null) return [error: "Pick a camera duration from the list"]
        }
    }

    def name = raw?.name?.toString()?.trim() ?: ""
    if (name.length() > 40) name = name.substring(0, 40)

    def id = existingId?.toString()?.trim()
    if (!id) id = triggerNewRuleId()
    def rule = [
        id: id,
        name: name,
        enabled: raw?.enabled != false,
        kind: kind,
        deviceId: deviceId,
        deviceName: dev.displayName?.toString() ?: "",
        button: (kind == "button") ? button : null,
        cameraId: cameraId,
        toneId: toneId,
        text: text,
        durationSec: durationSec,
        cooldownSec: cooldownSec
    ]
    return [rule: rule]
}

def triggerSaveRuleFromUi() {
    state.remove("triggerEditError")
    def existingId = state.triggerEditRuleId?.toString()?.trim() ?: ""
    def raw = [
        enabled: trigEditEnabled != false,
        name: trigEditName,
        kind: trigEditKind,
        deviceId: trigEditDevice,
        button: trigEditButton,
        cameraId: trigEditCamera,
        toneId: trigEditTone,
        text: trigEditText,
        durationSec: trigEditDuration,
        cooldownSec: trigEditCooldown
    ]
    def result = triggerNormalizeRule(raw, existingId)
    if (result.error) {
        state.triggerEditError = result.error
        return
    }
    def map = parseTriggerRulesMap()
    if (!existingId && map.size() >= maxTriggerRules()) {
        state.triggerEditError = "Rule limit reached (${maxTriggerRules()})".toString()
        return
    }
    def rule = result.rule
    map[rule.id] = rule
    saveTriggerRulesMap(map)
    triggerCancelEdit()
    try { initializeTriggers() } catch (e) {}
}

def triggerDeleteRule(rid) {
    def id = rid?.toString()?.trim()
    if (!id) return
    def map = parseTriggerRulesMap()
    map.remove(id)
    saveTriggerRulesMap(map)
    def cool = parseTriggerCooldownMap()
    cool.remove(id)
    saveTriggerCooldownMap(cool)
    try { initializeTriggers() } catch (e) {}
}

def readAlertsArmed() {
    def sw = alertsArmSwitch
    // Optional switch: when unset, tones are always armed. When set, OFF shunts tones.
    if (!sw) return true
    try {
        return safeCurrent(sw, "switch") == "on"
    } catch (e) {
        return false
    }
}

def triggerSourceIdsJsonArray() {
    def ids = new LinkedHashSet()
    for (list in [triggerContactDeviceList(), triggerMotionDeviceList(), triggerButtonDeviceList()]) {
        for (d in list) {
            try { if (d?.id != null) ids.add(d.id.toString()) } catch (e) {}
        }
    }
    def out = new StringBuilder()
    out << "["
    boolean first = true
    for (id in ids) {
        if (!first) out << ","
        first = false
        out << jsonStr(id)
    }
    out << "]"
    return out.toString()
}

def initializeTriggers() {
    try { unsubscribe("triggerDeviceEvent") } catch (e) {}
    try { unsubscribe("alertsArmSwitchEvent") } catch (e) {}
    state.alertsArmed = readAlertsArmed()
    if (!triggersIsEnabled()) return
    def sw = alertsArmSwitch
    if (sw) {
        try { subscribe(sw, "switch", alertsArmSwitchEvent) } catch (e) {}
    }
    // Collect required attributes per device so combo sensors (contact+motion)
    // can subscribe to every attribute used by enabled rules.
    def attrsByDevice = [:]
    def deviceById = [:]
    parseTriggerRulesMap().each { rid, r ->
        if (!(r instanceof Map) || r.enabled == false) return
        def d = triggerDeviceById(r.deviceId)
        if (!d) return
        def key = null
        try { key = d.id?.toString() } catch (e) {}
        if (!key) return
        deviceById[key] = d
        def kind = r.kind?.toString()
        def attrs = attrsByDevice[key]
        if (!(attrs instanceof Set)) {
            attrs = new HashSet()
            attrsByDevice[key] = attrs
        }
        if (kind == "contact") attrs.add("contact")
        else if (kind == "motion") attrs.add("motion")
        else if (kind == "button") {
            attrs.add("pushed")
            attrs.add("button")
        }
    }
    attrsByDevice.each { key, attrs ->
        def d = deviceById[key]
        if (!d || !(attrs instanceof Set)) return
        for (attrName in attrs) {
            try { subscribe(d, attrName.toString(), triggerDeviceEvent) } catch (e) {}
        }
    }
}

def alertsArmSwitchEvent(evt) {
    state.alertsArmed = (evt?.value?.toString() == "on")
}

def triggerDeviceEvent(evt) {
    if (!triggersIsEnabled()) return
    def deviceId = null
    try { deviceId = evt?.deviceId?.toString() } catch (e) {}
    if (!deviceId) {
        try { deviceId = evt?.device?.id?.toString() } catch (e2) {}
    }
    if (!deviceId) return
    def attr = evt?.name?.toString()
    def value = evt?.value?.toString()
    if (!attr || value == null) return
    def nowMs = now()
    def cool = parseTriggerCooldownMap()
    def rules = parseTriggerRulesMap()
    rules.each { ridKey, r ->
        if (!(r instanceof Map) || r.enabled == false) return
        if (r.deviceId?.toString() != deviceId) return
        def kind = r.kind?.toString()
        def match = false
        if (kind == "contact" && attr == "contact" && value == "open") match = true
        else if (kind == "motion" && attr == "motion" && value == "active") match = true
        else if (kind == "button" && (attr == "pushed" || attr == "button")) {
            def want = 1
            try { if (r.button != null) want = r.button.toString().toInteger() } catch (e) { want = 1 }
            def got = 1
            try { got = value.toString().toInteger() } catch (e) {
                got = -1
            }
            if (got == want) match = true
        }
        if (!match) return
        def rid = (r.id ?: ridKey)?.toString()
        if (!rid) return
        def last = 0L
        try {
            if (cool[rid] != null) last = cool[rid].toString().toLong()
        } catch (e) { last = 0L }
        def cooldownMs = 10000L
        try {
            if (r.cooldownSec != null) cooldownMs = r.cooldownSec.toString().toInteger() * 1000L
        } catch (e) { cooldownMs = 10000L }
        if (cooldownMs < 1000L) cooldownMs = 1000L
        if ((nowMs - last) < cooldownMs) return
        cool[rid] = nowMs
        saveTriggerCooldownMap(cool)
        enqueueTriggerActionFromRule(r)
    }
}

def liveNotificationIdSet() {
    def ids = new HashSet()
    for (item in parseNotificationsState()) {
        def nid = item?.id?.toString()?.trim()
        if (nid) ids.add(nid)
    }
    return ids
}

def pruneTriggerActionsForNotification(notifId) {
    def key = notifId?.toString()?.trim()
    if (!key) return
    def list = parseTriggerActionsState()
    def next = []
    for (item in list) {
        if (!(item instanceof Map)) continue
        if (item.notificationId?.toString() != key) {
            next << item
            continue
        }
        // Text-only actions die with their notification.
        if (!item.cameraId && !item.toneId) continue
        // Keep live camera/tone actions; drop the dead notification link.
        next << [
            id: item.id,
            ts: item.ts,
            ruleId: item.ruleId,
            cameraId: item.cameraId,
            toneId: item.toneId,
            caption: item.caption ?: "",
            notificationId: null,
            cameraExpiresAt: item.cameraExpiresAt,
            toneExpiresAt: item.toneExpiresAt
        ]
    }
    persistTriggerActionsState(next)
}

def parseTriggerActionsState() {
    if (!state.triggerActionsJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.triggerActionsJson.toString())
        if (!(parsed instanceof List)) return []
        def nowMs = now()
        def liveNotifs = null
        def out = []
        for (item in parsed) {
            if (!(item instanceof Map)) continue
            def id = item.id?.toString()?.trim()
            if (!id) continue
            def camExp = null
            def toneExp = null
            try { if (item.cameraExpiresAt != null) camExp = item.cameraExpiresAt.toString().toLong() } catch (e) {}
            try { if (item.toneExpiresAt != null) toneExp = item.toneExpiresAt.toString().toLong() } catch (e) {}
            // Drop fully expired entries.
            def camLive = (item.cameraId && camExp != null && camExp > nowMs)
            def toneLive = (item.toneId && toneExp != null && toneExp > nowMs)
            def notifId = item.notificationId?.toString()?.trim()
            def textOnly = (!item.cameraId && !item.toneId && notifId)
            if (textOnly) {
                // Drop orphaned text-only actions whose notification was already acked.
                if (liveNotifs == null) liveNotifs = liveNotificationIdSet()
                if (!liveNotifs.contains(notifId)) continue
            }
            if (!camLive && !toneLive && !textOnly) continue
            out << [
                id: id,
                ts: (item.ts instanceof Number) ? item.ts.longValue() : nowMs,
                ruleId: item.ruleId?.toString() ?: "",
                cameraId: item.cameraId?.toString(),
                toneId: item.toneId?.toString(),
                caption: item.caption?.toString() ?: "",
                notificationId: notifId,
                cameraExpiresAt: camExp,
                toneExpiresAt: toneExp
            ]
            if (out.size() >= maxTriggerQueue()) break
        }
        return out
    } catch (e) {
        return []
    }
}

def persistTriggerActionsState(list) {
    def capped = (list instanceof List) ? list.take(maxTriggerQueue()) : []
    state.triggerActionsJson = groovy.json.JsonOutput.toJson(capped)
}

def triggerActionListJson(list) {
    def out = new StringBuilder()
    out << "["
    boolean first = true
    def nowMs = now()
    for (item in list) {
        def camExp = item.cameraExpiresAt
        def toneExp = item.toneExpiresAt
        def camLive = (item.cameraId && camExp != null && camExp > nowMs)
        def toneLive = (item.toneId && toneExp != null && toneExp > nowMs)
        def textOnly = (!item.cameraId && !item.toneId && item.notificationId)
        if (!camLive && !toneLive && !textOnly) continue
        if (!first) out << ","
        first = false
        out << "{\"id\":" << jsonStr(item.id)
        out << ",\"ts\":" << (item.ts ?: 0)
        out << ",\"ruleId\":" << jsonStr(item.ruleId ?: "")
        if (item.cameraId && camLive) {
            out << ",\"cameraId\":" << jsonStr(item.cameraId)
            out << ",\"cameraExpiresAt\":" << camExp
        }
        if (item.toneId && toneLive) {
            out << ",\"toneId\":" << jsonStr(item.toneId)
            out << ",\"toneExpiresAt\":" << toneExp
        }
        out << ",\"caption\":" << jsonStr(item.caption ?: "")
        if (item.notificationId) out << ",\"notificationId\":" << jsonStr(item.notificationId)
        out << "}"
    }
    out << "]"
    return out.toString()
}

def enqueueTriggerActionFromRule(r) {
    if (!(r instanceof Map)) return
    def nowMs = now()
    def durationSec = triggerDefaultDurationSec()
    def overrideSec = parseOverlayDurationSec(r?.durationSec)
    if (overrideSec != null) durationSec = overrideSec
    def cameraId = r.cameraId?.toString()?.trim()
    if (cameraId == "" || cameraId == "none") cameraId = null
    if (cameraId && !validCameraIdSet().contains(cameraId)) cameraId = null
    def toneId = r.toneId?.toString()?.trim()
    if (!toneId || toneId == "none") toneId = null
    // Shunt silences tones only.
    if (toneId && !readAlertsArmed()) toneId = null
    def text = r.text?.toString()?.trim() ?: ""
    if (text.length() > maxTriggerTextLen()) text = text.substring(0, maxTriggerTextLen())
    if (!cameraId && !toneId && !text) return

    def notificationId = null
    if (text) {
        appendNotification(text, r.deviceId, r.deviceName ?: "")
        def list = parseNotificationsState()
        if (list) {
            def last = list[list.size() - 1]
            notificationId = last?.id?.toString()
        }
    }

    def list = parseTriggerActionsState()
    // Newest camera supersedes prior unacked camera actions.
    if (cameraId) {
        list = list.findAll { !(it.cameraId) }
    }
    def seq = (state.triggerActionSeq instanceof Number) ? state.triggerActionSeq.longValue() : 0L
    seq++
    state.triggerActionSeq = seq
    def id = "ta_${nowMs}_${seq}"
    def expireAt = cameraId ? (nowMs + ((durationSec as Long) * 1000L)) : null
    def entry = [
        id: id,
        ts: nowMs,
        ruleId: r.id?.toString() ?: "",
        cameraId: cameraId,
        toneId: toneId,
        caption: text,
        notificationId: notificationId,
        cameraExpiresAt: expireAt,
        toneExpiresAt: toneId ? (nowMs + defaultToneExpireMs()) : null
    ]
    list << entry
    while (list.size() > maxTriggerQueue()) {
        list.remove(0)
    }
    persistTriggerActionsState(list)
}

def triggerSendTestAction() {
    state.remove("triggerTestOk")
    state.remove("triggerTestError")
    if (!triggersIsEnabled()) {
        state.triggerTestError = "Enable dashboard triggers first"
        return
    }
    def cams = allCameraDevices()
    def cameraId = cams ? cams[0]?.id?.toString() : null
    def text = "mDash trigger test"
    def toneId = readAlertsArmed() ? "chime" : null
    def fake = [
        id: "test",
        cameraId: cameraId,
        toneId: toneId,
        text: text,
        durationSec: triggerDefaultDurationSec(),
        deviceId: null,
        deviceName: "Test"
    ]
    enqueueTriggerActionFromRule(fake)
    def dur = triggerDefaultDurationSec()
    state.triggerTestOk = (cameraId ?
        "Queued test action (camera ${cameraId}, ${dur}s overlay${toneId ? ", tone" : ", no tone (shunted)"}, notification)." :
        "Queued test action (no camera configured; notification${toneId ? " + tone" : ""}; default overlay ${dur}s).").toString()
}

def triggerActionsGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def list = parseTriggerActionsState()
    // Persist pruned list so expiry sticks.
    persistTriggerActionsState(list)
    def out = new StringBuilder()
    out << '{"ok":true,"alertsArmed":' << (readAlertsArmed() ? "true" : "false")
    out << ',"triggersEnabled":' << (triggersIsEnabled() ? "true" : "false")
    out << ',"triggerActions":' << triggerActionListJson(list)
    out << "}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def triggerActionsAckGet() {
    def id = params?.id
    if (!id?.toString()?.trim()) {
        return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    }
    return triggerActionsAckFromId(id.toString().trim())
}

def triggerActionsAck() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def id = body?.id ?: params?.id
    if (!id?.toString()?.trim()) {
        return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    }
    return triggerActionsAckFromId(id.toString().trim())
}

def triggerActionsAckFromId(id) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def list = parseTriggerActionsState()
    def next = list.findAll { it.id?.toString() != id }
    persistTriggerActionsState(next)
    def out = new StringBuilder()
    out << '{"ok":true,"id":' << jsonStr(id)
    out << ',"alertsArmed":' << (readAlertsArmed() ? "true" : "false")
    out << ',"triggerActions":' << triggerActionListJson(next)
    out << "}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def alertsArmGet() {
    def armed = params?.armed
    return alertsArmFromValue(armed)
}

def alertsArm() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def armed = body?.armed
    if (armed == null) armed = params?.armed
    return alertsArmFromValue(armed)
}

def alertsArmFromValue(armed) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def sw = alertsArmSwitch
    if (!sw) {
        return renderJsonNoStore('{"ok":false,"error":"no arm switch configured"}', 400)
    }
    def wantOn = false
    if (armed == true || armed?.toString() == "true" || armed?.toString() == "1" || armed?.toString()?.toLowerCase() == "on") {
        wantOn = true
    } else if (armed == false || armed?.toString() == "false" || armed?.toString() == "0" || armed?.toString()?.toLowerCase() == "off") {
        wantOn = false
    } else {
        return renderJsonNoStore('{"ok":false,"error":"missing armed"}', 400)
    }
    try {
        if (wantOn) sw.on()
        else sw.off()
        state.alertsArmed = wantOn
        def out = new StringBuilder()
        out << '{"ok":true,"alertsArmed":' << (wantOn ? "true" : "false")
        out << ',"alertsArmSwitchId":' << (sw.id != null ? sw.id.toString() : "null")
        out << "}"
        return renderJsonNoStore(withAuthJson(out.toString()), 200)
    } catch (e) {
        return renderJsonNoStore('{"ok":false,"error":"arm switch command failed"}', 500)
    }
}

// ---------------------------------------------------------------------------
// Virtual / Notification devices → dashboard popup queue
// ---------------------------------------------------------------------------
def maxNotificationQueue() { return 20 }
def maxNotificationTextLen() { return 1024 }

def notificationChildDni() {
    return "mdt-notif-${app.id}"
}

def tileNotificationChildDni() {
    return "mdt-tile-notif-${app.id}"
}

def getNotificationChildDevice() {
    try {
        return getChildDevice(notificationChildDni())
    } catch (e) {
        return null
    }
}

def getTileNotificationChildDevice() {
    try {
        return getChildDevice(tileNotificationChildDni())
    } catch (e) {
        return null
    }
}

def createNotificationChildDeviceFromUi() {
    state.remove("notifDeviceCreateError")
    state.remove("notifDeviceCreateOk")
    def existing = getNotificationChildDevice()
    if (existing) {
        state.notifDeviceCreateOk = existing.displayName
        syncNotificationChildSelection()
        try { initializeNotifications() } catch (e) {}
        return
    }
    def label = notifDeviceLabel?.toString()?.trim()
    if (!label) label = "Dashboard Notifications"
    if (label.length() > 64) label = label.substring(0, 64)
    try {
        def child = addChildDevice(
            "mDash",
            "mDash Notifications",
            notificationChildDni(),
            [
                name: "mDash Notifications",
                label: label,
                isComponent: false
            ]
        )
        state.notifDeviceCreateOk = child?.displayName ?: label
        log.info "mDash Tablet: created notification device ${state.notifDeviceCreateOk}"
        syncNotificationChildSelection()
        try { initializeNotifications() } catch (e) {}
    } catch (e) {
        def msg = e?.message?.toString() ?: e?.toString() ?: "unknown error"
        state.notifDeviceCreateError = msg
        log.warn "mDash Tablet: could not create mDash Notifications device: ${msg}"
    }
}

def createTileNotificationChildDeviceFromUi() {
    state.remove("tileNotifDeviceCreateError")
    state.remove("tileNotifDeviceCreateOk")
    def existing = getTileNotificationChildDevice()
    if (existing) {
        state.tileNotifDeviceCreateOk = existing.displayName
        syncTileNotificationChildSelection()
        try { initializeNotifications() } catch (e) {}
        return
    }
    def label = tileNotifDeviceLabel?.toString()?.trim()
    if (!label) label = "Dashboard Notifications (Tile)"
    if (label.length() > 64) label = label.substring(0, 64)
    try {
        def child = addChildDevice(
            "mDash",
            "mDash Notifications",
            tileNotificationChildDni(),
            [
                name: "mDash Notifications",
                label: label,
                isComponent: false
            ]
        )
        state.tileNotifDeviceCreateOk = child?.displayName ?: label
        log.info "mDash Tablet: created tile notification device ${state.tileNotifDeviceCreateOk}"
        syncTileNotificationChildSelection()
        try { initializeNotifications() } catch (e) {}
    } catch (e) {
        def msg = e?.message?.toString() ?: e?.toString() ?: "unknown error"
        state.tileNotifDeviceCreateError = msg
        log.warn "mDash Tablet: could not create tile mDash Notifications device: ${msg}"
    }
}

def notificationDeviceIdList() {
    def ids = []
    def seen = new HashSet()
    def addId = { id ->
        def key = id?.toString()?.trim()
        if (!key || seen.contains(key)) return
        seen.add(key)
        ids << key
    }
    try {
        if (notificationDevices instanceof List) {
            notificationDevices.each { d -> addId(d?.id) }
        } else if (notificationDevices) {
            addId(notificationDevices?.id)
        }
    } catch (e) {}
    return ids
}

def tileNotificationDeviceIdList() {
    def ids = []
    def seen = new HashSet()
    def addId = { id ->
        def key = id?.toString()?.trim()
        if (!key || seen.contains(key)) return
        seen.add(key)
        ids << key
    }
    try {
        if (tileNotificationDevices instanceof List) {
            tileNotificationDevices.each { d -> addId(d?.id) }
        } else if (tileNotificationDevices) {
            addId(tileNotificationDevices?.id)
        }
    } catch (e) {}
    return ids
}

def popupNotificationDeviceIdSet() {
    return new HashSet(notificationDeviceIdList())
}

def syncNotificationChildSelection() {
    // Only from Create button — never from updated()/installed().
    def child = getNotificationChildDevice()
    if (!child) return
    def childId = child.id?.toString()?.trim()
    if (!childId) return
    def current = notificationDeviceIdList()
    if (current.contains(childId)) return
    def next = current + [childId]
    try {
        app.updateSetting("notificationDevices", [type: "capability.notification", value: next])
    } catch (e) {
        log.warn "mDash Tablet: could not auto-select notification child device: ${e}"
    }
}

def syncTileNotificationChildSelection() {
    // Only from Create button — never from updated()/installed().
    def child = getTileNotificationChildDevice()
    if (!child) return
    def childId = child.id?.toString()?.trim()
    if (!childId) return
    def current = tileNotificationDeviceIdList()
    if (current.contains(childId)) return
    def next = current + [childId]
    try {
        app.updateSetting("tileNotificationDevices", [type: "capability.notification", value: next])
    } catch (e) {
        log.warn "mDash Tablet: could not auto-select tile notification child device: ${e}"
    }
}

def allNotificationDevices() {
    def out = []
    def seen = new HashSet()
    def addDev = { d ->
        if (d == null) return
        def key = null
        try { key = d.id?.toString() } catch (e) {}
        if (!key || seen.contains(key)) return
        seen.add(key)
        out << d
    }
    try {
        if (notificationDevices instanceof List) notificationDevices.each { addDev(it) }
        else if (notificationDevices) addDev(notificationDevices)
    } catch (e) {}
    return out
}

def allTileNotificationDevices() {
    def out = []
    def seen = new HashSet()
    def popupIds = popupNotificationDeviceIdSet()
    def addDev = { d ->
        if (d == null) return
        def key = null
        try { key = d.id?.toString() } catch (e) {}
        if (!key || seen.contains(key) || popupIds.contains(key)) return
        seen.add(key)
        out << d
    }
    try {
        if (tileNotificationDevices instanceof List) tileNotificationDevices.each { addDev(it) }
        else if (tileNotificationDevices) addDev(tileNotificationDevices)
    } catch (e) {}
    return out
}

def allSubscribedNotificationDevices() {
    def out = []
    def seen = new HashSet()
    def addDev = { d ->
        if (d == null) return
        def key = null
        try { key = d.id?.toString() } catch (e) {}
        if (!key || seen.contains(key)) return
        seen.add(key)
        out << d
    }
    allNotificationDevices().each { addDev(it) }
    allTileNotificationDevices().each { addDev(it) }
    return out
}

def initializeNotifications() {
    // Drop all notification subscriptions (including removed picker devices).
    try { unsubscribe("notificationDeviceEvent") } catch (e) {}
    def devices = allSubscribedNotificationDevices()
    if (!devices) return
    for (d in devices) {
        try { subscribe(d, "notificationText", notificationDeviceEvent) } catch (e) {}
        try { subscribe(d, "deviceNotification", notificationDeviceEvent) } catch (e) {}
        try { subscribe(d, "lastMessage", notificationDeviceEvent) } catch (e) {}
    }
}

def notificationDeviceEvent(evt) {
    def text = evt?.value?.toString()?.trim()
    if (!text) return
    if (text.length() > maxNotificationTextLen()) text = text.substring(0, maxNotificationTextLen())
    def deviceId = null
    def deviceName = ""
    try { deviceId = evt?.deviceId } catch (e) {}
    try { deviceName = evt?.displayName?.toString() ?: "" } catch (e) {}
    if (!deviceName) {
        try { deviceName = evt?.device?.displayName?.toString() ?: "" } catch (e) {}
    }
    def deviceKey = deviceId?.toString() ?: ""
    def popupIds = popupNotificationDeviceIdSet()
    def tileIds = new HashSet(tileNotificationDeviceIdList())
    def isPopup = popupIds.contains(deviceKey)
    def isTile = !isPopup && tileIds.contains(deviceKey)
    if (!isPopup && !isTile) return
    // Some drivers fire multiple attributes for one notify (e.g. notificationText +
    // lastMessage). Collapse same device+text within a short window into one queue item.
    def nowMs = now()
    def channel = isPopup ? "popup" : "tile"
    def dedupeKey = "${channel}|${deviceId ?: ""}|${text}"
    def lastKey = state.notifDedupeKey?.toString()
    def lastAt = (state.notifDedupeAt instanceof Number) ? state.notifDedupeAt.longValue() : 0L
    if (dedupeKey == lastKey && (nowMs - lastAt) < 3000L) return
    state.notifDedupeKey = dedupeKey
    state.notifDedupeAt = nowMs
    if (isPopup) appendNotification(text, deviceId, deviceName)
    else appendTileNotification(text, deviceId, deviceName)
}

def parseNotificationsState() {
    if (!state.notificationsJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.notificationsJson.toString())
        if (!(parsed instanceof List)) return []
        def out = []
        for (item in parsed) {
            if (!(item instanceof Map)) continue
            def id = item.id?.toString()?.trim()
            def text = item.text?.toString()
            if (!id || text == null) continue
            def entry = [
                id: id,
                text: text.toString(),
                ts: (item.ts instanceof Number) ? item.ts.longValue() : now(),
                deviceId: item.deviceId,
                deviceName: item.deviceName?.toString() ?: ""
            ]
            out << entry
            if (out.size() >= maxNotificationQueue()) break
        }
        return out
    } catch (e) {
        return []
    }
}

def persistNotificationsState(list) {
    def capped = (list instanceof List) ? list.take(maxNotificationQueue()) : []
    state.notificationsJson = groovy.json.JsonOutput.toJson(capped)
}

def appendNotification(text, deviceId, deviceName) {
    def list = parseNotificationsState()
    def seq = (state.notifSeq instanceof Number) ? state.notifSeq.longValue() : 0L
    seq++
    state.notifSeq = seq
    def id = "n_${now()}_${seq}"
    def entry = [
        id: id,
        text: text?.toString() ?: "",
        ts: now(),
        deviceId: deviceId,
        deviceName: deviceName?.toString() ?: ""
    ]
    list << entry
    while (list.size() > maxNotificationQueue()) {
        list.remove(0)
    }
    persistNotificationsState(list)
}

def parseTileNotificationsState() {
    if (!state.tileNotificationsJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.tileNotificationsJson.toString())
        if (!(parsed instanceof List)) return []
        def out = []
        for (item in parsed) {
            if (!(item instanceof Map)) continue
            def id = item.id?.toString()?.trim()
            def text = item.text?.toString()
            if (!id || text == null) continue
            def entry = [
                id: id,
                text: text.toString(),
                ts: (item.ts instanceof Number) ? item.ts.longValue() : now(),
                deviceId: item.deviceId,
                deviceName: item.deviceName?.toString() ?: ""
            ]
            out << entry
            if (out.size() >= maxNotificationQueue()) break
        }
        return out
    } catch (e) {
        return []
    }
}

def persistTileNotificationsState(list) {
    def capped = (list instanceof List) ? list.take(maxNotificationQueue()) : []
    state.tileNotificationsJson = groovy.json.JsonOutput.toJson(capped)
}

def appendTileNotification(text, deviceId, deviceName) {
    def list = parseTileNotificationsState()
    def seq = (state.tileNotifSeq instanceof Number) ? state.tileNotifSeq.longValue() : 0L
    seq++
    state.tileNotifSeq = seq
    def id = "tn_${now()}_${seq}"
    def entry = [
        id: id,
        text: text?.toString() ?: "",
        ts: now(),
        deviceId: deviceId,
        deviceName: deviceName?.toString() ?: ""
    ]
    list << entry
    while (list.size() > maxNotificationQueue()) {
        list.remove(0)
    }
    persistTileNotificationsState(list)
}

def notificationListJson(list) {
    def out = new StringBuilder()
    out << "["
    boolean first = true
    for (item in list) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(item.id)
        out << ",\"text\":" << jsonStr(item.text)
        out << ",\"ts\":" << (item.ts ?: 0)
        if (item.deviceId != null) out << ",\"deviceId\":" << item.deviceId
        out << ",\"deviceName\":" << jsonStr(item.deviceName ?: "")
        out << "}"
    }
    out << "]"
    return out.toString()
}

def notificationsJsonFragment() {
    def list = parseNotificationsState()
    def tileList = parseTileNotificationsState()
    def out = new StringBuilder()
    out << ",\"notifications\":"
    out << notificationListJson(list)
    out << ",\"notificationDeviceIds\":["
    boolean first = true
    for (d in allNotificationDevices()) {
        if (!first) out << ","; first = false
        out << d.id
    }
    out << "]"
    out << ",\"tileNotifications\":"
    out << notificationListJson(tileList)
    out << ",\"tileNotificationDeviceIds\":["
    first = true
    for (d in allTileNotificationDevices()) {
        if (!first) out << ","; first = false
        out << d.id
    }
    out << "]"
    return out.toString()
}

def notificationsGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def out = new StringBuilder()
    out << '{"ok":true'
    out << notificationsJsonFragment()
    out << "}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def notificationsAckGet() {
    def id = params?.id
    if (!id?.toString()?.trim()) {
        return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    }
    return notificationsAckFromId(id.toString().trim())
}

def notificationsAck() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def id = body?.id ?: params?.id
    if (!id?.toString()?.trim()) {
        return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    }
    return notificationsAckFromId(id.toString().trim())
}

def notificationsAckFromId(id) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def list = parseNotificationsState()
    def next = list.findAll { it.id?.toString() != id }
    persistNotificationsState(next)
    // Drop linked text-only trigger actions so they do not fill the queue forever.
    try { pruneTriggerActionsForNotification(id) } catch (e) {}
    def out = new StringBuilder()
    out << '{"ok":true,"id":' << jsonStr(id)
    out << ',"notifications":' << notificationListJson(next)
    out << "}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def tileNotificationsGet() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def out = new StringBuilder()
    out << '{"ok":true'
    def tileList = parseTileNotificationsState()
    out << ',"tileNotifications":' << notificationListJson(tileList)
    out << ',"tileNotificationDeviceIds":['
    boolean first = true
    for (d in allTileNotificationDevices()) {
        if (!first) out << ","; first = false
        out << d.id
    }
    out << "]}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def tileNotificationsAckGet() {
    def id = params?.id
    if (!id?.toString()?.trim()) {
        return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    }
    return tileNotificationsAckFromId(id.toString().trim())
}

def tileNotificationsAck() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def id = body?.id ?: params?.id
    if (!id?.toString()?.trim()) {
        return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    }
    return tileNotificationsAckFromId(id.toString().trim())
}

def tileNotificationsAckFromId(id) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def list = parseTileNotificationsState()
    def next = list.findAll { it.id?.toString() != id }
    persistTileNotificationsState(next)
    def out = new StringBuilder()
    out << '{"ok":true,"id":' << jsonStr(id)
    out << ',"tileNotifications":' << notificationListJson(next)
    out << "}"
    return renderJsonNoStore(withAuthJson(out.toString()), 200)
}

def hsmStatusChanged(evt) {
    state.hsmStatus = evt?.value?.toString() ?: ""
}

def hsmAlertChanged(evt) {
    state.hsmAlert = evt?.value?.toString() ?: ""
    state.hsmAlertDesc = evt?.descriptionText?.toString() ?: ""
}

def readHsmStatus() {
    def val = ""
    try { val = location.hsmStatus?.toString()?.trim() ?: "" } catch (e) {}
    if (!val && state.hsmStatus) val = state.hsmStatus.toString().trim()
    return val ?: ""
}

def readHsmAlert() {
    def val = ""
    if (state.hsmAlert) val = state.hsmAlert.toString().trim()
    return val ?: ""
}

def readHsmAlertDesc() {
    def val = ""
    if (state.hsmAlertDesc) val = state.hsmAlertDesc.toString().trim()
    return val ?: ""
}

def persistHsmFromCommand(mode) {
    def status = hsmModeToStatus(mode)
    def read = readHsmStatus()
    if (read) status = read
    if (status) state.hsmStatus = status
    if (mode == "cancelAlerts") {
        state.hsmAlert = ""
        state.hsmAlertDesc = ""
    } else {
        def alert = readHsmAlert()
        def alertDesc = readHsmAlertDesc()
        if (alert) state.hsmAlert = alert
        if (alertDesc) state.hsmAlertDesc = alertDesc
    }
}

def hsmModeToStatus(mode) {
    switch (mode) {
        case "armAway": return "armedAway"
        case "armHome": return "armedHome"
        case "armNight": return "armedNight"
        case "disarm": return "disarmed"
        case "disarmAll": return "allDisarmed"
        case "armAll": return "disarmed"
        default: return ""
    }
}

def hsmResponseAfterCommand(mode) {
    def status = readHsmStatus()
    if (!status) status = hsmModeToStatus(mode)
    def alertVal = readHsmAlert()
    def alertDescVal = readHsmAlertDesc()
    if (mode == "cancelAlerts") {
        alertVal = ""
        alertDescVal = ""
    }
    return [status: status, alert: alertVal, alertDesc: alertDescVal]
}

def setHsmGet() {
    def mode = params?.mode
    def pin = params?.pin
    if (!mode?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing mode"}', 400)
    }
    return setHsmFromMode(mode.trim(), pin)
}

def setHsm() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def mode = body?.mode
    def pin = body?.pin
    if (!mode?.toString()?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing mode"}', 400)
    }
    return setHsmFromMode(mode.toString().trim(), pin?.toString())
}

def setHsmFromMode(mode, pin) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (hsmEnabled != true) {
        return renderJsonNoStore( '{"ok":false,"error":"HSM control disabled"}', 400)
    }
    def validModes = ["armAway", "armHome", "armNight", "disarm", "armAll", "disarmAll", "armRules", "disarmRules", "cancelAlerts"]
    if (!validModes.contains(mode)) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr("unknown mode")}}", 400)
    }
    if (hsmPinEnabled == true) {
        def expectedPin = hsmPin?.toString()?.trim() ?: ""
        if (!expectedPin) {
            log.warn "mDash Tablet: HSM pin failed — pin not configured"
            return renderJsonNoStore( '{"ok":false,"error":"pin not configured"}', 400)
        }
        if (!pin?.trim()) {
            log.warn "mDash Tablet: HSM pin failed — wrong pin"
            return renderJsonNoStore( '{"ok":false,"error":"wrong pin"}', 403)
        }
        if (!pinsMatch(expectedPin, pin.trim())) {
            log.warn "mDash Tablet: HSM pin failed — wrong pin"
            return renderJsonNoStore( '{"ok":false,"error":"wrong pin"}', 403)
        }
    }
    try {
        sendLocationEvent(name: "hsmSetArm", value: mode)
        persistHsmFromCommand(mode)
        def out = hsmResponseAfterCommand(mode)
        return renderJsonNoStore( withAuthJson("{\"ok\":true,\"mode\":${jsonStr(mode)},\"status\":${jsonStr(out.status)},\"alert\":${jsonStr(out.alert)},\"alertDesc\":${jsonStr(out.alertDesc)}}"), 200)
    } catch (e) {
        log.warn "mDash Tablet: HSM failed — ${mode}: ${e.message ?: e}"
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(e.message ?: e.toString())}}", 500)
    }
}

def activateSceneGet() {
    def id = params?.id
    if (id == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing id"}', 400)
    }
    return activateSceneFromId(id)
}

def activateScene() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def id = body?.id
    if (id == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing id"}', 400)
    }
    return activateSceneFromId(id)
}

def activateSceneFromId(id) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def sceneId
    try { sceneId = id instanceof Number ? id.longValue() : id.toString().toLong() } catch (e) {
        return renderJsonNoStore( '{"ok":false,"error":"invalid id"}', 400)
    }
    def scenesMap = [:]
    try { scenesMap = location.scenes ?: [:] } catch (e) {}
    if (!scenesMap.containsKey(sceneId)) {
        log.warn "mDash Tablet: scene failed — ${sceneId}: scene not found"
        return renderJsonNoStore( '{"ok":false,"error":"scene not found"}', 404)
    }
    try {
        location.activateScene(sceneId)
        return renderJsonNoStore( withAuthJson("{\"ok\":true,\"id\":${sceneId}}"), 200)
    } catch (e) {
        log.warn "mDash Tablet: scene failed — ${sceneId}: ${e.message ?: e}"
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(e.message ?: e.toString())}}", 500)
    }
}

def saveFavoritesGet() {
    def idsStr = params?.ids
    if (!idsStr?.trim()) {
        return renderJsonNoStore( '{"ok":false,"error":"missing ids"}', 400)
    }
    def ids = idsStr.split(",").collect { it.trim() }.findAll { it }
    return saveFavoritesFromList(ids)
}

def saveFavorites() {
    def body = request?.JSON
    if (body == null) {
        try {
            def raw = request?.postBody ?: request?.content
            if (raw) body = new groovy.json.JsonSlurper().parseText(raw.toString())
        } catch (e) {}
    }
    def ids = body?.ids
    if (!(ids instanceof List)) {
        return renderJsonNoStore( '{"ok":false,"error":"missing ids"}', 400)
    }
    def sizes = body?.sizes
    if (sizes != null && !(sizes instanceof Map)) {
        return renderJsonNoStore( '{"ok":false,"error":"invalid sizes"}', 400)
    }
    return saveFavoritesFromList(ids, sizes)
}

def saveFavoritesFromList(ids, sizes = null) {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def valid = validFavoriteIdSet()
    def validated = []
    def seen = new HashSet()
    for (item in ids) {
        def key
        try {
            key = (item instanceof Number) ? item.longValue().toString() : item.toString().trim()
        } catch (e) { continue }
        if (!key || !valid.contains(key)) continue
        if (seen.contains(key)) continue
        seen.add(key)
        validated << key.toLong()
    }
    state.favorites = validated.join(",")

    // Persist only non-default, valid preset sizes for retained favorites.
    def validSizes = new HashSet(["full", "square", "wide", "tall", "standard", "compact"])
    def validatedSet = new HashSet(validated.collect { it.toString() })
    def nextSizes = [:]
    if (sizes != null) {
        for (entry in sizes) {
            def idKey = String.valueOf(entry.key)
            def val = String.valueOf(entry.value)
            if (!validatedSet.contains(idKey)) continue
            if (!validSizes.contains(val)) continue
            nextSizes[idKey] = val
        }
        state.favoriteSizesJson = groovy.json.JsonOutput.toJson(nextSizes)
    } else {
        // Older client (GET fallback or omitted sizes): preserve retained, prune removed.
        def prev = parseFavoriteSizesState()
        for (entry in prev) {
            def idKey = String.valueOf(entry.key)
            if (validatedSet.contains(idKey)) nextSizes[idKey] = String.valueOf(entry.value)
        }
        state.favoriteSizesJson = groovy.json.JsonOutput.toJson(nextSizes)
    }

    // Preserve embed slots when device favorites change from older clients.
    def layout = replaceDeviceSlotsInLayout(validated)

    def out = new StringBuilder()
    out << "{\"ok\":true,\"ids\":["
    boolean first = true
    for (id in validated) {
        if (!first) out << ","; first = false
        out << id
    }
    out << "],\"sizes\":"
    out << (state.favoriteSizesJson ? state.favoriteSizesJson.toString() : "{}")
    out << ",\"favoritesLayout\":["
    first = true
    for (key in layout) {
        if (!first) out << ","; first = false
        out << jsonStr(key)
    }
    out << "],\"embedCards\":["
    first = true
    for (card in parseEmbedCardsState()) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"title\":" << jsonStr(card.title)
        out << ",\"url\":" << jsonStr(card.url)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"timeCards\":["
    first = true
    for (card in parseTimeCardsState()) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"style\":" << jsonStr(card.style)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "],\"notificationCards\":["
    first = true
    for (card in parseNotificationCardsState()) {
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(card.id)
        out << ",\"size\":" << jsonStr(card.size) << "}"
    }
    out << "]}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

// ===========================================================================
// Just for now: a change that ends by itself
// ===========================================================================
// state.jfnJson is a JSON list with one item for each temporary change:
//   key, kind (light, outlet, fan, shade, tstat, lock, garage, room), id
//   set      on, off, open, closed or temp: how the device was set
//   back     the state to go back to. A room has lights: [[id, back], ...] instead
//   as       the action of a schedule that was skipped meanwhile. It replaces back
//   end      when it ends, in ms. until: "bed" or "morning" when that is what was chosen
//   entry    a lock that waits for its door to open and close once
//   phase    "" running, "in" or "door" a lock waiting for its door, "ask" a garage door that
//            is still open, "back" put back, waiting for the device to say so at check
// One job, jfnTick, runs at the next moment that something is due. Events of these devices only
// say when somebody else changed one: then it stays the way they left it.
// Nothing here ever unlocks a lock or opens a garage door except the request that starts it.
// ===========================================================================
def jfnMaxMs(kind) { return jfnSecure(kind) ? 3600000L : 86400000L }
def jfnSecure(kind) { return kind == "lock" || kind == "garage" }
def jfnBed() { return state.jfnBed?.toString() ?: "22:30" }
def jfnMorning() { return state.jfnMorning?.toString() ?: "07:00" }

def jfnList() {
    if (!state.jfnJson) return []
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.jfnJson.toString())
        return parsed instanceof List ? parsed.findAll { it instanceof Map } : []
    } catch (e) {
        log.warn "mDash Tablet: the list of temporary changes could not be read: ${e}"
        return []
    }
}

def jfnDevices(kind) {
    switch (kind) {
        case "light": return asDeviceList(lights)
        case "outlet": return asDeviceList(outletSwitches)
        case "fan": return asDeviceList(ceilingFans)
        case "shade": return asDeviceList(allWindowShades())
        case "tstat": return asDeviceList(allThermostats())
        case "lock": return asDeviceList(locks)
        case "garage": return asDeviceList(garageDoors)
    }
    return []
}

def jfnDevice(kind, id) { return jfnDevices(kind).find { it?.id?.toString() == id?.toString() } }
def jfnDoorSensor(lockId) { return asDeviceList(settings?."jfnDoor_${lockId}")[0] }
def jfnDoorOpen(lockId) {
    def sensor = jfnDoorSensor(lockId)
    return sensor != null && safeCurrent(sensor, "contact")?.toString() == "open"
}

// A garage door closes by itself only when that was chosen for it and its opener was confirmed.
def jfnGarageCloses(id) {
    return settings?."jfnGarage_${id}"?.toString() == "close" && settings?."jfnGarageOk_${id}" == true
}

def jfnName(Map x) {
    if (x.kind == "room") {
        def room = (app.getRooms() ?: []).find { it.id?.toString() == x.id?.toString() }
        return "${room?.name ?: 'Unassigned'} lights".toString()
    }
    def d = jfnDevice(x.kind, x.id)
    return (d?.displayName ?: d?.name ?: "A device").toString()
}

// Settings page: the door sensor of each lock, and what each garage door does when its time is up.
def jfnSettingsInputs() {
    def lockList = asDeviceList(locks)
    def garageList = asDeviceList(garageDoors)
    if (!lockList && !garageList) return
    paragraph "<b>Just for now</b><br><small>On the dashboard, hold a button, slide right for longer and let go. The device goes back by itself. A lock with a door sensor can also stay unlocked for one entry, and never locks while its door is open.</small>"
    lockList.each { d ->
        input "jfnDoor_${d.id}", "capability.contactSensor", title: "Door sensor for ${htmlEsc(d.displayName)}", multiple: false, required: false, submitOnChange: true
    }
    garageList.each { d ->
        input "jfnGarage_${d.id}", "enum", title: "When the time for ${htmlEsc(d.displayName)} is up", options: [["remind": "Remind me to close it"], ["close": "Close it by itself"]], defaultValue: "remind", required: false, submitOnChange: true
        if (settings?."jfnGarage_${d.id}"?.toString() == "close") {
            paragraph mldCallout("warning", "Before this door closes by itself",
                "The opener must flash a light and beep for at least 5 seconds before it closes the door, as US safety rules require when nobody is there. Openers that do not warn, one-piece doors and swinging doors must stay on the reminder.")
            input "jfnGarageOk_${d.id}", "bool", title: "This is a sectional door, and its opener flashes and beeps before it closes", defaultValue: false, submitOnChange: true
        }
    }
}

// The next time after `from` that the hub's clock shows hm ("22:30").
def jfnClockMs(String hm, long from) {
    def parts = hm.split(":")
    def cal = Calendar.getInstance(hubZone())
    cal.setTimeInMillis(from)
    cal.set(Calendar.HOUR_OF_DAY, parts[0].toInteger())
    cal.set(Calendar.MINUTE, parts[1].toInteger())
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    if (cal.getTimeInMillis() <= from) cal.add(Calendar.DATE, 1)
    return cal.getTimeInMillis()
}

// ---------- what a device reports ----------
// Does this event agree with the wanted state? null when it says nothing about it.
def jfnAgrees(Map x, want, temp, String name, value) {
    def v = value?.toString()?.toLowerCase()
    if (v == null) return null
    switch (x.kind) {
        case "light":
        case "outlet":
        case "room":
            return name == "switch" ? (v == "on") == (want == "on") : null
        case "fan":
            if (name == "switch") return (v == "on") == (want == "on")
            return name == "speed" ? (v != "off") == (want == "on") : null
        case "shade":
            if (name != "windowShade" || !(v in ["open", "closed", "partially open"])) return null
            return (v == "closed") == (want == "closed")
        case "lock":
            if (name != "lock") return null
            if (v == "locked") return want == "closed"
            return v.startsWith("unlocked") ? want == "open" : null
        case "garage":
            return name == "door" && v in ["open", "closed"] ? (v == "closed") == (want == "closed") : null
        case "tstat":
            if (name == "thermostatMode") return v == x.mode ? null : false
            if (name != (x.mode == "cool" ? "coolingSetpoint" : "heatingSetpoint") || !isNumberLike(value)) return null
            return Math.abs(new BigDecimal(value.toString()).doubleValue() - (temp as double)) < 0.3d
    }
    return null
}

def jfnBackWant(Map x) {
    if (jfnSecure(x.kind)) return "closed"
    if (x.kind == "shade") return x.back?.pos != null ? ((x.back.pos as int) > 0 ? "open" : "closed") : x.back?.st
    return x.back?.s == 1 ? "on" : "off"
}

def jfnAttributes(kind) {
    switch (kind) {
        case "fan": return ["switch", "speed"]
        case "shade": return ["windowShade"]
        case "tstat": return ["heatingSetpoint", "coolingSetpoint", "thermostatMode"]
        case "lock": return ["lock"]
        case "garage": return ["door"]
    }
    return ["switch"]
}

// Is it the way the end of the change left it? Read from the device.
def jfnIsBack(Map x) {
    if (x.kind == "room") return true
    def d = jfnDevice(x.kind, x.id)
    if (!d) return true
    def seen = jfnAttributes(x.kind).collect { jfnAgrees(x, jfnBackWant(x), x.back?.v, it, safeCurrent(d, it)) }
    return seen.contains(true)
}

// Some devices repeat their old state while they work on a command.
def jfnQuietMs(kind) { return kind == "shade" || kind == "tstat" ? 60000L : 3000L }
def jfnCheckMs(kind) {
    if (kind == "lock") return 20000L
    if (kind == "tstat") return 180000L
    return kind == "garage" || kind == "shade" ? 60000L : 30000L
}

// ---------- the list ----------
def jfnSave(List list, boolean askPhone = true) {
    def json = list ? groovy.json.JsonOutput.toJson(list) : null
    if (json == null) state.remove("jfnJson")
    else state.jfnJson = json
    jfnSubscribe(list)
    Long due = null
    for (x in list) {
        def at = x.phase == "back" ? x.check : (x.phase ? null : x.end)
        if (at != null && (due == null || (at as long) < due)) due = at as long
    }
    try { unschedule("jfnTick") } catch (e) {}
    if (due != null) runOnce(new Date(Math.max(due, now() + 1000L)), "jfnTick", [overwrite: true])
    if (askPhone && phoneLinked()) {
        try { unschedule("jfnShared") } catch (e) {}
        if (list.any { it.phase != "back" }) runIn(2, "jfnShared", [overwrite: true])
    }
}

def jfnSubscribe(List list, boolean force = false) {
    def want = [] as Set
    for (x in list) {
        if (x.kind == "room") x.lights.each { want << "light:" + it.id }
        else want << x.kind + ":" + x.id
    }
    def sig = want.sort().join(",")
    if (!force && sig == (state.jfnSubs ?: "")) return
    try { unsubscribe("jfnEvent") } catch (e) {}
    if (sig) state.jfnSubs = sig
    else state.remove("jfnSubs")
    for (key in want) {
        def parts = key.toString().split(":")
        def d = jfnDevice(parts[0], parts[1])
        if (!d) continue
        try {
            for (attr in jfnAttributes(parts[0])) subscribe(d, attr, jfnEvent)
            def sensor = parts[0] == "lock" ? jfnDoorSensor(parts[1]) : null
            if (sensor) subscribe(sensor, "contact", jfnEvent)
        } catch (e) { log.warn "mDash Tablet: could not listen to ${key}: ${e}" }
    }
}

// After an update, a settings change or a restart of the hub. What ended meanwhile ends now.
def initializeJfn() {
    def list = jfnList().findAll { x ->
        x.kind == "room" ? (x.lights = x.lights.findAll { jfnDevice("light", it.id) }) : jfnDevice(x.kind, x.id)
    }
    for (x in list) {
        if (x.kind != "lock" || !(x.phase in ["in", "door"])) continue
        if (!jfnDoorOpen(x.id)) jfnDoor(x, "closed")
    }
    jfnSubscribe(list, true)
    jfnSave(list)
}

def jfnNote(Map x, String text) {
    appendNotification(text, null, "Just for now")
    def saved = parseNotificationsState()
    x.note = saved ? saved[-1].id : null
}

def jfnForget(List list, Map x) {
    list.remove(x)
    if (!x.note) return
    persistNotificationsState(parseNotificationsState().findAll { it.id != x.note })
}

// A light that somebody wants to keep as it is, is no longer the room's to put back.
def jfnLeaveRoom(List list, lightId) {
    for (x in list.findAll { it.kind == "room" }) {
        x.lights = x.lights.findAll { it.id?.toString() != lightId?.toString() }
        if (!x.lights) jfnForget(list, x)
    }
}

// A tap on a dashboard. It counts at once, also in the first moments, when jfnEvent does not listen yet.
def jfnTold(ids, c, v = null) {
    if (!state.jfnJson) return
    try {
        def on = c == "setLevel" && isNumberLike(v) ? ((v as double) > 0d ? "on" : "off") : c
        def list = jfnList()
        def before = groovy.json.JsonOutput.toJson(list)
        def own = ids.collect { it.toString() }
        for (x in list.collect()) {
            def says = null // the attribute and value that this command leads to
            switch (x.kind) {
                case "shade":
                    if (c in ["open", "close"]) says = ["windowShade", c == "open" ? "open" : "closed"]
                    else if (c == "setPosition" && isNumberLike(v)) says = ["windowShade", (v as double) > 0d ? "partially open" : "closed"]
                    break
                case "garage": if (c in ["open", "close"]) says = ["door", c == "open" ? "open" : "closed"]; break
                case "lock": if (c in ["lock", "unlock"]) says = ["lock", c + "ed"]; break
                case "tstat":
                    if (c == "setMode") says = ["thermostatMode", v]
                    else if (c in ["off", "modeAuto", "modeHeat", "modeCool"]) says = ["thermostatMode", c == "off" ? c : c.substring(4)]
                    else if (c == "setHeat") says = ["heatingSetpoint", v]
                    else if (c == "setCool") says = ["coolingSetpoint", v]
                    break
                default:
                    if (x.kind == "fan" && c == "setSpeed") says = ["speed", v]
                    else if (on in ["on", "off"]) says = ["switch", on]
            }
            if (!says) continue
            if (x.kind == "room") {
                if (says[1] == x.set) continue
                x.lights = x.lights.findAll { l -> !(l.id in own) || list.any { it.kind == "light" && it.id == l.id } }
                if (!x.lights) jfnForget(list, x)
            } else if (x.id in own) {
                boolean back = x.phase == "back"
                if (jfnAgrees(x, back ? jfnBackWant(x) : x.set, back ? x.back?.v : x.temp, says[0], says[1]) == false) jfnForget(list, x)
            }
        }
        if (groovy.json.JsonOutput.toJson(list) != before) jfnSave(list)
    } catch (e) { log.warn "mDash Tablet: temporary changes after a tap failed: ${e}" }
}

// ---------- start ----------
def jfnCommand(kind, d, String c, v = null) {
    logControl("just for now", "${deviceLabel(d)} ${cmdDetail(c, v)}")
    switch (kind) {
        case "fan": runFanCmd(d, c, v); break
        case "shade": runShadeCmd(d, c, v); break
        case "lock": runLockCmd(d, c, v); break
        case "garage": runGarageDoorCmd(d, c, v); break
        case "tstat":
            // Not runThermostatCmd: it would round the half degrees of an old setpoint.
            if (c == "setCool") d.setCoolingSetpoint(v)
            else d.setHeatingSetpoint(v)
            break
        default: runLightCmd(d, c, v)
    }
}

// What a request means for this device right now: the state to go back to, and the command to send.
def jfnPlan(kind, d, String want, temp) {
    if (kind == "light" || kind == "outlet") {
        def cur = captureLightState(d)
        if (want == "on") return [back: [s: 0], run: cur.s ? null : "on"]
        if (want == "off" && cur.s) return [back: cur, run: "off"]
        return [error: want == "off" ? "It is already off" : "invalid state"]
    }
    if (kind == "fan") {
        def speed = safeCurrent(d, "speed")?.toString()
        def sw = safeCurrent(d, "switch")?.toString()
        boolean on = sw != null ? sw == "on" : (speed != null && speed.toLowerCase() != "off")
        if (want == "on") return [back: [s: 0], run: on ? null : "on"]
        if (want == "off" && on) return [back: [s: 1, sp: speed?.toLowerCase() in ["on", "off"] ? null : speed], run: "off"]
        return [error: want == "off" ? "It is already off" : "invalid state"]
    }
    if (kind == "shade") {
        def st = shadeStatus(d)?.toString()?.toLowerCase()
        def at = shadeSupportsPosition(d) ? shadePosition(d) : null
        def back = at != null ? [pos: Math.round(at as double) as int] : [st: st == "closed" ? "closed" : "open"]
        if (want == "open") return st == "open" ? [back: [st: "closed"], run: null] : [back: back, run: "open"]
        if (want == "closed" && st != "closed") return [back: back, run: "close"]
        return [error: want == "closed" ? "It is already closed" : "invalid state"]
    }
    if (kind == "tstat") {
        def mode = safeCurrent(d, "thermostatMode")?.toString()?.toLowerCase()
        if (!(mode in ["heat", "cool"])) return [error: "Choose Heat or Cool first"]
        def was = safeCurrent(d, mode == "cool" ? "coolingSetpoint" : "heatingSetpoint")
        if (!isNumberLike(was) || !isNumberLike(temp)) return [error: "missing temperature"]
        def range = thermostatDialRange(thermostatTempUnit(d))
        def next = new BigDecimal(temp.toString())
        def old = new BigDecimal(was.toString())
        // A driver that gives no unit can be in Celsius: then its old setpoint is outside this range too.
        boolean known = range && old >= range.min && old <= range.max
        if (known && (next < range.min || next > range.max)) return [error: "temperature out of range"]
        return [back: [v: old], mode: mode, temp: next, run: mode == "cool" ? "setCool" : "setHeat", v: next]
    }
    if (want != "open") return [error: "invalid state"]
    def st = safeCurrent(d, kind == "lock" ? "lock" : "door")?.toString()?.toLowerCase()
    if (kind == "lock") return [back: [:], run: st?.startsWith("unlocked") ? null : "unlock"]
    return [back: [:], run: st in ["open", "opening"] ? null : "open"]
}

// The end that a request asks for: [end, until, entry] or [error].
def jfnEnd(kind, id, Map body) {
    long t = now()
    if (body.entry == true) {
        if (kind != "lock" || !jfnDoorSensor(id)) return [error: "One entry needs a door sensor for this lock"]
        return [end: t + 600000L, until: null, entry: true]
    }
    def until = body.until?.toString()
    if (until in ["bed", "morning"]) {
        if (jfnSecure(kind)) return [error: "An hour at most"]
        return [end: jfnClockMs(until == "bed" ? jfnBed() : jfnMorning(), t), until: until, entry: false]
    }
    if (!isNumberLike(body.ms)) return [error: "missing time"]
    long ms = Math.round(new BigDecimal(body.ms.toString()).doubleValue())
    if (ms < 30000L) return [error: "The time is too short"]
    if (ms > jfnMaxMs(kind) + 60000L) return [error: jfnSecure(kind) ? "An hour at most" : "A day at most"]
    return [end: t + ms, until: null, entry: false]
}

def jfnStart(Map body) {
    def kind = body.kind?.toString()
    def id = body.id?.toString()
    def want = kind == "tstat" ? "temp" : body.set?.toString()
    def list = jfnList()
    def old = list.find { it.kind == kind && it.id == id && it.phase != "back" }
    boolean slow = false
    if (old) {
        // Another tablet can still show how it was before that.
        if (old.set != want) return [error: "It already has a time"]
        def dev = kind == "room" || kind == "tstat" ? null : jfnDevice(kind, id)
        boolean off = dev && jfnAttributes(kind).any { jfnAgrees(old, old.set, null, it, safeCurrent(dev, it)) == false }
        if (!off) return jfnChange([key: old.key] + body)
        slow = now() <= (old.quiet as long)
    }
    def time = jfnEnd(kind, id, body)
    long t = now()
    def x = [key: t, kind: kind, id: id, set: want, start: t, phase: ""]
    while (list.any { it.key == x.key }) x.key++
    if (kind == "room") {
        if (time.error) return [error: time.error]
        def all = lightsInScope("room", id)
        if (!all) return [error: "device not found"]
        if (!(want in ["on", "off"])) return [error: "invalid state"]
        def now0 = all.collectEntries { [(it.id.toString()): captureLightState(it)] }
        int on = now0.values().count { it.s } as int
        // All on, for a while: all off afterwards. All off, for a while: all on. Otherwise each light goes back.
        def same = want == "on" ? (on == all.size() ? [s: 0] : null) : (on == 0 ? [s: 1] : null)
        x.then = same ? (same.s ? "on" : "off") : "was"
        x.lights = all.collect { d ->
            def own = list.find { it.kind == "light" && it.id == d.id.toString() && it.phase != "back" }
            [id: d.id.toString(), back: same ?: own?.back ?: now0[d.id.toString()]]
        }
        if (same == null && want == "on" && x.lights.every { !it.back.s }) x.then = "off"
        def ids = x.lights.collect { it.id }
        list.findAll { it.kind == "light" && it.id in ids }.each { jfnForget(list, it) }
        def steps = all.findAll { (now0[it.id.toString()].s == 1) != (want == "on") }.collect { [id: it.id, cmds: [[want, null]]] }
        logControl("just for now", "${jfnName(x)} ${want}")
        enqueueLightCommandJob("bulk", steps, [scope: snapshotScopeKey("room", id), cmd: want], ids)
    } else {
        def d = jfnDevice(kind, id)
        if (!d) return [error: "device not found"]
        if (time.error) return [error: time.error]
        if (jfnSecure(kind)) {
            def pin = validateUnlockPin(body.pin?.toString())
            if (!pin.ok) return [error: pin.error]
        }
        def plan = jfnPlan(kind, d, want, body.temp)
        if (plan.error) return [error: plan.error]
        if (plan.run) jfnCommand(kind, d, plan.run, plan.v)
        x.back = slow ? old.back : plan.back
        if (kind == "tstat") { x.temp = plan.temp; x.mode = plan.mode }
        list.findAll { it.kind == kind && it.id == id }.each { jfnForget(list, it) }
    }
    x.quiet = t + jfnQuietMs(kind)
    x.end = time.end
    x.until = time.until
    x.entry = time.entry
    if (x.entry && jfnDoorOpen(id)) x.phase = "in"
    list << x
    jfnSave(list)
    return [ok: true]
}

def jfnChange(Map body) {
    def list = jfnList()
    def x = list.find { it.key?.toString() == body.key?.toString() && it.phase != "back" }
    if (!x) return [error: "It has ended already"]
    def time = jfnEnd(x.kind, x.id, body)
    if (time.error) return [error: time.error]
    if (jfnSecure(x.kind) && (x.phase || (time.end as long) > (x.end as long) + 1000L)) {
        def pin = validateUnlockPin(body.pin?.toString())
        if (!pin.ok) return [error: pin.error]
    }
    if (x.kind == "tstat" && isNumberLike(body.temp) && new BigDecimal(body.temp.toString()) != x.temp) {
        def d = jfnDevice("tstat", x.id)
        def plan = jfnPlan("tstat", d, "temp", body.temp)
        if (plan.error) return [error: plan.error]
        jfnCommand("tstat", d, plan.run, plan.v)
        x.temp = plan.temp
        x.quiet = now() + jfnQuietMs("tstat")
    }
    if (x.note) {
        persistNotificationsState(parseNotificationsState().findAll { it.id != x.note })
        x.remove("note")
    }
    x.start = now()
    x.end = time.end
    x.until = time.until
    x.entry = time.entry
    x.phase = x.entry && jfnDoorOpen(x.id) ? "in" : ""
    jfnSave(list)
    return [ok: true]
}

// ---------- end ----------
// Sends a device back. It stays on the list as "back" until the device says that it is.
def jfnEndItem(List list, Map x) {
    long t = now()
    try {
        if (x.kind == "room") {
            jfnForget(list, x)
            // A light with a time of its own keeps it, and then goes to how it was before the room.
            for (l in x.lights.collect()) {
                def one = list.find { it.kind == "light" && it.id == l.id }
                if (!one) continue
                if (one.phase == "back") { jfnForget(list, one); continue }
                one.back = l.back
                if (l.as) one.as = l.as
                x.lights.remove(l)
            }
            def own = x.lights.findAll { !it.as }
            def map = own.collectEntries { [(it.id): it.back] }
            logControl("just for now", "${jfnName(x)} back")
            enqueueLightCommandJob("restore", buildRestoreSteps(map, own.collect { it.id }), [scope: snapshotScopeKey("room", x.id)], own.collect { it.id })
            x.lights.findAll { it.as }.each { runScheduleAction(it.as) }
            return
        }
        def d = jfnDevice(x.kind, x.id)
        if (!d) { jfnForget(list, x); return }
        if (x.as) {
            jfnForget(list, x)
            runScheduleAction(x.as)
            return
        }
        jfnSendBack(x, d)
        if (jfnIsBack(x)) { jfnForget(list, x); return }
        if (x.note) persistNotificationsState(parseNotificationsState().findAll { it.id != x.note })
        x.remove("note")
        x.phase = "back"
        x.check = t + jfnCheckMs(x.kind)
    } catch (e) {
        log.warn "mDash Tablet: ${jfnName(x)} could not be put back: ${e.message ?: e}"
        jfnForget(list, x)
        jfnNote([:], jfnFailText(x))
    }
}

def jfnSendBack(Map x, d) {
    def b = x.back ?: [:]
    if (x.kind == "lock") jfnCommand("lock", d, "lock")
    else if (x.kind == "garage") jfnCommand("garage", d, "close")
    else if (x.kind == "tstat") jfnCommand("tstat", d, x.mode == "cool" ? "setCool" : "setHeat", b.v)
    else if (x.kind == "fan") {
        if (b.s != 1) jfnCommand("fan", d, "off")
        else if (b.sp) jfnCommand("fan", d, "setSpeed", b.sp)
        else jfnCommand("fan", d, "on")
    } else if (x.kind == "shade") {
        if (b.pos != null) jfnCommand("shade", d, "setPosition", b.pos)
        else jfnCommand("shade", d, b.st == "closed" ? "close" : "open")
    } else if (x.kind == "outlet") jfnCommand("outlet", d, b.s == 1 ? "on" : "off")
    else {
        logControl("just for now", "${deviceLabel(d)} back to ${b.s == 1 ? (b.l != null ? b.l + '%' : 'on') : 'off'}")
        def step = buildRestoreDeviceStep(d, b)
        if (step) enqueueLightCommandJob("restore", [step], null, [x.id])
    }
}

def jfnFailText(Map x) {
    def name = jfnName(x)
    if (x.kind == "lock") return "${name} did not lock. Please check it.".toString()
    if (x.kind == "garage") return "${name} did not close. Please check it.".toString()
    if (x.kind == "light" || x.kind == "outlet" || x.kind == "fan") return "${name} did not turn ${x.back?.s == 1 ? 'on' : 'off'} when its time was up.".toString()
    return "${name} did not go back when its time was up.".toString()
}

// A lock waits for its door, whatever asks it to lock.
def jfnWaitDoor(Map x) {
    if (x.kind != "lock" || !jfnDoorOpen(x.id)) return false
    x.phase = "door"
    x.entry = false
    x.remove("check")
    x.remove("tries")
    return true
}

// Rooms first: a light in one can have a time of its own.
def jfnInOrder(List list) { return list.findAll { it.kind == "room" } + list.findAll { it.kind != "room" } }

def jfnTick() {
    def list = jfnList()
    long t = now()
    for (x in jfnInOrder(list)) {
        if (x.phase == "back") {
            if ((x.check as long) > t) continue
            if (jfnIsBack(x)) { jfnForget(list, x); continue }
            // A lock gets a second try. A garage door is never closed twice without somebody asking.
            if (jfnWaitDoor(x)) continue
            if (x.kind == "lock" && !x.tries) {
                x.tries = 1
                x.check = t + jfnCheckMs("lock")
                try { jfnCommand("lock", jfnDevice("lock", x.id), "lock") } catch (e) { log.warn "mDash Tablet: lock retry failed: ${e}" }
                continue
            }
            log.warn "mDash Tablet: ${jfnFailText(x)}"
            jfnForget(list, x)
            jfnNote([:], jfnFailText(x))
            continue
        }
        if (x.phase || (x.end as long) > t + 500L) continue
        if (jfnWaitDoor(x)) continue
        if (x.kind == "garage" && safeCurrent(jfnDevice("garage", x.id), "door")?.toString() == "closed") { jfnForget(list, x); continue }
        // After a long pause, such as a hub that was off, somebody should look before the door moves.
        if (x.kind == "garage" && !(jfnGarageCloses(x.id) && t - (x.end as long) < 120000L)) {
            x.phase = "ask"
            jfnNote(x, "${jfnName(x)} is still open.")
            continue
        }
        jfnEndItem(list, x)
    }
    jfnSave(list)
}

// The door of a lock opened or closed.
def jfnDoor(Map x, String value) {
    if (value == "open") {
        if (x.entry) x.phase = "in"
    } else if (x.phase in ["in", "door"]) {
        x.entry = false
        x.phase = ""
        x.start = now()
        x.end = now() + 5000L
    }
}

def jfnEvent(evt) {
    def list = jfnList()
    if (!list) return
    def id = evt?.deviceId?.toString() ?: evt?.device?.id?.toString()
    def name = evt?.name?.toString()
    def before = groovy.json.JsonOutput.toJson(list)
    long t = now()
    // A light that does what its own time says is not leaving its room.
    def one = list.find { it.kind == "light" && it.id == id }
    boolean mine = one && jfnAgrees(one, one.phase == "back" ? jfnBackWant(one) : one.set, null, name, evt.value) != false
    for (x in list.collect()) {
        if (name == "contact") {
            if (x.kind == "lock" && x.phase != "back" && jfnDoorSensor(x.id)?.id?.toString() == id) jfnDoor(x, evt.value?.toString())
            continue
        }
        if (x.kind == "room") {
            if (!mine && t > (x.quiet as long) && x.lights.any { it.id == id } && jfnAgrees(x, x.set, null, name, evt.value) == false) {
                x.lights = x.lights.findAll { it.id != id }
                if (!x.lights) jfnForget(list, x)
            }
            continue
        }
        if (x.id != id) continue
        if (x.phase == "back") {
            if (jfnAgrees(x, jfnBackWant(x), x.back?.v, name, evt.value)) jfnForget(list, x)
        } else if ((t > (x.quiet as long) || name == "thermostatMode") && jfnAgrees(x, x.set, x.temp, name, evt.value) == false) {
            logDbg("just for now — ${jfnName(x)} was changed, so it stays that way")
            jfnForget(list, x)
        }
    }
    if (groovy.json.JsonOutput.toJson(list) != before) jfnSave(list)
}

// ---------- schedules ----------
// The part of a schedule's action that sets this one device, or null.
def jfnSlice(action, kind, id) {
    def target = [light: "lights", outlet: "outlets", fan: "fans", shade: "blinds", tstat: "thermostats", lock: "locks"][kind]
    if (!target || action?.target?.toString() != target) return null
    if (target == "thermostats") {
        return scheduleThermostatIds(action.devices).contains(id?.toString()) ? action + [devices: [id.toString()]] : null
    }
    def own = scheduleStateList(action.states).findAll { it.id?.toString() == id?.toString() }
    return own ? [target: target, states: own] : null
}

// A schedule that ran takes over the devices it set. One that was skipped has the last word at the end.
def jfnAfterSchedule(List list, action, boolean skipped, long at) {
    boolean changed = false
    for (x in list.collect()) {
        if (x.phase == "back" || (x.start as long) > at) continue
        if (x.kind == "room") {
            for (l in x.lights.collect()) {
                def part = jfnSlice(action, "light", l.id)
                if (!part) continue
                if (skipped) l.as = part
                else x.lights.remove(l)
                changed = true
            }
            if (!x.lights) jfnForget(list, x)
            continue
        }
        def part = jfnSlice(action, x.kind, x.id)
        if (!part) continue
        if (!skipped) jfnForget(list, x)
        else if (!jfnSecure(x.kind)) x.as = part // a lock only ever locks
        changed = true
    }
    return changed
}

def jfnScheduleDone(s, boolean skipped) {
    if (!state.jfnJson) return
    try {
        def list = jfnList()
        if (jfnAfterSchedule(list, s?.action, skipped, now())) jfnSave(list)
    } catch (e) { log.warn "mDash Tablet: temporary changes after a schedule failed: ${e}" }
}

// Shared schedules run in the phone dashboard. This looks there after each one that is due, but only
// while something is temporary.
def jfnShared() {
    if (!phoneLinked()) return
    def list = jfnList()
    if (!list.any { it.phase != "back" }) { state.remove("jfnSharedAt"); return }
    long asked = now()
    long since = (state.jfnSharedAt ?: 0L) as long
    long again = asked + 1800000L
    def plans = null
    try { plans = phoneBody(phoneCall("/schedules"))?.schedules } catch (e) { plans = null }
    boolean changed = false
    if (plans instanceof List) {
        state.jfnSharedAt = asked
        for (s in plans) {
            if (!(s instanceof Map)) continue
            def skipped = s.lastResult instanceof Map ? s.lastResult.skipped : null
            if (s.lastFired != null && (s.lastFired as long) > since && skipped != "mode") {
                if (jfnAfterSchedule(list, s.action, skipped == "once", s.lastFired as long)) changed = true
            }
            if (s.enabled == true && s.nextFire != null) {
                long next = (s.nextFire as long) + 15000L
                if (next > asked && next < again) again = next
            }
        }
    }
    if (changed) jfnSave(list, false)
    if (list.any { it.phase != "back" }) runOnce(new Date(again), "jfnShared", [overwrite: true])
}

// ---------- requests ----------
def jfnJson() {
    def list = jfnList().findAll { it.phase != "back" }
    def out = [
        at: now(), bed: jfnBed(), morning: jfnMorning(),
        doors: asDeviceList(locks).findAll { jfnDoorSensor(it.id) }.collect { it.id as Long },
        closes: asDeviceList(garageDoors).findAll { jfnGarageCloses(it.id) }.collect { it.id as Long },
        items: list.collect { x ->
            def o = x.subMap(["key", "kind", "set", "temp", "mode", "back", "as", "start", "end", "until", "entry", "phase", "then", "note"]).findAll { k, v -> v != null && v != "" && v != false }
            o.id = x.id as Long
            if (x.lights) {
                o.lights = x.lights.collect { it.id as Long }
                if (x.lights.any { it.as }) o.then = "was"
            }
            return o
        }
    ]
    return groovy.json.JsonOutput.toJson(out)
}

def jfnJsonFragment() {
    try { return ',"jfn":' + jfnJson() } catch (e) {
        log.warn "mDash Tablet: temporary changes could not be read: ${e}"
        return ""
    }
}

def jfnPost() {
    if (!guardDashboardAccess()) return renderAuthRequired()
    def body = parseRequestJson()
    if (!(body instanceof Map)) return renderJsonNoStore('{"ok":false,"error":"missing body"}', 400)
    def result
    try {
        switch (body["do"]?.toString()) {
            case "start": result = jfnStart(body); break
            case "change": result = jfnChange(body); break
            case "end": result = jfnFinish(body.key, false); break
            case "keep": result = jfnFinish(body.key, true); break
            case "all": result = jfnFinishAll(); break
            case "times": result = jfnTimes(body); break
            default: result = [error: "unknown action"]
        }
    } catch (e) {
        log.warn "mDash Tablet: just for now failed: ${e}"
        result = [error: e.message ?: e.toString()]
    }
    if (result.ok != true) {
        def failure = groovy.json.JsonOutput.toJson([ok: false, error: result.error])
        return renderJsonNoStore(failure, result.error == "wrong pin" ? 403 : (result.error == "device not found" ? 404 : 422))
    }
    return renderJsonNoStore(withAuthJson('{"ok":true,"jfn":' + jfnJson() + "}"), 200)
}

// Ends one now, or keeps the device as it is.
def jfnFinish(key, boolean keep) {
    def list = jfnList()
    def x = list.find { it.key?.toString() == key?.toString() && it.phase != "back" }
    if (!x) return [ok: true]
    if (keep && jfnSecure(x.kind)) return [error: "invalid state"]
    if (keep) {
        jfnForget(list, x)
        if (x.kind == "light") jfnLeaveRoom(list, x.id)
    } else if (!jfnWaitDoor(x)) jfnEndItem(list, x)
    jfnSave(list)
    return [ok: true]
}

def jfnFinishAll() {
    def list = jfnList()
    for (x in jfnInOrder(list)) if (x.phase != "back" && !jfnWaitDoor(x)) jfnEndItem(list, x)
    jfnSave(list)
    return [ok: true]
}

// Bedtime and morning, for every tablet. What runs until one of them moves along, unless the new time has passed.
def jfnTimes(Map body) {
    def bed = body.bed?.toString()
    def morning = body.morning?.toString()
    if (![bed, morning].every { it ==~ /([01]\d|2[0-3]):[0-5]\d/ }) return [error: "invalid time"]
    state.jfnBed = bed
    state.jfnMorning = morning
    def list = jfnList()
    long t = now()
    for (x in list) {
        if (!x.until || x.phase) continue
        long end = x.end as long
        def hm = x.until == "bed" ? bed : morning
        // The same clock time on the nearest day.
        long next = jfnClockMs(hm, end - 43200000L)
        if (next > t) x.end = next
    }
    jfnSave(list)
    return [ok: true]
}

// ===========================================================================
// Scheduler
// ===========================================================================
// Schedules are stored as a JSON map id->schedule in state.schedulesJson.
// One shared handler `scheduledJobHandler(data)` runs each job, identified by
// the schedule id carried in the `data` map. `rebuildScheduledJobs()` applies
// the full job set after lifecycle/config changes (install, save/toggle/delete,
// sun-time events, midnight re-arm). Sun jobs re-arm individually after fire.
// ===========================================================================

def parseSchedulesMapResult() {
    if (!state.schedulesJson) return [ok: true, map: [:], error: null]
    try {
        def parsed = new groovy.json.JsonSlurper().parseText(state.schedulesJson.toString())
        if (parsed instanceof Map) return [ok: true, map: parsed, error: null]
        log.warn "mDash Tablet: schedulesJson is not a map"
        return [ok: false, map: [:], error: "schedule store unreadable"]
    } catch (e) {
        log.warn "mDash Tablet: schedulesJson parse failed: ${e}"
        return [ok: false, map: [:], error: "schedule store unreadable"]
    }
}

def renderSchedulesStoreError(parsed) {
    def msg = (parsed?.error ?: "schedule store unreadable").toString()
    return renderJsonNoStore(("{\"ok\":false,\"error\":" + jsonStr(msg) + "}").toString(), 500)
}

def hubTimeZoneId() {
    try {
        def tz = location?.timeZone
        if (tz instanceof java.util.TimeZone) {
            def id = tz.getID()?.toString()?.trim()
            if (id) return id
        }
        def id = tz?.ID?.toString()?.trim()
        if (id) return id
        def text = tz?.toString()?.trim()
        if (text && text.matches("[A-Za-z0-9_+/-]+")) return text
    } catch (e) {}
    return ""
}

def hubZone() {
    try {
        def tz = location?.timeZone
        if (tz instanceof java.util.TimeZone) return tz
        def id = hubTimeZoneId()
        if (id) return TimeZone.getTimeZone(id)
    } catch (e) {}
    return TimeZone.getDefault()
}

def hubOffsetMin() {
    try {
        long offMs = hubZone().getOffset(now()) as long
        return (int) Math.floor(offMs / 60000d)
    } catch (e) {
        return null
    }
}

def hubWallText(ms, String pattern) {
    if (ms == null) return ""
    try {
        def fmt = new java.text.SimpleDateFormat(pattern, java.util.Locale.US)
        fmt.setTimeZone(hubZone())
        return fmt.format(new Date(ms as long))
    } catch (e) {
        return ""
    }
}

def hubWallHm(ms) {
    return hubWallText(ms, "HH:mm")
}

def hubWallOn(ms) {
    return hubWallText(ms, "MMM d")
}

def saveSchedulesMap(map) {
    state.schedulesJson = groovy.json.JsonOutput.toJson(map ?: [:])
}

def scheduleNewId() {
    return "sc-" + now() + "-" + Math.abs(new Random().nextInt() % 100000)
}

// Stable cron string for daily/weekly clock-time triggers.
// kind: "daily" or "weekly"; days: list of 3-letter upper-case day names (["MON","WED"])
// time: "HH:MM" (24h)
// Quartz requires exactly one of day-of-month / day-of-week to be "?".
def scheduleCronForTrigger(kind, time, days) {
    def parts = time?.toString()?.split(":")
    if (!parts || parts.length < 2) return null
    def hh
    def mm
    try {
        hh = parts[0]?.trim()?.toInteger()
        mm = parts[1]?.trim()?.toInteger()
    } catch (e) {
        return null
    }
    if (hh == null || mm == null || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
    def hhStr = String.format("%d", hh)
    def mmStr = String.format("%d", mm)
    if (kind == "weekly") {
        def valid = scheduleWeeklyDayNames() as Set
        def dowList = []
        if (days instanceof List) {
            for (d in days) {
                def name = d?.toString()?.trim()?.toUpperCase()
                if (name && valid.contains(name)) dowList << name
            }
        }
        if (!dowList) return null
        // sec min hour dom mon dow year — constrain DOW, leave DOM as "?"
        return "0 ${mmStr} ${hhStr} ? * ${dowList.join(',')} *".toString()
    }
    // Daily: constrain DOM with "*", leave DOW as "?"
    return "0 ${mmStr} ${hhStr} * * ? *".toString()
}

// when: "clock" | "sunrise" | "sunset"; offsetMin: minutes before (−) or after (+) sun event
def scheduleTriggerWhen(tr) {
    def w = tr?.when?.toString()?.trim()?.toLowerCase()
    if (w == "sunrise" || w == "sunset") return w
    return "clock"
}

def scheduleOffsetMin(tr) {
    try {
        return (tr?.offsetMin ?: 0).toInteger()
    } catch (e) {
        return 0
    }
}

def scheduleSunCacheKey(which, offsetMin, forDate) {
    def tz = null
    def lat = ""
    def lon = ""
    try {
        tz = location?.timeZone
        lat = location?.latitude?.toString() ?: ""
        lon = location?.longitude?.toString() ?: ""
    } catch (e) {}
    def tzId = ""
    try { tzId = tz?.ID?.toString() ?: "" } catch (e) { tzId = "" }
    def cal = Calendar.getInstance()
    if (tz) cal.setTimeZone(tz)
    if (forDate instanceof Date) cal.setTime(forDate)
    else if (forDate != null) {
        try { cal.setTime(forDate as Date) } catch (e) { return null }
    }
    def day = String.format("%04d-%02d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DATE))
    def off = 0
    try { off = (offsetMin ?: 0) as Integer } catch (e) { off = 0 }
    def whichKey = (which == "sunrise") ? "sunrise" : "sunset"
    return "${tzId}|${lat}|${lon}|${day}|${whichKey}|${off}".toString()
}

def scheduleSunMs(which, offsetMin, forDate) {
    ensureDashboardPollCaches()
    def key = null
    try { key = scheduleSunCacheKey(which, offsetMin, forDate) } catch (e) { key = null }
    if (key != null) {
        def hit = SUN_MS_CACHE.get(key)
        if (hit instanceof Number) return hit
    }
    try {
        def opts = [:]
        def off = (offsetMin ?: 0) as Integer
        if (which == "sunrise") opts.sunriseOffset = off
        else opts.sunsetOffset = off
        if (forDate) opts.date = forDate
        def rs = getSunriseAndSunset(opts)
        def d = (which == "sunrise") ? rs?.sunrise : rs?.sunset
        def ms = d?.getTime()
        if (ms != null && key != null) {
            if (SUN_MS_CACHE.size() > 2000) SUN_MS_CACHE.clear()
            SUN_MS_CACHE.put(key, ms as long)
        }
        return ms
    } catch (e) {
        return null
    }
}

def scheduleWeeklyDayNames() {
    return ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]
}

def scheduleDayMatchesWeekly(tr, cal) {
    def kind = tr?.kind?.toString()
    if (kind != "weekly") return true
    def days = tr?.days
    if (!(days instanceof List) || !days) return false
    int dow = cal.get(Calendar.DAY_OF_WEEK)
    def names = scheduleWeeklyDayNames()
    if (dow < 1 || dow > 7) return false
    return days.contains(names[dow - 1])
}

def scheduleSunNextFire(tr, which, long fromMs) {
    def offsetMin = scheduleOffsetMin(tr)
    def tz = location.timeZone
    def cal = Calendar.getInstance()
    if (tz) cal.setTimeZone(tz)
    cal.setTime(new Date(fromMs + 1000))
    cal.set(Calendar.HOUR_OF_DAY, 0)
    cal.set(Calendar.MINUTE, 0)
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    // Start with the previous solar day: a positive offset can cross midnight
    // (Monday sunset +7h is Tuesday 01:00) and still be today's next fire.
    cal.add(Calendar.DATE, -1)
    for (int i = 0; i < 371; i++) {
        if (scheduleDayMatchesWeekly(tr, cal)) {
            def sunMs = scheduleSunMs(which, offsetMin, cal.getTime())
            if (sunMs != null && sunMs > fromMs) return sunMs
        }
        cal.add(Calendar.DATE, 1)
    }
    return null
}

def scheduleSunLabel(which, offsetMin) {
    def base = (which == "sunrise") ? "Sunrise" : "Sunset"
    def off = offsetMin ?: 0
    if (off == 0) return base
    if (off > 0) return "${base} +${off}m".toString()
    return "${base} ${off}m".toString()
}

def sunTimesJsonFragment() {
    def rise = null
    def set = null
    try { rise = scheduleSunMs("sunrise", 0, null) } catch (e) {}
    try { set = scheduleSunMs("sunset", 0, null) } catch (e) {}
    def out = new StringBuilder()
    out << ",\"sunTimes\":{"
    out << "\"sunrise\":" << (rise == null ? "null" : rise.toString())
    out << ",\"sunset\":" << (set == null ? "null" : set.toString())
    out << "}"
    return out.toString()
}

def formatSchedClockTime(time24) {
    def t = time24?.toString()?.trim()
    if (!t) return ""
    if (schedulerUse24Hour == true) return t
    try {
        def parts = t.split(":")
        if (parts.size() < 2) return t
        int h = parts[0].toInteger()
        int m = parts[1].toInteger()
        def ap = h < 12 ? "AM" : "PM"
        int h12 = h % 12
        if (h12 == 0) h12 = 12
        return String.format("%d:%02d %s", h12, m, ap)
    } catch (e) {
        return t
    }
}

def formatSchedDateTimeLocal(at) {
    def s = at?.toString()?.trim()
    if (!s) return ""
    if (schedulerUse24Hour == true) return s
    try {
        def iso = s.length() >= 16 ? s.substring(0, 16) : s
        def tz = location.timeZone
        def inFmt = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm")
        def outFmt = new java.text.SimpleDateFormat("MMM d, yyyy h:mm a", java.util.Locale.US)
        if (tz) {
            inFmt.setTimeZone(tz)
            outFmt.setTimeZone(tz)
        }
        def dt = inFmt.parse(iso)
        return outFmt.format(dt)
    } catch (e) {
        return s
    }
}

def scheduleSummary(s) {
    if (!s) return ""
    def tr = s.trigger ?: [:]
    def kind = tr?.kind?.toString()
    switch (kind) {
        case "daily":
            if (scheduleTriggerWhen(tr) != "clock") {
                return "Daily " + scheduleSunLabel(scheduleTriggerWhen(tr), scheduleOffsetMin(tr))
            }
            return "Daily " + formatSchedClockTime(tr?.time ?: "")
        case "weekly":
            def d = (tr?.days instanceof List ? tr.days : []).join(",")
            if (scheduleTriggerWhen(tr) != "clock") {
                return "Weekly " + (d ?: "") + " " + scheduleSunLabel(scheduleTriggerWhen(tr), scheduleOffsetMin(tr))
            }
            return "Weekly " + (d ?: "") + " " + formatSchedClockTime(tr?.time ?: "")
        case "once":
            return "Once " + formatSchedDateTimeLocal(tr?.at ?: "")
        case "mode":
            def m = tr?.mode?.toString() ?: ""
            if (m) return "When mode is " + m
            return "When hub mode changes"
        default:
            return kind ?: ""
    }
}

def schedulerIsEnabled() {
    return schedulerDisabled != true
}

def shutdownScheduler() {
    // Targeted unschedules only — never bare unschedule() (would kill light metering jobs).
    try { unschedule("scheduledJobHandler") } catch (e) {}
    try { unschedule("schedulerSunRetry") } catch (e) {}
    try { unschedule("cleanupSchedules") } catch (e) {}
    try { unschedule("schedulerMidnightRearm") } catch (e) {}
    // Drop location subscriptions so updated()/installed() do not stack duplicates.
    // Do not unsubscribe hubSystemStart — reboot re-init must stay armed even when
    // the scheduler UI is hidden (other features still need systemStart).
    try { unsubscribe("schedulerSunTimeChanged") } catch (e) {}
    try { unsubscribe("schedulerModeChanged") } catch (e) {}
}

def guardSchedulerEnabled() {
    if (schedulerIsEnabled()) return true
    renderJsonNoStore('{"ok":false,"error":"scheduler disabled"}', 403)
    return false
}

def lastResultJson(s) {
    def lr = s?.lastResult
    if (!(lr instanceof Map)) return "null"
    try {
        return groovy.json.JsonOutput.toJson(lr)
    } catch (e) {
        return "null"
    }
}

def schedulesJsonFragment() {
    if (!schedulerIsEnabled()) return ',"schedules":[]'
    // The browser asks GET /schedules instead, which reads them from the phone dashboard.
    if (phoneLinked()) return ',"schedules":null'
    ensureDashboardPollCaches()
    def raw = ""
    try { raw = state?.schedulesJson?.toString() ?: "" } catch (e) { raw = "" }
    def cacheKey = (schedulerUse24Hour == true ? "24|" : "12|") + raw
    def appId = dashboardAppId()
    def cached = SCHEDULES_FRAGMENT_CACHE.get(appId)
    if (cached instanceof Map && cached.key == cacheKey && cached.fragment instanceof String) return cached.fragment
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) {
        def errFragment = ',"schedules":[],"schedulesError":' + jsonStr(parsed.error ?: "schedule store unreadable")
        SCHEDULES_FRAGMENT_CACHE.put(appId, [key: cacheKey, fragment: errFragment])
        return errFragment
    }
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def out = new StringBuilder()
    out << ",\"schedules\":["
    boolean first = true
    def ids = []
    try { ids = map.keySet().sort { a, b -> a.toString() <=> b.toString() } } catch (e) {}
    for (id in ids) {
        def s = map[id]
        if (!s) continue
        if (!first) out << ","; first = false
        out << "{\"id\":" << jsonStr(id.toString())
        out << ",\"name\":" << jsonStr(s?.name?.toString() ?: "")
        out << ",\"enabled\":" << (s?.enabled == true ? "true" : "false")
        out << ",\"summary\":" << jsonStr(scheduleSummary(s))
        def lastFired = s?.lastFired
        out << ",\"lastFired\":" << (lastFired == null ? "null" : lastFired.toString())
        out << ",\"lastFiredHm\":" << jsonStr(lastFired == null ? "" : hubWallHm(lastFired))
        out << ",\"lastFiredOn\":" << jsonStr(lastFired == null ? "" : hubWallOn(lastFired))
        def nextFire = s?.nextFire
        out << ",\"nextFire\":" << (nextFire == null ? "null" : nextFire.toString())
        out << ",\"nextFireHm\":" << jsonStr(nextFire == null ? "" : hubWallHm(nextFire))
        out << ",\"nextFireOn\":" << jsonStr(nextFire == null ? "" : hubWallOn(nextFire))
        out << ",\"skipAt\":" << (s?.skipAt == null ? "null" : s.skipAt.toString())
        out << ",\"trigger\":" << groovy.json.JsonOutput.toJson(s?.trigger ?: [:])
        out << ",\"action\":" << groovy.json.JsonOutput.toJson(s?.action ?: [:])
        out << ",\"onlyInModes\":["
        boolean mf = true
        def modeList = (s?.onlyInModes instanceof List) ? s.onlyInModes : []
        for (m in modeList) {
            if (!mf) out << ","; mf = false
            out << jsonStr(m?.toString())
        }
        out << "]"
        out << ",\"lastResult\":" << lastResultJson(s)
        out << ",\"ts\":" << (s?.ts == null ? "0" : s.ts.toString())
        out << "}"
    }
    out << "]"
    def fragment = out.toString()
    SCHEDULES_FRAGMENT_CACHE.put(appId, [key: cacheKey, fragment: fragment])
    return fragment
}

def initializeScheduler() {
    shutdownScheduler()
    // Linked: the phone dashboard runs the schedules.
    if (!schedulerIsEnabled() || phoneLinked()) return
    rebuildScheduledJobs()
    try { subscribe(location, "sunriseTime", schedulerSunTimeChanged) } catch (e) {}
    try { subscribe(location, "sunsetTime", schedulerSunTimeChanged) } catch (e) {}
    try { subscribe(location, "mode", schedulerModeChanged) } catch (e) {}
    try { schedule("0 1 0 * * ?", "schedulerMidnightRearm") } catch (e) {}
    try { runEvery5Minutes("cleanupSchedules") } catch (e) {}
}

def schedulerSunTimeChanged(evt) {
    if (!schedulerIsEnabled()) return
    try { rebuildScheduledJobs() } catch (e) { log.warn "mDash Tablet: sun time re-arm failed: ${e}" }
}

def schedulerMidnightRearm() {
    if (!schedulerIsEnabled()) return
    try { rebuildScheduledJobs() } catch (e) { log.warn "mDash Tablet: midnight scheduler re-arm failed: ${e}" }
}

def schedulerModeChanged(evt) {
    if (!schedulerIsEnabled()) return
    def newMode = evt?.value?.toString()?.trim()
    if (!newMode) {
        try { newMode = location.mode?.toString()?.trim() } catch (e) {}
    }
    if (!newMode) return
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) {
        log.warn "mDash Tablet: mode schedule skipped — schedule store unreadable"
        return
    }
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def cycleErr = schedulesModeCycleError(map)
    if (cycleErr) {
        log.warn "mDash Tablet: mode schedules skipped — ${cycleErr}"
        return
    }
    for (id in map.keySet().toList()) {
        def s = map[id]
        if (!s || s?.enabled != true) continue
        if (s?.trigger?.kind?.toString() != "mode") continue
        if (s?.trigger?.mode?.toString() != newMode) continue
        try {
            scheduledJobHandler([id: id.toString()])
        } catch (e) {
            log.warn "mDash Tablet: mode schedule ${id} failed: ${e}"
        }
    }
}

def scheduleJobOptions(id) {
    return [data: [id: id.toString()], overwrite: false]
}

def rebuildScheduledJobs() {
    def result = [registered: 0, failures: [:]]
    if (!schedulerIsEnabled()) return result
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) {
        def storeErr = (parsed.error ?: "schedule store unreadable").toString()
        result.failures["_store"] = storeErr
        log.warn "mDash Tablet: scheduler rebuild skipped — ${storeErr}"
        return result
    }
    try { unschedule("scheduledJobHandler") } catch (e) {}
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def now = now()
    def updated = false
    for (id in map.keySet().toList()) {
        def s = map[id]
        if (!s) continue
        def enabled = (s?.enabled == true)
        def nextFire = null
        if (enabled) {
            nextFire = armEnabledSchedule(id, s, now, result)
        }
        if (s.nextFire != nextFire) {
            s.nextFire = nextFire
            updated = true
        }
    }
    if (updated) saveSchedulesMap(map)
    logDbg("scheduler rebuild — ${result.registered} jobs")
    return result
}

def armEnabledSchedule(id, s, long nowMs, result) {
    def tr = s?.trigger ?: [:]
    def kind = tr?.kind?.toString()
    def nextFire = null
    try {
        if (kind == "daily" || kind == "weekly") {
            def when = scheduleTriggerWhen(tr)
            if (when == "clock") {
                def cron = scheduleCronForTrigger(kind, tr?.time, tr?.days)
                if (cron) {
                    schedule(cron, "scheduledJobHandler", scheduleJobOptions(id))
                    result.registered++
                    def nf = cronNextFire(cron, nowMs)
                    if (nf != null) nextFire = nf
                    else result.failures[id.toString()] = "could not compute next run time"
                } else {
                    result.failures[id.toString()] = "invalid clock trigger"
                }
            } else {
                def nf = scheduleSunNextFire(tr, when, nowMs)
                if (nf != null && nf > nowMs) {
                    runOnce(new Date(nf), "scheduledJobHandler", scheduleJobOptions(id))
                    result.registered++
                    nextFire = nf
                } else {
                    result.failures[id.toString()] = "could not schedule next ${when}"
                }
            }
        } else if (kind == "once") {
            def atMs = scheduleOnceToMs(tr?.at)
            def how = onceScheduleDisposition(atMs, nowMs)
            // It was turned on after its time, so there is no missed run to catch up.
            if (how == "catchup" && (atMs as long) <= scheduleActiveFromMs(s)) how = "drop"
            if (how == "schedule") {
                runOnce(new Date(atMs as long), "scheduledJobHandler", scheduleJobOptions(id))
                result.registered++
                nextFire = atMs
            } else if (how == "catchup") {
                // A couple of seconds ahead so Hubitat does not drop a past runOnce.
                long catchAt = nowMs + 2000L
                runOnce(new Date(catchAt), "scheduledJobHandler", scheduleJobOptions(id))
                result.registered++
                nextFire = catchAt
            } else if (how == "drop") {
                nextFire = null
                result.failures[id.toString()] = "one-time schedule must be in the future"
            } else {
                result.failures[id.toString()] = "invalid one-time date"
            }
        } else if (kind == "mode") {
            nextFire = null
        }
    } catch (e) {
        log.warn "mDash Tablet: schedule ${id} register failed: ${e}"
        result.failures[id.toString()] = (e?.message ?: e?.toString() ?: "register failed").toString()
    }
    return nextFire
}

def armSunScheduleNext(id, s, long fromMs) {
    def tr = s?.trigger
    def when = scheduleTriggerWhen(tr)
    def nf = scheduleSunNextFire(tr, when, fromMs)
    s.nextFire = null
    if (nf != null && nf > fromMs) {
        try {
            runOnce(new Date(nf), "scheduledJobHandler", scheduleJobOptions(id))
            s.nextFire = nf
            return true
        } catch (e) {
            log.warn "mDash Tablet: schedule ${id} sun re-arm failed: ${e}"
        }
    }
    return false
}

def scheduleSunRetryLater(id, int attempt) {
    if (!id || attempt > 5) return
    int delaySec = Math.min(900, 60 * (1 << Math.max(0, attempt - 1)))
    try {
        runIn(delaySec, "schedulerSunRetry",
            [data: [id: id.toString(), attempt: attempt], overwrite: false])
    } catch (e) {
        log.warn "mDash Tablet: schedule ${id} sun retry registration failed: ${e}"
    }
}

def schedulerSunRetry(data) {
    if (!schedulerIsEnabled()) return
    def id = data?.id?.toString()
    int attempt = 1
    try { attempt = (data?.attempt ?: 1) as Integer } catch (e) {}
    if (!id) return
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def s = map[id]
    if (!s || s?.enabled != true) return
    def kind = s?.trigger?.kind?.toString()
    if (!(kind in ["daily", "weekly"])) return
    def when = scheduleTriggerWhen(s?.trigger)
    if (!(when in ["sunrise", "sunset"])) return
    try {
        if (s?.nextFire != null && s.nextFire.toLong() > now()) return
    } catch (e) {}
    if (armSunScheduleNext(id, s, now())) {
        saveSchedulesMap(map)
        return
    }
    saveSchedulesMap(map)
    scheduleSunRetryLater(id, attempt + 1)
}

def scheduleOnceCatchUpMs() {
    return 10L * 60L * 1000L
}

// When this schedule last started waiting for its time: created, turned on, or given a new
// trigger. Catch-up ignores times before this. Schedules saved by older versions have none.
def scheduleActiveFromMs(s) {
    try { return s?.activeFrom == null ? 0L : (s.activeFrom as long) } catch (e) { return 0L }
}

// Any other edit keeps the earlier moment, so saving a name does not drop a late run.
def scheduleStampActive(s, existing) {
    boolean same = existing instanceof Map && existing.enabled == true && s.enabled == true && existing.trigger == s.trigger
    if (!same) s.activeFrom = now()
    else if (existing.activeFrom != null) s.activeFrom = existing.activeFrom
}

// "schedule" (future), "catchup" (up to 10 minutes late), "drop", or "invalid".
def onceScheduleDisposition(atMs, long nowMs) {
    if (atMs == null) return "invalid"
    long at
    try { at = atMs as Long } catch (e) { return "invalid" }
    if (at > nowMs) return "schedule"
    if (at >= nowMs - scheduleOnceCatchUpMs()) return "catchup"
    return "drop"
}

def scheduleOnceToMs(at) {
    if (at == null) return null
    try {
        String v = at.toString()?.trim()
        // Accept "yyyy-MM-ddTHH:mm" or "yyyy-MM-ddTHH:mm:ss"
        if (v ==~ /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/) {
            def tz = location.timeZone
            def fmt = new java.text.SimpleDateFormat(v.length() == 19 ? "yyyy-MM-dd'T'HH:mm:ss" : "yyyy-MM-dd'T'HH:mm")
            fmt.setLenient(false)
            if (tz) fmt.setTimeZone(tz)
            return fmt.parse(v).getTime()
        }
    } catch (e) {}
    return null
}

// Advance nextFire / re-arm after a trigger consumed (whether action ran or mode-skipped).
// Returns true if the schedule was removed (one-time).
def scheduleAdvanceAfterTrigger(id, s, map, boolean markFired) {
    def kind = s?.trigger?.kind?.toString()
    if (markFired) s.lastFired = now()
    if (kind == "once") {
        map.remove(id)
        saveSchedulesMap(map)
        return true
    }
    if (kind == "mode") {
        saveSchedulesMap(map)
        return false
    }
    try {
        def tr = s?.trigger
        if (kind == "daily" || kind == "weekly") {
            def when = scheduleTriggerWhen(tr)
            if (when == "clock") {
                def cron = scheduleCronForTrigger(kind, tr?.time, tr?.days)
                if (cron) s.nextFire = cronNextFire(cron, now())
                saveSchedulesMap(map)
            } else {
                if (!armSunScheduleNext(id, s, now())) scheduleSunRetryLater(id, 1)
                saveSchedulesMap(map)
            }
            return false
        }
    } catch (e) {
        log.warn "mDash Tablet: schedule ${id} advance failed: ${e}"
        try {
            def when = scheduleTriggerWhen(s?.trigger)
            if (when == "sunrise" || when == "sunset") scheduleSunRetryLater(id?.toString(), 1)
        } catch (e2) {}
    }
    saveSchedulesMap(map)
    return false
}

def scheduledJobHandler(data) {
    if (!schedulerIsEnabled()) return
    def id = data?.id?.toString()
    if (!id) return
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) {
        log.warn "mDash Tablet: schedule ${id} skipped — schedule store unreadable"
        return
    }
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def s = map[id]
    if (!s) return
    if (s?.enabled != true) return
    def kind = s?.trigger?.kind?.toString()
    // A catch-up and a late cron can both see the same minute. One run is enough.
    if (kind != "mode") {
        long lastFiredMs = 0L
        try { if (s.lastFired != null) lastFiredMs = s.lastFired as long } catch (e) {}
        if (lastFiredMs > 0L && now() - lastFiredMs < 45000L) {
            log.info "mDash Tablet: schedule skipped — ${scheduleLogName(id, s)} already ran"
            return
        }
    }
    // After the duplicate check, so a second fire for the same slot is not called late.
    // Before the mode check, so a schedule that waited and then skipped still says how long.
    scheduleNoteLateStart(id, s)
    // Mode condition applies to time-based schedules only (not mode triggers)
    if (kind != "mode") {
        def onlyInModes = s?.onlyInModes
        if (onlyInModes instanceof List && onlyInModes) {
            def cur = ""
            try { cur = location.mode?.toString() ?: "" } catch (e) {}
            def ok = false
            for (m in onlyInModes) { if (m?.toString() == cur) { ok = true; break } }
            if (!ok) {
                log.info "mDash Tablet: schedule skipped — ${scheduleLogName(id, s)} (hub mode ${cur ?: '(none)'} not allowed)"
                // The slot is consumed. Catch-up must not run it if the mode changes later.
                s.lastResult = [ok: true, skipped: "mode", ts: now()]
                scheduleAdvanceAfterTrigger(id, s, map, true)
                return
            }
        }
    }
    if (scheduleTakeSkip(s)) {
        log.info "mDash Tablet: schedule skipped this once — ${scheduleLogName(id, s)}"
        s.lastResult = [ok: true, skipped: "once", ts: now()]
        jfnScheduleDone(s, true)
        scheduleAdvanceAfterTrigger(id, s, map, true)
        return
    }
    log.info "mDash Tablet: schedule ran — ${scheduleLogName(id, s)} · ${scheduleSummary(s)} · ${scheduleActionLogSummary(s?.action)}"
    def result = newScheduleActionResult()
    try {
        result = runScheduleAction(s?.action)
    } catch (e) {
        log.warn "mDash Tablet: schedule ${id} action failed: ${e}"
        if (result) result.failed << (e?.message ?: e?.toString() ?: "action failed").toString()
    }
    try {
        s.lastResult = captureScheduleActionResult(result)
        if (result?.missing instanceof List && result.missing) {
            log.warn "mDash Tablet: schedule ${id} missing device(s) — ${result.missing.join(', ')}"
        }
        if (result?.failed instanceof List && result.failed) {
            log.warn "mDash Tablet: schedule ${id} failed device(s) — ${result.failed.join(', ')}"
        }
    } catch (e) {
        log.warn "mDash Tablet: schedule ${id} result save failed: ${e}"
    }
    jfnScheduleDone(s, false)
    // The trigger already fired. Re-arm even when saving the result failed,
    // or a sunrise/sunset job would not be scheduled again.
    scheduleAdvanceAfterTrigger(id, s, map, true)
}

// Skip once was pressed for this run. The mark is used up, also when it belongs to a run that never came.
// Sunrise and sunset move a little from day to day, and a catch-up can be up to ten minutes late.
def scheduleTakeSkip(s) {
    if (s?.skipAt == null || s?.trigger?.kind?.toString() == "mode") return false
    long off = 86400000L
    try { off = Math.abs(now() - (s.skipAt as long)) } catch (e) {}
    s.remove("skipAt")
    return off < 3600000L
}

def scheduleLogName(id, s) {
    def name = s?.name?.toString()?.trim()
    if (name) return "${name} (${id})"
    return (id ?: "?").toString()
}

// Hubitat JSON may unwrap a one-item array to a scalar (devices: 37 instead of [37]).
// A states array, or one state object if the hub unwrapped a one-item list.
def scheduleStateList(raw) {
    if (raw == null) return []
    if (raw instanceof List) return raw.findAll { it instanceof Map }
    if (raw instanceof Map) return [raw]
    return []
}

def schedulePositionValue(v) {
    if (v == null || !v.toString().trim()) return [ok: true, value: null]
    if (!isNumberLike(v)) return [ok: false]
    int n = Math.round(new BigDecimal(v.toString()).doubleValue()) as Integer
    if (n < 1 || n > 100) return [ok: false]
    return [ok: true, value: n]
}

// Speeds a schedule may set. Numeric maps above 10 are dim levels, not fan speeds.
def scheduleFanSpeedChoices(dev) {
    def filtered = []
    for (tok in (fanSpeedTokens(dev) ?: [])) {
        def s = tok?.toString()?.trim()?.toLowerCase()
        if (!s || s == "off" || s == "on" || s == "auto") continue
        filtered << s
    }
    if (filtered) {
        boolean allNumeric = true
        double max = 0d
        for (s in filtered) {
            if (!(s ==~ /^\d+(\.\d+)?$/)) {
                allNumeric = false
                break
            }
            def n = new BigDecimal(s).doubleValue()
            if (n > max) max = n
        }
        if (allNumeric && max > 10d) return ["low", "medium", "high"]
        return filtered
    }
    return ["low", "medium", "high"]
}

def scheduleFanSpeedMatch(dev, speed) {
    def req = speed?.toString()?.trim()
    if (!req) return null
    def key = req.toLowerCase()
    if (key == "off") return null
    def aliases = [med: "medium", hi: "high", lo: "low"]
    def canonical = aliases.containsKey(key) ? aliases[key] : key
    for (choice in scheduleFanSpeedChoices(dev)) {
        if (choice.equalsIgnoreCase(canonical) || choice.equalsIgnoreCase(key)) return choice
    }
    return null
}

// Groovy treats 0 as false and 1 as true. Only a real boolean counts, so a
// missing or numeric value cannot unlock a door.
def scheduleBoolIs(v, boolean expected) {
    if (!(v instanceof Boolean)) return false
    return expected ? (v == true) : (v == false)
}

// Only boolean false unlocks. A closed shade drops position. Fan speed off means off.
// An open shade position outside 1-100 is kept so validation can reject it.
def scheduleNormalizeDeviceStates(String target, raw) {
    def out = []
    for (st in scheduleStateList(raw)) {
        def id = st?.id
        if (id == null || !id.toString().trim()) continue
        if (target == "locks") {
            out << [id: id, locked: !scheduleBoolIs(st?.locked, false)]
        } else if (target == "blinds") {
            def open = scheduleBoolIs(st?.open, true)
            def o = [id: id, open: open]
            if (open && st?.position != null && st.position.toString().trim()) {
                def parsed = schedulePositionValue(st.position)
                if (parsed.ok != true) {
                    o.position = st.position
                } else if (parsed.value != null) {
                    def dev = allWindowShades()?.find { it?.id?.toString() == id.toString() }
                    if (dev == null || shadeSupportsPosition(dev)) o.position = parsed.value
                }
            }
            out << o
        } else if (target == "fans") {
            def on = scheduleBoolIs(st?.on, true)
            def speed = st?.speed?.toString()?.trim()
            if (speed?.equalsIgnoreCase("off")) {
                on = false
                speed = null
            }
            def o = [id: id, on: on]
            if (on && speed) {
                def dev = ceilingFans?.find { it?.id?.toString() == id.toString() }
                def match = dev ? scheduleFanSpeedMatch(dev, speed) : null
                o.speed = match ?: speed
            }
            out << o
        }
    }
    return out
}

def scheduleThermostatIds(raw) {
    def out = []
    def seen = [] as Set
    if (raw instanceof List) {
        for (id in raw) {
            if (id == null) continue
            def s = id.toString().trim()
            if (!s || s == "null") continue
            if (seen.contains(s)) continue
            seen << s
            out << s
        }
    } else if (raw != null) {
        def s = raw.toString().trim()
        if (s && s != "null") out << s
    }
    return out
}

def scheduleActionLogSummary(action) {
    def target = action?.target?.toString()
    switch (target) {
        case "lights":
            def n = (action?.states instanceof List) ? action.states.size() : 0
            return "lights (${n} device(s))"
        case "outlets":
            def n = (action?.states instanceof List) ? action.states.size() : 0
            return "outlets (${n} device(s))"
        case "locks":
        case "blinds":
        case "fans":
            def count = scheduleStateList(action?.states).size()
            return "${target} (${count} device(s))"
        case "thermostats":
            def n = scheduleThermostatIds(action?.devices).size()
            def bits = ["thermostats (${n} device(s))"]
            if (action?.mode) bits << "mode=${action.mode}"
            if (action?.heat != null) bits << "heat=${action.heat}"
            if (action?.cool != null) bits << "cool=${action.cool}"
            if (action?.fanMode) bits << "fan=${action.fanMode}"
            return bits.join(" ")
        case "hubMode":
            return "hub mode → ${action?.mode ?: "?"}"
        default:
            return target ?: "no action"
    }
}

def newScheduleActionResult() {
    return [attempted: 0, succeeded: 0, missing: [], failed: []]
}

def captureScheduleActionResult(result) {
    def missing = []
    def failed = []
    if (result?.missing instanceof List) {
        for (x in result.missing) { if (x != null) missing << x.toString() }
    }
    if (result?.failed instanceof List) {
        for (x in result.failed) { if (x != null) failed << x.toString() }
    }
    int attempted = 0
    int succeeded = 0
    try { attempted = (result?.attempted ?: 0) as Integer } catch (e) {}
    try { succeeded = (result?.succeeded ?: 0) as Integer } catch (e) {}
    def ok = (attempted > 0 && succeeded == attempted && !missing && !failed)
    return [ok: ok, attempted: attempted, succeeded: succeeded, missing: missing, failed: failed, ts: now()]
}

def scheduleActionResultError(lastResult) {
    int missing = 0
    int failed = 0
    int succeeded = 0
    try { missing = (lastResult?.missing instanceof List) ? lastResult.missing.size() : 0 } catch (e) {}
    try { failed = (lastResult?.failed instanceof List) ? lastResult.failed.size() : 0 } catch (e) {}
    try { succeeded = (lastResult?.succeeded ?: 0) as Integer } catch (e) {}
    def bits = []
    if (missing) bits << "${missing} missing"
    if (failed) bits << "${failed} failed"
    if (!succeeded) bits << "no actions succeeded"
    return bits ? bits.join(", ") : "actions did not complete"
}

def runScheduleAction(action) {
    def result = newScheduleActionResult()
    if (!action) return result
    def target = action?.target?.toString()
    switch (target) {
        case "lights":
            return runScheduleLightAction(action, result)
        case "outlets":
            return runScheduleOnOffAction(action, outletSwitches, result)
        case "locks":
            return runScheduleLockAction(action, result)
        case "blinds":
            return runScheduleBlindAction(action, result)
        case "fans":
            return runScheduleFanAction(action, result)
        case "thermostats":
            return runScheduleThermostatAction(action, result)
        case "hubMode":
            def mode = action?.mode?.toString()?.trim()
            result.attempted++
            if (!mode) {
                result.missing << "mode"
                return result
            }
            try {
                long nowMs = now()
                long startedAt = 0L
                int transitions = 0
                try { startedAt = (state.schedulerModeCascadeStartedAt ?: 0) as Long } catch (e) {}
                try { transitions = (state.schedulerModeCascadeTransitions ?: 0) as Integer } catch (e) {}
                if (startedAt <= 0L || nowMs - startedAt > 10000L) {
                    startedAt = nowMs
                    transitions = 0
                }
                transitions++
                state.schedulerModeCascadeStartedAt = startedAt
                state.schedulerModeCascadeTransitions = transitions
                if (transitions > 8) {
                    log.warn "mDash Tablet: hub mode action skipped — more than 8 scheduler transitions in 10 seconds"
                    result.failed << mode
                    return result
                }
                location.setMode(mode)
                logControl("automation", "hub mode → ${mode}")
                result.succeeded++
            } catch (e) {
                log.warn "mDash Tablet: hub mode failed — ${mode}: ${e}"
                result.failed << mode
            }
            return result
        default:
            return result
    }
}

def runScheduleLockAction(action, result) {
    if (result == null) result = newScheduleActionResult()
    for (st in scheduleStateList(action?.states)) {
        def id = st?.id
        if (id == null) continue
        result.attempted++
        def dev = locks?.find { it?.id?.toString() == id.toString() }
        if (!dev) {
            result.missing << id.toString()
            continue
        }
        try {
            def unlock = scheduleBoolIs(st?.locked, false)
            logControl("automation", "${deviceLabel(dev)} ${unlock ? 'unlock' : 'lock'}")
            runLockCmd(dev, unlock ? "unlock" : "lock", null)
            result.succeeded++
        } catch (e) {
            log.warn "mDash Tablet: schedule lock cmd failed for ${id}: ${e}"
            result.failed << id.toString()
        }
    }
    return result
}

def runScheduleBlindAction(action, result) {
    if (result == null) result = newScheduleActionResult()
    for (st in scheduleStateList(action?.states)) {
        def id = st?.id
        if (id == null) continue
        result.attempted++
        def dev = allWindowShades()?.find { it?.id?.toString() == id.toString() }
        if (!dev) {
            result.missing << id.toString()
            continue
        }
        try {
            def open = scheduleBoolIs(st?.open, true)
            if (open && st?.position != null && st.position.toString().trim() && shadeSupportsPosition(dev)) {
                logControl("automation", "${deviceLabel(dev)} setPosition=${st.position}")
                runShadeCmd(dev, "setPosition", st.position)
            } else {
                logControl("automation", "${deviceLabel(dev)} ${open ? 'open' : 'close'}")
                runShadeCmd(dev, open ? "open" : "close", null)
            }
            result.succeeded++
        } catch (e) {
            log.warn "mDash Tablet: schedule blind cmd failed for ${id}: ${e}"
            result.failed << id.toString()
        }
    }
    return result
}

def runScheduleFanAction(action, result) {
    if (result == null) result = newScheduleActionResult()
    for (st in scheduleStateList(action?.states)) {
        def id = st?.id
        if (id == null) continue
        result.attempted++
        def dev = ceilingFans?.find { it?.id?.toString() == id.toString() }
        if (!dev) {
            result.missing << id.toString()
            continue
        }
        try {
            if (!scheduleBoolIs(st?.on, true)) {
                logControl("automation", "${deviceLabel(dev)} off")
                runFanCmd(dev, "off", null)
            } else if (st?.speed?.toString()?.trim()) {
                logControl("automation", "${deviceLabel(dev)} setSpeed=${st.speed}")
                runFanCmd(dev, "setSpeed", st.speed)
            } else {
                logControl("automation", "${deviceLabel(dev)} on")
                runFanCmd(dev, "on", null)
            }
            result.succeeded++
        } catch (e) {
            log.warn "mDash Tablet: schedule fan cmd failed for ${id}: ${e}"
            result.failed << id.toString()
        }
    }
    return result
}

def runScheduleOnOffAction(action, deviceList, result) {
    if (result == null) result = newScheduleActionResult()
    def states = action?.states
    if (!(states instanceof List)) return result
    for (st in states) {
        def id = st?.id
        if (id == null) continue
        result.attempted++
        def dev = deviceList?.find { it.id.toString() == id.toString() }
        if (!dev) {
            result.missing << id.toString()
            continue
        }
        try {
            def cmd = (st?.on == true) ? "on" : "off"
            logControl("automation", "${deviceLabel(dev)} ${cmd}")
            if (st?.on == true) dev.on() else dev.off()
            result.succeeded++
        } catch (e) {
            log.warn "mDash Tablet: schedule on/off cmd failed for ${id}: ${e}"
            result.failed << id.toString()
        }
    }
    return result
}

def runScheduleLightAction(action, result) {
    if (result == null) result = newScheduleActionResult()
    def states = action?.states
    if (!(states instanceof List)) return result
    for (st in states) {
        def id = st?.id
        if (id == null) continue
        result.attempted++
        def dev = lights?.find { it.id.toString() == id.toString() }
        if (!dev) {
            result.missing << id.toString()
            continue
        }
        try {
            def on = (st?.on == true)
            if (on) {
                def detail = "on"
                if (st?.level != null) detail += " level=${st.level}"
                if (st?.ct != null) detail += " ct=${st.ct}"
                logControl("automation", "${deviceLabel(dev)} ${detail}")
                dev.on()
                def lvl = st?.level
                if (lvl != null) {
                    if (!dev.hasCapability("SwitchLevel")) throw new RuntimeException("setLevel is unavailable")
                    int levelValue = Math.max(0, Math.min(100, lvl.toInteger()))
                    dev.setLevel(levelValue)
                }
                def ct = st?.ct
                if (ct != null) {
                    if (!dev.hasCapability("ColorTemperature")) throw new RuntimeException("setColorTemperature is unavailable")
                    int k = Math.max(2000, Math.min(6500, ct.toInteger()))
                    dev.setColorTemperature(k)
                }
            } else {
                logControl("automation", "${deviceLabel(dev)} off")
                dev.off()
            }
            result.succeeded++
        } catch (e) {
            log.warn "mDash Tablet: schedule light cmd failed for ${id}: ${e}"
            result.failed << id.toString()
        }
    }
    return result
}

def runScheduleThermostatAction(action, result) {
    if (result == null) result = newScheduleActionResult()
    def ids = scheduleThermostatIds(action?.devices)
    for (id in ids) {
        if (id == null) continue
        result.attempted++
        def dev = allThermostats().find { it.id.toString() == id.toString() }
        if (!dev) {
            result.missing << id.toString()
            continue
        }
        if (runThermostatSetting(dev, action)) result.succeeded++
        else result.failed << id.toString()
    }
    return result
}

// Which setpoints a thermostat mode uses. No mode means the setting only changes setpoints.
def thermostatSetpointsForMode(mode) {
    def key = mode?.toString()?.toLowerCase()?.replaceAll(/[\s_-]+/, "") ?: ""
    if (!key) return [heat: true, cool: true]
    return [heat: key in ["heat", "emergencyheat", "auto"], cool: key in ["cool", "auto"]]
}

def thermostatSetpointValue(v) {
    if (v == null || v.toString().trim() == "" || !isNumberLike(v)) return null
    return Math.round(new BigDecimal(v.toString()).doubleValue()) as Integer
}

// Keeps only the fields a setting can use: the mode, the setpoints that mode uses, and a fan mode.
def thermostatSettingNormalized(raw) {
    def out = [:]
    def mode = raw?.mode?.toString()?.trim()
    if (mode) out.mode = mode
    def needs = thermostatSetpointsForMode(mode)
    def heat = needs.heat ? thermostatSetpointValue(raw?.heat) : null
    def cool = needs.cool ? thermostatSetpointValue(raw?.cool) : null
    if (heat != null) out.heat = heat
    if (cool != null) out.cool = cool
    def fan = raw?.fanMode?.toString()?.trim()
    if (fan) out.fanMode = fan
    return out
}

def thermostatDialRange(unit) {
    def key = unit?.toString()?.replace("°", "")?.trim()?.toUpperCase()
    if (key == "C") return [min: 10, max: 32]
    if (key == "F") return [min: 50, max: 90]
    return null
}

def thermostatTempUnit(dev) {
    def unit = "F"
    try {
        def st = dev?.currentState("temperature")
        def u = st?.unit?.toString()
        if (u) unit = u
    } catch (e) {}
    return thermostatDialRange(unit) ? unit.replace("°", "").trim().toUpperCase() : "F"
}

def thermostatSettingError(raw, String unit = null) {
    def mode = raw?.mode?.toString()?.trim()
    def needs = thermostatSetpointsForMode(mode)
    def heat = needs.heat ? thermostatSetpointValue(raw?.heat) : null
    def cool = needs.cool ? thermostatSetpointValue(raw?.cool) : null
    if (mode) {
        if (needs.heat && heat == null) return "enter a heat setpoint"
        if (needs.cool && cool == null) return "enter a cool setpoint"
    } else if (heat == null && cool == null && !raw?.fanMode?.toString()?.trim()) {
        return "choose a mode, setpoint, or fan mode"
    }
    if (heat != null && cool != null && heat >= cool) return "heat setpoint must be below cool setpoint"
    def range = thermostatDialRange(unit)
    if (range != null && heat != null && (heat < range.min || heat > range.max)) {
        return "heat setpoint must be between ${range.min} and ${range.max}".toString()
    }
    if (range != null && cool != null && (cool < range.min || cool > range.max)) {
        return "cool setpoint must be between ${range.min} and ${range.max}".toString()
    }
    return null
}

// Sends one setting to one thermostat. Returns false if any requested command failed.
def runThermostatSetting(dev, raw) {
    def setting = thermostatSettingNormalized(raw)
    def id = dev.id
    def mode = setting.mode
    def heat = setting.heat
    def cool = setting.cool
    def fanMode = setting.fanMode
    if (fanMode && !tstatSupportsFanMode(dev)) {
        if (debugLogActive()) log.debug "mDash Tablet: ${deviceLabel(dev)} has no fan mode; skipped fan=${fanMode}"
        fanMode = null
    }
    def bits = []
    if (mode) bits << "mode=${mode}"
    if (heat != null) bits << "heat=${heat}"
    if (cool != null) bits << "cool=${cool}"
    if (fanMode) bits << "fan=${fanMode}"
    if (bits) logControl("automation", "${deviceLabel(dev)} ${bits.join(' ')}")
    boolean deviceFailed = false
    if (mode) {
        try { dev.setThermostatMode(mode) } catch (e) {
            deviceFailed = true
            log.warn "mDash Tablet: schedule tstat mode failed for ${id}: ${e}"
        }
    }
    if (heat != null) {
        try { dev.setHeatingSetpoint(heat) } catch (e) {
            deviceFailed = true
            log.warn "mDash Tablet: schedule tstat heat failed for ${id}: ${e}"
        }
    }
    if (cool != null) {
        try { dev.setCoolingSetpoint(cool) } catch (e) {
            deviceFailed = true
            log.warn "mDash Tablet: schedule tstat cool failed for ${id}: ${e}"
        }
    }
    if (fanMode) {
        try {
            if (setThermostatFanModeCmd(dev, fanMode) != true) {
                deviceFailed = true
                log.warn "mDash Tablet: schedule tstat fan failed for ${id}: no compatible fan command"
            }
        } catch (e) {
            deviceFailed = true
            log.warn "mDash Tablet: schedule tstat fan failed for ${id}: ${e}"
        }
    }
    return !deviceFailed
}

// Clock time today if it already passed and is still inside the one-time catch-up window.
def scheduleRecentClockMs(s, long nowMs) {
    def tr = s?.trigger
    def kind = tr?.kind?.toString()
    if (!(kind in ["daily", "weekly"])) return null
    if (scheduleTriggerWhen(tr) != "clock") return null
    def parts = tr?.time?.toString()?.split(":")
    if (!parts || parts.length < 2) return null
    int hh
    int mm
    try {
        hh = parts[0].trim().toInteger()
        mm = parts[1].trim().toInteger()
    } catch (e) { return null }
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
    def tz = null
    try { tz = location?.timeZone } catch (e) {}
    def cal = Calendar.getInstance()
    if (tz) cal.setTimeZone(tz)
    cal.setTimeInMillis(nowMs)
    if (kind == "weekly" && !scheduleDayMatchesWeekly(tr, cal)) return null
    cal.set(Calendar.HOUR_OF_DAY, hh)
    cal.set(Calendar.MINUTE, mm)
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    long at = cal.getTimeInMillis()
    if (at > nowMs || nowMs - at > scheduleOnceCatchUpMs()) return null
    return at
}

// Sunrise or sunset if it already passed and is still inside the catch-up window.
// Yesterday is included because a positive offset can land after midnight.
def scheduleRecentSunMs(s, long nowMs) {
    def tr = s?.trigger
    def kind = tr?.kind?.toString()
    if (!(kind in ["daily", "weekly"])) return null
    def when = scheduleTriggerWhen(tr)
    if (!(when in ["sunrise", "sunset"])) return null
    def tz = null
    try { tz = location?.timeZone } catch (e) {}
    def cal = Calendar.getInstance()
    if (tz) cal.setTimeZone(tz)
    cal.setTimeInMillis(nowMs)
    cal.set(Calendar.HOUR_OF_DAY, 0)
    cal.set(Calendar.MINUTE, 0)
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    cal.add(Calendar.DATE, -1)
    Long best = null
    def offsetMin = scheduleOffsetMin(tr)
    for (int i = 0; i < 3; i++) {
        if (scheduleDayMatchesWeekly(tr, cal)) {
            def sunMs = scheduleSunMs(when, offsetMin, cal.getTime())
            if (sunMs != null) {
                long at = sunMs as long
                if (at <= nowMs && nowMs - at <= scheduleOnceCatchUpMs()) {
                    if (best == null || at > best) best = at
                }
            }
        }
        cal.add(Calendar.DATE, 1)
    }
    return best
}

def cleanupSchedules() {
    if (!schedulerIsEnabled()) return
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) {
        log.warn "mDash Tablet: schedule cleanup skipped — schedule store unreadable"
        return
    }
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def now = now()
    def changed = false
    def needsArm = false
    def clockCatchUp = []
    for (id in map.keySet().toList()) {
        def s = map[id]
        if (!s) continue
        def kind = s?.trigger?.kind?.toString()
        if (kind == "daily" || kind == "weekly") {
            if (s?.enabled == true) {
                def recent = scheduleRecentClockMs(s, now as long)
                if (recent == null) recent = scheduleRecentSunMs(s, now as long)
                long last = 0L
                try { if (s.lastFired != null) last = s.lastFired as long } catch (e) {}
                if (recent != null && last < (recent as long) && scheduleActiveFromMs(s) < (recent as long)) clockCatchUp << id.toString()
            }
            continue
        }
        if (kind != "once") continue
        def how = onceScheduleDisposition(scheduleOnceToMs(s?.trigger?.at), now as long)
        if (how == "drop" && s?.enabled == true) {
            map.remove(id)
            changed = true
        } else if (how == "catchup" && s?.enabled == true) {
            def nf = null
            try { if (s.nextFire != null) nf = (s.nextFire as Long) } catch (e) {}
            if (nf == null || nf <= now) needsArm = true
        }
    }
    if (changed) saveSchedulesMap(map)
    if (changed || needsArm) rebuildScheduledJobs()
    for (id in clockCatchUp) {
        try { scheduledJobHandler([id: id]) } catch (e) {
            log.warn "mDash Tablet: schedule ${id} catch-up failed: ${e}"
        }
    }
}

// --- endpoints ---

def schedulesGet() {
    if (phoneLinked()) return phoneProxy("/schedules")
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!guardSchedulerEnabled()) return
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return renderSchedulesStoreError(parsed)
    return renderJsonNoStore( withAuthJson(groovy.json.JsonOutput.toJson([ok: true, schedules: schedulesListForClient(parsed.map)])), 200)
}

def schedulesListForClient(mapIn = null) {
    def map = mapIn
    if (map == null) {
        def parsed = parseSchedulesMapResult()
        map = (parsed.ok == true && parsed.map instanceof Map) ? parsed.map : [:]
    }
    def out = []
    def ids = []
    try { ids = map.keySet().sort { a, b -> a.toString() <=> b.toString() } } catch (e) {}
    for (id in ids) {
        def s = map[id]
        if (!s) continue
        out << [
            id: id.toString(),
            name: s?.name?.toString() ?: "",
            enabled: (s?.enabled == true),
            summary: scheduleSummary(s),
            lastFired: s?.lastFired,
            lastFiredHm: s?.lastFired == null ? "" : hubWallHm(s.lastFired),
            lastFiredOn: s?.lastFired == null ? "" : hubWallOn(s.lastFired),
            nextFire: s?.nextFire,
            nextFireHm: s?.nextFire == null ? "" : hubWallHm(s.nextFire),
            nextFireOn: s?.nextFire == null ? "" : hubWallOn(s.nextFire),
            skipAt: s?.skipAt,
            lastResult: (s?.lastResult instanceof Map) ? s.lastResult : null,
            trigger: s?.trigger,
            action: s?.action,
            onlyInModes: (s?.onlyInModes instanceof List) ? s.onlyInModes : [],
            ts: s?.ts
        ]
    }
    return out
}

def schedulesValidateNormalized(s) {
    if (!s) return "invalid schedule"
    def tr = s.trigger ?: [:]
    def kind = tr?.kind?.toString()
    if (!(kind in ["daily", "weekly", "once", "mode"])) return "unsupported trigger type"
    if (kind == "daily" || kind == "weekly") {
        def when = scheduleTriggerWhen(tr)
        if (when == "clock") {
            if (!scheduleCronForTrigger(kind, tr?.time, tr?.days)) return "invalid clock time or days"
        } else {
            def off = scheduleOffsetMin(tr)
            if (off < -720 || off > 720) return "offset must be between -720 and 720 minutes"
        }
        if (kind == "weekly") {
            def days = tr?.days
            if (!(days instanceof List) || !days) return "pick at least one day"
        }
    } else if (kind == "once") {
        def atMs = scheduleOnceToMs(tr?.at)
        if (atMs == null) return "invalid one-time date"
        if (atMs <= now()) return "one-time schedule must be in the future"
    } else if (kind == "mode") {
        if (!tr?.mode?.toString()?.trim()) return "pick a hub mode"
    }
    def ac = s.action ?: [:]
    def target = ac?.target?.toString()
    if (!(target in ["lights", "outlets", "locks", "blinds", "fans", "thermostats", "hubMode"])) return "unsupported action type"
    if (target == "lights" || target == "outlets") {
        if (!(ac?.states instanceof List) || !ac.states) return "select at least one device"
    } else if (target == "locks" || target == "blinds" || target == "fans") {
        if (!scheduleStateList(ac?.states)) return "select at least one device"
        if (target == "blinds") {
            for (st in scheduleStateList(ac?.states)) {
                if (scheduleBoolIs(st?.open, true) && st?.position != null && st.position.toString().trim()) {
                    if (schedulePositionValue(st.position).ok != true) return "position must be between 1 and 100"
                }
            }
        }
        if (target == "fans") {
            for (st in scheduleStateList(ac?.states)) {
                if (!scheduleBoolIs(st?.on, true)) continue
                def speed = st?.speed?.toString()?.trim()
                if (!speed) continue
                def dev = ceilingFans?.find { it?.id?.toString() == st?.id?.toString() }
                if (!dev) continue
                if (!scheduleFanSpeedMatch(dev, speed)) return "fan speed ${speed} is not supported".toString()
            }
        }
    } else if (target == "thermostats") {
        if (!scheduleThermostatIds(ac?.devices)) return "select at least one thermostat"
        def tstatErr = thermostatSettingError(ac)
        if (tstatErr) return tstatErr
        for (id in scheduleThermostatIds(ac?.devices)) {
            def dev = allThermostats().find { it.id.toString() == id.toString() }
            if (!dev) continue
            def rangeErr = thermostatSettingError(ac, thermostatTempUnit(dev))
            if (rangeErr) return rangeErr
        }
    } else if (target == "hubMode") {
        if (!ac?.mode?.toString()?.trim()) return "pick a hub mode"
    }
    return null
}

def schedulesUnknownDeviceError(s) {
    def ac = s?.action ?: [:]
    def target = ac?.target?.toString()
    if (target == "lights" || target == "outlets") {
        def states = ac?.states
        if (!(states instanceof List)) return null
        def deviceList = (target == "lights") ? lights : outletSwitches
        for (st in states) {
            def id = st?.id
            if (id == null) continue
            def dev = deviceList?.find { it.id.toString() == id.toString() }
            if (!dev) return "device ${id} is not available in the ${target} picker"
        }
    } else if (target == "thermostats") {
        def ids = scheduleThermostatIds(ac?.devices)
        for (id in ids) {
            def dev = allThermostats().find { it.id.toString() == id.toString() }
            if (!dev) return "thermostat ${id} is not available in the thermostats picker"
        }
    } else if (target == "locks" || target == "blinds" || target == "fans") {
        def deviceList = (target == "locks") ? locks : ((target == "blinds") ? allWindowShades() : ceilingFans)
        for (st in scheduleStateList(ac?.states)) {
            def id = st?.id
            if (id == null) continue
            def dev = deviceList?.find { it?.id?.toString() == id.toString() }
            if (!dev) return "device ${id} is not available in the ${target} picker"
        }
    }
    return null
}

def schedulesModeCycleError(map) {
    def graph = [:]
    def nodes = [] as Set
    if (!(map instanceof Map)) return null
    for (id in map.keySet()) {
        def s = map[id]
        if (!s || s.enabled != true) continue
        if (s?.trigger?.kind?.toString() != "mode") continue
        if (s?.action?.target?.toString() != "hubMode") continue
        def from = s?.trigger?.mode?.toString()?.trim()
        def to = s?.action?.mode?.toString()?.trim()
        if (!from || !to) continue
        if (from == to) return "mode trigger cannot set the same hub mode"
        if (!graph.containsKey(from)) graph[from] = [] as Set
        graph[from] << to
        nodes << from
        nodes << to
    }
    def visiting = [] as Set
    def seen = [] as Set
    def box = [found: false]
    def visit
    visit = { node ->
        if (box.found) return
        if (visiting.contains(node)) {
            box.found = true
            return
        }
        if (seen.contains(node)) return
        visiting << node
        def nexts = graph[node]
        if (nexts) {
            for (n in nexts) visit(n)
        }
        visiting.remove(node)
        seen << node
    }
    for (n in nodes) {
        visit(n)
        if (box.found) return "mode schedules form a hub-mode loop"
    }
    return null
}

def schedulesNormalizePayload(body) {
    def s = [:]
    def id = body?.id?.toString()?.trim()
    if (id) s.id = id
    s.name = body?.name?.toString()?.trim() ?: ""
    s.enabled = (body?.enabled == true)
    // trigger
    def tr = [:]
    tr.kind = body?.trigger?.kind?.toString()?.trim() ?: "daily"
    if (tr.kind == "daily" || tr.kind == "weekly") {
        tr.when = body?.trigger?.when?.toString()?.trim()?.toLowerCase() ?: "clock"
        if (tr.when != "sunrise" && tr.when != "sunset") tr.when = "clock"
        if (tr.when == "clock") {
            tr.time = body?.trigger?.time?.toString()?.trim() ?: "00:00"
            tr.offsetMin = 0
        } else {
            tr.time = ""
            try {
                tr.offsetMin = Math.max(-720, Math.min(720, (body?.trigger?.offsetMin ?: 0).toInteger()))
            } catch (e) {
                tr.offsetMin = 0
            }
        }
        if (tr.kind == "weekly") {
            def valid = scheduleWeeklyDayNames() as Set
            def days = body?.trigger?.days
            if (days instanceof List) {
                tr.days = days.collect { it?.toString()?.trim()?.toUpperCase() }.findAll { valid.contains(it) }
            } else {
                tr.days = []
            }
        }
    } else if (tr.kind == "once") {
        tr.at = body?.trigger?.at?.toString()?.trim() ?: ""
    } else if (tr.kind == "mode") {
        tr.mode = body?.trigger?.mode?.toString()?.trim() ?: ""
    }
    s.trigger = tr
    // optional mode condition (time-based schedules only)
    if (tr.kind == "mode") {
        s.onlyInModes = []
    } else {
        def modes = body?.onlyInModes
        if (modes instanceof List) {
            s.onlyInModes = modes.collect { it?.toString() }.findAll { it }
        } else {
            s.onlyInModes = []
        }
    }
    // action
    def ac = [:]
    ac.target = body?.action?.target?.toString()?.trim() ?: "lights"
    if (ac.target == "lights" || ac.target == "outlets") {
        def states = body?.action?.states
        if (states instanceof List) {
            ac.states = states.collect {
                def o = [id: it?.id]
                o.on = (it?.on == true)
                if (ac.target == "lights") {
                    if (it?.level != null) o.level = it.level
                    if (it?.ct != null) o.ct = it.ct
                }
                o
            }
        } else {
            ac.states = []
        }
    } else if (ac.target == "locks" || ac.target == "blinds" || ac.target == "fans") {
        ac.states = scheduleNormalizeDeviceStates(ac.target, body?.action?.states)
    } else if (ac.target == "thermostats") {
        ac.devices = scheduleThermostatIds(body?.action?.devices)
        ac.putAll(thermostatSettingNormalized(body?.action))
    } else if (ac.target == "hubMode") {
        ac.mode = body?.action?.mode?.toString()?.trim() ?: ""
    }
    s.action = ac
    def importKey = body?.importKey?.toString()?.trim()
    if (importKey) s.importKey = importKey
    s.ts = now()
    return s
}

def schedulesStageOne(Map map, Map s) {
    def validationError = schedulesValidateNormalized(s)
    if (validationError) return [ok: false, error: validationError]
    def deviceErr = schedulesUnknownDeviceError(s)
    if (deviceErr) return [ok: false, error: deviceErr]
    def id = s.id?.toString()?.trim()
    if (!id) id = scheduleNewId()
    s.id = id
    def existing = map[id]
    if (existing && existing.lastFired != null) s.lastFired = existing.lastFired
    // The editor does not send this. Without it, importing the rule again adds a second copy.
    if (existing?.importKey && !s.importKey) s.importKey = existing.importKey
    if (existing && existing.lastResult instanceof Map) s.lastResult = existing.lastResult
    scheduleStampActive(s, existing)
    // A skipped run stays skipped after a new name or action, but not after a new time.
    if (existing?.skipAt != null && s.enabled == true && existing.trigger == s.trigger) s.skipAt = existing.skipAt
    map[id] = s
    def cycleErr = schedulesModeCycleError(map)
    if (cycleErr) {
        if (existing != null) map[id] = existing
        else map.remove(id)
        return [ok: false, error: cycleErr]
    }
    return [ok: true, id: id.toString()]
}

def schedulesFinishSave(Map map, priorJson, List armedIds) {
    saveSchedulesMap(map)
    def rebuild = rebuildScheduledJobs()
    for (id in (armedIds ?: [])) {
        def reason = null
        try { reason = rebuild?.failures ? rebuild.failures[id.toString()] : null } catch (e) {}
        if (!reason) continue
        if (priorJson != null) state.schedulesJson = priorJson
        else state.remove("schedulesJson")
        rebuildScheduledJobs()
        return [ok: false, error: reason.toString()]
    }
    return [ok: true]
}

def schedulesSave() {
    if (phoneLinked()) return phoneProxy("/schedules/save", true)
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!guardSchedulerEnabled()) return
    def body = parseRequestJson()
    if (body == null) {
        return renderJsonNoStore( '{"ok":false,"error":"missing body"}', 400)
    }
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return renderSchedulesStoreError(parsed)
    def s = schedulesNormalizePayload(body)
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def priorJson = state.schedulesJson
    def staged = schedulesStageOne(map, s)
    if (staged.ok != true) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(staged.error)}}".toString(), 422)
    }
    def armed = (s.enabled == true) ? [staged.id] : []
    def done = schedulesFinishSave(map, priorJson, armed)
    if (done.ok != true) {
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(done.error)},\"schedules\":${groovy.json.JsonOutput.toJson(schedulesListForClient())}}".toString(), 422)
    }
    def out = new StringBuilder()
    out << "{\"ok\":true,\"id\":" << jsonStr(staged.id.toString())
    out << ",\"schedules\":" << groovy.json.JsonOutput.toJson(schedulesListForClient())
    out << "}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

def schedulesRemoveById(String id) {
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return [ok: false, error: parsed.error, schedules: []]
    def map = parsed.map instanceof Map ? parsed.map : [:]
    if (!map.containsKey(id)) return [ok: false, error: "not found", schedules: schedulesListForClient(map)]
    map.remove(id)
    saveSchedulesMap(map)
    rebuildScheduledJobs()
    return [ok: true, id: id, schedules: schedulesListForClient()]
}

def schedulesDelete() {
    if (phoneLinked()) return phoneProxy("/schedules/delete", true)
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!guardSchedulerEnabled()) return
    def body = parseRequestJson()
    def id = body?.id?.toString()?.trim()
    if (!id) {
        return renderJsonNoStore( '{"ok":false,"error":"missing id"}', 400)
    }
    def removed = schedulesRemoveById(id)
    if (removed.ok != true && removed.error != "not found") {
        return renderSchedulesStoreError([error: removed.error])
    }
    def out = new StringBuilder()
    out << "{\"ok\":true,\"id\":" << jsonStr(id.toString())
    out << ",\"schedules\":" << groovy.json.JsonOutput.toJson(removed.schedules ?: schedulesListForClient())
    out << "}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

def schedulesToggle() {
    if (phoneLinked()) return phoneProxy("/schedules/toggle", true)
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!guardSchedulerEnabled()) return
    def body = parseRequestJson()
    def id = body?.id?.toString()?.trim()
    if (!id) {
        return renderJsonNoStore( '{"ok":false,"error":"missing id"}', 400)
    }
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return renderSchedulesStoreError(parsed)
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def s = map[id]
    if (!s) {
        return renderJsonNoStore( '{"ok":false,"error":"not found"}', 404)
    }
    def priorJson = state.schedulesJson
    s.enabled = (s.enabled != true)
    if (s.enabled == true) s.activeFrom = now()
    s.remove("skipAt")
    map[id] = s
    def cycleErr = schedulesModeCycleError(map)
    if (cycleErr) {
        s.enabled = (s.enabled != true)
        map[id] = s
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(cycleErr)}}".toString(), 422)
    }
    saveSchedulesMap(map)
    def rebuild = rebuildScheduledJobs()
    def failReason = null
    try { failReason = rebuild?.failures ? rebuild.failures[id] : null } catch (e) {}
    if (failReason && s.enabled == true) {
        if (priorJson != null) state.schedulesJson = priorJson
        else state.remove("schedulesJson")
        rebuildScheduledJobs()
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(failReason)},\"schedules\":${groovy.json.JsonOutput.toJson(schedulesListForClient())}}".toString(), 422)
    }
    def out = new StringBuilder()
    out << "{\"ok\":true,\"id\":" << jsonStr(id.toString())
    out << ",\"enabled\":" << (s.enabled == true ? "true" : "false")
    out << ",\"schedules\":" << groovy.json.JsonOutput.toJson(schedulesListForClient())
    out << "}"
    return renderJsonNoStore( withAuthJson(out.toString()), 200)
}

// Skips the next run only, or takes that back. body: {id, skip}
def schedulesSkip() {
    if (phoneLinked()) return phoneProxy("/schedules/skip", true)
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!guardSchedulerEnabled()) return
    def body = parseRequestJson()
    def id = body?.id?.toString()?.trim()
    if (!id) return renderJsonNoStore('{"ok":false,"error":"missing id"}', 400)
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return renderSchedulesStoreError(parsed)
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def s = map[id]
    if (!s) return renderJsonNoStore('{"ok":false,"error":"not found"}', 404)
    if (body.skip == true) {
        if (s.enabled != true || s.nextFire == null) return renderJsonNoStore('{"ok":false,"error":"This schedule has no next run to skip"}', 422)
        s.skipAt = s.nextFire
    } else s.remove("skipAt")
    saveSchedulesMap(map)
    return renderJsonNoStore(withAuthJson(groovy.json.JsonOutput.toJson([ok: true, id: id, schedules: schedulesListForClient(map)])), 200)
}

def schedulesTest() {
    if (phoneLinked()) return phoneProxy("/schedules/test", true)
    if (!guardDashboardAccess()) return renderAuthRequired()
    if (!guardSchedulerEnabled()) return
    def body = parseRequestJson()
    def id = body?.id?.toString()?.trim()
    if (!id) {
        return renderJsonNoStore( '{"ok":false,"error":"missing id"}', 400)
    }
    def parsed = parseSchedulesMapResult()
    if (parsed.ok != true) return renderSchedulesStoreError(parsed)
    def map = parsed.map instanceof Map ? parsed.map : [:]
    def s = map[id]
    if (!s) {
        return renderJsonNoStore( '{"ok":false,"error":"not found"}', 404)
    }
    def result = newScheduleActionResult()
    try {
        log.info "mDash Tablet: schedule test — ${scheduleLogName(id, s)} · ${scheduleActionLogSummary(s?.action)}"
        result = runScheduleAction(s?.action)
    } catch (e) {
        log.warn "mDash Tablet: schedule ${id} test failed: ${e}"
        return renderJsonNoStore( "{\"ok\":false,\"error\":${jsonStr(e.message ?: e.toString())}}".toString(), 500)
    }
    def lastResult = captureScheduleActionResult(result)
    def ok = (lastResult?.ok == true)
    def response = [ok: ok, lastResult: lastResult]
    if (!ok) response.error = scheduleActionResultError(lastResult)
    return renderJsonNoStore( withAuthJson(groovy.json.JsonOutput.toJson(response)), 200)
}

// --- cron next-fire helper (7-field Quartz: sec min hour dom mon dow year) ---
// Returns next fire time in ms after `fromMs`, or null if unparseable.
def cronNextFire(String cronExpr, long fromMs) {
    if (cronExpr == null) return null
    def f = cronExpr.toString().split("\\s+")
    if (f.length < 6) return null
    def sec = cronFieldValues(f[0], 0, 59)
    def min = cronFieldValues(f[1], 0, 59)
    def hour = cronFieldValues(f[2], 0, 23)
    def dom = cronFieldValues(f[3], 1, 31)
    def mon = cronFieldValues(f[4], 1, 12)
    def dow = cronFieldValues(f[5], 1, 7)  // Quartz: 1=SUN .. 7=SAT
    if (sec == null || min == null || hour == null || dom == null || mon == null || dow == null) return null
    def tz = location.timeZone
    def cal = new GregorianCalendar()
    if (tz) cal.setTimeZone(tz)
    cal.setTime(new Date(fromMs + 1000))
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    // Truncating seconds can land on the just-elapsed minute — step forward.
    if (cal.getTimeInMillis() <= fromMs) cal.add(Calendar.MINUTE, 1)
    // Cap iterations to ~2 years of minutes
    for (int i = 0; i < 366 * 24 * 60 * 2; i++) {
        int s = cal.get(Calendar.SECOND)
        int mi = cal.get(Calendar.MINUTE)
        int h = cal.get(Calendar.HOUR_OF_DAY)
        int d = cal.get(Calendar.DAY_OF_MONTH)
        int mo = cal.get(Calendar.MONTH) + 1
        int dw = cal.get(Calendar.DAY_OF_WEEK)  // 1=SUN .. 7=SAT
        if (sec.contains(s) && min.contains(mi) && hour.contains(h) && mon.contains(mo) && dom.contains(d) && dow.contains(dw)) {
            return cal.getTimeInMillis()
        }
        cal.add(Calendar.MINUTE, 1)
    }
    return null
}

def cronParseDayOrInt(String tok, Map dayNames) {
    if (dayNames != null) {
        def named = dayNames[tok?.toUpperCase()]
        if (named != null) return named as Integer
    }
    return Integer.parseInt(tok)
}

// Parse a single cron field into a Set of integers. Supports "*", numbers, ranges "a-b",
// steps "a/b" and "*/b", lists "a,b,c", and Quartz day names SUN–SAT when lo/hi is 1–7.
// '?' is treated as '*'.
def cronFieldValues(String field, int lo, int hi) {
    def out = new HashSet()
    if (field == null) return null
    String f = field.trim()
    if (f == "?" || f == "*") {
        for (int v = lo; v <= hi; v++) out.add(v)
        return out
    }
    def dayNames = null
    if (lo == 1 && hi == 7) {
        dayNames = [SUN: 1, MON: 2, TUE: 3, WED: 4, THU: 5, FRI: 6, SAT: 7]
    }
    for (String part : f.split(",")) {
        String p = part.trim()
        if (!p) continue
        int step = 1
        int slash = p.indexOf("/")
        if (slash >= 0) {
            try { step = Integer.parseInt(p.substring(slash + 1).trim()) } catch (e) { return null }
            if (step <= 0) return null
            p = p.substring(0, slash).trim()
        }
        int plo = lo
        int phi = hi
        if (p == "*" || p == "?") {
            // range stays lo..hi
        } else {
            int dash = p.indexOf("-")
            if (dash >= 0) {
                try {
                    plo = cronParseDayOrInt(p.substring(0, dash).trim(), dayNames)
                    phi = cronParseDayOrInt(p.substring(dash + 1).trim(), dayNames)
                } catch (e) { return null }
            } else {
                try {
                    plo = cronParseDayOrInt(p, dayNames)
                    phi = plo
                } catch (e) { return null }
            }
        }
        if (plo < lo) plo = lo
        if (phi > hi) phi = hi
        for (int v = plo; v <= phi; v += step) out.add(v)
    }
    if (out.isEmpty()) return null
    return out
}
