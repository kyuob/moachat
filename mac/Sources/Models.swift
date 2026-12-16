import AppKit
import Foundation
import SwiftUI

enum CouncilMode: String, CaseIterable, Codable, Identifiable {
    case fast, debate
    var id: Self { self }
    var title: String { self == .fast ? "빠르게" : "토론하기" }
}

enum AssistantConnection {
    case api, local, mail, demo, unknown

    var title: String {
        switch self {
        case .api: "API 연결"
        case .local: "내 Mac"
        case .mail: "Mac Mail"
        case .demo: "연습 · 가상"
        case .unknown: "연결 정보 없음"
        }
    }

    var icon: String {
        switch self {
        case .api: "bolt.horizontal.circle"
        case .local: "laptopcomputer"
        case .mail: "envelope"
        case .demo: "sparkles"
        case .unknown: "questionmark.circle"
        }
    }
}

enum AnimalAvatarCategory: CaseIterable {
    case cat, dog, other

    var title: String {
        switch self {
        case .cat: "고양이"
        case .dog: "강아지"
        case .other: "동물친구"
        }
    }
}

struct AnimalAvatar: Identifiable {
    let id: String
    let name: String
    let category: AnimalAvatarCategory
}

enum AnimalAvatarPalette {
    static let all = [
        AnimalAvatar(id: "01_cat_cheese", name: "치즈냥", category: .cat),
        AnimalAvatar(id: "02_cat_calico", name: "삼색냥", category: .cat),
        AnimalAvatar(id: "03_cat_tuxedo", name: "턱시도냥", category: .cat),
        AnimalAvatar(id: "04_cat_scottish", name: "스코티시폴드", category: .cat),
        AnimalAvatar(id: "05_cat_ragdoll", name: "랙돌", category: .cat),
        AnimalAvatar(id: "06_cat_russian_blue", name: "러시안블루", category: .cat),
        AnimalAvatar(id: "07_cat_siamese", name: "샴고양이", category: .cat),
        AnimalAvatar(id: "08_cat_white", name: "하얀냥", category: .cat),
        AnimalAvatar(id: "09_cat_black", name: "까망냥", category: .cat),
        AnimalAvatar(id: "10_cat_munchkin", name: "먼치킨", category: .cat),
        AnimalAvatar(id: "11_cat_british", name: "브리티시숏헤어", category: .cat),
        AnimalAvatar(id: "12_cat_bengal", name: "뱅갈냥", category: .cat),
        AnimalAvatar(id: "13_cat_glasses", name: "안경냥", category: .cat),
        AnimalAvatar(id: "14_cat_beret", name: "베레모냥", category: .cat),
        AnimalAvatar(id: "15_dog_maltese", name: "말티즈", category: .dog),
        AnimalAvatar(id: "16_dog_poodle", name: "토이푸들", category: .dog),
        AnimalAvatar(id: "17_dog_bichon", name: "비숑", category: .dog),
        AnimalAvatar(id: "18_dog_corgi", name: "웰시코기", category: .dog),
        AnimalAvatar(id: "19_dog_shiba", name: "시바견", category: .dog),
        AnimalAvatar(id: "20_dog_golden", name: "골든리트리버", category: .dog),
        AnimalAvatar(id: "21_dog_pomeranian", name: "포메라니안", category: .dog),
        AnimalAvatar(id: "22_dog_samoyed", name: "사모예드", category: .dog),
        AnimalAvatar(id: "23_dog_dachshund", name: "닥스훈트", category: .dog),
        AnimalAvatar(id: "24_dog_beagle", name: "비글", category: .dog),
        AnimalAvatar(id: "25_dog_husky", name: "허스키", category: .dog),
        AnimalAvatar(id: "26_dog_chihuahua", name: "치와와", category: .dog),
        AnimalAvatar(id: "27_dog_jindo", name: "진돗개", category: .dog),
        AnimalAvatar(id: "28_dog_french_bulldog", name: "프렌치불독", category: .dog),
        AnimalAvatar(id: "29_rabbit_white", name: "하얀토끼", category: .other),
        AnimalAvatar(id: "30_rabbit_lop", name: "롭이어토끼", category: .other),
        AnimalAvatar(id: "31_fox_red", name: "붉은여우", category: .other),
        AnimalAvatar(id: "32_fox_fennec", name: "사막여우", category: .other),
        AnimalAvatar(id: "33_bear_brown", name: "아기곰", category: .other),
        AnimalAvatar(id: "34_bear_polar", name: "북극곰", category: .other),
        AnimalAvatar(id: "35_panda", name: "판다", category: .other),
        AnimalAvatar(id: "36_red_panda", name: "레서판다", category: .other),
        AnimalAvatar(id: "37_koala", name: "코알라", category: .other),
        AnimalAvatar(id: "38_hamster", name: "햄스터", category: .other),
        AnimalAvatar(id: "39_hedgehog", name: "고슴도치", category: .other),
        AnimalAvatar(id: "40_squirrel", name: "다람쥐", category: .other),
        AnimalAvatar(id: "41_otter", name: "수달", category: .other),
        AnimalAvatar(id: "42_raccoon", name: "라쿤", category: .other),
        AnimalAvatar(id: "43_quokka", name: "쿼카", category: .other),
        AnimalAvatar(id: "44_capybara", name: "카피바라", category: .other),
        AnimalAvatar(id: "45_chick", name: "병아리", category: .other),
        AnimalAvatar(id: "46_penguin", name: "아기펭귄", category: .other),
        AnimalAvatar(id: "47_owl", name: "올빼미", category: .other),
        AnimalAvatar(id: "48_duckling", name: "아기오리", category: .other),
        AnimalAvatar(id: "49_seal", name: "아기물범", category: .other),
        AnimalAvatar(id: "50_alpaca", name: "아기알파카", category: .other)
    ]

