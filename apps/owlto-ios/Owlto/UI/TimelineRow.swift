import SwiftUI

/// One entry of a thread's timeline: a message, a Router turn, the workers it sent, or its
/// folded steps. A thread and a single-thread Mac's merged conversation draw entries alike.
struct TimelineRow: View {
  let hostId: String
  let entry: TimelineEntry
  /// Continues the Router's turn of the entry before it.
  var follows = false
  @Binding var expandedSteps: Set<String>
  var quote: (String) -> Void
  var onError: (Error) -> Void
  @Environment(RemoteHub.self) private var hub
  @Environment(\.skin) private var skin

  private var store: HostStore? { hub.stores[hostId] }

  @ViewBuilder
  var body: some View {
    switch entry.kind {
    case .user(let item):
      SpeakerRow(speaker: .user, name: String(localized: "You")) {
        VStack(alignment: .leading, spacing: 6) {
          if let automation = item.automation {
            MessageOriginLabel(systemImage: "clock.arrow.circlepath", text: String(localized: "Automation · \(automation.name)"))
          } else if let github = item.github {
            MessageOriginLabel(systemImage: "arrow.triangle.pull", text: String(localized: "GitHub activity on \(github.label)"), link: URL(string: github.url))
          }
          userBubble(item)
        }
      }
    case .forward(let item):
      SpeakerRow(speaker: .user, name: String(localized: "You")) {
        ForwardedMessage(item: item)
          .messageActions(text: item.text, quote: quote)
      }
    case .peer(let item):
      PeerMessage(item: item, hostId: hostId, onError: onError)
        .messageActions(text: item.text, quote: quote)
        .padding(.leading, 38)
    case .directed(let item):
      let worker = item.workerId.flatMap { store?.worker($0) }
      SpeakerRow(speaker: .user, name: String(localized: "You → \(worker?.label ?? String(localized: "a worker"))")) {
        userBubble(item)
      }
    case .router(let items):
      SpeakerRow(speaker: .router, name: "Router", follows: follows) {
        VStack(alignment: .leading, spacing: 10) {
          ForEach(items) { item in
            if item.kind == .notice {
              Label(item.text, systemImage: "info.circle").font(.footnote).foregroundStyle(Theme.secondary)
            } else if item.isRunning {
              MarkdownText(text: item.text)
            } else {
              // A finished reply takes Copy and Quote, as its desktop action row and selection do.
              MarkdownText(text: item.text)
                .contentShape(Rectangle())
                .messageActions(text: item.text, quote: quote)
            }
          }
        }
      }
    case .dispatch(let workerIds):
      let workers = workerIds.compactMap { store?.worker($0) }.filter { $0.status != .removed }
      if skin == .night {
        // The flight out: a dashed line from the Router down past each worker it sent.
        VStack(alignment: .leading, spacing: 10) {
          SectionLabel(verbatim: String(AttributedString(localized: "Sent ^[\(workers.count) worker](inflect: true)").characters))
          ForEach(workers) { worker in
            DispatchRow(hostId: hostId, worker: worker, pending: store?.pendingRequests(for: worker).count ?? 0, project: store?.project(worker.projectId)?.name)
          }
        }
        .padding(.leading, 18)
        .overlay(alignment: .leading) {
          DashedRail().stroke(Theme.connector, style: StrokeStyle(lineWidth: 2, dash: [5, 5])).frame(width: 2)
        }
        .padding(.leading, 13)
      } else {
        VStack(alignment: .leading, spacing: 2) {
          ForEach(workers) { worker in
            DispatchRow(hostId: hostId, worker: worker, pending: store?.pendingRequests(for: worker).count ?? 0)
          }
        }
        .padding(.leading, 38)
      }
    case .steps(let items):
      StepsRow(items: items, expanded: Binding(
        get: { expandedSteps.contains(entry.id) },
        set: { open in if open { expandedSteps.insert(entry.id) } else { expandedSteps.remove(entry.id) } }
      ))
      .padding(.leading, 38)
    }
  }

  /// A message the user wrote: its files above the text, as the desktop shows them.
  private func userBubble(_ item: Item) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      if let files = item.attachments, !files.isEmpty {
        MessageAttachmentChips(attachments: files)
      }
      if !item.text.isEmpty {
        UserMessageText(text: item.text)
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .owlCard(Theme.userBubble, radius: skin == .night ? 20 : 12, shadow: 0)
          .messageActions(text: item.text, quote: quote)
      }
    }
  }

}
