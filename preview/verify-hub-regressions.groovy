// Runs the real app code against small Hubitat stubs, for bugs that left devices in the wrong state.
// Works on Groovy 2.4 (what Hubitat runs) and newer. The stub state is static on purpose: on 2.4,
// setting a property on a script writes to its binding, not to a field of the stub.
// Run from the repo root: groovy preview/verify-hub-regressions.groovy

import org.codehaus.groovy.control.CompilerConfiguration

class RegDevice {
    def id
    String displayName
    Map attrs = [:]
    List calls = []
    boolean hasCapability(String c) { c == "Switch" || attrs.containsKey(c[0].toLowerCase() + c.substring(1)) }
    boolean hasCommand(String c) { true }
    boolean hasAttribute(String a) { attrs.containsKey(a) }
    List events = []
    Map asked = null
    // Newest first, at most max, as on the hub.
    def eventsSince(Date from, Map options) {
        asked = [from: from.time, max: options.max]
        events.findAll { it.date.time >= from.time }.sort { -it.date.time }.take(options.max)
    }
    def events(Map options) { events.findAll { it.name == options.name }.sort { -it.date.time }.take(options.max) }
    def currentState(String a) { attrs.containsKey(a) ? [name: a, value: attrs[a]] : null }
    def setColorTemperature(v) { calls << v }
    def on() { calls << "on"; attrs.switch = "on" }
    def off() { calls << "off"; attrs.switch = "off" }
}

class RegLocation {
    TimeZone timeZone = TimeZone.getTimeZone("America/New_York")
    def latitude = 40.71
    def longitude = -74.0
    String zipCode = "10001"
    String mode = "Home"
    List modes = ["Home", "Shabbat"]
    def setMode(String next) { mode = next }
    def hub = [localIP: "192.168.0.2"]
}

class RegApp {
    def id = 1
    void updateSetting(String name, Map m) { RegHub.settings[name] = m }
    def getRooms() { [[id: 3, name: "Den"]] }
    void removeSetting(String name) { RegHub.settings.remove(name) }
}

// What the hub throws for a 4xx or 5xx answer.
class RegHttpError extends Exception {
    def response
    RegHttpError(response) { super("status " + response.status); this.response = response }
}

class RegHub {
    static long clock = 0L
    static Map state = [:]
    static Map settings = [:]
    static List jobs = []
    static List subs = []
    static Closure web = null
    static List requests = []
    static List asked = []
    static def body = null
    static Map params = [:]
    static Map rendered = null
    static Map sun = null
    static RegLocation location = new RegLocation()
    static Map files = [:]
    static List children = []
    static boolean childCode = true
    static Closure makeChild = null
    static void reset() {
        files = [:]; children = []; childCode = true
        state = [:]; settings = [:]; jobs = []; subs = []; web = null; requests = []; asked = []; body = null; rendered = null; params = [:]
        location = new RegLocation()
    }
}

abstract class RegScript extends Script {
    long now() { RegHub.clock }
    def getState() { RegHub.state }
    def getLocation() { RegHub.location }
    def getRequest() { [JSON: RegHub.body] }
    def getParams() { RegHub.params }
    def getApp() { new RegApp() }
    def getTemperatureScale() { "F" }
    def getLog() { def quiet = { Object... a -> }; [info: quiet, warn: quiet, error: quiet, debug: quiet] }
    def definition(Map m) {}
    def preferences(Closure c) {}
    def mappings(Closure c) {}
    def render(Map m) { RegHub.rendered = m }
    def schedule(Object... a) {}
    def runEvery5Minutes(Object... a) {}
    def runOnce(Object when, Object handler, Object opts = null) { RegHub.jobs << [at: when.time, handler: handler] }
    def runIn(Object... a) { RegHub.jobs << [at: RegHub.clock + (a[0] as long) * 1000L, handler: a[1]] }
    def runInMillis(Object... a) { RegHub.jobs << [at: RegHub.clock + (a[0] as long), handler: a[1], data: a.size() > 2 ? a[2].data : null] }
    def getChildApps() { RegHub.children }
    def addChildApp(String namespace, String name, String label) {
        if (!RegHub.childCode) throw new Exception("app type not found")
        def child = RegHub.children.find { it.name == name } ?: RegHub.makeChild(name)
        RegHub.children << child
        child
    }
    def uploadHubFile(String name, byte[] bytes) { RegHub.files[name] = bytes }
    byte[] downloadHubFile(String name) { RegHub.files[name] }
    def getFullLocalApiServerUrl() { "http://192.168.0.2/apps/api/1" }
    def deleteHubFile(String name) { RegHub.files.remove(name) }
    def pauseExecution(long ms) {}
    def unschedule(Object... a) { RegHub.jobs = a ? RegHub.jobs.findAll { it.handler != a[0] } : [] }
    def subscribe(Object... a) { RegHub.subs << [device: a[0], name: a[1]] }
    def unsubscribe(Object... a) { RegHub.subs = [] }
    def getSunriseAndSunset(Map m) { RegHub.sun ?: [sunrise: null, sunset: null] }
    def reach(String verb, Map m, Closure c) {
        RegHub.requests << [verb: verb] + m
        def answer = RegHub.web(m, verb)
        if (answer.status >= 400) throw new RegHttpError(answer)
        c(answer)
    }
    def httpGet(Map m, Closure c) { reach("GET", m, c) }
    def httpPost(Map m, Closure c) { reach("POST", m, c) }
    def getSettings() { RegHub.settings }
    def asynchttpGet(String handler, Map m, Map data) { RegHub.asked << [handler: handler, data: data] + m }
    def propertyMissing(String name) { RegHub.settings[name] }
}