    static let byId = Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0) })
}

enum AvatarImageLoader {
    private static let cache = NSCache<NSString, NSImage>()

    static func image(for id: String) -> NSImage? {
        let key = id as NSString
        if let image = cache.object(forKey: key) { return image }

        let bundleImage = Bundle.main.url(forResource: id, withExtension: "png", subdirectory: "Avatars")
            .flatMap { NSImage(contentsOf: $0) }
        let image = bundleImage ?? NSImage(contentsOf: URL(fileURLWithPath: "mac/Resources/Avatars/\(id).png"))
        if let image { cache.setObject(image, forKey: key) }
        return image
    }
}

struct AssistantProfile {
    var displayName: String
    var avatar: String
    let tint: Color
    let sourceChip: String
    let connection: AssistantConnection

    static func provider(_ provider: Provider, demo: Bool = false) -> Self {
        let (name, avatar, tint, source): (String, String, Color, String) = switch provider {
        case .openai: ("Dots", "18_dog_corgi", CouncilTheme.mint, "GPT API")
        case .anthropic: ("Duet", "01_cat_cheese", CouncilTheme.peach, "Claude API")
        case .gemini: ("Spark", "31_fox_red", CouncilTheme.sky, "Gemini API")
        case .perplexity: ("Perplexity", "47_owl", CouncilTheme.butter, "Sonar API")
        case .grok: ("Grok", "42_raccoon", CouncilTheme.lavender, "xAI API")
        case .ollama: ("Kanana", "33_bear_brown", CouncilTheme.sage, "내 Mac")
        }
        return Self(displayName: name, avatar: avatar, tint: tint,
                    sourceChip: demo ? AssistantConnection.demo.title : source,
                    connection: demo ? .demo : (provider.isLocal ? .local : .api))
    }

