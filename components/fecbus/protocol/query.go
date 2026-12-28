package protocol

import (
	"encoding/binary"
	"errors"
)

// Query builds a controller request. Data includes the function byte.
func Query(da, mn byte, data []byte) (Frame, error) {
	f := Frame{FT: 0, DA: da, PA: 2, SA: 1, MN: mn, Data: data}
	if !ValidQuery(f) {
		return Frame{}, errors.New("invalid FECbus query")
	}
	return f, nil
}

// ValidQuery covers the supported unicast requests in table C.7.
func ValidQuery(f Frame) bool {
	if !f.valid() || f.FT != 0 || f.DA < 2 || f.SA != 1 || f.PA != 2 || f.TN != 0 {
		return false
	}
	n := len(f.Data)
	switch f.Data[0] {
	case 0x21, 0x2c:
		return n == 1
	case 0x22, 0x23, 0x24:
		return n <= 4
	case 0x25:
		return n == 5
	case 0x29:
		return n == 4
	case 0x2a:
		return n == 7 && validDate(f.Data[4:])
	case 0x2b:
		return n == 2
	}
	return false
}

func Reply(req Frame, data []byte) Frame {
	return Frame{FT: 1, DA: req.SA, PA: 3, SA: req.DA, MN: req.MN, Data: data}
}

func Status(req Frame, code byte) Frame {
	return Reply(req, []byte{0x0f, code})
}

// ValidReply checks correlation and shape, not whether a status means success.
// Grouped event payloads are validated separately by DecodeEvent.
func ValidReply(req, reply Frame) bool {
	if !req.valid() || req.FT != 0 || !reply.valid() || reply.FT != 1 || reply.TN != 0 ||
		req.SA != reply.DA || req.DA != reply.SA || req.MN != reply.MN {
		return false
	}
	if reply.Data[0] == 0x0f {
		return len(reply.Data) == 2 && reply.Data[1] <= 10 && reply.PA == 3
	}
	if req.Data[0] != reply.Data[0] {
		return false
	}
	n := len(reply.Data)
	switch reply.Data[0] {
	case 0x11:
		return n == 1 && reply.PA == 1
	case 0x12, 0x13, 0x14, 0x21, 0x2b:
		return n == 1 && reply.PA == 3
	case 0x22, 0x23, 0x2c:
		return n == 3 && reply.PA == 3
	case 0x24:
		return n == 8 && reply.PA == 3
	case 0x25:
		return n == 4 && reply.PA == 3
	}
	return false
}

// Device describes one channel. Value holds the raw bit pattern from table C.19.
type Device struct {
	Controller, Unit, Device, Channel byte
	Status, Version                   uint16
	ID                                [7]byte
	ParamType                         byte
	Value                             uint16
}

// Answer serves single-frame device queries. For a prefix of the address
// hierarchy, status flags are ORed and configuration counts distinct children.
func Answer(req Frame, devices []Device) Frame {
	if len(req.Data) == 0 {
		return Status(req, 7)
	}
	fc := req.Data[0]
	switch fc {
	case 0x21, 0x22, 0x23, 0x24, 0x25, 0x2b, 0x2c:
	default:
		return Status(req, 5) // unrecognized command
	}
	if !ValidQuery(req) {
		return Status(req, 7) // invalid parameters
	}
	switch fc {
	case 0x21, 0x2b:
		return Reply(req, []byte{fc})
	case 0x2c:
		if len(devices) == 0 {
			return Status(req, 6)
		}
		return Reply(req, binary.LittleEndian.AppendUint16([]byte{fc}, devices[0].Version))
	}

	path := req.Data[1:]
	var status, count uint16
	var seen [256]bool
devicesLoop:
	for _, d := range devices {
		addr := [4]byte{d.Controller, d.Unit, d.Device, d.Channel}
		for i, b := range path {
			if b != 0 && b != addr[i] {
				continue devicesLoop
			}
		}
		switch fc {
		case 0x24:
			return Reply(req, append([]byte{fc}, d.ID[:]...))
		case 0x25:
			return Reply(req, binary.LittleEndian.AppendUint16([]byte{fc, d.ParamType}, d.Value))
		}
		status |= d.Status
		child := addr[len(path)]
		if !seen[child] {
			seen[child] = true
			count++
		}
	}
	if count == 0 {
		return Status(req, 6) // address does not exist
	}
	if fc == 0x23 {
		return Reply(req, binary.LittleEndian.AppendUint16([]byte{fc}, count))
	}
	return Reply(req, binary.LittleEndian.AppendUint16([]byte{fc}, status))
}
