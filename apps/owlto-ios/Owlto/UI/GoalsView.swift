import SwiftUI

/// A channel's goals under the channel row, as the top-bar goals button on the Mac: the goal
/// icon, how many goals are open, and how many asks wait on the user. Tapping it opens the
/// goals. Shows only while the channel has an open goal; the page loads the goals.
struct GoalsBar: View {
  let hostId: String
  let channelId: String
  @Environment(RemoteHub.self) private var hub
  @Environment(\.skin) private var skin
  @State private var showing = false

  private var openGoals: [Goal] { hub.stores[hostId]?.openGoals(channelId) ?? [] }

  var body: some View {
    let open = openGoals
    let needs = open.reduce(0) { $0 + $1.needsUser }
    if !open.isEmpty {
      Button {
        showing = true
      } label: {
        HStack(spacing: 8) {
          GoalGlyph(size: 16)
          Text("Goals").font(.subheadline.weight(.semibold))
          Text(verbatim: "\(open.count)").font(.subheadline).foregroundStyle(Theme.secondary)
          if needs > 0 { NeedsBadge(count: needs) }
          Spacer(minLength: 8)
          if open.count == 1, let first = open.first {
            Text(verbatim: first.title)
              .font(.footnote)
              .foregroundStyle(Theme.secondary)
              .lineLimit(1)
          }
          Image(systemName: "chevron.right")
            .font(.caption.weight(.bold))
            .foregroundStyle(Theme.tertiary)
        }
        .foregroundStyle(Theme.foreground)
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        .owlCard(Theme.card, radius: 12, shadow: 0)
        .contentShape(Rectangle())
      }
      .buttonStyle(PressStyle())
      .accessibilityLabel(Text("Goals"))
      .accessibilityValue(needs > 0 ? Text("\(needs) need you") : Text(verbatim: "\(open.count)"))
      .sheet(isPresented: $showing) {
        GoalsSheet(hostId: hostId, channelId: channelId)
          .environment(hub)
          .environment(\.skin, skin)
      }
    }
  }
}

/// The count of asks waiting on the user, in the moon color the channel row's dot uses.
private struct NeedsBadge: View {
  let count: Int

  var body: some View {
    Text(verbatim: "\(count)")
      .font(.caption2.weight(.bold))
      .foregroundStyle(Theme.onMoon)
      .padding(.horizontal, 6)
      .frame(minWidth: 18, minHeight: 18)
      .background(Capsule().fill(Theme.moon))
      .accessibilityLabel(Text("\(count) need you"))
  }
}

/// A channel's open goals as a flat list with dividers, as the Mac's goals panel: each goal
/// opens to its asks, criteria, tasks, and the agent's proposals, with Start on a draft.
struct GoalsSheet: View {
  let hostId: String
  let channelId: String
  @Environment(RemoteHub.self) private var hub
  @Environment(\.dismiss) private var dismiss
  @Environment(\.skin) private var skin
  /// The goals shown open; the first one starts open.
  @State private var expanded: Set<String>?
  @State private var error: String?
  @State private var deleting: Goal?

  private var goals: [Goal] { hub.stores[hostId]?.openGoals(channelId) ?? [] }

  var body: some View {
    let list = goals
    let shown = expanded ?? Set(list.prefix(1).map(\.id))
    NavigationStack {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(Array(list.enumerated()), id: \.element.id) { index, goal in
            if index > 0 { Divider().overlay(Theme.border) }
            GoalSection(
              goal: goal,
              open: shown.contains(goal.id),
              toggle: {
                var next = shown
                if next.contains(goal.id) { next.remove(goal.id) } else { next.insert(goal.id) }
                withAnimation(.easeOut(duration: 0.18)) { expanded = next }
              },
              act: { try await hub.actOnGoal(hostId, goal, $0) },
              delete: { deleting = goal },
              onError: { error = describe($0) }
            )
          }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 24)
      }
      .background(Theme.background)
      .tint(skin == .doodle ? Theme.doodleAmber : nil)
      .navigationTitle(Text("Goals"))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") { dismiss() }
        }
      }
      .errorToast($error)
      .confirmationDialog(
        deleting.map { Text("Delete \($0.title)?") } ?? Text(verbatim: ""),
        isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
        titleVisibility: .visible,
        presenting: deleting
      ) { goal in
        Button("Delete goal", role: .destructive) {
          Task {
            do {
              try await hub.actOnGoal(hostId, goal, .remove)
            } catch {
              self.error = describe(error)
            }
          }
        }
      }
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    // The last open goal finished or went away, here or on the Mac.
    .onChange(of: goals.isEmpty) { _, empty in
      if empty { dismiss() }
    }
  }
}