    static func resolve(_ label: String, external: Bool = false,
                        nicknames: [String: String], avatars: [String: String],
                        mail: [MailAssistant]) -> Self {
        if let app = MacAssistantApp(rawValue: label) {
            return Self(displayName: app.defaultName, avatar: app.defaultAvatar, tint: CouncilTheme.mint,
                        sourceChip: app.appName, connection: .local)
                .customized(name: nicknames[label], avatar: avatars[label])
        }
        if let entry = mail.first(where: { $0.id == label }) {
            return Self(displayName: entry.name.trimmed, avatar: entry.avatar, tint: CouncilTheme.butter,
                        sourceChip: "Mac Mail", connection: .mail)
        }
        if external || label.hasPrefix("mail-") {
            return Self(displayName: label.hasPrefix("mail-") ? "이메일 비서" : "외부 비서",
                        avatar: "47_owl", tint: CouncilTheme.linen,
                        sourceChip: "외부 답변", connection: .unknown)
        }
        let base = label.hasPrefix("synthesis-")
            ? String(label.dropFirst("synthesis-".count))
            : label.components(separatedBy: " · 종합")[0].components(separatedBy: " (종합)")[0]
        if base == "apple-local" || base == "Apple 온디바이스" {
            return Self(displayName: "Apple 온디바이스", avatar: "50_alpaca", tint: CouncilTheme.mint,
                        sourceChip: "Apple Intelligence", connection: .local)
                .customized(name: nicknames["apple-local"], avatar: avatars["apple-local"])
        }
        if let local = LocalOption.all.first(where: { $0.id == base }) {
            return local.profile.customized(name: nicknames[base], avatar: avatars[base])
        }
        let demoProvider: Provider? = switch base {
        case "Claude-mock": .anthropic
        case "Gemini-mock": .gemini
        case "Kanana-local-mock": .ollama
        default: nil
        }
        guard let provider = demoProvider ?? Provider.allCases.first(where: {
            $0.id == base || $0.title == base
        }) else {
            return Self(displayName: label, avatar: "15_dog_maltese", tint: CouncilTheme.linen,
                        sourceChip: AssistantConnection.unknown.title, connection: .unknown)
        }
        return Self.provider(provider, demo: demoProvider != nil)
            .customized(name: nicknames[provider.id], avatar: avatars[provider.id])
    }

    private func customized(name: String?, avatar: String?) -> Self {
        var profile = self
        if let name = name?.trimmed, !name.isEmpty { profile.displayName = name }
        if let avatar, AnimalAvatarPalette.byId[avatar] != nil { profile.avatar = avatar }
        return profile
    }
}

struct LocalOption: Identifiable {
    let id: String
    let provider: Provider
    let source: String
    let guide: String

    static let all = [
        Self(id: "codex-cli", provider: .openai, source: "ChatGPT · Codex", guide: "https://developers.openai.com/codex/cli/"),
        Self(id: "claude-cli", provider: .anthropic, source: "Claude", guide: "https://code.claude.com/docs/en/quickstart"),
        Self(id: "gemini-cli", provider: .gemini, source: "Gemini · AGY", guide: "https://github.com/google-gemini/gemini-cli"),
        Self(id: "ollama", provider: .ollama, source: "내 Mac Ollama", guide: "https://ollama.com")
    ]

    var profile: AssistantProfile {
        let base = AssistantProfile.provider(provider)
        return AssistantProfile(displayName: base.displayName, avatar: base.avatar, tint: base.tint,
                                sourceChip: source, connection: .local)
    }
}

struct DiscoveredAssistant: Decodable {
    let id: String
    let available: Bool
    let models: [String]?
    var ready: Bool { available && (id != "ollama" || models?.isEmpty == false) }
}

struct MailAssistant: Codable, Identifiable {
    var id = "mail-" + UUID().uuidString
    var name = ""
    var email = ""
    var avatar = "47_owl"
    var enabled = false
    var timeoutMinutes = 3

    var valid: Bool {
        !name.trimmed.isEmpty && [3, 5, 10].contains(timeoutMinutes) &&
        email.trimmed.range(of: #"^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$"#, options: .regularExpression) != nil
    }
}

enum Provider: String, CaseIterable, Identifiable {
    case openai, anthropic, gemini, perplexity, grok, ollama

    var id: String { rawValue }

    var title: String {
        switch self {
        case .openai: "OpenAI"
        case .anthropic: "Anthropic"
        case .gemini: "Gemini"
        case .perplexity: "Perplexity"
        case .grok: "Grok"
        case .ollama: "Ollama / Kanana"
        }
    }

    var defaultModel: String {
        switch self {
        case .openai: "gpt-4.1-mini"
        case .anthropic: "claude-sonnet-4-6"
        case .gemini: "gemini-2.5-flash"
        case .perplexity: "sonar"
        case .grok: "grok-3-mini"
        case .ollama: "kanana"
        }
    }

    var isLocal: Bool { self == .ollama }
}

struct ProviderSettings {
    var model: String
    var inputRate = ""
    var outputRate = ""

