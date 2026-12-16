import AppKit
import SwiftUI

struct AssistantAvatarView: View {
    @Environment(\.colorScheme) private var colorScheme
    let avatarID: String
    let size: CGFloat

    var body: some View {
        Group {
            if let image = AvatarImageLoader.image(for: avatarID) {
                Image(nsImage: image)
                    .resizable()
                    .scaledToFill()
            } else {
                Image(systemName: "person.fill")
                    .font(.system(size: size * 0.52))
                    .foregroundStyle(CouncilTheme.inkSecondary)
            }
        }
        .frame(width: size, height: size)
        .background(CouncilTheme.pillFill)
        .clipShape(Circle())
        .overlay { Circle().strokeBorder(CouncilTheme.avatarRing, lineWidth: 2) }
        .shadow(color: CouncilTheme.warmShadow.opacity(colorScheme == .light ? 0.16 : 0),
                radius: 2, y: 1)
    }
}

struct AssistantAvatarRow: View {
    let assistants: [AssistantProfile]
    let size: CGFloat
    let spacing: CGFloat
    var limit = Int.max

    var body: some View {
        let visible = assistants.prefix(limit)
        let extra = assistants.count - visible.count

        HStack(spacing: spacing) {
            ForEach(visible.indices, id: \.self) { index in
                let assistant = visible[index]
                AssistantAvatarView(avatarID: assistant.avatar, size: size)
                    .accessibilityLabel(assistant.displayName)
                    .help(assistant.displayName)
            }
            if extra > 0 {
                Text("+\(extra)")
                    .font(.system(.callout, design: .rounded, weight: .semibold))
                    .foregroundStyle(CouncilTheme.inkPrimary)
                    .frame(width: size, height: size)
                    .background(CouncilTheme.pillFill, in: Circle())
                    .overlay { Circle().strokeBorder(CouncilTheme.avatarRing, lineWidth: 2) }
                    .accessibilityLabel("비서 \(extra)명 더")
            }
        }
    }
}

struct WelcomeView: View {
    let assistants: [AssistantProfile]
    let selectPrompt: (String) -> Void

    private let prompts = [
        "주말에 가기 좋은 국내 힐링 여행지 3곳 추천해 줘",
        "블로그 글 제목 아이디어 5개만 뽑아 줘",
        "집중 잘 되는 하루 루틴 같이 짜 볼까?"
    ]

