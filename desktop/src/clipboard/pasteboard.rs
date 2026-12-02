//! The Swift library in `swift/pasteboard`, which reads the general pasteboard with `AppKit`.

use swift_rs::{swift, SRData, SRString};

swift!(fn op_pasteboard_data(kind: &SRString) -> Option<SRData>);

/// The data the general pasteboard holds under the uniform type identifier `kind`, if any.
pub fn data(kind: &str) -> Option<Vec<u8>> {
    let kind = SRString::from(kind);
    // SAFETY: the type is a Swift string that outlives the call.
    unsafe { op_pasteboard_data(&kind) }.map(|data| data.to_vec())
}
