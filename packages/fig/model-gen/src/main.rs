//! Writes `packages/fig/crate/src/model.rs`, the `open-pencil-fig` crate's typed records, from the
//! Kiwi schema the TypeScript reader decodes with (`packages/kiwi/src/fig/schema/fig.kiwi`): every
//! definition a `NodeChange` reaches, deserialized from a file through serde.
//!
//! usage: `cargo run -p open-pencil-fig-model-gen [-- --check]`

mod names;
mod node_change;
mod records;
mod schema;

use std::path::Path;
use std::process::ExitCode;

use quote::quote;

/// Repository paths, resolved from `WORKSPACE_DIR` (`.cargo/config.toml`).
const SCHEMA: &str = "packages/kiwi/src/fig/schema/fig.kiwi";
const OUTPUT: &str = "packages/fig/crate/src/model.rs";

/// The model's source, laid out by `prettyplease`; `cargo fmt` leaves it alone (`#[rustfmt::skip]`
/// on `mod model` in the crate).
fn generate(schema: &str) -> Result<String, String> {
    let all = schema::parse(schema)?;
    let definitions = records::reachable(&all);
    let types = records::Types::new(&definitions);
    let root = definitions
        .iter()
        .find(|definition| definition.name == names::ROOT)
        .ok_or_else(|| format!("fig.kiwi has no {}", names::ROOT))?;
    let prelude = records::prelude();
    let records = records::definitions(&definitions, &types);
    let node_field = records::node_field(root);
    let node_change = node_change::node_change(root, &definitions, &types)?;
    let file = syn::parse2::<syn::File>(quote! { #prelude #records #node_field #node_change })
        .map_err(|error| format!("the generated model does not parse: {error}"))?;
    Ok(prettyplease::unparse(&file))
}

fn run() -> Result<String, String> {
    let root = Path::new(env!("WORKSPACE_DIR"));
    let schema =
        std::fs::read_to_string(root.join(SCHEMA)).map_err(|error| format!("{SCHEMA}: {error}"))?;
    let source = generate(&schema)?;
    let output = root.join(OUTPUT);
    if std::env::args().any(|arg| arg == "--check") {
        // A checkout may turn the model's line endings into CRLF.
        let current = std::fs::read_to_string(&output)
            .unwrap_or_default()
            .replace("\r\n", "\n");
        return if current == source {
            Ok(String::new())
        } else {
            Err("crate/src/model.rs is older than fig.kiwi; run cargo run -p open-pencil-fig-model-gen"
                .to_owned())
        };
    }
    std::fs::write(&output, source).map_err(|error| format!("{OUTPUT}: {error}"))?;
    Ok("Wrote crate/src/model.rs".to_owned())
}

fn main() -> ExitCode {
    match run() {
        Ok(message) => {
            if !message.is_empty() {
                eprintln!("{message}");
            }
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