    var body: some View {
        ViewThatFits(in: .vertical) {
            card
            ScrollView { card.frame(maxWidth: .infinity) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var card: some View {
        VStack(spacing: 16) {
            if !assistants.isEmpty {
                AssistantAvatarRow(assistants: assistants, size: 52, spacing: -8, limit: 5)
            }
            VStack(spacing: 6) {
                Text("오늘은 어떤 이야기를 나눠볼까요?")
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(CouncilTheme.inkPrimary)
                    .accessibilityAddTraits(.isHeader)
                Text("여러 AI 비서가 각자 생각을 나누고 한눈에 정리해 드려요.")
                    .font(.callout)
                    .foregroundStyle(CouncilTheme.inkSecondary)
            }
            VStack(spacing: 7) {
                ForEach(prompts, id: \.self) { prompt in
                    Button(prompt) { selectPrompt(prompt) }
                        .buttonStyle(CouncilCapsuleButtonStyle())
                }
            }
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 24)
        .padding(.vertical, 22)
        .frame(maxWidth: 480)
        .background { ChatSurface(cornerRadius: 24) }
        .padding(16)
    }
}

struct ChatTimeline: View {
    @ObservedObject var council: CouncilViewModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let nicknames: [String: String]

    private var scrollTrigger: ScrollTrigger {
        let run = council.displayedRun
        return ScrollTrigger(runID: run?.id, question: council.activeQuestion, answers: run?.answers.count,
                             critiques: run?.critiques.count, hasSummary: run?.synthesis != nil,
                             typing: council.typingLabels, phase: council.phase, findings: council.findings,
                             budgetReached: council.budgetReached, running: council.isRunning,
                             stopping: council.isStopping)
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 16) {
                    ForEach(council.displayedThreadRuns) { run in
                        let current = run.id == council.displayedRun?.id
                        userBubble(run.question)
                        if current { notices }
                        ForEach(run.answers.map { ChatRow(id: "\(run.id)-answer-\($0.response)", entry: $0) }) { row in
                            AssistantBubble(profile: profile(row.entry), answer: row.entry.value, error: row.entry.error)
                        }
                        if !run.critiques.isEmpty || (current && council.isRunning && council.phase == "critique") {
                            systemPill(current && council.isRunning && council.phase == "critique" ? "서로 검토 중" : "상호 검토", icon: "magnifyingglass")
                        }
                        ForEach(run.critiques.map { ChatRow(id: "\(run.id)-critique-\($0.reviewer)", entry: $0) }) { row in
                            let entry = row.entry
                            if let assistant = run.answers.first(where: { $0.response == entry.reviewer }).map(profile) {
                                AssistantBubble(profile: assistant, review: true,
                                                answer: namedReview(entry.value, in: run), error: entry.error)
                            }
                        }
                        if run.status != "running" {
                            summary(run)
                        }
                    }

                    if council.isRunning {
                        if council.displayedRun == nil, let question = council.activeQuestion {
                            userBubble(question)
                            notices
                        }
                        progress
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Color.clear.frame(height: 1).id("chat-bottom")
                }
                .id(council.selectedThreadID ?? "draft")
                .padding(22)
                .frame(maxWidth: 880)
                .frame(maxWidth: .infinity)
            }
            .onAppear { proxy.scrollTo("chat-bottom", anchor: .bottom) }
            .onChange(of: scrollTrigger) { _ in
                // Allow the new rows to reach the scroll view before locating the bottom.
                DispatchQueue.main.async {
                    if reduceMotion {
                        proxy.scrollTo("chat-bottom", anchor: .bottom)
                    } else {
                        withAnimation(.easeOut(duration: 0.2)) {
                            proxy.scrollTo("chat-bottom", anchor: .bottom)
                        }
                    }
                }
            }
        }
        .background(CouncilTheme.canvas)
    }

    private func userBubble(_ question: String) -> some View {
        Text(question)
            .textSelection(.enabled)
            .padding(.horizontal, 15)
            .padding(.vertical, 11)
            .background {
                ChatSurface(fill: CouncilTheme.userBubble, cornerRadius: 17,
                            border: CouncilTheme.userBubbleBorder)
            }
            .frame(maxWidth: 520, alignment: .trailing)
            .frame(maxWidth: .infinity, alignment: .trailing)
    }

    @ViewBuilder
    private var notices: some View {
        if !council.findings.isEmpty {
            systemPill("전송 전 검사 · 개인정보 가능성 감지 · \(council.findings.joined(separator: ", "))",
                       icon: "exclamationmark.shield")
        }
        if council.budgetReached {
            systemPill("예산 한도에 도달했어요", icon: "exclamationmark.triangle")
        }
        if council.isRunning, council.phase == "answer",
           council.typingLabels.contains(where: { MacAssistantApp(rawValue: $0) != nil }) {
            systemPill("Mac 앱 비서의 첫 답변을 기다리고 있어요", icon: "macwindow")
        }
        if council.displayedRun?.answers.contains(where: { $0.source == "external" }) == true {
            systemPill("외부 답변은 검증되지 않은 참고 내용이에요", icon: "info.circle")
        }
        if council.displayedRun?.status == "cancelled" {
            systemPill("대화를 중지했어요", icon: "stop.circle")
        } else if !council.isRunning && council.displayedRun?.status == "running" {
            systemPill("완료되지 않은 대화예요", icon: "info.circle")
        }
    }

    @ViewBuilder
    private var progress: some View {
        let assistants = council.typingLabels.compactMap { label -> AssistantProfile? in
            if council.phase == "critique" {
                return council.displayedRun?.answers.first { $0.response == label }.map(profile)
            }
            return profile(label)
        }
        if council.isStopping {
            TypingBubble(text: "중지 중…", animates: false)
        } else if !assistants.isEmpty {
            HStack(spacing: 8) {
                AssistantAvatarRow(assistants: assistants, size: 24, spacing: -4)
                    .accessibilityHidden(true)
                TypingBubble(text: "\(assistants.map(\.displayName).joined(separator: ", "))가 생각하는 중…",
                             animates: !reduceMotion)
            }
        } else if council.phase == "synthesis" {
            TypingBubble(text: "답변을 한눈에 정리하는 중…", animates: !reduceMotion)
        } else if council.phase == nil {
            TypingBubble(text: "대화를 시작하는 중…", animates: !reduceMotion)
        }
    }

    private func systemPill(_ text: String, icon: String) -> some View {
        Label(text, systemImage: icon)
            .font(.system(.caption, design: .rounded))
            .foregroundStyle(CouncilTheme.inkSecondary)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(CouncilTheme.pillFill, in: Capsule())
            .frame(maxWidth: .infinity)
    }

    private func summary(_ run: CouncilRun) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let answer = run.synthesis {
                Label("한눈에 정리", systemImage: "sparkles")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Text("사회자: \(summaryAuthor(run))")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(CouncilTheme.inkSecondary)
                Text(answer.answer)
                    .textSelection(.enabled)
            }
            DisclosureGroup("대화 자세히 보기") {
                VStack(alignment: .leading, spacing: 10) {
                    Text("\(run.totals.totalTokens.formatted()) 토큰 · USD \(String(run.totals.costUsd))")
                        .monospacedDigit()
                    if !run.comparison.isEmpty { comparison(run) }
                }
                .padding(.top, 8)
                .textSelection(.enabled)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ChatSurface(fill: CouncilTheme.summarySurface, border: CouncilTheme.summaryBorder)
        }
    }

