import SwiftUI

/// Leaves the thread a split view's detail column shows, since `dismiss` cannot pop a column's
/// root. Every instance compares equal: the action only clears the split view's selection, so
/// a fresh closure never needs to re-render its readers.
struct LeaveThreadAction: Equatable {
  let action: () -> Void

  func callAsFunction() { action() }

  static func == (lhs: Self, rhs: Self) -> Bool { true }
}

extension EnvironmentValues {
  @Entry var leaveThread: LeaveThreadAction?
}

extension View {
  /// Pins bar content, such as a composer, to the bottom of the safe area. `safeAreaBar` also
  /// gives the scroll view behind it the scroll edge effect; earlier systems get the same
  /// placement from `safeAreaInset`.
  @ViewBuilder
  func bottomBar<Bar: View>(@ViewBuilder _ bar: () -> Bar) -> some View {
    if #available(iOS 26.0, *) {
      safeAreaBar(edge: .bottom) { bar() }
    } else {
      safeAreaInset(edge: .bottom) { bar() }
    }
  }
}

/// Hands its content the edge that holds the system's vertical bar, or nil where the bars are
/// horizontal. `VerticalBarReader` answers only whether; this says where.
struct BarEdgeReader<Content: View>: View {
  @ViewBuilder var content: (HorizontalEdge?) -> Content

  var body: some View {
    if #available(iOS 27.1, *) {
      BarEdgeProbe(content: content)
    } else {
      content(nil)
    }
  }
}

@available(iOS 27.1, *)
private struct BarEdgeProbe<Content: View>: View {
  @Environment(\.toolbarVerticalEdge) private var edge
  var content: (HorizontalEdge?) -> Content

  var body: some View {
    content(edge)
  }
}

extension EnvironmentValues {
  /// The dock sits in the system's vertical bar at the side, so pages leave it and Settings
  /// out of their own layout.
  @Entry var sideDock = false
}

/// Where two side-by-side columns meet: on an iPhone Duo's hinge when it runs top to bottom
/// (active or not, so the columns do not jump as the device folds), else halfway across.
/// `gap` is the hinge's own width, which neither column should draw in.
struct ColumnSplit: Equatable {
  var leading: CGFloat
  var gap: CGFloat

  static func of(_ proxy: GeometryProxy) -> ColumnSplit {
    if #available(iOS 27.1, *),
       let hinge = proxy.reservedRegions(kind: .division, options: .includeInactive)
         .first(where: { $0.frame.height > $0.frame.width }) {
      return ColumnSplit(leading: hinge.frame.minX, gap: hinge.frame.width)
    }
    return ColumnSplit(leading: proxy.size.width / 2, gap: 0)
  }
}

/// A fold across the view: an iPhone Duo half open and turned, with the hinge running side
/// to side. `below` is the height from the hinge's top edge to the view's bottom, and
/// `hinge` the hinge's own height, which nothing should draw in.
struct FoldBelow: Equatable {
  var below: CGFloat
  var hinge: CGFloat

  static func of(_ proxy: GeometryProxy) -> FoldBelow? {
    if #available(iOS 27.1, *),
       let hinge = proxy.reservedRegions(kind: .division)
         .first(where: { $0.frame.width > $0.frame.height }) {
      let below = proxy.size.height - hinge.frame.minY
      // A keyboard that reaches the hinge leaves nothing below it to lay out.
      return below > hinge.frame.height + 120 && hinge.frame.minY > 120 ? FoldBelow(below: below, hinge: hinge.frame.height) : nil
    }
    return nil
  }
}
