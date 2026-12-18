import SwiftUI

/// A single-thread Mac's conversations in one row above its list: the main conversation, its
/// channels in the order they were made, and + for a new channel, as the Channels section of
/// the Mac's sidebar. Tapping the channel shown opens its menu (rename, instructions, archive,
/// delete), the … menu by a channel's name on the Mac. A channel's name is typed in its pill,
/// for a new channel and a rename alike.
struct ChannelStrip: View {
  let store: HostStore
  /// The channel shown, or nil for the main conversation.
  let selected: String?
  var pick: (String?) -> Void
  var onError: (Error) -> Void
  @Environment(RemoteHub.self) private var hub
  @Environment(\.skin) private var skin
  /// The pill whose name is being typed.
  @State private var naming: Naming?
  /// The channel whose instructions are open.
  @State private var instructions: Router?
  /// The channel waiting for the user to confirm its deletion.
  @State private var deleting: Router?

  enum Naming: Equatable {
    case new
    case rename(String)
  }

  private var hostId: String { store.deviceId }

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 4) {
          Button {
            pick(nil)
          } label: {
            ChannelPill(selected: selected == nil) { Text("Thread") }
          }
          .buttonStyle(PressStyle())
          .accessibilityAddTraits(selected == nil ? .isSelected : [])
          ForEach(store.channels) { channel in
            pill(channel).id(channel.id)
          }
          if naming == .new {
            ChannelNameField(initial: "", save: create, close: { naming = nil }, onError: onError)
              .id(Self.newId)
          } else {
            Button {
              naming = .new
            } label: {
              Image(systemName: "plus")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(Theme.secondary)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(Text("New channel"))
          }
        }
        .padding(.horizontal, 16)
      }
      // The row runs to the screen's edges, past the head's padding.
      .padding(.horizontal, -16)
      .onAppear {
        if let selected { proxy.scrollTo(selected, anchor: .center) }
      }
      .onChange(of: naming) { _, now in
        guard let now else { return }
        withAnimation {
          switch now {
          case .new: proxy.scrollTo(Self.newId, anchor: .trailing)
          case .rename(let id): proxy.scrollTo(id, anchor: .center)
          }
        }
      }
    }
    .sheet(item: $instructions) { channel in
      ChannelInstructionsSheet(hostId: hostId, channel: channel) { store.apply(.router($0)) }
        .environment(hub)
        .environment(\.skin, skin)
    }
    .confirmationDialog(
      deleting.map { Text("Delete #\($0.channel?.name ?? "")?") } ?? Text(verbatim: ""),
      isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
      titleVisibility: .visible,
      presenting: deleting
    ) { channel in
      Button("Delete channel", role: .destructive) {
        Task { await delete(channel) }
      }
    } message: { _ in
      Text("Its threads are deleted with it. To keep them, archive the channel instead.")
    }
  }

  private static let newId = "new-channel"

  @ViewBuilder
  private func pill(_ channel: Router) -> some View {
    let name = channel.channel?.name ?? ""
    if naming == .rename(channel.id) {
      ChannelNameField(initial: name, save: { try await rename(channel, $0) }, close: { naming = nil }, onError: onError)
    } else if channel.id == selected {
      Menu {
        Button("Rename channel") { naming = .rename(channel.id) }
        Button("Instructions") { instructions = channel }
        Divider()
        Button("Archive") { Task { await archive(channel) } }
        Button("Delete", role: .destructive) { deleting = channel }
      } label: {
        ChannelPill(selected: true) {
          HStack(spacing: 5) {
            ChannelName(name: name)
            Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Theme.secondary)
          }
        }
      }
      .accessibilityLabel(Text(verbatim: "#\(name)"))
      .accessibilityHint(Text("More actions for #\(name)"))
      .accessibilityAddTraits(.isSelected)
    } else {
      let waiting = store.channelNeedsAttention(channel.id)
      Button {
        pick(channel.id)
      } label: {
        ChannelPill(selected: false) {
          HStack(spacing: 5) {
            ChannelName(name: name)
            if waiting { Circle().fill(Theme.moon).frame(width: 6, height: 6) }
          }
        }
      }
      .buttonStyle(PressStyle())
      .accessibilityLabel(Text(verbatim: "#\(name)"))
      .accessibilityValue(waiting ? Text("Waiting on you") : Text(verbatim: ""))
    }
  }

  /// Makes the channel and opens it. The Mac's reply is the channel, so it shows before the
  /// Mac's event lists it.
  private func create(_ name: String) async throws {
    let greeting = String(localized: "Hello, here in channels we can focus on specific topics or work streams. What would you like to do here?")
    let channel: Router = try await hub.request(hostId, "createChannel", ["name": name, "greeting": greeting])
    store.apply(.router(channel))
    pick(channel.id)
  }

  private func rename(_ channel: Router, _ name: String) async throws {
    let renamed: Router = try await hub.request(hostId, "updateChannel", ["routerId": channel.id, "name": name])
    store.apply(.router(renamed))
  }

  /// Archives the channel with its threads, as on the Mac, and goes back to the main
  /// conversation.
  private func archive(_ channel: Router) async {
    do {
      try await hub.perform(hostId, "archiveThread", ["routerId": channel.id, "archived": true])
      pick(nil)
    } catch {
      onError(error)
    }
  }

  /// Deletes the channel with its threads. The Mac refuses while one of them is working.
  private func delete(_ channel: Router) async {
    do {
      // `deleteChannel` takes the bare router id, like `interruptRouter`.
      try await hub.perform(hostId, "deleteChannel", channel.id)
      pick(nil)
    } catch {
      onError(error)
    }
  }
}

