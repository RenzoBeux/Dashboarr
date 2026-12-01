// Regression cases for the widget's Foundation-only rules (#477):
// ReleasingSoonDates in targets/widget/ReleasingSoonSnapshot.swift and
// targets/widget/ReleasingSoonListing.swift. Built with plain swiftc and run by
// ios-widget-rules.test.ts under several device calendars. Kept out of
// targets/widget, whose every file is compiled into the extension.

import Foundation

@main
enum ReleasingSoonRulesTests {
  static func main() {
    var failures = 0
    func check<T: Equatable>(_ name: String, _ actual: T, _ expected: T) {
      if actual == expected {
        print("ok   \(name)")
      } else {
        failures += 1
        print("FAIL \(name): got \(actual), want \(expected)")
      }
    }

    // The test asserts this, so a run that failed to switch calendars can't pass.
    print("device calendar: \(Calendar.current.identifier)")

    // Oracle for the app's keys (localDateKey in lib/utils.ts), independent of
    // the code under test.
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = .current
    formatter.dateFormat = "yyyy-MM-dd"

    let now = Date()
    let gregorian = ReleasingSoonDates.calendar
    func shifted(_ days: Int) -> Date {
      gregorian.date(byAdding: .day, value: days, to: now)!
    }
    func appKey(_ days: Int) -> String { formatter.string(from: shifted(days)) }

    check("key matches the app's date key", ReleasingSoonDates.key(now), appKey(0))
    check("today is 0 days away", ReleasingSoonDates.daysFrom(now, to: appKey(0)), 0)
    check("tomorrow is 1 day away", ReleasingSoonDates.daysFrom(now, to: appKey(1)), 1)
    check("yesterday is 1 day ago", ReleasingSoonDates.daysFrom(now, to: appKey(-1)), -1)
    check("today's label", ReleasingSoonDates.label(appKey(0), now: now), "Today")
    check("tomorrow's label", ReleasingSoonDates.label(appKey(1), now: now), "Tomorrow")

    func item(_ id: String, _ dateKey: String) -> ReleasingSoonItem {
      ReleasingSoonItem(
        id: id, kind: "movie", title: id, subtitle: "", dateKey: dateKey, posterUrl: nil,
        barColor: "#3b82f6", hasFile: false, route: "/calendar")
    }
    let items = [item("past", appKey(-1)), item("today", appKey(0)), item("soon", appKey(1))]
    check(
      "upcoming keeps today and tomorrow, drops yesterday",
      ReleasingSoonDates.upcoming(items, now: now).map(\.id), ["today", "soon"])

    let preview = ReleasingSoonSnapshot.preview
    check(
      "every preview row is upcoming",
      ReleasingSoonDates.upcoming(preview.items, now: now).count, preview.items.count)

    func snapshot(
      _ state: String = "empty", _ items: [ReleasingSoonItem] = [], generatedDaysAgo days: Int = 0,
      partial: Bool? = nil
    ) -> ReleasingSoonSnapshot {
      ReleasingSoonSnapshot(
        v: 1, state: state, generatedAt: shifted(-days).timeIntervalSince1970 * 1000,
        scheme: "dashboarr", daysAhead: 7, partial: partial, items: items)
    }
    check("fresh snapshot covers 7 more days", ReleasingSoonDates.daysLeft(in: snapshot(generatedDaysAgo: 0), now: now), 7)
    check("3-day-old snapshot covers 4", ReleasingSoonDates.daysLeft(in: snapshot(generatedDaysAgo: 3), now: now), 4)
    check("7-day-old snapshot covers today only", ReleasingSoonDates.daysLeft(in: snapshot(generatedDaysAgo: 7), now: now), 0)
    check("8-day-old snapshot has expired", ReleasingSoonDates.daysLeft(in: snapshot(generatedDaysAgo: 8), now: now), nil)
    check("snapshot from a later clock counts as fresh", ReleasingSoonDates.daysLeft(in: snapshot(generatedDaysAgo: -2), now: now), 7)

    // What the widget says. "No upcoming releases" and "0 today" only after a
    // successful fetch that still covers today and listed everything it found.
    func listing(
      _ state: String, _ items: [ReleasingSoonItem] = [], generatedDaysAgo days: Int = 0,
      partial: Bool? = nil
    ) -> ReleasingSoonListing {
      ReleasingSoonListing(
        snapshot: snapshot(state, items, generatedDaysAgo: days, partial: partial), now: now)
    }
    func expectUnconfirmed(_ name: String, _ l: ReleasingSoonListing, short: String) {
      check("\(name): nothing to list", l.items.count, 0)
      check("\(name): not confirmed", l.confirmed, false)
      check("\(name): no today count", l.todayCount, nil)
      check("\(name): inline message", l.shortMessage, short)
    }

    // The phone left home Wi-Fi with no Remote URL: the fetch never ran.
    expectUnconfirmed("fresh unavailable", listing("unavailable"), short: "Releases unavailable")
    check(
      "fresh unavailable: message", listing("unavailable").message,
      "Releases unavailable. Add a Remote URL in Dashboarr")
    expectUnconfirmed("fresh error", listing("error"), short: "Couldn't refresh releases")
    expectUnconfirmed("not configured", listing("not_configured"), short: "Add Sonarr or Radarr")
    expectUnconfirmed("unknown state", listing("loading"), short: "Open Dashboarr to refresh")
    expectUnconfirmed(
      "expired empty", listing("empty", generatedDaysAgo: 8), short: "Open Dashboarr to refresh")
    expectUnconfirmed(
      "every listed release passed", listing("ok", [item("past", appKey(-1))]),
      short: "Open Dashboarr to refresh")
    let never = ReleasingSoonListing(snapshot: nil, now: now)
    expectUnconfirmed("never published", never, short: "Open Dashboarr")

    let empty = listing("empty")
    check("fresh empty: confirmed", empty.confirmed, true)
    check("fresh empty: 0 today", empty.todayCount, 0)
    check("fresh empty: inline", empty.shortMessage, "No upcoming releases")
    check("fresh empty: message", empty.message, "Nothing releasing in the next 7 days")
    check(
      "week-old empty covers today only", listing("empty", generatedDaysAgo: 7).message,
      "Nothing releasing today")

    let ahead = listing("ok", [item("soon", appKey(1))])
    check("ok, nothing today: lists the row", ahead.items.map(\.id), ["soon"])
    check("ok, nothing today: 0 today", ahead.todayCount, 0)
    check("ok, nothing today: no message", ahead.message, nil)

    // A failed fetch keeps the last agenda; its rows today still count, but an
    // absence of rows today proves nothing.
    let stale = listing("error", [item("today", appKey(0)), item("soon", appKey(1))])
    check("error with rows: lists them", stale.items.map(\.id), ["today", "soon"])
    check("error with rows: not confirmed", stale.confirmed, false)
    check("error with a row today: counts it", stale.todayCount, 1)
    check(
      "error with rows ahead only: no today count",
      listing("error", [item("soon", appKey(1))]).todayCount, nil)

    // Sonarr failed (or had no URL on this network) and Radarr answered: what
    // came back is shown, but an empty list or a zero proves nothing.
    expectUnconfirmed(
      "partial, nothing found", listing("empty", partial: true),
      short: "Couldn't reach every service")
    check(
      "partial, nothing found: message", listing("empty", partial: true).message,
      "Couldn't reach every service. Open Dashboarr to retry")
    expectUnconfirmed(
      "partial, expired", listing("empty", generatedDaysAgo: 8, partial: true),
      short: "Open Dashboarr to refresh")
    let partialAhead = listing("ok", [item("soon", appKey(1))], partial: true)
    check("partial with rows: lists them", partialAhead.items.map(\.id), ["soon"])
    check("partial with rows: not confirmed", partialAhead.confirmed, false)
    check("partial with rows ahead only: no today count", partialAhead.todayCount, nil)
    check(
      "partial with a row today: counts it",
      listing("ok", [item("today", appKey(0))], partial: true).todayCount, 1)
    check("explicitly complete empty: confirmed", listing("empty", partial: false).confirmed, true)

    // The app's JSON (widgets/ios-widget-snapshot.ts). One written without
    // `partial` still decodes, and reads as complete.
    func decode(_ json: String) -> ReleasingSoonSnapshot? {
      try? JSONDecoder().decode(ReleasingSoonSnapshot.self, from: Data(json.utf8))
    }
    let ms = Int(now.timeIntervalSince1970 * 1000)
    let withoutFlag = decode(
      #"{"v":1,"state":"empty","generatedAt":\#(ms),"scheme":"dashboarr","daysAhead":7,"items":[]}"#)
    check("snapshot without partial decodes", withoutFlag != nil, true)
    check(
      "snapshot without partial is complete",
      ReleasingSoonListing(snapshot: withoutFlag, now: now).confirmed, true)
    let withFlag = decode(
      #"{"v":1,"state":"empty","generatedAt":\#(ms),"scheme":"dashboarr","daysAhead":7,"partial":true,"items":[]}"#)
    check("partial snapshot decodes as partial", withFlag?.partial, true)

    if failures > 0 {
      print("\(failures) failed")
      exit(1)
    }
    print("all passed")
  }
}