/// One goal: its head (title, state, more menu), and when open its body.
private struct GoalSection: View {
  let goal: Goal
  let open: Bool
  var toggle: () -> Void
  var act: (GoalAction) async throws -> Void
  var delete: () -> Void
  var onError: (Error) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 8) {
        Button(action: toggle) {
          HStack(spacing: 8) {
            Image(systemName: open ? "chevron.down" : "chevron.right")
              .font(.caption.weight(.bold))
              .foregroundStyle(Theme.tertiary)
              .frame(width: 14)
            Text(verbatim: goal.title)
              .font(.body.weight(.semibold))
              .foregroundStyle(Theme.foreground)
              .multilineTextAlignment(.leading)
            Spacer(minLength: 4)
          }
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: goal.title))
        .accessibilityAddTraits(open ? .isSelected : [])
        .accessibilityHint(Text("Show or hide \(goal.title)"))
        GoalStateView(goal: goal)
        menu
      }
      .frame(minHeight: 44)
      if open { details(goal) }
    }
    .padding(.vertical, 8)
  }

  private var menu: some View {
    Menu {
      if goal.status == .active { actionButton("Pause", .pause) }
      if goal.status == .paused { actionButton("Resume", .resume) }
      if goal.status == .active || goal.status == .paused { actionButton("Complete", .complete) }
      if goal.status != .draft { Divider() }
      Button("Delete goal", role: .destructive, action: delete)
    } label: {
      Image(systemName: "ellipsis")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Theme.secondary)
        .frame(width: 44, height: 44)
        .contentShape(Rectangle())
    }
    .accessibilityLabel(Text("More for \(goal.title)"))
  }

  private func actionButton(_ title: LocalizedStringKey, _ action: GoalAction) -> some View {
    Button(title) {
      Task {
        do {
          try await act(action)
        } catch {
          onError(error)
        }
      }
    }
  }

  @ViewBuilder
  private func details(_ goal: Goal) -> some View {
    let userTasks = goal.status == .draft ? [] : goal.tasks.filter(\.isUserTodo)
    let proposals = goal.tasks.filter { $0.proposal != nil }
    let tasks = goal.tasks.filter { $0.proposal != .add }
    VStack(alignment: .leading, spacing: 14) {
      ForEach(userTasks) { task in
        HStack(spacing: 10) {
          Image(systemName: "hand.raised").foregroundStyle(Theme.warning)
          Text(verbatim: task.title).font(.subheadline).foregroundStyle(Theme.foreground)
          Spacer(minLength: 8)
          AsyncButton(action: { try await act(.taskDone(task.id)) }, onError: onError) {
            Text("Done")
          }
          .buttonStyle(OwltoButtonStyle(kind: .primary, height: 34, font: .subheadline.weight(.semibold)))
          .fixedSize()
        }
        .padding(12)
        .owlCard(Theme.warningTint, radius: 12, stroke: Theme.warningBorder, shadow: 0)
      }
      if goal.deleteProposed {
        ProposalRow(task: nil, act: act, onError: onError)
      }
      if !goal.criteria.isEmpty {
        VStack(alignment: .leading, spacing: 8) {
          SectionLabel("Criteria")
          ForEach(goal.criteria, id: \.text) { criterion in
            HStack(alignment: .firstTextBaseline, spacing: 8) {
              if goal.status == .draft {
                Circle().fill(Theme.tertiary).frame(width: 5, height: 5).frame(width: 16)
              } else {
                Image(systemName: criterion.met ? "checkmark.circle.fill" : "circle.dashed")
                  .foregroundStyle(criterion.met ? Theme.success : Theme.tertiary)
                  .frame(width: 16)
                  .accessibilityLabel(criterion.met ? Text("Done") : Text("To do"))
              }
              Text(verbatim: criterion.text).font(.subheadline).foregroundStyle(Theme.foreground)
            }
          }
        }
      }
      if !tasks.isEmpty {
        VStack(alignment: .leading, spacing: 8) {
          SectionLabel("Tasks")
          ForEach(tasks) { task in
            TaskRow(goal: goal, task: task)
          }
        }
      }
      if !proposals.isEmpty {
        VStack(spacing: 8) {
          ForEach(proposals) { task in
            ProposalRow(task: task, act: act, onError: onError)
          }
        }
      }
      if let question = goal.question {
        VStack(alignment: .leading, spacing: 4) {
          Text("Needs your answer").font(.footnote.weight(.semibold)).foregroundStyle(Theme.foreground)
          Text(verbatim: question).font(.subheadline).foregroundStyle(Theme.foreground)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .owlCard(Theme.infoTint, radius: 12, shadow: 0)
      }
      if goal.status == .draft {
        AsyncButton(action: { try await act(.start) }, onError: onError) {
          Text("Start")
        }
        .buttonStyle(OwltoButtonStyle(kind: .primary, height: 44))
      } else if goal.status == .active && goal.allCriteriaMet {
        AsyncButton(action: { try await act(.complete) }, onError: onError) {
          Text("Complete")
        }
        .buttonStyle(OwltoButtonStyle(kind: .primary, height: 44))
      }
    }
    .padding(.leading, 22)
  }
}