/// A pill in the channel row: the one shown has a card behind it; the text keeps one color,
/// as sidebar items do on the Mac.
private struct ChannelPill<Content: View>: View {
  let selected: Bool
  @ViewBuilder var content: Content

  var body: some View {
    content
      .font(.subheadline.weight(selected ? .semibold : .medium))
      .foregroundStyle(Theme.foreground)
      .lineLimit(1)
      .padding(.horizontal, 14)
      .frame(minHeight: 36)
      .background {
        if selected { Capsule().fill(Theme.card) }
      }
      .contentShape(Capsule())
      .frame(minHeight: 44)
  }
}

private struct ChannelName: View {
  let name: String

  var body: some View {
    HStack(spacing: 4) {
      Text(verbatim: "#").foregroundStyle(Theme.secondary)
      Text(verbatim: name)
    }
  }
}

/// A channel's name typed in place. Return or leaving the field saves it; an empty or
/// unchanged name drops the edit, as `NewChannelRow` on the Mac.
private struct ChannelNameField: View {
  let initial: String
  var save: (String) async throws -> Void
  var close: () -> Void
  var onError: (Error) -> Void
  @State private var name: String
  @State private var done = false
  @State private var busy = false
  @FocusState private var focused: Bool

  /// `CHANNEL_NAME_LIMIT` on the desktop.
  private static let limit = 60

  init(initial: String, save: @escaping (String) async throws -> Void, close: @escaping () -> Void, onError: @escaping (Error) -> Void) {
    self.initial = initial
    self.save = save
    self.close = close
    self.onError = onError
    _name = State(initialValue: initial)
  }

  var body: some View {
    HStack(spacing: 4) {
      Text(verbatim: "#").foregroundStyle(Theme.secondary)
      TextField("Channel name", text: $name, prompt: Text("e.g. Weekly report"))
        .focused($focused)
        .submitLabel(.done)
        .autocorrectionDisabled()
        .onSubmit(finish)
        .disabled(busy)
        .frame(width: 150)
      if busy { ProgressView().controlSize(.mini) }
    }
    .font(.subheadline.weight(.semibold))
    .foregroundStyle(Theme.foreground)
    .padding(.horizontal, 14)
    .frame(minHeight: 36)
    .owlCard(Theme.background, radius: 18, stroke: Theme.border, shadow: 0)
    .frame(minHeight: 44)
    .task { focused = true }
    .onChange(of: focused) { _, now in
      if !now { finish() }
    }
    .onChange(of: name) { _, now in
      if now.count > Self.limit { name = String(now.prefix(Self.limit)) }
    }
  }

  /// Return and the focus leaving that follows it must not save twice.
  private func finish() {
    guard !done else { return }
    done = true
    let value = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !value.isEmpty, value != initial else { return close() }
    busy = true
    Task {
      do {
        try await save(value)
      } catch {
        onError(error)
      }
      close()
    }
  }
}

/// A channel's instructions as the user edits them by hand, as the Mac's instructions dialog.
/// Saving them empty lets the channel's message router ask again.
struct ChannelInstructionsSheet: View {
  let hostId: String
  let channel: Router
  var saved: (Router) -> Void
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @Environment(\.skin) private var skin
  @State private var text: String
  @State private var error: String?

  /// `CHANNEL_INSTRUCTIONS_LIMIT` on the desktop.
  private static let limit = 8000

  init(hostId: String, channel: Router, saved: @escaping (Router) -> Void) {
    self.hostId = hostId
    self.channel = channel
    self.saved = saved
    _text = State(initialValue: channel.channel?.instructions ?? "")
  }

  var body: some View {
    NavigationStack {
      ZStack(alignment: .topLeading) {
        TextEditor(text: $text)
          .font(.body)
          .scrollContentBackground(.hidden)
          .padding(.horizontal, 15)
          .padding(.top, 8)
          .accessibilityLabel(Text("Instructions"))
        if text.isEmpty {
          Text("What this channel is for and how Owlto should work in it. Leave empty and Owlto asks you in the channel.")
            .font(.body)
            .foregroundStyle(Theme.tertiary)
            .padding(.horizontal, 20)
            .padding(.top, 16)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
      }
      .background(Theme.background)
      .tint(skin == .doodle ? Theme.doodleAmber : nil)
      .navigationTitle(Text("Instructions for #\(channel.channel?.name ?? "")"))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          AsyncButton(action: save, onError: { error = describe($0) }) { Text("Save").fontWeight(.semibold) }
        }
      }
      .errorToast($error)
    }
    .interactiveDismissDisabled(text != (channel.channel?.instructions ?? ""))
    .onChange(of: text) { _, now in
      if now.count > Self.limit { text = String(now.prefix(Self.limit)) }
    }
  }

  private func save() async throws {
    let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let updated: Router = try await hub.request(hostId, "updateChannel", ["routerId": channel.id, "instructions": value])
    saved(updated)
    dismiss()
  }
}
