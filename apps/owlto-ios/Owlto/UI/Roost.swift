import SwiftUI

/// The owls that are out on one or more Macs: every worker that is running or waiting on the
/// user. Those waiting come first, then the most recently active.
struct Roost {
  struct Owl: Identifiable {
    /// The Mac the worker runs on.
    let hostId: String
    let worker: Worker
    let needsYou: Bool
    let project: String?
    var id: String { "\(hostId)/\(worker.id)" }
  }

  let owls: [Owl]
  let working: Int
  let waiting: Int
  /// How many Macs the owls are out on.
  let devices: Int

  @MainActor
  init(store: HostStore) {
    self.init(stores: [store])
  }

  @MainActor
  init(stores: [HostStore]) {
    let all = stores.flatMap { store in
      store.workers.compactMap { worker -> Owl? in
        guard worker.status != .removed else { return nil }
        let needsYou = !store.pendingRequests(for: worker).isEmpty
        guard worker.isWorking || needsYou else { return nil }
        return Owl(hostId: store.deviceId, worker: worker, needsYou: needsYou, project: store.project(worker.projectId)?.name)
      }
    }
    owls = all.sorted { lhs, rhs in
      if lhs.needsYou != rhs.needsYou { return lhs.needsYou }
      if lhs.worker.updatedAt != rhs.worker.updatedAt { return lhs.worker.updatedAt > rhs.worker.updatedAt }
      return lhs.id < rhs.id
    }
    working = all.filter { $0.worker.isWorking }.count
    waiting = all.filter(\.needsYou).count
    devices = Set(all.map(\.hostId)).count
  }
}

/// The night sky at the top of Threads: the owls that are out sit in one row on a branch.
/// Up to four stand alone with their project under them; more overlap, five at most, with a
/// count for the rest. An owl waiting on the user wears an amber ring. The whole panel opens
/// the list of every owl.
struct RoostPanel: View {
  let roost: Roost
  var open: () -> Void

  private static let alone = 4
  private static let overlapped = 5

  var body: some View {
    Button(action: open) {
      ZStack(alignment: .topLeading) {
        Theme.night
        sky
        VStack(alignment: .leading, spacing: 4) {
          (Text("Out tonight") + (roost.devices > 1 ? Text(verbatim: " · ") + Text("across \(roost.devices) devices") : Text(verbatim: "")))
            .font(OwlFont.mono).tracking(1.2).textCase(.uppercase).foregroundStyle(Theme.onNightMuted)
          Text(headline).displayFont(.title2.weight(.bold), size: 26, relativeTo: .title2).foregroundStyle(Theme.onNight)
        }
        .padding(.leading, 20)
        .padding(.top, 18)
        Branch().frame(height: 48).offset(y: 108)
        if roost.owls.count <= Self.alone {
          standing.padding(.leading, 17).offset(y: 89)
        } else {
          overlapping
        }
      }
      .frame(maxWidth: .infinity)
      .frame(height: 196)
      .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
      .contentShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
    }
    .buttonStyle(PressStyle())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(headline) + Text(verbatim: roost.waiting > 0 ? ", " : "") + (roost.waiting > 0 ? Text("\(roost.waiting) waiting on you") : Text(verbatim: "")))
    .accessibilityHint(Text("All owls"))
    .accessibilityAddTraits(.isButton)
  }

  private var headline: String {
    // Through AttributedString, so the count inflects the noun.
    roost.working > 0
      ? String(AttributedString(localized: "^[\(roost.working) owl](inflect: true) working").characters)
      : String(localized: "\(roost.waiting) waiting on you")
  }

  /// The moon and a few stars.
  private var sky: some View {
    Color.clear
      .overlay(alignment: .topTrailing) {
        Circle().fill(Theme.moon).frame(width: 112, height: 112).offset(x: 26, y: -30)
      }
      .overlay(alignment: .topTrailing) {
        Circle().fill(Theme.star).frame(width: 4, height: 4).offset(x: -136, y: 26)
      }
      .overlay(alignment: .topTrailing) {
        Circle().fill(Theme.star.opacity(0.7)).frame(width: 3, height: 3).offset(x: -106, y: 62)
      }
      .accessibilityHidden(true)
  }

  private var standing: some View {
    HStack(alignment: .top, spacing: 16) {
      ForEach(roost.owls) { owl in
        VStack(spacing: 11) {
          ringed(owl)
          Text(verbatim: owl.project ?? "")
            .font(OwlFont.mono)
            .lineLimit(1)
            .foregroundStyle(owl.needsYou ? Theme.onNightAccent : Theme.onNightMuted)
        }
        .frame(width: 58)
      }
    }
  }

  private var overlapping: some View {
    let shown = Array(roost.owls.prefix(Self.overlapped))
    let extra = roost.owls.count - shown.count
    return ZStack(alignment: .topLeading) {
      HStack(spacing: -10) {
        ForEach(shown) { ringed($0) }
        if extra > 0 {
          Text(verbatim: "+\(extra)")
            .font(OwlFont.mono(15, relativeTo: .subheadline, bold: true))
            .foregroundStyle(Theme.onNight)
            .frame(width: 52, height: 52)
            .background(Theme.nightRaised, in: Circle())
            .padding(3)
            .background(Theme.night, in: Circle())
        }
      }
      .padding(.leading, 17)
      .offset(y: 89)
      HStack(spacing: 4) {
        Spacer()
        Text("All owls").font(.footnote.weight(.semibold))
        Image(systemName: "chevron.right").font(.caption2.weight(.bold))
      }
      .foregroundStyle(Theme.onNightAccent)
      .padding(.trailing, 16)
      .offset(y: 162)
    }
  }

  private func ringed(_ owl: Roost.Owl) -> some View {
    OwlAvatar(speaker: OwlSpeaker(owl.worker.provider), working: owl.worker.isWorking, size: 52)
      .padding(3)
      .background(owl.needsYou ? Theme.moon : Theme.night, in: Circle())
  }
}

