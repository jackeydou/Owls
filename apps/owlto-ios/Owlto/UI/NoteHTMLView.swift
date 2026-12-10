import SwiftUI
import UIKit
import WebKit

/// The note a Markdown view is showing, so a `::html` line can load that note's own files.
/// Absent (nil) everywhere else, such as messages, which keep a stand-in card.
struct NoteAssetsScope: Equatable {
  /// The note's frontmatter id; nil for a note without one.
  let noteId: String?
  /// The iCloud `Notes` folder the note is in.
  let notesFolder: URL
}

extension EnvironmentValues {
  @Entry var noteAssets: NoteAssetsScope?
}

/// A note directive drawn as a block. In a note, `::html{src=…}` shows the note's own page in
/// a web view that runs like the Mac's sandboxed frame (`NoteHTMLWebView`); in a message, or
/// when the line names no page, it is a card that says so. `::app{id=…}` is always a card:
/// mini apps run only in Owlto on the Mac.
struct NoteDirectiveBlock: View {
  let directive: NoteDirective
  @Environment(\.noteAssets) private var scope
  @State private var reloads = 0

  var body: some View {
    if directive.name == "app" {
      NoteAppCard(directive: directive)
    } else {
      page
    }
  }

  @ViewBuilder private var page: some View {
    let source = directive.attributes["src"] ?? ""
    let label = directive.attributes["title"].flatMap { $0.isEmpty ? nil : $0 } ?? (source.isEmpty ? String(localized: "HTML page") : source)
    let url = scope?.noteId.flatMap { NoteAssets.url(noteId: $0, path: source) }
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 6) {
        Image(systemName: "doc.richtext")
        Text(verbatim: label).lineLimit(1).truncationMode(.tail)
        Spacer(minLength: 0)
        if url != nil {
          Button {
            reloads += 1
          } label: {
            Image(systemName: "arrow.clockwise")
              .font(.caption.weight(.medium))
              .frame(width: 32, height: 28)
              .contentShape(Rectangle())
          }
          .buttonStyle(PressStyle())
          .accessibilityLabel(Text("Reload page"))
        }
      }
      .font(.caption)
      .foregroundStyle(Theme.tertiary)
      .frame(minHeight: 28)
      if let scope, let noteId = scope.noteId, let url {
        NoteHTMLFrame(
          url: url,
          noteId: noteId,
          notesFolder: scope.notesFolder,
          title: label,
          height: NoteAssets.frameHeight(directive.attributes["height"])
        )
        .id(reloads)
      } else {
        Text(note)
          .font(.footnote)
          .foregroundStyle(Theme.secondary)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .padding(.horizontal, 10)
    .padding(.top, 4)
    .padding(.bottom, 10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Theme.code, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
  }

  private var note: LocalizedStringKey {
    guard let scope else { return "Open this note on your Mac to see the page." }
    if scope.noteId == nil { return "This note has no id yet, so it has no files folder." }
    return (directive.attributes["src"] ?? "").isEmpty
      ? "Add src=\"page.html\" naming a file in this note's files folder."
      : "src must name a file in this note's files folder, such as \"page.html\"."
  }
}

/// An `::app{id=…}` line: a card naming the mini app. The phone cannot open mini apps, so it
/// says where the app runs instead of offering a button.
private struct NoteAppCard: View {
  let directive: NoteDirective

  var body: some View {
    let title = [directive.attributes["title"], directive.attributes["id"]]
      .compactMap { $0 }
      .first { !$0.isEmpty }
    HStack(spacing: 10) {
      Image(systemName: "sparkles")
        .font(.body)
        .frame(width: 28, height: 28)
        .background(Theme.code, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
      VStack(alignment: .leading, spacing: 2) {
        if let title {
          Text(verbatim: title).font(.subheadline.weight(.semibold)).lineLimit(1)
        } else {
          Text("Mini app").font(.subheadline.weight(.semibold))
        }
        Text("Opens in Owlto on your Mac.")
          .font(.caption)
          .foregroundStyle(Theme.secondary)
      }
      Spacer(minLength: 0)
    }
    .padding(10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).stroke(Theme.code, lineWidth: 1))
    .accessibilityElement(children: .combine)
  }
}

/// The page itself, at the directive's height until the page reports its own.
private struct NoteHTMLFrame: View {
  let url: URL
  let noteId: String
  let notesFolder: URL
  let title: String
  let height: Int
  @State private var fitted: Int?
  @State private var failed = false

