//! TCP 与串口传输层集成测试。

use std::time::Duration;

use iec60870_link::ft12::{encode_frame, Frame, LinkConfig};
use iec60870_link::transport::FrameConnection;
use tokio::io::AsyncReadExt;
use tokio::net::TcpListener;

/// 绑定一个随机端口并返回监听器与地址字符串。
async fn bind() -> (TcpListener, String) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    (listener, addr.to_string())
}

#[tokio::test]
async fn tcp_roundtrip_variable_frame() {
    let cfg = LinkConfig::new(1);
    let (listener, addr) = bind().await;

    let server = tokio::spawn(async move {
        let mut conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        conn.read_frame(&cfg).await.unwrap()
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    let frame = Frame::Variable {
        control: 0x6B,
        address: 0x01,
        asdu: vec![0x64, 0x01, 0x00],
    };
    client.write_frame(&frame, &cfg).await.unwrap();

    let received = server.await.unwrap();
    assert_eq!(received, frame);
}

#[tokio::test]
async fn tcp_coalesced_frames() {
    let cfg = LinkConfig::new(1);
    let frames = vec![
        Frame::Fixed {
            control: 0x40,
            address: 0x01,
        },
        Frame::Variable {
            control: 0x6B,
            address: 0x02,
            asdu: vec![0x01],
        },
        Frame::Ack,
    ];
    let mut bytes = Vec::new();
    for frame in &frames {
        bytes.extend_from_slice(&encode_frame(frame, &cfg).unwrap());
    }

    let (listener, addr) = bind().await;
    let count = frames.len();
    let server = tokio::spawn(async move {
        let mut conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        let mut got = Vec::new();
        for _ in 0..count {
            got.push(conn.read_frame(&cfg).await.unwrap());
        }
        got
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    client.write_bytes(&bytes).await.unwrap();

    let got = server.await.unwrap();
    assert_eq!(got, frames);
}

#[tokio::test]
async fn tcp_split_frame() {
    let cfg = LinkConfig::new(1);
    let frame = Frame::Variable {
        control: 0x6B,
        address: 0x01,
        asdu: vec![0x01, 0x02, 0x03, 0x04],
    };
    let encoded = encode_frame(&frame, &cfg).unwrap();
    let split = encoded.len() / 2;

    let (listener, addr) = bind().await;
    let server = tokio::spawn(async move {
        let mut conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        conn.read_frame(&cfg).await.unwrap()
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    client.write_bytes(&encoded[..split]).await.unwrap();
    tokio::time::sleep(Duration::from_millis(20)).await;
    client.write_bytes(&encoded[split..]).await.unwrap();

    let received = server.await.unwrap();
    assert_eq!(received, frame);
}

#[tokio::test]
async fn tcp_garbage_prefix_is_skipped() {
    let cfg = LinkConfig::new(1);
    let (listener, addr) = bind().await;

    let server = tokio::spawn(async move {
        let mut conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        let frame = conn.read_frame(&cfg).await.unwrap();
        (frame, conn.stats())
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    // `0x00` 与 `0xFF` 都不是合法启动字节，`0x68` 是可变帧启动字节。
    client.write_bytes(&[0x00, 0xFF, 0x68]).await.unwrap();
    let frame = Frame::Variable {
        control: 0x6B,
        address: 0x01,
        asdu: vec![0x01],
    };
    client.write_frame(&frame, &cfg).await.unwrap();

    let (received, stats) = server.await.unwrap();
    assert_eq!(received, frame);
    assert!(stats.parse_errors > 0, "非法前缀应计入 `parse_errors`");
}

#[tokio::test]
async fn tcp_bad_checksum_is_skipped() {
    let cfg = LinkConfig::new(1);
    // `0x41` 是 `[0x40, 0x01]` 的校验和，加 1 得到 `0x42`，不是任何启动字节。
    let bad = vec![0x10, 0x40, 0x01, 0x42, 0x16];
    let valid = Frame::Variable {
        control: 0x6B,
        address: 0x02,
        asdu: vec![0x01, 0x02],
    };

    let (listener, addr) = bind().await;
    let server = tokio::spawn(async move {
        let mut conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        let frame = conn.read_frame(&cfg).await.unwrap();
        (frame, conn.stats())
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    client.write_bytes(&bad).await.unwrap();
    client.write_frame(&valid, &cfg).await.unwrap();

    let (received, stats) = server.await.unwrap();
    assert_eq!(received, valid);
    assert!(
        stats.checksum_errors >= 1,
        "校验和错误应计入 `checksum_errors`"
    );
}

#[tokio::test]
async fn write_frame_matches_encode_frame() {
    let cfg = LinkConfig::new(2);
    let frame = Frame::Variable {
        control: 0x6B,
        address: 0xBEEF,
        asdu: vec![0x01, 0x02, 0x03],
    };
    let expected = encode_frame(&frame, &cfg).unwrap();

    let (listener, addr) = bind().await;
    let expected_len = expected.len();
    let server = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut buf = vec![0u8; expected_len];
        stream.read_exact(&mut buf).await.unwrap();
        buf
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    client.write_frame(&frame, &cfg).await.unwrap();

    let received = server.await.unwrap();
    assert_eq!(received, expected);
}

#[tokio::test]
async fn peer_is_non_empty() {
    let (listener, addr) = bind().await;

    let server = tokio::spawn(async move {
        let conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        conn.peer()
    });

    let client = FrameConnection::connect_tcp(&addr).await.unwrap();
    assert!(!client.peer().is_empty());
    assert!(client.peer().starts_with("tcp "));

    let server_peer = server.await.unwrap();
    assert!(!server_peer.is_empty());
    assert!(server_peer.starts_with("tcp "));
}

#[cfg(unix)]
#[tokio::test]
async fn serial_roundtrip_over_pty() {
    use iec60870_link::transport::{Parity, SerialSettings};
    use serialport::{SerialPort, TTYPort};
    use std::io::{Read, Write};

    let (mut peer, slave) = TTYPort::pair().unwrap();
    let settings = SerialSettings {
        port: slave.name().unwrap(),
        // macOS 伪终端不支持 IOSSIOSPEED。仅在此测试中跳过自定义波特率。
        #[cfg(target_os = "macos")]
        baud_rate: 0,
        parity: Parity::None,
        ..Default::default()
    };
    drop(slave);
    peer.set_timeout(Duration::from_secs(2)).unwrap();
    let mut conn = FrameConnection::open_serial(&settings).await.unwrap();
    let cfg = LinkConfig::new(1);
    let bytes = [0x68, 4, 4, 0x68, 0x73, 1, 0x64, 1, 0xd9, 0x16];
    peer.write_all(&bytes).unwrap();
    let frame = tokio::time::timeout(Duration::from_secs(2), conn.read_frame(&cfg))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        frame,
        Frame::Variable {
            control: 0x73,
            address: 1,
            asdu: vec![0x64, 1]
        }
    );
    conn.write_frame(&frame, &cfg).await.unwrap();
    let mut received = [0; 10];
    peer.read_exact(&mut received).unwrap();
    assert_eq!(received, bytes);
    assert_eq!(SerialSettings::default().parity, Parity::Even);
}
