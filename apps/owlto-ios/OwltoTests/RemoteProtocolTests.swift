import CryptoKit
import XCTest
@testable import Owlto

/// The phone must compute exactly what the Mac's Node `crypto` computes, or no handshake opens.
/// The expected values were produced by Node with the same inputs (see the comment on each).
final class RemoteCryptoTests: XCTestCase {
  private let privateA = Data(repeating: 0xAA, count: 32)
  private let privateB = Data(repeating: 0xBB, count: 32)
  /// sha256("hs1" ‖ "hs2")
  private let transcript = Data(hex: "42f879273c1d3935c6b0f77fbbd208650dc96dc3f63190a44e34bf8b699157a4")

  func testPublicKeysMatchNodeJWK() throws {
    let a = try RemoteCrypto.PrivateKey(rawRepresentation: privateA)
    let b = try RemoteCrypto.PrivateKey(rawRepresentation: privateB)
    XCTAssertEqual(RemoteCrypto.publicKeyString(a), "FMqeTTh7zPNXRuBAfaqsxrKKT4RF71pRWIlNuYPiQHA")
    XCTAssertEqual(RemoteCrypto.publicKeyString(b), "awthbXGOU2kSNtO-PObUT50og2Qm2BMF0TH0iCBvjSs")
    XCTAssertTrue(RemoteCrypto.isPublicKey(RemoteCrypto.publicKeyString(a)))
  }

  func testDiffieHellmanMatchesNode() throws {
    let a = try RemoteCrypto.PrivateKey(rawRepresentation: privateA)
    let shared = try RemoteCrypto.dh(a, "awthbXGOU2kSNtO-PObUT50og2Qm2BMF0TH0iCBvjSs")
    XCTAssertEqual(shared.hex, "2f6d4d0247b4216d9114a87cf9206bc9c65c1b62593f18b7f3474a747e615229")
  }

  func testTranscriptHash() {
    XCTAssertEqual(RemoteCrypto.sha256(Data("hs1".utf8), Data("hs2".utf8)), transcript)
  }

  /// Node: scryptSync("K7QM2XRD", transcript, 32, { N: 2 ** 15, r: 8, p: 1 })
  func testPairingSecretMatchesNodeScrypt() async throws {
    let started = Date()
    let secret = try await RemoteCrypto.pairingSecret(code: "K7QM2XRD", transcript: transcript)
    XCTAssertEqual(secret.hex, "012eea9aa75d2f1bce80c8d3bb7429f42faade54e25bdad463c60525aa650b18")
    XCTAssertLessThan(Date().timeIntervalSince(started), 5, "scrypt should stay quick enough to pair on a phone")
  }

  /// RFC 7914 test vector 2.
  func testScryptRFCVector() throws {
    let out = try RemoteCrypto.scrypt(password: Data("password".utf8), salt: Data("NaCl".utf8), n: 1024, r: 8, p: 16, length: 64)
    XCTAssertEqual(out.hex, "fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640")
  }

  /// Node: hkdfSync("sha256", shared ‖ scrypt, transcript, "owlto-remote-v1 keys", 64)
  func testSessionKeysMatchNodeHKDF() {
    let keys = sessionKeys()
    XCTAssertEqual(keys.initiator.withUnsafeBytes { Data($0) }.hex, "8269aac283e469dac32fd183a66a7c6b927b611d29165893e4cad32f7c002e0d")
    XCTAssertEqual(keys.responder.withUnsafeBytes { Data($0) }.hex, "811fa3e242f7073e28fcd19829c1400135e91276154f11a0a0e1df9b99a8b8c3")
  }

