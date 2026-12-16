import AppKit
import SwiftUI

@MainActor
final class CouncilAppDelegate: NSObject, NSApplicationDelegate {
    let council = CouncilViewModel()

    func applicationWillTerminate(_ notification: Notification) {
        council.shutdown()
    }
}

@main
struct AICouncilApp: App {
    @NSApplicationDelegateAdaptor(CouncilAppDelegate.self) private var delegate
    @AppStorage("appAppearance") private var appearanceRaw = AppAppearance.system.rawValue

    private var appearance: AppAppearance {
        AppAppearance(rawValue: appearanceRaw) ?? .system
    }

    var body: some Scene {
        WindowGroup("AI 비서 단톡방") {
            ContentView(council: delegate.council)
                .frame(minWidth: 820, minHeight: 580)
                .tint(CouncilTheme.accent)
                .preferredColorScheme(appearance.colorScheme)
                .onAppear { appearance.applyToApp() }
                .onChange(of: appearanceRaw) { value in
                    (AppAppearance(rawValue: value) ?? .system).applyToApp()
                }
        }
        .defaultSize(width: 1080, height: 760)
    }
}
