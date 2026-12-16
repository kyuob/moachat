import Foundation
import Security

struct KeychainStore {
    private struct Failure: LocalizedError {
        let status: OSStatus
        var errorDescription: String? {
            (SecCopyErrorMessageString(status, nil) as String?) ?? "Keychain error (\(status))"
        }
    }

    private func query(_ provider: Provider) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "dev.aicouncil.mac",
            kSecAttrAccount as String: provider.id,
        ]
    }

    func read(_ provider: Provider) throws -> String? {
        var attributes = query(provider)
        attributes[kSecReturnData as String] = true
        attributes[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(attributes as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw Failure(status: status) }
        guard let data = item as? Data, let key = String(data: data, encoding: .utf8) else {
            throw Failure(status: errSecDecode)
        }
        return key
    }

    func write(_ key: String, for provider: Provider) throws {
        let attributes = query(provider)
        let data = [kSecValueData as String: Data(key.utf8)]
        var status = SecItemUpdate(attributes as CFDictionary, data as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(attributes.merging(data) { _, value in value } as CFDictionary, nil)
            if status == errSecDuplicateItem {
                status = SecItemUpdate(attributes as CFDictionary, data as CFDictionary)
            }
        }
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    func delete(_ provider: Provider) throws {
        let status = SecItemDelete(query(provider) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
}
