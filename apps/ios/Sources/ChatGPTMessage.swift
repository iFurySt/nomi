import SwiftUI

extension ChatGPTFailure {
    var message: LocalizedStringKey {
        switch self {
        case .browser: "无法打开登录窗口。"
        case .callback: "登录回调无效。"
        case .timeout: "登录超时，请重试。"
        case .signingKey: "找不到签名公钥。"
        case .signature: "登录签名无效。"
        case .identity: "身份信息无效。"
        case .audience: "授权与此应用不匹配。"
        case .nonce: "授权与本次登录不匹配。"
        case .account: "账号不匹配，请长按切换账号。"
        case .denied: "此账号尚未授权使用 ChatGPT 方案，或当前不符合使用条件。"
        case .expired: "授权已过期，请重新登录。"
        case .limit: "已达到使用限制，请查看 ChatGPT 用量。"
        case .network: "连接失败，请检查网络后重试。"
        case .response: "未收到完整结果，请重试。"
        case .storage: "无法访问本机钥匙串，请解锁后重试。"
        }
    }
}