    private func summaryAuthor(_ run: CouncilRun) -> String {
        guard let label = run.synthesisLabel else { return "비교 결과 모음" }
        if label == "Council-synthesis-mock" { return "연습용 사회자" }
        let assistant = profile(label)
        return "\(assistant.displayName) (\(assistant.sourceChip))"
    }

    private func comparison(_ run: CouncilRun) -> some View {
        Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 8) {
            GridRow {
                Text("응답")
                Text("비서")
                Text("신뢰도")
                Text("답변")
            }
            .font(.caption.bold())
            Rectangle().fill(CouncilTheme.hairline).frame(height: 1)
            ForEach(run.comparison, id: \.response) { row in
                GridRow {
                    Text(row.response).fixedSize(horizontal: true, vertical: false)
                    Text(profile(row).displayName)
                    Text(row.value?.confidence.map { $0.formatted(.percent.precision(.fractionLength(0))) } ?? "—")
                    Text(row.value?.answer ?? row.error ?? "—")
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .font(.callout)
                .id("\(run.id)-comparison-\(row.response)")
            }
        }
    }

    private func profile(_ entry: AnswerEntry) -> AssistantProfile {
        profile(entry.label, external: entry.source == "external")
    }

    private func profile(_ label: String, external: Bool = false) -> AssistantProfile {
        AssistantProfile.resolve(label, external: external, nicknames: nicknames, avatars: council.avatars, mail: council.mailAssistants)
    }

    private func namedReview(_ answer: StructuredAnswer?, in run: CouncilRun) -> StructuredAnswer? {
        guard let answer else { return nil }
        let names = Dictionary(uniqueKeysWithValues: run.answers.map { ($0.response, profile($0).displayName) })
        // ASCII boundaries allow references with Korean particles, such as “Response A의”.
        guard let pattern = try? NSRegularExpression(pattern: #"(?<![A-Za-z0-9_])Response [A-Z]+(?![A-Za-z0-9_])"#)
        else { return answer }
        func named(_ text: String) -> String {
            var result = ""
            var start = text.startIndex
            for match in pattern.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                guard let range = Range(match.range, in: text) else { continue }
                let token = String(text[range])
                result += text[start..<range.lowerBound]
                result += names[token] ?? token
                start = range.upperBound
            }
            result += text[start...]
            return result
        }
        return StructuredAnswer(answer: named(answer.answer), claims: answer.claims.map(named),
                                confidence: answer.confidence)
    }

