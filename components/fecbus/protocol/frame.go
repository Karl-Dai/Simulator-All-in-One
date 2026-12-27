// Package protocol implements GB 4717—2024 Annex C FECbus serial framing.
package protocol

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
)

const (
	flag     = 0x7e
	header   = 8          // flag, FT, DA, PA, SA, MN, TN, DLC
	overhead = header + 3 // CRC16 and closing flag
)

type Frame struct {
	FT, DA, PA, SA, MN, TN byte
	Data                   []byte
}

// C.6.1.6 specifies the reflected polynomial, coverage and byte order.
// Use an initial register of FFFF; the annex does not give a seed.
func crc16(data []byte) uint16 {
	crc := uint16(0xffff)
	for _, b := range data {
		crc ^= uint16(b)
		for range 8 {
			low := crc & 1
			crc >>= 1
			if low != 0 {
				crc ^= 0xa001
			}
		}
	}
	return crc
}

func parseHeader(raw []byte) Frame {
	return Frame{FT: raw[1], DA: raw[2], PA: raw[3], SA: raw[4], MN: raw[5], TN: raw[6]}
}

func (f Frame) validHeader() bool {
	return f.FT <= 1 && f.DA <= 63 && f.PA <= 3 && f.SA >= 1 && f.SA <= 63 &&
		f.MN >= 1 && f.MN <= 63 && f.TN <= 127
}

func (f Frame) valid() bool {
	return f.validHeader() && len(f.Data) >= 1 && len(f.Data) <= 8
}

func (f Frame) Encode() ([]byte, error) {
	if !f.valid() {
		return nil, errors.New("invalid FECbus header or data length")
	}
	raw := make([]byte, 0, overhead+len(f.Data))
	raw = append(raw, flag, f.FT, f.DA, f.PA, f.SA, f.MN, f.TN, byte(len(f.Data)))
	raw = append(raw, f.Data...)
	raw = binary.LittleEndian.AppendUint16(raw, crc16(raw))
	return append(raw, flag), nil
}

func Decode(raw []byte) (Frame, error) {
	if len(raw) < overhead+1 || raw[0] != flag || raw[len(raw)-1] != flag || len(raw) != overhead+int(raw[7]) {
		return Frame{}, errors.New("invalid FECbus frame boundary or length")
	}
	end := len(raw) - 3
	f := parseHeader(raw)
	f.Data = raw[header:end]
	if !f.valid() {
		return Frame{}, errors.New("invalid FECbus header")
	}
	if binary.LittleEndian.Uint16(raw[end:]) != crc16(raw[:end]) {
		return Frame{}, errors.New("FECbus CRC mismatch")
	}
	f.Data = bytes.Clone(f.Data)
	return f, nil
}

type Packet struct {
	Frame Frame
	Raw   []byte
	Err   error
}

type Decoder struct {
	buf []byte
}

// Feed uses DLC for framing. A flag inside data, TN or CRC is not escaped.
// Each stream needs its own decoder; the zero value is ready for use.
func (d *Decoder) Feed(chunk []byte) []Packet {
	d.buf = append(d.buf, chunk...)
	var packets []Packet
	for {
		start := bytes.IndexByte(d.buf, flag)
		if start == -1 {
			d.buf = nil
			break
		}
		d.buf = d.buf[start:]
		if len(d.buf) < header {
			break
		}
		if d.buf[1] == flag { // idle delimiter or the tail of a damaged frame
			d.buf = d.buf[1:]
			continue
		}
		n := overhead + int(d.buf[7])
		if n <= overhead || n > overhead+8 || !parseHeader(d.buf).validHeader() {
			packets = append(packets, Packet{Raw: bytes.Clone(d.buf[:header]), Err: errors.New("invalid FECbus header or DLC")})
			d.buf = d.buf[1:]
			continue
		}
		if len(d.buf) < n {
			break
		}
		f, err := Decode(d.buf[:n])
		packets = append(packets, Packet{Frame: f, Raw: bytes.Clone(d.buf[:n]), Err: err})
		if err != nil {
			// A truncated frame may have consumed the start of its successor.
			d.buf = d.buf[1:]
		} else {
			// Retain the delimiter in case a missing tail shared its
			// successor's opening byte. Normal consecutive flags coalesce.
			d.buf = d.buf[n-1:]
		}
	}
	return packets
}

// SignedParameter identifies the int16 quantities in table C.19.
func SignedParameter(kind byte) bool {
	switch kind {
	case 1, 2, 3, 4, 10, 11, 12:
		return true
	}
	return false
}

func (f Frame) Summary() string {
	s := fmt.Sprintf("FT=%d SA=%d DA=%d PA=%d MN=%d TN=%d", f.FT, f.SA, f.DA, f.PA, f.MN, f.TN)
	if len(f.Data) == 0 || f.TN > 1 {
		return s
	}
	s += fmt.Sprintf(" FC=%02X", f.Data[0])
	if f.TN != 0 || f.FT != 1 {
		return s
	}
	switch f.Data[0] {
	case 0x0f:
		if len(f.Data) == 2 {
			s += fmt.Sprintf(" code=%d", f.Data[1])
		}
	case 0x22, 0x23, 0x2c:
		if len(f.Data) == 3 {
			v := binary.LittleEndian.Uint16(f.Data[1:])
			switch f.Data[0] {
			case 0x22:
				s += fmt.Sprintf(" status=0x%04X", v)
			case 0x23:
				s += fmt.Sprintf(" count=%d", v)
			case 0x2c:
				s += fmt.Sprintf(" version=0x%04X", v)
			}
		}
	case 0x24:
		s += fmt.Sprintf(" ID=%X", f.Data[1:])
	case 0x25:
		if len(f.Data) == 4 {
			value := int(binary.LittleEndian.Uint16(f.Data[2:]))
			if SignedParameter(f.Data[1]) {
				value = int(int16(value))
			}
			s += fmt.Sprintf(" type=%d raw=%d", f.Data[1], value)
		}
	}
	return s
}