  var body: some View {
    ZStack {
      NoteHTMLWebView(url: url, noteId: noteId, notesFolder: notesFolder, fitted: $fitted, failed: $failed)
        .opacity(failed ? 0 : 1)
        .accessibilityLabel(Text(verbatim: title))
      if failed {
        Text("This page could not be loaded. It may still be downloading from iCloud.")
          .font(.footnote)
          .foregroundStyle(Theme.secondary)
          .multilineTextAlignment(.center)
          .padding(16)
      }
    }
    .frame(height: CGFloat(failed ? NoteAssets.frameMinHeight : (fitted ?? height)))
    .frame(maxWidth: .infinity)
    // The page keeps its own colors, as it would in a browser; a white page reads as a card.
    .background(Color.white)
    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(Theme.border, lineWidth: 1))
    .animation(.easeOut(duration: 0.12), value: fitted)
  }
}

/// A WKWebView set up like the Mac's note frame (`docs/NOTE_DIRECTIVES.md`, Isolation): its
/// own non-persistent data store, files only from this note's folder through
/// `NoteAssetSchemeHandler`, the same CSP on every response, a content rule list that allows
/// only https/wss to hosts that are not this device or the local network, no popups, and
/// navigation kept on the note's own files. The page's height comes back through a message
/// handler in a content world of its own, so the page cannot reach it.
private struct NoteHTMLWebView: UIViewRepresentable {
  let url: URL
  let noteId: String
  let notesFolder: URL
  @Binding var fitted: Int?
  @Binding var failed: Bool

  static let heightMessage = "owltoNoteFrameHeight"
  private static let world = WKContentWorld.world(name: "OwltoNoteFrame")

  func makeCoordinator() -> Coordinator { Coordinator(noteId: noteId) }

  func makeUIView(context: Context) -> WKWebView {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.setURLSchemeHandler(NoteAssetSchemeHandler(noteId: noteId, notesFolder: notesFolder), forURLScheme: NoteAssets.scheme)
    configuration.allowsInlineMediaPlayback = true
    configuration.dataDetectorTypes = []
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
    configuration.preferences.isFraudulentWebsiteWarningEnabled = false
    let controller = configuration.userContentController
    controller.addUserScript(WKUserScript(source: Self.noRTC, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page))
    controller.addUserScript(WKUserScript(source: Self.heightScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: Self.world))
    controller.add(context.coordinator, contentWorld: Self.world, name: Self.heightMessage)

    let view = WKWebView(frame: .zero, configuration: configuration)
    view.navigationDelegate = context.coordinator
    view.uiDelegate = context.coordinator
    view.allowsLinkPreview = false
    view.isOpaque = false
    view.backgroundColor = .white
    view.scrollView.backgroundColor = .white
    view.scrollView.contentInsetAdjustmentBehavior = .never
    // The frame fits the page, so the note's own scroll view does the scrolling.
    view.scrollView.bounces = false
    #if DEBUG
    view.isInspectable = true
    #endif
    context.coordinator.view = view
    context.coordinator.onHeight = { height in fitted = height }
    context.coordinator.onFailure = { failed = true }
    let url = url
    Task { @MainActor in
      // Nothing loads until the rule list is in place; without it, nothing loads at all.
      guard let rules = await NoteNetworkRules.shared.list() else {
        failed = true
        return
      }
      controller.add(rules)
      view.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
    }
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {}

  static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
    view.stopLoading()
    view.configuration.userContentController.removeAllScriptMessageHandlers()
  }

