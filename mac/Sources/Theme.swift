import AppKit
import SwiftUI

enum AppAppearance: String, CaseIterable, Identifiable {
    case system, light, dark

    var id: Self { self }

    var title: String {
        switch self {
        case .system: return "시스템"
        case .light: return "라이트"
        case .dark: return "다크"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    var nsAppearance: NSAppearance? {
        switch self {
        case .system: return nil
        case .light: return NSAppearance(named: .aqua)
        case .dark: return NSAppearance(named: .darkAqua)
        }
    }

    var icon: String {
        switch self {
        case .system: return "circle.lefthalf.filled"
        case .light: return "sun.max"
        case .dark: return "moon"
        }
    }

    @MainActor
    func applyToApp() {
        NSApp?.appearance = nsAppearance
    }
}

enum CouncilTheme {
    static let canvas = color("Canvas", light: 0xFBF8F3, dark: 0x1E1A17)
    static let sidebar = color("Sidebar", light: 0xF4EFE7, dark: 0x25201C)
    static let surface = color("Surface", light: 0xFFFFFF, dark: 0x2B2520)
    static let summarySurface = color("Summary Surface", light: 0xFFFDF6, dark: 0x2E2821)
    static let userBubble = color("User Bubble", light: 0xFBEAD6, dark: 0x3D3026)
    static let userBubbleBorder = color("User Bubble Border", light: 0xEBD4B8, dark: 0x574435)
    static let summaryBorder = color("Summary Border", light: 0xE8D5B5, dark: 0x534532)
    static let hairline = color("Hairline", light: 0xE8DFD3, dark: 0x3A322B)
    static let inkPrimary = color("Primary Ink", light: 0x3A3028, dark: 0xF3ECE4)
    static let inkSecondary = color("Secondary Ink", light: 0x7D6E62, dark: 0xA79B90)
    static let accent = color("Accent", light: 0xC2683F, dark: 0xE0936E)
    // The darker light-mode fill gives white button text a 4.58:1 contrast ratio.
    static let accentButton = color("Accent Button", light: 0xB55D35, dark: 0xE0936E)
    static let accentInk = color("Accent Ink", light: 0xFFFFFF, dark: 0x221B17)
    static let pillFill = color("Pill Fill", light: 0xEFE8DC, dark: 0x332C26)
    static let selectedRow = color("Selected Row", light: 0xEAE0D2, dark: 0x362E28)
    static let avatarRing = color("Avatar Ring", light: 0xFFFDF9, dark: 0x3A322B)
    static let errorInk = color("Error Ink", light: 0xA33C30, dark: 0xF0A294)
    static let warmShadow = color("Warm Shadow", light: 0x62452F, dark: 0x211914)

    static let peach = color("Peach", light: 0xECA885, dark: 0xF1B08D)
    static let mint = color("Mint", light: 0x9CCDB7, dark: 0xA4D2BC)
    static let sky = color("Sky", light: 0x9CBEDC, dark: 0xA7C6E0)
    static let lavender = color("Lavender", light: 0xB9A8D7, dark: 0xC4B3DD)
    static let butter = color("Butter", light: 0xEED18C, dark: 0xF1D896)
    static let sage = color("Sage", light: 0xA8BD90, dark: 0xB6C99C)
    static let rose = color("Rose", light: 0xDBA4AC, dark: 0xE4B0B8)
    static let lilac = color("Lilac", light: 0xCFA6CC, dark: 0xDAB4D7)
    static let linen = color("Linen", light: 0xC7B3A0, dark: 0xD2BFAA)

    private static func color(_ name: String, light: UInt32, dark: UInt32) -> Color {
        Color(nsColor: NSColor(name: NSColor.Name("Council.\(name)")) { appearance in
            let hex = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light
            return NSColor(
                srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: 1
            )
        })
    }
}

struct CouncilCapsuleButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    var prominent = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.callout, design: .rounded, weight: .semibold))
            .foregroundStyle(prominent ? CouncilTheme.accentInk : CouncilTheme.inkSecondary)
            .padding(.horizontal, prominent ? 14 : 11)
            .padding(.vertical, prominent ? 8 : 6)
            .background(
                prominent ? CouncilTheme.accentButton :
                    (configuration.isPressed ? CouncilTheme.selectedRow : CouncilTheme.pillFill),
                in: Capsule()
            )
            .contentShape(Capsule())
            .scaleEffect(prominent && configuration.isPressed ? 0.98 : 1)
            .opacity(isEnabled ? 1 : 0.5)
    }
}
