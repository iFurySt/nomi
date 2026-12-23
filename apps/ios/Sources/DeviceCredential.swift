import Foundation
import Security

struct CloudFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String.LocalizationValue) { self.message = AppLanguage.text(message) }
}

struct DeviceCredential<Value: Codable> {
    let service: String
    let accessGroup: String?

    init(service: String, accessGroup: String? = nil) {
        self.service = service
        self.accessGroup = accessGroup
    }

    private var key: [String: Any] {
        var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                kSecAttrAccount as String: "session"]
        query[kSecAttrAccessGroup as String] = accessGroup
        return query
    }

    func migrate(from group: String) throws {
        guard let accessGroup, group != accessGroup else { return }
        let legacy = Self(service: service, accessGroup: group)
        let status = SecItemUpdate(legacy.key as CFDictionary, [kSecAttrAccessGroup: accessGroup] as CFDictionary)
        if status == errSecDuplicateItem {
            // A newer shared registration (even a disconnected one) wins.
            try legacy.save(nil)
        } else if status != errSecSuccess && status != errSecItemNotFound {
            throw ChatGPTFailure.storage
        }
    }

    // SecItemAdd arbitrates refresh-token rotation across the app and its extension.
    // Removing by owner avoids releasing another process's lease after a crash.
    @MainActor func withWriteLease<T>(_ work: () async throws -> T) async throws -> T {
        var lock = key
        lock[kSecAttrAccount as String] = "write"
        let owner = UUID().uuidString
        var item = lock
        item[kSecAttrLabel as String] = owner
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        for _ in 0..<60 {
            try Task.checkCancellation()
            let status = SecItemAdd(item as CFDictionary, nil)
            if status == errSecSuccess {
                defer { release(owner) }
                return try await work()
            }
            guard status == errSecDuplicateItem else { throw ChatGPTFailure.storage }
            var result: CFTypeRef?
            var query = lock
            query[kSecReturnAttributes as String] = true
            if SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
               let attrs = result as? [String: Any], let date = attrs[kSecAttrCreationDate as String] as? Date,
               date.timeIntervalSinceNow < -260, let stale = attrs[kSecAttrLabel as String] as? String {
                release(stale)
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw ChatGPTFailure.timeout

        func release(_ label: String) {
            var query = lock
            query[kSecAttrLabel as String] = label
            SecItemDelete(query as CFDictionary)
        }
    }

    func load() throws -> Value? {
        var query = key
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw CloudFailure("无法读取钥匙串。") }
        return try JSONDecoder().decode(Value.self, from: data)
    }

    func save(_ value: Value?) throws {
        guard let value else {
            let status = SecItemDelete(key as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw CloudFailure("无法清除钥匙串。") }
            return
        }
        let fields: [String: Any] = [kSecValueData as String: try JSONEncoder().encode(value),
                                      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(key as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(key.merging(fields) { _, new in new } as CFDictionary, nil) }
        guard status == errSecSuccess else { throw CloudFailure("无法保存登录凭据。") }
    }
}

final class RejectRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