/// What sits at the end of a goal's head: Draft, or its progress and a moon while paused.
private struct GoalStateView: View {
  let goal: Goal

  var body: some View {
    switch goal.status {
    case .draft:
      StatusText(String(localized: "Draft"), tone: .idle)
    case .active, .paused:
      let progress = goal.progress
      HStack(spacing: 6) {
        ProgressBar(share: progress.total == 0 ? 0 : Double(progress.done) / Double(progress.total))
        Text(verbatim: "\(progress.done) / \(progress.total)")
          .font(.caption.monospacedDigit())
          .foregroundStyle(Theme.secondary)
        if goal.status == .paused {
          Image(systemName: "moon.zzz")
            .font(.caption)
            .foregroundStyle(Theme.secondary)
            .accessibilityLabel(Text("Paused"))
        }
      }
    case .done, .unknown:
      EmptyView()
    }
  }
}

private struct ProgressBar: View {
  let share: Double

  var body: some View {
    Capsule()
      .fill(Theme.fill)
      .frame(width: 36, height: 4)
      .overlay(alignment: .leading) {
        Capsule().fill(Theme.success).frame(width: 36 * share, height: 4)
      }
      .accessibilityHidden(true)
  }
}

private struct TaskRow: View {
  let goal: Goal
  let task: GoalTask

