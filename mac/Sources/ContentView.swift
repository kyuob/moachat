import AppKit
import SwiftUI

// Disambiguate the property wrapper on SDKs that also expose a State macro.
private typealias ViewState<Value> = State<Value>

@MainActor
private final class RoomNicknames: ObservableObject {
    private static let key = "assistantNicknames"
    @Published private(set) var values =
        UserDefaults.standard.dictionary(forKey: key) as? [String: String] ?? [:]

    func binding(for label: String) -> Binding<String> {
        Binding {
            self.values[label] ?? ""
        } set: { name in
            self.save(name, for: label)
        }
    }

    func save(_ name: String, for label: String) {
        values[label] = name.isEmpty ? nil : name
        UserDefaults.standard.set(values, forKey: Self.key)
    }
}

struct ContentView: View {
    @ObservedObject var council: CouncilViewModel
    @StateObject private var nicknames = RoomNicknames()
    @ViewState private var showSettings = false
    @ViewState private var renamingThread: ConversationThread?
    @ViewState private var draftTitle = ""
    @ViewState private var deletingThread: ConversationThread?
    @FocusState private var composerFocused: Bool
    @Environment(\.colorScheme) private var colorScheme
    @AppStorage("appAppearance") private var appearanceRaw = AppAppearance.system.rawValue

    private var members: [String] { council.memberLabels }

    private var appearanceSelection: Binding<AppAppearance> {
        Binding {
            AppAppearance(rawValue: appearanceRaw) ?? .system
        } set: { appearance in
            appearanceRaw = appearance.rawValue
        }
    }

