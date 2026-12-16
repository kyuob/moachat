import Foundation
import SwiftUI

@MainActor
final class CouncilViewModel: ObservableObject {
    private static let avatarsKey = "ai_council_avatars_v1"
    private static let controllerKey = "ai_council_controller_v2"

    private let bridge = CoreBridge()
    private let keychain = KeychainStore()
    private var settings = Dictionary(uniqueKeysWithValues: Provider.allCases.map {
        ($0, ProviderSettings(model: $0.defaultModel))
    })
    private var runRequestID: String?
    private var historyRequestID: String?
    @Published private var historyChangeID: String?
    private var cancelRequestID: String?
    private var activeRunID: String?
    private var queuedMacRequests: Set<String> = []
    private var answerLabels: [String] = []
    private var findingsByRun: [String: [String]] = [:]

    @Published var maxCostText = "0.25"
    @Published var maxTokensText = "20000"
    @Published var useDemo = true
    @Published var mode: CouncilMode = .fast
    @Published var selectedProviders: Set<Provider> = []
    @Published private(set) var assistants: [DiscoveredAssistant] = []
    @Published private(set) var enabledLocal: Set<String> = []
    @Published private(set) var discoveryID: String?
    @Published private(set) var installID: String?
    @Published private(set) var discoveryError: String?
    @Published private(set) var mailAvailable = false
    @Published private(set) var mcpInstalled = false
    @Published private(set) var mcpSnippet = ""
    @Published private(set) var mcpStatus: String?
    @Published private(set) var appleAvailability = AppleModelBridge.shared.availability
    private var appleMembers: [String] {
        appleAvailability == .available && enabledLocal.contains("apple-local") ? ["apple-local"] : []
    }
    @Published private(set) var installedMacApps: Set<String> = []
    @Published private(set) var accessibilityTrusted = false
    @Published var enabledMacApps: Set<String> = [] {
        didSet { UserDefaults.standard.set(Array(enabledMacApps), forKey: "enabledMacApps") }
    }
    private var macMembers: [String] {
        MacAssistantApp.allCases.map(\.id).filter { installedMacApps.contains($0) && enabledMacApps.contains($0) }
    }

    @Published var mailAssistants: [MailAssistant] {
        didSet { UserDefaults.standard.set(try? JSONEncoder().encode(mailAssistants), forKey: "mailAssistants") }
    }
    @Published var preferredController: String {
        didSet { UserDefaults.standard.set(preferredController, forKey: Self.controllerKey) }
    }
    @Published private(set) var avatars: [String: String]
    @Published private(set) var activeController: String?
    @Published var question = ""
    @Published var error: String?
    @Published private(set) var keyedProviders: Set<Provider> = []
    @Published private(set) var history: [CouncilRun] = []
    @Published private(set) var selectedThreadID: String?
    var threads: [ConversationThread] { ConversationThread.grouped(history) }
    var displayedThreadRuns: [CouncilRun] {
        guard let selectedThreadID else { return [] }
        var turns = history.reversed().filter { $0.roomID == selectedThreadID && $0.id != displayedRun?.id }
        if let displayedRun { turns.append(displayedRun) }
        return turns
    }
    @Published private(set) var displayedRun: CouncilRun?
    @Published private(set) var activeQuestion: String?
    @Published private(set) var activeMode: CouncilMode?
    @Published private(set) var isRunning = false
    @Published private(set) var isStopping = false
    @Published private(set) var phase: String?
    @Published private(set) var typingLabels: [String] = []
    @Published private(set) var findings: [String] = []
    @Published private(set) var budgetReached = false
    @Published private(set) var liveTotals: RunTotals?

