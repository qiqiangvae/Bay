//! 标准 base64（带 `=` 补齐）。只给「把本地字节塞进 data URL」用：应用图标与编辑页里的图片。
//! 加解密不在此列，所以不为它引依赖。

const B64: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(B64[(n >> 18) as usize & 63] as char);
        out.push(B64[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            B64[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// 解码：只认标准字母表与结尾 `=` 补齐。剪贴板图片走这条路（WebView 给的字节 → base64 → 这里），
/// 所以长度或字符不对就当无效数据拒绝，不做「尽量解出来」的宽容。
pub fn decode(text: &str) -> Option<Vec<u8>> {
    let bytes = text.as_bytes();
    if bytes.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
    for (index, chunk) in bytes.chunks(4).enumerate() {
        let pad = match (chunk[2], chunk[3]) {
            (b'=', b'=') => 2,
            (_, b'=') => 1,
            _ => 0,
        };
        // `=` 只出现在最后一组的末尾，别处出现就是无效数据。
        if pad > 0 && index + 1 != bytes.len() / 4 {
            return None;
        }
        let mut n = 0u32;
        for (i, &b) in chunk.iter().enumerate() {
            let sextet = match b {
                b'A'..=b'Z' => b - b'A',
                b'a'..=b'z' => b - b'a' + 26,
                b'0'..=b'9' => b - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' if i >= 4 - pad => 0,
                _ => return None,
            };
            n = (n << 6) | sextet as u32;
        }
        out.push((n >> 16) as u8);
        if pad < 2 {
            out.push((n >> 8) as u8);
        }
        if pad < 1 {
            out.push(n as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::{decode, encode};

    #[test]
    fn pads_to_whole_quartets() {
        assert_eq!(encode(b""), "");
        assert_eq!(encode(b"f"), "Zg==");
        assert_eq!(encode(b"fo"), "Zm8=");
        assert_eq!(encode(b"foo"), "Zm9v");
        assert_eq!(encode(b"foob"), "Zm9vYg==");
        assert_eq!(encode(b"\xff\xfe\xfd"), "//79");
    }

    #[test]
    fn decode_round_trips_every_padding_case() {
        for raw in [&b""[..], b"f", b"fo", b"foo", b"foob", b"\xff\xfe\xfd"] {
            assert_eq!(decode(&encode(raw)).as_deref(), Some(raw));
        }
    }

    #[test]
    fn decode_refuses_malformed_input() {
        // 长度不是 4 的倍数、字母表外的字符、把 `=` 写在中间。
        assert_eq!(decode("Zm9"), None);
        assert_eq!(decode("Zm9v!"), None);
        assert_eq!(decode("Z=9v"), None);
        assert_eq!(decode("=m9v"), None);
        assert_eq!(decode("Zm=v"), None);
    }
}