    var body: some View {
        NavigationSplitView {
            sidebar.navigationSplitViewColumnWidth(min: 235, ideal: 255)
        } detail: {
            VStack(spacing: 0) {
                header
                Rectangle().fill(CouncilTheme.hairline).frame(height: 1)
                Group {
                    if council.displayedRun == nil && council.activeQuestion == nil && !council.isRunning {
                        WelcomeView(assistants: members.map { profile($0) }) { prompt in
                            council.question = prompt
                            composerFocused = true
                        }
                    } else {
                        ChatTimeline(council: council, nicknames: nicknames.values)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                composer
            }
            .background(CouncilTheme.canvas)
            .toolbarBackground(CouncilTheme.canvas, for: .windowToolbar)
            .toolbarBackground(.visible, for: .windowToolbar)
        }
        .foregroundStyle(CouncilTheme.inkPrimary)
        .task { council.start() }
        .sheet(isPresented: $showSettings) {
            RoomSettings(council: council, nicknames: nicknames, appearance: appearanceSelection)
        }
        .sheet(item: $renamingThread) { run in
            VStack(alignment: .leading, spacing: 14) {
                Text("대화방 이름 변경").font(.headline)
                TextField("대화방 이름", text: $draftTitle)
                    .textFieldStyle(.roundedBorder)
                Text("이름을 비우고 저장하면 원래 질문이 표시돼요.")
                    .font(.callout)
                    .foregroundStyle(CouncilTheme.inkSecondary)
                HStack {
                    Spacer()
                    Button("취소") { renamingThread = nil }
                        .keyboardShortcut(.cancelAction)
                    Button("저장") {
                        council.renameThread(run, title: draftTitle)
                        renamingThread = nil
                    }
                    .keyboardShortcut(.defaultAction)
                    .disabled(council.isRunning)
                }
            }
            .padding(24)
            .frame(width: 380)
            .background(CouncilTheme.canvas)
            .foregroundStyle(CouncilTheme.inkPrimary)
        }
        .alert("대화방을 삭제할까요?", isPresented: Binding(
            get: { deletingThread != nil },
            set: { if !$0 { deletingThread = nil } }
        ), presenting: deletingThread) { run in
            Button("삭제", role: .destructive) { council.deleteThread(run) }
                .disabled(council.isRunning)
            Button("취소", role: .cancel) {}
        } message: { run in
            Text("‘\(run.displayTitle)’ 대화는 삭제 후 복구할 수 없어요.")
        }
    }

    @ViewBuilder
    private func conversationActions(_ run: ConversationThread) -> some View {
        Button {
            draftTitle = run.displayTitle
            renamingThread = run
        } label: {
            Label("이름 변경", systemImage: "pencil")
        }
        .disabled(council.isRunning)
        Button(role: .destructive) {
            deletingThread = run
        } label: {
            Label("삭제", systemImage: "trash")
        }
        .disabled(council.isRunning)
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("AI 비서 단톡방").font(.headline)
                Spacer(minLength: 4)
                Button {
                    council.newConversation()
                    composerFocused = true
                } label: {
                    Label("새 대화", systemImage: "square.and.pencil")
                }
                .buttonStyle(CouncilCapsuleButtonStyle())
                .disabled(council.isRunning)
            }
            .padding(.horizontal, 14)
            .padding(.top, 12)

            Rectangle().fill(CouncilTheme.hairline).frame(height: 1)
            Text("대화방 목록")
                .font(.caption.weight(.semibold))
                .foregroundStyle(CouncilTheme.inkSecondary)
                .accessibilityAddTraits(.isHeader)
                .padding(.horizontal, 16)

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if council.history.isEmpty {
                        Text("아직 저장된 대화가 없어요")
                            .font(.callout)
                            .foregroundStyle(CouncilTheme.inkSecondary)
                            .padding(.horizontal, 6)
                    }
                    ForEach(council.threads) { run in
                        let isSelected = council.selectedThreadID == run.id
                        let rowShape = RoundedRectangle(cornerRadius: 10)
                        HStack(spacing: 4) {
                            Button { council.show(run) } label: {
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(run.displayTitle)
                                        .font(.callout.weight(isSelected ? .semibold : .regular))
                                        .foregroundStyle(CouncilTheme.inkPrimary)
                                        .lineLimit(2)
                                    if run.turns.count > 1 {
                                        Text("대화 \(run.turns.count)회")
                                            .font(.caption).foregroundStyle(CouncilTheme.inkSecondary)
                                    }
                                    if let date = run.turns.last?.date {
                                        Text(date, style: .relative)
                                            .font(.caption)
                                            .foregroundStyle(CouncilTheme.inkSecondary)
                                            .help(date.formatted(date: .abbreviated, time: .shortened))
                                    }
                                }
                                .padding(.leading, 10)
                                .padding(.vertical, 8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(isSelected ? .isSelected : [])

                            Menu {
                                conversationActions(run)
                            } label: {
                                Image(systemName: "ellipsis")
                                    .frame(width: 24, height: 24)
                                    .contentShape(Rectangle())
                            }
                            .menuStyle(.borderlessButton)
                            .menuIndicator(.hidden)
                            .fixedSize()
                            .accessibilityLabel("대화방 메뉴")
                            .padding(.trailing, 6)
                        }
                        .background {
                            if isSelected { rowShape.fill(CouncilTheme.selectedRow) }
                        }
                        .contentShape(rowShape)
                        .contextMenu { conversationActions(run) }
                        .disabled(council.isRunning)
                    }
                }
                .padding(.horizontal, 10)
            }
            Rectangle().fill(CouncilTheme.hairline).frame(height: 1)
            settingsButton.padding([.horizontal, .bottom], 12)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background { CouncilTheme.sidebar.ignoresSafeArea() }
    }

