pub mod error;
pub mod protocol;
pub mod time_utils;
pub mod ts_monitor;

/// Both desktop roles ignore raw frames. Opt in at process startup for
/// diagnostic consumers, before allocating a hex string or queueing an event.
pub fn raw_frame_hex(bytes: &[u8]) -> Option<String> {
    static ENABLED: std::sync::LazyLock<bool> = std::sync::LazyLock::new(|| {
        std::env::var("SAIO_PMU_RAW_FRAMES").as_deref() == Ok("1")
    });
    ENABLED.then(|| hex::encode(bytes))
}

#[test]
fn raw_frame_capture_is_opt_in() {
    let expected = match std::env::var("SAIO_PMU_RAW_FRAMES").as_deref() {
        Ok("1") => Some("00abff"),
        _ => None,
    };
    assert_eq!(raw_frame_hex(&[0, 0xab, 0xff]).as_deref(), expected);
}