    init() {
        let defaults = UserDefaults.standard
        preferredController = defaults.string(forKey: Self.controllerKey) ?? ""
        enabledMacApps = Set(defaults.stringArray(forKey: "enabledMacApps") ?? [])
            .intersection(MacAssistantApp.allCases.map(\.id))
        enabledLocal = Set(defaults.stringArray(forKey: "enabledLocal") ?? [])
        mailAssistants = defaults.data(forKey: "mailAssistants").flatMap {
            try? JSONDecoder().decode([MailAssistant].self, from: $0)
        } ?? [MailAssistant(name: "네이버 버드")]
        let savedAvatars = defaults.dictionary(forKey: Self.avatarsKey) as? [String: String] ?? [:]
        avatars = savedAvatars.filter { AnimalAvatarPalette.byId[$0.value] != nil }
        bridge.onMessage = { [weak self] in self?.receive($0) }
        bridge.onFailure = { [weak self] message in
            if self?.discoveryID != nil { self?.discoveryError = "비서 찾기가 중단됐어요. 다시 찾아 주세요." }
            if self?.installID != nil { self?.mcpStatus = "연결이 중단됐어요. 다시 시도해 주세요." }
            self?.historyChangeID = nil
            self?.discoveryID = nil
            self?.installID = nil
            self?.error = message
            self?.finish()
        }
    }

    var canSend: Bool {
        !isRunning && historyChangeID == nil && !question.trimmed.isEmpty && (useDemo || (discoveryID == nil && controller != nil)) && validBudget
    }

    private var maxCost: Double? { ProviderSettings.rate(maxCostText.trimmed) }
    private var maxTokens: Int? {
        guard let tokens = Int(maxTokensText.trimmed), (0...9_007_199_254_740_991).contains(tokens) else {
            return nil
        }
        return tokens
    }
    var validBudget: Bool { maxCost != nil && maxTokens != nil }

    var readyIDs: [String] {
        LocalOption.all.map(\.id).filter { id in assistants.contains { $0.id == id && $0.ready } }
    }

    private var localIDs: [String] { readyIDs.filter(enabledLocal.contains) }
    private var apiProviders: [Provider] {
        Provider.allCases.filter { !$0.isLocal && selectedProviders.contains($0) && keyedProviders.contains($0) }
    }
    private var enabledMail: [MailAssistant] {
        mailAvailable ? mailAssistants.filter { $0.enabled && $0.valid } : []
    }
    var controllerOptions: [String] { localIDs + apiProviders.map(\.id) + appleMembers }
    var controller: String? {
        controllerOptions.contains(preferredController) ? preferredController : controllerOptions.first
    }

    var memberLabels: [String] {
        if isRunning { return answerLabels }
        return useDemo ? ["Claude-mock", "Gemini-mock", "Kanana-local-mock"] : controllerOptions + enabledMail.map(\.id) + macMembers
    }

    func setLocal(_ id: String, enabled: Bool) {
        if enabled { enabledLocal.insert(id) } else { enabledLocal.remove(id) }
        UserDefaults.standard.set(true, forKey: "customizedLocal")
        UserDefaults.standard.set(Array(enabledLocal), forKey: "enabledLocal")
    }

    func refreshMacApps() {
        appleAvailability = AppleModelBridge.shared.availability
        installedMacApps = Set(MacAssistantApp.allCases.filter { MacAppBridge.shared.isInstalled($0) }.map(\.id))
        accessibilityTrusted = MacAppBridge.isAccessibilityTrusted
    }

    func discover() {
        guard discoveryID == nil, installID == nil, !isRunning else { return }
        refreshMacApps()
        discoveryError = nil
        do { discoveryID = try bridge.perform(.discover) }
        catch { discoveryError = error.localizedDescription }
    }

    func installMCP() {
        guard installID == nil, discoveryID == nil else { return }
        mcpStatus = nil
        do { installID = try bridge.perform(.installMCP) }
        catch { mcpStatus = error.localizedDescription }
    }

    func setAvatar(_ avatar: String, for label: String) {
        guard AnimalAvatarPalette.byId[avatar] != nil else { return }
        avatars[label] = avatar
        UserDefaults.standard.set(avatars, forKey: Self.avatarsKey)
    }

