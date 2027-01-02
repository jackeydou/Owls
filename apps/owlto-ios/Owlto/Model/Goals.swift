import Foundation

/// A channel's goal as `shared/goals.ts` defines it, decoded leniently: the channel's agent
/// drafts it with its tasks, the user starts it, and the agent then works the tasks. Goals
/// live on the Mac that runs the channel; the phone reads them with `goals` and acts with
/// `goalAct`.
struct Goal: Decodable, Identifiable, Equatable, Hashable {
  enum Status: String, Decodable {
    case draft, active, paused, done
    /// A state a newer Mac added: shown without actions.
    case unknown
    init(from decoder: Decoder) throws {
      self = Status(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
  }

  struct Criterion: Decodable, Equatable, Hashable {
    let text: String
    let met: Bool
  }

  let id: String
  let channelId: String
  let title: String
  let criteria: [Criterion]
  let status: Status
  /// What the agent needs the user to answer.
  let question: String?
  /// The agent wants the whole goal dropped and waits for the user's OK.
  let deleteProposed: Bool
  let tasks: [GoalTask]
  let createdAt: String

  var isOpen: Bool { status != .done }

  /// Tasks that count toward progress: everything but proposals still waiting and skipped
  /// ones, as `countedTasks` on the desktop.
  var progress: (done: Int, total: Int) {
    let counted = tasks.filter { $0.proposal != .add && $0.state != .skipped }
    return (counted.filter { $0.state == .done }.count, counted.count)
  }

  /// Open asks for the user, as `goalNeedsUser` on the desktop.
  var needsUser: Int {
    guard isOpen else { return 0 }
    let asks = tasks.filter { $0.proposal != nil || ($0.assignee == .user && $0.state == .todo) }.count
    return asks + (deleteProposed ? 1 : 0) + (question != nil ? 1 : 0)
  }

  var allCriteriaMet: Bool { !criteria.isEmpty && criteria.allSatisfy(\.met) }
}

/// A step of a goal.
struct GoalTask: Decodable, Identifiable, Equatable, Hashable {
  enum Assignee: String, Decodable {
    case agent, user, other
    init(from decoder: Decoder) throws {
      self = Assignee(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .other
    }
  }
  enum State: String, Decodable {
    case todo, running, done, skipped, unknown
    init(from decoder: Decoder) throws {
      self = State(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
  }
  /// A change the agent asked for after the goal started, waiting for the user.
  enum Proposal: String, Decodable {
    case add, delete, unknown
    init(from decoder: Decoder) throws {
      self = Proposal(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
  }

  let id: String
  let title: String
  let assignee: Assignee
  let state: State
  let dependsOn: [String]
  let proposal: Proposal?

  /// Task numbers as the user reads them: t3 is 3.
  var number: String { id.hasPrefix("t") ? String(id.dropFirst()) : id }
  /// The user's own task, still to do.
  var isUserTodo: Bool { assignee == .user && state == .todo && proposal == nil }
}

/// What the user does to a goal: `goalActionSchema` on the desktop, sent as `goalAct`.
enum GoalAction {
  case start, pause, resume, complete, reopen, remove
  case taskDone(String)
  /// Answers a proposal about a task, or about the goal itself with nil.
  case proposal(taskId: String?, accept: Bool)

  func params(_ goalId: String) -> [String: Any] {
    switch self {
    case .start: return ["kind": "start", "goalId": goalId]
    case .pause: return ["kind": "pause", "goalId": goalId]
    case .resume: return ["kind": "resume", "goalId": goalId]
    case .complete: return ["kind": "complete", "goalId": goalId]
    case .reopen: return ["kind": "reopen", "goalId": goalId]
    case .remove: return ["kind": "remove", "goalId": goalId]
    case .taskDone(let taskId): return ["kind": "task-done", "goalId": goalId, "taskId": taskId]
    case .proposal(let taskId, let accept):
      // The schema wants the key present: null answers the goal's own delete proposal.
      return ["kind": "proposal", "goalId": goalId, "taskId": taskId.map { $0 as Any } ?? NSNull(), "accept": accept]
    }
  }
}