    private var header: some View {
        HStack(spacing: 12) {
            AssistantAvatarRow(assistants: members.map { profile($0) }, size: 32, spacing: -6, limit: 4)
            VStack(alignment: .leading, spacing: 3) {
                Text(council.useDemo ? "연습 모드 · 가상 비서" : "실제 비서 \(members.count)명")
                if council.useDemo {
                    Text("사회자: 연습용 사회자")
                } else if council.discoveryID != nil {
                    Text("비서를 찾고 있어요…")
                } else if let id = (council.isRunning ? council.activeController : nil) ?? council.controller {
                    Text("사회자 · \(profile(id).displayName)").lineLimit(1)
                } else {
                    Text("방 설정에서 비서를 선택해 주세요")
                }
            }
            .font(.caption)
            .foregroundStyle(CouncilTheme.inkSecondary)
            Spacer(minLength: 4)
            ModePicker(mode: $council.mode)
                .disabled(council.isRunning)
            settingsButton
            appearanceButton
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
    }

    private var appearanceButton: some View {
        let isLight = colorScheme == .light
        let label = isLight ? "다크 모드로 전환" : "라이트 모드로 전환"
        return Button {
            appearanceRaw = (isLight ? AppAppearance.dark : .light).rawValue
        } label: {
            Image(systemName: isLight ? "moon.fill" : "sun.max.fill")
                .frame(width: 16)
        }
        .buttonStyle(CouncilCapsuleButtonStyle())
        .help(label)
        .accessibilityLabel(label)
    }

    private var settingsButton: some View {
        Button { showSettings = true } label: {
            Label("방 설정", systemImage: "slider.horizontal.3")
        }
        .buttonStyle(CouncilCapsuleButtonStyle())
    }

    private var composer: some View {
        let placeholder = council.selectedThreadID == nil
            ? "비서들에게 물어볼 내용을 적어 주세요…" : "이 대화방에서 이어서 물어보세요…"
        let card = RoundedRectangle(cornerRadius: 18)
        return VStack(alignment: .leading, spacing: 9) {
            if let error = council.error {
                HStack {
                    Label(error, systemImage: "exclamationmark.circle")
                        .foregroundStyle(CouncilTheme.errorInk)
                    Spacer()
                    Button { council.error = nil } label: { Image(systemName: "xmark") }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("오류 닫기")
                }
            }
            HStack(alignment: .bottom, spacing: 10) {
                TextField(
                    placeholder,
                    text: $council.question,
                    prompt: Text(placeholder).foregroundColor(CouncilTheme.inkSecondary),
                    axis: .vertical
                )
                .textFieldStyle(.plain)
                .font(.body)
                .lineLimit(2...5)
                .padding(.vertical, 5)
                .focused($composerFocused)
                if council.isRunning {
                    Button(council.isStopping ? "중지 중…" : "중지") { council.cancel() }
                        .buttonStyle(CouncilCapsuleButtonStyle())
                        .disabled(council.isStopping)
                } else {
                    Button { council.send() } label: {
                        Label("보내기", systemImage: "arrow.up")
                    }
                    .buttonStyle(CouncilCapsuleButtonStyle(prominent: true))
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(!council.canSend)
                }
            }
        }
        .padding(12)
        .background {
            card.fill(CouncilTheme.surface)
                .shadow(color: CouncilTheme.warmShadow.opacity(colorScheme == .light ? 0.09 : 0),
                        radius: 10, y: 3)
        }
        .overlay {
            card.strokeBorder(composerFocused ? CouncilTheme.accent : CouncilTheme.hairline,
                              lineWidth: composerFocused ? 1.5 : 1)
                .allowsHitTesting(false)
        }
        .frame(maxWidth: 836)
        .padding(.horizontal, 22)
        .padding(.top, 8)
        .padding(.bottom, 18)
    }

    private func profile(_ label: String) -> AssistantProfile {
        AssistantProfile.resolve(label, nicknames: nicknames.values, avatars: council.avatars, mail: council.mailAssistants)
    }
}

private struct ModePicker: View {
    @Binding var mode: CouncilMode
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        HStack(spacing: 2) {
            ForEach(CouncilMode.allCases) { option in
                Button { mode = option } label: {
                    Text(option.title)
                        .font(.system(.callout, design: .rounded, weight: .semibold))
                        .foregroundStyle(mode == option ? CouncilTheme.inkPrimary : CouncilTheme.inkSecondary)
                        .fixedSize()
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background {
                            if mode == option {
                                Capsule().fill(CouncilTheme.surface)
                                    .overlay { Capsule().strokeBorder(CouncilTheme.hairline, lineWidth: 1) }
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(mode == option ? .isSelected : [])
            }
        }
        .padding(3)
        .background(CouncilTheme.pillFill, in: Capsule())
        .opacity(isEnabled ? 1 : 0.5)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("대화 방식")
    }
}

private struct RoomSettings: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var council: CouncilViewModel
    @ObservedObject var nicknames: RoomNicknames
    @Binding var appearance: AppAppearance
    @ViewState private var settingsProvider: Provider?
    @ViewState private var copyStatus: String?
    @ViewState private var showAdvanced = false
    @ViewState private var showMail = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("방 설정").font(.title2.bold())
            Form {
                Section("화면 & 대화") {
                    Picker("화면 모드", selection: $appearance) {
                        ForEach(AppAppearance.allCases) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    Picker("연결 모드", selection: $council.useDemo) {
                        Text("연습 모드 · 가상 비서").tag(true)
                        Text("실제 비서 연결").tag(false)
                    }
                    .pickerStyle(.segmented)
                    .disabled(council.isRunning)
                    Picker("대화 방식", selection: $council.mode) {
                        ForEach(CouncilMode.allCases) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .disabled(council.isRunning)
                }
                discoverySection.disabled(council.isRunning)
                macAppSection.disabled(council.isRunning)
                moderatorSection.disabled(council.isRunning)
                mcpSection
                Section {
                    DisclosureGroup("이메일 비서 (실험실 · Mac Mail 앱)", isExpanded: $showMail) {
                        mailFields
                    }
                }
                .disabled(council.isRunning)
                Section {
                    DisclosureGroup("개발자용 고급 설정 (API 키 · 토큰 한도)", isExpanded: $showAdvanced) {
                        developerFields
                    }
                }
                .disabled(council.isRunning)
            }
            .formStyle(.grouped)
            .scrollContentBackground(.hidden)
            HStack {
                Spacer()
                if !council.validBudget {
                    Button("고급 설정의 입력값을 확인해 주세요") { showAdvanced = true }
                        .foregroundStyle(CouncilTheme.errorInk)
                }
                Button("닫기") { dismiss() }.keyboardShortcut(.cancelAction)
            }
        }
        .padding(20)
        .frame(width: 620, height: 640)
        .foregroundStyle(CouncilTheme.inkPrimary)
        .background(CouncilTheme.canvas)
        .tint(CouncilTheme.accent)
        .onAppear { council.refreshMacApps() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            council.refreshMacApps()
        }
        .sheet(item: $settingsProvider) { provider in
            ProviderSheet(council: council, provider: provider, settings: council.configuration(for: provider))
        }
    }

    private var macAppSection: some View {
        Section("Mac 앱 비서 (Meta Muse)") {
            HStack {
                macBadge(council.accessibilityTrusted ? "권한 허용됨 ✓" : "손쉬운 사용 권한 필요",
                         ready: council.accessibilityTrusted)
                Spacer()
                if !council.accessibilityTrusted {
                    Button("권한 허용하기") { MacAppBridge.requestAccessibilityPermission() }
                }
                Button("새로고침") { council.refreshMacApps() }
            }
            ForEach(MacAssistantApp.allCases) { app in
                let installed = council.installedMacApps.contains(app.id)
                HStack(spacing: 10) {
                    AvatarPicker(assistant: app.defaultName, selection: council.avatars[app.id] ?? app.defaultAvatar) {
                        council.setAvatar($0, for: app.id)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(app.defaultName) (\(app.appName))")
                            .font(.callout.weight(.medium))
                        TextField("별명", text: nicknames.binding(for: app.id), prompt: Text("별명 · \(app.defaultName)"))
                            .labelsHidden().textFieldStyle(.plain).accessibilityLabel("\(app.defaultName) 별명")
                    }
                    Spacer()
                    macBadge(installed ? "설치됨 · 바로 연결 가능" : "미설치", ready: installed)
                    Toggle("\(app.defaultName) 사용", isOn: Binding(
                        get: { installed && council.enabledMacApps.contains(app.id) },
                        set: { enabled in
                            if enabled { council.enabledMacApps.insert(app.id) }
                            else { council.enabledMacApps.remove(app.id) }
                        }
                    ))
                    .labelsHidden().toggleStyle(.checkbox).disabled(!installed)
                }
            }
            Text("Muse의 열린 대화에 질문을 보내고 답변을 읽어요. 입력 중에는 앱이 잠시 앞으로 나와요.")
                .font(.caption).foregroundStyle(CouncilTheme.inkSecondary)
        }
    }

    private func macBadge(_ text: String, ready: Bool) -> some View {
        Text(text).font(.caption.weight(.medium))
            .padding(.horizontal, 9).padding(.vertical, 5)
            .background(ready ? CouncilTheme.mint.opacity(0.28) : CouncilTheme.pillFill, in: Capsule())
    }

    private var discoverySection: some View {
        Section("내 맥 비서 자동 찾기") {
            HStack {
                if council.discoveryID != nil {
                    ProgressView().controlSize(.small)
                    Text("비서를 찾고 있어요…")
                } else {
                    Text(council.discoveryError ?? "별도 키 없이 쓸 수 있는 비서가 \(council.readyIDs.count + (council.appleAvailability == .available ? 1 : 0))명 있어요.")
                }
                Spacer()
                Button("다시 찾기") { council.discover() }
                    .disabled(council.discoveryID != nil || council.installID != nil)
            }
            appleRow
            ForEach(LocalOption.all) { option in
                localRow(option)
            }
            Text("설치하고 로그인한 뒤 ‘다시 찾기’를 눌러 주세요. 선택한 비서에게는 실제 비서 연결 모드에서만 질문을 보내요.")
                .font(.caption).foregroundStyle(CouncilTheme.inkSecondary)
        }
    }

    private var appleRow: some View {
        let id = "apple-local"
        let status = council.appleAvailability
        let profile = AssistantProfile.resolve(id, nicknames: [:], avatars: council.avatars, mail: [])
        return HStack(spacing: 10) {
            AvatarPicker(assistant: profile.displayName, selection: profile.avatar) {
                council.setAvatar($0, for: id)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("Apple 온디바이스 (Apple Intelligence)").font(.callout.weight(.medium))
                TextField("별명", text: nicknames.binding(for: id), prompt: Text("별명 · Apple 온디바이스"))
                    .labelsHidden().textFieldStyle(.plain).accessibilityLabel("Apple 온디바이스 별명")
            }
            Spacer()
            if status == .available {
                Toggle(status.statusText, isOn: Binding(
                    get: { council.enabledLocal.contains(id) },
                    set: { council.setLocal(id, enabled: $0) }
                ))
                .toggleStyle(.checkbox).font(.caption.weight(.medium))
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(CouncilTheme.mint.opacity(0.28), in: Capsule())
            } else if status.canOpenSettings {
                Button(status.statusText) { AppleModelBridge.shared.openSettings() }
            } else {
                Text(status.statusText).font(.caption)
                    .padding(.horizontal, 9).padding(.vertical, 5)
                    .background(CouncilTheme.pillFill, in: Capsule())
            }
        }
    }

    private func localRow(_ option: LocalOption) -> some View {
        let item = council.assistants.first { $0.id == option.id }
        let profile = option.profile
        return HStack(spacing: 10) {
            AvatarPicker(assistant: profile.displayName, selection: council.avatars[option.id] ?? profile.avatar) {
                council.setAvatar($0, for: option.id)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("\(profile.displayName) (\(option.source))").font(.callout.weight(.medium))
                TextField("별명", text: nicknames.binding(for: option.id), prompt: Text("별명 · \(profile.displayName)"))
                    .labelsHidden()
                    .textFieldStyle(.plain)
                    .accessibilityLabel("\(profile.displayName) 별명")
            }
            Spacer()
            if item?.ready == true {
                Toggle("바로 사용 가능", isOn: Binding(
                    get: { council.enabledLocal.contains(option.id) },
                    set: { council.setLocal(option.id, enabled: $0) }
                ))
                .toggleStyle(.checkbox)
                .font(.caption.weight(.medium))
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(CouncilTheme.mint.opacity(0.28), in: Capsule())
            } else if item != nil {
                Text(item?.available == true ? "모델 다운로드 필요" : "설치 안 됨")
                    .font(.caption).padding(.horizontal, 9).padding(.vertical, 5)
                    .background(CouncilTheme.pillFill, in: Capsule())
                if let url = URL(string: option.guide) { Link("설치 안내", destination: url) }
            }
        }
    }

    private var moderatorSection: some View {
        Section("사회자 (컨트롤러)") {
            if let current = council.controller {
                Picker("대화를 정리할 비서", selection: Binding(
                    get: { council.controller ?? current },
                    set: { council.preferredController = $0 }
                )) {
                    ForEach(council.controllerOptions, id: \.self) { id in
                        let profile = AssistantProfile.resolve(id, nicknames: nicknames.values,
                                                               avatars: council.avatars, mail: council.mailAssistants)
                        Text("\(profile.displayName) · \(profile.sourceChip)").tag(id)
                    }
                }
            } else {
                Text("답변을 모아 정리할 비서가 필요해요. 위에서 비서를 한 명 이상 선택해 주세요.")
            }
        }
    }

    private var mcpSection: some View {
        Section("공식 앱 연결 (MCP)") {
            HStack {
                Button(council.mcpInstalled ? "다시 연결하기" : "Claude Desktop에 자동 연결하기") {
                    council.installMCP()
                }
                .buttonStyle(.borderedProminent)
                .disabled(council.installID != nil || council.discoveryID != nil)
                if council.installID != nil { ProgressView().controlSize(.small) }
                Spacer()
                Button("MCP 설정 복사") {
                    NSPasteboard.general.clearContents()
                    copyStatus = NSPasteboard.general.setString(council.mcpSnippet, forType: .string)
                        ? "다른 앱에서 쓸 설정을 복사했어요." : "복사하지 못했어요."
                }
                .disabled(council.mcpSnippet.isEmpty)
            }
            Text(council.mcpStatus ?? (council.mcpInstalled
                ? "설정 완료 · Claude Desktop을 재시작하면 바로 연결돼요"
                : "Claude Desktop에서 이 단톡방을 불러올 수 있어요."))
                .font(.callout)
            if let copyStatus { Text(copyStatus).font(.caption) }
        }
    }

    @ViewBuilder
    private var mailFields: some View {
        Text("Mac 기본 Mail 앱으로 선택한 주소에 질문을 보내고 답장을 자동으로 받아요. 처음 한 번은 Mail 접근을 허용해 주세요.")
        if !council.mailAvailable {
            Text("Mail 앱을 찾지 못했어요. 이메일 전송은 꺼져 있어요.").foregroundStyle(CouncilTheme.errorInk)
        }
        ForEach($council.mailAssistants) { $entry in
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Toggle("사용", isOn: $entry.enabled).toggleStyle(.checkbox)
                        .disabled(!council.mailAvailable)
                    AvatarPicker(assistant: entry.name, selection: entry.avatar) { entry.avatar = $0 }
                    TextField("이름", text: $entry.name, prompt: Text("비서 이름"))
                    Button(role: .destructive) {
                        let id = entry.id
                        council.mailAssistants.removeAll { $0.id == id }
                    } label: { Image(systemName: "trash") }
                    .accessibilityLabel("이메일 비서 삭제")
                }
                HStack {
                    TextField("이메일 주소", text: $entry.email, prompt: Text("bird@example.com"))
                    Picker("답장 대기", selection: $entry.timeoutMinutes) {
                        ForEach([3, 5, 10], id: \.self) { Text("\($0)분").tag($0) }
                    }
                    .frame(width: 140)
                }
                if entry.enabled && !entry.valid {
                    Text("이름과 이메일 주소를 확인해 주세요. 입력을 마쳐야 질문을 보내요.")
                        .font(.caption).foregroundStyle(CouncilTheme.errorInk)
                }
            }
        }
        Button("+ 이메일 비서 추가") { council.mailAssistants.append(MailAssistant(avatar: "45_chick")) }
    }

