#if DEBUG
import XCTest
import SwiftUI
import CryptoKit
@testable import NomiMobile

private final class ChatGPTFixture: URLProtocol {
    static let catalog = """
    {"models":[{"slug":"private","visibility":"hide","display_name":"Hidden"},
    {"slug":"demo","visibility":"list","display_name":"Demo","supported_reasoning_levels":[{"effort":"low"}]}]}
    """
    static let deltas = """
    data: {"type":"response.output_text.delta","delta":"早班车"}

    data: {"type":"response.output_text.delta","delta":"九点出发。"}

    """
    static let complete = deltas + "\ndata: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\"}}\n\n"
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        var code = 200
        let reply: String
        switch url.absoluteString {
        case "https://api.openai.com/v1/models":
            if request.value(forHTTPHeaderField: "Authorization") != "Bearer fresh" { code = 401 }
            reply = Self.catalog
        case "https://auth.openai.com/api/accounts/oauth/token":
            XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
            reply = #"{"access_token":"fresh","token_type":"Bearer","expires_in":3600,"refresh_token":"new"}"#
        case "https://api.openai.com/v1/responses":
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer fresh")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Accept"), "text/event-stream")
            var data = request.httpBody ?? Data()
            if let stream = request.httpBodyStream {
                stream.open()
                defer { stream.close() }
                var bytes = [UInt8](repeating: 0, count: 1024)
                while stream.hasBytesAvailable {
                    let count = stream.read(&bytes, maxLength: bytes.count)
                    if count <= 0 { break }
                    data.append(contentsOf: bytes.prefix(count))
                }
            }
            let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            XCTAssertEqual(body?["model"] as? String, "demo")
            XCTAssertEqual(body?["stream"] as? Bool, true)
            XCTAssertEqual(body?["store"] as? Bool, false)
            XCTAssertEqual(body?["input"] as? [[String: String]], [["role": "user", "content": "Train"]])
            XCTAssertNil(body?["tools"])
            XCTAssertNil(body?["reasoning"])
            if (body?["instructions"] as? String)?.contains("into English") == true { code = 429 }
            reply = Self.complete
        case "https://auth.openai.com/api/accounts/oauth/revoke":
            XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
            reply = ""
        default:
            XCTFail("Unexpected host or path")
            code = 404
            reply = ""
        }
        let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(reply.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class ChatGPTTests: XCTestCase {
    func testAuthorizationBindsCallbackAndPKCE() throws {
        let flow = ChatGPTAuthorization(client: nil, host: "test", hint: nil)
        let redirect = "http://127.0.0.1:8080/auth/callback"
        let url = flow.url(redirect: redirect)
        XCTAssertEqual(url.host, "auth.openai.com")
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!
        XCTAssertTrue(query.contains(URLQueryItem(name: "code_challenge", value:
            CloudAPI.base64URL(Data(SHA256.hash(data: Data(flow.verifier.utf8)))))))
        XCTAssertFalse(url.absoluteString.contains(flow.verifier))
        let request = "GET /auth/callback?state=\(flow.state)&code=test&client_id=issued HTTP/1.1\r\nHost: 127.0.0.1:8080"
        let grant = try XCTUnwrap(flow.parse(request, port: 8080))
        XCTAssertEqual(grant.redirect, redirect)
        XCTAssertEqual(grant.client, "issued")
        XCTAssertNil(try flow.parse(request, port: 8081))
        for (before, after) in [("state=", "state=bad"), ("callback?", "callback?code=other&"), ("GET", "POST"),
                                ("127.0.0.1", "localhost"), ("/auth/callback", "/other")] {
            XCTAssertNil(try flow.parse(request.replacingOccurrences(of: before, with: after), port: 8080))
        }
        XCTAssertThrowsError(try flow.parse(request.replacingOccurrences(of: "code=test", with: "error=access_denied"), port: 8080))
        let returning = ChatGPTAuthorization(client: "original", host: "test", hint: nil)
        XCTAssertThrowsError(try returning.parse(request.replacingOccurrences(of: flow.state, with: returning.state), port: 8080))
    }

    @MainActor func testLocalCallbackListener() async throws {
        let window = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first)
        let flow = ChatGPTAuthorization(client: nil, host: "test", hint: nil)
        let task = Task {
            try await ChatGPTBrowser(window: window).authorize(flow) { url in
                let query = URLComponents(url: url, resolvingAgainstBaseURL: false)!.queryItems!
                let redirect = query.first { $0.name == "redirect_uri" }!.value!
                XCTAssertTrue(redirect.hasPrefix("http://127.0.0.1:"))
                Task {
                    let callback = URL(string: redirect + "?state=\(flow.state)&code=synthetic&client_id=fixture")!
                    _ = try? await URLSession(configuration: .ephemeral).data(from: callback)
                }
            }
        }
        defer { task.cancel() }
        let timeout = Task { try? await Task.sleep(for: .seconds(6)); task.cancel() }
        defer { timeout.cancel() }
        let grant = try await task.value
        XCTAssertEqual(grant.client, "fixture")
    }

    func testIdentityRequiresTrustedSignatureAndBoundClaims() throws {
        let config = [kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
                      kSecAttrKeySizeInBits as String: 2048] as [String: Any]
        let key = try XCTUnwrap(SecKeyCreateRandomKey(config as CFDictionary, nil))
        let pub = try XCTUnwrap(SecKeyCopyPublicKey(key))
        let der = try XCTUnwrap(SecKeyCopyExternalRepresentation(pub, nil) as Data?)
        // Test fixture uses the system's 2048-bit modulus and exponent 65537.
        XCTAssertEqual(der.suffix(5), Data([2, 3, 1, 0, 1]))
        let n = CloudAPI.base64URL(der.dropLast(5).suffix(256))
        let keys = Data(#"{"keys":[{"kid":"test","kty":"RSA","n":"\#(n)","e":"AQAB"}]}"#.utf8)
        let header = CloudAPI.base64URL(Data(#"{"kid":"test","alg":"RS256"}"#.utf8))
        func token(expiry: TimeInterval, audience: String = #""bound""#, party: String = "bound") throws -> String {
            let payload = CloudAPI.base64URL(Data(#"{"iss":"https://auth.openai.com","aud":\#(audience),"azp":"\#(party)","sub":"subject","exp":\#(expiry),"iat":1,"nonce":"nonce"}"#.utf8))
            let input = header + "." + payload
            let signature = try XCTUnwrap(SecKeyCreateSignature(key, .rsaSignatureMessagePKCS1v15SHA256,
                                                               Data(input.utf8) as CFData, nil) as Data?)
            return input + "." + CloudAPI.base64URL(signature)
        }
        let signed = try token(expiry: Date.now.timeIntervalSince1970 + 300)
        func verify(_ jwt: String, client: String = "bound", nonce: String = "nonce", sub: String = "subject") throws -> String {
            try ChatGPTIdentity.verify(jwt, keys: keys, client: client, nonce: nonce, subject: sub).sub
        }
        XCTAssertEqual(try verify(signed), "subject")
        let future = Date.now.timeIntervalSince1970 + 300
        XCTAssertEqual(try verify(token(expiry: future, audience: #"["bound"]"#)), "subject")
        for invalid in [#"["other"]"#, #"["bound","untrusted"]"#, "[]", "42"] {
            XCTAssertThrowsError(try verify(token(expiry: future, audience: invalid)))
        }
        XCTAssertThrowsError(try verify(token(expiry: future, party: "other")))
        XCTAssertThrowsError(try verify(signed + "A"))
        XCTAssertThrowsError(try verify(signed, client: "other")) { XCTAssertEqual($0 as? ChatGPTFailure, .audience) }
        XCTAssertThrowsError(try verify(signed, nonce: "other")) { XCTAssertEqual($0 as? ChatGPTFailure, .nonce) }
        XCTAssertThrowsError(try verify(signed, sub: "other")) { XCTAssertEqual($0 as? ChatGPTFailure, .account) }
        XCTAssertThrowsError(try verify(token(expiry: 1)))
    }

    func testPermissionAndTerminalEventRequired() throws {
        XCTAssertThrowsError(try ChatGPTSession(Data(#"{"scope":"openid profile","token_type":"Bearer","access_token":"id","expires_in":300,"id_token":"jwt","refresh_token":"r"}"#.utf8)))
        for reply in [ChatGPTFixture.deltas, "data: {\"type\":\"response.failed\"}", "data: [DONE]"] {
            XCTAssertThrowsError(try ChatGPTAPI.translation(Data(reply.utf8)))
        }
        XCTAssertEqual(try ChatGPTAPI.translation(Data(ChatGPTFixture.complete.utf8)), "早班车九点出发。")
    }

    @MainActor private func fixture(_ vault: DeviceCredential<ChatGPTRegistration>) throws -> ChatGPTConnection {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ChatGPTFixture.self]
        let session = try ChatGPTSession(Data(#"{"scope":"openid chatgpt.tokens.use.direct","access_token":"old","id_token":"synthetic","refresh_token":"old","token_type":"Bearer","expires_in":3600}"#.utf8))
        try vault.save(ChatGPTRegistration(host: "test", client: "fixture", subject: "test", email: "reader@example.com", session: session))
        return ChatGPTConnection(api: ChatGPTAPI(configuration: config), service: vault.service)
    }

    @MainActor func testTranslationRefreshUsageAndDisconnect() async throws {
        let vault = DeviceCredential<ChatGPTRegistration>(service: "test." + UUID().uuidString)
        defer { try? vault.save(nil) }
        let connection = try fixture(vault)
        try connection.restore()
        XCTAssertTrue(connection.connected)
        XCTAssertTrue(connection.models.isEmpty)
        let result = try await connection.translateSelection("Train", english: false, permission: .once)
        XCTAssertEqual(connection.models.map(\.id), ["demo"])
        XCTAssertEqual(try vault.load()?.session?.refresh, "new")
        XCTAssertEqual(result, "早班车九点出发。")
        await connection.perform { _ = try await connection.translateSelection("Train", english: true, permission: .once) }
        XCTAssertEqual(connection.failure, .limit)
        try await connection.disconnect()
        let saved = try XCTUnwrap(vault.load())
        XCTAssertNil(saved.session)
        XCTAssertEqual(saved.client, "fixture")
        XCTAssertFalse(connection.connected)
        XCTAssertTrue(connection.models.isEmpty)
    }

    @MainActor func testSharedSessionMovesOnceAndDisconnectInvalidatesOpenSelection() async throws {
        let service = "test." + UUID().uuidString
        let group = try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "NomiTranslationKeychainGroup") as? String)
        let legacy = DeviceCredential<ChatGPTRegistration>(service: service, accessGroup:
            try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "NomiPrivateKeychainGroup") as? String))
        let shared = DeviceCredential<ChatGPTRegistration>(service: service, accessGroup: group)
        defer { try? shared.save(nil); try? legacy.save(nil) }
        _ = try fixture(legacy)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ChatGPTFixture.self]
        let app = ChatGPTConnection(api: ChatGPTAPI(configuration: config), service: service, accessGroup: group)
        let selection = ChatGPTConnection(api: ChatGPTAPI(configuration: config), service: service, accessGroup: group)
        try app.restore()
        XCTAssertNil(try legacy.load())
        XCTAssertTrue(app.connected)
        try selection.restore()
        XCTAssertTrue(selection.connected)
        XCTAssertTrue(selection.models.isEmpty)
        _ = try await selection.translateSelection("Train", english: false, permission: .once)
        try app.restore()
        XCTAssertEqual(try shared.load()?.session?.refresh, "new")
        try await app.disconnect()
        let stale = try await selection.translateSelection("Train", english: false, permission: .once)
        XCTAssertNil(stale)
        XCTAssertFalse(selection.connected)
        XCTAssertNil(try shared.load()?.session)
    }

    @MainActor func testSelectionRequiresOptInAndHonorsWithdrawal() async throws {
        let vault = DeviceCredential<ChatGPTRegistration>(service: "test." + UUID().uuidString)
        defer { try? vault.save(nil) }
        let selection = try fixture(vault)
        let untouched = try await selection.translateSelection("Train", english: false, permission: .automatic)
        XCTAssertNil(untouched)
        XCTAssertTrue(selection.models.isEmpty)
        XCTAssertEqual(try vault.load()?.session?.refresh, "old")
        let once = try await selection.translateSelection("Train", english: false, permission: .once)
        XCTAssertEqual(once, "早班车九点出发。")
        XCTAssertFalse(selection.automaticSelection)
        let always = try await selection.translateSelection("Train", english: false, permission: .always)
        XCTAssertEqual(always, once)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ChatGPTFixture.self]
        let next = ChatGPTConnection(api: ChatGPTAPI(configuration: config), service: vault.service)
        let direct = try await next.translateSelection("Train", english: false, permission: .automatic)
        XCTAssertEqual(direct, once)
        let oversized = try await next.translateSelection(String(repeating: "a", count: 12001), english: false, permission: .automatic)
        XCTAssertNil(oversized)
        try await selection.setAutomaticSelection(false)
        let withdrawn = try await next.translateSelection("Train", english: false, permission: .automatic)
        XCTAssertNil(withdrawn)
        try await selection.setAutomaticSelection(true)
        try await selection.disconnect()
        XCTAssertNil(try vault.load()?.automaticSelection)
        let disconnected = try await next.translateSelection("Train", english: false, permission: .automatic)
        XCTAssertNil(disconnected)
    }

    @MainActor func testAccountRowRestoresWithoutFetchingModels() async throws {
        let vault = DeviceCredential<ChatGPTRegistration>(service: "test." + UUID().uuidString)
        defer { try? vault.save(nil) }
        let connection = try fixture(vault)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let previous = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true; previous?.makeKey() }
        window.rootViewController = UIHostingController(rootView:
            ChatGPTAccountRow(connection: connection).environment(\.locale, Locale(identifier: "zh-Hans"))
        )
        window.makeKeyAndVisible()
        let ready = NSPredicate { _, _ in connection.connected || connection.failure != nil }
        await fulfillment(of: [XCTNSPredicateExpectation(predicate: ready, object: nil)], timeout: 10)
        XCTAssertNil(connection.failure)
        XCTAssertTrue(connection.connected)
        XCTAssertTrue(connection.models.isEmpty)
    }
}
#endif
