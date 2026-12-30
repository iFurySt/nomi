import Foundation
import CryptoKit

typealias CloudJSON = [String: Any]

struct CloudSession: Codable {
    let site: URL
    let token: String
    let sessionID: String
    let userID: String
    let email: String
    var spaceID: String?
}

enum CredentialVault {
    static func load() throws -> CloudSession? { try vault.load() }
    static func save(_ value: CloudSession?) throws { try vault.save(value) }

    private static var vault: DeviceCredential<CloudSession> {
        DeviceCredential(service: service)
    }

    private static var service: String {
        var service = "com.ifuryst.nomi.mobile.sync"
        #if DEBUG
        if let suite = ProcessInfo.processInfo.environment["NOMI_UI_LIBRARY"], UUID(uuidString: suite) != nil {
            service += "." + suite
        }
        #endif
        return service
    }
}

enum CloudHTTP: LocalizedError {
    case staleCursor, versionConflict
    var errorDescription: String? { AppLanguage.text("请求已过期，请重试。") }
}

enum CloudAPI {
    static let official = "https://nomi.ifuryst.com"
    private static let network = URLSession(configuration: .ephemeral, delegate: RejectRedirects(), delegateQueue: nil)

    static var mobileSite: URL {
        #if DEBUG
        if let override = ProcessInfo.processInfo.environment["NOMI_TEST_SITE"],
           let url = try? site(override), url.host == "127.0.0.1" { return url }
        #endif
        return URL(string: official)!
    }

    @MainActor static var deviceID: String {
        let defaults = UserDefaults.standard
        if let id = defaults.string(forKey: "syncDeviceID") { return id }
        let id = "device." + UUID().uuidString
        defaults.set(id, forKey: "syncDeviceID")
        return id
    }

    static func site(_ input: String) throws -> URL {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var url = URLComponents(string: raw.isEmpty ? official : raw),
              let host = url.host, !host.isEmpty, url.user == nil, url.password == nil,
              url.query == nil, url.fragment == nil, ["", "/", "/api", "/api/"].contains(url.path),
              url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1", "[::1]"].contains(host))
        else { throw CloudFailure("请输入 HTTPS 服务地址。") }
        url.path = ""
        guard let result = url.url else { throw CloudFailure("服务地址无效。") }
        return result
    }

    static func request(_ site: URL, _ path: String, token: String? = nil, method: String = "GET",
                        body: CloudJSON? = nil) async throws -> Any {
        guard let url = URL(string: "api/" + path, relativeTo: site.appendingPathComponent("", isDirectory: true))?.absoluteURL else { throw LibraryError.unsupported }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 25
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await network.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw CloudFailure("服务没有响应。") }
        if !(200..<300).contains(http.statusCode), let body = try? JSONSerialization.jsonObject(with: data) as? CloudJSON,
           let code = body["code"] as? String {
            switch code {
            case "conflict" where http.statusCode == 409 && path.hasSuffix("/commit"): throw CloudHTTP.versionConflict
            case "invalid_credentials": throw CloudFailure("邮箱或密码有误。")
            case "email_ownership_required": throw CloudFailure("Google 无法确认这个外部邮箱的当前归属。请使用 Gmail、Google Workspace 或 Apple 登录。")
            case "verified_email_required": throw CloudFailure("请允许登录服务分享已验证的邮箱后重试。")
            case "identity_in_use": throw CloudFailure("账号已有其他关联。")
            case "provider_unavailable": throw CloudFailure("这种登录方式暂未开放。")
            case "invalid_proof": throw CloudFailure("身份验证已过期，请重试。")
            case "rate_limited": throw CloudFailure("尝试过于频繁，请稍后再试。")
            default: break
            }
        }
        if http.statusCode == 410 { throw CloudHTTP.staleCursor }
        if http.statusCode == 409 { throw LibraryError.conflict }
        if http.statusCode == 401 { throw CloudFailure("登录已失效，请重新登录。") }
        guard (200..<300).contains(http.statusCode), data.count <= 8 * 1024 * 1024 else {
            throw CloudFailure("同步服务返回错误（\(http.statusCode)）。")
        }
        return try JSONSerialization.jsonObject(with: data)
    }

    static func upload(_ data: Data, digest: String, session: CloudSession, space: String) async throws {
        let url = session.site.appending(components: "api", "v1", "spaces", space, "objects", digest)
        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer " + session.token, forHTTPHeaderField: "Authorization")
        let (_, response) = try await network.upload(for: request, from: data)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw CloudFailure("附件上传失败，稍后会重试。")
        }
    }

    struct TemporaryObjectFailure: Error {}

    static func objectData(session: CloudSession, space: String, digest: String, bytes: Int) async throws -> Data {
        let url = session.site.appending(components: "api", "v1", "spaces", space, "objects", digest)
        var request = URLRequest(url: url)
        request.timeoutInterval = 25
        request.setValue("Bearer " + session.token, forHTTPHeaderField: "Authorization")
        let (file, response) = try await network.download(for: request)
        defer { try? FileManager.default.removeItem(at: file) }
        let status = (response as? HTTPURLResponse)?.statusCode
        if let status, [408, 500, 502, 503, 504].contains(status) {
            throw TemporaryObjectFailure()
        }
        guard status == 200,
              try file.resourceValues(forKeys: [.fileSizeKey]).fileSize == bytes else { throw LibraryError.unsupported }
        let data = try Data(contentsOf: file)
        guard SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == digest else { throw LibraryError.unsupported }
        return data
    }

    static func identifier(_ text: String) -> UUID {
        let hex = SHA256.hash(data: Data(text.utf8)).prefix(16).map { String(format: "%02x", $0) }
        return UUID(uuidString: [0..<4, 4..<6, 6..<8, 8..<10, 10..<16].map { hex[$0].joined() }.joined(separator: "-"))!
    }

    static func base64URL(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    static func identity(site: URL, result: CloudJSON?) throws -> CloudSession {
        guard let token = result?["token"] as? String, let sessionID = result?["sessionId"] as? String,
              let user = result?["user"] as? CloudJSON, let uid = user["id"] as? String, let email = user["email"] as? String
        else { throw CloudFailure("未收到完整的登录凭据。") }
        return CloudSession(site: site, token: token, sessionID: sessionID, userID: uid, email: email)
    }
}
