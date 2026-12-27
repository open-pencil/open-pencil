import AppKit
import SwiftRs

/// The data the general pasteboard holds under `type`, a uniform type identifier.
private func pasteboardData(_ type: SRString) -> Data? {
  NSPasteboard.general.data(forType: NSPasteboard.PasteboardType(type.toString()))
}

/// The size in bytes of what the general pasteboard holds under `type`, or -1 when it holds
/// none, so the app can refuse a copy too large to read before it is copied across.
@_cdecl("op_pasteboard_size")
public func opPasteboardSize(_ type: SRString) -> Int {
  pasteboardData(type)?.count ?? -1
}

/// The data the general pasteboard holds under `type`, or nil when it holds none; the webview
/// sees only the standard types, so the app reads the others here.
@_cdecl("op_pasteboard_data")
public func opPasteboardData(_ type: SRString) -> SRData? {
  guard let data = pasteboardData(type) else { return nil }
  return SRData([UInt8](data))
}
