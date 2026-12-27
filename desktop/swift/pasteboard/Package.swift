// swift-tools-version:5.9
import PackageDescription

let package = Package(
  name: "Pasteboard",
  platforms: [.macOS(.v13)],
  products: [.library(name: "Pasteboard", type: .static, targets: ["Pasteboard"])],
  // The Swift half of the `swift-rs` crate, at the version `desktop/Cargo.toml` pins.
  dependencies: [.package(url: "https://github.com/Brendonovich/swift-rs", exact: "1.0.9")],
  targets: [
    .target(name: "Pasteboard", dependencies: [.product(name: "SwiftRs", package: "swift-rs")])
  ]
)
