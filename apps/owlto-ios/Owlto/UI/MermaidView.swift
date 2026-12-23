import SwiftUI
import UIKit
import WebKit

/// A ```mermaid fence drawn as its diagram with Pele, the renderer the Mac uses
/// (`app/MermaidDiagram.tsx`). Pele is JavaScript, so the diagram is drawn in a small web view
/// that loads nothing: the bundled `Mermaid/pele.global.js` and the diagram text are all it
/// gets. A diagram Pele cannot draw shows its code with a one-line note, as on the Mac.
struct MermaidBlockView: View {
  let code: String
  @State private var showSource = false
  @State private var failed = false
  @State private var height: CGFloat?
  @State private var copied = false
  @Environment(\.colorScheme) private var colorScheme

  var body: some View {
    let sourceVisible = failed || showSource
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 2) {
        Text("Diagram").font(.caption).foregroundStyle(Theme.tertiary)
        Spacer(minLength: 0)
        if !failed {
          headerButton(showSource ? "point.3.connected.trianglepath.dotted" : "chevron.left.forwardslash.chevron.right") {
            showSource.toggle()
          }
          .accessibilityLabel(showSource ? Text("Show diagram") : Text("Show code"))
        }
        headerButton(copied ? "checkmark" : "doc.on.doc", tint: copied ? Theme.success : Theme.tertiary, action: copy)
          .accessibilityLabel(copied ? Text("Copied") : Text("Copy code"))
      }
      .padding(.leading, 12)
      .padding(.trailing, 4)
      .padding(.top, 4)
      ZStack(alignment: .top) {
        // The web view stays alive behind the code, so switching back needs no redraw.
        MermaidWebView(code: code, palette: MermaidPalette.css(dark: colorScheme == .dark), height: $height, failed: $failed)
          .frame(height: sourceVisible ? 0 : (height ?? 120))
          .frame(maxWidth: .infinity)
          .opacity(sourceVisible || height == nil ? 0 : 1)
          .accessibilityLabel(Text("Diagram"))
          .accessibilityHidden(sourceVisible)
        if sourceVisible {
          VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
              Text(verbatim: code)
                .font(.footnote.monospaced())
                .foregroundStyle(Theme.foreground)
                .textSelection(.enabled)
                .padding(.horizontal, 12)
            }
            if failed {
              Text("Could not draw this diagram. Showing its code.")
                .font(.caption)
                .foregroundStyle(Theme.secondary)
                .padding(.horizontal, 12)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      }
      .padding(.bottom, 10)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .owlCard(Theme.code, radius: 8, stroke: Theme.border, shadow: 0)
    .animation(.easeOut(duration: 0.12), value: height)
  }

  private func headerButton(_ symbol: String, tint: Color = Theme.tertiary, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Image(systemName: symbol)
        .font(.caption.weight(.medium))
        .foregroundStyle(tint)
        .frame(width: 28, height: 24)
        .contentShape(Rectangle())
    }
    .buttonStyle(.borderless)
  }

  private func copy() {
    UIPasteboard.general.string = code
    copied = true
    Task {
      try? await Task.sleep(nanoseconds: 1_500_000_000)
      copied = false
    }
  }
}

/// Pele's `--pele-*` colors from the phone's theme, the way `app/mermaid.css` maps the
/// desktop tokens.
enum MermaidPalette {
  static func css(dark: Bool) -> String {
    let traits = UITraitCollection(userInterfaceStyle: dark ? .dark : .light)
    func value(_ color: Color) -> String { rgba(UIColor(color).resolvedColor(with: traits)) }
    func mix(_ color: Color, _ alpha: CGFloat) -> String {
      rgba(UIColor(color).resolvedColor(with: traits).withAlphaComponent(alpha))
    }
    let pairs: [(String, String)] = [
      ("--pele-bg", "transparent"),
      ("--pele-fg", value(Theme.foreground)),
      ("--pele-fg-on-light", "#1a1c1f"),
      ("--pele-fg-on-dark", "#ffffff"),
      ("--pele-muted", value(Theme.secondary)),
      ("--pele-line", mix(Theme.foreground, 0.55)),
      ("--pele-surface", value(Theme.elevated)),
      ("--pele-surface-alt", mix(Theme.foreground, 0.04)),
      ("--pele-border", value(Theme.border)),
      ("--pele-accent", value(Theme.link)),
      ("--pele-critical", value(Theme.danger)),
      ("--pele-error", value(Theme.danger)),
      ("--pele-radius", "4px"),
    ]
    return pairs.map { "\($0.0): \($0.1);" }.joined(separator: " ")
  }

  private static func rgba(_ color: UIColor) -> String {
    var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
    color.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
    let channel = { (value: CGFloat) in Int((min(max(value, 0), 1) * 255).rounded()) }
    return "rgba(\(channel(red)), \(channel(green)), \(channel(blue)), \(String(format: "%.3f", alpha)))"
  }
}

