import SwiftUI
import WidgetKit

// The quick-add widget: three buttons (expense, income, receipt) and nothing else. It shows no
// amount or balance, so nothing private appears on the Home Screen. A button opens the app with
// madarflow://add?kind=..., and the app opens its add form (after the app lock, if it is on).

struct QuickAddEntry: TimelineEntry {
    let date: Date
}

struct QuickAddProvider: TimelineProvider {
    func placeholder(in context: Context) -> QuickAddEntry {
        QuickAddEntry(date: Date())
    }

    func getSnapshot(in context: Context, completion: @escaping (QuickAddEntry) -> Void) {
        completion(QuickAddEntry(date: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<QuickAddEntry>) -> Void) {
        // nothing in it ever changes, so it is never refreshed
        completion(Timeline(entries: [QuickAddEntry(date: Date())], policy: .never))
    }
}

/// The app's own colours (the same as its Android widget): light and dark.
private enum Palette {
    static func color(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(
                red: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: 1
            )
        })
    }

    static let surface = color(light: 0xFFFFFF, dark: 0x141B28)
    static let ink = color(light: 0x101828, dark: 0xEEF2F8)
    static let primary = color(light: 0x1F4FD1, dark: 0x7EA2FF)
    static let primarySoft = color(light: 0xE8EEFC, dark: 0x1A2747)
    static let income = color(light: 0x157347, dark: 0x5FD39A)
    static let incomeSoft = color(light: 0xE3F3EA, dark: 0x173528)
    static let neutral = color(light: 0x47506A, dark: 0xB5BFD1)
    static let neutralSoft = color(light: 0xEEF0F4, dark: 0x1F2838)
}

private let isArabic: Bool = {
    guard let language = Locale.preferredLanguages.first else { return false }
    return language.hasPrefix("ar")
}()

struct QuickAddTile: View {
    let url: URL
    let symbol: String
    let label: String
    let tint: Color
    let soft: Color

    var body: some View {
        Link(destination: url) {
            VStack(spacing: 6) {
                Image(systemName: symbol)
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundColor(tint)
                    .frame(width: 44, height: 44)
                    .background(soft)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                Text(label)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(Palette.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .combine)
        }
    }
}

struct QuickAddWidgetView: View {
    var body: some View {
        HStack(spacing: 0) {
            QuickAddTile(
                url: URL(string: "madarflow://add?kind=expense")!,
                symbol: "arrow.up.circle.fill",
                label: isArabic ? "مصروف" : "Expense",
                tint: Palette.primary,
                soft: Palette.primarySoft
            )
            QuickAddTile(
                url: URL(string: "madarflow://add?kind=income")!,
                symbol: "arrow.down.circle.fill",
                label: isArabic ? "دخل" : "Income",
                tint: Palette.income,
                soft: Palette.incomeSoft
            )
            QuickAddTile(
                url: URL(string: "madarflow://add?kind=scan")!,
                symbol: "doc.text.viewfinder",
                label: isArabic ? "فاتورة" : "Receipt",
                tint: Palette.neutral,
                soft: Palette.neutralSoft
            )
        }
        .padding(.horizontal, 4)
    }
}

extension View {
    /// iOS 17 wants the background declared as the widget's container; earlier versions just paint it.
    @ViewBuilder
    func widgetSurface(_ color: Color) -> some View {
        if #available(iOS 17.0, *) {
            self.containerBackground(color, for: .widget)
        } else {
            self.background(color)
        }
    }
}

@main
struct MadarQuickAddWidget: Widget {
    let kind = "MadarQuickAdd"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: QuickAddProvider()) { _ in
            QuickAddWidgetView().widgetSurface(Palette.surface)
        }
        .configurationDisplayName("Madar Flow")
        .description(isArabic ? "أضف مصروف أو دخل أو فاتورة بضغطة واحدة" : "Add an expense, an income or a receipt in one tap")
        .supportedFamilies([.systemMedium])
    }
}
