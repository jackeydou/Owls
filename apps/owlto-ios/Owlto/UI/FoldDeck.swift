import SwiftUI

/// What a thread keeps below the fold when an iPhone Duo is half open and turned, under the
/// composer: the requests waiting on the user (another Mac's asks among them), answerable
/// where they stand, the asks the thread sent other Macs with their tracks, and the workers
/// the thread sent out. The conversation stays above the hinge.
struct FoldDeck: View {
  let hostId: String
  let routerId: String
  let waiting: [AttentionItem]
  var open: (AttentionItem) -> Void
  var onError: (String) -> Void
  @Environment(RemoteHub.self) private var hub

  var body: some View {
    let store = hub.stores[hostId]
    let workers = store?.workers(in: routerId) ?? []
    let sent = hub.outgoingAsks(hostId: hostId, routerId: routerId)
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        ForEach(waiting) { item in
          DecisionCard(item: item, showsOwl: false, open: { open(item) }, onError: onError)
        }
        if !sent.isEmpty {
          SectionLabel(verbatim: String(AttributedString(localized: "Sent ^[\(sent.count) request](inflect: true)").characters))
            .padding(.horizontal, 4)
          ForEach(sent) { link in
            PeerRequestCard(
              toDeviceId: link.toDeviceId,
              text: link.title,
              status: link.status,
              open: PeerMessage.route(link, to: link.toDeviceId, hub: hub),
              compact: true
            )
          }
        }
        if !workers.isEmpty {
          SectionLabel(verbatim: String(AttributedString(localized: "Sent ^[\(workers.count) worker](inflect: true)").characters))
            .padding(.horizontal, 4)
          ForEach(workers) { worker in
            DispatchRow(hostId: hostId, worker: worker, pending: store?.pendingRequests(for: worker).count ?? 0, project: store?.project(worker.projectId)?.name)
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.top, 4)
      .padding(.bottom, 16)
    }
  }
}