def tz = TimeZone.getTimeZone("America/New_York")
def ms = { String text -> def f = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm"); f.timeZone = tz; f.parse(text).time }
def load = { String path ->
    RegHub.reset()
    def cc = new CompilerConfiguration()
    cc.scriptBaseClass = RegScript.name
    new GroovyShell(this.class.classLoader, new Binding(), cc).parse(new File(path))
}
// The dashboard app is large and slow to parse, so it is parsed once. Each case gets its own instance.
def mainClass = null
int failed = 0
def check = { boolean ok, String what -> println((ok ? "ok " : "FAIL ") + what); if (!ok) failed++ }
def MAIN = "app/mDashTablet.groovy.template"

// --- Scheduler: only a run missed while the schedule was waiting is caught up ---
def lamp = null
def main = null
def startMain = { String at ->
    if (mainClass == null) mainClass = load(MAIN).class
    RegHub.reset()
    main = mainClass.newInstance()
    main.binding = new Binding()
    lamp = new RegDevice(id: 5, displayName: "Lamp", attrs: [switch: "on"])
    RegHub.settings.lights = [lamp]
    RegHub.clock = ms(at)
}
def reply = { new groovy.json.JsonSlurper().parseText(RegHub.rendered.data.toString()) }
def save = { Map extra ->
    RegHub.body = [name: "Night", enabled: true, trigger: [kind: "daily", time: "08:00"], action: [target: "lights", states: [[id: 5, on: false]]]] + extra
    main.schedulesSave()
    return reply().id
}
def cleanupAt = { String at -> RegHub.clock = ms(at); main.cleanupSchedules() }

startMain("2026-12-24 08:03"); save([:]); cleanupAt("2026-12-24 08:05")
check(lamp.calls == [], "a schedule created after its time waits for the next day")

startMain("2026-12-24 07:00"); def id = save([enabled: false])
RegHub.clock = ms("2026-12-24 08:03"); RegHub.body = [id: id]; main.schedulesToggle(); cleanupAt("2026-12-24 08:05")
check(lamp.calls == [], "a schedule turned on after its time waits for the next day")

startMain("2026-12-24 07:00"); id = save([trigger: [kind: "daily", time: "20:00"]])
RegHub.clock = ms("2026-12-24 08:03"); save([id: id]); cleanupAt("2026-12-24 08:05")
check(lamp.calls == [], "a schedule moved to a time that just passed waits for the next day")

startMain("2026-12-24 07:00"); save([:]); cleanupAt("2026-12-24 08:05")
check(lamp.calls == ["off"], "a run the hub missed is still caught up")

startMain("2026-12-24 07:00"); id = save([:])
RegHub.clock = ms("2026-12-24 08:01"); save([id: id, name: "Renamed"]); cleanupAt("2026-12-24 08:05")
check(lamp.calls == ["off"], "renaming a schedule does not drop a missed run")

startMain("2026-12-24 07:00"); id = save([:])
def stored = main.parseSchedulesMapResult().map; stored[id].remove("activeFrom"); main.saveSchedulesMap(stored); cleanupAt("2026-12-24 08:05")
check(lamp.calls == ["off"], "a schedule saved by an older version is still caught up")

startMain("2026-12-24 07:00"); id = save([enabled: false, trigger: [kind: "once", at: "2026-12-24T08:00"]])
RegHub.clock = ms("2026-12-24 08:03"); RegHub.body = [id: id]; main.schedulesToggle()
check(RegHub.rendered.status == 422 && RegHub.jobs.isEmpty(), "a one-time schedule cannot be turned on after its time")

// --- Dashboard password ---
startMain("2026-12-24 08:00")
RegHub.settings.dashboardPasswordEnabled = true
RegHub.settings.dashboardPassword = "right"
def unlock = { String pw -> RegHub.body = [password: pw]; main.authUnlock(); RegHub.rendered.status }
check(unlock("right") == 200 && reply().session ==~ /ds-[0-9a-f]{8}-[0-9a-f-]{27}/, "a session cannot be guessed from the time")
def session = reply().session
check(main.validateAndRenewDashboardSession(session) != null, "a new session works")
main.saveDashSessionsMap([("ds-1766570000123-1".toString()): RegHub.clock + 100000L, (session): RegHub.clock + 100000L])
check(main.validateAndRenewDashboardSession("ds-1766570000123-1") == null, "a session from an older version asks for the password again")
check(main.validateAndRenewDashboardSession(session) != null, "dropping old sessions keeps the new ones")
check((1..5).collect { unlock("wrong") } == [403] * 5, "five wrong passwords are answered")
check(unlock("right") == 429, "the next try has to wait")
check(main.validateAndRenewDashboardSession(session) != null, "a device that is already unlocked is not affected")
RegHub.clock += 31000L
check(unlock("wrong") == 403 && unlock("wrong") == 429, "another wrong password waits again")
RegHub.clock += 31000L
check(unlock("right") == 200 && unlock("wrong") == 403 && unlock("right") == 200, "the right password clears the count")

// --- Files: a failed read must not be cached ---
startMain("2026-12-24 08:00")
def cached = ["renderCss", "renderCssPost", "renderJs", "renderJsCore", "renderJsPost", "renderJsPost2", "renderJsPost3"].findAll { main."$it"(); !RegHub.rendered.headers["Cache-Control"].contains("no-store") }
check(cached == [], "a missing dashboard file is not cached (${cached})")

// --- Lights: a second command must not strand the first ---
def roomLights = { ids -> ids.collect { new RegDevice(id: it, displayName: "L" + it, attrs: [switch: "on"]) } }
def finish = { 20.times { main.lightCommandNextStep() } }
def bulk = { devices, cmd -> main.enqueueLightCommandJob("bulk", main.buildBulkSteps(cmd, devices), [cmd: cmd], devices.collect { it.id }) }
startMain("2026-12-24 08:00")
def a = roomLights(1..4), b = roomLights(11..12)
RegHub.settings.lights = a + b
bulk(a, "off"); bulk(b, "off"); finish()
check((a + b).every { it.attrs.switch == "off" }, "turning off a second room finishes the first room too")

startMain("2026-12-24 08:00")
a = roomLights(1..4)
RegHub.settings.lights = a
RegHub.settings.lightControlOnOffOptimization = true
bulk(a, "off"); bulk(a, "on"); finish()
check(a.every { it.attrs.switch == "on" }, "the newest command wins for the same lights")

startMain("2026-12-24 08:00")
def warm = new RegDevice(id: 21, displayName: "Warm", attrs: [switch: "off", colorTemperature: "2200"])
RegHub.settings.lights = [warm]
def saved = main.captureLightState(warm) + [s: 1]
main.enqueueLightCommandJob("restore", main.buildRestoreSteps(["21": saved], [21]), [:], [21])
check(warm.calls.contains(2200), "restoring a snapshot keeps the bulb's own color temperature (${warm.calls})")
main.runLightCmd(warm, "setCT", 2200)
check(warm.calls[-1] == 2500, "the slider range still applies to a tap")

// --- Copying the phone dashboard's settings ---
def toJson = { groovy.json.JsonOutput.toJson(it) }
def phoneStatus = [
    appSettings: [
        [name: "lights", type: "capability.switch", multiple: true, deviceIdsForDeviceList: [5, 6], value: "Lamp, Desk"],
        [name: "thermostats", type: "capability.thermostat", multiple: true, deviceIdsForDeviceList: "[9]"],
        [name: "alertsArmSwitch", type: "capability.switch", multiple: false, deviceList: ["12": "Arm"]],
        [name: "locks", type: "capability.lock", multiple: true, deviceIdsForDeviceList: []],
        [name: "pollSec", type: "enum", value: "3"],
        [name: "dashboardPassword", type: "password", value: "secret"],
        [name: "somethingNew", type: "text", value: "x"]
    ],
    appState: [
        [name: "accessToken", value: "phone-token"], [name: "roomOrder", value: "3,1,2"],
        [name: "favoriteSizesJson", value: '{"5":"wide"}'], [name: "schedulesJson", value: '{"a":{}}'], [name: "dashSessionsJson", value: '{"ds-x":1}']
    ]
]
def appsList = [apps: [
    [data: [id: 40, type: "Rule Machine", name: "Rules"], children: [[data: [id: 41, type: "Rule-5.1", name: "One"], children: []]]],
    [data: [id: 77, type: "Modern Dashboard", name: "Home"], children: []]
]]
def phoneAnswers = [:]
def phoneWeb = { Map m, String verb ->
    def uri = m.uri.toString()
    if (uri.endsWith("/hub2/appsList")) return [status: 200, data: toJson(appsList)]
    if (uri.endsWith("/installedapp/statusJson/77")) return [status: 200, data: toJson(phoneStatus)]
    if (uri.contains("/installedapp/statusJson/")) return [status: 200, data: toJson([appSettings: [], appState: []])]
    def path = uri.replace("http://127.0.0.1:8080/apps/api/77", "")
    def answer = phoneAnswers[path](m)
    return [status: answer.status, data: new StringReader(answer.text)]
}
startMain("2026-12-24 08:00")
RegHub.web = phoneWeb
phoneAnswers["/schedules"] = { m -> m.query.dash_session == "s1" ? [status: 200, text: '{"ok":true,"schedules":[],"dashSession":"s1","dashSessionExpiresAt":123}'] : [status: 401, text: '{"ok":false,"error":"auth"}'] }
phoneAnswers["/auth/unlock"] = { m -> new groovy.json.JsonSlurper().parseText(m.body).password == "secret" ? [status: 200, text: '{"ok":true,"session":"s1"}'] : [status: 403, text: '{"ok":false}'] }
RegHub.settings.locks = [new RegDevice(id: 30, displayName: "Old lock")]
check(main.phoneDashboards() == ["77": "Home"], "the phone dashboard is found among the hub's apps")
check(main.phoneIdFromLink("http://192.168.0.2/apps/api/77/dashboard?access_token=x") == "77", "a pasted dashboard link gives the app")
def copy = main.phoneCopyFrom("77")
def got = RegHub.settings
check(copy.ok && copy.failed == [] && copy.linked, "the copy succeeds (${copy})")
check(got.lights == [type: "capability.switch", value: ["5", "6"]] && got.thermostats.value == ["9"], "selected devices are copied")
check(got.alertsArmSwitch.value == "12", "a single device stays single")
check(got.pollSec == [type: "enum", value: "3"] && !got.locks && !got.containsKey("somethingNew"), "only known, filled-in settings are copied")
check(RegHub.state.roomOrder == "3,1,2" && RegHub.state.favoriteSizesJson == '{"5":"wide"}', "room order and favorites are copied")
check(!RegHub.state.schedulesJson && !RegHub.state.dashSessionsJson && !RegHub.state.accessToken, "schedules, sessions and the access token are not copied over")
check(main.phoneCopyFrom("40").ok == false, "another kind of app is refused")

def phoneSetting = { String name -> phoneStatus.appSettings.find { it.name == name } }
phoneSetting("dashboardPassword").value = "*****"
RegHub.settings.dashboardPassword = "mine"
copy = main.phoneCopyFrom("77")
check(copy.ok && copy.failed == ["dashboardPassword"] && RegHub.settings.dashboardPassword == "mine", "a hidden password does not become the tablet's password")
phoneSetting("dashboardPassword").value = "secret"
def ids = phoneStatus.appSettings.collect { it.deviceIdsForDeviceList }
def lists = phoneStatus.appSettings.collect { it.deviceList }
phoneStatus.appSettings.each { it.deviceIdsForDeviceList = null; it.deviceList = null }
RegHub.settings.lights = "kept"
check(main.phoneCopyFrom("77").ok == false && RegHub.settings.lights == "kept", "a page without devices changes nothing")
phoneStatus.appSettings.eachWithIndex { it, i -> it.deviceIdsForDeviceList = ids[i]; it.deviceList = lists[i] }

// --- Schedules shared with the phone dashboard ---
RegHub.settings.dashboardPassword = "the tablet's own"
RegHub.state.remove("phoneLink")
check(main.phoneShare("77").with { it.ok && it.count == 0 } && main.phoneLinked(), "schedules can be shared without copying")
RegHub.requests = []
main.schedulesGet()
check(RegHub.rendered.status == 200 && reply() == [ok: true, schedules: []], "schedules come from the phone dashboard, unlocked with the copied password (${RegHub.rendered.data})")
phoneAnswers["/schedules/save"] = { m -> [status: 422, text: '{"ok":false,"error":"That time has passed"}'] }
RegHub.body = [name: "Late", dash_session: "mine"]
main.schedulesSave()
check(RegHub.rendered.status == 422 && reply().error == "That time has passed", "a refused save keeps the phone dashboard's message")
check(!RegHub.requests[-1].body.contains("dash_session") && !main.parseSchedulesMapResult().map, "a shared schedule is not saved here as well")
phoneAnswers["/schedules/save"] = { m -> [status: 422, text: '{"ok":false,"error":"device 5 is not available in the lights picker"}'] }
RegHub.settings.lights = [new RegDevice(id: 5, displayName: "Lamp")]
main.schedulesSave()
check(reply().error.startsWith("Lamp is not selected in the phone dashboard"), "a device only the tablet has is named (${reply().error})")
RegHub.state.phoneSession = null
def tries = 0
def newPassword = "changed"
phoneAnswers["/auth/unlock"] = { m -> tries++; new groovy.json.JsonSlurper().parseText(m.body).password == newPassword ? [status: 200, text: '{"ok":true,"session":"s1"}'] : [status: 403, text: '{"ok":false}'] }
12.times { RegHub.clock += 5000L; main.schedulesGet() }
check(RegHub.rendered.status == 409 && tries == 1, "a refused password is explained and not tried again (${tries})")
phoneSetting("dashboardPassword").value = "changed"
RegHub.clock += 600000L
main.schedulesGet()
check(RegHub.rendered.status == 200 && tries == 2, "a password changed on the phone dashboard is picked up")
phoneAnswers["/schedules"] = { m -> [status: 500, text: "<html>"] }
main.schedulesGet()
check(RegHub.rendered.status == 502 && reply().error.contains("did not answer"), "a phone dashboard that does not answer is explained")
check(main.phoneShare("77").ok == false && main.phoneLinked(), "a check that fails keeps the sharing")
phoneAnswers["/schedules"] = { m -> [status: 403, text: '{"ok":false,"error":"scheduler disabled"}'] }
main.schedulesGet()
check(reply().error.contains("turned off in the phone dashboard"), "a scheduler turned off on the phone dashboard is explained")
phoneAnswers["/schedules"] = { m -> [status: 200, text: '{"ok":true,"schedules":[]}'] }
def sent = []
phoneAnswers["/schedules/save"] = { m -> sent << new groovy.json.JsonSlurper().parseText(m.body); sent[-1].name == "Bad" ? [status: 422, text: '{"ok":false,"error":"no"}'] : [status: 200, text: '{"ok":true,"id":"p1"}'] }
def plan = { String name -> [name: name, enabled: true, trigger: [kind: "daily", when: "clock", time: "21:00"], action: [target: "lights", states: [[id: 5, on: false]]]] }
main.saveSchedulesMap([a: plan("Good"), b: plan("Bad")])
RegHub.jobs = []
main.initializeScheduler()
check(RegHub.jobs == [], "the tablet's own schedules do not run while sharing")
main.phoneMoveSchedulesFromUi()
check(sent.size() == 2 && !sent[0].containsKey("id") && main.parseSchedulesMapResult().map.keySet() == ["b"] as Set, "its own schedules can move to the phone dashboard, and a refused one stays")
main.phoneUnlinkFromUi()
main.schedulesGet()
check(RegHub.rendered.status == 200 && reply().schedules.size() == 1, "after unlinking, schedules are kept here")
check(main.phoneCopyFrom("77").ok && !main.phoneLinked(), "copying again does not turn sharing back on")
check(main.phoneShare("77").ok && main.phoneLinked(), "the button does")

// --- Tabs of the side menu ---
RegHub.reset()
check(main.hiddenTabs() == [], "every tab shows until it is turned off")
RegHub.settings.lightsTabEnabled = false
RegHub.settings.thermostatsPopupEnabled = false
RegHub.settings.locksTabEnabled = false
RegHub.settings.fansTabEnabled = true
check(main.hiddenTabs() == ["lights", "thermostats", "locks"], "only tabs that are turned off are hidden: " + main.hiddenTabs())
RegHub.settings.defaultTab = "lightsTab"
check(main.normalizedDefaultTab() == "lightsTab", "Lights can open beside Rooms")
main.saveNavOrderFromList(["rooms", "fans", "favorites", "lights", "nonsense"])
check(RegHub.state.navOrder == "rooms,fans,favorites,lights", "the menu order keeps Rooms and Fans")

// --- Room cards ---
RegHub.reset()
main.metaClass.validRoomIdSet = { -> new HashSet(["-1", "3", "7"]) }
def cardsBack = { new groovy.json.JsonSlurper().parseText("{" + main.roomCardsJsonFragment().substring(1) + "}").roomCards }
check(cardsBack() == [:], "no room is arranged at first")
RegHub.state.roomCardsJson = '{"99":["l1:1x1"],"7":["f8:2x2"]}'
RegHub.body = [room: 3, cards: ["l12:1x2", "t4:4x3", "l12:2x2", "t5:9x9", "x\"y", null]]
main.saveRoomCards()
check(RegHub.rendered.status == 200 && cardsBack() == ["7": ["f8:2x2"], "3": ["l12:1x2", "t4:4x3"]], "a room's cards are saved, without doubles, nonsense or deleted rooms: " + cardsBack())
RegHub.body = [room: "7", cards: []]
main.saveRoomCards()
check(cardsBack() == ["3": ["l12:1x2", "t4:4x3"]], "an empty list brings back the usual page")
RegHub.body = [room: 5, cards: ["l1:1x1"]]
main.saveRoomCards()
check(RegHub.rendered.status == 400 && cardsBack().size() == 1, "an unknown room is refused")

// --- Screensaver ---
startMain("2026-12-24 08:00")
def album = "https://photos.app.goo.gl/abc123"
RegHub.body = [saver: [on: true, after: 5, widgets: [[type: "clock", x: 1, y: 1, w: 9, h: 5]], photos: [album: album]]]
main.saveSaver()
check(RegHub.rendered.status == 200, "a design is saved")
def fragment = new groovy.json.JsonSlurper().parseText("{" + main.saverJsonFragment().substring(1) + "}")
check(fragment.saver == RegHub.body.saver && fragment.lat == 40.71 && fragment.tempScale == "F", "the design comes back with the dashboard's data")
def photo = { String c -> "https://lh3.googleusercontent.com/pw/" + c * 60 }
def page = "<html>AF_init([\"${photo('A')}\",4032,3024,null],[\"${photo('A')}\",4032,3024],[\"${photo('B')}\", 800, 600] \"https://lh3.googleusercontent.com/a/face\"".toString()
RegHub.web = { m, verb -> [status: 200, data: new StringReader(page)] }
RegHub.params = [url: album]
main.saverPhotosGet()
check(reply().photos == [photo("A"), photo("B")], "each album photo is listed once")
main.saverPhotosGet()
check(RegHub.requests.size() == 1, "the album is not read again within six hours")
RegHub.clock += 7 * 3600000L
RegHub.web = { m, verb -> [status: 500, data: null] }
main.saverPhotosGet()
check(RegHub.rendered.status == 200 && reply().photos.size() == 2, "the last photos stay when Google does not answer")
RegHub.params = [url: "https://photos.app.goo.gl/other1"]
main.saverPhotosGet()
check(RegHub.rendered.status == 502, "an album that cannot be read does not show another album's photos")
RegHub.params = [url: "http://192.168.0.5/private"]
main.saverPhotosGet()
check(RegHub.rendered.status == 404, "only a Google Photos link is fetched")
RegHub.params = [:]
RegHub.body = [saver: [on: true, screens: [[id: "s1", name: "Night", when: [time: "night"], widgets: []]]]]
main.saveSaver()
check(RegHub.rendered.status == 200 && new groovy.json.JsonSlurper().parseText("{" + main.saverJsonFragment().substring(1) + "}").saver == RegHub.body.saver, "a design with screens is saved")
RegHub.body = [saver: [on: true]]
main.saveSaver()
check(RegHub.rendered.status == 400, "a design without screens or widgets is refused")
RegHub.body = [saver: [screens: [], widgets: [], photos: [links: ["x" * 40000]]]]
main.saveSaver()
check(RegHub.rendered.status == 413, "an oversized design is refused")

// --- Google Calendar ---
startMain("2026-12-24 08:00")
def SECRET = "https://calendar.google.com/calendar/ical/dana%40example.com/private-0123abcd/basic.ics"
def vevent = { String lines -> "BEGIN:VEVENT\r\n" + lines.stripIndent().trim().replace("\n", "\r\n") + "\r\nEND:VEVENT\r\n" }
def ics = { String... events -> "BEGIN:VCALENDAR\r\nX-WR-CALNAME:dana@example.com\r\nBEGIN:VTIMEZONE\r\nBEGIN:STANDARD\r\nDTSTART:19701101T020000\r\nRRULE:FREQ=YEARLY\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n" + events.join("") + "END:VCALENDAR\r\n" }
def feed = ics(
    vevent("""
        DTSTART;TZID=America/New_York:20261228T090000
        DTEND;TZID=America/New_York:20261228T100000
        UID:one
        SUMMARY:Dentist\\, with a very long
          name
        LOCATION:5 Main St\\nFloor 2
        BEGIN:VALARM
        DESCRIPTION:Not the title
        SUMMARY:Nor this
        END:VALARM"""),
    vevent("DTSTART:20190101T090000Z\nDTEND:20190101T100000Z\nUID:old\nSUMMARY:Long ago"),
    vevent("DTSTART:20190101T090000Z\nDTEND:20190101T100000Z\nRRULE:FREQ=WEEKLY;UNTIL=20190601T000000Z\nUID:ended\nSUMMARY:Ended series"),
    vevent("DTSTART;TZID=Europe/London:20190103T090000\nDTEND;TZID=Europe/London:20190103T100000\nRRULE:FREQ=WEEKLY\nEXDATE;TZID=Europe/London:20261231T090000\nUID:weekly\nSUMMARY:Class"),
    vevent("DTSTART;TZID=Europe/London:20270107T110000\nDTEND;TZID=Europe/London:20270107T120000\nRECURRENCE-ID;TZID=Europe/London:20270107T090000\nUID:weekly\nSUMMARY:Class\\; later"),
    vevent("DTSTART:20270114T090000Z\nRECURRENCE-ID:20270114T090000Z\nUID:weekly\nSTATUS:CANCELLED\nSUMMARY:Class"),
    vevent("DTSTART;TZID=Europe/London:20270121T090000\nDTEND;TZID=Europe/London:20270121T100000\nRECURRENCE-ID;TZID=Europe/London:20270121T090000\nATTENDEE;PARTSTAT=DECLINED;CN=Dana:mailto:dana@example.com\nUID:weekly\nSUMMARY:Class"),
    vevent("DTSTART;VALUE=DATE:20270101\nDTEND;VALUE=DATE:20270102\nUID:day\nSUMMARY:שנה"),
    vevent("DTSTART:20270105T090000Z\nDTEND:20270105T100000Z\nATTENDEE;PARTSTAT=DECLINED;CN=Dana:mailto:dana@example.com\nUID:no\nSUMMARY:Declined"),
    vevent("DTSTART:20270105T090000Z\nDTEND:20270105T100000Z\nATTENDEE;PARTSTAT=DECLINED;CN=Sam:mailto:sam@example.com\nUID:yes\nSUMMARY:Sam declined"),
)
def paste = { String text -> RegHub.settings.calendarLinkInput = text; main.calendarAddFromUi() }
RegHub.web = { m, verb -> [status: 200, data: new StringReader(feed)] }
paste("https://calendar.google.com/calendar/embed?src=dana%40example.com")
check(!RegHub.requests && RegHub.state.calendarError.contains("Secret address"), "a link to the calendar's page is not taken for its address")
paste("http://192.168.0.5/calendar/ical/x/public/basic.ics")
check(!RegHub.requests && RegHub.state.calendarError.contains("not a Google"), "only Google Calendar is asked")
paste(" " + SECRET.replace("https:", "webcal:") + "\n")
check(RegHub.state.calendars.size() == 1 && !RegHub.state.calendarError && !RegHub.settings.calendarLinkInput, "pasting the secret address connects the calendar")
paste(SECRET)
check(RegHub.state.calendars.size() == 1 && !RegHub.state.calendarError, "pasting it again changes nothing")
RegHub.params = [:]
main.calendarGet()
def feedData = reply()
def titles = feedData.events.c1.collect { it.t }
check(!RegHub.rendered.data.contains("private-"), "the secret address is not sent to tablets")
check(feedData.calendars[0].name == "dana" && feedData.from == 20250101 && feedData.to == 20271231 && feedData.tz == "America/New_York", "the calendar's name is sent without the rest of the email address")
check(titles == ["Dentist, with a very long name", "Class", "Class; later", null, null, "שנה", "Sam declined"], "old, ended and declined events stay out: " + titles)
check(feedData.events.c1[0] == [s: "20261228T090000", z: "America/New_York", e: "20261228T100000", t: titles[0], l: "5 Main St Floor 2"], "an event is sent whole, without its alarm: " + feedData.events.c1[0])
check(feedData.events.c1[1].r == "FREQ=WEEKLY" && feedData.events.c1[1].x == ["20261231T090000"] && feedData.events.c1[1].u == feedData.events.c1[2].u && feedData.events.c1[2].i == "20270107T090000", "a changed time belongs to its series")
check(feedData.events.c1[3] == [u: feedData.events.c1[1].u, i: "20270114T090000Z", k: 1], "so does a cancelled one: " + feedData.events.c1[3])
check(feedData.events.c1[4] == [u: feedData.events.c1[1].u, i: "20270121T090000", z: "Europe/London", k: 1], "and a declined one, with the time zone its time is in: " + feedData.events.c1[4])
RegHub.params = [rev: feedData.rev]
main.calendarGet()
check(reply().same == true && !reply().events && !RegHub.asked, "nothing is sent or asked again when nothing changed")
RegHub.settings.calendarName_c1 = "Family"
main.calendarGet()
check(reply().calendars[0].name == "Family", "a calendar can be renamed")
RegHub.clock += 16 * 60000L
main.calendarGet()
check(RegHub.asked.size() == 1 && RegHub.asked[0].uri == SECRET && reply().wait == true, "after 15 minutes Google is asked again, in the background")
main.calendarGet()
check(RegHub.asked.size() == 1, "and only once while it has not answered")
main.calendarArrived([status: 404], [id: "c1"])
RegHub.params = [:]
main.calendarGet()
check(reply().events.c1.size() == 7 && reply().calendars[0].error.contains("reset"), "events stay when the address stops working, with the reason")
RegHub.clock += 16 * 60000L
main.calendarGet()
main.calendarArrived([status: 200, data: ics((1..3000).collect { vevent("DTSTART;VALUE=DATE:20270101\nUID:n${it}\nSUMMARY:Event number ${it} with a title of ordinary length") } as String[])], [id: "c1"])
int part = 0, parts = 0, total = 0, widest = 0
while (parts < 20) {
    RegHub.params = part ? [part: part.toString()] : [:]
    main.calendarGet()
    widest = Math.max(widest, RegHub.rendered.data.toString().getBytes("UTF-8").length)
    parts++
    total += reply().events.c1.size()
    if (!reply().next) break
    part = reply().next
}
check(total == 3000 && parts > 1 && widest < 100000 && !reply().calendars[0].error, "a large calendar is sent in parts that fit the Cloud link: ${total} in ${parts}, up to ${widest}")
main.calendarRemoveFromUi("c1")
RegHub.params = [:]
main.calendarGet()
check(!RegHub.state.calendars && reply().calendars == [] && reply().events == [:], "a calendar can be removed")

// --- What a device did today: read for one device, in one bounded read ---
def event = { String at, String name, value, String text = null -> [date: new Date(ms(at)), name: name, value: value, descriptionText: text] }
def historyOf = { Map q -> RegHub.params = q; RegHub.rendered = null; main.historyGet(); reply() }
startMain("2026-12-27 16:00")
def front = new RegDevice(id: 7, displayName: "Front Door", attrs: [lock: "locked"])
def hall = new RegDevice(id: 8, displayName: "Hall", attrs: [thermostatOperatingState: "idle"])
RegHub.settings.locks = [front]
RegHub.settings.thermostats = [hall]
front.events = [event("2026-12-25 09:00", "lock", "unlocked"), event("2026-12-26 22:00", "lock", "locked", 'Front "Door" was locked'), event("2026-12-27 08:00", "battery", 90),
    event("2026-12-27 08:05", "lock", "unlocked", "Front Door was unlocked by Dana")]
def was = historyOf(kind: "lock", id: "7")
check(was.containsKey("rise") && was.rise == null && was.set == null, "a hub without a location sends no sunrise")
RegHub.sun = [sunrise: new Date(ms("2026-12-27 07:20")), sunset: new Date(ms("2026-12-27 16:35"))]
was = historyOf(kind: "lock", id: "7")
check(was.rise == ms("2026-12-27 07:20") && was.set == ms("2026-12-27 16:35"), "the day's sunrise and sunset go with it")
check(was.yesterday == ms("2026-12-26 00:00") && was.today == ms("2026-12-27 00:00") && was.tomorrow == ms("2026-12-28 00:00") && was.from == was.yesterday, "the days start at midnight on the hub")
check(was.events == [[ms("2026-12-26 22:00"), "lock", "locked", 'Front "Door" was locked'], [ms("2026-12-27 08:05"), "lock", "unlocked", "was unlocked by Dana"]] && was.current == "locked", "a lock sends its changes since yesterday, oldest first: " + was.events)
check(was.before == "unlocked", "with the state it was in before them")
def side = new RegDevice(id: 9, displayName: "Door by Garage", attrs: [lock: "unlocked"])
side.events = [event("2026-12-27 08:05", "lock", "unlocked", "Door by Garage was unlocked [physical]")]
RegHub.settings.locks = [front, side]
was = historyOf(kind: "lock", id: "9")
check(was.containsKey("before") && was.before == null, "or nothing when the hub has no older event")
check(was.events[0][3] == "was unlocked [physical]", "the name of a lock is not taken for a person")
was = historyOf(kind: "lock", id: "7")
check(front.asked == [from: was.yesterday, max: 200] && !front.calls, "one bounded read, and no command")
hall.events = (0..<600).collect { event("2026-12-27 ${String.format('%02d:%02d', it.intdiv(60), it % 60)}", "temperature", 68 + it % 3) } + [event("2026-12-27 09:30", "thermostatOperatingState", "heating")]
was = historyOf(kind: "tstat", id: "8")
check(hall.asked.max == 500 && was.from > was.today && was.temps[0][0] == was.from, "a device that reports all the time is cut short, and says from when")
check(was.temps.size() < 110 && was.temps[-1][0] == ms("2026-12-27 09:59") && was.events.size() == 1, "its readings are thinned out, up to the last one: " + was.temps.size())
historyOf(kind: "tstat", id: "7")
check(RegHub.rendered.status == 404, "only a device chosen as that kind has a history")
historyOf(kind: "light", id: "5")
check(RegHub.rendered.status == 404, "and only these kinds")
RegHub.clock = ms("2027-03-14 12:00")
was = historyOf(kind: "lock", id: "7")
check(was.tomorrow - was.today == 23 * 3600000L && was.events == [], "the day the clocks change has its real length")
RegHub.settings.dashboardPasswordEnabled = true
RegHub.settings.dashboardPassword = "secret"
historyOf(kind: "lock", id: "7")
check(!reply().events && RegHub.rendered.status != 200, "with a dashboard password, nothing is given without it")

// --- Announcements: a recording arrives in pieces, plays on every chosen speaker at once, and is removed ---
class RegSpeaker extends RegDevice {
    String typeName
    List commands = ["playTrack", "playTrackAndRestore", "setVolume", "stop"]
    boolean broken = false
    long busy = 0L
    boolean hasCommand(String c) { c in commands }
    def currentValue(String a, boolean skipCache = false) { attrs[a] }
    def setVolume(v) { calls << "volume " + v; attrs.volume = v }
    def playTrack(url) { if (broken) throw new Exception("no answer"); calls << "play " + url; RegHub.clock += busy }
    def playTrackAndRestore(url, v = null) { calls << "restore " + url + " " + v }
    def stop() { calls << "stop" }
}
startMain("2026-12-28 09:00")
def speakersClass = null
RegHub.makeChild = { String name ->
    if (speakersClass == null) speakersClass = load("app/mDashTabletSpeakers.groovy.template").class
    def child = speakersClass.newInstance()
    [name: name, play: child.&play, progress: child.&progress, halt: child.&halt, self: child]
}
// load() clears the stubs, so the class is made before the case is set up.
RegHub.makeChild("x")
startMain("2026-12-28 09:00")
def speakerJobs = { long upTo = 0L ->
    // Every job that is due, in the app of its own. Those of the dashboard app stay on the list.
    int ran = 0
    while (true) {
        def due = RegHub.jobs.findAll { it.data?.id != null && it.at <= RegHub.clock + upTo }.sort { it.at }
        if (!due) return ran
        RegHub.jobs.remove(due[0])
        if (due[0].at > RegHub.clock) { upTo -= due[0].at - RegHub.clock; RegHub.clock = due[0].at }
        RegHub.children[0].self."${due[0].handler}"(due[0].data)
        ran++
    }
}
def cast = new RegSpeaker(id: 21, displayName: "Kitchen Display", typeName: "Chromecast Audio", attrs: [volume: 20, healthStatus: "online"])
def pod = new RegSpeaker(id: 22, displayName: "Bedroom HomePod", typeName: "AirPlay Compatible Player", attrs: [volume: 30], busy: 9000L)
def sonos = new RegSpeaker(id: 23, displayName: "Den", typeName: "Sonos Player", attrs: [volume: 25])
def echo = new RegSpeaker(id: 24, displayName: "Echo", typeName: "Echo Speaks Device")
def onlySpeaks = new RegSpeaker(id: 25, displayName: "Tone", typeName: "Siren", commands: ["speak"])
def get = { String action, Map q = [:] -> RegHub.params = q; RegHub.body = null; RegHub.rendered = null; main."${action}"(); reply() }
def post = { String action, Map body -> RegHub.params = [:]; RegHub.body = body; RegHub.rendered = null; main."${action}"(); reply() }
check(main.reconcileFavoritesLayout([5], [], [], false, [], []) == ["d:5"] && !main.announceOn(), "without a speaker there is no announcement card")
RegHub.settings.announceSpeakers = [cast, pod, echo, onlySpeaks]
RegHub.settings.announcePlayers = [sonos, cast]
check(main.reconcileFavoritesLayout([5], [], ["d:5"], false, [], []) == ["a:announce", "d:5"], "it starts at the top of Favorites")
check(main.reconcileFavoritesLayout([5], [], ["d:5", "a:announce"], false, [], []) == ["d:5", "a:announce"], "and stays where it was moved to")
RegHub.state.favorites = "5"
def withCalendar = post("saveFavoritesLayout", [layout: ["d:5", "a:calendar"], announceHidden: true, widgetSizes: ["a:calendar": "tall"]])
check(withCalendar.favoritesLayout == ["d:5", "a:calendar"] && withCalendar.widgetSizes == ["a:calendar": "tall"], "it can be removed, and a calendar added with its size")
check(main.reconcileFavoritesLayout([5], [], ["a:announce", "d:5"], false, [], []) == ["d:5"], "a tablet that still has it does not bring it back")
check(post("saveFavoritesLayout", [layout: ["d:5", "a:calendar"]]).with { favoritesLayout == ["d:5", "a:calendar"] && widgetSizes == ["a:calendar": "tall"] }, "saving the order changes neither")
check(main.replaceDeviceSlotsInLayout([5]) == ["d:5", "a:calendar"], "nor does a new favorite")
check(post("saveFavoritesLayout", [layout: ["d:5", "a:calendar", "a:announce"], announceHidden: false, widgetSizes: ["a:calendar": "huge"]]).with { favoritesLayout == ["d:5", "a:calendar", "a:announce"] && widgetSizes == ["a:calendar": "full"] }, "it can be added again")
def list = get("announceGet")
check(list.ready && list.lead == 1 && list.speakers*.name == ["Kitchen Display", "Bedroom HomePod", "Den"] && list.speakers*.kind == ["Chromecast", "AirPlay", "Sonos"], "only speakers that can play a file are listed, once")
cast.attrs.healthStatus = "offline"
check(get("announceGet").speakers[0].offline == true, "a speaker the hub cannot reach says so")
byte[] song = new byte[32000]
song[0] = (byte) 0xFF; song[1] = (byte) 0xF3; song[31999] = (byte) 0x9C
String song64 = song.encodeBase64().toString()
def up = "0123456789abcdef"
def pieces = [song64.substring(0, 20000), song64.substring(20000)]
RegHub.web = { m, verb -> [status: 200] }
post("announcePart", [id: up, part: 1, of: 2, data: pieces[1]])
check(RegHub.rendered.status == 200 && RegHub.rendered.headers["Access-Control-Allow-Origin"] == "https://cloud.hubitat.com", "a piece can come from the page of the cloud link")
post("announcePlay", [id: up, speakers: ["21"], volume: 55])
check(RegHub.rendered.status == 409 && !RegHub.files, "nothing plays while a piece is missing")
post("announcePart", [id: up, part: 0, of: 2, data: pieces[0]])
post("announcePart", [id: up, part: 0, of: 2, data: pieces[0]])
check(reply().got == 2, "a piece that arrives twice counts once")
for (bad in [[id: "../x", part: 0, of: 1, data: "aaaa"], [id: up + "00", part: 0, of: 99, data: "aaaa"], [id: up + "00", part: 0, of: 1, data: "<x>"], [id: up + "00", part: 3, of: 1, data: "aaaa"]]) {
    post("announcePart", bad)
    check(RegHub.rendered.status == 400, "refused: " + bad.toString().take(60))
}
long began = RegHub.clock
def played = post("announcePlay", [id: up, speakers: ["21", "22", "23", "99"], volume: 55])
def name = RegHub.files.keySet()[0]
check(played.ok && played.ms == 8000 && RegHub.files.size() == 1 && Arrays.equals(RegHub.files[name] as byte[], song), "the recording is saved exactly as it was sent")
check(name ==~ /mdt-announce-[0-9a-f-]+\.mp3/ && !cast.calls, "the answer comes before any speaker is used")
def plays = RegHub.jobs.findAll { it.handler == "playOn" }
check(plays*.data*.id.toSet() == ["21", "22", "23"].toSet() && plays*.at.toSet().size() == 1, "every speaker has its own job, all at the same moment")
speakerJobs(1L)
def url = "http://192.168.0.2/local/" + name
check(cast.calls == ["volume 55", "play " + url] && pod.calls == ["volume 55", "play " + url], "the volume is set and the recording plays")
check(sonos.calls == ["restore " + url + " 55"], "Sonos goes back to its music and volume by itself")
RegHub.clock = began + 2000
def now1 = get("announceStatus", [job: played.job])
check(now1.speakers["21"].state == "playing" && now1.speakers["21"].left > 4000, "the tablet is told that it plays")
speakerJobs(60000L)
check(cast.attrs.volume == 20 && pod.attrs.volume == 30 && cast.calls.size() == 3, "afterwards the volume goes back")
check(get("announceStatus", [job: played.job]).speakers["22"].state == "done" && get("announceStatus", [job: "other"]).gone, "and the message is over")
RegHub.clock += 700000L
main.announceCleanupJob()
check(!RegHub.files && !RegHub.state.announceFiles, "the recording is removed from the hub")

def announce = { List onto, volume ->
    post("announcePart", [id: up, part: 0, of: 1, data: song64])
    post("announcePlay", [id: up, speakers: onto, volume: volume])
}
[cast, pod, sonos].each { it.calls.clear() }
pod.broken = true
played = announce(["21", "22"], 60)
speakerJobs(1L)
now1 = get("announceStatus", [job: played.job])
check(now1.speakers["22"].state == "failed" && now1.speakers["21"].state == "playing", "one speaker failing does not stop the others")
cast.attrs.volume = 42
speakerJobs(60000L)
check(cast.attrs.volume == 42 && pod.attrs.volume == 30, "a volume changed by hand meanwhile is left alone")
cast.attrs.volume = 20; cast.calls.clear()
played = announce(["21"], 60)
speakerJobs(1L)
RegHub.clock += 1000
def again = announce(["21"], 70)
speakerJobs(1L)
check(cast.attrs.volume == 70, "a second announcement takes over")
post("announceStop", [job: again.job])
check(!cast.calls.contains("stop"), "stopping does not wait for the speaker")
speakerJobs(60000L)
check(cast.calls.contains("stop") && cast.attrs.volume == 20 && get("announceStatus", [job: again.job]).speakers["21"].state == "stopped", "stop ends it, and the first volume comes back")
[cast, sonos].each { it.calls.clear() }
def first = announce(["21", "22"], 60)
pod.broken = false; pod.busy = 0L
speakerJobs(1L)
RegHub.clock += 1000
def second = announce(["22", "23"], 60)
speakerJobs(1L)
now1 = get("announceStatus", [job: first.job]).speakers
check(now1["21"].state == "playing" && now1["22"].state == "replaced" && get("announceStatus", [job: second.job]).speakers*.value*.state == ["playing", "playing"], "a message to other speakers leaves the first one playing on its own: " + now1)
pod.calls.clear()
post("announceStop", [job: first.job])
speakerJobs(1000L)
check(cast.calls.contains("stop") && !pod.calls.contains("stop") && get("announceStatus", [job: second.job]).speakers["22"].state == "playing", "which can still be stopped, without stopping the second")
speakerJobs(60000L)
check(cast.attrs.volume == 20 && pod.attrs.volume == 30, "and both volumes come back")
RegHub.clock += 400000L
(1..4).each { post("announcePart", [id: up + it, part: 0, of: 2, data: "aaaa"]); RegHub.clock += 3000 }
post("announcePart", [id: up + "5", part: 0, of: 2, data: "aaaa"])
check(RegHub.rendered.status == 200, "a message that was stopped halfway makes room for a new one")
(6..9).each { post("announcePart", [id: up + it, part: 0, of: 2, data: "aaaa"]) }
check(RegHub.rendered.status == 429, "but not one that is still arriving")
RegHub.clock += 400000L
RegHub.web = { m, verb -> [status: 401] }
cast.calls.clear()
announce(["21"], 60)
speakerJobs(1L)
def fromApp = cast.calls.find { it.startsWith("play ") }
check(fromApp.startsWith("play http://192.168.0.2/apps/api/1/announce/message.mp3?access_token="), "with Hub Login Security the speaker gets it from the app")
RegHub.settings.dashboardPasswordEnabled = true
RegHub.settings.dashboardPassword = "secret"
RegHub.params = [file: fromApp.split("file=")[1]]
main.announceMessage()
check(RegHub.rendered.status == 200 && RegHub.rendered.contentType == "audio/mpeg" && Arrays.equals(RegHub.rendered.data.getBytes("ISO-8859-1"), song), "without a password, and unchanged")
RegHub.params = [file: "mdt-index.html"]
main.announceMessage()
check(RegHub.rendered.status == 404, "but no other file")
RegHub.settings.dashboardPasswordEnabled = false
RegHub.web = { m, verb -> [status: 404] }
RegHub.children = []; RegHub.childCode = false
announce(["21"], 60)
check(RegHub.rendered.status == 503 && RegHub.state.announceError && !get("announceGet").ready, "without the second app it says what to do")
RegHub.settings.dashboardPasswordEnabled = true
RegHub.settings.dashboardPassword = "secret"
["announceGet", "announcePart", "announcePlay", "announceStatus", "announceStop"].each { act -> get(act); check(RegHub.rendered.status == 401, act + " asks for the dashboard password") }

// --- Just for now: a change that ends by itself ---
// Does what it is told a moment later and reports it, like a real device.
class JfnDevice extends RegDevice {
    static def app = null
    String roomName = "Den"
    boolean dead = false
    String getRoomName() { roomName }
    boolean hasCapability(String c) { c == "SwitchLevel" ? attrs.containsKey("level") : super.hasCapability(c) }
    boolean hasCommand(String c) { !(c in ["setLevel"]) || attrs.containsKey("level") }
    void report(String name, value) {
        attrs[name] = value
        if (RegHub.subs.any { it.device.is(this) && it.name == name }) app.jfnEvent([deviceId: id, name: name, value: value])
    }
    def act(String what, Map next) { calls << what; if (!dead) next.each { k, v -> report(k, v) } }
    def on() { act("on", [switch: "on"]) }
    def off() { act("off", [switch: "off"]) }
    def setLevel(v) { act("level " + v, [level: v, switch: v > 0 ? "on" : "off"]) }
    def setSpeed(v) { act("speed " + v, [speed: v, switch: v == "off" ? "off" : "on"]) }
    def lock() { act("lock", [lock: "locked"]) }
    def unlock() { act("unlock", [lock: "unlocked"]) }
    def open() { act("open", attrs.containsKey("door") ? [door: "open"] : [windowShade: "open", position: 100]) }
    def close() { act("close", attrs.containsKey("door") ? [door: "closed"] : [windowShade: "closed", position: 0]) }
    def setPosition(v) { act("position " + v, [position: v, windowShade: v == 0 ? "closed" : v == 100 ? "open" : "partially open"]) }
    def setHeatingSetpoint(v) { act("heat " + v, [heatingSetpoint: v]) }
    def setCoolingSetpoint(v) { act("cool " + v, [coolingSetpoint: v]) }
}
def jfn = [:]
def startJfn = { String at ->
    startMain(at)
    JfnDevice.app = main
    RegHub.state.accessToken = "t"
    jfn = [
        porch: new JfnDevice(id: 101, displayName: "Porch", attrs: [switch: "off", level: 60]),
        sofa: new JfnDevice(id: 102, displayName: "Sofa", attrs: [switch: "on", level: 40]),
        fan: new JfnDevice(id: 103, displayName: "Fan", attrs: [switch: "on", speed: "low"]),
        shade: new JfnDevice(id: 104, displayName: "Shade", attrs: [windowShade: "partially open", position: 30]),
        heat: new JfnDevice(id: 105, displayName: "Hall", attrs: [thermostatMode: "heat", heatingSetpoint: 68.5, coolingSetpoint: 77]),
        door: new JfnDevice(id: 106, displayName: "Front", attrs: [lock: "locked"]),
        contact: new JfnDevice(id: 107, displayName: "Front contact", attrs: [contact: "closed"]),
        garage: new JfnDevice(id: 108, displayName: "Garage", attrs: [door: "closed"]),
        plug: new JfnDevice(id: 109, displayName: "Plug", attrs: [switch: "off"]),
        side: new JfnDevice(id: 110, displayName: "Side", attrs: [lock: "locked"]),
    ]
    RegHub.settings.putAll([lights: [jfn.porch, jfn.sofa], outletSwitches: [jfn.plug], ceilingFans: [jfn.fan], windowShades: [jfn.shade], thermostats: [jfn.heat],
        locks: [jfn.door, jfn.side], garageDoors: [jfn.garage], jfnDoor_106: jfn.contact])
}
// Lets time pass, and runs what is due on the way.
def until = { String at ->
    long end = ms(at)
    while (true) {
        def job = RegHub.jobs.findAll { it.at <= end && it.handler in ["jfnTick", "jfnShared", "lightCommandNextStep", "scheduledJobHandler"] }.min { it.at }
        if (!job) break
        RegHub.jobs.remove(job)
        RegHub.clock = Math.max(RegHub.clock, job.at as long)
        if (job.handler == "scheduledJobHandler") main.scheduledJobHandler([id: job.id])
        else main."${job.handler}"()
    }
    RegHub.clock = end
}
def ask = { Map body -> post("jfnPost", body) }
def items = { main.jfnList().findAll { it.phase != "back" } }
def MIN = 60000L

startJfn("2026-12-28 19:00")
def firstAsk = ask([do: "start", kind: "light", id: 101, set: "on", ms: 30 * MIN])
check(firstAsk.ok && firstAsk.jfn.items.size() == 1 && firstAsk.jfn.items[0].kind == "light" && jfn.porch.calls == ["on"], "a light goes on for half an hour")
until("2026-12-28 19:29")
check(jfn.porch.attrs.switch == "on", "it is still on a minute before")
until("2026-12-28 19:31")
check(jfn.porch.attrs.switch == "off" && !items() && !RegHub.state.jfnJson && !RegHub.subs, "then it goes off, and nothing is left behind")
ask([do: "start", kind: "light", id: 102, set: "off", ms: 30 * MIN])
until("2026-12-28 20:10")
check(jfn.sofa.attrs == [switch: "on", level: 40], "a light that was off for a while comes back as bright as it was")
check(!ask([do: "start", kind: "light", id: 101, set: "off", ms: 30 * MIN]).ok, "a light that is off cannot go off for a while")
ask([do: "start", kind: "light", id: 101, set: "on", ms: 30 * MIN])
RegHub.clock += 5000L; jfn.porch.report("level", 20)
check(items().size() == 1, "another brightness keeps the time")
jfn.porch.report("switch", "off")
check(!items(), "a light that somebody turns off is left alone")
jfn.porch.attrs.switch = "on"; until("2026-12-28 21:00")
check(jfn.porch.attrs.switch == "on", "also when its time comes")

startJfn("2026-12-28 19:00")
ask([do: "start", kind: "fan", id: 103, set: "off", ms: 10 * MIN])
ask([do: "start", kind: "shade", id: 104, set: "closed", ms: 10 * MIN])
ask([do: "start", kind: "tstat", id: 105, temp: 72, ms: 10 * MIN])
ask([do: "start", kind: "outlet", id: 109, set: "on", ms: 10 * MIN])
check(items().size() == 4 && jfn.heat.attrs.heatingSetpoint == 72 && jfn.shade.attrs.position == 0, "a fan, a shade, a thermostat and an outlet together")
def wake = RegHub.jobs.findAll { it.handler == "jfnTick" }
check(wake.size() == 1, "with one job for all of them")
until("2026-12-28 19:12")
check(jfn.fan.attrs.speed == "low" && jfn.shade.attrs.position == 30 && jfn.heat.attrs.heatingSetpoint == 68.5 && jfn.plug.attrs.switch == "off" && !items(), "each goes back to exactly what it was")
ask([do: "start", kind: "tstat", id: 105, temp: 73, ms: 30 * MIN])
def key = items()[0].key
ask([do: "change", key: key, temp: 74, ms: 60 * MIN])
until("2026-12-28 20:00")
check(jfn.heat.attrs.heatingSetpoint == 74, "a changed time counts from then")
until("2026-12-28 20:20")
check(jfn.heat.attrs.heatingSetpoint == 68.5, "and it still goes back to the first setting")
ask([do: "start", kind: "tstat", id: 105, temp: 73, ms: 30 * MIN])
RegHub.clock += 90000L; jfn.heat.report("thermostatMode", "off")
check(!items(), "a thermostat that is switched off stays off")
check(ask([do: "start", kind: "tstat", id: 105, temp: 73, ms: 30 * MIN]).error == "Choose Heat or Cool first", "and says what it needs")

// Locks
startJfn("2026-12-28 19:00")
RegHub.settings.unlockPinEnabled = true; RegHub.settings.unlockPin = "2468"
check(ask([do: "start", kind: "lock", id: 110, set: "open", ms: 10 * MIN]).error == "wrong pin" && RegHub.rendered.status == 403 && !jfn.side.calls, "unlocking for a while asks for the PIN")
check(!ask([do: "start", kind: "lock", id: 110, set: "open", ms: 120 * MIN, pin: "2468"]).ok && !ask([do: "start", kind: "lock", id: 110, set: "open", until: "bed", pin: "2468"]).ok && !jfn.side.calls, "a lock stays open an hour at most")
ask([do: "start", kind: "lock", id: 110, set: "open", ms: 10 * MIN, pin: "2468"])
key = items()[0].key
check(ask([do: "change", key: key, ms: 20 * MIN]).error == "wrong pin" && ask([do: "change", key: key, ms: 5 * MIN]).ok, "more time needs the PIN again, less does not")
until("2026-12-28 19:06")
check(jfn.side.attrs.lock == "locked" && jfn.side.calls == ["unlock", "lock"], "it locks when the time is up")
check(!ask([do: "start", kind: "lock", id: 110, set: "open", entry: true, pin: "2468"]).ok, "one entry needs a door sensor")
ask([do: "start", kind: "lock", id: 106, set: "open", entry: true, pin: "2468"])
until("2026-12-28 19:08"); jfn.contact.report("contact", "open")
until("2026-12-28 19:20")
check(jfn.door.attrs.lock == "unlocked", "one entry never locks while the door is open")
jfn.contact.report("contact", "closed")
RegHub.clock += 4000L; until("2026-12-28 19:21")
check(jfn.door.attrs.lock == "locked" && !items(), "and locks once it has closed")
ask([do: "start", kind: "lock", id: 106, set: "open", entry: true, pin: "2468"])
until("2026-12-28 19:32")
check(jfn.door.attrs.lock == "locked", "if nobody comes, it locks after ten minutes")
ask([do: "start", kind: "lock", id: 106, set: "open", ms: 5 * MIN, pin: "2468"])
jfn.contact.report("contact", "open"); until("2026-12-28 19:50")
check(jfn.door.attrs.lock == "unlocked" && items()[0].phase == "door", "with a set time it waits for an open door too")
main.updated()
check(items()[0].phase == "door", "also after the hub restarts")
jfn.contact.attrs.contact = "closed"; main.hubSystemStart(null); until("2026-12-28 19:51")
check(jfn.door.attrs.lock == "locked", "and a door that closed meanwhile is locked")
ask([do: "start", kind: "lock", id: 110, set: "open", ms: 5 * MIN, pin: "2468"])
RegHub.clock += 60000L; jfn.side.report("lock", "locked")
check(!items(), "a lock that is locked early leaves the list")
ask([do: "start", kind: "lock", id: 110, set: "open", ms: 5 * MIN, pin: "2468"])
jfn.side.calls.clear(); jfn.side.dead = true
until("2026-12-28 20:10")
check(jfn.side.calls == ["lock", "lock"] && main.parseNotificationsState()*.text == ["Side did not lock. Please check it."] && !main.jfnList(), "a lock that does not answer is tried twice, then it says so")

startJfn("2026-12-28 19:00")
ask([do: "start", kind: "lock", id: 106, set: "open", ms: 10 * MIN]); jfn.contact.report("contact", "open")
ask([do: "end", key: items()[0].key])
check(jfn.door.calls == ["unlock"] && items()[0].phase == "door", "Lock now waits for an open door")
ask([do: "all"]); until("2026-12-28 19:40")
check(jfn.door.calls == ["unlock"] && items()[0].phase == "door", "and so does putting everything back")
jfn.contact.report("contact", "closed"); until("2026-12-28 19:41")
check(jfn.door.attrs.lock == "locked" && !items(), "then it locks")
ask([do: "start", kind: "lock", id: 106, set: "open", ms: 5 * MIN]); jfn.door.calls.clear(); jfn.door.dead = true
until("2026-12-28 19:46"); RegHub.clock += 5000L; jfn.contact.attrs.contact = "open"; until("2026-12-28 20:00")
check(jfn.door.calls == ["lock"] && items()[0].phase == "door", "a second try does not lock an open door either")

// Garage doors
startJfn("2026-12-28 19:00")
ask([do: "start", kind: "garage", id: 108, set: "open", ms: 10 * MIN])
until("2026-12-28 19:30")
check(jfn.garage.calls == ["open"] && items()[0].phase == "ask" && main.parseNotificationsState()*.text == ["Garage is still open."], "a garage door only reminds")
ask([do: "change", key: items()[0].key, ms: 15 * MIN])
check(!main.parseNotificationsState() && !items()[0].phase, "more time takes the reminder away")
until("2026-12-28 19:50"); jfn.garage.close()
check(!items() && !main.parseNotificationsState(), "and so does closing it")
RegHub.settings.jfnGarage_108 = "close"; jfn.garage.calls.clear()
ask([do: "start", kind: "garage", id: 108, set: "open", ms: 10 * MIN]); until("2026-12-28 20:05")
check(jfn.garage.calls == ["open"] && items()[0].phase == "ask", "closing by itself needs the opener confirmed")
ask([do: "end", key: items()[0].key])
check(jfn.garage.attrs.door == "closed" && !items(), "Close it closes it")
RegHub.settings.jfnGarageOk_108 = true; jfn.garage.calls.clear()
ask([do: "start", kind: "garage", id: 108, set: "open", ms: 10 * MIN]); until("2026-12-28 20:20")
check(jfn.garage.calls == ["open", "close"] && !items(), "then it closes by itself")
jfn.garage.calls.clear()
ask([do: "start", kind: "garage", id: 108, set: "open", ms: 10 * MIN]); jfn.garage.dead = true; until("2026-12-28 20:40")
check(jfn.garage.calls == ["open", "close"] && main.parseNotificationsState()*.text == ["Garage did not close. Please check it."], "it is never told to close twice")
jfn.garage.dead = false; jfn.garage.calls.clear()
ask([do: "start", kind: "garage", id: 108, set: "open", ms: 10 * MIN])
RegHub.jobs = []; RegHub.clock += 40 * MIN; main.hubSystemStart(null); until("2026-12-28 21:40")
check(!jfn.garage.calls.contains("close") && items()[0].phase == "ask", "after the hub was off it reminds instead of closing")

// Rooms
def roomStart = { String set, long minutes -> ask([do: "start", kind: "room", id: 3, set: set, ms: minutes * MIN]) }
startJfn("2026-12-28 19:00")
check(roomStart("off", 30).jfn.items[0].then == "was" && jfn.sofa.attrs.switch == "off", "a room goes off for a while")
until("2026-12-28 19:31")
check(jfn.porch.attrs.switch == "off" && jfn.sofa.attrs == [switch: "on", level: 40], "and each light goes back to how it was")
roomStart("on", 30); until("2026-12-28 19:32")
check(jfn.porch.attrs.switch == "on", "a room goes on for a while")
jfn.porch.report("switch", "off"); jfn.porch.attrs.switch = "on"; until("2026-12-28 20:10")
check(jfn.porch.attrs.switch == "on" && jfn.sofa.attrs.switch == "on", "a light that somebody changed meanwhile is left alone")
check(roomStart("on", 30).jfn.items[0].then == "off", "a room that is all on goes off afterwards"); until("2026-12-28 20:50")
check([jfn.porch, jfn.sofa].every { it.attrs.switch == "off" }, "all of it")
check(roomStart("off", 30).jfn.items[0].then == "on", "and one that is all off goes on"); until("2026-12-28 21:30")
check([jfn.porch, jfn.sofa].every { it.attrs.switch == "on" }, "all of it")
jfn.porch.off(); ask([do: "start", kind: "light", id: 101, set: "on", ms: 60 * MIN]); jfn.sofa.off(); roomStart("on", 10)
check(items().size() == 1, "a room takes over its lights"); until("2026-12-28 21:45")
check(jfn.porch.attrs.switch == "off", "and still knows how they were before")

startJfn("2026-12-28 19:00")
roomStart("off", 60); until("2026-12-28 19:05")
ask([do: "start", kind: "light", id: 102, set: "on", ms: 10 * MIN])
check(items().size() == 2 && items()[0].lights*.id == ["101", "102"], "a light of a room can have a time of its own"); until("2026-12-28 19:20")
check(jfn.sofa.attrs.switch == "off" && items().size() == 1, "after that it is like the room again"); until("2026-12-28 20:05")
check(jfn.sofa.attrs == [switch: "on", level: 40] && !items(), "and with the room it goes back to how it was")
roomStart("off", 10); until("2026-12-28 20:06")
ask([do: "start", kind: "light", id: 102, set: "on", ms: 60 * MIN]); jfn.sofa.calls.clear(); until("2026-12-28 20:30")
check(!jfn.sofa.calls && items().size() == 1 && items()[0].back.s == 1, "a room that ends first leaves such a light its time")
ask([do: "keep", key: items()[0].key]); jfn.sofa.attrs.level = 40
roomStart("off", 10); ask([do: "start", kind: "light", id: 102, set: "on", ms: 60 * MIN]); ask([do: "all"])
check(!items() && jfn.sofa.attrs == [switch: "on", level: 40] && !main.jfnList(), "everything back ends both")

// A tap right after the start
startJfn("2026-12-28 19:00")
def tap = { devId, String c, v = null -> main.executeOneCmd(devId, c, v, null) }
ask([do: "start", kind: "tstat", id: 105, temp: 72, ms: 60 * MIN]); RegHub.clock += 5000L; tap(105, "setHeat", 75)
check(!items(), "a setpoint chosen seconds later stays"); until("2026-12-28 20:30")
check(jfn.heat.attrs.heatingSetpoint == 75, "also when the time would have been up")
ask([do: "start", kind: "light", id: 101, set: "on", ms: 60 * MIN]); tap(101, "setLevel", 30)
check(items().size() == 1, "dimming it keeps the time")
tap(101, "off"); check(!items(), "turning it off at once ends it")
check(ask([do: "start", kind: "light", id: 101, set: "on", ms: 60 * MIN]).ok && jfn.porch.attrs.switch == "on" && !ask([do: "start", kind: "light", id: 101, set: "off", ms: 5 * MIN]).ok, "a tablet that is behind cannot turn a running time around")
jfn.porch.attrs.switch = "off"; until("2026-12-28 20:40"); ask([do: "start", kind: "light", id: 101, set: "on", ms: 60 * MIN])
check(jfn.porch.attrs.switch == "on" && items().size() == 1, "one whose change was missed starts again")
roomStart("on", 60); RegHub.body = [cmd: "off", scope: "room", roomId: 3]; main.lightsBulk()
check(!items(), "a room that is switched off at once is left alone")

// Bedtime and morning
startJfn("2026-12-28 19:00")
ask([do: "start", kind: "light", id: 101, set: "on", until: "bed"])
check(items()[0].end == ms("2026-12-28 22:30"), "bedtime is half past ten at first")
ask([do: "times", bed: "23:15", morning: "06:40"])
check(items()[0].end == ms("2026-12-28 23:15"), "what runs until bedtime moves with it")
ask([do: "times", bed: "18:00", morning: "06:40"])
check(items()[0].end == ms("2026-12-28 23:15"), "but not to a time that has passed")
check(!ask([do: "times", bed: "25:00", morning: "06:40"]).ok, "a time that does not exist is refused")
ask([do: "start", kind: "outlet", id: 109, set: "on", until: "morning"])
check(items()[1].end == ms("2026-12-29 06:40"), "morning is tomorrow")
ask([do: "all"])
check(!items() && jfn.porch.attrs.switch == "off" && jfn.plug.attrs.switch == "off", "everything can go back at once")

// Schedules
def nightly = { String called, String time, Map action ->
    RegHub.body = [name: called, enabled: true, trigger: [kind: "daily", when: "clock", time: time], action: action]
    main.schedulesSave(); reply().id
}
def planned = { String planId -> main.parseSchedulesMapResult().map[planId] }
startJfn("2026-12-28 19:00")
def night = nightly("Night", "22:00", [target: "lights", states: [[id: 101, on: true, level: 80]]])
ask([do: "start", kind: "light", id: 101, set: "on", ms: 300 * MIN]); roomStart("off", 300)
until("2026-12-28 22:00"); main.scheduledJobHandler([id: night])
check(items().size() == 1 && items()[0].lights*.id == ["102"], "a schedule takes over the light it sets, and only that one")
until("2026-12-29 00:10")
check(jfn.porch.attrs == [switch: "on", level: 80] && jfn.sofa.attrs.switch == "on", "which stays the way the schedule set it")
startJfn("2026-12-28 19:00")
night = nightly("Night", "22:00", [target: "lights", states: [[id: 101, on: true, level: 80]]])
ask([do: "start", kind: "light", id: 101, set: "on", ms: 240 * MIN])
check(post("schedulesSkip", [id: night, skip: true]).schedules[0].skipAt == planned(night).nextFire, "the next run of a schedule can be skipped")
until("2026-12-28 22:00"); jfn.porch.calls.clear(); main.scheduledJobHandler([id: night])
check(!jfn.porch.calls && planned(night).skipAt == null && planned(night).lastResult.skipped == "once" && planned(night).nextFire == ms("2026-12-29 22:00"), "it does nothing once, and the next one is planned")
until("2026-12-28 23:01")
check(jfn.porch.attrs == [switch: "on", level: 80] && !items(), "afterwards the light goes to what the skipped schedule would have set")
RegHub.clock = ms("2026-12-29 22:00"); jfn.porch.calls.clear(); main.scheduledJobHandler([id: night])
check(!jfn.porch.calls.isEmpty(), "the next evening it runs again")
post("schedulesSkip", [id: night, skip: true]); post("schedulesSkip", [id: night, skip: false])
check(planned(night).skipAt == null, "a skip can be taken back")
post("schedulesSkip", [id: night, skip: true]); post("schedulesToggle", [id: night])
check(planned(night).skipAt == null && !post("schedulesSkip", [id: night, skip: true]).ok, "a schedule that is off has nothing to skip")

// Schedules shared with the phone dashboard
startJfn("2026-12-28 19:00")
RegHub.state.phoneLink = [id: "77", token: "t"]
def shared = [id: "p1", name: "Night", enabled: true, nextFire: ms("2026-12-28 22:00"), action: [target: "lights", states: [[id: 101, on: true, level: 80]]]]
RegHub.web = { m, verb -> [status: 200, data: [text: toJson([ok: true, schedules: [shared]])]] }
ask([do: "start", kind: "light", id: 101, set: "on", ms: 240 * MIN])
until("2026-12-28 21:59")
check(items().size() == 1, "before a shared schedule runs nothing changes")
shared.lastFired = shared.nextFire; shared.nextFire = ms("2026-12-29 22:00")
until("2026-12-28 22:01")
check(!items(), "a shared schedule takes over as well")

RegHub.settings.dashboardPasswordEnabled = true
RegHub.settings.dashboardPassword = "secret"
["jfnPost", "schedulesSkip"].each { act -> if (act == "schedulesSkip") RegHub.state.remove("phoneLink"); post(act, [do: "all"]); check(RegHub.rendered.status == 401, act + " asks for the dashboard password") }

if (failed) { println "${failed} hub regression check(s) failed"; System.exit(1) }
println "hub regressions ok"
