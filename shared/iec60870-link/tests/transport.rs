//! TCP 与串口传输层集成测试。

use std::time::Duration;

use iec60870_link::ft12::{encode_frame, Frame, LinkConfig};
use iec60870_link::transport::FrameConnection;
use tokio::net::TcpListener;

/// 绑定一个随机端口并返回监听器与地址字符串。
async fn bind() -> (TcpListener, String) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    (listener, addr.to_string())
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
        assert!(conn.peer().starts_with("tcp "));
        conn.read_frame(&cfg).await.unwrap()
    });

    let mut client = FrameConnection::connect_tcp(&addr).await.unwrap();
    assert!(client.peer().starts_with("tcp "));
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
    // 坏帧的校验字节和数据域均可能包含单字符确认，不能把它们交给主站。
    let bad = [
        0x10, 0x40, 1, 0xe5, 0x16, 0x68, 3, 3, 0x68, 0x08, 1, 0xe5, 0, 0x16,
    ];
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
    assert_eq!(stats.checksum_errors, 2);
    assert_eq!(stats.parse_errors, 0);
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