    @ViewBuilder
    private var developerFields: some View {
        ForEach(Provider.allCases.filter { !$0.isLocal }) { provider in
            let profile = AssistantProfile.provider(provider)
            VStack(alignment: .leading, spacing: 7) {
                HStack {
                    Toggle(provider.title, isOn: selection(for: provider))
                        .toggleStyle(.checkbox)
                        .disabled(!council.keyedProviders.contains(provider))
                    Spacer()
                    Button(council.keyedProviders.contains(provider) ? "API 키 관리" : "API 키 설정") {
                        settingsProvider = provider
                    }
                }
                identityEditor(label: provider.id, profile: profile, prompt: profile.displayName)
            }
        }
        TextField("최대 비용 (USD)", text: $council.maxCostText)
        TextField("최대 토큰", text: $council.maxTokensText)
        if !council.validBudget {
            Text("비용과 토큰 한도에 0 이상의 값을 입력하세요.").foregroundStyle(CouncilTheme.errorInk)
        }
    }

    private func identityEditor(label: String, profile: AssistantProfile, prompt: String) -> some View {
        HStack(spacing: 8) {
            AvatarPicker(assistant: profile.displayName, selection: council.avatars[label] ?? profile.avatar) {
                council.setAvatar($0, for: label)
            }
            TextField("별명", text: nicknames.binding(for: label), prompt: Text(prompt))
                .accessibilityLabel("\(profile.displayName) 별명")
        }
    }

