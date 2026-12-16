import SwiftUI

/// A thread not started yet: what the dock's + opens, with no question asked first. It starts
/// on the Mac the app shows, which the placeholder names. The first message creates the
/// thread on that Mac and sends itself there; from then on the thread belongs to that Mac.
struct NewThreadView: View {
  var created: (ThreadRoute) -> Void
  @Environment(RemoteHub.self) private var hub
  @Environment(AppNav.self) private var nav
  @State private var draft = ""
  @State private var attachments: [PendingAttachment] = []
  @State private var error: String?
  @State private var fold: FoldBelow?
  /// The thread the first try created, so trying again after the message failed to send
  /// does not leave an empty thread behind.
  @State private var made: ThreadRoute?

  var body: some View {
    ScrollView {
      EmptyState(title: "Say what you need", message: "The Router splits the work and sends workers to your projects. Their results come back here.")
        .padding(.horizontal, 16)
        .padding(.top, 40)
    }
    .scrollDismissesKeyboard(.interactively)
    .bottomBar {
      VStack(spacing: 0) {
        if let fold { Color.clear.frame(height: fold.hinge) }
        Composer(
          text: $draft,
          placeholder: placeholder,
          sendLabel: "Send to the Router",
          send: send,
          onError: { error = describe($0) },
          attachments: $attachments,
          quotes: nil
        )
      }
      .frame(height: fold?.below, alignment: .top)
    }
    .onGeometryChange(for: FoldBelow?.self, of: FoldBelow.of) { fold = $0 }
    .background(Theme.background)
    .navigationTitle("New thread")
    .navigationBarTitleDisplayMode(.inline)
    .deviceHeader(hostId: hub.selectedHost?.deviceId ?? "")
    .errorToast($error)
  }

  private var placeholder: LocalizedStringKey {
    guard let name = hub.selectedHost?.name else { return "Message the Router…" }
    return "Message \(name)…"
  }

  private func send() async throws {
    let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty || !attachments.isEmpty, let hostId = hub.selectedHost?.deviceId else { return }
    nav.creatingThread = true
    defer { nav.creatingThread = false }
    let route: ThreadRoute
    if let made, made.hostId == hostId {
      route = made
    } else {
      // A thread with no project, so the Router names a project for each worker it sends.
      let router: Router = try await hub.request(hostId, "createThread", ["projectId": NSNull()])
      route = ThreadRoute(hostId: hostId, routerId: router.id)
      made = route
    }
    let staged = try await PendingAttachment.stage(attachments, hub: hub, hostId: hostId)
    var params: [String: Any] = ["routerId": route.routerId, "commandId": UUID().uuidString.lowercased(), "text": text]
    if !staged.isEmpty { params["attachments"] = staged }
    try await hub.sendRouter(hostId, params)
    draft = ""
    attachments = []
    created(route)
  }
}