  /// Node: aes-256-gcm with the counter nonce, ciphertext ‖ tag.
  func testFrameCipherMatchesNodeAndCountsNonces() throws {
    let sender = FrameCipher(key: sessionKeys().initiator)
    XCTAssertEqual(try sender.seal(Data(#"{"t":"ping"}"#.utf8)).hex, "f1fb5f7bd5126b59863911dfe17db267bed2e9664670e8e335deca90")
    XCTAssertEqual(try sender.seal(Data(#"{"t":"pong"}"#.utf8)).hex, "7a76cdb162a33ae1043201da3ff5d607fe680e57e6d45ee72cbc4bf5")

    let receiver = FrameCipher(key: sessionKeys().initiator)
    XCTAssertEqual(try receiver.open(Data(hex: "f1fb5f7bd5126b59863911dfe17db267bed2e9664670e8e335deca90")), Data(#"{"t":"ping"}"#.utf8))
    // Opening the same frame again uses the next nonce, so a replay fails.
    XCTAssertThrowsError(try receiver.open(Data(hex: "f1fb5f7bd5126b59863911dfe17db267bed2e9664670e8e335deca90")))
  }

  private func sessionKeys() -> (initiator: SymmetricKey, responder: SymmetricKey) {
    RemoteCrypto.sessionKeys(
      secrets: [
        Data(hex: "2f6d4d0247b4216d9114a87cf9206bc9c65c1b62593f18b7f3474a747e615229"),
        Data(hex: "012eea9aa75d2f1bce80c8d3bb7429f42faade54e25bdad463c60525aa650b18")
      ],
      transcript: transcript
    )
  }
}

final class RemoteParsingTests: XCTestCase {
  func testAddressesParseLikeTheMac() {
    XCTAssertEqual(RemoteAddress("192.168.1.20"), RemoteAddress(host: "192.168.1.20", port: 47320))
    XCTAssertEqual(RemoteAddress(" mac-mini.tail1234.ts.net:5000 "), RemoteAddress(host: "mac-mini.tail1234.ts.net", port: 5000))
    XCTAssertEqual(RemoteAddress("[fd7a:115c::1]:47321"), RemoteAddress(host: "fd7a:115c::1", port: 47321))
    XCTAssertEqual(RemoteAddress("[fd7a:115c::1]"), RemoteAddress(host: "fd7a:115c::1", port: 47320))
    XCTAssertNil(RemoteAddress(""))
    XCTAssertNil(RemoteAddress("http://mac"))
    XCTAssertNil(RemoteAddress("mac:0"))
    XCTAssertNil(RemoteAddress("mac:70000"))
    XCTAssertEqual(RemoteAddress(host: "fd7a::1", port: 47320).formatted, "[fd7a::1]")
    XCTAssertEqual(RemoteAddress(host: "mac", port: 9).formatted, "mac:9")
  }

  func testPairingCodesNormalizeLikeTheMac() {
    XCTAssertEqual(PairingCode.normalize("k7qm-2xrd"), "K7QM2XRD")
    XCTAssertTrue(PairingCode.isValid("k7qm 2xrd"))
    XCTAssertFalse(PairingCode.isValid("K7QM2XRI"), "I is not in the alphabet")
    XCTAssertFalse(PairingCode.isValid("K7QM2XR"))
  }

  func testDeviceIds() {
    XCTAssertTrue(Handshake.isDeviceId("dv_0a1b2c3d"))
    XCTAssertFalse(Handshake.isDeviceId("dv_0A1B2C3D"))
    XCTAssertFalse(Handshake.isDeviceId("dv_0a1b2c3"))
  }

  func testEventsDecodeAndUnknownOnesAreIgnored() throws {
    let worker = #"{"type":"worker","worker":{"id":"w1","routerId":"r1","projectId":null,"sessionId":"s1","provider":"claude-code","goal":"Add tests\nmore","title":null,"parentId":null,"status":"running","workspace":{"kind":"worktree","branch":"claude/x","path":"/p","cwd":"/p","base":"head","baseBranch":null,"baseCommit":null,"state":"active"},"pullRequest":null,"report":null,"degraded":false,"createdAt":"2026-11-18T10:00:00.000Z","updatedAt":"2026-11-18T10:00:00.000Z","futureField":1}}"#
    guard case .worker(let decoded) = HostEvent.decode(Data(worker.utf8)) else { return XCTFail("worker event") }
    XCTAssertEqual(decoded.label, "Add tests")
    XCTAssertEqual(decoded.workspace?.branch, "claude/x")
    XCTAssertTrue(decoded.isWorking)
    guard case .other = HostEvent.decode(Data(#"{"type":"connection","connection":{}}"#.utf8)) else { return XCTFail("other") }
  }

  @MainActor
  func testGoalsDecodeAndCountAsksForTheUser() throws {
    guard case .goals(let channelId) = HostEvent.decode(Data(#"{"type":"goals","channelId":"c1"}"#.utf8)) else {
      return XCTFail("goals event")
    }
    XCTAssertEqual(channelId, "c1")
    // A goal as `goalSchema` on the Mac writes it, with a field and a state the phone does not know.
    let json = #"[{"id":"g1","channelId":"c1","threadId":"r1","title":"Ship it","criteria":[{"text":"Tests pass","met":true}],"status":"active","question":"Which branch?","deleteProposed":false,"nextCheckAt":null,"tasks":[{"id":"t1","title":"Build","assignee":"agent","state":"done","dependsOn":[],"workerId":null,"proposal":null},{"id":"t2","title":"Try it","assignee":"user","state":"todo","dependsOn":["t1"],"workerId":null,"proposal":null},{"id":"t3","title":"Screenshot","assignee":"agent","state":"todo","dependsOn":[],"workerId":null,"proposal":"add"},{"id":"t4","title":"Later","assignee":"agent","state":"blocked","dependsOn":[],"workerId":null,"proposal":null}],"budget":3,"createdAt":"2026-12-30T00:00:00.000Z","updatedAt":"2026-12-30T00:00:00.000Z","doneAt":null},{"id":"g2","channelId":"c1","threadId":"r1","title":"Old","criteria":[],"status":"done","question":null,"deleteProposed":false,"nextCheckAt":null,"tasks":[],"createdAt":"2026-12-29T00:00:00.000Z","updatedAt":"2026-12-29T00:00:00.000Z","doneAt":"2026-12-29T01:00:00.000Z"}]"#
    let goals = try JSONDecoder().decode([Goal].self, from: Data(json.utf8))
    let goal = goals[0]
    XCTAssertEqual(goal.tasks[3].state, .unknown)
    XCTAssertEqual(goal.tasks[1].number, "2")
    XCTAssertTrue(goal.tasks[1].isUserTodo)
    XCTAssertEqual(goal.progress.done, 1)
    XCTAssertEqual(goal.progress.total, 3)
    // The user's task, the proposal, and the question.
    XCTAssertEqual(goal.needsUser, 3)
    XCTAssertTrue(goal.allCriteriaMet)
    let store = HostStore(deviceId: "m1")
    store.setGoals("c1", goals)
    XCTAssertEqual(store.openGoals("c1").map(\.id), ["g1"])
    store.apply(.threadRemoved(routerId: "c1", workerIds: []))
    XCTAssertNil(store.goals["c1"])
    let params = GoalAction.proposal(taskId: nil, accept: true).params("g1")
    XCTAssertTrue(params["taskId"] is NSNull)
    XCTAssertEqual(GoalAction.taskDone("t2").params("g1")["kind"] as? String, "task-done")
  }

  @MainActor
  func testConversationModeAndInboxDecode() throws {
    guard case .conversationMode(let single) = HostEvent.decode(Data(#"{"type":"conversation-mode","singleThread":true}"#.utf8)) else {
      return XCTFail("conversation-mode event")
    }
    XCTAssertTrue(single)
    let router = #"{"id":"r1","deviceId":"m1","title":null,"projectId":null,"status":"idle","itemCount":0,"preview":null,"error":null,"unknownBatches":[],"archivedAt":null,"createdAt":"2026-12-16T00:00:00.000Z","updatedAt":"2026-12-16T00:00:00.000Z","inbox":true}"#
    guard case .router(let inbox) = HostEvent.decode(Data(#"{"type":"router","router":\#(router)}"#.utf8)) else { return XCTFail("router event") }
    XCTAssertTrue(inbox.isInbox)
    let store = HostStore(deviceId: "m1")
    store.apply(.router(inbox))
    XCTAssertEqual(store.inbox?.id, "r1")
    XCTAssertTrue(store.threads.isEmpty, "the inbox is not a thread on the list")
    store.apply(.conversationMode(singleThread: true))
    XCTAssertTrue(store.singleThread)
  }

  func testMergedConversationOrdersByTimeAndDropsMirrors() throws {
    func router(_ id: String, inbox: Bool = false, created: String) -> Router {
      let json = #"{"id":"\#(id)","deviceId":"m1","title":null,"projectId":null,"status":"idle","itemCount":2,"preview":null,"error":null,"unknownBatches":[],"archivedAt":null,"createdAt":"\#(created)","updatedAt":"\#(created)","inbox":\#(inbox)}"#
      return try! JSONDecoder().decode(Router.self, from: Data(json.utf8))
    }
    func entry(_ id: String, _ position: Int, kind: String = "user", at: String?, extra: String = "") -> ThreadItem {
      let time = at.map { #","at":"\#($0)""# } ?? ""
      let json = #"{"item":{"id":"\#(id)","kind":"\#(kind)","status":"completed","text":"x","detail":""\#(time)\#(extra)},"position":\#(position)}"#
      return try! JSONDecoder().decode(ThreadItem.self, from: Data(json.utf8))
    }
    let inbox = router("in", inbox: true, created: "2026-12-16T01:00:00Z")
    let thread = router("t1", created: "2026-12-16T01:00:01Z")
    let items: [String: [ThreadItem]] = [
      "in": [
        entry("a", 0, at: "2026-12-16T01:00:00Z"),
        entry("q", 1, kind: "assistant", at: "2026-12-16T01:00:05Z", extra: #","choices":["web-app","api"]"#),
        entry("b", 2, at: "2026-12-16T01:00:09Z")
      ],
      "t1": [
        entry("m", 0, at: "2026-12-16T01:00:02Z", extra: #","mirror":true"#),
        entry("c", 1, kind: "assistant", at: "2026-12-16T01:00:03Z"),
        entry("d", 2, kind: "assistant", at: nil)
      ]
    ]
    let (threads, more) = MergedConversation.threads([thread, inbox], hostId: "m1")
    XCTAssertEqual(threads.map(\.id), ["in", "t1"])
    XCTAssertFalse(more)
    let first = MergedConversation.threads([thread, inbox], hostId: "m1", limit: 0)
    XCTAssertEqual(first.threads.map(\.id), ["in"], "the inbox always shows")
    XCTAssertTrue(first.more)
    let segments = MergedConversation.segments(threads, items: items)
    XCTAssertEqual(segments.map { $0.items.map(\.item.id) }, [["a"], ["c", "d"], ["q", "b"]])
    XCTAssertEqual(segments.map(\.last), [false, true, true])
    XCTAssertEqual(MergedConversation.dividers(segments), [false, false, false], "the inbox draws no divider")
    XCTAssertNil(MergedConversation.openQuestion(items["in"]), "answered: a message came after the question")
    XCTAssertEqual(MergedConversation.openQuestion(Array(items["in"]!.prefix(2)))?.choices, ["web-app", "api"])
  }

  @MainActor
  func testChannelsKeepTheirOwnThreads() throws {
    func router(_ id: String, extra: String, created: String = "2026-12-18T01:00:00Z") -> Router {
      let json = #"{"id":"\#(id)","deviceId":"m1","title":null,"projectId":null,"status":"idle","itemCount":2,"preview":null,"error":null,"unknownBatches":[],"archivedAt":null,"createdAt":"\#(created)","updatedAt":"\#(created)"\#(extra)}"#
      return try! JSONDecoder().decode(Router.self, from: Data(json.utf8))
    }
    let inbox = router("in", extra: #","inbox":true"#)
    let weekly = router("c2", extra: #","inbox":true,"channel":{"name":"Weekly","instructions":null}"#, created: "2026-12-18T02:00:00Z")
    let docs = router("c1", extra: #","inbox":true,"channel":{"name":"Docs","instructions":"Write docs."}"#)
    let main = router("t1", extra: "")
    let inDocs = router("t2", extra: #","channelId":"c1""#)
    let routers = [inDocs, weekly, main, docs, inbox]

    XCTAssertEqual(MergedConversation.threads(routers, hostId: "m1").threads.map(\.id), ["in", "t1"], "channel threads stay out of the main list")
    XCTAssertEqual(MergedConversation.threads(routers, hostId: "m1", channelId: "c1").threads.map(\.id), ["c1", "t2"])
    XCTAssertEqual(MergedConversation.threads(routers, hostId: "m1", channelId: "gone").threads.map(\.id), [], "a channel that is gone shows nothing")
    XCTAssertEqual(docs.channel?.instructions, "Write docs.")
    XCTAssertTrue(docs.takesMessages)
    XCTAssertFalse(docs.isInbox)

    let store = HostStore(deviceId: "m1")
    for router in routers { store.apply(.router(router)) }
    XCTAssertEqual(store.channels.map(\.id), ["c1", "c2"], "in the order they were made")
    XCTAssertEqual(store.inbox?.id, "in")
  }

  func testTimelineGroupsDispatchesAndSteps() {
    func entry(_ position: Int, _ kind: String, workerId: String? = nil, text: String = "x") -> ThreadItem {
      let json = """
      {"item":{"id":"i\(position)","kind":"\(kind)","status":"completed","text":"\(text)","detail":"","turnId":null\(workerId.map { ",\"workerId\":\"\($0)\"" } ?? "")},"position":\(position),"rev":1}
      """
      return try! JSONDecoder().decode(ThreadItem.self, from: Data(json.utf8))
    }
    let entries = TimelineEntry.build([
      entry(0, "user"),
      entry(1, "reasoning"),
      entry(2, "tool"),
      entry(9, "command"),
      entry(3, "assistant"),
      entry(4, "worker", workerId: "w1"),
      entry(5, "worker", workerId: "w2"),
      entry(6, "assistant"),
      entry(7, "user", workerId: "w1"),
      entry(8, "forward"),
      entry(10, "peer")
    ])
    let kinds = entries.map { entry -> String in
      switch entry.kind {
      case .user: return "user"
      case .forward: return "forward"
      case .peer: return "peer"
      case .directed: return "directed"
      case .router(let items): return "router\(items.count)"
      case .dispatch(let ids): return "dispatch\(ids.count)"
      case .steps(let items): return "steps\(items.count)"
      }
    }
    XCTAssertEqual(kinds, ["user", "steps2", "router1", "dispatch2", "router1", "directed", "forward", "peer"])
  }

  func testQuotesAreSentAsTheDesktopWritesThem() {
    // `withQuotes` in the desktop's `router/quotes.ts`.
    let text = DraftQuote.message([DraftQuote(text: "first\n\nsecond"), DraftQuote(text: "other")], text: "Why?")
    XCTAssertEqual(text, "> first\n>\n> second\n\n> other\n\nWhy?")
    XCTAssertEqual(DraftQuote(text: String(repeating: "a", count: 2000)).text.count, DraftQuote.textLimit)
    XCTAssertEqual(UserMessageText.parts(text), [
      .init(quote: true, text: "first\n\nsecond"),
      .init(quote: true, text: "other"),
      .init(quote: false, text: "Why?")
    ])
  }

  func testDiffParsing() {
    let diff = """
    diff --git a/src/a.ts b/src/a.ts
    index 1..2 100644
    --- a/src/a.ts
    +++ b/src/a.ts
    @@ -1,2 +1,2 @@
     keep
    -old
    +new
    +more
    diff --git a/new.md b/new.md
    new file mode 100644
    --- /dev/null
    +++ b/new.md
    @@ -0,0 +1 @@
    +hello
    """
    let files = DiffFile.parse(diff)
    XCTAssertEqual(files.map(\.path), ["src/a.ts", "new.md"])
    XCTAssertEqual(files[0].added, 2)
    XCTAssertEqual(files[0].removed, 1)
    XCTAssertEqual(files[1].added, 1)
  }
}

extension Data {
  init(hex: String) {
    var data = Data()
    var index = hex.startIndex
    while index < hex.endIndex {
      let next = hex.index(index, offsetBy: 2)
      data.append(UInt8(hex[index..<next], radix: 16)!)
      index = next
    }
    self = data
  }

  var hex: String { map { String(format: "%02x", $0) }.joined() }
}
