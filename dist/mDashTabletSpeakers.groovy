// mDash Tablet Speakers v0.8.0
// Author: Ephrayim (evdev)
// Distribution: https://github.com/evdev/mdash-tablet
// License: Apache License 2.0 (see LICENSE in repository)
//
// Plays an announcement on the speakers. mDash Tablet adds and uses this app by itself.
// It is an app of its own for two reasons. A speaker command can take as long as the message, and
// mDash Tablet runs one thing at a time, so there it would hold up the dashboard and the next speaker.
// This app is not singleThreaded: every speaker gets its own job, and they start together.

import groovy.transform.Field

definition(
    name: "mDash Tablet Speakers",
    namespace: "mDash",
    author: "Ephrayim (evdev)",
    description: "Plays announcements for mDash Tablet. It is added by mDash Tablet; there is nothing to set up here.",
    category: "My Apps",
    parent: "mDash:mDash Tablet",
    iconUrl: "",
    iconX2Url: "",
    iconX3Url: "",
    singleThreaded: false
)

preferences {
    page(name: "mainPage", install: true, uninstall: true)
}

def mainPage() {
    dynamicPage(name: "mainPage", title: "mDash Tablet Speakers", install: true, uninstall: true) {
        section {
            paragraph "This plays announcements for mDash Tablet. There is nothing to set up here. Choose the speakers in mDash Tablet, under <b>Announcements</b>."
        }
    }
}

def installed() {}
def updated() {}

// The announcements being played, by id. Jobs run at the same time, so this is not in state.
@Field private static Map PLAYING = new java.util.concurrent.ConcurrentHashMap()
// The id of the last announcement for each speaker, and the speaker, by device id.
@Field private static Map LATEST = new java.util.concurrent.ConcurrentHashMap()
@Field private static Map DEVICES = new java.util.concurrent.ConcurrentHashMap()
// A speaker's volume from before an announcement, by device id: [was, set].
@Field private static Map VOLUMES = new java.util.concurrent.ConcurrentHashMap()

// --- Called by mDash Tablet. They return at once; the speakers are only used in the jobs. ---

// job: id, url, ms (length), volume (null leaves it as it is)
void play(Map job, List speakers) {
    long started = now()
    for (id in new ArrayList(PLAYING.keySet())) {
        def old = PLAYING.get(id)
        if (old && started - old.at > old.ms * 2 + 120000L) PLAYING.remove(id)
    }
    def run = [id: job.id, at: started, url: job.url, ms: job.ms as long, volume: job.volume, stopped: false,
        devices: [:], speakers: new java.util.concurrent.ConcurrentHashMap()]
    for (d in speakers) {
        run.devices[d.id.toString()] = d
        run.speakers[d.id.toString()] = [state: "waiting"]
        DEVICES.put(d.id.toString(), d)
    }
    PLAYING.put(run.id, run)
    // From here on these speakers are this one's. One on other speakers goes on.
    run.devices.keySet().each { id -> LATEST.put(id, run.id) }
    run.devices.keySet().each { id -> runInMillis(1, "playOn", [data: [job: run.id, id: id], overwrite: false]) }
}

// By device id: state is waiting, starting, playing, done, failed, stopped or replaced (by a newer announcement). left is how long it still plays.
Map progress(String jobId) {
    def run = jobId ? PLAYING.get(jobId) : null
    if (run == null) return null
    def out = [:]
    run.speakers.each { id, s ->
        long left = s.at ? Math.max(0L, s.at + run.ms - now()) : 0L
        def state = s.state == "playing" && !left ? "done" : s.state
        if (run.stopped && state != "failed") state = "stopped"
        else if (LATEST.get(id) != run.id && !(state in ["done", "failed"])) state = "replaced"
        out[id] = [state: state, left: state in ["stopped", "replaced"] ? 0L : left]
    }
    return out
}

void halt(String jobId) {
    def run = jobId ? PLAYING.get(jobId) : null
    if (run == null || run.stopped) return
    run.stopped = true
    run.speakers.each { id, s ->
        if (LATEST.get(id) == run.id && s.at && s.at + run.ms > now()) runInMillis(1, "stopOn", [data: [job: run.id, id: id], overwrite: false])
    }
}

