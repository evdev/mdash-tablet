// Sample calendars around today, in the form the hub app sends them (see calendarParse there).
const pad = (n) => String(n).padStart(2, "0");

export function sampleCalendars(now = new Date()) {
  const on = (offset, time) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${time ? "T" + time + "00" : ""}`;
  };
  const timed = (t, offset, from, to, more) => ({ s: on(offset, from), e: on(offset, to), t, ...more });
  const days = (t, offset, length, more) => ({ s: on(offset), e: on(offset + length), t, ...more });
  const toMonday = (8 - now.getDay()) % 7;
  const year = now.getFullYear();
  return {
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    from: (year - 1) * 10000 + 101,
    to: (year + 1) * 10000 + 1231,
    calendars: [{ id: "c1", name: "Family", at: Date.now(), error: null }, { id: "c2", name: "Work", at: Date.now(), error: null }, { id: "c3", name: "School", at: Date.now(), error: null }],
    events: {
      c1: [
        timed("Swimming lesson", toMonday - 14, "1600", "1700", { r: "FREQ=WEEKLY;BYDAY=MO,WE", u: 1, l: "Community pool" }),
        timed("Family dinner", toMonday - 10, "1800", "1930", { r: "FREQ=WEEKLY", u: 2 }),
        timed("Dentist", 1, "0930", "1015", { l: "5 Main Street, Floor 2" }),
        timed("Pick up the cake", 0, "1500", "1530", { l: "Corner Bakery" }),
        timed("Movie night", 0, "1930", "2145"),
        timed("Plumber", 3, "0800", "1000"),
        days("Grandma visits", 2, 4),
        days("Dad's birthday", 5, 1, { r: "FREQ=YEARLY", u: 3 }),
        timed("Pick up the dry cleaning and drop off the library books", 1, "1830", "1900"),
        timed("Piano recital", 9, "1700", "1830", { l: "Music school" }),
        days("Ski trip", 16, 6),
      ],
      c2: [
        timed("Team meeting", toMonday - 21, "0900", "0930", { r: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", u: 1 }),
        timed("Project review", toMonday + 1, "1000", "1130"),
        timed("Call with Sam", toMonday + 1, "1100", "1145"),
        timed("Lunch with the team", toMonday + 2, "1230", "1330"),
        timed("Budget", toMonday + 3, "1330", "1500"),
        timed("Monthly report", -20, "1600", "1700", { r: "FREQ=MONTHLY;BYDAY=-1TH", u: 2 }),
      ],
      c3: [
        timed("Parent evening", toMonday + 2, "1900", "2030"),
        timed("Math test", toMonday + 1, "1030", "1115"),
        days("No school", toMonday + 7, 2),
        timed("Book club", toMonday + 3, "1430", "1530", { r: "FREQ=WEEKLY;INTERVAL=2", u: 1 }),
      ],
    },
  };
}
