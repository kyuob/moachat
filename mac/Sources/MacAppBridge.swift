import AppKit
import ApplicationServices

enum MacAssistantApp: String, CaseIterable, Identifiable {
    case museApp = "muse-app"

    var id: String { rawValue }
    var bundleIds: [String] { ["com.meta.endo"] }
    var defaultName: String { "Meta Muse" }
    var defaultAvatar: String { "29_rabbit_white" }
    var appName: String { "Muse.app" }
}

private struct AppFailure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

@MainActor
final class MacAppBridge {
    static let shared = MacAppBridge()
    private var tasks: [String: Task<String, Error>] = [:]
    private let driver = AXDriver()

    static func resolvedBundleId(for app: MacAssistantApp) -> String? {
        app.bundleIds.first { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) != nil }
    }

    private static func application(_ app: MacAssistantApp) -> (bundleId: String, url: URL)? {
        if let id = resolvedBundleId(for: app),
           let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) {
            return (id, url)
        }
        // Launch Services may not have registered a freshly installed bundle yet.
        let url = URL(fileURLWithPath: "/Applications").appendingPathComponent(app.appName)
        guard let id = Bundle(url: url)?.bundleIdentifier, app.bundleIds.contains(id) else { return nil }
        return (id, url)
    }

    func isInstalled(_ app: MacAssistantApp) -> Bool {
        Self.application(app) != nil
    }

    static var isAccessibilityTrusted: Bool { AXIsProcessTrusted() }

    static func requestAccessibilityPermission() {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        if !AXIsProcessTrustedWithOptions([key: true] as CFDictionary) {
            openAccessibilitySettings()
        }
    }

    static func openAccessibilitySettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
            NSWorkspace.shared.open(url)
        }
    }

    func ask(app: MacAssistantApp, requestId: String, prompt: String, timeoutMs: Int) async
        -> (ok: Bool, text: String?, error: String?) {
        guard isInstalled(app) else { return (false, nil, "\(app.appName)이 설치되어 있지 않아요.") }
        guard Self.isAccessibilityTrusted else {
            return (false, nil, "시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용에서 AI Council을 허용해 주세요.")
        }
        let deadline = ContinuousClock.now + .milliseconds(timeoutMs)
        let task = Task {
            try await driver.run(app, id: requestId, prompt: prompt, deadline: deadline)
        }
        tasks[requestId] = task
        defer { tasks[requestId] = nil }
        do { return (true, try await task.value, nil) }
        catch { return (false, nil, error.localizedDescription) }
    }

    func cancel(requestId: String) { tasks[requestId]?.cancel() }
    func cancelAll() { tasks.values.forEach { $0.cancel() } }

    fileprivate static func ensureRunning(_ app: MacAssistantApp, activate: Bool) throws -> (String, pid_t?) {
        guard let target = application(app) else {
            throw AppFailure("\(app.appName)이 설치되어 있지 않아요.")
        }
        if let running = NSRunningApplication.runningApplications(withBundleIdentifier: target.bundleId).first {
            if activate { running.activate(options: [.activateIgnoringOtherApps]) }
            return (target.bundleId, running.processIdentifier)
        }
        let config = NSWorkspace.OpenConfiguration()
        config.activates = activate
        config.hides = !activate
        NSWorkspace.shared.openApplication(at: target.url, configuration: config, completionHandler: nil)
        return (target.bundleId, nil)
    }

    fileprivate static func restoreSelfToFront() {
        NSApp?.activate(ignoringOtherApps: true)
    }

    fileprivate static func paste(_ prompt: String, pid: pid_t) async throws {
        let board = NSPasteboard.general
        let original = board.changeCount
        var saved: [NSPasteboardItem] = []
        for item in board.pasteboardItems ?? [] {
            let copy = NSPasteboardItem()
            for type in item.types {
                guard let data = item.data(forType: type), copy.setData(data, forType: type) else {
                    throw AppFailure("클립보드를 안전하게 보관할 수 없어요.")
                }
            }
            saved.append(copy)
        }
        try Task.checkCancellation()
        guard board.changeCount == original, NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
            throw AppFailure("활성 앱 또는 클립보드가 변경됐어요.")
        }
        board.clearContents()
        let written = board.setString(prompt, forType: .string)
        let version = board.changeCount
        defer {
            if board.changeCount == version {
                board.clearContents()
                if !saved.isEmpty { board.writeObjects(saved) }
            }
        }
        guard written else { throw AppFailure("질문을 복사할 수 없어요.") }
        try press(9, pid: pid, flags: .maskCommand)
        try await Task.sleep(for: .milliseconds(250))
    }

    fileprivate static func press(_ code: CGKeyCode, pid: pid_t, flags: CGEventFlags = [], requireFrontmost: Bool = false) throws {
        try Task.checkCancellation()
        if requireFrontmost && NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
            throw AppFailure("앱이 활성화되지 않아 입력을 중단했어요.")
        }
        guard let down = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true),
              let up = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false) else {
            throw AppFailure("키 입력 이벤트를 만들 수 없어요.")
        }
        down.flags = flags
        up.flags = flags
        down.postToPid(pid)
        up.postToPid(pid)
    }

    fileprivate static func click(_ point: CGPoint, pid: pid_t) throws {
        try Task.checkCancellation()
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
              let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown,
                                 mouseCursorPosition: point, mouseButton: .left),
              let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp,
                               mouseCursorPosition: point, mouseButton: .left) else {
            throw AppFailure("앱이 활성화되지 않아 입력란을 클릭할 수 없어요.")
        }
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
    }
}