/// The web view that draws one diagram. Its page is a fixed shell with a CSP that allows no
/// network, no frames, and no navigation; the diagram text arrives as a script argument, never
/// as markup. The drawn height comes back through a message handler in a content world of its
/// own.
private struct MermaidWebView: UIViewRepresentable {
  let code: String
  let palette: String
  @Binding var height: CGFloat?
  @Binding var failed: Bool

  static let message = "owltoMermaid"
  private static let world = WKContentWorld.world(name: "OwltoMermaid")
  /// Matches the Mac, so diagram labels read like the message around them.
  private static let fontSize = 14
  private static let maxHeight: CGFloat = 4000

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> WKWebView {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.dataDetectorTypes = []
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
    configuration.preferences.isFraudulentWebsiteWarningEnabled = false
    configuration.userContentController.add(context.coordinator, contentWorld: Self.world, name: Self.message)

    let view = WKWebView(frame: .zero, configuration: configuration)
    view.navigationDelegate = context.coordinator
    view.isOpaque = false
    view.backgroundColor = .clear
    view.scrollView.backgroundColor = .clear
    view.scrollView.isScrollEnabled = false
    view.scrollView.contentInsetAdjustmentBehavior = .never
    view.allowsLinkPreview = false
    #if DEBUG
    view.isInspectable = true
    #endif
    context.coordinator.onHeight = { value in height = min(Self.maxHeight, max(24, value)) }
    context.coordinator.onFailure = { failed = true }
    context.coordinator.pending = (code, palette)
    guard let shell = Self.shell else {
      failed = true
      return view
    }
    view.loadHTMLString(shell, baseURL: nil)
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {
    context.coordinator.update(view, code: code, palette: palette)
  }

  static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
    view.stopLoading()
    view.configuration.userContentController.removeAllScriptMessageHandlers()
  }

  /// The page, built once: Pele inlined, the drawing function, and a height observer that
  /// posts to the isolated world.
  private static let shell: String? = {
    guard let url = Bundle.main.url(forResource: "pele.global", withExtension: "js"),
          let pele = try? String(contentsOf: url, encoding: .utf8) else { return nil }
    return """
    <!doctype html><html><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; frame-src 'none'">
    <style>
    html, body { margin: 0; padding: 0; background: transparent; -webkit-text-size-adjust: 100%; }
    #diagram { --pele-font: -apple-system, system-ui, sans-serif; font-family: -apple-system, system-ui, sans-serif; padding: 6px 12px 0; }
    #diagram svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
    </style></head><body><div id="diagram"></div>
    <script>\(pele.replacingOccurrences(of: "</script", with: "<\\/script"))</script>
    </body></html>
    """
  }()

  /// Draws into the page; run in the page world, where Pele lives.
  static let draw = """
  const el = document.getElementById('diagram')
  el.setAttribute('style', palette)
  if (window.__owltoMounted && window.__owltoSource === code) return true
  window.__owltoSource = code
  if (window.__owltoMounted) window.__owltoMounted.destroy()
  const mounted = pele.mount(el, code, { fontSize: \(fontSize), zoom: false })
  window.__owltoMounted = mounted
  return mounted.error === undefined
  """

  /// Posts the drawn height whenever it changes; run in the isolated world.
  static let watchHeight = """
  let last = 0
  const post = () => {
    const h = Math.ceil(document.getElementById('diagram').getBoundingClientRect().height)
    if (h !== last) { last = h; window.webkit.messageHandlers.\(message).postMessage(h) }
  }
  post()
  new ResizeObserver(post).observe(document.getElementById('diagram'))
  return true
  """

  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    var onHeight: (CGFloat) -> Void = { _ in }
    var onFailure: () -> Void = {}
    var pending: (code: String, palette: String)?
    private var loaded = false
    private var drawn: (code: String, palette: String)?

    func update(_ view: WKWebView, code: String, palette: String) {
      pending = (code, palette)
      if loaded { drawPending(view) }
    }

    private func drawPending(_ view: WKWebView) {
      guard let pending, drawn?.code != pending.code || drawn?.palette != pending.palette else { return }
      drawn = pending
      view.callAsyncJavaScript(
        MermaidWebView.draw,
        arguments: ["code": pending.code, "palette": pending.palette],
        in: nil,
        in: .page
      ) { [weak self] result in
        switch result {
        case .success(let value):
          if (value as? Bool) != true { self?.onFailure() }
        case .failure:
          self?.onFailure()
        }
      }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
      guard !loaded else { return }
      loaded = true
      drawPending(webView)
      webView.callAsyncJavaScript(MermaidWebView.watchHeight, arguments: [:], in: nil, in: MermaidWebView.world, completionHandler: nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard message.name == MermaidWebView.message, message.frameInfo.isMainFrame,
            let number = message.body as? NSNumber else { return }
      let value = number.doubleValue
      guard value.isFinite, value > 0 else { return }
      onHeight(CGFloat(value))
    }

    /// The shell is the only page; links in a diagram and every other way off it are refused.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
      decisionHandler(!loaded && action.navigationType == .other ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
      onFailure()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
      loaded = false
      drawn = nil
      webView.reload()
    }
  }
}
