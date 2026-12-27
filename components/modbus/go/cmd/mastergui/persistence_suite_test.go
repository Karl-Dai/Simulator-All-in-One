//go:build simlab_suite

package main

import (
	"context"
	"github.com/Karl-Dai/ModbusSim/go/internal/masterstate"
	"github.com/Karl-Dai/ModbusSim/go/internal/project"
	"github.com/Karl-Dai/Simulator-All-in-One/storage/go"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func persistedApp(t *testing.T) *App {
	t.Helper()
	a := newApp()
	a.initializePersistence()
	if a.config.err != nil {
		t.Fatal(a.config.err)
	}
	t.Cleanup(func() { a.shutdown(context.Background()) })
	return a
}
func TestSuiteWorkspaceRestartConflictAndProject(t *testing.T) {
	root := t.TempDir()
	t.Setenv("SIMLAB_DATA_DIR", root)
	first := persistedApp(t)
	stale := persistedApp(t)
	info, err := first.CreateConnection(masterstate.DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = stale.CreateConnection(masterstate.DefaultSettings()); err == nil || !strings.Contains(err.Error(), "restored") {
		t.Fatalf("stale write: %v", err)
	}
	if len(stale.ListConnections()) != 0 {
		t.Fatal("stale mutation remained in memory")
	}
	restarted := persistedApp(t)
	rows := restarted.ListConnections()
	if len(rows) != 1 || rows[0].ID != info.ID || rows[0].State != "Disconnected" {
		t.Fatalf("restart: %+v", rows)
	}
	path := filepath.Join(root, "master.saioproj")
	if err = first.SaveProject(path); err != nil {
		t.Fatal(err)
	}
	bytes, err := os.ReadFile(path)
	if err != nil || !strings.HasPrefix(string(bytes), "SQLite format 3") {
		t.Fatalf("export is not SQLite: %v", err)
	}
	if _, err = first.LoadProject(path); err != nil {
		t.Fatal(err)
	}
	if err = first.SaveProject(filepath.Join(root, "legacy.modbusproj")); err == nil {
		t.Fatal("overwrote a legacy extension")
	}
}
func TestSuiteRestoreErrorBlocksDefaultWrites(t *testing.T) {
	root := t.TempDir()
	t.Setenv("SIMLAB_DATA_DIR", root)
	path := filepath.Join(root, "saio.db")
	original := []byte("broken database")
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	a := newApp()
	a.initializePersistence()
	defer a.shutdown(context.Background())
	if a.config.err == nil {
		t.Fatal("accepted broken database")
	}
	if _, err := a.CreateConnection(masterstate.DefaultSettings()); err == nil {
		t.Fatal("accepted mutation after failed restore")
	}
	bytes, _ := os.ReadFile(path)
	if string(bytes) != string(original) {
		t.Fatal("overwrote corrupt data with defaults")
	}
}

func TestSuiteImportsLegacyV1UsingExistingConverter(t *testing.T) {
	t.Setenv("SIMLAB_DATA_DIR", t.TempDir())
	a := persistedApp(t)
	fixture := filepath.Join("..", "..", "internal", "project", "testdata", "v1-master-saved.json")
	bytes, err := os.ReadFile(fixture)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "legacy.modbusproj")
	if err = os.WriteFile(path, bytes, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = a.LoadProject(path); err != nil {
		t.Fatal(err)
	}
	if len(a.ListConnections()) == 0 {
		t.Fatal("v1 connections were lost")
	}
	retained, _ := os.ReadFile(path)
	if string(retained) != string(bytes) {
		t.Fatal("legacy source changed")
	}
}

func TestSuiteRejectsUnsupportedSQLiteProjectVersion(t *testing.T) {
	root := t.TempDir()
	t.Setenv("SIMLAB_DATA_DIR", root)
	a := persistedApp(t)
	if _, err := a.CreateConnection(masterstate.DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	saved, err := a.manager.Project()
	if err != nil {
		t.Fatal(err)
	}
	saved.Version = 99
	path := filepath.Join(root, "future.saioproj")
	if err = configstore.ExportProject(path, "modbus.master", "workspace", saved); err != nil {
		t.Fatal(err)
	}
	if _, err = a.LoadProject(path); err == nil || !strings.Contains(err.Error(), "unsupported project version") {
		t.Fatalf("version error: %v", err)
	}
	if len(a.ListConnections()) != 1 {
		t.Fatal("unsupported project replaced workspace")
	}
}

func TestAddScanGroupsValidatesDeduplicatesAndRollsBack(t *testing.T) {
	t.Setenv("SIMLAB_DATA_DIR", t.TempDir())
	a := persistedApp(t)
	settings := masterstate.DefaultSettings()
	settings.SlaveID = 7
	conn, err := a.CreateConnection(settings)
	if err != nil {
		t.Fatal(err)
	}
	base := masterstate.ScanGroup{Function: "read_input_registers", Quantity: 2, IntervalMS: 1000, Enabled: true}
	if _, err := a.AddScanGroup(conn.ID, base); err != nil {
		t.Fatal(err)
	}
	assertCount := func(app *App, want int) {
		t.Helper()
		groups, err := app.ListScanGroups(conn.ID)
		if err != nil || len(groups) != want {
			t.Fatalf("want %d groups, got %+v, %v", want, groups, err)
		}
	}
	explicit, other, holding, next := base, base, base, base
	explicit.SlaveID = &settings.SlaveID
	eight := uint8(8)
	other.SlaveID = &eight
	holding.Function = "read_holding_registers"
	next.StartAddress = 10
	badRange, badPoint := next, next
	badRange.Quantity = 0
	badPoint.Points = []project.ScanPoint{{Address: 12, DataType: "uint16"}}
	for _, bad := range []masterstate.ScanGroup{badRange, badPoint} {
		if n, err := a.AddScanGroups(conn.ID, []masterstate.ScanGroup{other, bad}); n != 0 || err == nil {
			t.Fatalf("accepted invalid batch: %d, %v", n, err)
		}
		assertCount(a, 1)
	}
	stale := persistedApp(t)
	batch := []masterstate.ScanGroup{explicit, other, holding, next, next}
	for _, want := range []int{3, 0} {
		if n, err := a.AddScanGroups(conn.ID, batch); n != want || err != nil {
			t.Fatalf("want %d added, got %d, %v", want, n, err)
		}
	}
	assertCount(a, 4)
	if n, err := stale.AddScanGroups(conn.ID, batch); n != 0 || err == nil || !strings.Contains(err.Error(), "restored") {
		t.Fatalf("expected a rolled-back conflicting batch, got %d, %v", n, err)
	}
	assertCount(stale, 1)
	assertCount(persistedApp(t), 4)
}

func TestScanPointsAreScopedValidatedAndPersisted(t *testing.T) {
	t.Setenv("SIMLAB_DATA_DIR", t.TempDir())
	a := persistedApp(t)
	conn, err := a.CreateConnection(masterstate.DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	group, err := a.AddScanGroup(conn.ID, masterstate.ScanGroup{Function: "read_input_registers", StartAddress: 65532, Quantity: 4, IntervalMS: 1000, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	other, err := a.AddScanGroup(conn.ID, group)
	if err != nil {
		t.Fatal(err)
	}
	points := []project.ScanPoint{{Address: 65532, Name: "level", DataType: "float32", Endian: "mid_little"}, {Address: 65534, Name: "flags", DataType: "uint16"}}
	if err = a.SetScanPoints(conn.ID, group.ID, nil, points); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []project.ScanPoint{
		{Address: 65533, DataType: "uint16"}, {Address: 65535, DataType: "float32"}, {Address: 65531, DataType: "uint16"},
		{Address: 65535, DataType: "invalid"}, {Address: 65535, DataType: "int16", Endian: "invalid"},
	} {
		if err = a.SetScanPoints(conn.ID, group.ID, points, append(slices.Clone(points), bad)); err == nil {
			t.Fatalf("accepted %+v", bad)
		}
	}
	if err = a.SetScanPoints(conn.ID, group.ID, nil, nil); err == nil {
		t.Fatal("stale edit overwrote points")
	}
	group.Name = "renamed" // Simulate an older scan settings form.
	if err = a.UpdateScanGroup(conn.ID, group); err != nil {
		t.Fatal(err)
	}
	group.Quantity = 1
	if err = a.UpdateScanGroup(conn.ID, group); err == nil {
		t.Fatal("accepted a scan range that cuts a point in half")
	}
	check := func(app *App) {
		t.Helper()
		groups, err := app.ListScanGroups(conn.ID)
		if err != nil || len(groups) != 2 || !slices.Equal(groups[0].Points, points) || groups[1].ID != other.ID || len(groups[1].Points) != 0 {
			t.Fatalf("groups %+v: %v", groups, err)
		}
	}
	check(persistedApp(t))
	path := filepath.Join(t.TempDir(), "points.saioproj")
	if err = a.SaveProject(path); err != nil {
		t.Fatal(err)
	}
	if err = a.SetScanPoints(conn.ID, group.ID, points, nil); err != nil {
		t.Fatal(err)
	}
	if _, err = a.LoadProject(path); err != nil {
		t.Fatal(err)
	}
	check(a)
}