    func start() {
        discover()
        for provider in Provider.allCases where !provider.isLocal {
            do {
                if try keychain.read(provider) != nil { keyedProviders.insert(provider) }
                else { keyedProviders.remove(provider) }
            } catch {
                self.error = error.localizedDescription
            }
        }
        refreshHistory()
    }

    func shutdown() {
        AppleModelBridge.shared.cancelAll()
        MacAppBridge.shared.cancelAll()
        bridge.stop()
    }

    func configuration(for provider: Provider) -> ProviderSettings {
        settings[provider] ?? ProviderSettings(model: provider.defaultModel)
    }

    func saveSettings(_ configuration: ProviderSettings, key: String, for provider: Provider) throws {
        if !provider.isLocal && !key.trimmed.isEmpty {
            try keychain.write(key.trimmed, for: provider)
            keyedProviders.insert(provider)
        }
        settings[provider] = configuration
    }

    func deleteKey(for provider: Provider) throws {
        try keychain.delete(provider)
        keyedProviders.remove(provider)
        selectedProviders.remove(provider)
    }

    private func providerRequest(_ provider: Provider) throws -> BridgeProvider {
        let config = configuration(for: provider)
        let key = provider.isLocal ? nil : try keychain.read(provider)
        if !provider.isLocal && (key ?? "").isEmpty {
            throw InputFailure.missingKey(provider)
        }
        guard provider.isLocal || (
            ProviderSettings.rate(config.inputRate) != nil && ProviderSettings.rate(config.outputRate) != nil
        ) else {
            throw InputFailure.missingRates(provider)
        }
        return BridgeProvider(
            provider: provider.id, label: provider.id,
            model: config.model, apiKey: key,
            inputUsdPerMillion: ProviderSettings.rate(config.inputRate) ?? 0,
            outputUsdPerMillion: ProviderSettings.rate(config.outputRate) ?? 0
        )
    }

    func send() {
        guard canSend, let maxCost, let maxTokens else { return }
        do {
            let local = useDemo ? [] : localIDs
            var participants = try (useDemo ? [] : apiProviders).map { try providerRequest($0) }
            if local.contains("ollama") {
                participants.append(try providerRequest(.ollama))
            }
            let context = displayedThreadRuns.suffix(4).compactMap { turn -> ConversationTurn? in
                guard turn.status == "completed", let summary = turn.synthesis?.answer else { return nil }
                return ConversationTurn(question: String(turn.question.prefix(240)), summary: String(summary.prefix(480)))
            }
            let request = RunRequest(
                threadId: selectedThreadID ?? UUID().uuidString, conversationHistory: context,
                id: UUID().uuidString, question: question.trimmed, mode: mode, useDemo: useDemo,
                maxCostUsd: maxCost, maxTotalTokens: maxTokens, participants: participants,
                cliAssistants: local.filter { $0 != "ollama" }.map { BridgeAssistant(id: $0, label: $0) },
                mailAssistants: useDemo ? [] : enabledMail.map {
                    BridgeMail(id: $0.id, label: $0.id, email: $0.email.trimmed, timeoutSec: $0.timeoutMinutes * 60)
                },
                macAppAssistants: useDemo ? [] : (appleMembers + macMembers).map {
                    BridgeAssistant(id: $0, label: $0 == "apple-local" ? "Apple 온디바이스" : $0)
                },
                controller: useDemo ? nil : controller
            )
            try bridge.send(request)
            error = nil
            selectedThreadID = request.threadId
            displayedRun = nil
            liveTotals = nil
            budgetReached = false
            findings = []
            phase = nil
            typingLabels = []
            answerLabels = memberLabels
            activeController = request.controller
            activeQuestion = request.question
            activeMode = request.mode
            runRequestID = request.id
            isRunning = true
            question = ""
        } catch {
            self.error = error.localizedDescription
        }
    }

