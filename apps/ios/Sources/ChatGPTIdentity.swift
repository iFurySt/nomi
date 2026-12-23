import Foundation
import Security

enum ChatGPTFailure: Error {
    case browser, callback, timeout, signingKey, signature, identity, audience, nonce, account
    case denied, expired, limit, response, network, storage
}

struct ChatGPTIdentity: Decodable {
    let sub: String
    let email: String?
    let iss: String
    // OIDC allows a single audience as either a scalar or a one-element array.
    // Only this registration is trusted, even if azp is also present.
    private struct Audience: Decodable {
        let values: [String]

        init(from decoder: Decoder) throws {
            let container = try decoder.singleValueContainer()
            if let value = try? container.decode(String.self) { values = [value] }
            else { values = try container.decode([String].self) }
        }
    }
    private let aud: Audience
    let nonce: String?
    let iat: Double
    let exp: Double
    let nbf: Double?
    let azp: String?

    private struct Header: Decodable { let kid: String, alg: String }
    private struct Keys: Decodable {
        struct Key: Decodable {
            let kid: String, kty: String
            let alg: String?, use: String?, n: String?, e: String?
        }
        let keys: [Key]
    }

    private static func decode(_ value: String) throws -> Data {
        var base = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base += String(repeating: "=", count: (4 - base.count % 4) % 4)
        guard let bytes = Data(base64Encoded: base), !bytes.isEmpty else { throw ChatGPTFailure.identity }
        return bytes
    }

    // SecKey expects an RSA public key as a PKCS#1 sequence of two positive INTEGERs.
    private static func der(_ tag: UInt8, _ bytes: Data) -> Data {
        let body = tag == 2 && bytes.first! >= 128 ? Data([0]) + bytes : bytes
        let size = body.count
        if size < 128 { return Data([tag, UInt8(size)]) + body }
        if size < 256 { return Data([tag, 0x81, UInt8(size)]) + body }
        return Data([tag, 0x82, UInt8(size >> 8), UInt8(size & 255)]) + body
    }

    static func verify(_ token: String, keys: Data, client: String, nonce: String?, subject: String?) throws -> Self {
        let parts = token.components(separatedBy: ".")
        let decoder = JSONDecoder()
        guard parts.count == 3, let header = try? decoder.decode(Header.self, from: decode(parts[0])),
              header.alg == "RS256", !header.kid.isEmpty else { throw ChatGPTFailure.identity }
        guard let jwks = try? decoder.decode(Keys.self, from: keys),
              let key = jwks.keys.first(where: { $0.kid == header.kid && $0.kty == "RSA" }),
              key.alg == nil || key.alg == "RS256", key.use == nil || key.use == "sig",
              let n = try? decode(key.n ?? ""), (256...1024).contains(n.count),
              let e = try? decode(key.e ?? ""), e.count <= 8 else { throw ChatGPTFailure.signingKey }
        let data = der(0x30, der(2, n) + der(2, e))
        let attributes = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPublic] as CFDictionary
        let signed = Data("\(parts[0]).\(parts[1])".utf8)
        let now = Date.now.timeIntervalSince1970
        guard let rsa = SecKeyCreateWithData(data as CFData, attributes, nil) else { throw ChatGPTFailure.signingKey }
        guard SecKeyVerifySignature(rsa, .rsaSignatureMessagePKCS1v15SHA256, signed as CFData,
                                    try decode(parts[2]) as CFData, nil) else { throw ChatGPTFailure.signature }
        guard let claims = try? decoder.decode(Self.self, from: decode(parts[1])),
              claims.iss == ChatGPTAuthorization.issuer, !claims.sub.isEmpty else { throw ChatGPTFailure.identity }
        guard claims.aud.values == [client], claims.azp == nil || claims.azp == client else {
            throw ChatGPTFailure.audience
        }
        guard claims.exp > now - 5, claims.iat <= now + 5, (claims.nbf ?? 0) <= now + 5 else {
            throw ChatGPTFailure.expired
        }
        guard nonce == nil || claims.nonce == nonce else { throw ChatGPTFailure.nonce }
        guard subject == nil || claims.sub == subject else { throw ChatGPTFailure.account }
        return claims
    }
}
