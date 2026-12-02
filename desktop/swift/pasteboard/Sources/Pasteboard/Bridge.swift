import AppKit
import SwiftRs

/// The data the general pasteboard holds under `type`, a uniform type identifier, or nil when it
/// holds none; the webview sees only the standard types, so the app reads the others here.
@_cdecl("op_pasteboard_data")
public func opPasteboardData(_ type: SRString) -> SRData? {
  guard let data = NSPasteboard.general.data(forType: NSPasteboard.PasteboardType(type.toString()))
  else { return nil }
  return SRData([UInt8](data))
}