    func cancel() {
        guard isRunning, !isStopping else { return }
        isStopping = true
        AppleModelBridge.shared.cancelAll()
        MacAppBridge.shared.cancelAll()
        sendCancellationIfReady()
    }

    private func sendCancellationIfReady() {
        guard let activeRunID, cancelRequestID == nil else { return }
        do {
            let request = CancelRequest(runId: activeRunID)
            try bridge.send(request)
            cancelRequestID = request.id
        } catch {
            isStopping = false
            self.error = error.localizedDescription
        }
    }

    func show(_ room: ConversationThread) {
        guard !isRunning, let run = room.turns.last else { return }
        selectedThreadID = room.id
        displayedRun = run
        activeQuestion = nil
        activeMode = nil
        activeController = nil
        findings = findingsByRun[run.id] ?? []
        phase = nil
        liveTotals = run.totals
        budgetReached = run.budgetExceeded
    }

    func renameThread(_ room: ConversationThread, title: String) {
        guard !isRunning else { return }
        changeHistory { try bridge.renameThread(id: room.id, title: title) }
    }

    func deleteThread(_ room: ConversationThread) {
        guard !isRunning else { return }
        changeHistory { try bridge.deleteThread(id: room.id) }
    }

    private func changeHistory(_ send: () throws -> String) {
        do {
            historyChangeID = try send()
            historyRequestID = historyChangeID
        } catch {
            self.error = error.localizedDescription
            refreshHistory()
        }
    }

    func newConversation() {
        guard !isRunning else { return }
        selectedThreadID = nil
        displayedRun = nil
        activeQuestion = nil
        activeMode = nil
        activeController = nil
        liveTotals = nil
        findings = []
        budgetReached = false
        phase = nil
        error = nil
        question = ""
    }

