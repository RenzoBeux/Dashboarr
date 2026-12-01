import Foundation

// What the app publishes for the widget: widgets/ios-widget-snapshot.ts builds
// it from the same agenda as the Android widget (widgets/fetch-agenda.ts) and
// writes it as JSON under `ReleasingSoonStore.key` in the App Group.
struct ReleasingSoonSnapshot: Decodable {
  let v: Int
  // ok | empty | not_configured | unavailable | error (WidgetState)
  let state: String
  // Epoch milliseconds.
  let generatedAt: Double
  // dashboarr / dashboarr-dev, for deep links back into the right install.
  let scheme: String
  let daysAhead: Int
  // Some instance didn't contribute (failed, or no URL on that network), so the
  // items are what the others returned. Missing reads as false.
  let partial: Bool?
  let items: [ReleasingSoonItem]
}

struct ReleasingSoonItem: Decodable, Identifiable, Hashable {
  let id: String
  // episode | movie
  let kind: String
  let title: String
  let subtitle: String
  // Local YYYY-MM-DD. Labels are computed here, against the entry's date, so
  // they stay right while the app is closed.
  let dateKey: String
  // Public TMDB/TVDB artwork only (lib/calendar-agenda.ts widgetPosterUrl).
  let posterUrl: String?
  let barColor: String
  let hasFile: Bool
  // In-app route, e.g. /movie/45?instanceId=abc.
  let route: String
}

enum ReleasingSoonStore {
  static let key = "releasingSoon"

  // group.<app bundle id>. The widget's bundle id is the app's plus ".widget"
  // (expo-target.config.js) and app.config.ts names the group after the app,
  // which keeps the Dev and production widgets on their own data.
  static var appGroup: String {
    let id = Bundle.main.bundleIdentifier ?? "com.dashboarr.app.widget"
    let suffix = ".widget"
    let app = id.hasSuffix(suffix) ? String(id.dropLast(suffix.count)) : id
    return "group.\(app)"
  }

  static func load() -> ReleasingSoonSnapshot? {
    guard
      let json = UserDefaults(suiteName: appGroup)?.string(forKey: key),
      let data = json.data(using: .utf8)
    else { return nil }
    return try? JSONDecoder().decode(ReleasingSoonSnapshot.self, from: data)
  }
}

enum ReleasingSoonDates {
  // The app writes Gregorian date keys in the device's time zone (localDateKey
  // in lib/utils.ts), so every date here goes through a Gregorian calendar in
  // that zone. Calendar.current follows the user's preferred calendar: under
  // the Buddhist one, 2026-12-01 reads as 2026 BE (1483) and every release
  // looks centuries old. Display formatting still follows the user's settings.
  static var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    return calendar
  }

  // `date`'s local day as YYYY-MM-DD, the format of `dateKey`.
  static func key(_ date: Date) -> String {
    let c = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }

  static func day(_ key: String) -> Date? {
    let parts = key.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
  }

  // Whole days from `now`'s day to the item's day (0 = today).
  static func daysFrom(_ now: Date, to key: String) -> Int? {
    guard let day = day(key) else { return nil }
    let calendar = calendar
    return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: day).day
  }

  // "Today", "Tomorrow", then "Mon, Jul 7".
  static func label(_ key: String, now: Date) -> String {
    switch daysFrom(now, to: key) {
    case 0: return "Today"
    case 1: return "Tomorrow"
    default:
      guard let day = day(key) else { return key }
      return day.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
    }
  }

  // A day's releases stay listed through the end of that day.
  static func upcoming(_ items: [ReleasingSoonItem], now: Date) -> [ReleasingSoonItem] {
    items.filter { (daysFrom(now, to: $0.dateKey) ?? -1) >= 0 }
  }

  // Days the snapshot still covers after `now`'s day. The app lists releases
  // from the day it ran through `daysAhead` days later (buildAgenda in
  // lib/calendar-agenda.ts), so this counts down from daysAhead. nil once that
  // whole window has passed: the snapshot then says nothing about today.
  static func daysLeft(in snapshot: ReleasingSoonSnapshot, now: Date) -> Int? {
    let generated = Date(timeIntervalSince1970: snapshot.generatedAt / 1000)
    let calendar = calendar
    guard
      let elapsed = calendar.dateComponents(
        [.day], from: calendar.startOfDay(for: generated), to: calendar.startOfDay(for: now)
      ).day
    else { return nil }
    // A clock set back puts generatedAt in the future: count it as today.
    let left = snapshot.daysAhead - max(elapsed, 0)
    return left >= 0 ? left : nil
  }
}

extension ReleasingSoonSnapshot {
  // Widget gallery preview and placeholder: sample rows, never real data.
  static var preview: ReleasingSoonSnapshot {
    let today = Date()
    func key(_ offset: Int) -> String {
      ReleasingSoonDates.key(
        ReleasingSoonDates.calendar.date(byAdding: .day, value: offset, to: today) ?? today)
    }
    func item(_ id: String, _ kind: String, _ title: String, _ subtitle: String, _ offset: Int)
      -> ReleasingSoonItem
    {
      ReleasingSoonItem(
        id: id, kind: kind, title: title, subtitle: subtitle, dateKey: key(offset),
        posterUrl: nil, barColor: kind == "movie" ? "#f59e0b" : "#3b82f6", hasFile: false,
        route: "/calendar")
    }
    return ReleasingSoonSnapshot(
      v: 1, state: "ok", generatedAt: today.timeIntervalSince1970 * 1000,
      scheme: "dashboarr", daysAhead: 7, partial: false,
      items: [
        item("p1", "episode", "Severance", "S02E04 · Woe's Hollow", 0),
        item("p2", "movie", "Dune: Part Three", "2026 · Movie", 1),
        item("p3", "episode", "The Last of Us", "S02E03 · The Path", 3),
        item("p4", "episode", "Andor", "S02E07 · Messenger", 5),
      ])
  }
}
