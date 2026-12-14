extern crate napi_build;

fn main() {
    napi_build::setup();
    // In place of `strip = "symbols"` (see Cargo.toml): the linker leaves out local symbols and
    // debug info, which keeps the binary as small without rewriting it afterwards.
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        println!("cargo:rustc-cdylib-link-arg=-Wl,-x");
        println!("cargo:rustc-cdylib-link-arg=-Wl,-S");
    }
}