    private func refreshHistory() {
        let request = HistoryRequest()
        do {
            try bridge.send(request)
            historyRequestID = request.id
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func finish() {
        AppleModelBridge.shared.cancelAll()
        MacAppBridge.shared.cancelAll()
        if displayedRun == nil, let selectedThreadID {
            displayedRun = history.first { $0.roomID == selectedThreadID }
            self.selectedThreadID = displayedRun?.roomID
            activeQuestion = nil
        }
        isRunning = false
        isStopping = false
        typingLabels = []
        answerLabels = []
        runRequestID = nil
        activeRunID = nil
        cancelRequestID = nil
    }

    private func apply(_ run: CouncilRun) {
        displayedRun = run
        liveTotals = run.totals
        budgetReached = budgetReached || run.budgetExceeded
    }

    private func receive(_ message: BridgeMessage) {
        if message.type == "mac_app_cancel", let id = message.requestId {
            queuedMacRequests.remove(id)
            AppleModelBridge.shared.cancel(requestId: id)
            MacAppBridge.shared.cancel(requestId: id)
            return
        }
        if message.type == "mac_app_ask", let id = message.requestId,
           let appID = message.appId,
           let prompt = message.prompt, let timeout = message.timeoutMs, let run = runRequestID {
            queuedMacRequests.insert(id)
            Task {
                guard queuedMacRequests.remove(id) != nil,
                      runRequestID == run, !isStopping, !useDemo, answerLabels.contains(appID) else { return }
                let answer: (ok: Bool, text: String?, error: String?)
                if appID == "apple-local" {
                    answer = await AppleModelBridge.shared.ask(requestId: id, prompt: prompt, timeoutMs: timeout)
                    appleAvailability = AppleModelBridge.shared.availability
                } else if let app = MacAssistantApp(rawValue: appID) {
                    answer = await MacAppBridge.shared.ask(app: app, requestId: id, prompt: prompt, timeoutMs: timeout)
                } else { return }
                guard runRequestID == run, !isStopping else { return }
                do {
                    try bridge.sendMacAppAnswer(requestId: id, ok: answer.ok, text: answer.text, error: answer.error)
                } catch { self.error = error.localizedDescription }
            }
            return
        }
        guard let id = message.reqId else { return }
        if id == discoveryID {
            discoveryID = nil
            guard message.type == "discovery", let found = message.assistants else {
                discoveryError = "비서를 찾지 못했어요. 다시 찾아 주세요."
                return
            }
            assistants = found
            mailAvailable = message.mailAvailable == true
            mcpStatus = nil
            mcpInstalled = message.claudeDesktopMcpInstalled == true
            mcpSnippet = message.mcpSnippet ?? ""
            if let model = found.first(where: { $0.id == "ollama" })?.models?.first {
                settings[.ollama] = ProviderSettings(model: model)
            }
            if !UserDefaults.standard.bool(forKey: "customizedLocal") {
                enabledLocal = Set(readyIDs)
                UserDefaults.standard.set(Array(enabledLocal), forKey: "enabledLocal")
            }
            return
        }
        if id == installID {
            installID = nil
            if message.type == "mcp_install_result", message.ok == true {
                mcpInstalled = true
                mcpStatus = "설정을 저장했어요. Claude Desktop을 재시작하면 바로 연결돼요"
            } else {
                mcpStatus = message.message ?? "연결하지 못했어요. 다시 시도해 주세요."
            }
            return
        }
        if id == cancelRequestID, message.type == "cancelled" {
            typingLabels = []
            return
        }
        if message.type == "error" {
            if id == cancelRequestID {
                isStopping = false
                cancelRequestID = nil
                return
            }
            guard id == runRequestID || id == historyRequestID else { return }
            error = message.message ?? "브리지 요청이 실패했습니다."
            if id == historyChangeID {
                historyChangeID = nil
                refreshHistory()
            }
            if id == runRequestID { finish() }
            return
        }
        if id == historyRequestID, let runs = message.runs {
            historyChangeID = nil
            history = runs
            if !isRunning, let selectedThreadID {
                if let updated = runs.first(where: { $0.roomID == selectedThreadID }) {
                    displayedRun = updated
                } else {
                    newConversation()
                }
            }
            return
        }
        guard id == runRequestID else { return }
        if let event = message.event {
            switch event.type {
            case "run.started":
                activeRunID = event.runId
                if isStopping { sendCancellationIfReady() }
            case "phase.started":
                phase = event.phase
                if !isStopping, event.phase == "answer" {
                    typingLabels = answerLabels
                } else if !isStopping, event.phase == "critique" {
                    // In critiques the engine uses anonymous response IDs as participant labels.
                    typingLabels = displayedRun?.answers.filter {
                        $0.source == "model" && $0.value != nil
                    }.map(\.response) ?? []
                } else {
                    typingLabels = []
                }
            case "participant.finished":
                if event.phase == phase, let label = event.label {
                    typingLabels.removeAll { $0 == label || ($0 == "apple-local" && label == "Apple 온디바이스") }
                }
            case "security.warning":
                findings = Array(Set(findings + (event.findings ?? []))).sorted()
                findingsByRun[event.runId] = findings
            case "budget.exceeded":
                budgetReached = true
                liveTotals = event.totals
            case "run.finished":
                typingLabels = []
                if let result = event.result { apply(result) }
            default:
                break
            }
            if let snapshot = message.snapshot { apply(snapshot) }
        }
        if let run = message.run {
            apply(run)
            history.removeAll { $0.id == run.id }
            history.insert(run, at: 0)
            finish()
            refreshHistory()
        }
    }

    private enum InputFailure: LocalizedError {
        case missingKey(Provider)
        case missingRates(Provider)

        var errorDescription: String? {
            switch self {
            case .missingKey(let provider): "\(provider.title) API 키를 설정하세요."
            case .missingRates(let provider): "\(provider.title)의 입력 및 출력 단가를 설정하세요."
            }
        }
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
