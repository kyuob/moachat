import AppKit
#if canImport(FoundationModels)
import FoundationModels
#endif

enum AppleModelAvailability {
    case available, appleIntelligenceNotEnabled, modelNotReady, unsupported

    var statusText: String {
        switch self {
        case .available: "바로 사용 가능"
        case .appleIntelligenceNotEnabled: "Apple Intelligence 켜기"
        case .modelNotReady: "모델 준비 중 · 잠시 후 다시 찾아 주세요"
        case .unsupported: "Apple Intelligence 지원 Mac과 macOS 26 이상이 필요해요"
        }
    }

    var canOpenSettings: Bool { self == .appleIntelligenceNotEnabled }
}

@MainActor
final class AppleModelBridge {
    static let shared = AppleModelBridge()
    private var tasks: [String: Task<String, Error>] = [:]

    var availability: AppleModelAvailability {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available: return .available
            case .unavailable(.appleIntelligenceNotEnabled): return .appleIntelligenceNotEnabled
            case .unavailable(.modelNotReady): return .modelNotReady
            default: return .unsupported
            }
        }
        #endif
        return .unsupported
    }

    func openSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.Siri-Settings.extension"),
           NSWorkspace.shared.open(url) { return }
        NSWorkspace.shared.open(URL(fileURLWithPath: "/System/Applications/System Settings.app"))
    }

    func ask(requestId: String, prompt: String, timeoutMs: Int) async
        -> (ok: Bool, text: String?, error: String?) {
        let status = availability
        guard status == .available else { return (false, nil, status.statusText) }
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) {
            let deadline = ContinuousClock.now + .milliseconds(timeoutMs)
            let task = Task {
                try Task.checkCancellation()
                let session = LanguageModelSession()
                let response = try await session.respond(to: prompt)
                try Task.checkCancellation()
                return response.content
            }
            tasks[requestId] = task
            let timer = Task {
                try await Task.sleep(until: deadline, clock: .continuous)
                task.cancel()
            }
            defer {
                timer.cancel()
                tasks[requestId] = nil
            }
            do { return (true, try await task.value, nil) }
            catch {
                if task.isCancelled {
                    return (false, nil, ContinuousClock.now >= deadline
                        ? "Apple 온디바이스 응답 시간이 초과됐어요." : "요청을 취소했어요.")
                }
                return (false, nil, "Apple 온디바이스가 답변하지 못했어요. 질문을 줄이거나 다시 시도해 주세요.")
            }
        }
        #endif
        return (false, nil, AppleModelAvailability.unsupported.statusText)
    }

    func cancel(requestId: String) { tasks[requestId]?.cancel() }
    func cancelAll() { tasks.values.forEach { $0.cancel() } }
}