  /// Posts the page's content height, as the script the Mac appends to every page does.
  private static let heightScript = """
  (() => {
    let last = 0
    const post = () => {
      const h = Math.ceil(document.documentElement.getBoundingClientRect().height)
      if (h !== last) { last = h; window.webkit.messageHandlers.\(heightMessage).postMessage(h) }
    }
    post()
    addEventListener('load', post)
    new ResizeObserver(post).observe(document.documentElement)
  })()
  """

  /// CSP does not govern WebRTC and the rule list does not see it, so a page could still reach
  /// a STUN/TURN server; take the constructors away before the page's scripts run.
  private static let noRTC = """
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceCandidate', 'RTCSessionDescription']) {
    try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }) } catch {}
  }
  """

  final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let noteId: String
    weak var view: WKWebView?
    var onHeight: (Int) -> Void = { _ in }
    var onFailure: () -> Void = {}

    init(noteId: String) {
      self.noteId = noteId
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard message.name == NoteHTMLWebView.heightMessage, message.frameInfo.isMainFrame,
            let number = message.body as? NSNumber else { return }
      let value = number.doubleValue
      guard value.isFinite else { return }
      onHeight(min(NoteAssets.frameMaxHeight, max(NoteAssets.frameMinHeight, Int(value.rounded(.up)))))
    }

    /// The page stays on its own note's files. A link the user taps to an https page opens
    /// in the browser; every other way off the page is refused.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
      guard let url = action.request.url else { return decisionHandler(.cancel) }
      if url.scheme?.lowercased() == NoteAssets.scheme, url.host?.lowercased() == noteId {
        return decisionHandler(.allow)
      }
      if url.absoluteString == "about:blank", action.targetFrame?.isMainFrame == false {
        return decisionHandler(.allow)
      }
      if action.navigationType == .linkActivated, url.scheme?.lowercased() == "https" {
        UIApplication.shared.open(url)
      }
      decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
      if response.isForMainFrame, let http = response.response as? HTTPURLResponse, http.statusCode != 200 {
        onFailure()
        return decisionHandler(.cancel)
      }
      decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
      onFailure()
    }

    /// No popups: `window.open` and `target=_blank` get nothing.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
      nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
      webView.reload()
    }
  }
}

/// Serves `owlto-note-asset://<noteId>/<path>` to one web view, for one note: GET only, files
/// inside that note's folder, by known type, up to 32 MB, each with the note page CSP. Anything
/// else is a 404 that names nothing on disk (`CardService.serveAsset` on the Mac).
final class NoteAssetSchemeHandler: NSObject, WKURLSchemeHandler {
  private let noteId: String
  private let notesFolder: URL
  private var running: [ObjectIdentifier: Task<Void, Never>] = [:]

  init(noteId: String, notesFolder: URL) {
    self.noteId = noteId
    self.notesFolder = notesFolder
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    let key = ObjectIdentifier(task)
    let request = task.request
    guard let url = request.url, request.httpMethod == nil || request.httpMethod == "GET",
          let parsed = NoteAssets.request(url, noteId: noteId) else {
      Self.notFound(task)
      return
    }
    let noteId = noteId
    let notesFolder = notesFolder
    running[key] = Task { @MainActor [weak self] in
      let data = try? await Task.detached {
        try await NoteAssets.read(notesFolder: notesFolder, noteId: noteId, segments: parsed.segments)
      }.value
      // A task WebKit has stopped must not hear from us again.
      guard let self, self.running.removeValue(forKey: key) != nil, !Task.isCancelled else { return }
      guard let data else {
        Self.notFound(task)
        return
      }
      let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: NoteAssets.headers(contentType: parsed.type))!
      task.didReceive(response)
      task.didReceive(data)
      task.didFinish()
    }
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
    running.removeValue(forKey: ObjectIdentifier(task))?.cancel()
  }

  private static func notFound(_ task: WKURLSchemeTask) {
    let url = task.request.url ?? URL(string: "\(NoteAssets.scheme)://invalid/")!
    let response = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: NoteAssets.headers(contentType: "text/plain; charset=utf-8"))!
    task.didReceive(response)
    task.didReceive(Data("Not found".utf8))
    task.didFinish()
  }
}