    static func rate(_ text: String) -> Double? {
        guard let value = Double(text), value.isFinite, value >= 0 else { return nil }
        return value
    }
}

struct BridgeProvider: Encodable {
    let provider: String
    let label: String
    let model: String
    let apiKey: String?
    let inputUsdPerMillion: Double
    let outputUsdPerMillion: Double
}

struct BridgeAssistant: Encodable {
    let id: String
    let label: String
}

struct BridgeMail: Encodable {
    let id: String
    let label: String
    let email: String
    let timeoutSec: Int
}

enum BridgeAction: String, Encodable {
    case discover
    case installMCP = "install_mcp"
}

struct ConversationTurn: Encodable {
    let question: String
    let summary: String
}

struct RunRequest: Encodable {
    let threadId: String
    let conversationHistory: [ConversationTurn]
    let id: String
    let type = "run"
    let question: String
    let mode: CouncilMode
    let useDemo: Bool
    let maxCostUsd: Double
    let maxTotalTokens: Int
    let participants: [BridgeProvider]
    let cliAssistants: [BridgeAssistant]
    let mailAssistants: [BridgeMail]
    let macAppAssistants: [BridgeAssistant]
    let controller: String?
}

struct HistoryRequest: Encodable {
    let id = UUID().uuidString
    let type = "history"
    let groupByThread = true
    let limit = 20
}

struct CancelRequest: Encodable {
    let id = UUID().uuidString
    let type = "cancel"
    let runId: String
}

struct RunTotals: Decodable {
    let totalTokens: Int
    let costUsd: Double
}

struct RunLimits: Decodable {
    let maxCostUsd: Double?
    let maxTotalTokens: Int?
}

struct StructuredAnswer: Decodable {
    let answer: String
    let claims: [String]
    let confidence: Double?
}

struct AnswerEntry: Decodable, Identifiable {
    let label: String
    let response: String
    let source: String
    let value: StructuredAnswer?
    let error: String?
    var id: String { response }
}

struct CritiqueEntry: Decodable, Identifiable {
    let reviewer: String
    let value: StructuredAnswer?
    let error: String?
    var id: String { reviewer }
}

struct CouncilRun: Decodable, Identifiable {
    let threadId: String?
    var roomID: String { threadId ?? id }
    let title: String?
    let runId: String
    let question: String
    let mode: CouncilMode
    let status: String
    let createdAt: String?
    let limits: RunLimits
    let budgetExceeded: Bool
    let answers: [AnswerEntry]
    let critiques: [CritiqueEntry]
    let synthesis: StructuredAnswer?
    let comparison: [AnswerEntry]
    let totals: RunTotals
    let ledger: [RunLedgerEntry]?
    var id: String { runId }

    var date: Date? {
        guard let createdAt else { return nil }
        let parser = ISO8601DateFormatter()
        parser.formatOptions.insert(.withFractionalSeconds)
        if let date = parser.date(from: createdAt) { return date }
        return ISO8601DateFormatter().date(from: createdAt)
    }

    var synthesisLabel: String? {
        guard !budgetExceeded else { return nil }
        return ledger?.first { $0.phase == "synthesis" }?.label
    }
}

struct ConversationThread: Identifiable {
    let id: String
    let turns: [CouncilRun]
    var displayTitle: String {
        turns.reversed().compactMap { $0.title?.trimmed }.first { !$0.isEmpty } ?? turns.first?.question ?? ""
    }

    // SQLite returns newest first, using rowid to break ties.
    static func grouped(_ history: [CouncilRun]) -> [Self] {
        var rooms = Dictionary(grouping: history, by: \.roomID)
        return history.compactMap { run in
            guard let turns = rooms.removeValue(forKey: run.roomID) else { return nil }
            return Self(id: run.roomID, turns: Array(turns.reversed()))
        }
    }
}

struct RunLedgerEntry: Decodable {
    let phase: String
    let label: String
}

struct CouncilEvent: Decodable {
    let type: String
    let runId: String
    let phase: String?
    let label: String?
    let success: Bool?
    let findings: [String]?
    let totals: RunTotals?
    let result: CouncilRun?
}

struct BridgeMessage: Decodable {
    let requestId: String?
    let appId: String?
    let prompt: String?
    let timeoutMs: Int?
    let type: String
    let reqId: String?
    let event: CouncilEvent?
    let snapshot: CouncilRun?
    let run: CouncilRun?
    let runs: [CouncilRun]?
    let message: String?
    let assistants: [DiscoveredAssistant]?
    let mailAvailable: Bool?
    let claudeDesktopMcpInstalled: Bool?
    let mcpSnippet: String?
    let ok: Bool?
}
