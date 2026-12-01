import Foundation

// What the widget can say about a snapshot at a given moment. Kept free of
// SwiftUI so the rules run in the plain swiftc harness
// (widgets/ReleasingSoonRulesTests.swift).
struct ReleasingSoonListing {
  // Rows to show, past releases already dropped.
  let items: [ReleasingSoonItem]
  // Shown instead of rows when there is nothing to list.
  let message: String?
  // The one-line form of `message`, for the inline Lock Screen widget.
  let shortMessage: String?
  // True only when a fetch that heard from every instance still covers today
  // and everything it listed is still ahead, so an empty list or a zero is a
  // fact. A failed or partial fetch, a missing or expired snapshot, or a list
  // that ran out (the app caps it at MAX_ITEMS) leaves it false: "No upcoming
  // releases" or "0 today" would then be guesses.
  let confirmed: Bool
  // Releases today; nil when that would be an unconfirmed zero. After a failed
  // or partial fetch, the rows it did get for today still count.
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
    let partial = snapshot.partial ?? false
    // A fetch that heard from every enabled instance.
    let complete = (snapshot.state == "ok" || snapshot.state == "empty") && !partial
    let upcoming = ReleasingSoonDates.upcoming(snapshot.items, now: now)
    confirmed = complete && daysLeft != nil && (!upcoming.isEmpty || snapshot.items.isEmpty)
    // "error" keeps showing the last agenda the app managed to build, like the
    // Android widget.
    if !upcoming.isEmpty && (snapshot.state == "ok" || snapshot.state == "error") {
      items = upcoming
      message = nil
      shortMessage = nil
    } else {
      items = []
      let text = Self.messages(
        snapshot.state,
        confirmedDaysLeft: confirmed ? daysLeft : nil,
        // Only while the window lasts: past it, asking for a refresh is the
        // more useful message either way.
        partialEmpty: partial && daysLeft != nil && snapshot.items.isEmpty)
      message = text.long
      shortMessage = text.short
    }
    let today = items.filter { ReleasingSoonDates.daysFrom(now, to: $0.dateKey) == 0 }.count
    todayCount = confirmed || today > 0 ? today : nil
  }

  private static func messages(
    _ state: String,
    confirmedDaysLeft: Int?,
    partialEmpty: Bool
  ) -> (long: String, short: String) {
    switch state {
    case "not_configured":
      return ("Add Sonarr or Radarr in Dashboarr to see releases", "Add Sonarr or Radarr")
    case "unavailable":
      return ("Releases unavailable. Add a Remote URL in Dashboarr", "Releases unavailable")
    case "error":
      return ("Couldn't refresh. Open Dashboarr to try again", "Couldn't refresh releases")
    default:
      if let daysLeft = confirmedDaysLeft {
        return (nothingReleasing(daysLeft), "No upcoming releases")
      }
      // The instances that answered had nothing, but others didn't answer.
      if partialEmpty {
        return ("Couldn't reach every service. Open Dashboarr to retry", "Couldn't reach every service")
      }
      // Everything listed has passed since the app last refreshed, the
      // snapshot's whole window has, or the state is one this build predates.
      return ("Open Dashboarr to refresh releases", "Open Dashboarr to refresh")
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