// --- One job for each speaker ---

void playOn(Map data) {
    def run = runOf(data)
    def dev = run?.devices?.get(data.id)
    if (dev == null || run.stopped || LATEST.get(data.id) != run.id) return
    run.speakers[data.id] = [state: "starting"]
    // Sonos and Chromecast+ put the volume back by themselves. For others the plain command is the one they all have.
    boolean restores = false
    try { restores = (dev.typeName ?: "").toString().toLowerCase() ==~ /.*(sonos|chromecast\+).*/ && dev.hasCommand("playTrackAndRestore") } catch (e) {}
    try {
        if (!restores && run.volume != null) raiseVolume(dev, data.id, run.volume as int)
        if (run.stopped) {
            runInMillis(500, "restoreVolume", [data: data, overwrite: false])
            return
        }
        // Set before the command, which on some speakers only returns when the message is over.
        run.speakers[data.id] = [state: "playing", at: now()]
        if (restores && run.volume != null) dev.playTrackAndRestore(run.url, run.volume as int)
        else if (restores) dev.playTrackAndRestore(run.url)
        else dev.playTrack(run.url)
    } catch (e) {
        log.warn "mDash Tablet Speakers: ${dev.displayName} did not play the announcement: ${e.message ?: e}"
        run.speakers[data.id] = [state: "failed"]
    }
    if (restores || run.volume == null) return
    def started = run.speakers[data.id].at
    // The speaker first has to fetch the message, so it ends later than its length says.
    long wait = started ? Math.max(1500L, started + run.ms + 6000L - now()) : 500L
    runInMillis(wait, "restoreVolume", [data: [job: run.id, id: data.id], overwrite: false])
}

void stopOn(Map data) {
    def run = runOf(data)
    def dev = run?.devices?.get(data.id)
    if (dev == null || LATEST.get(data.id) != run.id) return
    try { if (dev.hasCommand("stop")) dev.stop() } catch (e) { log.warn "mDash Tablet Speakers: ${dev.displayName} did not stop: ${e.message ?: e}" }
    runInMillis(800, "restoreVolume", [data: data, overwrite: false])
}

void restoreVolume(Map data) {
    def run = PLAYING.get(LATEST.get(data.id) ?: "")
    // A newer announcement on this speaker puts the volume back when it is over.
    if (run != null && run.id != data.job && run.speakers[data.id]?.state != "failed" && !run.stopped) return
    def dev = DEVICES.get(data.id)
    def v = VOLUMES.remove(data.id)
    if (dev == null || v == null) return
    try {
        // Changed by hand since then: leave it.
        if (volumeOf(dev) == v.set) setVolumeOf(dev, v.was as int)
    } catch (e) { log.warn "mDash Tablet Speakers: ${dev.displayName} did not go back to its volume: ${e.message ?: e}" }
}

private Map runOf(Map data) {
    return data?.job ? PLAYING.get(data.job) : null
}

private void raiseVolume(dev, String id, int volume) {
    try {
        def before = VOLUMES.get(id)
        def was = before != null ? before.was : volumeOf(dev)
        if (was != null && was != volume) VOLUMES.put(id, [was: was, set: volume])
        if (volumeOf(dev) != volume) setVolumeOf(dev, volume)
    } catch (e) {
        // A speaker that will not change its volume can still play the message.
        log.warn "mDash Tablet Speakers: ${dev.displayName} did not take the volume: ${e.message ?: e}"
    }
}

private Integer volumeOf(dev) {
    for (name in ["volume", "level"]) {
        try {
            def v = dev.currentValue(name, true)
            if (v != null) return Math.round(v as double) as int
        } catch (e) {}
    }
    return null
}

private void setVolumeOf(dev, int volume) {
    if (dev.hasCommand("setVolume")) dev.setVolume(volume)
    else if (dev.hasCommand("setLevel")) dev.setLevel(volume)
}
