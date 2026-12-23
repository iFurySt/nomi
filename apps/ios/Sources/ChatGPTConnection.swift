import UIKit
import Observation

struct ChatGPTRegistration: Codable {
    let host: String
    var client: String?
    var subject: String?
    var email: String?
    var session: ChatGPTSession?
    var automaticSelection: Bool?
}

// One local registration and one operation at a time, including rotating refreshes.
// The note, selection and translation never enter this persisted record.
@MainActor @Observable final class ChatGPTConnection {
    static let shared: ChatGPTConnection = {
        let group = Bundle.main.object(forInfoDictionaryKey: "NomiTranslationKeychainGroup") as? String
        let service = "com.ifuryst.nomi.mobile.chatgpt"
        #if DEBUG
        var debugService = service + ".debug"
        if let suite = ProcessInfo.processInfo.environment["NOMI_UI_LIBRARY"], UUID(uuidString: suite) != nil {
            debugService += "." + suite
        }
        return ChatGPTConnection(service: debugService, accessGroup: group)
        #else
        return ChatGPTConnection(service: service, accessGroup: group)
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
    var automaticSelection: Bool { connected && registration?.automaticSelection == true }
    var modelID = "" { didSet { effort = "" } }
    var effort = ""
    var model: ChatGPTModel? { models.first { $0.id == modelID } }

    init(api: ChatGPTAPI = ChatGPTAPI(), service: String, accessGroup: String? = nil) {
        self.api = api
        vault = DeviceCredential(service: service, accessGroup: accessGroup)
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
        do {
            #if !TRANSLATION_PROVIDER
            if let group = Bundle.main.object(forInfoDictionaryKey: "NomiPrivateKeychainGroup") as? String {
                try vault.migrate(from: group)
            }
            #endif
            let latest = try vault.load()
            if latest?.subject != registration?.subject || latest?.session == nil {
                models = []
                modelID = ""
            }
            registration = latest
        } catch { throw ChatGPTFailure.storage }
    }

    func prepare() async throws {
        try restore()
        if connected && models.isEmpty { try await discover() }
    }

    #if !TRANSLATION_PROVIDER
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
        try await vault.withWriteLease {
            // A new authorization always starts with a fresh choice.
            account.automaticSelection = nil
            try save(account)
        }
        models = []
        modelID = ""
    }

    #endif

    private func authorized<T>(_ request: (String) async throws -> T) async throws -> T {
        let expected = registration
        try restore()
        guard let account = registration, let client = account.client, let subject = account.subject,
              expected?.client == client, expected?.subject == subject,
              let session = account.session else { throw ChatGPTFailure.expired }
        if session.expires.timeIntervalSinceNow > 60 {
            do { return try await request(session.access) }
            catch ChatGPTFailure.expired { /* Retry only a rejected credential. */ }
        }
        try Task.checkCancellation()
        let token = try await vault.withWriteLease {
            try restore()
            guard var latest = registration, latest.client == client, latest.subject == subject,
                  let current = latest.session else { throw ChatGPTFailure.expired }
            if current.refresh != session.refresh { return current.access }
            let next = try await api.refresh(current, client: client)
            if next.idToken != current.idToken {
                _ = try await api.verify(next.idToken, client: client, nonce: nil, subject: subject)
            }
            guard try vault.load()?.session?.refresh == current.refresh else { throw ChatGPTFailure.expired }
            latest.session = next
            try save(latest)
            return next.access
        }
        try Task.checkCancellation()
        return try await request(token)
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

    func setAutomaticSelection(_ enabled: Bool) async throws {
        let expected = registration
        try await vault.withWriteLease {
            try restore()
            guard var current = registration, connected, current.subject == expected?.subject,
                  current.client == expected?.client else { throw ChatGPTFailure.expired }
            current.automaticSelection = enabled
            try save(current)
        }
    }

    enum SelectionPermission { case automatic, once, always }

    // Only the OS Translate command reaches this path. It never runs on copy or selection alone.
    func translateSelection(_ text: String, english: Bool, permission: SelectionPermission) async throws -> String? {
        try Task.checkCancellation()
        try restore()
        guard connected, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              text.utf16.count <= ChatGPTAPI.maxInput else { return nil }
        if permission == .automatic && !automaticSelection { return nil }
        if permission == .always { try await setAutomaticSelection(true) }
        if models.isEmpty { try await discover() }
        try Task.checkCancellation()
        guard let model else { throw ChatGPTFailure.denied }
        return try await authorized { token in
            try Task.checkCancellation()
            if permission != .once && !automaticSelection { return nil }
            return try await api.translate(text, english: english, model: model, effort: "", token: token)
        }
    }

    func disconnect() async throws {
        let revoked: (String, ChatGPTSession)? = try await vault.withWriteLease {
            try restore()
            guard var account = registration, let client = account.client, let session = account.session else { return nil }
            account.session = nil
            account.automaticSelection = nil
            try save(account)
            models = []
            modelID = ""
            return (client, session)
        }
        if let (client, session) = revoked {
            unconfirmedRevocation = await !api.revoke(session, client: client)
        }
    }
}