  /// The tasks this one waits on, by the numbers the list shows.
  private var after: String {
    task.dependsOn.map { id in goal.tasks.first { $0.id == id }?.number ?? id }.joined(separator: ", ")
  }

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      mark.frame(width: 18)
      Text(verbatim: task.title)
        .font(.subheadline)
        .foregroundStyle(task.state == .skipped ? Theme.tertiary : Theme.foreground)
        .strikethrough(task.state == .skipped)
      Spacer(minLength: 4)
      if goal.isOpen && task.state == .todo && !task.dependsOn.isEmpty {
        Text("After \(after)")
          .font(.caption)
          .foregroundStyle(Theme.tertiary)
      }
      if task.assignee == .user {
        Text("You").font(.caption.weight(.semibold)).foregroundStyle(Theme.warning)
      }
    }
  }

  @ViewBuilder
  private var mark: some View {
    if goal.status == .draft {
      Text(verbatim: task.number).font(.caption.monospacedDigit()).foregroundStyle(Theme.tertiary)
    } else {
      switch task.state {
      case .done:
        Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.success).accessibilityLabel(Text("Done"))
      case .running:
        ProgressView().controlSize(.mini).accessibilityLabel(Text("Running"))
      case .todo where task.assignee == .user:
        Image(systemName: "hand.raised").foregroundStyle(Theme.warning).accessibilityLabel(Text("Waiting for you"))
      case .skipped:
        Image(systemName: "circle.dashed").foregroundStyle(Theme.tertiary).accessibilityLabel(Text("Skipped"))
      default:
        Image(systemName: "circle.dashed").foregroundStyle(Theme.tertiary).accessibilityLabel(Text("To do"))
      }
    }
  }
}

/// A change the agent asked for after the goal started, with the user's two answers: a new
/// task, a task to drop, or, with no task, dropping the whole goal.
private struct ProposalRow: View {
  let task: GoalTask?
  var act: (GoalAction) async throws -> Void
  var onError: (Error) -> Void

  var body: some View {
    let adding = task?.proposal == .add
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: adding ? "plus" : "trash")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Theme.secondary)
        VStack(alignment: .leading, spacing: 2) {
          Text(task == nil ? "Delete this goal" : adding ? "New task" : "Delete task")
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Theme.secondary)
          if let task {
            Text(verbatim: task.title).font(.subheadline).foregroundStyle(Theme.foreground)
          }
        }
      }
      HStack(spacing: 8) {
        AsyncButton(action: { try await act(.proposal(taskId: task?.id, accept: false)) }, onError: onError) {
          adding ? Text("No") : Text("Keep")
        }
        .buttonStyle(OwltoButtonStyle(kind: .secondary, height: 36, font: .subheadline.weight(.semibold)))
        AsyncButton(action: { try await act(.proposal(taskId: task?.id, accept: true)) }, onError: onError) {
          adding ? Text("Add") : Text("Delete")
        }
        .buttonStyle(OwltoButtonStyle(kind: adding ? .primary : .danger, height: 36, font: .subheadline.weight(.semibold)))
      }
    }
    .padding(12)
    .owlCard(Theme.card, radius: 12, shadow: 0)
  }
}

/// The goal icon from the desktop (`GoalIcon`): a target with a sparkle at its top right,
/// drawn from the same 16-unit outline.
struct GoalGlyph: View {
  var size: CGFloat = 16

  var body: some View {
    GoalGlyphShape()
      .stroke(style: StrokeStyle(lineWidth: max(1, size * 1.25 / 16), lineCap: .round, lineJoin: .round))
      .foregroundStyle(Theme.foreground)
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

struct GoalGlyphShape: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    let scale = min(rect.width, rect.height) / 16
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: rect.minX + x * scale, y: rect.minY + y * scale)
    }
    func circle(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) {
      path.addEllipse(in: CGRect(x: rect.minX + (x - r) * scale, y: rect.minY + (y - r) * scale, width: 2 * r * scale, height: 2 * r * scale))
    }
    circle(7, 9, 5)
    circle(7, 9, 2)
    // M12.75 1.5 Q12.75 3.25 14.5 3.25 Q12.75 3.25 12.75 5 Q12.75 3.25 11 3.25 Q12.75 3.25 12.75 1.5 Z
    let center = p(12.75, 3.25)
    path.move(to: p(12.75, 1.5))
    path.addQuadCurve(to: p(14.5, 3.25), control: center)
    path.addQuadCurve(to: p(12.75, 5), control: center)
    path.addQuadCurve(to: p(11, 3.25), control: center)
    path.addQuadCurve(to: p(12.75, 1.5), control: center)
    path.closeSubpath()
    return path
  }
}
