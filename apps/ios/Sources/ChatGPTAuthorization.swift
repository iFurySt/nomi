import AuthenticationServices
import CryptoKit
import Network

// Open-source plan usage registers each local host directly with OpenAI.
struct ChatGPTAuthorization {
    static let issuer = "https://auth.openai.com"
    static let resource = "https://api.openai.com/v1"
    let state = random(), nonce = random(), verifier = random()
    let client: String?
    let host: String
    let hint: String?

    private static func random() -> String {
        SymmetricKey(size: .bits256).withUnsafeBytes { CloudAPI.base64URL(Data($0)) }
    }

    func url(redirect: String) -> URL {
        var fields = [
            "client_id": client ?? "dynamic_agent_client", "ext_agent_host_id": host,
            "redirect_uri": redirect, "resource": Self.resource, "response_type": "code",
            "scope": "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
            "state": state, "nonce": nonce, "code_challenge_method": "S256",
            "code_challenge": CloudAPI.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        ]
        if client == nil { fields["agent_name_hint"] = "Nomi" }
        else { fields["id_token_hint"] = hint }
        var url = URLComponents(string: Self.issuer + "/api/accounts/authorize")!
        url.queryItems = fields.map(URLQueryItem.init)
        return url.url!
    }

    struct Grant {
        let client: String
        let code: String
        let redirect: String
    }

    // Unrelated browser requests (including favicon probes) cannot consume an attempt.
    func parse(_ request: String, port: UInt16) throws -> Grant? {
        let lines = request.components(separatedBy: "\r\n")
        let parts = lines[0].split(separator: " ")
        let host = "127.0.0.1:\(port)"
        let hosts = lines.filter { $0.lowercased().hasPrefix("host:") }
        guard parts.count == 3, parts[0] == "GET", parts[1].hasPrefix("/auth/callback?"),
              hosts.count == 1, hosts[0].dropFirst(5).trimmingCharacters(in: .whitespaces) == host,
              let url = URLComponents(string: String(parts[1])), url.fragment == nil,
              let items = url.queryItems, Set(items.map(\.name)).count == items.count else { return nil }
        func field(_ name: String) -> String? { items.first { $0.name == name }?.value }
        guard field("state") == state else { return nil }
        guard !items.contains(where: { $0.name == "error" }) else { throw ChatGPTFailure.denied }
        guard let issued = field("client_id") ?? client, !issued.isEmpty, issued != "dynamic_agent_client",
              client == nil || issued == client, let code = field("code"), !code.isEmpty else {
            throw ChatGPTFailure.callback
        }
        return Grant(client: issued, code: code, redirect: "http://\(host)/auth/callback")
    }
}

@MainActor final class ChatGPTBrowser: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    private var listener: NWListener?
    private var connections: [NWConnection] = []
    private var timeout: Task<Void, Never>?
    private var pending: CheckedContinuation<ChatGPTAuthorization.Grant, Error>?
    private let window: UIWindow

    init(window: UIWindow) { self.window = window }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window }

    func authorize(_ attempt: ChatGPTAuthorization, open: ((URL) -> Void)? = nil) async throws -> ChatGPTAuthorization.Grant {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        guard let server = try? NWListener(using: parameters) else { throw ChatGPTFailure.browser }
        listener = server
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                pending = continuation
                server.newConnectionHandler = { [weak self] connection in
                    MainActor.assumeIsolated {
                        guard let self, self.connections.count < 8, let port = self.listener?.port else {
                            connection.cancel()
                            return
                        }
                        self.connections.append(connection)
                        connection.start(queue: .main)
                        self.receive(connection, attempt: attempt, port: port.rawValue)
                        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
                            self?.close(connection)
                        }
                    }
                }
                server.stateUpdateHandler = { [weak self] state in
                    MainActor.assumeIsolated {
                        guard let self, self.pending != nil else { return }
                        switch state {
                        case .ready:
                            guard self.session == nil, let port = self.listener?.port else { return }
                            let redirect = "http://127.0.0.1:\(port.rawValue)/auth/callback"
                            let url = attempt.url(redirect: redirect)
                            if let open { return open(url) }
                            let browser = ASWebAuthenticationSession(url: url, callbackURLScheme: nil) {
                                [weak self] _, error in
                                Task { @MainActor in
                                    let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                                    self?.finish(.failure(cancelled ? CancellationError() : ChatGPTFailure.browser))
                                }
                            }
                            browser.presentationContextProvider = self
                            browser.prefersEphemeralWebBrowserSession = true
                            self.session = browser
                            if !browser.start() { self.finish(.failure(ChatGPTFailure.browser)) }
                        case .failed: self.finish(.failure(ChatGPTFailure.browser))
                        default: break
                        }
                    }
                }
                timeout = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(300))
                    if !Task.isCancelled { self?.finish(.failure(ChatGPTFailure.timeout)) }
                }
                server.start(queue: .main)
            }
        } onCancel: {
            Task { @MainActor in self.finish(.failure(CancellationError())) }
        }
    }

    private func receive(_ connection: NWConnection, attempt: ChatGPTAuthorization, port: UInt16, buffer: Data = Data()) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] bytes, _, done, error in
            MainActor.assumeIsolated {
                guard let self, self.pending != nil else { return }
                let data = buffer + (bytes ?? Data())
                guard data.count <= 16384, error == nil else { return self.close(connection) }
                guard let end = data.range(of: Data("\r\n\r\n".utf8)) else {
                    if done { return self.close(connection) }
                    return self.receive(connection, attempt: attempt, port: port, buffer: data)
                }
                let request = String(decoding: data[..<end.lowerBound], as: UTF8.self)
                let result = Result { try attempt.parse(request, port: port) }
                let status: String
                if case .success(.some) = result { status = "200 OK" } else { status = "400 Bad Request" }
                let reply = "HTTP/1.1 \(status)\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
                connection.send(content: Data(reply.utf8), completion: .contentProcessed { _ in
                    MainActor.assumeIsolated {
                        self.close(connection)
                        switch result {
                        case .success(let grant?): self.finish(.success(grant))
                        case .failure(let error): self.finish(.failure(error))
                        default: break
                        }
                    }
                })
            }
        }
    }

    private func close(_ connection: NWConnection) {
        connection.cancel()
        connections.removeAll { $0 === connection }
    }

    private func finish(_ result: Result<ChatGPTAuthorization.Grant, Error>) {
        guard let continuation = pending else { return }
        pending = nil
        timeout?.cancel()
        listener?.cancel()
        connections.forEach { $0.cancel() }
        connections.removeAll()
        session?.cancel()
        continuation.resume(with: result)
    }
}