/// The branch the owls sit on: thick at the left, thin at the right, lit from above, with one
/// twig and two leaves. Drawn in a 358 by 48 box and stretched to the panel's width.
private struct Branch: View {
  var body: some View {
    Canvas { context, size in
      let scale = size.width / 358
      func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * scale, y: y + 18) }
      func lower(_ path: inout Path) {
        path.addCurve(to: point(180, 23), control1: point(292, 22), control2: point(240, 20))
        path.addCurve(to: point(-4, 27), control1: point(110, 27), control2: point(50, 20))
        path.closeSubpath()
      }

      var wood = Path()
      wood.move(to: point(-4, 17))
      wood.addCurve(to: point(180, 16), control1: point(50, 12), control2: point(110, 19))
      wood.addCurve(to: point(350, 13), control1: point(240, 13), control2: point(292, 18))
      lower(&wood)
      context.fill(wood, with: .color(Theme.branch))

      var shade = Path()
      shade.move(to: point(-4, 23))
      shade.addCurve(to: point(180, 21), control1: point(50, 17), control2: point(110, 24))
      shade.addCurve(to: point(350, 13), control1: point(240, 18), control2: point(292, 21))
      lower(&shade)
      context.fill(shade, with: .color(Theme.branchShade))

      var twig = Path()
      twig.move(to: point(292, 16))
      twig.addCurve(to: point(322, -3), control1: point(302, 8), control2: point(310, 2))
      context.stroke(twig, with: .color(Theme.branch), style: StrokeStyle(lineWidth: 3, lineCap: .round))

      var leaves = Path()
      leaves.move(to: point(322, -3))
      leaves.addCurve(to: point(345, -8), control1: point(328, -12), control2: point(340, -13))
      leaves.addCurve(to: point(322, -3), control1: point(339, -1), control2: point(329, 1))
      leaves.closeSubpath()
      leaves.move(to: point(306, 6))
      leaves.addCurve(to: point(317, -10), control1: point(304, -3), control2: point(310, -10))
      leaves.addCurve(to: point(306, 6), control1: point(319, -2), control2: point(314, 5))
      leaves.closeSubpath()
      context.fill(leaves, with: .color(Theme.leaf))
    }
    .accessibilityHidden(true)
  }
}

/// One line under the sky when something waits on the user: how many, the first one, and the
/// way to the inbox.
struct NeedsYouStrip: View {
  let count: Int
  let item: AttentionItem
  @Environment(AppNav.self) private var nav

  var body: some View {
    HStack(spacing: 12) {
      VStack(alignment: .leading, spacing: 3) {
        Text("\(count) waiting on you")
          .font(OwlFont.monoBold)
          .tracking(1.2)
          .textCase(.uppercase)
          .foregroundStyle(Theme.warning)
        Text(item.summary).font(.subheadline.weight(.semibold)).lineLimit(1).foregroundStyle(Theme.foreground)
      }
      Spacer(minLength: 8)
      Button {
        nav.tab = .inbox
      } label: {
        Text("Review")
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Theme.background)
          .padding(.horizontal, 18)
          .frame(height: 44)
          .background(Theme.accent, in: Capsule())
      }
      .buttonStyle(PressStyle())
    }
    .padding(.leading, 16)
    .padding(.trailing, 12)
    .padding(.vertical, 12)
    .owlCard(Theme.warningTint, radius: 20)
  }
}

/// Every owl that is out on the given Macs. Those waiting on the user stay on top; the rest
/// are grouped by project, and by Mac where there are several.
struct AllOwlsView: View {
  let hostIds: [String]
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @State private var filter: Filter = .all
  @State private var attention: AttentionItem?