    private struct ScrollTrigger: Equatable {
        let runID: String?
        let question: String?
        let answers: Int?
        let critiques: Int?
        let hasSummary: Bool
        let typing: [String]
        let phase: String?
        let findings: [String]
        let budgetReached: Bool
        let running: Bool
        let stopping: Bool
    }

    private struct ChatRow<Entry>: Identifiable {
        let id: String
        let entry: Entry
    }
}

private struct AssistantBubble: View {
    let profile: AssistantProfile
    var review = false
    let answer: StructuredAnswer?
    let error: String?

    private var heading: Text {
        let name = Text(profile.displayName).font(.system(.headline, design: .rounded))
        guard review else { return name }
        return answer == nil ? Text("\(name)의 검토") : Text("\(name)가 다른 답변들을 검토했어요")
    }

    var body: some View {
        HStack(alignment: .top, spacing: 9) {
            AssistantAvatarView(avatarID: profile.avatar, size: 37).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 7) {
                HStack(spacing: 7) {
                    heading
                        .font(.headline)
                        .fixedSize(horizontal: false, vertical: true)
                    Label(profile.sourceChip, systemImage: profile.connection.icon)
                        .font(.system(.caption, design: .rounded))
                        .foregroundStyle(CouncilTheme.inkSecondary)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 4)
                        .background(CouncilTheme.pillFill, in: Capsule())
                        .accessibilityLabel(profile.connection == .api
                                            ? "\(profile.connection.title), \(profile.sourceChip)" : profile.sourceChip)
                    if let confidence = answer?.confidence {
                        Text(confidence, format: .percent.precision(.fractionLength(0)))
                            .font(.system(.caption, design: .rounded).monospacedDigit())
                            .foregroundStyle(CouncilTheme.inkSecondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 3)
                            .background(CouncilTheme.pillFill, in: Capsule())
                            .help("비서가 제시한 신뢰도")
                            .accessibilityLabel("비서가 제시한 신뢰도 \(confidence.formatted(.percent))")
                    }
                }
                VStack(alignment: .leading, spacing: 7) {
                    if let answer {
                        Text(answer.answer)
                        ForEach(Array(answer.claims.enumerated()), id: \.offset) { _, claim in
                            Text(claim)
                                .font(.callout)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(CouncilTheme.pillFill,
                                            in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        }
                    } else if let error {
                        Label(error, systemImage: "exclamationmark.circle")
                            .foregroundStyle(CouncilTheme.inkSecondary)
                    }
                }
                .textSelection(.enabled)
                .padding(12)
                .background { ChatSurface(tint: profile.tint) }
            }
            .frame(maxWidth: 630, alignment: .leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct TypingBubble: View {
    let text: String
    let animates: Bool

    var body: some View {
        HStack(spacing: 8) {
            if animates {
                ProgressView()
                    .controlSize(.small)
                    .accessibilityHidden(true)
            }
            Text(text)
        }
        .font(.system(.callout, design: .rounded))
        .foregroundStyle(CouncilTheme.inkSecondary)
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(CouncilTheme.pillFill, in: Capsule())
    }
}

private struct ChatSurface: View {
    var fill = CouncilTheme.surface
    var tint: Color?
    var cornerRadius: CGFloat = 16
    var border = CouncilTheme.hairline

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        shape.fill(fill)
            .overlay {
                if let tint { shape.fill(tint.opacity(0.09)) }
            }
            .overlay { shape.strokeBorder(border, lineWidth: 1) }
    }
}
