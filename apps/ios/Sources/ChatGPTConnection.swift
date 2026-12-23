import UIKit
import Observation

struct ChatGPTRegistration: Codable {
    let host: String
    var client: String?
    var subject: String?
    var email: String?
    var session: ChatGPTSession?
}

// One local registration and one operation at a time, including rotating refreshes.
// The note, selection and translation never enter this persisted record.
@MainActor @Observable final class ChatGPTConnection {
    static let shared: ChatGPTConnection = {
        let service = "com.ifuryst.nomi.mobile.chatgpt"
        #if DEBUG
        var debugService = service + ".debug"
        if let suite = ProcessInfo.processInfo.environment["NOMI_UI_LIBRARY"], UUID(uuidString: suite) != nil {
            debugService += "." + suite
        }
        return ChatGPTConnection(service: debugService)
        #else
        return ChatGPTConnection(service: service)
        #endif
    }()
    private let vault: DeviceCredential<ChatGPTRegistration>
    private let api: ChatGPTAPI
    private var registration: ChatGPTRegistration?
    private(set) var models: [ChatGPTModel] = []
    private(set) var busy = false
    private(set) var failure: ChatGPTFailure?
    private(set) var unconfirmedRevocation = false
    var hasRegistration: Bool { registration?.client != nil }
    var connected: Bool { registration?.session != nil }
    var email: String? { registration?.email }
    var modelID = "" { didSet { effort = "" } }
    var effort = ""
    var model: ChatGPTModel? { models.first { $0.id == modelID } }

    init(api: ChatGPTAPI = ChatGPTAPI(), service: String) {
        self.api = api
        vault = DeviceCredential(service: service)
    }

    private func save(_ value: ChatGPTRegistration) throws {
        do { try vault.save(value) } catch { throw ChatGPTFailure.storage }
        registration = value
    }

    func perform(_ work: () async throws -> Void) async {
        guard !busy else { return }
        busy = true
        failure = nil
        unconfirmedRevocation = false
        defer { busy = false }
        do {
            try await work()
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            failure = error as? ChatGPTFailure ?? (error is URLError ? .network : .response)
            switch failure {
            case .expired, .denied, .identity, .audience, .nonce, .account, .signature, .signingKey:
                models = []
            default: break
            }
        }
    }

    func restore() throws {
        do { registration = try vault.load() } catch { throw ChatGPTFailure.storage }
    }

    func prepare() async throws {
        try restore()
        if connected && models.isEmpty { try await discover() }
    }

    func connect(newAccount: Bool = false) async throws {
        guard let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })?.keyWindow else { throw ChatGPTFailure.browser }
        if registration == nil {
            try restore()
            if connected { return }
        }
        var account = registration ?? ChatGPTRegistration(host: "urn:uuid:" + UUID().uuidString.lowercased())
        if registration == nil { try save(account) }
        if newAccount { account = ChatGPTRegistration(host: account.host) }
        let attempt = ChatGPTAuthorization(client: account.client, host: account.host, hint: account.session?.idToken)
        let grant = try await ChatGPTBrowser(window: window).authorize(attempt)
        try Task.checkCancellation()
        account.client = grant.client
        if !connected && !newAccount { try save(account) }
        let tokens = try await api.exchange(grant, verifier: attempt.verifier)
        let identity = try await api.verify(tokens.idToken, client: grant.client, nonce: attempt.nonce, subject: account.subject)
        try Task.checkCancellation()
        account.subject = identity.sub
        account.email = identity.email
        account.session = tokens
        try save(account)
        models = []
        modelID = ""
    }

    private func authorized<T>(_ request: (String) async throws -> T) async throws -> T {
        guard var account = registration, let client = account.client, let subject = account.subject,
              let session = account.session else { throw ChatGPTFailure.expired }
        if session.expires.timeIntervalSinceNow > 60 {
            do { return try await request(session.access) }
            catch ChatGPTFailure.expired { /* Retry only a rejected credential. */ }
        }
        try Task.checkCancellation()
        let next = try await api.refresh(session, client: client)
        if next.idToken != session.idToken {
            _ = try await api.verify(next.idToken, client: client, nonce: nil, subject: subject)
        }
        account.session = next
        try save(account)
        try Task.checkCancellation()
        return try await request(next.access)
    }

    func discover() async throws {
        models = try await authorized { try await api.models($0) }
        if model == nil { modelID = models.first?.id ?? "" }
    }

    func translate(_ text: String, english: Bool) async throws -> String {
        guard let model else { throw ChatGPTFailure.denied }
        let effort = effort
        return try await authorized { token in
            try await api.translate(text, english: english, model: model, effort: effort, token: token)
        }
    }

    func disconnect() async throws {
        guard var account = registration, let client = account.client, let session = account.session else { return }
        unconfirmedRevocation = await !api.revoke(session, client: client)
        account.session = nil
        models = []
        modelID = ""
        try save(account)
    }
}