  enum Filter: Hashable { case all, needsYou, running }

  private struct ProjectGroup: Identifiable {
    let name: String
    let owls: [Roost.Owl]
    var id: String { name }
  }

  var body: some View {
    ScrollView {
      content(hostIds.compactMap { hub.stores[$0] })
    }
    .background(Theme.background)
    .toolbar(.hidden, for: .navigationBar)
    .sheet(item: $attention) { AttentionSheet(item: $0) }
  }

  @ViewBuilder
  private func content(_ stores: [HostStore]) -> some View {
    let roost = Roost(stores: stores)
    let waiting = roost.owls.filter(\.needsYou)
    // An owl can be running and waiting at once; it then shows under both filters.
    let running = roost.owls.filter { $0.worker.isWorking }
    VStack(alignment: .leading, spacing: 12) {
      HStack(alignment: .center, spacing: 10) {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
          Text("Out tonight").displayFont(.largeTitle.weight(.bold), size: 38, relativeTo: .largeTitle)
          Text(verbatim: "\(roost.owls.count)").font(OwlFont.mono(13, relativeTo: .footnote)).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        Spacer(minLength: 8)
        Button {
          dismiss()
        } label: {
          Image(systemName: "xmark")
            .font(.system(size: 14, weight: .bold))
            .foregroundStyle(Theme.foreground)
            .frame(width: 44, height: 44)
            .owlCard(Theme.card, radius: 22, shadow: 2)
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text("Close"))
      }
      SegmentedPills(selection: $filter, options: [
        (.all, Text("All") + Text(verbatim: " \(roost.owls.count)")),
        (.needsYou, Text("Needs You") + Text(verbatim: " \(waiting.count)")),
        (.running, Text("Running") + Text(verbatim: " \(running.count)"))
      ])
      if roost.owls.isEmpty {
        EmptyState(speaker: .dreaming, title: "No owls are out")
      }
      if filter != .running, !waiting.isEmpty {
        SectionLabel("Needs You", color: Theme.warning).padding(.top, 6).padding(.horizontal, 4)
        ForEach(waiting) { owl in
          Button {
            attention = hub.stores[owl.hostId]?.attention.first { item in
              if case .request(_, let worker, _, _, _) = item { return worker.id == owl.worker.id }
              return false
            }
          } label: {
            OwlRow(owl: owl)
          }
          .buttonStyle(PressStyle())
        }
      }
      if filter != .needsYou {
        ForEach(groups(filter == .running ? running : roost.owls.filter { !$0.needsYou }, devices: roost.devices > 1)) { group in
          SectionLabel(verbatim: group.name).padding(.top, 6).padding(.horizontal, 4)
          ForEach(group.owls) { owl in
            NavigationLink(value: WorkerRoute(hostId: owl.hostId, workerId: owl.worker.id)) {
              OwlRow(owl: owl)
            }
            .buttonStyle(PressStyle())
          }
        }
      }
    }
    .padding(.horizontal, 16)
    .padding(.top, 16)
    .padding(.bottom, 24)
  }

  private func groups(_ owls: [Roost.Owl], devices: Bool) -> [ProjectGroup] {
    let none = String(localized: "No project")
    return Dictionary(grouping: owls) { owl in
      let project = owl.project ?? none
      return devices ? "\(hub.host(owl.hostId)?.name ?? "") · \(project)" : project
    }
      .map { ProjectGroup(name: $0.key, owls: $0.value) }
      .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }
}

private struct OwlRow: View {
  let owl: Roost.Owl
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    let pending = hub.stores[owl.hostId]?.pendingRequests(for: owl.worker) ?? []
    HStack(spacing: 12) {
      OwlAvatar(speaker: OwlSpeaker(owl.worker.provider), working: owl.worker.isWorking, size: 40)
      VStack(alignment: .leading, spacing: 6) {
        Text(owl.worker.label).font(.subheadline.weight(.semibold)).lineLimit(1).foregroundStyle(Theme.foreground)
        HStack(spacing: 8) {
          StatusText(owl.worker.stateLabel(pendingRequests: pending.count), tone: owl.worker.tone(pendingRequests: pending.count))
          (Text(RelativeTime.compact(owl.worker.updatedAt)).font(OwlFont.mono)
            + Text(verbatim: pending.first.map { " · \($0.detail.isEmpty ? $0.title : $0.detail)" } ?? ""))
            .font(.footnote)
            .foregroundStyle(Theme.secondary)
            .lineLimit(1)
        }
      }
      Spacer(minLength: 8)
      Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary)
    }
    .padding(.leading, 12)
    .padding(.trailing, 14)
    .padding(.vertical, 12)
    .owlCard(Theme.card, radius: 20, stroke: owl.needsYou ? Theme.moon : nil)
    .contentShape(Rectangle())
  }
}