    private func selection(for provider: Provider) -> Binding<Bool> {
        Binding {
            council.selectedProviders.contains(provider)
        } set: { enabled in
            if enabled { council.selectedProviders.insert(provider) }
            else { council.selectedProviders.remove(provider) }
        }
    }
}

private struct AvatarPicker: View {
    let assistant: String
    let selection: String
    let select: (String) -> Void
    @ViewState private var isOpen = false
    @ViewState private var category: AnimalAvatarCategory?

    private var items: [AnimalAvatar] {
        guard let category else { return AnimalAvatarPalette.all }
        return AnimalAvatarPalette.all.filter { $0.category == category }
    }

    var body: some View {
        Button { isOpen = true } label: {
            AssistantAvatarView(avatarID: selection, size: 34)
                .accessibilityHidden(true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(assistant) 아바타 변경")
        .accessibilityValue(AnimalAvatarPalette.byId[selection]?.name ?? "")
        .help("\(assistant) 아바타 변경")
        .popover(isPresented: $isOpen, arrowEdge: .trailing) {
            VStack(spacing: 8) {
                Picker("아바타 분류", selection: $category) {
                    Text("전체").tag(nil as AnimalAvatarCategory?)
                    ForEach(AnimalAvatarCategory.allCases, id: \.self) { category in
                        Text(category.title).tag(Optional(category))
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .controlSize(.small)

                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 48), spacing: 6)], spacing: 6) {
                        ForEach(items) { item in
                            Button {
                                select(item.id)
                                isOpen = false
                            } label: {
                                AssistantAvatarView(avatarID: item.id, size: 44)
                                    .padding(2)
                                    .overlay {
                                        if selection == item.id {
                                            Circle().strokeBorder(CouncilTheme.accent, lineWidth: 2)
                                        }
                                    }
                                    .accessibilityHidden(true)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(item.name)
                            .accessibilityAddTraits(selection == item.id ? .isSelected : [])
                            .help(item.name)
                        }
                    }
                }
                .id(category)
            }
            .padding(12)
            .frame(width: 360, height: 265)
            .background(CouncilTheme.canvas)
        }
    }
}