/// The content rule list every note page loads under: the Mac's `guardNoteNetwork` as far as
/// WebKit's rule lists can say it. Everything is blocked, then the note's own scheme, `data:`,
/// `blob:`, and https/wss are let through, then https/wss to this device or the local network
/// are blocked again: `localhost`, `*.localhost`, `*.local`, `*.internal`, single-label names,
/// and loopback, private, link-local, carrier-grade NAT, benchmark, multicast, and IPv6 local
/// literals. Rules match the URL only, so a public name that resolves to a private address
/// (such as `localtest.me`) is not caught, unlike on the Mac.
@MainActor
final class NoteNetworkRules {
  static let shared = NoteNetworkRules()
  private static let identifier = "owlto-note-network-v1"
  private var compiled: Task<WKContentRuleList?, Never>?

  func list() async -> WKContentRuleList? {
    if let compiled { return await compiled.value }
    let task = Task { @MainActor () -> WKContentRuleList? in
      guard let store = WKContentRuleListStore.default() else { return nil }
      return try? await store.compileContentRuleList(forIdentifier: Self.identifier, encodedContentRuleList: Self.json)
    }
    compiled = task
    let list = await task.value
    if list == nil { compiled = nil }
    return list
  }

  /// Host patterns that never leave this device or the local network, after the scheme and
  /// any user info. WebKit's rule regexes have no `|`, so each alternative is its own rule.
  static let localHosts: [String] = [
    #"localhost\.?[:/]"#,
    #"[^/:]*\.localhost\.?[:/]"#,
    #"[^/:]*\.local\.?[:/]"#,
    #"[^/:]*\.internal\.?[:/]"#,
    #"[^/:.\[]+\.?[:/]"#,
    #"0\.[0-9]+\.[0-9]+\.[0-9]+[:/]"#,
    #"10\.[0-9]+\.[0-9]+\.[0-9]+[:/]"#,
    #"127\.[0-9]+\.[0-9]+\.[0-9]+[:/]"#,
    #"169\.254\.[0-9]+\.[0-9]+[:/]"#,
    #"172\.1[6-9]\.[0-9]+\.[0-9]+[:/]"#,
    #"172\.2[0-9]\.[0-9]+\.[0-9]+[:/]"#,
    #"172\.3[01]\.[0-9]+\.[0-9]+[:/]"#,
    #"192\.168\.[0-9]+\.[0-9]+[:/]"#,
    #"198\.1[89]\.[0-9]+\.[0-9]+[:/]"#,
    #"100\.6[4-9]\.[0-9]+\.[0-9]+[:/]"#,
    #"100\.[7-9][0-9]\.[0-9]+\.[0-9]+[:/]"#,
    #"100\.1[01][0-9]\.[0-9]+\.[0-9]+[:/]"#,
    #"100\.12[0-7]\.[0-9]+\.[0-9]+[:/]"#,
    #"22[4-9]\.[0-9]+\.[0-9]+\.[0-9]+[:/]"#,
    #"2[3-5][0-9]\.[0-9]+\.[0-9]+\.[0-9]+[:/]"#,
    #"\[::1?\]"#,
    #"\[::ffff:"#,
    #"\[f[cd]"#,
    #"\[fe[89ab]"#,
    #"\[ff"#,
  ]

  static var rules: [[String: Any]] {
    func rule(_ filter: String, _ action: String) -> [String: Any] {
      ["trigger": ["url-filter": filter], "action": ["type": action]]
    }
    var rules = [rule(".*", "block")]
    for allowed in ["^https://", "^wss://", "^\(NoteAssets.scheme):", "^data:", "^blob:", "^about:blank"] {
      rules.append(rule(allowed, "ignore-previous-rules"))
    }
    for scheme in ["https", "wss"] {
      for host in localHosts {
        rules.append(rule("^\(scheme)://([^/@]*@)?\(host)", "block"))
      }
    }
    return rules
  }

  static var json: String {
    let data = try! JSONSerialization.data(withJSONObject: rules, options: [.sortedKeys])
    return String(decoding: data, as: UTF8.self)
  }
}