// AX calls are synchronous IPC. Keep them off the UI thread, including during polling.
private actor AXDriver {
    typealias Instant = ContinuousClock.Instant
    private var queue: [String] = []

    init() {
        // A timeout on the application element alone does not cover its descendants.
        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.5)
    }

    private func check(_ deadline: Instant) throws {
        try Task.checkCancellation()
        if .now >= deadline { throw AppFailure("Mac 앱 비서 응답 시간이 초과됐어요.") }
    }

    private func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
        var result: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success else { return nil }
        return result
    }

    private func element(_ parent: AXUIElement, _ key: String) -> AXUIElement? {
        guard let value = attribute(parent, key), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        return (value as! AXUIElement)
    }

    private struct Snapshot {
        var segments: [String] = []
        var isGenerating = false
        var input: AXUIElement?
        var promptTrigger: AXUIElement?
        var score = -Double.infinity
    }

    private static let generationLabels: Set<String> = [
        "thinking…", "thinking...", "생각 중", "생각 중…", "생각 중...",
        "작성 중", "작성 중…", "작성 중...", "generating", "generating…", "generating..."
    ]
    private static let controls: Set<String> = [
        "stop", "stop generating", "cancel generating", "중지", "취소", "생성 중지",
        "copy", "복사", "regenerate", "다시 생성"
    ]

    private func snapshot(_ window: AXUIElement, deadline: Instant) throws -> Snapshot {
        var result = Snapshot()
        var count = 0
        func visit(_ node: AXUIElement, depth: Int, web: Bool) throws {
            try check(deadline)
            guard depth <= 28, count < 2000 else { return }
            count += 1
            guard let role = attribute(node, kAXRoleAttribute) as? String,
                  attribute(node, "AXHidden") as? Bool != true else { return }
            if role == "AXProgressIndicator" || role == "AXBusyIndicator" {
                result.isGenerating = true
            }
            if role == kAXButtonRole {
                let label = [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute, kAXValueAttribute]
                    .compactMap { (attribute(node, $0) as? String)?.trimmed }
                    .joined(separator: " ")
                    .lowercased()
                if label.contains("stop") || label.contains("중지") || label.contains("취소")
                    || label.contains("cancel generating") {
                    result.isGenerating = true
                }
                if result.promptTrigger == nil, attribute(node, kAXEnabledAttribute) as? Bool != false,
                   (label.contains("물어보세요") || label.contains("메시지 입력") || label.contains("메시지를 입력")
                    || label.contains("ask anything") || label.contains("ask "))
                    && !label.contains("음성") && !label.contains("보이스") && !label.contains("전화") {
                    result.promptTrigger = node
                }
            }
            let field = role == kAXTextAreaRole || role == kAXTextFieldRole
            var settable = DarwinBoolean(false)
            if field {
                AXUIElementIsAttributeSettable(node, kAXValueAttribute as CFString, &settable)
                let subrole = attribute(node, kAXSubroleAttribute) as? String
                let focused = attribute(node, kAXFocusedAttribute) as? Bool == true
                let editable = attribute(node, "AXEditable") as? Bool
                if subrole != "AXSecureTextField", subrole != "AXSearchField",
                   attribute(node, kAXEnabledAttribute) as? Bool != false, editable != false,
                   settable.boolValue || editable == true || focused || web {
                    var point = CGPoint.zero
                    if let value = attribute(node, kAXPositionAttribute), CFGetTypeID(value) == AXValueGetTypeID() {
                        AXValueGetValue(value as! AXValue, .cgPoint, &point)
                    }
                    let score = Double(point.y) + (web && focused ? 100000 : 0) + (settable.boolValue ? 10000 : 0)
                    if score >= result.score {
                        result.input = node
                        result.score = score
                    }
                    return
                }
            }
            let start = result.segments.count
            if role == kAXStaticTextRole || role == kAXTextAreaRole || role == kAXGroupRole
                || role == "AXHeading" || role == kAXCellRole {
                for key in [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute] {
                    if let text = (attribute(node, key) as? String)?.trimmed, !text.isEmpty {
                        result.segments.append(text)
                    }
                }
            }
            let childStart = result.segments.count
            guard depth < 28, count < 2000 else { return }
            let children = attribute(node, kAXChildrenAttribute) as? [AXUIElement]
                ?? attribute(node, kAXVisibleChildrenAttribute) as? [AXUIElement] ?? []
            for child in children {
                if count >= 2000 { break }
                try visit(child, depth: depth + 1, web: web || role == "AXWebArea")
            }
            // Containers often repeat the entire message exposed by their leaves.
            if role == kAXGroupRole && result.segments.count > childStart {
                result.segments.removeSubrange(start..<childStart)
            }
        }
        try visit(window, depth: 0, web: false)
        return result
    }

    private func isFocused(_ input: AXUIElement, in root: AXUIElement) -> Bool {
        if attribute(input, kAXFocusedAttribute) as? Bool == true { return true }
        guard let focused = element(root, kAXFocusedUIElementAttribute) else { return false }
        if CFEqual(focused, input) { return true }
        var cursor: AXUIElement? = focused
        for _ in 0..<8 {
            guard let parent = cursor.flatMap({ element($0, kAXParentAttribute) }) else { break }
            if CFEqual(parent, input) { return true }
            cursor = parent
        }
        let role = attribute(focused, kAXRoleAttribute) as? String
        if role == kAXTextAreaRole || role == kAXTextFieldRole {
            return attribute(focused, "AXEditable") as? Bool != false
        }
        return false
    }

    private func centerPoint(of node: AXUIElement) -> CGPoint? {
        var pos = CGPoint.zero
        var size = CGSize.zero
        guard let posVal = attribute(node, kAXPositionAttribute), CFGetTypeID(posVal) == AXValueGetTypeID(),
              let sizeVal = attribute(node, kAXSizeAttribute), CFGetTypeID(sizeVal) == AXValueGetTypeID(),
              AXValueGetValue(posVal as! AXValue, .cgPoint, &pos),
              AXValueGetValue(sizeVal as! AXValue, .cgSize, &size),
              size.width > 4, size.height > 4 else { return nil }
        return CGPoint(x: pos.x + size.width / 2, y: pos.y + size.height / 2)
    }

    private func findSendButton(in window: AXUIElement, near input: AXUIElement) -> AXUIElement? {
        let inputCenter = centerPoint(of: input)
        var best: AXUIElement?
        var bestScore = -Double.infinity
        var count = 0
        func visit(_ node: AXUIElement, depth: Int) {
            guard depth <= 16, count < 800 else { return }
            count += 1
            let role = attribute(node, kAXRoleAttribute) as? String
            if role == kAXButtonRole, attribute(node, kAXEnabledAttribute) as? Bool != false {
                let text = [kAXTitleAttribute, kAXDescriptionAttribute, "AXHelp"]
                    .compactMap { (attribute(node, $0) as? String)?.lowercased() }
                    .joined(separator: " ")
                let matchesKeyword = text.contains("send") || text.contains("전송") || text.contains("보내기")
                    || text.contains("submit") || text.contains("ask")
                if matchesKeyword {
                    var score = 1000.0
                    if let ic = inputCenter, let bc = centerPoint(of: node) {
                        score -= hypot(bc.x - ic.x, bc.y - ic.y)
                    }
                    if score > bestScore { bestScore = score; best = node }
                }
            }
            let children = attribute(node, kAXChildrenAttribute) as? [AXUIElement]
                ?? attribute(node, kAXVisibleChildrenAttribute) as? [AXUIElement] ?? []
            for child in children where count < 800 { visit(child, depth: depth + 1) }
        }
        visit(window, depth: 0)
        return best
    }

    private func submit(_ app: MacAssistantApp, id: String, prompt: String, deadline: Instant) async throws
        -> (pid_t, AXUIElement, Set<String>, Bool) {
        // Hold the FIFO slot across suspension points only until Return has been delivered.
        queue.append(id)
        defer { queue.removeAll { $0 == id } }
        while queue.first != id {
            try check(deadline)
            try await Task.sleep(for: .milliseconds(50))
        }
        try check(deadline)
        let limit = min(deadline, Instant.now + .seconds(5))
        let (bundleId, runningPID) = try await MacAppBridge.ensureRunning(app, activate: false)
        var pid = runningPID
        var activatedForFallback = false
        defer {
            if activatedForFallback {
                Task { @MainActor in MacAppBridge.restoreSelfToFront() }
            }
        }
        while true {
            try await Task.sleep(for: .milliseconds(150))
            try check(deadline)
            guard .now < limit else { throw AppFailure("\(app.appName)에서 대화창을 열고 로그인해 주세요.") }
            if pid == nil {
                pid = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first?.processIdentifier
            }
            guard let pid else { continue }
            let root = AXUIElementCreateApplication(pid)
            AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
            guard let window = element(root, kAXMainWindowAttribute) ?? element(root, kAXFocusedWindowAttribute)
                ?? (attribute(root, kAXWindowsAttribute) as? [AXUIElement])?.first else { continue }
            let before = try snapshot(window, deadline: deadline)
            guard let input = before.input else {
                if let trigger = before.promptTrigger {
                    AXUIElementPerformAction(trigger, kAXPressAction as CFString)
                    try await Task.sleep(for: .milliseconds(300))
                }
                continue
            }
            try check(deadline)

            let draft = (attribute(input, kAXValueAttribute) as? String)?.trimmed ?? ""
            guard draft.isEmpty || draft == prompt.trimmed else {
                throw AppFailure("\(app.appName)의 입력란에 작성 중인 내용이 있어요.")
            }

            // 1) Try pure background submission (no window activation!)
            var injectedInBackground = false
            if draft.isEmpty {
                AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue)
                if AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, prompt as CFString) == .success {
                    try await Task.sleep(for: .milliseconds(100))
                    let checkVal = (attribute(input, kAXValueAttribute) as? String)?.trimmed ?? ""
                    if checkVal == prompt.trimmed || checkVal.contains(prompt.trimmed) {
                        injectedInBackground = true
                    }
                }
            } else {
                injectedInBackground = true
            }

            if injectedInBackground {
                if let sendBtn = findSendButton(in: window, near: input),
                   AXUIElementPerformAction(sendBtn, kAXPressAction as CFString) == .success {
                    try await Task.sleep(for: .milliseconds(150))
                    return (pid, window, Set(before.segments), before.isGenerating)
                }
                // Background Return key directly to target PID
                AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue)
                try await MacAppBridge.press(36, pid: pid, requireFrontmost: false)
                try await Task.sleep(for: .milliseconds(180))
                return (pid, window, Set(before.segments), before.isGenerating)
            }

            // 2) Fallback: briefly activate target for click + Cmd+V + Return, then immediately restore AI Council
            _ = try await MacAppBridge.ensureRunning(app, activate: true)
            activatedForFallback = true
            try await Task.sleep(for: .milliseconds(150))
            AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue)
            AXUIElementPerformAction(input, kAXPressAction as CFString)
            try await Task.sleep(for: .milliseconds(120))
            if !isFocused(input, in: root), let point = centerPoint(of: input) {
                try await MacAppBridge.click(point, pid: pid)
                try await Task.sleep(for: .milliseconds(160))
            }
            guard isFocused(input, in: root) else {
                throw AppFailure("대화 입력란에 초점을 맞출 수 없어요.")
            }
            try await MacAppBridge.paste(prompt, pid: pid)
            try await Task.sleep(for: .milliseconds(120))
            if let sendBtn = findSendButton(in: window, near: input),
               AXUIElementPerformAction(sendBtn, kAXPressAction as CFString) == .success {
                try await Task.sleep(for: .milliseconds(150))
                return (pid, window, Set(before.segments), before.isGenerating)
            }
            try await MacAppBridge.press(36, pid: pid, requireFrontmost: true)
            try await Task.sleep(for: .milliseconds(150))
            return (pid, window, Set(before.segments), before.isGenerating)
        }
    }

    func run(_ app: MacAssistantApp, id: String, prompt: String, deadline: Instant) async throws -> String {
        let (pid, initialWindow, baseline, baselineGenerating) = try await submit(app, id: id, prompt: prompt, deadline: deadline)
        let root = AXUIElementCreateApplication(pid)
        var excluded = baseline
        excluded.insert(prompt.trimmed)
        excluded.formUnion(prompt.components(separatedBy: .newlines).map(\.trimmed))
        var last = ""
        var changed = Instant.now
        while true {
            try check(deadline)
            try await Task.sleep(for: .milliseconds(900))
            let activeWindow = element(root, kAXMainWindowAttribute) ?? element(root, kAXFocusedWindowAttribute)
                ?? (attribute(root, kAXWindowsAttribute) as? [AXUIElement])?.first ?? initialWindow
            var current = try snapshot(activeWindow, deadline: deadline)
            var seen = excluded
            var parts: [String] = []
            var sawStatusText = false
            for segment in current.segments where seen.insert(segment).inserted {
                // Match whole AX labels only, so prose mentioning a control survives.
                let label = segment.lowercased()
                if Self.generationLabels.contains(label) {
                    sawStatusText = true
                } else if !Self.controls.contains(label) {
                    parts.append(segment)
                }
            }
            let stillGenerating = sawStatusText || (!baselineGenerating && current.isGenerating)
            try check(deadline)
            let reply = parts.joined(separator: "\n")
            if reply != last {
                last = reply
                changed = .now
            } else if !reply.isEmpty {
                let waitThreshold: Duration = stillGenerating ? .milliseconds(8000) : .milliseconds(4000)
                if changed.duration(to: .now) >= waitThreshold {
                    return reply
                }
            }
        }
    }
}