private struct ProviderSheet: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var council: CouncilViewModel
    let provider: Provider
    @ViewState var settings: ProviderSettings
    @ViewState private var key = ""
    @ViewState private var error: String?

    var body: some View {
        Form {
            Text(provider.isLocal ? "모델 설정" : "API 키 설정").font(.title2.bold())
            Text(provider.title).foregroundStyle(CouncilTheme.inkSecondary)
            TextField("모델 ID", text: $settings.model)
            if provider.isLocal {
                Text("Ollama에 설치된 모델의 이름을 입력하세요.").font(.caption)
            } else {
                SecureField(council.keyedProviders.contains(provider) ? "새 API 키 (선택)" : "API 키", text: $key)
                TextField("입력 단가 (USD / 100만 토큰)", text: $settings.inputRate)
                TextField("출력 단가 (USD / 100만 토큰)", text: $settings.outputRate)
                Text("모델과 단가는 앱을 사용하는 동안 적용됩니다.").font(.caption)
            }
            if let error { Text(error).foregroundStyle(CouncilTheme.errorInk) }
            HStack {
                if council.keyedProviders.contains(provider) {
                    Button("키 삭제", role: .destructive) {
                        do {
                            try council.deleteKey(for: provider)
                            key = ""
                        } catch { self.error = error.localizedDescription }
                    }
                }
                Spacer()
                Button("닫기") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("저장") {
                    do {
                        settings.model = settings.model.trimmed
                        settings.inputRate = settings.inputRate.trimmed
                        settings.outputRate = settings.outputRate.trimmed
                        try council.saveSettings(settings, key: key, for: provider)
                        dismiss()
                    } catch { self.error = error.localizedDescription }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(settings.model.trimmed.isEmpty)
            }
        }
        .padding(24)
        .frame(width: 460)
        .foregroundStyle(CouncilTheme.inkPrimary)
        .background(CouncilTheme.canvas)
        .tint(CouncilTheme.accent)
    }
}
