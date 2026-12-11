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
