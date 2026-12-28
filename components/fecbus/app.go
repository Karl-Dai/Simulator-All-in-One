// Package fecbus hosts the controller and device simulators. Only explicit UI
// actions open a link. Restoring settings never starts traffic.
package fecbus

import (
	"errors"
	"fmt"
	"net"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Karl-Dai/Simulator-All-in-One/components/fecbus/protocol"
	configstore "github.com/Karl-Dai/Simulator-All-in-One/storage/go"
	"go.bug.st/serial"
)

type Config struct {
	Transport string `json:"transport"`
	Host      string `json:"host"`
	Port      int    `json:"port"`
	Serial    string `json:"serial"`
	Baud      int    `json:"baud"`
	Address   byte   `json:"address"`
}

type Point struct {
	Controller byte   `json:"controller"`
	Unit       byte   `json:"unit"`
	Device     byte   `json:"device"`
	Channel    byte   `json:"channel"`
	Type       uint16 `json:"type"`
	Status     uint16 `json:"status"`
	ParamType  byte   `json:"paramType"`
	Value      int    `json:"value"`
}

func (p Point) path() [4]byte {
	return [4]byte{p.Controller, p.Unit, p.Device, p.Channel}
}

type Settings struct {
	Role   string  `json:"role"`
	Config Config  `json:"config"`
	Points []Point `json:"points"`
}

type Log struct {
	ID        uint64  `json:"id"`
	Time      string  `json:"time"`
	Dir       string  `json:"dir"`
	Hex       string  `json:"hex"`
	Summary   string  `json:"summary"`
	EventCode uint16  `json:"eventCode,omitempty"`
	Status    *uint16 `json:"status,omitempty"`
}

type Snapshot struct {
	Running   bool   `json:"running"`
	Connected bool   `json:"connected"`
	Busy      bool   `json:"busy"`
	Peer      string `json:"peer"`
	TX        int    `json:"tx"`
	RX        int    `json:"rx"`
	Errors    int    `json:"errors"`
	Logs      []Log  `json:"logs"`
}

type App struct {
	mu               sync.Mutex
	closeEnabled     bool
	closeQuit        func()
	store            *configstore.Store
	settings         Settings
	listener         net.Listener
	link             *link
	logID            uint64
	state            Snapshot
	current, history []protocol.Event
}

func newApp(root, role string) (*App, error) {
	store, err := configstore.Open(root, "fecbus."+role)
	if err != nil {
		return nil, err
	}
	a := &App{store: store}
	a.settings = Settings{
		Role:   role,
		Config: Config{Transport: "tcp", Host: "127.0.0.1", Port: 14717, Baud: 9600, Address: 2},
		Points: []Point{{Controller: 1, Unit: 1, Device: 1, Channel: 1, Type: 30, Status: 1, ParamType: 2, Value: 250}},
	}
	if _, err = store.Load("connection", &a.settings.Config); err == nil && role == "slave" {
		_, err = store.Load("points", &a.settings.Points)
		if err == nil {
			err = validatePoints(a.settings.Points)
		}
	}
	if err != nil {
		store.Close()
		return nil, err
	}
	a.syncEvents()
	return a, nil
}

func (a *App) Settings() Settings {
	a.mu.Lock()
	defer a.mu.Unlock()
	v := a.settings
	v.Points = slices.Clone(v.Points)
	return v
}

func (a *App) Snapshot() Snapshot {
	a.mu.Lock()
	defer a.mu.Unlock()
	s := a.state
	s.Logs = append([]Log{}, s.Logs...)
	s.Running = a.listener != nil || a.link != nil
	s.Connected = a.link != nil
	s.Busy = a.link != nil && a.link.pending != nil
	return s
}

func (a *App) Ports() ([]string, error) {
	ports, err := serial.GetPortsList()
	return append([]string{}, ports...), err
}

func (a *App) ClearLog() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.state.Logs = nil
	a.state.TX, a.state.RX, a.state.Errors = 0, 0, 0
}

// All state transitions, packet writes and log appends hold mu. The reader
// blocks outside it and checks link identity before delivering a packet.
func (a *App) log(dir, summary string, raw []byte) *Log {
	a.logID++
	switch dir {
	case "TX":
		a.state.TX++
	case "RX":
		a.state.RX++
	case "ERR":
		a.state.Errors++
	}
	logs := append(a.state.Logs, Log{ID: a.logID, Time: time.Now().Format("15:04:05.000"), Dir: dir, Hex: fmt.Sprintf("% X", raw), Summary: summary})
	a.state.Logs = logs[max(0, len(logs)-300):]
	return &logs[len(logs)-1]
}

func validatePoints(points []Point) error {
	if len(points) < 1 || len(points) > 256 {
		return errors.New("expected 1–256 points")
	}
	seen := make(map[[4]byte]bool)
	for i, p := range points {
		path := p.path()
		lo, hi := 0, 65535
		if protocol.SignedParameter(p.ParamType) {
			lo, hi = -32768, 32767
		}
		if slices.Contains(path[:], 0) || p.Type == 0 || p.ParamType == 0 || p.Value < lo || p.Value > hi {
			return fmt.Errorf("invalid point %d", i+1)
		}
		if seen[path] {
			return fmt.Errorf("duplicate point %v", path)
		}
		seen[path] = true
	}
	return nil
}

func (a *App) SetPoints(points []Point) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.settings.Role != "slave" {
		return errors.New("device only")
	}
	if err := validatePoints(points); err != nil {
		return err
	}
	if err := a.store.Save("points", points); err != nil {
		return err
	}
	a.settings.Points = slices.Clone(points)
	a.syncEvents()
	return nil
}

func (a *App) devices() []protocol.Device {
	devices := make([]protocol.Device, len(a.settings.Points))
	for i, p := range a.settings.Points {
		devices[i] = protocol.Device{Controller: p.Controller, Unit: p.Unit, Device: p.Device, Channel: p.Channel,
			Status: p.Status, Version: 0x0100, ID: [7]byte{'S', 'A', 'I', 'O', '0', '0', '1'}, ParamType: p.ParamType, Value: uint16(p.Value)}
	}
	return devices
}

func (c Config) validate() error {
	if c.Address < 2 || c.Address > 63 {
		return errors.New("FECbus device address must be 2–63")
	}
	switch c.Transport {
	case "tcp":
		if strings.TrimSpace(c.Host) == "" || c.Port < 1 || c.Port > 65535 {
			return errors.New("invalid TCP endpoint")
		}
	case "serial":
		if c.Serial == "" || !slices.Contains([]int{4800, 9600, 19200, 38400, 57600, 115200}, c.Baud) {
			return errors.New("invalid serial port or baud rate")
		}
	default:
		return errors.New("unknown transport")
	}
	return nil
}
