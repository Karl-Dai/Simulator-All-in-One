package protocol

import (
	"bytes"
	"encoding/binary"
	"errors"
	"time"
)

type Event struct {
	Controller, Unit, Device, Channel byte
	Type, Code, Status                uint16
	Time                              time.Time
}

// EventFunction follows the urgent events in table C.17. Debug notifications
// (13H) are an explicit sending mode, not a separate range of event codes.
func EventFunction(code uint16) byte {
	switch {
	case code >= 2 && code <= 15, code >= 19 && code <= 30, code == 40, code >= 44 && code <= 49,
		code == 53, code == 54, code == 56, code == 70, code == 71, code == 85, code == 122, code == 125, code == 126, code == 130:
		return 0x11
	}
	return 0x12
}

func validDate(p []byte) bool {
	t := time.Date(2000+int(p[0]), time.Month(p[1]), int(p[2]), 0, 0, 0, 0, time.UTC)
	return int(t.Month()) == int(p[1]) && t.Day() == int(p[2])
}

// Matches applies the controller, event code and inclusive start date filters.
func (e Event) Matches(req Frame) bool {
	p := req.Data
	if !ValidQuery(req) || (p[0] != 0x29 && p[0] != 0x2a) {
		return false
	}
	code := binary.LittleEndian.Uint16(p[2:])
	if (p[1] != 0 && p[1] != e.Controller) || (code != 0 && code != e.Code) {
		return false
	}
	if p[0] == 0x29 {
		return true
	}
	start := time.Date(2000+int(p[4]), time.Month(p[5]), int(p[6]), 0, 0, 0, 0, e.Time.Location())
	return !e.Time.Before(start)
}

func eventHeader(address, mn, fc byte) (Frame, error) {
	f := Frame{DA: 1, PA: 3, SA: address, MN: mn}
	if address < 2 || address > 63 || mn == 0 || mn > 63 {
		return Frame{}, errors.New("invalid FECbus event address or message number")
	}
	switch fc {
	case 0x11, 0x13:
		f.PA = 1
	case 0x12:
	case 0x29, 0x2a:
		f.FT = 1
	default:
		return Frame{}, errors.New("invalid FECbus event function")
	}
	return f, nil
}

// EventFrames emits one record including the 0F 00 group terminator
// (tables C.5, C.12, C.13). The caller controls per-record acknowledgments
// and sends 0F 09 only after the final queried event is acknowledged.
func EventFrames(address, mn, fc byte, e Event) ([]Frame, error) {
	f, err := eventHeader(address, mn, fc)
	if err != nil {
		return nil, err
	}
	t := e.Time
	if t.Year() < 2000 || t.Year() > 2255 {
		return nil, errors.New("FECbus event year must be in 2000–2255")
	}
	p := []byte{fc, e.Controller, e.Unit, e.Device, e.Channel}
	for _, v := range []uint16{e.Type, e.Code, e.Status} {
		p = binary.LittleEndian.AppendUint16(p, v)
	}
	p = append(p, byte(t.Year()-2000), byte(t.Month()), byte(t.Day()), byte(t.Hour()), byte(t.Minute()), byte(t.Second()))
	frames := []Frame{f, f, f, f}
	frames[0].TN, frames[0].Data = 1, p[:8:8]
	frames[1].TN, frames[1].Data = 2, p[8:16:16]
	frames[2].TN, frames[2].Data = 3, p[16:]
	frames[3].Data = []byte{0x0f, 0}
	return frames, nil
}

func DecodeEvent(frames []Frame) (Event, error) {
	if len(frames) != 4 || len(frames[0].Data) != 8 {
		return Event{}, errors.New("incomplete FECbus event")
	}
	first := frames[0]
	h, err := eventHeader(first.SA, first.MN, first.Data[0])
	if err != nil {
		return Event{}, err
	}
	var p []byte
	for i, f := range frames {
		if f.FT != h.FT || f.SA != h.SA || f.DA != h.DA || f.PA != h.PA || f.MN != h.MN ||
			f.TN != [4]byte{1, 2, 3, 0}[i] || len(f.Data) != [4]int{8, 8, 1, 2}[i] {
			return Event{}, errors.New("mismatched FECbus event group")
		}
		p = append(p, f.Data...)
	}
	if !bytes.Equal(p[17:], []byte{0x0f, 0}) {
		return Event{}, errors.New("invalid FECbus group terminator")
	}
	if !validDate(p[11:]) || p[14] > 23 || p[15] > 59 || p[16] > 59 {
		return Event{}, errors.New("invalid FECbus event timestamp")
	}
	return Event{
		Controller: p[1], Unit: p[2], Device: p[3], Channel: p[4],
		Type: binary.LittleEndian.Uint16(p[5:]), Code: binary.LittleEndian.Uint16(p[7:]),
		Status: binary.LittleEndian.Uint16(p[9:]),
		Time:   time.Date(2000+int(p[11]), time.Month(p[12]), int(p[13]), int(p[14]), int(p[15]), int(p[16]), 0, time.Local),
	}, nil
}

func EventAck(first Frame, code uint16) Frame {
	fc := EventFunction(code)
	if len(first.Data) > 0 && first.Data[0] >= 0x11 && first.Data[0] <= 0x13 {
		fc = first.Data[0]
	}
	f := Reply(first, []byte{fc})
	if fc == 0x11 {
		f.PA = 1 // table C.6
	}
	return f
}
