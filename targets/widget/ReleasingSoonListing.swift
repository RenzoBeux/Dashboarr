import Foundation

// What the widget can say about a snapshot at a given moment. Kept free of
// SwiftUI so the rules run in the plain swiftc harness
// (widgets/ReleasingSoonDatesTests.swift).
struct ReleasingSoonListing {
  // Rows to show, past releases already dropped.
  let items: [ReleasingSoonItem]
  // Shown instead of rows when there is nothing to list.
  let message: String?
  // The one-line form of `message`, for the inline Lock Screen widget.
  let shortMessage: String?
  // True only when a successful fetch still covers today and everything it
  // listed is still ahead, so an empty list or a zero is a fact. A failed
  // fetch, a missing or expired snapshot, or a list that ran out (the app caps
  // it at MAX_ITEMS) leaves it false: "No upcoming releases" or "0 today"
  // would then be guesses.
  let confirmed: Bool
  // Releases today; nil when that would be an unconfirmed zero. After a failed
  // fetch, today's rows from the last agenda still count.
  let todayCount: Int?

  init(snapshot: ReleasingSoonSnapshot?, now: Date) {
    guard let snapshot else {
      items = []
      message = "Open Dashboarr to load upcoming releases"
      shortMessage = "Open Dashboarr"
      confirmed = false
      todayCount = nil
      return
    }
    let daysLeft = ReleasingSoonDates.daysLeft(in: snapshot, now: now)
    let fetched = snapshot.state == "ok" || snapshot.state == "empty"
    let upcoming = ReleasingSoonDates.upcoming(snapshot.items, now: now)
    confirmed = fetched && daysLeft != nil && (!upcoming.isEmpty || snapshot.items.isEmpty)
    // "error" keeps showing the last agenda the app managed to build, like the
    // Android widget.
    if !upcoming.isEmpty && (snapshot.state == "ok" || snapshot.state == "error") {
      items = upcoming
      message = nil
      shortMessage = nil
    } else {
      items = []
      let text = Self.messages(snapshot.state, confirmedDaysLeft: confirmed ? daysLeft : nil)
      message = text.long
      shortMessage = text.short
    }
    let today = items.filter { ReleasingSoonDates.daysFrom(now, to: $0.dateKey) == 0 }.count
    todayCount = confirmed || today > 0 ? today : nil
  }

  private static func messages(
    _ state: String,
    confirmedDaysLeft: Int?
  ) -> (long: String, short: String) {
    switch state {
    case "not_configured":
      return ("Add Sonarr or Radarr in Dashboarr to see releases", "Add Sonarr or Radarr")
    case "unavailable":
      return ("Releases unavailable. Add a Remote URL in Dashboarr", "Releases unavailable")
    case "error":
      return ("Couldn't refresh. Open Dashboarr to try again", "Couldn't refresh releases")
    default:
      // Everything listed has passed since the app last refreshed, the
      // snapshot's whole window has, or the state is one this build predates.
      guard let daysLeft = confirmedDaysLeft else {
        return ("Open Dashboarr to refresh releases", "Open Dashboarr to refresh")
      }
      return (nothingReleasing(daysLeft), "No upcoming releases")
    }
  }

  // An empty agenda only vouches for the days its window still covers.
  private static func nothingReleasing(_ daysLeft: Int) -> String {
    switch daysLeft {
    case 0: return "Nothing releasing today"
    case 1: return "Nothing releasing today or tomorrow"
    default: return "Nothing releasing in the next \(daysLeft) days"
    }
  }
}
